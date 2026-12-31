// Public link pages: links, recent posts and stories, with counts and no visitor tracking.
import { all, get, run } from './db.js';
import { config } from './config.js';
import { ApiError, now, parse, xml } from './util.js';
import { mediaUrl } from './engine.js';

run(`CREATE TABLE IF NOT EXISTS bios(id TEXT PRIMARY KEY, ws TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE, slug TEXT UNIQUE NOT NULL, config TEXT NOT NULL, created INTEGER NOT NULL)`);
run(`CREATE TABLE IF NOT EXISTS bio_hits(bio TEXT NOT NULL REFERENCES bios ON DELETE CASCADE, day TEXT NOT NULL, target TEXT NOT NULL, ref TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(bio,day,target,ref))`);
run(`CREATE TABLE IF NOT EXISTS stories(id TEXT PRIMARY KEY, bio TEXT NOT NULL REFERENCES bios ON DELETE CASCADE, item_id TEXT NOT NULL REFERENCES items ON DELETE CASCADE, label TEXT NOT NULL, link TEXT, expires INTEGER NOT NULL, created INTEGER NOT NULL)`);

const link = (u) => { try { const x = new URL(String(u).trim()); return ['http:', 'https:', 'mailto:'].includes(x.protocol) ? x.href : null; } catch { return null; } };
export const cleanLink = (u) => link(u) || (() => { throw new ApiError(400, `“${String(u).slice(0, 80)}” is not a full web address. Start it with https://`); })();
export function cleanBio(b) {
  const slug = String(b.slug || '').toLowerCase().trim();
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug)) throw new ApiError(400, 'Use 3 to 40 letters, numbers or dashes for the page address.');
  const c = b.config || {};
  return { slug, config: JSON.stringify({
    title: String(c.title || slug).slice(0, 100), about: String(c.about || '').slice(0, 500), color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#14211b',
    posts: Math.min(24, Math.max(0, Number(c.posts ?? 6) || 0)), logo: c.logo !== false,
    links: (Array.isArray(c.links) ? c.links : []).slice(0, 100).filter((l) => l.label || l.url).map((l) => ({ id: typeof l.id === 'string' && /^[\w-]{4,20}$/.test(l.id) ? l.id : Math.random().toString(36).slice(2, 10), label: String(l.label || l.url).slice(0, 100), url: cleanLink(l.url) })),
  }) };
}
const live = (b) => all('SELECT s.*, i.kind, i.file, i.clip_start, i.clip_end, r.file rfile FROM stories s JOIN items i ON i.id=s.item_id LEFT JOIN items r ON r.id=i.parent_id WHERE s.bio=? AND s.expires>? ORDER BY s.created DESC', b.id, now()).filter((s) => s.file || s.rfile);
const recent = (b, n) => all("SELECT p.id, p.title, p.url, c.platform FROM posts p JOIN connections c ON c.id=p.connection_id WHERE p.ws=? AND p.status='published' AND p.url LIKE 'https://%' AND c.platform NOT IN ('feed','webhook','drive','dropbox') GROUP BY p.item_id ORDER BY p.published DESC LIMIT ?", b.ws, n);

function hit(b, target, req) {
  if (/bot|crawl|spider|preview|facebookexternalhit|curl/i.test(req.headers['user-agent'] || 'bot')) return;
  let ref = 'direct'; try { ref = new URL(req.headers.referer).hostname.replace(/^www\./, '').slice(0, 80) || 'direct'; } catch { /* typed in */ }
  if (ref === new URL(config.publicUrl).hostname) ref = 'direct';
  run('INSERT INTO bio_hits(bio,day,target,ref,n) VALUES(?,?,?,?,1) ON CONFLICT DO UPDATE SET n=n+1', b.id, new Date().toISOString().slice(0, 10), target, ref);
}
/** Where a click goes. Only addresses saved on the page are ever used. */
export function follow(slug, target, req) {
  const b = get('SELECT * FROM bios WHERE slug=?', slug);
  if (!b) return null;
  const [kind, i] = target.split(':');
  const url = kind === 'l' ? parse(b.config).links.find((l) => l.id === i)?.url : kind === 's' ? live(b).find((s) => s.id === i)?.link : kind === 'p' ? recent(b, 24).find((p) => p.id === i)?.url : null;
  if (url) hit(b, target, req);
  return url;
}
export function bioStats(b) {
  const c = parse(b.config), names = new Map([...c.links.map((l) => [`l:${l.id}`, l.label]), ...all('SELECT id,label FROM stories WHERE bio=?', b.id).map((s) => [`s:${s.id}`, `Story: ${s.label}`])]);
  for (const p of all('SELECT DISTINCT target FROM bio_hits WHERE bio=? AND target LIKE ?', b.id, 'p:%')) names.set(p.target, get('SELECT title FROM posts WHERE id=?', p.target.slice(2))?.title);
  return {
    days: all("SELECT day, sum(CASE WHEN target='' THEN n ELSE 0 END) views, sum(CASE WHEN target<>'' THEN n ELSE 0 END) clicks FROM bio_hits WHERE bio=? GROUP BY day ORDER BY day", b.id),
    from: all("SELECT ref, sum(n) n FROM bio_hits WHERE bio=? AND target='' GROUP BY ref ORDER BY n DESC LIMIT 20", b.id),
    top: all("SELECT target, sum(n) n FROM bio_hits WHERE bio=? AND target<>'' GROUP BY target ORDER BY n DESC LIMIT 30", b.id).map((t) => ({ name: names.get(t.target) || 'Removed link', n: t.n })),
  };
}
const inkOn = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#101512' : '#ffffff'; };

export function bioPage(slug, req) {
  const b = get('SELECT * FROM bios WHERE slug=?', slug);
  if (!b) return null;
  hit(b, '', req);
  const c = parse(b.config), ws = get('SELECT * FROM workspaces WHERE id=?', b.ws), ink = inkOn(c.color), to = (t) => `/go/${slug}/${t}`;
  const stories = live(b), posts = c.posts ? recent(b, c.posts) : [];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${xml(c.title)}</title><meta name="description" content="${xml(c.about)}"><meta property="og:title" content="${xml(c.title)}"><meta property="og:description" content="${xml(c.about)}"><link rel="stylesheet" href="/bio.css"></head>
<body style="--c:${c.color};--i:${ink}"><main><header>${c.logo && ws.logo ? `<img src="${xml(mediaUrl(ws.logo, 1))}" alt="">` : ''}<h1>${xml(c.title)}</h1>${c.about ? `<p>${xml(c.about)}</p>` : ''}</header>
${stories.length ? `<section class="st" aria-label="Stories">${stories.map((s) => { const src = mediaUrl(s.rfile || s.file, 1) + (s.clip_end != null ? `#t=${s.clip_start || 0},${s.clip_end}` : ''); return `<figure>${s.kind === 'image' ? `<img src="${xml(src)}" alt="">` : `<${s.kind} src="${xml(src)}" controls playsinline preload="metadata"></${s.kind}>`}<figcaption>${s.link ? `<a href="${to(`s:${s.id}`)}">${xml(s.label)}</a>` : xml(s.label)}</figcaption></figure>`; }).join('')}</section>` : ''}
${c.links.length ? `<nav aria-label="Links">${c.links.map((l) => `<a href="${to(`l:${l.id}`)}">${xml(l.label)}</a>`).join('')}</nav>` : ''}
${posts.length ? `<section class="po"><h2>Latest</h2>${posts.map((p) => `<a href="${to(`p:${p.id}`)}">${xml(p.title)}</a>`).join('')}</section>` : ''}
</main><footer><a href="/">Made with OnPurpose</a></footer></body></html>`;
}
