import fs from 'node:fs';
import path from 'node:path';
import { config, MEDIA, TMP } from './config.js';
import { all, get, run, insert, update, tx } from './db.js';
import { id, now, parse, sign, sha } from './util.js';
import { platforms, credsFor } from './platforms/index.js';
import { download, safe, raw } from './net.js';
import { probe, thumbnail, render, cleanTemplate } from './media.js';
import { nextSlots } from './schedule.js';

export const thumbPath = (i) => path.join(MEDIA, `${i}.jpg`);
const MIME = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };
export const mimeOf = (f) => MIME[path.extname(f).toLowerCase()] || 'application/octet-stream';
const EXT = { 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm', 'audio/mpeg': '.mp3', 'audio/mp3': '.mp3', 'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a', 'audio/wav': '.wav', 'audio/ogg': '.ogg', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const okExt = (n) => { const e = path.extname(n || '').toLowerCase(); return MIME[e] ? e : null; };
export const mediaUrl = (file, days = 7) => `${config.publicUrl}/m/${sign({ f: file, ...(days ? { exp: Date.now() + days * 864e5 } : {}) })}`;
const later = (ms) => now() + ms;

export function ingest(itemId, tmpFile, ext) {
  return (async () => {
    const info = await probe(tmpFile);
    const file = `${itemId}-${id()}${ext || { video: '.mp4', audio: '.mp3', image: '.jpg' }[info.kind]}`;
    const old = get('SELECT file FROM items WHERE id=?', itemId)?.file;
    fs.renameSync(tmpFile, path.join(MEDIA, file));
    let thumb = false;
    try { thumb = await thumbnail(path.join(MEDIA, file), info, thumbPath(itemId)); } catch { /* a missing preview picture is not a failure */ }
    update('items', itemId, { file, kind: info.kind, duration: info.duration, width: info.width, height: info.height, thumb: thumb ? 1 : 0, status: 'ready', error: null });
    if (old && old !== file) dropFile(old);
    return get('SELECT * FROM items WHERE id=?', itemId);
  })();
}
export function dropFile(f) { if (f && !get('SELECT 1 FROM items WHERE file=? UNION SELECT 1 FROM posts WHERE file=?', f, f)) fs.rmSync(path.join(MEDIA, f), { force: true }); }

const fetching = new Map();
/** Make sure an item's original is on this server. */
export function ensureFile(item) {
  item = get('SELECT * FROM items WHERE id=?', item.id);
  if (item.status === 'ready' && item.file) return Promise.resolve(item);
  if (item.status === 'await') return Promise.reject(Object.assign(new Error('Waiting for the original file.'), { hold: true }));
  if (!fetching.has(item.id)) {
    fetching.set(item.id, (async () => {
      const tmp = path.join(TMP, id());
      try {
        const conn = get('SELECT * FROM connections WHERE id=?', item.connection_id);
        const p = platforms[conn.platform];
        const creds = await credsFor(conn);
        // Links on some platforms expire, so ask for a fresh one first.
        let src = parse(item.source, {});
        if (!src.authed) { try { src = (await p.list({ creds, conn, settings: parse(conn.settings, {}) })).find((x) => x.externalId === item.external_id) || src; } catch { /* use the stored link */ } }
        if (!src.url) throw new Error('The source no longer offers this file.');
        const post = conn.platform === 'dropbox';
        const headers = { ...(src.authed ? { authorization: `Bearer ${creds.access_token}` } : {}), ...src.headers };
        const got = await download(src.url, tmp, { headers, fetcher: src.authed ? (u, o) => raw(u, { ...o, method: post ? 'POST' : 'GET' }) : safe });
        return await ingest(item.id, tmp, EXT[got.type.split(';')[0].trim()] || okExt(new URL(src.url).pathname));
      } catch (e) {
        fs.rmSync(tmp, { force: true });
        update('items', item.id, { error: e.message });
        throw e;
      }
    })().finally(() => fetching.delete(item.id)));
  }
  return fetching.get(item.id);
}

export async function syncConnection(connId) {
  const conn = get('SELECT * FROM connections WHERE id=?', connId);
  const p = conn && platforms[conn.platform];
  if (!p?.list) return 0;
  update('connections', connId, { synced: now() });
  try {
    const list = await p.list({ creds: await credsFor(conn), conn, settings: parse(conn.settings, {}) });
    let n = 0;
    tx(() => {
      for (const x of list) {
        const r = run(`INSERT INTO items(id,ws,connection_id,external_id,title,description,kind,link,source,duration,status,error,published,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(connection_id,external_id) DO NOTHING`,
          id(), conn.ws, conn.id, String(x.externalId), x.title.slice(0, 500), x.description || '', x.kind, x.link || null, JSON.stringify({ url: x.url, authed: x.authed, headers: x.headers }), x.duration || null, x.await ? 'await' : 'remote', x.await || null, x.published || now(), now());
        n += Number(r.changes);
      }
    });
    update('connections', connId, { status: 'ok', error: null });
    return n;
  } catch (e) {
    update('connections', connId, { status: 'error', error: e.message });
    throw e;
  }
}

export function fill(tpl, item, extra = {}) {
  const v = { title: item.title, description: item.description, link: item.link || '', date: new Date(item.published).toISOString().slice(0, 10), firstline: item.description.split('\n')[0], hashtags: (item.description.match(/#[\p{L}\p{N}_]+/gu) || []).join(' '), ...extra };
  return tpl.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m)).trim();
}
const words = (s) => (s || '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
export function matches(item, f = {}) {
  const text = `${item.title}\n${item.description}`.toLowerCase();
  const inc = words(f.include), exc = words(f.exclude);
  return !(inc.length && !inc.some((w) => text.includes(w))) && !exc.some((w) => text.includes(w))
    && !(f.kinds?.length && !f.kinds.includes(item.kind))
    && !(f.min && item.duration != null && item.duration < f.min) && !(f.max && item.duration != null && item.duration > f.max);
}
export function makePosts(wf, cfg, item, at, status) {
  const out = [];
  cfg.destinations.forEach((d, i) => {
    const c = get('SELECT * FROM connections WHERE id=? AND ws=?', d.connectionId, wf.ws);
    if (!c) return;
    const tpl = d.templateId && get('SELECT id FROM templates WHERE id=? AND ws=?', d.templateId, wf.ws)?.id;
    const row = { id: id(), ws: wf.ws, workflow_id: wf.id || null, item_id: item.id, connection_id: c.id, template_id: tpl || null, title: fill(d.title || '{title}', item).slice(0, 1000) || item.title, description: fill(d.description ?? '{description}', item).slice(0, 10000), status, fit: d.fit ? 1 : 0, at: at + i * (cfg.stagger || 0) * 60000, created: now() };
    if (wf.id && get('SELECT 1 FROM posts WHERE workflow_id=? AND item_id=? AND connection_id=?', wf.id, item.id, c.id)) return;
    insert('posts', row);
    out.push(row.id);
  });
  return out;
}
/** Items in a workflow's source that it has not used yet. */
export function candidates(wf, cfg, { everything } = {}) {
  const which = everything || cfg.content === 'both' ? '' : cfg.content === 'existing' ? 'AND i.published < ?' : 'AND i.published >= ?';
  return all(`SELECT i.* FROM items i WHERE i.connection_id=? AND i.ws=? ${which} AND NOT EXISTS(SELECT 1 FROM posts p WHERE p.workflow_id=? AND p.item_id=i.id) ORDER BY i.published ${cfg.order === 'newest' ? 'DESC' : 'ASC'}`,
    wf.source_id, wf.ws, ...(which ? [wf.activated] : []), wf.id).filter((i) => matches(i, cfg.filters));
}
export function planWorkflow(wf) {
  const cfg = parse(wf.config);
  if (!wf.active || cfg.mode === 'manual' || !cfg.destinations.length) return 0;
  const status = cfg.approval ? 'approval' : 'scheduled';
  return tx(() => {
    if (cfg.mode === 'asap') {
      const list = candidates(wf, { ...cfg, content: 'new' });
      for (const i of list) makePosts(wf, cfg, i, now(), status);
      return list.length;
    }
    // Keep the calendar filled two weeks ahead, so edits to the plan still matter.
    const horizon = later(14 * 864e5);
    const tz = get('SELECT tz FROM workspaces WHERE id=?', wf.ws).tz;
    const taken = new Set(all('SELECT DISTINCT at FROM posts WHERE workflow_id=? AND at>?', wf.id, now()).map((r) => r.at));
    const list = candidates(wf, cfg);
    const slots = nextSlots(cfg.slots, tz, now(), list.length, taken).filter((t) => t < horizon);
    slots.forEach((t, n) => makePosts(wf, cfg, list[n], t, status));
    return slots.length;
  });
}

export function renderSource(item, tpl, post) {
  const ws = get('SELECT * FROM workspaces WHERE id=?', item.ws);
  const root = item.parent_id ? get('SELECT * FROM items WHERE id=?', item.parent_id) : item;
  const cover = item.kind === 'audio' && root.thumb ? thumbPath(root.id) : null;
  return { file: path.join(MEDIA, root.file), kind: root.kind, width: root.width, height: root.height, duration: root.duration, hasAudio: true, start: item.clip_start, end: item.clip_end, captions: parse(root.captions, []), cover, logo: ws.logo && path.join(MEDIA, ws.logo), headline: tpl.headline ? fill(tpl.headline, item, { title: post?.title || item.title }) : '' };
}
/** The shape a platform wants, if this video is not already close to it. */
function reshape(post, p, i) {
  if (!post.fit || !p.shape || i.kind !== 'video' || !i.width || !i.height) return null;
  const [w, h] = p.shape.split(':');
  return Math.abs(i.width / i.height - w / h) < 0.06 ? null : { aspect: p.shape, captions: false, loudness: false };
}
async function produce(post, item, p) {
  const clip = item.clip_end != null;
  const root = clip ? get('SELECT * FROM items WHERE id=?', item.parent_id) : item;
  const ready = await ensureFile(root);
  const t = post.template_id && get('SELECT config FROM templates WHERE id=?', post.template_id);
  const full = path.join(MEDIA, ready.file);
  const auto = !t && reshape(post, p, ready);
  if (!t && !clip && !auto) return { file: full, temp: false, info: ready };
  const cfg = auto ? cleanTemplate(auto) : t ? cleanTemplate(parse(t.config)) : cleanTemplate({ aspect: 'original', captions: false, loudness: false });
  const cur = get('SELECT * FROM items WHERE id=?', item.id);
  const info = await probe(full);
  const file = await render({ ...renderSource(cur, cfg, post), hasAudio: info.hasAudio }, cfg);
  return { file, temp: true, info: await probe(file) };
}

const RETRY = [2, 10, 45];
async function runPost(post) {
  const item = get('SELECT * FROM items WHERE id=?', post.item_id);
  const conn = get('SELECT * FROM connections WHERE id=?', post.connection_id);
  const p = platforms[conn.platform];
  let out, sent = false;
  try {
    out = await produce(post, item, p);
    const mime = mimeOf(out.file), kind = mime.split('/')[0], size = fs.statSync(out.file).size;
    if (!p.media.includes(kind)) throw Object.assign(new Error(`${p.name} does not take ${kind} files. ${kind === 'audio' ? 'Pick a template to turn the sound into a video.' : 'Pick another item or template.'}`), { fatal: true });
    if (p.maxMb && size > p.maxMb * 1024 * 1024) throw Object.assign(new Error(`${p.name} accepts files up to ${p.maxMb} MB; this one is ${Math.ceil(size / 1048576)} MB.`), { fatal: true });
    // The platform may fetch the file later, so publish it from the media folder.
    let name = path.basename(out.file), keep = !out.temp;
    if (out.temp) { name = `p-${post.id}-${id()}${path.extname(out.file)}`; fs.renameSync(out.file, path.join(MEDIA, name)); out.file = path.join(MEDIA, name); }
    // Still allowed? Someone may have cancelled while the video was rendering.
    if (run("UPDATE posts SET status='publishing' WHERE id=? AND status='rendering'", post.id).changes === 0) { if (out.temp) fs.rmSync(out.file, { force: true }); return; }
    const creds = await credsFor(conn);
    sent = true;
    const r = await p.publish({ creds, conn, settings: parse(conn.settings, {}), post, file: out.file, mime, size, ext: path.extname(out.file), info: out.info, publicUrl: mediaUrl(name, conn.platform === 'feed' ? 0 : 7), keepFile: async () => { keep = true; update('posts', post.id, { file: name }); } });
    update('posts', post.id, { status: 'published', url: r.url || null, remote_id: r.id || null, published: now(), error: null });
    // Links handed to webhooks and slow platforms stay alive for a week.
    if (!keep) update('posts', post.id, { file: name });
  } catch (e) {
    if (out?.temp) fs.rmSync(out.file, { force: true });
    if (e.hold) return update('posts', post.id, { status: 'waiting', error: e.message });
    const n = post.attempts + 1;
    // Once a platform has the upload, a timeout may still have worked. Do not post twice.
    const unsure = sent && !e.status && /Could not reach|still processing/.test(e.message);
    const again = !e.fatal && !unsure && n <= RETRY.length && !(e.status >= 400 && e.status < 500 && e.status !== 429);
    update('posts', post.id, { status: again ? 'scheduled' : 'failed', attempts: n, at: again ? later(RETRY[n - 1] * 60000) : post.at, file: null, error: unsure ? `${e.message}. It may have been posted: check the channel before trying again.` : e.message });
  }
}

let active = 0;
export function pump() {
  while (active < config.renderJobs) {
    const post = get("SELECT p.* FROM posts p WHERE p.status='scheduled' AND p.at<=? ORDER BY p.at LIMIT 1", now());
    if (!post) return;
    run("UPDATE posts SET status='rendering' WHERE id=?", post.id);
    active++;
    runPost(post).catch((e) => update('posts', post.id, { status: 'failed', error: e.message })).finally(() => { active--; pump(); });
  }
}
/** Release posts that were waiting for an original. */
export function itemReady(itemId) {
  run("UPDATE posts SET status='scheduled', error=NULL, at=MAX(at,?) WHERE status='waiting' AND item_id IN (SELECT id FROM items WHERE id=? OR parent_id=?)", now(), itemId, itemId);
  pump();
}

let syncing = false;
export async function syncAll() {
  if (syncing) return;
  syncing = true;
  try {
    for (const { id: c } of all("SELECT DISTINCT c.id FROM connections c JOIN workflows w ON w.source_id=c.id AND w.active=1 WHERE c.platform<>'upload' AND (c.synced IS NULL OR c.synced<?)", now() - config.syncMinutes * 60000)) {
      try { await syncConnection(c); } catch (e) { console.error(`sync ${c}: ${e.message}`); }
    }
    for (const wf of all('SELECT * FROM workflows WHERE active=1')) { try { planWorkflow(wf); } catch (e) { console.error(`plan ${wf.id}: ${e.message}`); } }
  } finally { syncing = false; }
}
function tidy() {
  run('DELETE FROM sessions WHERE expires<?', now());
  run('DELETE FROM invites WHERE expires<?', now());
  for (const p of all("SELECT p.id, p.file FROM posts p JOIN connections c ON c.id=p.connection_id WHERE p.file IS NOT NULL AND c.platform<>'feed' AND p.published<?", now() - 8 * 864e5)) {
    update('posts', p.id, { file: null });
    dropFile(p.file);
  }
}
export function start() {
  // Work that was cut off by a restart: rendering is safe to redo, sending is not.
  run("UPDATE posts SET status='scheduled' WHERE status='rendering'");
  run("UPDATE posts SET status='failed', error='The server restarted while this was being sent. Check the channel before trying again.' WHERE status='publishing'");
  fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });
  const tick = () => { syncAll().then(pump); };
  tick();
  const results = () => import('./results.js').then((m) => m.refreshResults()).then((e) => e.forEach((x) => console.error(`results ${x}`)), (e) => console.error(`results: ${e.message}`));
  return [setInterval(results, 15 * 60000), setInterval(pump, 5000), setInterval(tick, 60000), setInterval(tidy, 3600000)];
}
export { sha };
