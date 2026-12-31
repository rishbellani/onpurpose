import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
import { execFileSync } from 'node:child_process';
import ffmpeg from 'ffmpeg-static'; import ffprobe from '@ffprobe-installer/ffprobe';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opd-'));
for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete process.env[k];
Object.assign(process.env, { DATA_DIR: path.join(dir, 'data'), FFMPEG_PATH: ffmpeg, FFPROBE_PATH: ffprobe.path, ALLOW_PRIVATE_NET: '1' });
const w = await import('../work.js'); const { probe } = await import('../engine/media.js');
w.setup({ outDir: path.join(dir, 'out'), font: path.join(import.meta.dirname, '../assets/caption-font.otf') });
const v = path.join(dir, "It's a talk, 100%.mp4"), a = path.join(dir, 'ep.mp3'); let it;
const posts = []; const mock = http.createServer(async (q, r) => { const c = []; for await (const x of q) c.push(x); const j = (o) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(o)); };
  if (q.url.endsWith('verify_credentials')) return j({ id: '1', username: 'me' }); if (q.url === '/api/v2/media') return j({ id: 'm', url: 'x' }); if (q.url === '/api/v1/statuses') { posts.push(JSON.parse(Buffer.concat(c))); return j({ id: 's', url: 'https://x.test/s' }); } j({ favourites_count: 4, replies_count: 2 }); });
const settled = async () => { for (let i = 0; i < 400 && w.busy(); i++) await new Promise((r) => setTimeout(r, 100)); assert.ok(!w.busy()); };
before(async () => {
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:d=8:r=24', '-f', 'lavfi', '-i', "aevalsrc='if(between(t,4,5),0,0.3*sin(2*PI*220*t))':d=8", '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', v]);
  execFileSync(ffmpeg, ['-v', 'error', '-i', v, '-vn', a]);
  await new Promise((r) => mock.listen(38931, '127.0.0.1', r));
});
after(() => { mock.close(); mock.closeAllConnections(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
test('adds recordings and refuses other files', async () => {
  fs.writeFileSync(path.join(dir, 'x.mp4'), 'nope');
  const r = await w.add([v, a, path.join(dir, 'x.mp4'), path.join(dir, 'x.txt')]);
  assert.equal(r.added.length, 2); assert.equal(r.problems.length, 2);
  it = w.state().items.find((i) => i.kind === 'video'); assert.equal(it.width, 640); assert.ok(it.thumb);
  assert.deepEqual((await w.add([v])).added, [it.id]);
  const p = await w.wave(it.id); assert.ok(Math.abs(p.length - 160) < 4); assert.ok(p[20] > 40 && p[90] < 10, `${p[20]} ${p[90]}`);
  assert.ok(Math.abs((await w.suggest(it.id, { min: 3, max: 6 }))[0].end - 4.5) < 0.3);
});
test('makes one file per shape, with captions and brand, and never overwrites', async () => {
  w.edit(it.id, { clips: [{ title: 'Best: bit/1', start: 1, end: 3 }, { start: 5, end: 5.1 }], captions: [{ s: 0, e: 3, t: 'Hello there' }] });
  const b = w.state().brands[0]; w.saveBrand({ id: b.id, name: 'Shop', look: { headline: '{title}', progress: true } }); await w.setLogo(b.id, path.join(w.files.thumb(it.id)));
  const clips = w.state().items.find((i) => i.id === it.id).clips; assert.equal(clips.length, 1);
  const o = { clipIds: [clips[0].id], places: ['tiktok', 'reels', 'youtube', 'podcast'] };
  let moved = 0; w.events.on('progress', () => moved++);
  w.make(it.id, o); await settled();
  const jobs = w.state().jobs; assert.deepEqual(jobs.map((j) => j.status), ['done', 'done', 'done'], JSON.stringify(jobs));
  assert.deepEqual(jobs[0].places, ['tiktok', 'reels']); assert.ok(moved > 0);
  const i = await probe(jobs[0].file); assert.deepEqual([i.width, i.height, Math.round(i.duration)], [1080, 1920, 2]);
  assert.match(jobs[2].file, /Shop.Best bit 1 - Audio\.mp3$/);
  w.make(it.id, { ...o, places: ['tiktok'] }); await settled(); assert.match(w.state().jobs.at(-1).file, /Vertical \(2\)\.mp4$/);
  const au = w.state().items.find((x) => x.kind === 'audio'); w.make(au.id, { places: ['linkedin'] }); await settled(); assert.equal(w.state().jobs.at(-1).status, 'done', w.state().jobs.at(-1).error);
});
test('stops when asked', async () => { w.make(it.id, { places: ['youtube', 'linkedin'] }); const j = w.state().jobs.slice(-2); w.stop(j[1].id); w.stop(j[0].id); await settled(); assert.deepEqual(w.state().jobs.slice(-2).map((x) => x.status), ['stopped', 'stopped']); });
test('posts directly and reads results, without showing keys', async () => {
  await w.connect('mastodon', { server: 'http://127.0.0.1:38931', token: 'secret-token' });
  const s = w.state(); assert.ok(!JSON.stringify(s).includes('secret-token'));
  await w.post(s.accounts[0].id, s.jobs[0].id, 'Hi #all'); assert.equal(posts[0].status, 'Hi #all');
  assert.deepEqual(await w.results(), []); assert.equal(w.state().sent[0].likes, 4);
});
test('link pages are safe and complete', () => {
  assert.throws(() => w.savePage({ title: 'x', links: [{ label: 'a', url: 'javascript:alert(1)' }] }));
  const h = w.pageHtml(w.savePage({ title: 'Ann <3', links: [{ label: 'Shop', url: 'https://example.com' }] })); assert.ok(h.includes('Ann &lt;3') && h.includes('href="https://example.com/"'));
});
test('missing originals are noticed and can be found again', async () => {
  fs.renameSync(v, `${v}.mov`); assert.ok(w.state().items.find((i) => i.id === it.id).missing); assert.throws(() => w.make(it.id, { places: ['tiktok'] }), /moved/);
  await assert.rejects(w.relocate(it.id, w.state().jobs[0].file), /different/); await w.relocate(it.id, `${v}.mov`); assert.ok(!w.state().items.find((i) => i.id === it.id).missing);
});
