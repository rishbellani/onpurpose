import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { config, isHttps, ROOT, MEDIA } from './config.js';
import { all, get } from './db.js';
import { ApiError, parse, unsign, sha, xml, decrypt } from './util.js';
import { routes, sessionUser, access, SESSION_DAYS, saveConnection } from './api.js';
import { platforms, finishOauth } from './platforms/index.js';
import { start, thumbPath, mimeOf, mediaUrl } from './engine.js';
import { page, paths } from './pages.js';
import { bioPage, follow } from './bio.js';

const PUBLIC = path.join(ROOT, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const table = routes.map(([m, p, role, fn]) => { const keys = []; return { m, role, fn, keys, re: new RegExp(`^/api${p.replace(/[.]/g, '\\.').replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)'))}$`) }; });
const SEC = isHttps ? '; Secure' : '';
const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(/;\s*/).filter(Boolean).map((c) => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));
const addCookie = (res, c) => res.appendHeader('set-cookie', c);

function sendFile(req, res, file, type, headers = {}) {
  let st; try { st = fs.statSync(file); } catch { throw new ApiError(404, 'Not found'); }
  const h = { 'content-type': type, 'accept-ranges': 'bytes', ...headers };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let s = 0, e = st.size - 1, code = 200;
  if (m && (m[1] || m[2])) {
    if (m[1]) { s = Number(m[1]); if (m[2]) e = Math.min(e, Number(m[2])); } else s = Math.max(0, st.size - Number(m[2]));
    if (s > e) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end(); }
    code = 206; h['content-range'] = `bytes ${s}-${e}/${st.size}`;
  }
  h['content-length'] = e - s + 1;
  res.writeHead(code, h);
  if (req.method === 'HEAD' || !st.size) return res.end();
  fs.createReadStream(file, { start: s, end: e }).on('error', () => res.destroy()).pipe(res);
}
const html = (res, body, code = 200) => { res.writeHead(code, { 'content-type': TYPES['.html'], 'cache-control': 'no-cache' }); res.end(body); };

async function handleApi(req, res, url) {
  const hit = table.map((r) => ({ r, m: r.m === req.method && r.re.exec(url.pathname) })).find((x) => x.m);
  if (!hit) throw new ApiError(404, 'Not found');
  // A cross-site page can send a cookie but not this header.
  if (req.method !== 'GET' && req.headers['x-onpurpose'] !== '1') throw new ApiError(403, 'This request did not come from the app.');
  const { r, m } = hit;
  const p = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
  const session = cookies(req).op_session;
  const ctx = { req, res, p, ws: p.ws, q: url.searchParams, session, ip: (process.env.TRUST_PROXY === '1' && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress,
    setSession: (t) => addCookie(res, `op_session=${t || ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${t ? SESSION_DAYS * 86400 : 0}${SEC}`),
    setOauth: (v) => addCookie(res, `op_oauth=${v}; Path=/oauth; HttpOnly; SameSite=Lax; Max-Age=900${SEC}`) };
  if (r.role) {
    ctx.user = sessionUser(session);
    if (!ctx.user) throw new ApiError(401, 'Sign in to continue.');
    if (r.role !== 'any') ctx.role = access(ctx.user, p.ws, r.role);
  }
  if (req.method !== 'GET' && (req.headers['content-type'] || '').startsWith('application/json')) {
    let s = '', n = 0; req.setEncoding('utf8');
    for await (const c of req) { s += c; if ((n += c.length) > 8e6) throw new ApiError(413, 'That is too much data.'); }
    ctx.body = parse(s, null);
    if (!ctx.body || typeof ctx.body !== 'object') throw new ApiError(400, 'That request could not be read.');
  } else ctx.body = {};
  const out = await r.fn(ctx);
  if (!res.headersSent) { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(out)); }
}
async function handleOauth(req, res, url) {
  const p = platforms[url.pathname.split('/')[2]];
  const back = (q) => { addCookie(res, `op_oauth=; Path=/oauth; Max-Age=0${SEC}`); res.writeHead(302, { location: `/app#/connections?${new URLSearchParams(q)}` }); res.end(); };
  // The phone apps sign in to platforms in the phone's browser, which has no
  // session here. Hand the answer back to the app, which does. The app then opens
  // this same address, so every check below still applies.
  if (p && !cookies(req).op_oauth && url.searchParams.get('state')) return html(res, page('/return', `onpurpose://oauth/${p.id}${url.search}`));
  try {
    const s = unsign(url.searchParams.get('state')), user = sessionUser(cookies(req).op_session);
    const c = decrypt(cookies(req).op_oauth);
    if (!s || !user || s.u !== user.id || s.p !== p?.id || !c.nonce || sha(c.nonce) !== s.n) throw new Error('That sign-in expired. Please try again.');
    access(user, s.w, 'editor');
    if (!url.searchParams.get('code')) throw new Error(url.searchParams.get('error_description') || 'The connection was cancelled.');
    const found = await finishOauth(p, url.searchParams.get('code'), c.verifier);
    const saved = [];
    for (const a of found) { try { saveConnection(s.w, p, a); saved.push(a.name); } catch (e) { return back({ ...(saved.length ? { ok: saved.join(', ') } : {}), error: e.message }); } }
    back({ ok: saved.join(', ') });
  } catch (e) { back({ error: e.message }); }
}
function feedXml(res, connId) {
  const c = get("SELECT * FROM connections WHERE id=? AND platform='feed'", connId);
  if (!c) throw new ApiError(404, 'Not found');
  const f = decrypt(c.creds), self = `${config.publicUrl}/feeds/${c.id}.xml`;
  const eps = all("SELECT p.*, i.duration, i.clip_start, i.clip_end FROM posts p JOIN items i ON i.id=p.item_id WHERE p.connection_id=? AND p.status='published' AND p.file IS NOT NULL ORDER BY p.published DESC LIMIT 500", c.id);
  const items = eps.map((e) => {
    let size = 0; try { size = fs.statSync(path.join(MEDIA, e.file)).size; } catch { return ''; }
    const d = Math.round(e.clip_end != null ? e.clip_end - e.clip_start : e.duration || 0);
    return `<item><title>${xml(e.title)}</title><description>${xml(e.description)}</description><guid isPermaLink="false">${e.id}</guid><pubDate>${new Date(e.published).toUTCString()}</pubDate><enclosure url="${xml(mediaUrl(e.file, 0))}" length="${size}" type="${mimeOf(e.file)}"/><itunes:duration>${d}</itunes:duration></item>`;
  }).join('\n');
  const logo = get('SELECT logo FROM workspaces WHERE id=?', c.ws).logo;
  res.writeHead(200, { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'max-age=300' });
  res.end(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>${xml(f.title)}</title><link>${xml(config.publicUrl)}</link><atom:link href="${xml(self)}" rel="self" type="application/rss+xml"/><description>${xml(f.about || f.title)}</description><language>en</language><itunes:author>${xml(f.author)}</itunes:author><itunes:explicit>false</itunes:explicit>${logo ? `<itunes:image href="${xml(mediaUrl(logo, 0))}"/>` : ''}
${items}
</channel></rss>`);
}

export const server = http.createServer(async (req, res) => {
  const t = req.method === 'HEAD' ? 'GET' : req.method;
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('content-security-policy', "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  try {
    const url = new URL(req.url, 'http://x'), p = url.pathname;
    if (p.startsWith('/api/')) return await handleApi(req, res, url);
    if (t !== 'GET') throw new ApiError(405, 'Not allowed');
    if (p === '/healthz') { get('SELECT 1'); res.writeHead(200); return res.end('ok'); }
    if (p.startsWith('/oauth/')) return await handleOauth(req, res, url);
    if (p.startsWith('/feeds/')) return feedXml(res, p.slice(7).replace(/\.xml$/, ''));
    if (p.startsWith('/m/')) { const s = unsign(p.slice(3)); if (!s?.f) throw new ApiError(404, 'This link has expired.'); return sendFile(req, res, path.join(MEDIA, path.basename(s.f)), mimeOf(s.f), { 'cache-control': 'private, max-age=3600' }); }
    if (p.startsWith('/thumb/') || p.startsWith('/logo/')) {
      const user = sessionUser(cookies(req).op_session), i = path.basename(p), thumb = p.startsWith('/thumb/');
      const x = thumb ? get('SELECT ws FROM items WHERE id=?', i) : get('SELECT id ws, logo FROM workspaces WHERE id=?', i);
      if (!user || !x) throw new ApiError(404, 'Not found');
      access(user, x.ws, 'viewer');
      return sendFile(req, res, thumb ? thumbPath(i) : path.join(MEDIA, x.logo || 'none'), thumb ? 'image/jpeg' : 'image/png', { 'cache-control': 'private, max-age=86400' });
    }
    if (p === '/app' || p.startsWith('/review/')) return sendFile(req, res, path.join(PUBLIC, p === '/app' ? 'app.html' : 'review.html'), TYPES['.html'], { 'cache-control': 'no-cache', 'referrer-policy': 'no-referrer' });
    if (p === '/robots.txt') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end(`User-agent: *\nDisallow: /app\nDisallow: /review/\nSitemap: ${config.publicUrl}/sitemap.xml\n`); }
    if (p === '/sitemap.xml') { res.writeHead(200, { 'content-type': 'application/xml' }); return res.end(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths().map((x) => `<url><loc>${config.publicUrl}${x}</loc></url>`).join('')}</urlset>`); }
    if (p.startsWith('/@')) { const b = bioPage(p.slice(2).toLowerCase(), req); return html(res, b || page('/404'), b ? 200 : 404); }
    if (p.startsWith('/go/')) { const [, , slug, target = ''] = p.split('/'), to = follow(slug, decodeURIComponent(target), req); if (!to) return html(res, page('/404'), 404); res.writeHead(302, { location: to, 'cache-control': 'no-store' }); return res.end(); }
    const body = page(p.length > 1 ? p.replace(/\/$/, '') : p);
    if (body) return html(res, body);
    const file = path.join(PUBLIC, path.normalize(decodeURIComponent(p)));
    if (file.startsWith(PUBLIC + path.sep) && TYPES[path.extname(file)] && path.extname(file) !== '.html' && fs.existsSync(file)) return sendFile(req, res, file, TYPES[path.extname(file)], { 'cache-control': p.startsWith('/fonts/') ? 'public, max-age=31536000' : 'no-cache' });
    return html(res, page('/404'), 404);
  } catch (e) {
    const code = e.status && e instanceof ApiError ? e.status : e instanceof URIError ? 400 : 500;
    if (code === 500) console.error(req.method, req.url.split('?')[0].replace(/^\/(m|review|api\/review)\/.*/, '/$1/…'), e);
    if (res.headersSent) return res.destroy();
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: code === 500 ? 'Something went wrong on the server.' : e.message }));
  }
});
server.requestTimeout = 0;
let timers = [];
if (process.argv[1] === import.meta.filename) {
  server.listen(config.port, () => { console.log(`OnPurpose is running at ${config.publicUrl}`); timers = start(); });
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { timers.forEach(clearInterval); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); });
}
