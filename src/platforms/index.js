import crypto from 'node:crypto';
import { config } from '../config.js';
import { api } from '../net.js';
import { get, update } from '../db.js';
import { decrypt, encrypt } from '../util.js';
import * as open from './open.js';
import * as oauth from './oauth.js';

const list = [open.upload, open.rss, oauth.youtube, oauth.tiktok, oauth.instagram, oauth.facebook, oauth.threads, oauth.linkedin, oauth.x, oauth.pinterest, open.bluesky, open.mastodon, open.telegram, open.discord, open.feed, oauth.drive, oauth.dropbox, oauth.zoom, open.webhook];
export const platforms = Object.fromEntries(list.map((p) => [p.id, p]));

export const appOf = (p) => { const e = p.oauth?.env; const a = e && { id: process.env[`${e}_CLIENT_ID`], secret: process.env[`${e}_CLIENT_SECRET`] }; return a?.id && a?.secret ? a : null; };
export const describe = (p) => ({ id: p.id, name: p.name, roles: p.roles, media: p.media, auth: p.auth, note: p.note, fields: p.fields || [], settings: p.settings || [], limit: p.limit || null, ready: p.auth !== 'oauth' || !!appOf(p), env: p.oauth?.env });
export const redirectUri = (p) => `${config.publicUrl}/oauth/${p.id}`;

export function authorizeUrl(p, state) {
  const app = appOf(p), o = p.oauth;
  const q = { [o.idKey || 'client_id']: app.id, redirect_uri: redirectUri(p), response_type: 'code', state, ...(o.scope ? { scope: o.scope } : {}), ...o.extra };
  const verifier = o.pkce ? crypto.randomBytes(32).toString('base64url') : null;
  if (verifier) Object.assign(q, { code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
  return { url: `${o.authorize}?${new URLSearchParams(q)}`, verifier };
}
async function tokenCall(p, form) {
  const app = appOf(p), o = p.oauth;
  if (!app) throw new Error(`${p.name} is not set up on this server.`);
  const headers = o.basic ? { authorization: `Basic ${Buffer.from(`${app.id}:${app.secret}`).toString('base64')}` } : {};
  return api(p.name, o.token, { headers, form: { ...form, ...(o.basic ? {} : { [o.idKey || 'client_id']: app.id, client_secret: app.secret }) } });
}
const stamp = (t, old = {}) => ({ ...old, access_token: t.access_token, refresh_token: t.refresh_token || old.refresh_token, expires: t.expires_in ? Date.now() + t.expires_in * 1000 : 0 });

export async function finishOauth(p, code, verifier) {
  let t = await tokenCall(p, { grant_type: 'authorization_code', code, redirect_uri: redirectUri(p), ...(verifier ? { code_verifier: verifier } : {}) });
  if (p.oauth.after) t = { ...t, ...(await p.oauth.after(t, appOf(p))) };
  const found = await p.accounts(t);
  return found.map((a) => ({ name: a.name, externalId: a.externalId, creds: { ...stamp(t), ...a.creds } }));
}

const refreshing = new Map();
/** Credentials that are ready to use, refreshed when they are about to run out. */
export async function credsFor(conn) {
  const p = platforms[conn.platform], c = decrypt(conn.creds);
  const early = p.oauth?.refresh ? 7 * 864e5 : 5 * 60000;
  if (p.auth !== 'oauth' || !c.expires || c.expires - early > Date.now()) return c;
  if (!refreshing.has(conn.id)) {
    refreshing.set(conn.id, (async () => {
      const fresh = decrypt(get('SELECT creds FROM connections WHERE id=?', conn.id).creds);
      if (!p.oauth.refresh && !fresh.refresh_token) { if (fresh.expires > Date.now()) return fresh; throw new Error(`${p.name} needs to be connected again.`); }
      const t = p.oauth.refresh ? await p.oauth.refresh(fresh) : await tokenCall(p, { grant_type: 'refresh_token', refresh_token: fresh.refresh_token });
      const next = stamp(t, fresh);
      update('connections', conn.id, { creds: encrypt(next), status: 'ok', error: null });
      return next;
    })().finally(() => refreshing.delete(conn.id)));
  }
  return refreshing.get(conn.id);
}
