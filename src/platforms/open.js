// Channels that work with details the user pastes in: no developer app needed.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { safe, api, readJson } from '../net.js';
import { multipart, blob, poll, caption, trim } from './util.js';

const BSKY = 'https://bsky.social/xrpc';
const V = ['video'], VI = ['video', 'image'], VAI = ['video', 'audio', 'image'];
const field = (key, label, o = {}) => ({ key, label, ...o });
const base = (u) => { const x = new URL(/^https?:/.test(u) ? u : `https://${u}`); return x.origin; };

const decode = (s = '') => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => { try { return String.fromCodePoint(parseInt(n, x ? 16 : 10)); } catch { return ''; } })
  .replace(/&(lt|gt|quot|apos);/g, (_, n) => ({ lt: '<', gt: '>', quot: '"', apos: "'" })[n]).replace(/&amp;/g, '&');
const text = (s) => decode(decode(s)).replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim();

export function parseFeed(xml) {
  const tag = (s, n) => s.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, 'i'))?.[1];
  const attr = (s, n) => { const m = s?.match(new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i')); return m && decode(m[1] ?? m[2]); };
  const head = xml.split(/<(?:item|entry)[\s>]/i)[0];
  const items = [...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)].map(([, , b]) => {
    const enc = b.match(/<enclosure\b[^>]*>/i)?.[0] || b.match(/<link\b[^>]*rel=["']enclosure["'][^>]*>/i)?.[0]
      || [...b.matchAll(/<media:content\b[^>]*>/gi)].map((m) => m[0]).find((m) => /video|audio|image/.test(m));
    const url = attr(enc, 'url') || attr(enc, 'href');
    const type = attr(enc, 'type') || attr(enc, 'medium') || '';
    const link = text(tag(b, 'link')) || attr(b.match(/<link\b[^>]*>/i)?.[0], 'href');
    const dur = text(tag(b, 'itunes:duration'));
    return {
      externalId: text(tag(b, 'guid')) || text(tag(b, 'id')) || url || link, title: text(tag(b, 'title')) || 'Untitled',
      description: text(tag(b, 'description') || tag(b, 'itunes:summary') || tag(b, 'media:description') || tag(b, 'summary')).slice(0, 8000),
      kind: /^video/.test(type) ? 'video' : /^image/.test(type) ? 'image' : 'audio', url, link,
      published: Date.parse(text(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated'))) || Date.now(),
      duration: dur ? dur.split(':').reduce((a, x) => a * 60 + Number(x), 0) || null : null,
    };
  }).filter((i) => i.externalId);
  return { title: text(tag(head, 'title')) || 'Feed', items };
}

export const upload = {
  id: 'upload', name: 'Upload library', roles: ['source'], media: VAI, auth: 'none',
  note: 'Drop files in from your computer. Every workspace has one.',
};
export const rss = {
  id: 'rss', name: 'Podcast or RSS feed', roles: ['source'], media: VAI, auth: 'fields',
  note: 'New episodes arrive by themselves.', fields: [field('url', 'Feed address', { placeholder: 'https://example.com/feed.xml' })],
  async verify(c) { const f = await this.load(c); return { name: f.title, externalId: c.url }; },
  async load(c) {
    const res = await safe(c.url, { headers: { 'user-agent': 'OnPurpose/1.0', accept: 'application/rss+xml, application/xml, text/xml, */*' } });
    if (!res.ok) throw new Error(`The feed answered with an error (${res.status}).`);
    const body = await res.text();
    if (!/<(rss|feed|rdf)/i.test(body)) throw new Error('That address does not look like a feed.');
    return parseFeed(body);
  },
  async list({ creds }) { return (await this.load(creds)).items.filter((i) => i.url); },
};
export const feed = {
  id: 'feed', name: 'OnPurpose podcast feed', roles: ['destination'], media: ['audio', 'video'], auth: 'fields',
  note: 'We host a feed you can submit to Apple Podcasts, Spotify and other players.',
  fields: [field('title', 'Show title'), field('author', 'Author'), field('about', 'Show description', { long: true, optional: true })],
  async verify(c) { return { name: c.title }; },
  async publish({ keepFile, publicUrl }) { await keepFile(); return { url: publicUrl }; },
};
export const bluesky = {
  id: 'bluesky', name: 'Bluesky', roles: ['destination'], media: VI, auth: 'fields', limit: 300,
  note: 'Use an app password, not your main one.', fields: [field('handle', 'Handle', { placeholder: 'you.bsky.social' }), field('password', 'App password', { secret: true })],
  login: (c) => api('Bluesky', `${BSKY}/com.atproto.server.createSession`, { json: { identifier: c.handle.replace(/^@/, ''), password: c.password } }),
  async verify(c) { const s = await this.login(c); return { name: `@${s.handle}`, externalId: s.did }; },
  async stats({ ids }) {
    const r = await api('Bluesky', `https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?${ids.map((i) => `uris=${encodeURIComponent(i)}`).join('&')}`);
    return Object.fromEntries(r.posts.map((p) => [p.uri, { likes: p.likeCount, comments: p.replyCount }]));
  },
  async publish({ creds, post, file, mime, size, info }) {
    const s = await this.login(creds);
    let embed;
    if (mime.startsWith('image/')) {
      const up = await api('Bluesky', `${BSKY}/com.atproto.repo.uploadBlob`, { method: 'POST', body: await blob(file, mime), bearer: s.accessJwt, headers: { 'content-type': mime } });
      embed = { $type: 'app.bsky.embed.images', images: [{ alt: post.title, image: up.blob }] };
    } else {
      const pds = s.didDoc?.service?.find((x) => x.id.endsWith('#atproto_pds'))?.serviceEndpoint || 'https://bsky.social';
      const auth = (aud, lxm) => api('Bluesky', `${BSKY}/com.atproto.server.getServiceAuth?${new URLSearchParams({ aud, lxm, exp: Math.floor(Date.now() / 1000) + 1500 })}`, { bearer: s.accessJwt });
      const t = await auth(`did:web:${new URL(pds).hostname}`, 'com.atproto.repo.uploadBlob');
      const res = await safe(`https://video.bsky.app/xrpc/app.bsky.video.uploadVideo?${new URLSearchParams({ did: s.did, name: `${post.id}.mp4` })}`, { method: 'POST', body: await blob(file, mime), headers: { authorization: `Bearer ${t.token}`, 'content-type': 'video/mp4', 'content-length': String(size) }, timeout: 15 * 60000 });
      const j = await res.json();
      const jobId = j.jobId || j.jobStatus?.jobId;
      if (!jobId) throw new Error(`Bluesky: ${j.message || j.error || 'video upload was refused'}`);
      const b = await poll('Bluesky video', async () => {
        const { jobStatus: k } = await api('Bluesky', `https://video.bsky.app/xrpc/app.bsky.video.getJobStatus?jobId=${encodeURIComponent(jobId)}`);
        if (k.state === 'JOB_STATE_FAILED') throw new Error(`Bluesky: ${k.message || k.error || 'video processing failed'}`);
        return k.blob;
      }, { every: 3000 });
      embed = { $type: 'app.bsky.embed.video', video: b, alt: trim(post.title, 900), ...(info?.width ? { aspectRatio: { width: info.width, height: info.height } } : {}) };
    }
    const body = caption(post, 300);
    const facets = [];
    for (const m of body.matchAll(/(^|\s)(#[\p{L}\p{N}_]+)|https?:\/\/[^\s]+/gu)) {
      const word = m[2] || m[0], at = m.index + (m[2] ? m[1].length : 0);
      const byteStart = Buffer.byteLength(body.slice(0, at));
      facets.push({ index: { byteStart, byteEnd: byteStart + Buffer.byteLength(word) }, features: [m[2] ? { $type: 'app.bsky.richtext.facet#tag', tag: word.slice(1) } : { $type: 'app.bsky.richtext.facet#link', uri: word }] });
    }
    const r = await api('Bluesky', `${BSKY}/com.atproto.repo.createRecord`, { bearer: s.accessJwt, json: { repo: s.did, collection: 'app.bsky.feed.post', record: { $type: 'app.bsky.feed.post', text: body, facets, embed, createdAt: new Date().toISOString() } } });
    return { id: r.uri, url: `https://bsky.app/profile/${s.handle}/post/${r.uri.split('/').pop()}` };
  },
};
export const mastodon = {
  id: 'mastodon', name: 'Mastodon', roles: ['destination'], media: VAI, auth: 'fields', limit: 500,
  note: 'Settings → Development → New application, with write:media and write:statuses.',
  fields: [field('server', 'Server', { placeholder: 'mastodon.social' }), field('token', 'Access token', { secret: true })],
  async verify(c) { const a = await api('Mastodon', `${base(c.server)}/api/v1/accounts/verify_credentials`, { bearer: c.token, fetcher: safe }); return { name: `@${a.username}@${new URL(base(c.server)).host}`, externalId: a.id }; },
  async stats({ creds, ids }) {
    const out = {};
    for (const i of ids) { try { const s = await api('Mastodon', `${base(creds.server)}/api/v1/statuses/${encodeURIComponent(i)}`, { bearer: creds.token, fetcher: safe }); out[i] = { likes: s.favourites_count, comments: s.replies_count }; } catch (e) { if (e.status !== 404) throw e; } }
    return out;
  },
  async publish({ creds, post, file, mime }) {
    const h = base(creds.server), o = { bearer: creds.token, fetcher: safe };
    const m = await api('Mastodon', `${h}/api/v2/media`, { ...o, body: await multipart({ description: trim(post.title, 1000) }, 'file', file, mime), timeout: 15 * 60000 });
    if (!m.url) await poll('Mastodon media', async () => (await api('Mastodon', `${h}/api/v1/media/${m.id}`, o)).url, { every: 3000 });
    const s = await api('Mastodon', `${h}/api/v1/statuses`, { ...o, json: { status: caption(post, 500), media_ids: [m.id] }, headers: { 'idempotency-key': post.id } });
    return { id: s.id, url: s.url };
  },
};
export const telegram = {
  id: 'telegram', name: 'Telegram channel', roles: ['destination'], media: VAI, auth: 'fields', limit: 1024, maxMb: 50,
  note: 'Make a bot with @BotFather and add it to the channel as an admin.',
  fields: [field('token', 'Bot token', { secret: true }), field('chat', 'Channel', { placeholder: '@yourchannel' })],
  async verify(c) {
    if (!/^\d+:[\w-]+$/.test(c.token)) throw new Error('That does not look like a bot token.');
    const r = await api('Telegram', `https://api.telegram.org/bot${c.token}/getChat`, { json: { chat_id: c.chat } });
    return { name: r.result.title || c.chat, externalId: String(r.result.id) };
  },
  async publish({ creds, post, file, mime }) {
    const k = mime.startsWith('image/') ? 'Photo' : mime.startsWith('audio/') ? 'Audio' : 'Video';
    const r = await api('Telegram', `https://api.telegram.org/bot${creds.token}/send${k}`, { body: await multipart({ chat_id: creds.chat, caption: caption(post, 1024), ...(k === 'Video' ? { supports_streaming: true } : {}) }, k.toLowerCase(), file, mime), timeout: 10 * 60000 });
    return { id: String(r.result.message_id), url: r.result.chat.username ? `https://t.me/${r.result.chat.username}/${r.result.message_id}` : null };
  },
};
export const discord = {
  id: 'discord', name: 'Discord channel', roles: ['destination'], media: VAI, auth: 'fields', limit: 2000, maxMb: 10,
  note: 'Channel settings → Integrations → Webhooks.', fields: [field('url', 'Webhook address', { secret: true })],
  check(u) { if (!/^https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(u)) throw new Error('That does not look like a Discord webhook address.'); return u; },
  async verify(c) { const w = await api('Discord', this.check(c.url)); return { name: w.name, externalId: w.id }; },
  async publish({ creds, post, file, mime }) {
    const r = await api('Discord', `${this.check(creds.url)}?wait=true`, { body: await multipart({ payload_json: JSON.stringify({ content: caption(post, 2000), allowed_mentions: { parse: [] } }) }, 'files[0]', file, mime), timeout: 10 * 60000 });
    return { id: r.id };
  },
};
export const webhook = {
  id: 'webhook', name: 'Webhook', roles: ['destination'], media: VAI, auth: 'fields',
  note: 'Sends the text and a download link to your own tools, Zapier, Make or n8n.',
  fields: [field('url', 'Address to call'), field('secret', 'Signing secret', { secret: true, optional: true })],
  async verify(c) { return { name: new URL(c.url).host, externalId: c.url }; },
  async publish({ creds, post, mime, publicUrl }) {
    const body = JSON.stringify({ event: 'post.published', id: post.id, title: post.title, description: post.description, media: { url: publicUrl, type: mime } });
    const headers = { 'content-type': 'application/json' };
    if (creds.secret) headers['x-onpurpose-signature'] = `sha256=${crypto.createHmac('sha256', creds.secret).update(body).digest('hex')}`;
    const res = await safe(creds.url, { method: 'POST', body, headers });
    if (!res.ok) throw new Error(`Webhook answered with ${res.status}.`);
    await res.body?.cancel();
    return {};
  },
};
