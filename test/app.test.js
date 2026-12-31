import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'op-'));
for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete process.env[k];
Object.assign(process.env, { DATA_DIR: dir, ALLOW_PRIVATE_NET: '1', PORT: '38911', PUBLIC_URL: 'http://127.0.0.1:38911', WHISPER_URL: 'http://127.0.0.1:38912/whisper' });
const { server } = await import('../src/server.js');
const { start, planWorkflow, pump } = await import('../src/engine.js');
const { get, run, all } = await import('../src/db.js');
const { parseSubs, phrases, buildAss, toSrt } = await import('../src/captions.js');
const { planClips, cleanTemplate, probe } = await import('../src/media.js');
const { nextSlots, toUtc } = await import('../src/schedule.js');
const { isPrivate } = await import('../src/net.js');
const { parseFeed } = await import('../src/platforms/open.js');

const seen = { hooks: [], media: [], statuses: [] };
let failHook = 0, timers;
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
const feedBody = () => `<?xml version="1.0"?><rss><channel><title>Test &amp; Show</title>
<item><title>Old one</title><guid>e1</guid><pubDate>Mon, 01 Jan 2024 09:00:00 GMT</pubDate><description><![CDATA[<p>First #news</p>]]></description><enclosure url="http://127.0.0.1:38912/a.mp3" type="audio/mpeg"/></item>
<item><title>Trailer</title><guid>e2</guid><pubDate>${new Date(Date.now() + 60000).toUTCString()}</pubDate><enclosure url="http://127.0.0.1:38912/a.mp3" type="audio/mpeg"/></item>
<item><title>New {one}</title><guid>e3</guid><pubDate>${new Date(Date.now() + 60000).toUTCString()}</pubDate><description>Second #tips</description><enclosure url="http://127.0.0.1:38912/a.mp3" type="audio/mpeg"/></item></channel></rss>`;
const mock = http.createServer(async (q, r) => {
  const chunks = []; for await (const c of q) chunks.push(c);
  const body = Buffer.concat(chunks), json = (o, s = 200) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
  if (q.url === '/feed') { r.writeHead(200, { 'content-type': 'application/rss+xml' }); return r.end(feedBody()); }
  if (q.url === '/a.mp3') { r.writeHead(200, { 'content-type': 'audio/mpeg' }); return r.end(fs.readFileSync(path.join(dir, 'a.mp3'))); }
  if (q.url === '/hook') { if (failHook-- > 0) return json({}, 500); seen.hooks.push({ body: JSON.parse(body), sig: q.headers['x-onpurpose-signature'] }); return json({}); }
  if (q.url === '/whisper') return json({ segments: [{ start: 0, end: 2, text: ' Hello there' }] });
  if (q.url.endsWith('verify_credentials')) return q.headers.authorization === 'Bearer good' ? json({ id: '9', username: 'me' }) : json({ error: 'The access token is invalid' }, 401);
  if (q.url === '/api/v2/media') { seen.media.push(body.length); return json({ id: 'm1', url: null }, 202); }
  if (q.url === '/api/v1/media/m1') return json({ id: 'm1', url: 'x' });
  if (q.url === '/api/v1/statuses/s1') return json({ favourites_count: 12, replies_count: 3 });
  if (q.url === '/api/v1/statuses') { seen.statuses.push(JSON.parse(body)); return json({ id: 's1', url: 'http://127.0.0.1:38912/@me/s1' }); }
  json({ error: 'no' }, 404);
});
function client() {
  let cookie = '';
  return async (method, p, body, o = {}) => {
    const file = Buffer.isBuffer(body);
    const r = await fetch(`http://127.0.0.1:38911/api${p}`, { method, headers: { cookie, ...(o.bare ? {} : { 'x-onpurpose': '1' }), 'content-type': file ? 'application/octet-stream' : 'application/json' }, body: method === 'GET' ? undefined : file ? body : JSON.stringify(body || {}) });
    const c = r.headers.getSetCookie()[0]; if (c) cookie = c.split(';')[0];
    return { status: r.status, ...(await r.json().then((j) => (Array.isArray(j) ? { list: j } : j), () => ({}))) };
  };
}
const until = async (fn, what) => { for (let i = 0; i < 150; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } assert.fail(`timed out: ${what} ${JSON.stringify(all('SELECT title,status,error FROM posts'))}`); };
const me = client(); let W, lib, tpl, hook, masto, video;

before(async () => {
  ff('-f', 'lavfi', '-i', 'sine=f=300:d=4', path.join(dir, 'a.mp3'));
  // Sound with a one-second gap at 4s and at 9s.
  ff('-f', 'lavfi', '-i', 'testsrc2=s=640x360:d=14:r=24', '-f', 'lavfi', '-i', "aevalsrc='if(between(t,4,5)+between(t,9,10),0,0.3*sin(2*PI*220*t))':d=14", '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', path.join(dir, 'v.mp4'));
  ff('-f', 'lavfi', '-i', 'color=red:s=300x200:d=1', '-frames:v', '1', path.join(dir, 'i.png'));
  await new Promise((r) => mock.listen(38912, '127.0.0.1', r));
  await new Promise((r) => server.listen(38911, '127.0.0.1', r));
  timers = start();
});
after(() => { timers.forEach(clearInterval); server.close(); server.closeAllConnections(); mock.close(); mock.closeAllConnections(); fs.rmSync(dir, { recursive: true, force: true }); });

test('captions, clips, slots and feeds are worked out correctly', () => {
  const s = parseSubs('WEBVTT\n\n00:01.000 --> 00:03.500\n<b>Hi</b> you\n\n2\n01:00:00,000 --> 01:00:01,000\nLater');
  assert.deepEqual(s, [{ s: 1, e: 3.5, t: 'Hi you' }, { s: 3600, e: 3601, t: 'Later' }]);
  assert.deepEqual(parseSubs(toSrt(s)), s);
  assert.equal(phrases([{ s: 0, e: 4, t: 'a b c d' }], 2)[1].s, 2);
  const ass = buildAss({ w: 100, h: 100, captions: [{ s: 0, e: 1, t: '{\\pos(1,1)}x' }], headline: '', duration: 1, cfg: cleanTemplate() });
  assert.ok(!ass.includes('{') && !ass.includes('\\pos'));
  assert.deepEqual(planClips([10, 25, 33, 70], 80, 20, 40).map((c) => [c.start, c.end]), [[0, 33], [33, 70]]);
  // New York moves its clocks on 8 March 2026.
  assert.equal(new Date(toUtc(2026, 3, 7, 9, 0, 'America/New_York')).toISOString(), '2026-03-07T14:00:00.000Z');
  assert.equal(new Date(toUtc(2026, 3, 8, 9, 0, 'America/New_York')).toISOString(), '2026-03-08T13:00:00.000Z');
  const from = Date.UTC(2026, 0, 5, 12); // a Monday
  assert.deepEqual(nextSlots([{ day: 1, time: '09:00' }, { day: 3, time: '18:30' }], 'UTC', from, 2).map((t) => new Date(t).toISOString()), ['2026-01-07T18:30:00.000Z', '2026-01-12T09:00:00.000Z']);
  assert.equal(parseFeed(feedBody()).items[0].description, 'First #news');
  assert.equal(cleanTemplate({ accent: 'red;[x]', aspect: '../' }).accent, '#ff5a36');
});
test('private addresses are recognised', () => {
  for (const a of ['127.0.0.1', '10.1.1.1', '169.254.169.254', '::1', '::ffff:127.0.0.1', 'fd00::1', '::ffff:7f00:1']) assert.ok(isPrivate(a), a);
  for (const a of ['8.8.8.8', '2606:4700::1111']) assert.ok(!isPrivate(a), a);
});
const stranger = client();
test('accounts, workspaces and roles', async () => {
  assert.equal((await me('GET', '/me')).status, 401);
  assert.equal((await me('POST', '/auth/signup', { email: 'a@b.co', password: 'short' })).status, 400);
  assert.equal((await me('POST', '/auth/signup', { email: 'a@b.co', password: 'longenough', name: 'Ann' }, { bare: true })).status, 403);
  assert.equal((await me('POST', '/auth/signup', { email: 'a@b.co', password: 'longenough', name: 'Ann', tz: 'Europe/Paris' })).status, 200);
  const m = await me('GET', '/me'); W = `/w/${m.workspaces[0].id}`;
  assert.equal(m.workspaces[0].tz, 'Europe/Paris');
  await stranger('POST', '/auth/signup', { email: 'z@b.co', password: 'longenough' });
  const bo = client(); await bo('POST', '/auth/signup', { email: 'b@b.co', password: 'longenough' });
  assert.equal((await bo('GET', `${W}/items`)).status, 404);
  const inv = await me('POST', `${W}/invites`, { role: 'viewer' }), t = inv.url.split('/').pop();
  assert.equal((await bo('POST', '/invites/accept', { token: t })).status, 200);
  assert.equal((await bo('POST', '/invites/accept', { token: t })).status, 404);
  assert.equal((await bo('GET', `${W}/items`)).status, 200);
  assert.equal((await bo('POST', `${W}/templates`, { name: 'x' })).status, 403);
  assert.equal((await client()('POST', '/auth/login', { email: 'a@b.co', password: 'wrong-one' })).status, 401);
});
test('upload, clip, caption and render for real', async () => {
  video = await me('PUT', `${W}/items/upload?name=my_video.mp4`, fs.readFileSync(path.join(dir, 'v.mp4')));
  assert.equal(video.status, 'ready'); assert.equal(video.title, 'my video'); assert.equal(video.width, 640);
  assert.equal((await me('PUT', `${W}/items/upload?name=x.mp4`, Buffer.from('not a video'))).status, 400);
  assert.equal((await me('PUT', `${W}/items/upload?name=x.exe`, Buffer.from('MZ'))).status, 400);
  assert.equal((await me('PUT', `${W}/items/${video.id}/captions`, Buffer.from('1\n00:00:00,000 --> 00:00:06,000\nWords on the screen for everyone'))).captions.length, 1);
  assert.equal((await me('POST', `${W}/items/${video.id}/transcribe`)).captions[0].t, 'Hello there');
  const s = await me('POST', `${W}/items/${video.id}/suggest`, { min: 3, max: 6 });
  assert.ok(Math.abs(s.clips[0].end - 4.5) < 0.3, JSON.stringify(s.clips)); assert.ok(Math.abs(s.clips[1].end - 9.5) < 0.3);
  assert.equal((await me('POST', `${W}/items/${video.id}/clips`, { clips: [{ start: 1, end: 3, title: 'Best bit' }] })).ids.length, 1);
  await me('PUT', `${W}/logo`, fs.readFileSync(path.join(dir, 'i.png')));
  const p = await me('POST', `${W}/items/${video.id}/preview`, { config: { aspect: '9:16', headline: 'It’s 100%: {title}', progress: true, logo: true, captionStyle: 'box' } });
  assert.equal(p.type, 'video', JSON.stringify(p));
  const f = path.join(dir, 'p.mp4'); fs.writeFileSync(f, Buffer.from(await (await fetch(p.url)).arrayBuffer()));
  const i = await probe(f); assert.deepEqual([i.width, i.height, Math.round(i.duration)], [1080, 1920, 8]);
  assert.equal((await fetch(p.url, { headers: { range: 'bytes=0-9' } })).status, 206);
  assert.equal((await fetch(p.url.replace(/.\?/, (c) => (c[0] === 'A' ? 'B?' : 'A?')))).status, 404);
});
test('connections check the details they are given', async () => {
  assert.equal((await me('POST', `${W}/connections`, { platform: 'mastodon', fields: { server: 'http://127.0.0.1:38912', token: 'bad' } })).status, 422);
  masto = (await me('POST', `${W}/connections`, { platform: 'mastodon', fields: { server: 'http://127.0.0.1:38912', token: 'good' } })).id;
  hook = (await me('POST', `${W}/connections`, { platform: 'webhook', fields: { url: 'http://127.0.0.1:38912/hook', secret: 's' } })).id;
  assert.ok(masto && hook);
  assert.ok(!get('SELECT creds FROM connections WHERE id=?', masto).creds.includes('good'));
  assert.equal((await me('POST', `${W}/connections/oauth`, { platform: 'youtube' })).status, 400);
  tpl = (await me('GET', `${W}/templates`)).list;
});
test('a clip goes to two channels, each made to fit', async () => {
  const clip = (await me('GET', `${W}/items/${video.id}`)).clips[0];
  const r = await me('POST', `${W}/posts`, { itemIds: [clip.id], destinations: [{ connectionId: hook, templateId: tpl[1].id }, { connectionId: masto, templateId: null, title: '{title}!', description: '' }] });
  assert.equal(r.created, 2);
  await until(() => get("SELECT count(*) n FROM posts WHERE status='published'").n === 2, 'two posts');
  assert.equal(seen.hooks[0].body.title, 'Best bit'); assert.match(seen.hooks[0].sig, /^sha256=/);
  assert.equal(seen.statuses[0].status, 'Best bit!'); assert.ok(seen.media[0] > 1000);
  const f = path.join(dir, 'h.mp4'); fs.writeFileSync(f, Buffer.from(await (await fetch(seen.hooks[0].body.media.url)).arrayBuffer()));
  const i = await probe(f); assert.deepEqual([i.width, i.height, Math.round(i.duration)], [1080, 1080, 2]);
});
test('a watched feed posts only new, unfiltered episodes', async () => {
  const src = (await me('POST', `${W}/connections`, { platform: 'rss', fields: { url: 'http://127.0.0.1:38912/feed' } }));
  assert.equal(src.name, 'Test & Show');
  const audio = await me('POST', `${W}/connections`, { platform: 'feed', fields: { title: 'My <feed>', author: 'Ann' } });
  const body = { name: 'Feed', sourceId: src.id, config: { mode: 'asap', filters: { exclude: 'trailer' }, destinations: [{ connectionId: hook, templateId: tpl[2].id }, { connectionId: audio.id, templateId: tpl[3].id }] } };
  assert.equal((await me('POST', `${W}/workflows`, { ...body, config: { ...body.config, destinations: [] } })).status, 400);
  const w = await me('POST', `${W}/workflows`, body);
  assert.equal((await me('POST', `${W}/connections/${src.id}/sync`)).added, 3);
  await until(() => get("SELECT count(*) n FROM posts WHERE workflow_id=? AND status='published'", w.id).n === 2, 'feed posts');
  assert.deepEqual(all('SELECT DISTINCT title FROM posts WHERE workflow_id=?', w.id).map((x) => x.title), ['New {one}']);
  assert.equal(seen.hooks.at(-1).body.media.type, 'video/mp4');
  await me('POST', `${W}/connections/${src.id}/sync`);
  assert.equal(get('SELECT count(*) n FROM posts WHERE workflow_id=?', w.id).n, 2, 'nothing is posted twice');
  const x = await (await fetch(audio.feed)).text();
  assert.ok(x.includes('My &lt;feed&gt;') && x.includes('audio/mpeg'));
  const url = x.match(/enclosure url="([^"]+)"/)[1]; assert.equal((await fetch(url)).status, 200);
});
test('weekly plans fill slots, wait for approval and stop when paused', async () => {
  const slots = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, time: '08:15' }));
  const w = await me('POST', `${W}/workflows`, { name: 'Weekly', sourceId: get("SELECT id FROM connections WHERE platform='rss'").id, config: { mode: 'schedule', content: 'both', approval: true, stagger: 5, slots, destinations: [{ connectionId: hook }, { connectionId: masto, templateId: tpl[2].id }] } });
  const ps = all('SELECT * FROM posts WHERE workflow_id=? ORDER BY at', w.id);
  assert.equal(ps.length, 6); assert.ok(ps.every((p) => p.status === 'approval'));
  assert.equal(ps[1].at - ps[0].at, 5 * 60000); assert.equal(ps[2].at - ps[0].at, 864e5);
  assert.equal(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', timeStyle: 'short' }).format(ps[0].at), '08:15');
  planWorkflow(get('SELECT * FROM workflows WHERE id=?', w.id));
  assert.equal(get('SELECT count(*) n FROM posts WHERE workflow_id=?', w.id).n, 6);
  const link = (await me('POST', `${W}/shares`, { label: 'Client' })).url.split('/').pop(), anon = client();
  assert.equal((await anon('GET', `/review/${link}`)).posts.length, 6);
  assert.equal((await anon('GET', '/review/nope')).status, 404);
  assert.equal((await anon('POST', `/review/${link}/${ps[0].id}/approve`)).status, 200);
  assert.equal((await anon('POST', `/review/${link}/${ps[1].id}/reject`, { note: 'Too long' })).status, 200);
  assert.equal(get('SELECT status FROM posts WHERE id=?', ps[0].id).status, 'scheduled');
  assert.match(get('SELECT error FROM posts WHERE id=?', ps[1].id).error, /Too long/);
  await me('POST', `${W}/workflows/${w.id}/active`, { active: false });
  assert.equal(get("SELECT count(*) n FROM posts WHERE workflow_id=? AND status IN ('scheduled','approval')", w.id).n, 0);
});
test('failures retry, and wrong file types are refused', async () => {
  failHook = 1;
  await me('POST', `${W}/posts`, { itemIds: [video.id], destinations: [{ connectionId: hook }] });
  const p = await until(() => get("SELECT * FROM posts WHERE attempts=1 AND status='scheduled'"), 'retry');
  assert.ok(p.at > Date.now());
  await me('POST', `${W}/posts/${p.id}/now`);
  await until(() => get('SELECT status FROM posts WHERE id=?', p.id).status === 'published', 'second try');
  const img = await me('PUT', `${W}/items/upload?name=i.png`, fs.readFileSync(path.join(dir, 'i.png')));
  assert.equal(img.kind, 'image');
  const feed = get("SELECT id FROM connections WHERE platform='feed'").id;
  await me('POST', `${W}/posts`, { itemIds: [img.id], destinations: [{ connectionId: feed }] });
  assert.match((await until(() => get("SELECT error FROM posts WHERE item_id=? AND status='failed'", img.id), 'refusal')).error, /does not take image/);
});
test('items that need an original wait for it', async () => {
  const c = get("SELECT * FROM connections WHERE platform='upload' AND ws=?", W.slice(3));
  run("INSERT INTO items(id,ws,connection_id,external_id,title,kind,status,published,created) VALUES('aw',?,?,'aw','Seen on YouTube','video','await',1,1)", c.ws, c.id);
  await me('POST', `${W}/posts`, { itemIds: ['aw'], destinations: [{ connectionId: hook }] });
  await until(() => get("SELECT status FROM posts WHERE item_id='aw'").status === 'waiting', 'hold');
  await me('PUT', `${W}/items/aw/original?name=o.mp4`, fs.readFileSync(path.join(dir, 'v.mp4')));
  await until(() => get("SELECT status FROM posts WHERE item_id='aw'").status === 'published', 'release');
});
test('results are collected and kept', async () => {
  assert.deepEqual((await me('POST', `${W}/results`)).errors, []);
  const r = await me('GET', `${W}/results?days=30`);
  assert.equal(r.posts[0].likes, 12); assert.equal(r.channels[0].comments, 3); assert.equal(r.posts[0].views, null);
});
test('client limits, results across clients, and automatic shapes', async () => {
  const b = await me('POST', '/workspaces', { name: 'Client B' }), B = `/w/${b.id}`;
  assert.equal((await me('PATCH', B, { cap: 0 })).status, 400); assert.equal((await me('PATCH', B, { cap: 1 })).cap, 1);
  const add = (token) => me('POST', `${B}/connections`, { platform: 'webhook', fields: { url: `http://127.0.0.1:38912/hook?${token}` } });
  assert.ok((await add('a')).id); const no = await add('b'); assert.equal(no.status, 409); assert.match(no.error, /1 Webhook account\./);
  assert.equal((await me('PATCH', B, { cap: null })).cap, null); assert.ok((await add('c')).id);
  const c = (await me('GET', '/clients')).list; assert.equal(c.find((x) => x.id === b.id).accounts, 2);
  const r = await me('GET', '/results'); assert.equal(r.posts[0].likes, 12); assert.ok(r.posts[0].client); assert.equal(r.channels[0].likes, 12);
  assert.deepEqual((await stranger('GET', '/results')).posts, []);
  // A wide video sent to a platform that wants vertical is reshaped; others get the original.
  const { platforms } = await import('../src/platforms/index.js'), t = platforms.mastodon, was = t.publish; let got;
  t.publish = async ({ file }) => { got = await probe(file); return {}; };
  const m = (await me('GET', `${W}/connections`)).connections.find((x) => x.platform === 'mastodon');
  const send = async (fit) => { got = null; await me('POST', `${W}/posts`, { itemIds: [video.id], destinations: [{ connectionId: m.id, fit }] }); return until(() => got, 'shape'); };
  t.shape = '9:16'; const v = await send(true); assert.deepEqual([v.width, v.height], [1080, 1920]);
  assert.equal((await send(false)).width, 640); delete t.shape; assert.equal((await send(true)).width, 640);
  await until(() => !get("SELECT 1 FROM posts WHERE status IN ('publishing','rendering')"), 'finish'); t.publish = was;
  assert.equal((await me('DELETE', B)).status, 200);
});
test('link pages show links and stories, count clicks and never redirect elsewhere', async () => {
  const cfg = { title: 'Ann <3', links: [{ label: 'Shop', url: 'https://example.com/shop' }] };
  assert.equal((await me('POST', `${W}/pages`, { slug: 'ann', config: { links: [{ label: 'x', url: 'javascript:alert(1)' }] } })).status, 400);
  const p = await me('POST', `${W}/pages`, { slug: 'ann', config: cfg });
  assert.equal((await me('POST', `${W}/pages`, { slug: 'Ann', config: cfg })).status, 409);
  assert.equal((await me('POST', `${W}/pages/${p.id}/stories`, { itemId: video.id, label: 'Behind the scenes', link: 'https://example.com/s' })).status, 200);
  const o = { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0', referer: 'https://www.instagram.com/x' } }, U = 'http://127.0.0.1:38911';
  const x = await (await fetch(`${U}/@ann`, o)).text();
  assert.ok(x.includes('Ann &lt;3') && x.includes('Behind the scenes') && x.includes('<video'));
  const to = await fetch(U + x.match(/<nav[^>]*><a href="([^"]+)"/)[1], o);
  assert.equal(to.status, 302); assert.equal(to.headers.get('location'), 'https://example.com/shop');
  assert.equal((await fetch(`${U}/go/ann/https:%2F%2Fevil.example`, o)).status, 404);
  const s = await me('GET', `${W}/pages/${p.id}`);
  assert.equal(s.top[0].name, 'Shop'); assert.equal(s.from[0].ref, 'instagram.com'); assert.equal(s.days[0].clicks, 1);
  run('UPDATE stories SET expires=1'); assert.ok(!(await (await fetch(`${U}/@ann`, o)).text()).includes('Behind the scenes'));
});
test('pages load and files outside public stay private', async () => {
  for (const p of ['/', '/platforms', '/help', '/privacy', '/terms', '/app', '/sitemap.xml', '/app.js']) assert.equal((await fetch(`http://127.0.0.1:38911${p}`)).status, 200, p);
  for (const p of ['/nope', '/..%2fpackage.json', '/%2e%2e/src/db.js', '/thumb/aw']) assert.equal((await fetch(`http://127.0.0.1:38911${p}`)).status, 404, p);
});
test('the phone apps get platform sign-ins handed back', async () => {
  const x = await fetch('http://127.0.0.1:38911/oauth/youtube?code=a&state=b%22%3E');
  const b = await x.text();
  assert.equal(x.status, 200); assert.ok(b.includes('href="onpurpose://oauth/youtube?code=a&amp;state=b%22%3E"'));
  const y = await fetch('http://127.0.0.1:38911/oauth/youtube?code=a&state=b', { redirect: 'manual', headers: { cookie: 'op_oauth=junk' } });
  assert.equal(y.status, 302); assert.match(y.headers.get('location'), /error=/);
  assert.equal((await (await fetch('http://127.0.0.1:38911/app.webmanifest')).json()).name, 'OnPurpose');
});
test('deleting removes files', async () => {
  const f = get('SELECT file FROM items WHERE id=?', video.id).file;
  await me('DELETE', `${W}/items/${video.id}`);
  assert.ok(!fs.existsSync(path.join(dir, 'media', f)));
});
