// Platforms that need a developer app. Each stays switched off until its client
// id and secret are set in the environment (see README).
import fs from 'node:fs';
import { config } from '../config.js';
import { api, raw } from '../net.js';
import { sleep } from '../util.js';
import { multipart, putPart, poll, caption, trim } from './util.js';

const V = ['video'], VI = ['video', 'image'], VAI = ['video', 'audio', 'image'];
const G = `https://graph.facebook.com/${config.metaVersion}`;
const qs = (o) => new URLSearchParams(o).toString();
const each = async (ids, fn) => { const out = {}; for (const i of ids) { try { out[i] = await fn(i); } catch (e) { if (e.status !== 404 && e.status !== 400) throw e; } } return out; };
const needsHttps = (name) => { if (!config.publicUrl.startsWith('https://')) throw new Error(`${name} fetches the file from this server, so PUBLIC_URL must be a public https address.`); };
const kindOf = (mime) => mime.split('/')[0];
const AWAIT = 'This platform does not let apps download the original. Add the original file to continue.';

const google = (scope) => ({ env: 'GOOGLE', authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scope, extra: { access_type: 'offline', prompt: 'consent' } });

export const youtube = {
  id: 'youtube', name: 'YouTube', roles: ['source', 'destination'], media: V, auth: 'oauth', limit: 5000,
  oauth: google('https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly'),
  note: 'Uploads videos and Shorts. As a source it spots new videos; you add the original file.',
  settings: [{ key: 'privacy', label: 'Visibility', options: ['public', 'unlisted', 'private'] }, { key: 'kids', label: 'Made for kids', options: ['no', 'yes'] }],
  async accounts(t) {
    const r = await api('YouTube', 'https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails&mine=true', { bearer: t.access_token });
    if (!r.items?.length) throw new Error('This Google account has no YouTube channel.');
    return r.items.map((c) => ({ name: c.snippet.title, externalId: c.id, creds: { uploads: c.contentDetails.relatedPlaylists.uploads } }));
  },
  async list({ creds }) {
    const r = await api('YouTube', `https://www.googleapis.com/youtube/v3/playlistItems?${qs({ part: 'snippet', maxResults: 50, playlistId: creds.uploads })}`, { bearer: creds.access_token });
    return r.items.map(({ snippet: s }) => ({ externalId: s.resourceId.videoId, title: s.title, description: s.description, kind: 'video', link: `https://youtu.be/${s.resourceId.videoId}`, published: Date.parse(s.publishedAt), await: AWAIT }));
  },
  async stats({ creds, ids }) {
    const r = await api('YouTube', `https://www.googleapis.com/youtube/v3/videos?${qs({ part: 'statistics', id: ids.join(',') })}`, { bearer: creds.access_token });
    return Object.fromEntries(r.items.map(({ id, statistics: s }) => [id, { views: +s.viewCount || 0, likes: +s.likeCount || 0, comments: +s.commentCount || 0 }]));
  },
  async publish({ creds, post, file, mime, size, settings }) {
    const start = await raw('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
      method: 'POST', headers: { authorization: `Bearer ${creds.access_token}`, 'content-type': 'application/json', 'x-upload-content-type': mime, 'x-upload-content-length': String(size) },
      body: JSON.stringify({ snippet: { title: trim(post.title.replace(/[<>]/g, ''), 100), description: trim(post.description.replace(/[<>]/g, ''), 4900) }, status: { privacyStatus: settings.privacy || 'public', selfDeclaredMadeForKids: settings.kids === 'yes' } }),
    });
    const url = start.headers.get('location');
    if (!start.ok || !url) throw new Error(`YouTube: ${(await start.text()).slice(0, 300)}`);
    const v = await (await putPart(url, file, 0, size, { 'content-type': mime })).json();
    return { id: v.id, url: `https://youtu.be/${v.id}` };
  },
};
export const drive = {
  id: 'drive', name: 'Google Drive', roles: ['source', 'destination'], media: VAI, auth: 'oauth',
  oauth: google('https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file'),
  note: 'Watch a folder, or keep a backup of everything you publish.', settings: [{ key: 'folder', label: 'Folder ID (from its link)', placeholder: 'root' }],
  async accounts(t) { const { user } = await api('Google Drive', 'https://www.googleapis.com/drive/v3/about?fields=user', { bearer: t.access_token }); return [{ name: `Drive – ${user.displayName}`, externalId: user.permissionId }]; },
  async list({ creds, settings }) {
    const folder = (settings.folder || 'root').replace(/[^\w-]/g, '');
    const r = await api('Google Drive', `https://www.googleapis.com/drive/v3/files?${qs({ q: `'${folder}' in parents and trashed=false and (mimeType contains 'video/' or mimeType contains 'audio/' or mimeType contains 'image/')`, fields: 'files(id,name,mimeType,createdTime,description,webViewLink)', orderBy: 'createdTime desc', pageSize: 100 })}`, { bearer: creds.access_token });
    return r.files.map((f) => ({ externalId: f.id, title: f.name.replace(/\.\w+$/, ''), description: f.description || '', kind: kindOf(f.mimeType), link: f.webViewLink, published: Date.parse(f.createdTime), url: `https://www.googleapis.com/drive/v3/files/${f.id}?alt=media`, authed: true }));
  },
  async publish({ creds, post, file, mime, size, settings, ext }) {
    const s = await raw('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,webViewLink', { method: 'POST', headers: { authorization: `Bearer ${creds.access_token}`, 'content-type': 'application/json', 'x-upload-content-type': mime }, body: JSON.stringify({ name: `${trim(post.title, 120)}${ext}`, description: post.description, ...(settings.folder ? { parents: [settings.folder] } : {}) }) });
    if (!s.ok) throw new Error(`Google Drive: ${(await s.text()).slice(0, 300)}`);
    const f = await (await putPart(s.headers.get('location'), file, 0, size, { 'content-type': mime })).json();
    return { id: f.id, url: f.webViewLink };
  },
};
export const dropbox = {
  id: 'dropbox', name: 'Dropbox', roles: ['source', 'destination'], media: VAI, auth: 'oauth',
  oauth: { env: 'DROPBOX', authorize: 'https://www.dropbox.com/oauth2/authorize', token: 'https://api.dropboxapi.com/oauth2/token', extra: { token_access_type: 'offline' } },
  note: 'Watch a folder, or keep a backup of everything you publish.', settings: [{ key: 'folder', label: 'Folder path', placeholder: '/OnPurpose' }],
  async accounts(t) { const a = await api('Dropbox', 'https://api.dropboxapi.com/2/users/get_current_account', { method: 'POST', bearer: t.access_token }); return [{ name: `Dropbox – ${a.name.display_name}`, externalId: a.account_id }]; },
  path: (s) => { const p = (s.folder || '').trim().replace(/\/+$/, ''); return p && !p.startsWith('/') ? `/${p}` : p; },
  arg: (o) => JSON.stringify(o).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`),
  async list({ creds, settings }) {
    const out = [];
    let r = await api('Dropbox', 'https://api.dropboxapi.com/2/files/list_folder', { bearer: creds.access_token, json: { path: this.path(settings), limit: 1000 } });
    for (;;) { out.push(...r.entries); if (!r.has_more) break; r = await api('Dropbox', 'https://api.dropboxapi.com/2/files/list_folder/continue', { bearer: creds.access_token, json: { cursor: r.cursor } }); }
    return out.flatMap((f) => {
      const x = f.name.match(/\.(?:(mp4|mov|m4v|webm|mkv)|(mp3|wav|m4a|aac|flac|ogg)|(jpe?g|png|webp))$/i);
      if (f['.tag'] !== 'file' || !x) return [];
      return [{ externalId: f.id, title: f.name.replace(/\.\w+$/, ''), kind: x[1] ? 'video' : x[2] ? 'audio' : 'image', published: Date.parse(f.server_modified), url: 'https://content.dropboxapi.com/2/files/download', authed: true, headers: { 'Dropbox-API-Arg': this.arg({ path: f.id }) } }];
    });
  },
  async publish({ creds, post, file, size, settings, ext }) {
    const step = 64 * 1024 * 1024, base = 'https://content.dropboxapi.com/2/files/upload_session';
    const send = async (op, arg, a, b) => (await putPart(`${base}/${op}`, file, a, b, { authorization: `Bearer ${creds.access_token}`, 'content-type': 'application/octet-stream', 'Dropbox-API-Arg': this.arg(arg) }, 'POST')).json();
    let at = Math.min(step, size);
    const { session_id } = await send('start', { close: false }, 0, at);
    while (at < size) { const end = Math.min(size, at + step); const res = await putPart(`${base}/append_v2`, file, at, end, { authorization: `Bearer ${creds.access_token}`, 'content-type': 'application/octet-stream', 'Dropbox-API-Arg': this.arg({ cursor: { session_id, offset: at }, close: false }) }, 'POST'); await res.text(); at = end; }
    const r = await send('finish', { cursor: { session_id, offset: size }, commit: { path: `${this.path(settings)}/${trim(post.title.replace(/[/\\:*?"<>|]/g, '-'), 120)}${ext}`, mode: 'add', autorename: true } }, size, size);
    return { id: r.id };
  },
};
export const zoom = {
  id: 'zoom', name: 'Zoom recordings', roles: ['source'], media: ['video', 'audio'], auth: 'oauth', note: 'Cloud recordings from the last month.',
  oauth: { env: 'ZOOM', authorize: 'https://zoom.us/oauth/authorize', token: 'https://zoom.us/oauth/token', basic: true },
  async accounts(t) { const u = await api('Zoom', 'https://api.zoom.us/v2/users/me', { bearer: t.access_token }); return [{ name: `Zoom – ${u.first_name || u.email}`, externalId: u.id }]; },
  async list({ creds }) {
    const day = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
    const r = await api('Zoom', `https://api.zoom.us/v2/users/me/recordings?${qs({ from: day(29), to: day(-1), page_size: 100 })}`, { bearer: creds.access_token });
    return r.meetings.flatMap((m) => {
      const f = m.recording_files?.find((x) => x.file_type === 'MP4') || m.recording_files?.find((x) => x.file_type === 'M4A');
      return f?.download_url ? [{ externalId: f.id, title: m.topic, kind: f.file_type === 'MP4' ? 'video' : 'audio', published: Date.parse(m.start_time), url: f.download_url, authed: true }] : [];
    });
  },
};
const meta = (scope) => ({
  env: 'META', authorize: `https://www.facebook.com/${config.metaVersion}/dialog/oauth`, token: `${G}/oauth/access_token`, scope,
  async after(t, app) { return api('Facebook', `${G}/oauth/access_token?${qs({ grant_type: 'fb_exchange_token', client_id: app.id, client_secret: app.secret, fb_exchange_token: t.access_token })}`); },
});
const pages = async (t) => (await api('Facebook', `${G}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=100`, { bearer: t.access_token })).data;
export const facebook = {
  id: 'facebook', name: 'Facebook Page', roles: ['source', 'destination'], media: VI, auth: 'oauth',
  oauth: meta('pages_show_list,pages_read_engagement,pages_read_user_content,pages_manage_posts'), note: 'Page videos, finished lives and photos.',
  async accounts(t) { const p = await pages(t); if (!p.length) throw new Error('No Facebook Pages were shared with OnPurpose.'); return p.map((x) => ({ name: x.name, externalId: x.id, creds: { access_token: x.access_token, expires: 0 } })); },
  async list({ creds, conn }) {
    const r = await api('Facebook', `${G}/${conn.external_id}/videos?${qs({ type: 'uploaded', fields: 'id,title,description,source,created_time,length,permalink_url', limit: 50 })}`, { bearer: creds.access_token });
    return r.data.map((v) => ({ externalId: v.id, title: v.title || trim(v.description, 80) || 'Facebook video', description: v.description || '', kind: 'video', url: v.source, link: v.permalink_url && `https://www.facebook.com${v.permalink_url}`, duration: v.length, published: Date.parse(v.created_time) }));
  },
  stats: ({ creds, ids }) => each(ids, async (id) => {
    const v = await api('Facebook', `${G}/${id}?fields=views,likes.summary(true).limit(0),comments.summary(true).limit(0)`, { bearer: creds.access_token }).catch(() => api('Facebook', `${G}/${id}?fields=likes.summary(true).limit(0),comments.summary(true).limit(0)`, { bearer: creds.access_token }));
    return { views: v.views, likes: v.likes?.summary?.total_count, comments: v.comments?.summary?.total_count };
  }),
  async publish({ creds, conn, post, file, mime }) {
    const img = kindOf(mime) === 'image';
    const r = await api('Facebook', `${img ? G : G.replace('graph.', 'graph-video.')}/${conn.external_id}/${img ? 'photos' : 'videos'}`, { bearer: creds.access_token, body: await multipart(img ? { caption: caption(post, 5000) } : { title: trim(post.title, 250), description: post.description }, 'source', file, mime), timeout: 30 * 60000 });
    return { id: r.id, url: `https://www.facebook.com/${r.post_id || r.id}` };
  },
};
// Instagram and Threads both use "make a container, wait, publish".
async function container(name, host, user, bearer, body, publishEdge, field) {
  const c = await api(name, `${host}/${user}/${body.edge}`, { bearer, json: { ...body, edge: undefined } });
  await poll(name, async () => {
    const s = await api(name, `${host}/${c.id}?fields=${field},${field === 'status' ? 'error_message' : 'status'}`, { bearer });
    if (['ERROR', 'EXPIRED'].includes(s[field])) throw new Error(`${name}: ${s.error_message || s.status || 'the file could not be processed'}`);
    return s[field] === 'FINISHED';
  });
  const r = await api(name, `${host}/${user}/${publishEdge}`, { bearer, json: { creation_id: c.id } });
  const m = await api(name, `${host}/${r.id}?fields=permalink`, { bearer }).catch(() => ({}));
  return { id: r.id, url: m.permalink };
}
export const instagram = {
  id: 'instagram', shape: '9:16', name: 'Instagram', roles: ['source', 'destination'], media: VI, auth: 'oauth', limit: 2200,
  oauth: meta('pages_show_list,pages_read_engagement,instagram_basic,instagram_content_publish,business_management'), note: 'Reels, photos and Stories, for professional accounts linked to a Page.',
  settings: [{ key: 'place', label: 'Publish as', options: ['feed', 'story'] }],
  async accounts(t) { const p = (await pages(t)).filter((x) => x.instagram_business_account); if (!p.length) throw new Error('No professional Instagram account is linked to your Pages.'); return p.map((x) => ({ name: `@${x.instagram_business_account.username}`, externalId: x.instagram_business_account.id, creds: { access_token: x.access_token, expires: 0 } })); },
  async list({ creds, conn }) {
    const f = 'id,caption,media_type,media_url,permalink,timestamp';
    const [a, b] = await Promise.all(['media', 'stories'].map((e) => api('Instagram', `${G}/${conn.external_id}/${e}?fields=${f}&limit=50`, { bearer: creds.access_token })));
    return [...a.data, ...b.data].filter((m) => m.media_url && m.media_type !== 'CAROUSEL_ALBUM').map((m) => ({ externalId: m.id, title: trim((m.caption || 'Instagram post').split('\n')[0], 100), description: m.caption || '', kind: m.media_type === 'VIDEO' ? 'video' : 'image', url: m.media_url, link: m.permalink, published: Date.parse(m.timestamp) }));
  },
  // View counts need an extra Meta permission, so only likes and comments are read.
  stats: ({ creds, ids }) => each(ids, async (id) => { const m = await api('Instagram', `${G}/${id}?fields=like_count,comments_count`, { bearer: creds.access_token }); return { likes: m.like_count, comments: m.comments_count }; }),
  async publish({ creds, conn, post, mime, publicUrl, settings }) {
    needsHttps('Instagram');
    const img = kindOf(mime) === 'image', story = settings.place === 'story';
    return container('Instagram', G, conn.external_id, creds.access_token, { edge: 'media', ...(img ? { image_url: publicUrl } : { video_url: publicUrl }), ...(story ? { media_type: 'STORIES' } : { caption: caption(post, 2200), ...(img ? {} : { media_type: 'REELS' }) }) }, 'media_publish', 'status_code');
  },
};
export const threads = {
  id: 'threads', name: 'Threads', roles: ['destination'], media: VI, auth: 'oauth', limit: 500, note: 'Video and photo posts.',
  oauth: {
    env: 'THREADS', authorize: 'https://threads.net/oauth/authorize', token: 'https://graph.threads.net/oauth/access_token', scope: 'threads_basic,threads_content_publish',
    after: (t, app) => api('Threads', `https://graph.threads.net/access_token?${qs({ grant_type: 'th_exchange_token', client_secret: app.secret, access_token: t.access_token })}`),
    refresh: (c) => api('Threads', `https://graph.threads.net/refresh_access_token?${qs({ grant_type: 'th_refresh_token', access_token: c.access_token })}`),
  },
  async accounts(t) { const m = await api('Threads', 'https://graph.threads.net/v1.0/me?fields=id,username', { bearer: t.access_token }); return [{ name: `@${m.username}`, externalId: m.id }]; },
  async publish({ creds, conn, post, mime, publicUrl }) {
    needsHttps('Threads');
    const img = kindOf(mime) === 'image';
    return container('Threads', 'https://graph.threads.net/v1.0', conn.external_id, creds.access_token, { edge: 'threads', text: caption(post, 500), media_type: img ? 'IMAGE' : 'VIDEO', [img ? 'image_url' : 'video_url']: publicUrl }, 'threads_publish', 'status');
  },
};
export const tiktok = {
  id: 'tiktok', shape: '9:16', name: 'TikTok', roles: ['source', 'destination'], media: V, auth: 'oauth', limit: 2200,
  oauth: { env: 'TIKTOK', authorize: 'https://www.tiktok.com/v2/auth/authorize/', token: 'https://open.tiktokapis.com/v2/oauth/token/', scope: 'user.info.basic,video.list,video.publish', idKey: 'client_key' },
  note: 'Direct posting. As a source it spots new videos; you add the original file.',
  settings: [{ key: 'privacy', label: 'Who can watch', options: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'] }],
  async accounts(t) { const r = await api('TikTok', 'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name', { bearer: t.access_token }); return [{ name: r.data.user.display_name, externalId: r.data.user.open_id }]; },
  async list({ creds }) {
    const r = await api('TikTok', 'https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description,duration,share_url,create_time', { bearer: creds.access_token, json: { max_count: 20 } });
    return (r.data.videos || []).map((v) => ({ externalId: v.id, title: trim(v.title || v.video_description || 'TikTok video', 100), description: v.video_description || '', kind: 'video', duration: v.duration, link: v.share_url, published: v.create_time * 1000, await: AWAIT }));
  },
  async stats({ creds, ids }) {
    const known = ids.filter((i) => /^\d+$/.test(i));
    if (!known.length) return {};
    const r = await api('TikTok', 'https://open.tiktokapis.com/v2/video/query/?fields=id,view_count,like_count,comment_count', { bearer: creds.access_token, json: { filters: { video_ids: known } } });
    return Object.fromEntries(r.data.videos.map((v) => [v.id, { views: v.view_count, likes: v.like_count, comments: v.comment_count }]));
  },
  async publish({ creds, post, file, mime, size, settings }) {
    const bearer = creds.access_token, h = 'https://open.tiktokapis.com/v2/post/publish';
    const { data: me } = await api('TikTok', `${h}/creator_info/query/`, { bearer, method: 'POST' });
    const want = settings.privacy || 'PUBLIC_TO_EVERYONE';
    if (!me.privacy_level_options.includes(want)) throw new Error(`TikTok only allows these audiences for this account right now: ${me.privacy_level_options.join(', ')}. Change it in Connections.`);
    const chunk = size <= 64e6 ? size : 32e6, count = Math.max(1, Math.floor(size / chunk));
    const { data: up } = await api('TikTok', `${h}/video/init/`, { bearer, json: { post_info: { title: caption(post, 2200), privacy_level: want, disable_comment: !!me.comment_disabled, disable_duet: !!me.duet_disabled, disable_stitch: !!me.stitch_disabled }, source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunk, total_chunk_count: count } } });
    for (let i = 0; i < count; i++) { const a = i * chunk, b = i === count - 1 ? size : a + chunk; await (await putPart(up.upload_url, file, a, b, { 'content-type': mime, 'content-range': `bytes ${a}-${b - 1}/${size}` })).text(); }
    const done = await poll('TikTok', async () => { const { data: s } = await api('TikTok', `${h}/status/fetch/`, { bearer, json: { publish_id: up.publish_id } }); if (s.status === 'FAILED') throw new Error(`TikTok: ${s.fail_reason}`); return s.status === 'PUBLISH_COMPLETE' && s; });
    // TikTok spells this field "publicaly". It is empty for private posts.
    return { id: String(done.publicaly_available_post_id?.[0] || up.publish_id) };
  },
};
export const linkedin = {
  id: 'linkedin', name: 'LinkedIn', roles: ['destination'], media: VI, auth: 'oauth', limit: 3000, note: 'Posts to your personal profile.',
  oauth: { env: 'LINKEDIN', authorize: 'https://www.linkedin.com/oauth/v2/authorization', token: 'https://www.linkedin.com/oauth/v2/accessToken', scope: 'openid profile w_member_social' },
  async accounts(t) { const u = await api('LinkedIn', 'https://api.linkedin.com/v2/userinfo', { bearer: t.access_token }); return [{ name: u.name, externalId: u.sub }]; },
  async publish({ creds, conn, post, file, mime, size }) {
    const owner = `urn:li:person:${conn.external_id}`, headers = { 'linkedin-version': config.linkedinVersion, 'x-restli-protocol-version': '2.0.0' }, o = { bearer: creds.access_token, headers };
    const img = kindOf(mime) === 'image', kind = img ? 'images' : 'videos';
    const { value: v } = await api('LinkedIn', `https://api.linkedin.com/rest/${kind}?action=initializeUpload`, { ...o, json: { initializeUploadRequest: img ? { owner } : { owner, fileSizeBytes: size, uploadCaptions: false, uploadThumbnail: false } } });
    const urn = v.image || v.video;
    if (img) await (await putPart(v.uploadUrl, file, 0, size, { authorization: `Bearer ${creds.access_token}`, 'content-type': mime })).text();
    else {
      const ids = [];
      for (const p of v.uploadInstructions) { const r = await putPart(p.uploadUrl, file, p.firstByte, p.lastByte + 1, { 'content-type': 'application/octet-stream' }); ids.push(r.headers.get('etag')); }
      await finish('LinkedIn', 'https://api.linkedin.com/rest/videos?action=finalizeUpload', creds.access_token, headers, { finalizeUploadRequest: { video: urn, uploadToken: v.uploadToken || '', uploadedPartIds: ids } });
      await poll('LinkedIn video', async () => { const s = await api('LinkedIn', `https://api.linkedin.com/rest/videos/${encodeURIComponent(urn)}`, o); if (s.status === 'PROCESSING_FAILED') throw new Error('LinkedIn could not process the video.'); return s.status === 'AVAILABLE'; });
    }
    // LinkedIn's post text treats these characters as markup unless escaped.
    const commentary = caption(post, 2900).replace(/[\\|{}@[\]()<>*_~]/g, '\\$&');
    const r = await finish('LinkedIn', 'https://api.linkedin.com/rest/posts', creds.access_token, headers, { author: owner, commentary, visibility: 'PUBLIC', distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] }, content: { media: { id: urn, title: trim(post.title, 200) } }, lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false });
    const pid = r.headers.get('x-restli-id');
    return { id: pid, url: pid && `https://www.linkedin.com/feed/update/${pid}` };
  },
};
async function finish(what, url, bearer, headers, body) {
  const r = await raw(url, { method: 'POST', headers: { ...headers, authorization: `Bearer ${bearer}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const t = await r.text();
  if (!r.ok) throw new Error(`${what}: ${t.slice(0, 300)}`);
  return r;
}
export const x = {
  id: 'x', name: 'X', roles: ['destination'], media: VI, auth: 'oauth', limit: 280, note: 'X charges app owners for API use.',
  oauth: { env: 'X', authorize: 'https://x.com/i/oauth2/authorize', token: 'https://api.x.com/2/oauth2/token', scope: 'tweet.read tweet.write users.read media.write offline.access', basic: true, pkce: true },
  async accounts(t) { const { data: u } = await api('X', 'https://api.x.com/2/users/me', { bearer: t.access_token }); return [{ name: `@${u.username}`, externalId: u.id }]; },
  async publish({ creds, post, file, mime, size }) {
    const bearer = creds.access_token, h = 'https://api.x.com/2/media/upload', img = kindOf(mime) === 'image';
    const { data: m } = await api('X', `${h}/initialize`, { bearer, json: { media_type: mime, total_bytes: size, media_category: img ? 'tweet_image' : 'tweet_video' } });
    const step = 4 * 1024 * 1024;
    const b = await fs.openAsBlob(file, { type: mime });
    for (let i = 0; i * step < size; i++) {
      const { FormData } = await import('undici'); const f = new FormData();
      f.set('segment_index', String(i)); f.set('media', b.slice(i * step, Math.min(size, (i + 1) * step)), 'part');
      await api('X', `${h}/${m.id}/append`, { bearer, body: f, timeout: 5 * 60000 });
    }
    let { data: s } = await api('X', `${h}/${m.id}/finalize`, { bearer, method: 'POST' });
    while (s.processing_info && s.processing_info.state !== 'succeeded') {
      if (s.processing_info.state === 'failed') throw new Error(`X: ${s.processing_info.error?.message || 'media processing failed'}`);
      await sleep((s.processing_info.check_after_secs || 3) * 1000);
      s = (await api('X', `${h}?command=STATUS&media_id=${m.id}`, { bearer })).data;
    }
    const { data: t } = await api('X', 'https://api.x.com/2/tweets', { bearer, json: { text: caption(post, 280), media: { media_ids: [m.id] } } });
    return { id: t.id, url: `https://x.com/i/status/${t.id}` };
  },
};
export const pinterest = {
  id: 'pinterest', shape: '9:16', name: 'Pinterest', roles: ['destination'], media: VI, auth: 'oauth', limit: 800, note: 'Video and image Pins.',
  oauth: { env: 'PINTEREST', authorize: 'https://www.pinterest.com/oauth/', token: 'https://api.pinterest.com/v5/oauth/token', scope: 'user_accounts:read,boards:read,pins:read,pins:write', basic: true },
  settings: [{ key: 'board', label: 'Board ID (empty = first board)' }, { key: 'link', label: 'Link for every Pin', placeholder: 'https://' }],
  async accounts(t) { const u = await api('Pinterest', 'https://api.pinterest.com/v5/user_account', { bearer: t.access_token }); return [{ name: u.username, externalId: u.id || u.username }]; },
  async publish({ creds, post, file, mime, publicUrl, settings }) {
    const bearer = creds.access_token, h = 'https://api.pinterest.com/v5';
    const board = settings.board || (await api('Pinterest', `${h}/boards?page_size=1`, { bearer })).items[0]?.id;
    if (!board) throw new Error('Pinterest: make a board first.');
    let media;
    if (kindOf(mime) === 'image') { needsHttps('Pinterest'); media = { source_type: 'image_url', url: publicUrl }; }
    else {
      const m = await api('Pinterest', `${h}/media`, { bearer, json: { media_type: 'video' } });
      const up = await raw(m.upload_url, { method: 'POST', body: await multipart(m.upload_parameters, 'file', file, mime), timeout: 30 * 60000 });
      if (!up.ok) throw new Error(`Pinterest upload failed (${up.status}).`);
      await poll('Pinterest video', async () => { const s = await api('Pinterest', `${h}/media/${m.media_id}`, { bearer }); if (s.status === 'failed') throw new Error('Pinterest could not process the video.'); return s.status === 'succeeded'; });
      media = { source_type: 'video_id', media_id: m.media_id, cover_image_key_frame_time: 1 };
    }
    const p = await api('Pinterest', `${h}/pins`, { bearer, json: { board_id: board, title: trim(post.title, 100), description: trim(post.description, 800), media_source: media, ...(settings.link ? { link: settings.link } : {}) } });
    return { id: p.id, url: `https://www.pinterest.com/pin/${p.id}` };
  },
};
