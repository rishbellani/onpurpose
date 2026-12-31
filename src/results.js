// How published posts are doing. Numbers are kept per day, for good.
import { all, get, run, update } from './db.js';
import { now, parse } from './util.js';
import { platforms, credsFor } from './platforms/index.js';

run(`CREATE TABLE IF NOT EXISTS results(post_id TEXT NOT NULL REFERENCES posts ON DELETE CASCADE, day TEXT NOT NULL, views INTEGER, likes INTEGER, comments INTEGER, PRIMARY KEY(post_id,day))`);
if (!all('PRAGMA table_info(posts)').some((c) => c.name === 'checked')) run('ALTER TABLE posts ADD COLUMN checked INTEGER');
const H = 3600000;

/** New posts are checked every 3 hours, week-old ones daily, older ones weekly. */
export async function refreshResults({ ws, force } = {}) {
  const t = now(), can = Object.values(platforms).filter((p) => p.stats).map((p) => p.id);
  const due = all(`SELECT p.id, p.remote_id, p.connection_id FROM posts p JOIN connections c ON c.id=p.connection_id WHERE p.status='published' AND p.remote_id IS NOT NULL AND c.platform IN (${can.map(() => '?')}) ${ws ? 'AND p.ws=?' : ''} AND (p.checked IS NULL OR p.checked < ? - ${force ? 5 * 60000 : `(CASE WHEN p.published > ? THEN ${3 * H} WHEN p.published > ? THEN ${24 * H} ELSE ${168 * H} END)`}) ORDER BY p.published DESC LIMIT 500`, ...can, ...(ws ? [ws] : []), t, ...(force ? [] : [t - 168 * H, t - 1440 * H]));
  const errors = [];
  for (const [c, list] of Object.entries(Object.groupBy(due, (p) => p.connection_id))) {
    const conn = get('SELECT * FROM connections WHERE id=?', c), p = platforms[conn.platform];
    for (let i = 0; i < list.length; i += 20) {
      const part = list.slice(i, i + 20);
      for (const x of part) update('posts', x.id, { checked: t });
      try {
        const got = await p.stats({ creds: await credsFor(conn), conn, settings: parse(conn.settings, {}), ids: part.map((x) => x.remote_id) });
        for (const x of part) { const r = got[x.remote_id]; if (r) run('INSERT INTO results(post_id,day,views,likes,comments) VALUES(?,?,?,?,?) ON CONFLICT DO UPDATE SET views=excluded.views, likes=excluded.likes, comments=excluded.comments', x.id, new Date(t).toISOString().slice(0, 10), r.views ?? null, r.likes ?? null, r.comments ?? null); }
      } catch (e) { errors.push(`${conn.name}: ${e.message}`); break; }
    }
  }
  return errors;
}
/** One client, or several at once. Totals count every post; the list shows the best 500. */
export function resultsFor(ws, days) {
  const list = [ws].flat(), inWs = `p.ws IN (${list.map(() => '?')}) AND p.published>=?`, latest = 'JOIN results r ON r.post_id=p.id AND r.day=(SELECT max(day) FROM results x WHERE x.post_id=p.id)';
  const since = days ? now() - days * 24 * H : 0;
  const posts = all(`SELECT p.id, p.title, p.url, p.published, p.item_id itemId, c.name channel, c.platform, w.name client, r.views, r.likes, r.comments FROM posts p JOIN connections c ON c.id=p.connection_id JOIN workspaces w ON w.id=p.ws ${latest} WHERE ${inWs} ORDER BY COALESCE(r.views, r.likes, 0) DESC LIMIT 500`, ...list, since);
  const by = all(`SELECT c.name channel, c.platform, w.name client, count(*) posts, sum(r.views) views, sum(r.likes) likes, sum(r.comments) comments FROM posts p JOIN connections c ON c.id=p.connection_id JOIN workspaces w ON w.id=p.ws ${latest} WHERE ${inWs} GROUP BY c.id ORDER BY COALESCE(sum(r.views), sum(r.likes), 0) DESC`, ...list, since);
  return { posts, channels: by };
}
