import crypto from 'node:crypto';
import { config } from './config.js';

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const id = () => crypto.randomBytes(9).toString('base64url');
export const token = () => crypto.randomBytes(24).toString('base64url');
export const now = () => Date.now();
export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const parse = (s, d = null) => { try { return s == null ? d : JSON.parse(s); } catch { return d; } };

const key = (use) => crypto.hkdfSync('sha256', config.secret, 'onpurpose', use, 32);
const encKey = Buffer.from(key('tokens'));
const signKey = Buffer.from(key('links'));

export function encrypt(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', encKey, iv);
  const body = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
export function decrypt(s) {
  if (!s) return {};
  const b = Buffer.from(s, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', encKey, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
}
export function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${crypto.createHmac('sha256', signKey).update(body).digest('base64url')}`;
}
export function unsign(t) {
  const [body, mac] = String(t).split('.');
  if (!body || !mac) return null;
  const want = crypto.createHmac('sha256', signKey).update(body).digest();
  const got = Buffer.from(mac, 'base64url');
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  const p = parse(Buffer.from(body, 'base64url').toString('utf8'));
  return !p || (p.exp && p.exp < Date.now()) ? null : p;
}
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(pw, salt, 32).toString('hex')}`;
}
export function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  return crypto.timingSafeEqual(crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 32), Buffer.from(hash, 'hex'));
}
export const xml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
