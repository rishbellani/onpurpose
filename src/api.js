import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { config, MEDIA, TMP } from './config.js';
import { all, get, run, insert, update, tx } from './db.js';
import { ApiError, id, token, now, sha, parse, sign, encrypt, decrypt, hashPassword, checkPassword } from './util.js';
import { platforms, describe, authorizeUrl, finishOauth, appOf } from './platforms/index.js';
import { ingest, dropFile, thumbPath, ensureFile, syncConnection, planWorkflow, candidates, makePosts, itemReady, pump, mediaUrl, renderSource } from './engine.js';
import { cleanTemplate, suggestClips, render, probe } from './media.js';
import { parseSubs, clean, toSrt, transcribe } from './captions.js';
import { validTz } from './schedule.js';
import { cleanBio, cleanLink, bioStats } from './bio.js';
import { refreshResults, resultsFor } from './results.js';

const bad = (m) => { throw new ApiError(400, m); };
const need = (v, label, max = 200) => { const s = String(v ?? '').trim(); if (!s) bad(`${label} is required.`); return s.slice(0, max); };
const row = (table, i, ws) => get(`SELECT * FROM ${table} WHERE id=? AND ws=?`, String(i), ws) || (() => { throw new ApiError(404, 'That was not found.'); })();
const freeSlug = (s, mine = '') => { if (get('SELECT 1 FROM bios WHERE slug=? AND id<>?', s, mine)) throw new ApiError(409, 'That page address is taken.'); };
const LEVEL = { viewer: 0, editor: 1, owner: 2 };
const mine = (user, level = 0) => all('SELECT ws, role FROM members WHERE user_id=?', user.id).filter((m) => LEVEL[m.role] >= level).map((m) => m.ws);
export const SESSION_DAYS = 30;

export function newSession(userId) {
  const t = token();
  insert('sessions', { hash: sha(t), user_id: userId, expires: now() + SESSION_DAYS * 864e5 });
  return t;
}
export const sessionUser = (t) => t && get('SELECT u.id,u.email,u.name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>?', sha(t), now());
export function newWorkspace(userId, name, tz) {
  const ws = id();
  insert('workspaces', { id: ws, name, tz: validTz(tz) ? tz : 'UTC', created: now() });
  insert('members', { ws, user_id: userId, role: 'owner' });
  insert('connections', { id: id(), ws, platform: 'upload', name: 'Upload library', created: now() });
  for (const [n, c] of [['Vertical with captions', {}], ['Square', { aspect: '1:1', captionStyle: 'box' }], ['Audiogram', { aspect: '1:1', headline: '{title}', progress: true }], ['Podcast audio', { output: 'audio', captions: false }]]) insert('templates', { id: id(), ws, name: n, config: JSON.stringify(cleanTemplate(c)), created: now() });
  return ws;
}

const tries = new Map();
function throttle(key) {
  const t = (tries.get(key) || []).filter((x) => x > now() - 15 * 60000);
  if (t.length >= 10) throw new ApiError(429, 'Too many attempts. Try again in a few minutes.');
  t.push(now()); tries.set(key, t);
  if (tries.size > 5000) tries.delete(tries.keys().next().value);
}

const itemOut = (i) => ({ id: i.id, connectionId: i.connection_id, parentId: i.parent_id, title: i.title, description: i.description, kind: i.kind, link: i.link, duration: i.clip_end != null ? i.clip_end - (i.clip_start || 0) : i.duration, width: i.width, height: i.height, clipStart: i.clip_start, clipEnd: i.clip_end, status: i.status, error: i.error, published: i.published, thumb: i.thumb ? `/thumb/${i.id}?v=${i.file ? i.file.slice(-10, -4) : 0}` : i.parent_id ? `/thumb/${i.parent_id}` : null, hasCaptions: !!i.captions, url: i.file ? mediaUrl(i.file, 1) : null });
const connOut = (c) => ({ id: c.id, platform: c.platform, name: c.name, status: c.status, error: c.error, synced: c.synced, settings: parse(c.settings, {}), feed: c.platform === 'feed' ? `${config.publicUrl}/feeds/${c.id}.xml` : undefined });
const wfOut = (w) => ({ id: w.id, name: w.name, sourceId: w.source_id, active: !!w.active, config: parse(w.config) });
const wsOut = (w) => ({ id: w.id, name: w.name, tz: w.tz, color: w.color, cap: w.cap, logo: w.logo ? `/logo/${w.id}?v=${w.logo.slice(0, 8)}` : null });
const POSTS = `SELECT p.id,p.status,p.at,p.title,p.description,p.error,p.url,p.published,p.attempts,p.template_id templateId,p.item_id itemId,p.connection_id connectionId,p.workflow_id workflowId,c.name channel,c.platform,i.kind,i.title itemTitle,CASE WHEN i.thumb=1 OR i.parent_id IS NULL THEN i.id ELSE i.parent_id END thumbId, (i.thumb OR COALESCE((SELECT thumb FROM items x WHERE x.id=i.parent_id),0)) hasThumb FROM posts p JOIN connections c ON c.id=p.connection_id JOIN items i ON i.id=p.item_id`;
const postOut = ({ thumbId, hasThumb, ...p }) => ({ ...p, thumb: hasThumb ? `/thumb/${thumbId}` : null });

function cleanWorkflow(ws, b) {
  const c = b.config || {};
  const source = row('connections', b.sourceId, ws);
  if (!platforms[source.platform].roles.includes('source')) bad('Pick a source to watch.');
  const destinations = (Array.isArray(c.destinations) ? c.destinations : []).slice(0, 200).map((d) => {
    const k = row('connections', d.connectionId, ws);
    if (!platforms[k.platform].roles.includes('destination')) bad(`${k.name} cannot be posted to.`);
    return { connectionId: k.id, fit: !!d.fit, templateId: d.templateId ? row('templates', d.templateId, ws).id : null, title: String(d.title ?? '{title}').slice(0, 1000), description: String(d.description ?? '{description}').slice(0, 10000) };
  });
  if (!destinations.length) bad('Add at least one destination.');
  const mode = ['manual', 'asap', 'schedule'].includes(c.mode) ? c.mode : 'manual';
  const slots = (Array.isArray(c.slots) ? c.slots : []).filter((s) => s.day >= 0 && s.day <= 6 && Number.isInteger(s.day) && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)).slice(0, 500).map((s) => ({ day: s.day, time: s.time }));
  if (mode === 'schedule' && !slots.length) bad('Add at least one time slot.');
  const f = c.filters || {}, num = (v) => (Number(v) > 0 ? Number(v) : null);
  return { name: need(b.name, 'A name'), source_id: source.id, config: JSON.stringify({ destinations, mode, slots, content: ['new', 'existing', 'both'].includes(c.content) ? c.content : 'new', order: c.order === 'newest' ? 'newest' : 'oldest', approval: !!c.approval, stagger: Math.min(1440, Math.max(0, Number(c.stagger) || 0)), filters: { include: String(f.include || '').slice(0, 500), exclude: String(f.exclude || '').slice(0, 500), min: num(f.min), max: num(f.max), kinds: (f.kinds || []).filter((k) => ['video', 'audio', 'image'].includes(k)) } }) };
}
async function receive(req, ext) {
  const len = Number(req.headers['content-length'] || 0);
  if (len > config.maxUpload) throw new ApiError(413, 'File is larger than this server allows.');
  const tmp = path.join(TMP, `${id()}${ext || ''}`);
  let n = 0;
  const cap = new Transform({ transform(c, _, cb) { n += c.length; cb(n > config.maxUpload ? new ApiError(413, 'File is larger than this server allows.') : null, c); } });
  try { await pipeline(req, cap, fs.createWriteStream(tmp)); if (!n) bad('The file is empty.'); return tmp; } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}
const extOf = (n) => (path.extname(n || '').toLowerCase().match(/^\.(mp4|mov|m4v|webm|mkv|mp3|m4a|aac|wav|flac|ogg|jpe?g|png|webp|gif)$/) || bad('Use a video, audio or image file.'))[0];
const upstream = async (fn) => { try { return await fn(); } catch (e) { throw e instanceof ApiError ? e : new ApiError(422, e.message); } };
function removeItem(i) {
  for (const c of all('SELECT * FROM items WHERE parent_id=?', i.id)) fs.rmSync(thumbPath(c.id), { force: true });
  const files = all('SELECT file FROM posts WHERE file IS NOT NULL AND item_id IN (SELECT id FROM items WHERE id=? OR parent_id=?)', i.id, i.id).map((p) => p.file);
  run('DELETE FROM items WHERE id=?', i.id);
  fs.rmSync(thumbPath(i.id), { force: true });
  for (const f of [i.file, ...files]) dropFile(f);
}

// [method, path, minimum role ('any' = signed in, null = public), handler]
export const routes = [
  ['POST', '/auth/signup', null, ({ body, ip, setSession }) => {
    throttle(`signup:${ip}`);
    const email = need(body.email, 'Email').toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) bad('Enter a valid email address.');
    if (String(body.password || '').length < 8) bad('Use at least 8 characters for the password.');
    if (get('SELECT 1 FROM users WHERE email=?', email)) throw new ApiError(409, 'That email already has an account. Sign in instead.');
    const u = { id: id(), email, name: need(body.name || email.split('@')[0], 'Name'), pass: hashPassword(String(body.password).slice(0, 500)), created: now() };
    tx(() => { insert('users', u); if (!body.invited) newWorkspace(u.id, u.name, body.tz); });
    setSession(newSession(u.id));
    return { ok: true };
  }],
  ['POST', '/auth/login', null, ({ body, ip, setSession }) => {
    const email = String(body.email || '').toLowerCase().trim();
    throttle(`login:${ip}`); throttle(`login:${email}`);
    const u = get('SELECT * FROM users WHERE email=?', email);
    const ok = checkPassword(String(body.password || '').slice(0, 500), u?.pass || `${'00'.repeat(16)}:${'00'.repeat(32)}`);
    if (!u || !ok) throw new ApiError(401, 'That email and password do not match.');
    tries.delete(`login:${email}`);
    setSession(newSession(u.id));
    return { ok: true };
  }],
  ['POST', '/auth/logout', null, ({ session, setSession }) => { if (session) run('DELETE FROM sessions WHERE hash=?', sha(session)); setSession(null); return { ok: true }; }],
  ['GET', '/me', 'any', ({ user }) => {
    let list = all('SELECT w.*, m.role FROM workspaces w JOIN members m ON m.ws=w.id WHERE m.user_id=? ORDER BY w.created', user.id);
    return { user, workspaces: list.map((w) => ({ ...wsOut(w), role: w.role })), features: { transcribe: !!config.whisperUrl } };
  }],
  // One line per client, and how every post is doing across all of them.
  ['GET', '/clients', 'any', ({ user }) => all("SELECT w.*, m.role, (SELECT count(*) FROM connections c WHERE c.ws=w.id AND c.platform<>'upload') accounts, (SELECT count(*) FROM posts p WHERE p.ws=w.id AND p.status='published') posts, (SELECT count(*) FROM workflows f WHERE f.ws=w.id AND f.active=1) flows FROM workspaces w JOIN members m ON m.ws=w.id WHERE m.user_id=? ORDER BY w.name COLLATE NOCASE", user.id).map((w) => ({ ...wsOut(w), role: w.role, accounts: w.accounts, posts: w.posts, flows: w.flows }))],
  ['GET', '/results', 'any', ({ user, q }) => resultsFor(mine(user), Number(q.get('days')) || 0)],
  ['POST', '/results', 'any', async ({ user }) => { const errors = []; for (const ws of mine(user, 1)) errors.push(...await refreshResults({ ws, force: true })); return { errors }; }],
  ['POST', '/workspaces', 'any', ({ user, body }) => ({ id: tx(() => newWorkspace(user.id, need(body.name, 'A name'), body.tz)) })],
  ['POST', '/invites/accept', 'any', ({ user, body }) => {
    const v = get('SELECT * FROM invites WHERE hash=? AND expires>?', sha(String(body.token)), now());
    if (!v) throw new ApiError(404, 'This invite has expired or was already used.');
    run('INSERT INTO members(ws,user_id,role) VALUES(?,?,?) ON CONFLICT DO NOTHING', v.ws, user.id, v.role);
    run('DELETE FROM invites WHERE hash=?', v.hash);
    return { id: v.ws };
  }],

  // ---- everything below is inside one workspace: /w/:ws/...
  ['PATCH', '/w/:ws', 'owner', ({ ws, body }) => {
    const r = {};
    if (body.name != null) r.name = need(body.name, 'A name');
    if (body.tz != null) r.tz = validTz(body.tz) ? body.tz : bad('Unknown time zone.');
    if (body.color != null) r.color = /^#[0-9a-f]{6}$/i.test(body.color) ? body.color : bad('Pick a color.');
    if (body.cap !== undefined) r.cap = body.cap === null || body.cap === '' ? null : Number.isInteger(Number(body.cap)) && body.cap >= 1 && body.cap <= 1000 ? Number(body.cap) : bad('Pick a limit from 1 to 1000, or leave it empty.');
    update('workspaces', ws, r);
    return wsOut(get('SELECT * FROM workspaces WHERE id=?', ws));
  }],
  ['DELETE', '/w/:ws', 'owner', ({ ws, user }) => {
    if (get('SELECT count(*) n FROM members WHERE user_id=?', user.id).n < 2) bad('This is your only client. Add another one first.');
    const w = get('SELECT logo FROM workspaces WHERE id=?', ws);
    for (const i of all('SELECT * FROM items WHERE ws=? AND parent_id IS NULL', ws)) removeItem(i);
    run('DELETE FROM workspaces WHERE id=?', ws);
    if (w.logo) fs.rmSync(path.join(MEDIA, w.logo), { force: true });
    return { ok: true };
  }],
  ['PUT', '/w/:ws/logo', 'editor', async ({ ws, req }) => {
    const tmp = await receive(req);
    try {
      if ((await probe(tmp)).kind !== 'image') bad('Use a PNG, JPG or WebP picture.');
      const { ffmpeg } = await import('./media.js');
      const name = `${id()}-logo.png`;
      await ffmpeg(['-i', tmp, '-frames:v', '1', '-vf', "scale='min(800,iw)':-1", path.join(MEDIA, name)]);
      const old = get('SELECT logo FROM workspaces WHERE id=?', ws).logo;
      update('workspaces', ws, { logo: name });
      if (old) fs.rmSync(path.join(MEDIA, old), { force: true });
    } catch (e) { throw e instanceof ApiError ? e : new ApiError(400, 'That picture could not be read.'); } finally { fs.rmSync(tmp, { force: true }); }
    return wsOut(get('SELECT * FROM workspaces WHERE id=?', ws));
  }],
  ['GET', '/w/:ws/team', 'viewer', ({ ws, role }) => ({
    members: all('SELECT u.id,u.name,u.email,m.role FROM members m JOIN users u ON u.id=m.user_id WHERE m.ws=? ORDER BY u.name', ws),
    invites: role === 'owner' ? all('SELECT id,role,label,expires FROM invites WHERE ws=? AND expires>?', ws, now()) : [],
    shares: all('SELECT id,label,created FROM shares WHERE ws=?', ws),
  })],
  ['POST', '/w/:ws/invites', 'owner', ({ ws, body }) => {
    const t = token();
    insert('invites', { hash: sha(t), id: id(), ws, role: body.role in LEVEL ? body.role : 'editor', label: String(body.label || '').slice(0, 100), expires: now() + 14 * 864e5 });
    return { url: `${config.publicUrl}/app#/join/${t}` };
  }],
  ['DELETE', '/w/:ws/invites/:id', 'owner', ({ ws, p }) => { run('DELETE FROM invites WHERE id=? AND ws=?', p.id, ws); return { ok: true }; }],
  ['PATCH', '/w/:ws/members/:id', 'owner', ({ ws, p, body, user }) => {
    if (p.id === user.id) bad('You cannot change your own role.');
    if (!(body.role in LEVEL)) bad('Unknown role.');
    run('UPDATE members SET role=? WHERE ws=? AND user_id=?', body.role, ws, p.id); return { ok: true };
  }],
  ['DELETE', '/w/:ws/members/:id', 'viewer', ({ ws, p, user, role }) => {
    if (p.id !== user.id && role !== 'owner') throw new ApiError(403, 'Only an owner can remove people.');
    if (p.id === user.id && role === 'owner' && get("SELECT count(*) n FROM members WHERE ws=? AND role='owner'", ws).n < 2) bad('Make someone else an owner first.');
    run('DELETE FROM members WHERE ws=? AND user_id=?', ws, p.id); return { ok: true };
  }],
  ['POST', '/w/:ws/shares', 'editor', ({ ws, body }) => { const t = token(); insert('shares', { id: id(), hash: sha(t), ws, label: need(body.label, 'A client name', 100), created: now() }); return { url: `${config.publicUrl}/review/${t}` }; }],
  ['DELETE', '/w/:ws/shares/:id', 'editor', ({ ws, p }) => { run('DELETE FROM shares WHERE id=? AND ws=?', p.id, ws); return { ok: true }; }],

  ['GET', '/w/:ws/connections', 'viewer', ({ ws }) => ({ platforms: Object.values(platforms).map(describe), connections: all('SELECT * FROM connections WHERE ws=? ORDER BY created', ws).map(connOut) })],
  ['POST', '/w/:ws/connections', 'editor', async ({ ws, body }) => {
    const p = platforms[body.platform];
    if (p?.auth !== 'fields') bad('Pick a platform.');
    const creds = {};
    for (const f of p.fields) { const v = String(body.fields?.[f.key] ?? '').trim().slice(0, 4000); if (!v && !f.optional) bad(`${f.label} is required.`); creds[f.key] = v; }
    const v = await upstream(() => p.verify(creds));
    return connOut(saveConnection(ws, p, { ...v, creds }));
  }],
  ['POST', '/w/:ws/connections/oauth', 'editor', ({ ws, body, user, setOauth }) => {
    const p = platforms[body.platform];
    if (p?.auth !== 'oauth') bad('Pick a platform.');
    if (!appOf(p)) bad(`${p.name} needs a developer app on this server first.`);
    const nonce = token();
    const { url, verifier } = authorizeUrl(p, sign({ n: sha(nonce), w: ws, u: user.id, p: p.id, exp: now() + 15 * 60000 }));
    setOauth(encrypt({ nonce, verifier }));
    return { url };
  }],
  ['PATCH', '/w/:ws/connections/:id', 'editor', ({ ws, p, body }) => {
    const c = row('connections', p.id, ws), pl = platforms[c.platform];
    const s = {};
    for (const f of pl.settings || []) { const v = body.settings?.[f.key]; if (v != null && v !== '') s[f.key] = f.options ? (f.options.includes(v) ? v : bad(`Unknown ${f.label}.`)) : String(v).slice(0, 500); }
    update('connections', c.id, { settings: JSON.stringify(s), ...(body.name ? { name: need(body.name, 'A name') } : {}) });
    return connOut(row('connections', c.id, ws));
  }],
  ['DELETE', '/w/:ws/connections/:id', 'editor', ({ ws, p }) => {
    const c = row('connections', p.id, ws);
    if (c.platform === 'upload') bad('The upload library stays with the workspace.');
    const files = all('SELECT file FROM posts WHERE connection_id=? AND file IS NOT NULL', c.id).map((x) => x.file);
    for (const i of all('SELECT * FROM items WHERE connection_id=?', c.id)) removeItem(i);
    run('DELETE FROM connections WHERE id=?', c.id);
    files.forEach(dropFile);
    return { ok: true };
  }],
  ['POST', '/w/:ws/connections/:id/sync', 'editor', async ({ ws, p }) => {
    const c = row('connections', p.id, ws);
    const added = await upstream(() => syncConnection(c.id));
    for (const w of all('SELECT * FROM workflows WHERE source_id=? AND active=1', c.id)) planWorkflow(w);
    pump();
    return { added };
  }],

  ['GET', '/w/:ws/items', 'viewer', ({ ws, q }) => {
    const w = ['ws=?'], a = [ws];
    if (q.get('source')) { w.push('connection_id=?'); a.push(q.get('source')); }
    if (q.get('kind')) { w.push('kind=?'); a.push(q.get('kind')); }
    if (q.get('q')) { w.push("(title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')"); const s = `%${q.get('q').replace(/[%_\\]/g, '\\$&')}%`; a.push(s, s); }
    const page = Math.max(0, Number(q.get('page')) || 0);
    const list = all(`SELECT * FROM items WHERE ${w.join(' AND ')} ORDER BY published DESC, id LIMIT 61 OFFSET ?`, ...a, page * 60);
    return { items: list.slice(0, 60).map(itemOut), more: list.length > 60 };
  }],
  ['PUT', '/w/:ws/items/upload', 'editor', async ({ ws, req, q }) => {
    const name = need(q.get('name'), 'A file name', 300), ext = extOf(name);
    const tmp = await receive(req, ext);
    const lib = get("SELECT id FROM connections WHERE ws=? AND platform='upload'", ws);
    const i = id();
    insert('items', { id: i, ws, connection_id: lib.id, external_id: i, title: name.replace(/\.\w+$/, '').replace(/[_-]+/g, ' ').trim() || 'Untitled', kind: 'video', published: now(), created: now() });
    try { await ingest(i, tmp, ext); } catch (e) { run('DELETE FROM items WHERE id=?', i); fs.rmSync(tmp, { force: true }); throw new ApiError(400, `That file could not be read. ${e.message}`.slice(0, 300)); }
    for (const w of all('SELECT * FROM workflows WHERE source_id=? AND active=1', lib.id)) planWorkflow(w);
    pump();
    return itemOut(row('items', i, ws));
  }],
  ['GET', '/w/:ws/items/:id', 'viewer', ({ ws, p }) => {
    const i = row('items', p.id, ws), root = i.parent_id ? row('items', i.parent_id, ws) : i;
    return { ...itemOut(i), url: root.file ? mediaUrl(root.file, 1) : null, captions: parse(root.captions, []), clips: all('SELECT * FROM items WHERE parent_id=? ORDER BY clip_start', i.id).map(itemOut), posts: all(`${POSTS} WHERE p.item_id=? ORDER BY p.at DESC LIMIT 100`, i.id).map(postOut) };
  }],
  ['PATCH', '/w/:ws/items/:id', 'editor', ({ ws, p, body }) => {
    const i = row('items', p.id, ws), r = {};
    if (body.title != null) r.title = need(body.title, 'A title', 500);
    if (body.description != null) r.description = String(body.description).slice(0, 10000);
    if (body.captions !== undefined) update('items', i.parent_id || i.id, { captions: body.captions?.length ? JSON.stringify(clean(body.captions)) : null });
    update('items', i.id, r);
    return itemOut(row('items', i.id, ws));
  }],
  ['DELETE', '/w/:ws/items/:id', 'editor', ({ ws, p }) => { removeItem(row('items', p.id, ws)); return { ok: true }; }],
  ['POST', '/w/:ws/items/:id/fetch', 'editor', async ({ ws, p }) => { const i = await upstream(() => ensureFile(row('items', p.id, ws))); return itemOut(i); }],
  ['PUT', '/w/:ws/items/:id/original', 'editor', async ({ ws, p, req, q }) => {
    const i = row('items', p.id, ws), ext = extOf(q.get('name'));
    if (i.parent_id) bad('Add the original to the full recording, not the clip.');
    const tmp = await receive(req, ext);
    try { await ingest(i.id, tmp, ext); } catch (e) { fs.rmSync(tmp, { force: true }); throw new ApiError(400, `That file could not be read. ${e.message}`.slice(0, 300)); }
    itemReady(i.id);
    return itemOut(row('items', i.id, ws));
  }],
  ['PUT', '/w/:ws/items/:id/captions', 'editor', async ({ ws, p, req }) => {
    const i = row('items', p.id, ws);
    let text = ''; for await (const c of req) { text += c; if (text.length > 5e6) bad('That caption file is too large.'); }
    const list = parseSubs(text);
    if (!list.length) bad('No captions were found. Use an SRT or VTT file.');
    update('items', i.parent_id || i.id, { captions: JSON.stringify(list) });
    return { captions: list };
  }],
  ['GET', '/w/:ws/items/:id/captions.srt', 'viewer', ({ ws, p, res }) => {
    const i = row('items', p.id, ws), root = i.parent_id ? row('items', i.parent_id, ws) : i;
    res.writeHead(200, { 'content-type': 'application/x-subrip; charset=utf-8', 'content-disposition': 'attachment; filename="captions.srt"' });
    res.end(toSrt(parse(root.captions, [])));
  }],
  ['POST', '/w/:ws/items/:id/transcribe', 'editor', async ({ ws, p }) => upstream(async () => {
    let i = row('items', p.id, ws); if (i.parent_id) i = row('items', i.parent_id, ws);
    i = await ensureFile(i);
    const list = await transcribe(path.join(MEDIA, i.file), path.join(TMP, id()));
    update('items', i.id, { captions: JSON.stringify(list) });
    return { captions: list };
  })],
  ['POST', '/w/:ws/items/:id/suggest', 'editor', async ({ ws, p, body }) => upstream(async () => {
    const i = await ensureFile(row('items', p.id, ws));
    if (!i.duration) bad('Clips need a video or audio file.');
    const min = Math.min(600, Math.max(3, Number(body.min) || 20)), max = Math.min(1800, Math.max(min + 1, Number(body.max) || 60));
    return { clips: await suggestClips(path.join(MEDIA, i.file), i.duration, { min, max }) };
  })],
  ['POST', '/w/:ws/items/:id/clips', 'editor', ({ ws, p, body }) => {
    const i = row('items', p.id, ws);
    if (i.parent_id) bad('Make clips from the full recording.');
    if (!i.duration) bad('Fetch the file first.');
    const made = tx(() => (Array.isArray(body.clips) ? body.clips : []).slice(0, 200).map((c, n) => {
      const s = Math.max(0, Number(c.start)), e = Math.min(i.duration, Number(c.end));
      if (!(e - s >= 0.5)) bad('A clip must be at least half a second long.');
      const k = id();
      insert('items', { id: k, ws, connection_id: i.connection_id, external_id: `clip:${k}`, parent_id: i.id, title: String(c.title || `${i.title} – part ${n + 1}`).slice(0, 500), description: i.description, kind: i.kind, link: i.link, duration: i.duration, width: i.width, height: i.height, clip_start: s, clip_end: e, status: 'ready', published: now(), created: now() });
      return k;
    }));
    return { ids: made };
  }],
  ['POST', '/w/:ws/items/:id/preview', 'editor', async ({ ws, p, body }) => upstream(async () => {
    const i = row('items', p.id, ws), root = await ensureFile(i.parent_id ? row('items', i.parent_id, ws) : i);
    const cfg = cleanTemplate(body.config);
    const { hasAudio } = await probe(path.join(MEDIA, root.file));
    const out = await render({ ...renderSource(row('items', i.id, ws), cfg), hasAudio }, cfg, 8);
    const name = `preview-${ws}${path.extname(out)}`;
    fs.renameSync(out, path.join(MEDIA, name));
    return { url: `${mediaUrl(name, 1)}?${now()}`, type: name.endsWith('.jpg') ? 'image' : name.endsWith('.mp3') ? 'audio' : 'video' };
  })],

  ['GET', '/w/:ws/templates', 'viewer', ({ ws }) => all('SELECT * FROM templates WHERE ws=? ORDER BY created', ws).map((t) => ({ id: t.id, name: t.name, config: cleanTemplate(parse(t.config)) }))],
  ['POST', '/w/:ws/templates', 'editor', ({ ws, body }) => { const t = { id: id(), ws, name: need(body.name, 'A name'), config: JSON.stringify(cleanTemplate(body.config)), created: now() }; insert('templates', t); return { id: t.id }; }],
  ['PUT', '/w/:ws/templates/:id', 'editor', ({ ws, p, body }) => { update('templates', row('templates', p.id, ws).id, { name: need(body.name, 'A name'), config: JSON.stringify(cleanTemplate(body.config)) }); return { ok: true }; }],
  ['DELETE', '/w/:ws/templates/:id', 'editor', ({ ws, p }) => { run('DELETE FROM templates WHERE id=? AND ws=?', p.id, ws); return { ok: true }; }],

  ['GET', '/w/:ws/workflows', 'viewer', ({ ws }) => all("SELECT w.*, (SELECT count(*) FROM posts p WHERE p.workflow_id=w.id AND p.status='published') done, (SELECT count(*) FROM posts p WHERE p.workflow_id=w.id AND p.status IN ('scheduled','approval','waiting')) queued FROM workflows w WHERE w.ws=? ORDER BY w.created", ws).map((w) => ({ ...wfOut(w), done: w.done, queued: w.queued }))],
  ['POST', '/w/:ws/workflows', 'editor', ({ ws, body }) => {
    const w = { id: id(), ws, ...cleanWorkflow(ws, body), active: 1, activated: now(), created: now() };
    insert('workflows', w); update('connections', w.source_id, { synced: null });
    planWorkflow(w); pump();
    return { id: w.id };
  }],
  ['PUT', '/w/:ws/workflows/:id', 'editor', ({ ws, p, body }) => {
    const old = row('workflows', p.id, ws);
    update('workflows', old.id, cleanWorkflow(ws, body));
    // Replan what has not gone out; finished posts and hand-made ones stay.
    const cfg = parse(row('workflows', old.id, ws).config);
    if (cfg.mode === 'schedule') run("DELETE FROM posts WHERE workflow_id=? AND status IN ('scheduled','approval') AND attempts=0 AND at>?", old.id, now());
    planWorkflow(row('workflows', old.id, ws)); pump();
    return { ok: true };
  }],
  ['POST', '/w/:ws/workflows/:id/active', 'editor', ({ ws, p, body }) => {
    const w = row('workflows', p.id, ws);
    // "As soon as it appears" starts fresh; a weekly plan picks up where it stopped.
    const fresh = body.active && !w.active && parse(w.config).mode === 'asap';
    update('workflows', w.id, { active: body.active ? 1 : 0, ...(fresh ? { activated: now() } : {}) });
    if (!body.active) run("DELETE FROM posts WHERE workflow_id=? AND status IN ('scheduled','approval') AND at>?", w.id, now());
    else { planWorkflow(row('workflows', w.id, ws)); pump(); }
    return { ok: true };
  }],
  ['DELETE', '/w/:ws/workflows/:id', 'editor', ({ ws, p }) => { const w = row('workflows', p.id, ws); run("DELETE FROM posts WHERE workflow_id=? AND status IN ('scheduled','approval','waiting')", w.id); run('DELETE FROM workflows WHERE id=?', w.id); return { ok: true }; }],
  ['GET', '/w/:ws/workflows/:id/candidates', 'viewer', ({ ws, p }) => { const w = row('workflows', p.id, ws); return candidates(w, { ...parse(w.config), order: 'newest' }, { everything: true }).slice(0, 200).map(itemOut); }],
  ['POST', '/w/:ws/workflows/:id/run', 'editor', ({ ws, p, body }) => {
    const w = row('workflows', p.id, ws), cfg = parse(w.config);
    const at = Number(body.at) > now() ? Number(body.at) : now();
    const gap = Math.max(0, Number(body.gapHours) || 0) * 3600000;
    const ids = tx(() => (body.itemIds || []).slice(0, 500).flatMap((i, n) => makePosts(w, cfg, row('items', i, ws), at + n * gap, cfg.approval ? 'approval' : 'scheduled')));
    pump();
    return { created: ids.length };
  }],

  ['GET', '/w/:ws/posts', 'viewer', ({ ws, q }) => {
    const w = ['p.ws=?'], a = [ws];
    if (q.get('from')) { w.push('p.at>=?'); a.push(Number(q.get('from'))); }
    if (q.get('to')) { w.push('p.at<?'); a.push(Number(q.get('to'))); }
    if (q.get('status')) { const s = q.get('status').split(','); w.push(`p.status IN (${s.map(() => '?')})`); a.push(...s); }
    return all(`${POSTS} WHERE ${w.join(' AND ')} ORDER BY p.at ${q.get('dir') === 'asc' ? 'ASC' : 'DESC'} LIMIT 1000`, ...a).map(postOut);
  }],
  ['POST', '/w/:ws/posts', 'editor', ({ ws, body }) => {
    const items = (body.itemIds || []).slice(0, 500).map((i) => row('items', i, ws));
    const destinations = (body.destinations || []).map((d) => { const c = row('connections', d.connectionId, ws); if (!platforms[c.platform].roles.includes('destination')) bad(`${c.name} cannot be posted to.`); return { connectionId: c.id, fit: !!d.fit, templateId: d.templateId, title: d.title, description: d.description }; });
    if (!items.length || !destinations.length) bad('Pick at least one item and one channel.');
    const at = Number(body.at) > now() ? Number(body.at) : now(), gap = Math.max(0, Number(body.gapHours) || 0) * 3600000;
    const n = tx(() => items.flatMap((i, k) => makePosts({ ws }, { destinations }, i, at + k * gap, body.approval ? 'approval' : 'scheduled'))).length;
    pump();
    return { created: n };
  }],
  ['PATCH', '/w/:ws/posts/:id', 'editor', ({ ws, p, body }) => {
    const x = row('posts', p.id, ws), r = {};
    if (!['scheduled', 'approval', 'waiting', 'failed', 'canceled'].includes(x.status)) throw new ApiError(409, 'This post has already gone out.');
    if (body.title != null) r.title = need(body.title, 'A title', 1000);
    if (body.description != null) r.description = String(body.description).slice(0, 10000);
    if (body.at != null) r.at = Number(body.at) || bad('Pick a time.');
    if (body.templateId !== undefined) r.template_id = body.templateId ? row('templates', body.templateId, ws).id : null;
    update('posts', x.id, r);
    return { ok: true };
  }],
  ['POST', '/w/:ws/posts/:id/:action', 'editor', ({ ws, p }) => {
    const x = row('posts', p.id, ws);
    const go = { approve: [['approval'], { status: 'scheduled', at: Math.max(x.at, now()) }], now: [['scheduled', 'approval', 'waiting'], { status: 'scheduled', at: now() }], retry: [['failed', 'canceled'], { status: 'scheduled', at: now(), attempts: 0, error: null }], cancel: [['scheduled', 'approval', 'waiting', 'rendering'], { status: 'canceled' }] }[p.action];
    if (!go) throw new ApiError(404, 'That was not found.');
    if (!go[0].includes(x.status)) throw new ApiError(409, 'This post has already moved on. Refresh to see where it is.');
    update('posts', x.id, go[1]); pump();
    return { ok: true };
  }],
  ['DELETE', '/w/:ws/posts/:id', 'editor', ({ ws, p }) => { const x = row('posts', p.id, ws); if (['rendering', 'publishing'].includes(x.status)) throw new ApiError(409, 'This post is being sent right now.'); run('DELETE FROM posts WHERE id=?', x.id); dropFile(x.file); return { ok: true }; }],
  ['GET', '/w/:ws/stats', 'viewer', ({ ws }) => {
    const since = now() - 30 * 864e5;
    return {
      status: Object.fromEntries(all('SELECT status, count(*) n FROM posts WHERE ws=? GROUP BY status', ws).map((r) => [r.status, r.n])),
      items: get('SELECT count(*) n FROM items WHERE ws=?', ws).n, workflows: get('SELECT count(*) n FROM workflows WHERE ws=? AND active=1', ws).n,
      channels: all("SELECT c.name, c.platform, count(*) n FROM posts p JOIN connections c ON c.id=p.connection_id WHERE p.ws=? AND p.status='published' AND p.published>? GROUP BY c.id ORDER BY n DESC", ws, since),
      published30: get("SELECT count(*) n FROM posts WHERE ws=? AND status='published' AND published>?", ws, since).n,
    };
  }],

  ['GET', '/w/:ws/results', 'viewer', ({ ws, q }) => resultsFor(ws, Number(q.get('days')) || 0)],
  ['POST', '/w/:ws/results', 'editor', async ({ ws }) => ({ errors: await refreshResults({ ws, force: true }) })],
  ['GET', '/w/:ws/pages', 'viewer', ({ ws }) => all("SELECT b.*, (SELECT COALESCE(sum(n),0) FROM bio_hits h WHERE h.bio=b.id AND h.target='') views, (SELECT COALESCE(sum(n),0) FROM bio_hits h WHERE h.bio=b.id AND h.target<>'') clicks FROM bios b WHERE b.ws=? ORDER BY b.created", ws).map((b) => ({ id: b.id, slug: b.slug, url: `${config.publicUrl}/@${b.slug}`, config: parse(b.config), views: b.views, clicks: b.clicks }))],
  ['POST', '/w/:ws/pages', 'editor', ({ ws, body }) => { const b = { id: id(), ws, ...cleanBio(body), created: now() }; freeSlug(b.slug); insert('bios', b); return { id: b.id }; }],
  ['PUT', '/w/:ws/pages/:id', 'editor', ({ ws, p, body }) => { const o = row('bios', p.id, ws), b = cleanBio(body); freeSlug(b.slug, o.id); update('bios', o.id, b); return { ok: true }; }],
  ['DELETE', '/w/:ws/pages/:id', 'editor', ({ ws, p }) => { run('DELETE FROM bios WHERE id=? AND ws=?', p.id, ws); return { ok: true }; }],
  ['GET', '/w/:ws/pages/:id', 'viewer', ({ ws, p }) => { const b = row('bios', p.id, ws); return { ...bioStats(b), stories: all('SELECT s.id,s.label,s.link,s.expires FROM stories s WHERE s.bio=? AND s.expires>? ORDER BY s.created DESC', b.id, now()) }; }],
  ['POST', '/w/:ws/pages/:id/stories', 'editor', async ({ ws, p, body }) => {
    const b = row('bios', p.id, ws), i = row('items', body.itemId, ws);
    await upstream(() => ensureFile(i.parent_id ? row('items', i.parent_id, ws) : i));
    insert('stories', { id: id(), bio: b.id, item_id: i.id, label: String(body.label || i.title).slice(0, 100), link: body.link ? cleanLink(body.link) : null, expires: now() + Math.min(365, Math.max(1, Number(body.days) || 7)) * 864e5, created: now() });
    return { ok: true };
  }],
  ['DELETE', '/w/:ws/pages/:id/stories/:story', 'editor', ({ ws, p }) => { run('DELETE FROM stories WHERE id=? AND bio=?', p.story, row('bios', p.id, ws).id); return { ok: true }; }],

  // ---- client review links: no account needed, only posts waiting for approval
  ['GET', '/review/:token', null, ({ p }) => {
    const w = get('SELECT w.* FROM shares s JOIN workspaces w ON w.id=s.ws WHERE s.hash=?', sha(p.token));
    if (!w) throw new ApiError(404, 'This review link is no longer active.');
    return { workspace: { name: w.name, color: w.color, tz: w.tz, logo: w.logo ? mediaUrl(w.logo, 1) : null }, posts: all(`${POSTS} WHERE p.ws=? AND p.status='approval' ORDER BY p.at LIMIT 200`, w.id).map((x) => {
      const i = get('SELECT * FROM items WHERE id=?', x.itemId), r = i.parent_id ? get('SELECT * FROM items WHERE id=?', i.parent_id) : i;
      return { id: x.id, title: x.title, description: x.description, at: x.at, channel: x.channel, platform: x.platform, kind: x.kind, media: r.file ? mediaUrl(r.file, 1) : null, start: i.clip_start, end: i.clip_end };
    }) };
  }],
  ['POST', '/review/:token/:id/:action', null, ({ p, body }) => {
    const s = get('SELECT ws FROM shares WHERE hash=?', sha(p.token));
    if (!s) throw new ApiError(404, 'This review link is no longer active.');
    const x = row('posts', p.id, s.ws);
    if (x.status !== 'approval') throw new ApiError(409, 'This post was already reviewed.');
    if (p.action === 'approve') update('posts', x.id, { status: 'scheduled', at: Math.max(x.at, now()) });
    else if (p.action === 'reject') update('posts', x.id, { status: 'canceled', error: `Client asked for changes: ${String(body.note || 'no note left').slice(0, 500)}` });
    else throw new ApiError(404, 'That was not found.');
    pump();
    return { ok: true };
  }],
];

export function saveConnection(ws, p, a) {
  const old = a.externalId && get('SELECT * FROM connections WHERE ws=? AND platform=? AND external_id=?', ws, p.id, String(a.externalId));
  const r = { name: String(a.name || p.name).slice(0, 200), external_id: a.externalId ? String(a.externalId) : null, creds: encrypt(a.creds), status: 'ok', error: null };
  if (old) { update('connections', old.id, r); return get('SELECT * FROM connections WHERE id=?', old.id); }
  const { cap } = get('SELECT cap FROM workspaces WHERE id=?', ws);
  if (cap && get('SELECT count(*) n FROM connections WHERE ws=? AND platform=?', ws, p.id).n >= cap) throw new ApiError(409, `This client can have ${cap} ${p.name} ${cap === 1 ? 'account' : 'accounts'}. The owner can raise the limit under Clients.`);
  const c = { id: id(), ws, platform: p.id, ...r, created: now() };
  insert('connections', c);
  return get('SELECT * FROM connections WHERE id=?', c.id);
}
export function access(user, ws, min) {
  const m = get('SELECT role FROM members WHERE ws=? AND user_id=?', ws, user.id);
  if (!m) throw new ApiError(404, 'That client was not found.');
  if (LEVEL[m.role] < LEVEL[min]) throw new ApiError(403, 'Your role does not allow that.');
  return m.role;
}
export { finishOauth, decrypt };
