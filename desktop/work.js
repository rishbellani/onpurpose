// Everything the app does, without any Electron in it, so it can be tested on its own.
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { DATA, MEDIA, TMP } from './engine/config.js';
import { id, parse, xml } from './engine/util.js';
import { probe, thumbnail, suggestClips, render, cleanTemplate, peaks, proxy } from './engine/media.js';
import { parseSubs, clean, toSrt } from './engine/captions.js';
import * as open from './engine/platforms/open.js';
import { PLACES, SHAPES } from './places.js';

const FILE = path.join(DATA, 'library.json');
const TYPES = /\.(mp4|mov|m4v|webm|mkv|avi|mp3|m4a|aac|wav|flac|ogg)$/i;
export const events = new EventEmitter();
const changed = () => events.emit('change');
const oops = (m) => { throw new Error(m); };
const text = (s, n) => String(s ?? '').slice(0, n);

function load() {
  for (const f of [FILE, `${FILE}.bak`]) { try { const d = JSON.parse(fs.readFileSync(f, 'utf8')); if (Array.isArray(d.items)) return d; } catch { /* first run, or try the backup */ } }
  return { items: [], brands: [], accounts: [], pages: [], sent: [], settings: {} };
}
const db = load();
if (!db.brands.length) db.brands.push({ id: id(), name: 'My brand', logo: null, look: cleanTemplate({}) });
function save() {
  fs.writeFileSync(`${FILE}.new`, JSON.stringify(db));
  if (fs.existsSync(FILE)) fs.copyFileSync(FILE, `${FILE}.bak`);
  fs.renameSync(`${FILE}.new`, FILE);
  changed();
}
const find = (list, i, what) => db[list].find((x) => x.id === i) || oops(`That ${what} was not found.`);
const item = (i) => find('items', i, 'recording');
const brand = (i) => db.brands.find((b) => b.id === i) || db.brands[0];
export const files = {
  thumb: (i) => path.join(MEDIA, `${i}.jpg`), proxy: (i) => path.join(MEDIA, `${i}-view.mp4`), logo: (i) => path.join(MEDIA, `${i}-logo.png`),
  source: (i) => item(i).path,
};

let vault = { seal: (o) => JSON.stringify(o), open: (s) => JSON.parse(s), safe: false };
let outDir = path.join(DATA, 'Videos'), font;
export function setup(o) { if (o.vault) vault = o.vault; if (o.outDir) outDir = o.outDir; font = o.font; }
export const folder = () => db.settings.folder || outDir;

const PLATFORMS = Object.fromEntries(['bluesky', 'mastodon', 'telegram', 'discord'].map((k) => [k, open[k]]));
export function state() {
  return {
    items: db.items.map((i) => ({ ...i, missing: !fs.existsSync(i.path) })), brands: db.brands, folder: folder(), places: PLACES, shapes: SHAPES,
    accounts: db.accounts.map(({ creds, ...a }) => a), pages: db.pages, sent: db.sent.slice(-500).reverse(), jobs: jobs.map(jobOut),
    platforms: Object.values(PLATFORMS).map((p) => ({ id: p.id, name: p.name, note: p.note, fields: p.fields, limit: p.limit, maxMb: p.maxMb || null })),
  };
}

// ---------- recordings. Files stay where they are; only their place is remembered.
export async function add(paths) {
  const added = [], problems = [];
  for (const p of paths.slice(0, 200)) {
    const name = path.basename(p);
    const old = db.items.find((i) => i.path === p);
    if (old) { added.push(old.id); continue; }
    try {
      if (!TYPES.test(p)) oops('is not a video or sound file');
      const info = await probe(p);
      if (info.kind === 'image' || !info.duration) oops('is not a video or sound file');
      const i = { id: id(), path: p, title: name.replace(/\.\w+$/, ''), text: '', kind: info.kind, duration: info.duration, width: info.width, height: info.height, hasAudio: info.hasAudio, thumb: false, clips: [], captions: [], brand: db.brands[0].id, look: null, added: Date.now() };
      try { i.thumb = await thumbnail(p, info, files.thumb(i.id)); } catch { /* fine without a picture */ }
      db.items.unshift(i); added.push(i.id); save();
    } catch (e) { problems.push(`${name} ${/^is not/.test(e.message) ? e.message : 'could not be read'}.`); }
  }
  return { added, problems };
}
const cleanClips = (list, len) => (Array.isArray(list) ? list : []).slice(0, 500).map((c) => ({ id: /^[\w-]{4,30}$/.test(String(c.id ?? '')) ? c.id : id(), title: text(c.title, 200), start: Math.max(0, Number(c.start) || 0), end: Math.min(len, Number(c.end) || 0) })).filter((c) => c.end - c.start >= 0.2);
export function edit(i, b) {
  const x = item(i);
  if (b.title != null) x.title = text(b.title, 300).trim() || x.title;
  if (b.text != null) x.text = text(b.text, 5000);
  if (b.clips) x.clips = cleanClips(b.clips, x.duration);
  if (b.captions) x.captions = clean(b.captions);
  if (b.brand && db.brands.some((y) => y.id === b.brand)) x.brand = b.brand;
  if (b.look !== undefined) x.look = b.look ? cleanTemplate(b.look) : null;
  save();
}
export function remove(i) { item(i); db.items = db.items.filter((x) => x.id !== i); for (const f of ['thumb', 'proxy']) fs.rmSync(files[f](i), { force: true }); save(); }
export async function relocate(i, p) { const x = item(i), info = await probe(p); if (Math.abs(info.duration - x.duration) > 1) oops('That looks like a different recording: its length does not match.'); x.path = p; fs.rmSync(files.proxy(i), { force: true }); save(); }
export const wave = async (i) => (item(i).hasAudio ? peaks(item(i).path) : new Uint8Array());
export async function view(i) { const f = files.proxy(i); if (!fs.existsSync(f)) { const t = path.join(TMP, `${id()}.mp4`); await proxy(item(i).path, t); fs.renameSync(t, f); } }
export async function suggest(i, { min, max }) {
  const x = item(i); if (!x.hasAudio) oops('This video has no sound, so there are no pauses to find.');
  min = Math.min(600, Math.max(3, Number(min) || 20)); max = Math.min(1800, Math.max(min + 1, Number(max) || 60));
  return suggestClips(x.path, x.duration, { min, max });
}
export function readCaptions(i, p) { const list = parseSubs(fs.readFileSync(p, 'utf8')); if (!list.length) oops('No captions were found in that file.'); edit(i, { captions: list }); }
export const srt = (i) => toSrt(item(i).captions);

// ---------- brands
export function saveBrand(b) {
  const x = b.id ? find('brands', b.id, 'brand') : { id: id(), logo: null, look: cleanTemplate({}) };
  if (b.name != null || !b.id) x.name = text(b.name, 100).trim() || 'New brand';
  if (b.look) x.look = cleanTemplate(b.look);
  if (!b.id) db.brands.push(x);
  save(); return x.id;
}
export function removeBrand(i) { if (db.brands.length < 2) oops('Keep at least one brand.'); find('brands', i, 'brand'); db.brands = db.brands.filter((b) => b.id !== i); for (const x of db.items) if (x.brand === i) x.brand = db.brands[0].id; fs.rmSync(files.logo(i), { force: true }); save(); }
export async function setLogo(i, p) {
  const b = find('brands', i, 'brand');
  if (!p) { fs.rmSync(files.logo(i), { force: true }); b.logo = null; return save(); }
  const { ffmpeg } = await import('./engine/media.js');
  try { await ffmpeg(['-i', p, '-frames:v', '1', '-vf', "scale='min(800,iw)':-1", files.logo(i)]); } catch { oops('That picture could not be read. Use a PNG or JPG.'); }
  b.logo = Date.now(); b.look.logo = true; save();
}

// ---------- making videos, one at a time so the laptop stays usable
const jobs = [];
let running = null;
const jobOut = ({ stop, clip, ...j }) => j;
export const busy = () => jobs.some((j) => j.status === 'waiting' || j.status === 'making');
const nice = (s) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').slice(0, 100) || 'Video';
export function make(i, { clipIds, places }) {
  const x = item(i); if (!fs.existsSync(x.path)) oops('The original file has moved. Find it first.');
  const want = PLACES.filter((p) => places.includes(p.id) && (p.shape !== 'sound' || x.hasAudio));
  if (!want.length) oops('Pick at least one place.');
  const parts = clipIds?.length ? x.clips.filter((c) => clipIds.includes(c.id)) : [{ id: null, title: '', start: 0, end: x.duration }];
  if (!parts.length) oops('Pick at least one clip.');
  const batch = id();
  for (const c of parts) for (const shape of new Set(want.map((p) => p.shape))) jobs.push({ id: id(), batch, itemId: i, clip: { ...c }, title: c.title || x.title, shape, places: want.filter((p) => p.shape === shape).map((p) => p.id), status: 'waiting', progress: 0, file: null, error: null });
  changed(); next(); return batch;
}
async function next() {
  if (running) return;
  const j = running = jobs.find((x) => x.status === 'waiting');
  if (!j) return;
  j.status = 'making'; j.stop = new AbortController(); changed();
  let tmp, last = 0;
  try {
    const x = item(j.itemId), b = brand(x.brand), s = SHAPES[j.shape];
    const cfg = cleanTemplate({ ...(x.look || b.look), aspect: s.aspect, output: s.output });
    tmp = await render({ file: x.path, kind: x.kind, width: x.width, height: x.height, duration: x.duration, hasAudio: x.hasAudio, start: j.clip.start, end: j.clip.end, captions: x.captions, cover: x.kind === 'audio' && x.thumb ? files.thumb(x.id) : null, logo: b.logo ? files.logo(b.id) : null, headline: cfg.headline.replaceAll('{title}', j.title).trim() }, cfg, 0,
      { signal: j.stop.signal, font, onProgress: (p) => { j.progress = p; if (Date.now() - last > 250) { last = Date.now(); events.emit('progress', j.id, p); } } });
    const dir = path.join(folder(), nice(brand(x.brand).name)); fs.mkdirSync(dir, { recursive: true });
    const base = `${nice(j.title)} - ${s.name}`, ext = path.extname(tmp);
    let to = path.join(dir, base + ext); for (let n = 2; fs.existsSync(to); n++) to = path.join(dir, `${base} (${n})${ext}`);
    fs.copyFileSync(tmp, to, fs.constants.COPYFILE_EXCL);
    j.file = to; j.status = 'done'; j.progress = 1;
  } catch (e) {
    const stopped = j.stop.signal.aborted;
    j.status = stopped ? 'stopped' : 'failed';
    j.error = stopped ? null : e.code === 'ENOSPC' ? 'The disk is full.' : e.message;
  } finally { if (tmp) fs.rmSync(tmp, { force: true }); running = null; changed(); next(); }
}
export function stop(i) { const j = jobs.find((x) => x.id === i); if (j?.status === 'waiting') j.status = 'stopped'; else if (j?.status === 'making') j.stop.abort(); changed(); }
export function clearJobs() { for (let k = jobs.length - 1; k >= 0; k--) if (!['waiting', 'making'].includes(jobs[k].status)) jobs.splice(k, 1); changed(); }
export const jobFile = (i) => { const j = jobs.find((x) => x.id === i); return j?.file && fs.existsSync(j.file) ? j.file : oops('That file is no longer there.'); };
export function setFolder(p) { db.settings.folder = p; save(); }

// ---------- posting straight from the laptop, where a platform allows it without a company key
export async function connect(platform, fields) {
  const p = PLATFORMS[platform] || oops('Pick a platform.'), creds = {};
  for (const f of p.fields) { creds[f.key] = text(fields?.[f.key], 4000).trim(); if (!creds[f.key] && !f.optional) oops(`${f.label} is required.`); }
  const v = await p.verify(creds);
  db.accounts = db.accounts.filter((a) => !(a.platform === platform && a.name === v.name));
  db.accounts.push({ id: id(), platform, name: v.name, creds: vault.seal(creds) }); save();
}
export function disconnect(i) { db.accounts = db.accounts.filter((a) => a.id !== i); save(); }
const sending = new Set();
export async function post(accountId, jobId, words) {
  const a = find('accounts', accountId, 'account'), p = PLATFORMS[a.platform], file = jobFile(jobId), key = `${accountId}:${jobId}`;
  if (sending.has(key)) oops('This is already being sent.');
  const size = fs.statSync(file).size;
  const mime = file.endsWith('.mp3') ? 'audio/mpeg' : 'video/mp4';
  if (!p.media.includes(mime.split('/')[0])) oops(`${p.name} does not take sound files.`);
  if (p.maxMb && size > p.maxMb * 1048576) oops(`${p.name} takes files up to ${p.maxMb} MB. This one is ${Math.ceil(size / 1048576)} MB. A shorter clip will fit.`);
  sending.add(key);
  try {
    const title = text(words, 5000).trim() || jobs.find((x) => x.id === jobId).title;
    const r = await p.publish({ creds: vault.open(a.creds), post: { id: id(), title, description: '' }, file, mime, size, info: await probe(file) });
    db.sent.push({ id: id(), account: a.name, accountId, platform: a.platform, title: title.split('\n')[0].slice(0, 120), url: r.url || null, remote: r.id || null, at: Date.now(), likes: null, replies: null }); save();
    return r.url || null;
  } finally { sending.delete(key); }
}
export async function results() {
  const problems = [];
  for (const a of db.accounts) {
    const p = PLATFORMS[a.platform], mine = db.sent.filter((s) => s.accountId === a.id && s.remote);
    if (!p.stats || !mine.length) continue;
    try { for (let k = 0; k < mine.length; k += 20) { const part = mine.slice(k, k + 20), got = await p.stats({ creds: vault.open(a.creds), ids: part.map((s) => s.remote) }); for (const s of part) if (got[s.remote]) { s.likes = got[s.remote].likes ?? null; s.replies = got[s.remote].comments ?? null; s.checked = Date.now(); } } } catch (e) { problems.push(e.message); }
  }
  save(); return problems;
}

// ---------- link pages: one self-contained web page the person can put online anywhere
const web = (u) => { try { const x = new URL(u); return ['https:', 'http:', 'mailto:'].includes(x.protocol) ? x.href : null; } catch { return null; } };
export function savePage(b) {
  const x = b.id ? find('pages', b.id, 'page') : { id: id() };
  const links = (b.links || []).slice(0, 100).filter((l) => l.label || l.url).map((l) => ({ label: text(l.label || l.url, 100), url: web(l.url) || oops(`“${text(l.url, 60)}” is not a full web address. Start it with https://`) }));
  Object.assign(x, { title: text(b.title, 100).trim() || 'My links', about: text(b.about, 500), color: /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : '#14211b', links });
  if (!b.id) db.pages.push(x);
  save(); return x.id;
}
export function removePage(i) { db.pages = db.pages.filter((p) => p.id !== i); save(); }
export function pageHtml(i) {
  const p = find('pages', i, 'page');
  const [r, g, b] = [1, 3, 5].map((k) => { const v = parseInt(p.color.slice(k, k + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const ink = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#101512' : '#ffffff';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${xml(p.title)}</title><meta name="description" content="${xml(p.about)}"><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;background:${p.color};color:${ink};font:18px/1.5 system-ui,sans-serif;padding:clamp(2rem,8vw,5rem) 1.2rem;display:flex;justify-content:center}main{width:min(560px,100%)}h1{font-size:clamp(2rem,8vw,3rem);line-height:1.1;margin:0 0 .5rem}nav{position:relative;margin-top:2rem}nav:before{content:"";position:absolute;left:9px;top:30px;bottom:30px;width:5px;background:currentColor}a{position:relative;display:block;color:inherit;text-decoration:none;font-weight:650;padding:1rem 0 1rem 2.6rem}a:before{content:"";position:absolute;left:0;top:50%;margin-top:-11.5px;width:23px;height:23px;border:5px solid;border-radius:50%;background:${p.color}}a:hover,a:focus-visible{text-decoration:underline}</style></head><body><main><h1>${xml(p.title)}</h1><p>${xml(p.about)}</p><nav>${p.links.map((l) => `<a href="${xml(l.url)}">${xml(l.label)}</a>`).join('')}</nav></main></body></html>`;
}
export { parse };
