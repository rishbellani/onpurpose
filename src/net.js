// Two ways out: `api` for fixed platform hosts, and `safe` for addresses a user
// typed in, which must never reach this server's own network.
import net from 'node:net';
import dns from 'node:dns';
import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import { fetch as ufetch, Agent, buildConnector, EnvHttpProxyAgent } from 'undici';
import { config } from './config.js';

const blocked = new net.BlockList();
for (const [a, b] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(a, b, 'ipv4');
for (const [a, b] of [['::', 127], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['2002::', 16]]) blocked.addSubnet(a, b, 'ipv6');

export function isPrivate(ip) {
  const v = net.isIP(ip);
  if (v === 6 && /^::ffff:/i.test(ip)) return blocked.check(ip, 'ipv6') || !net.isIPv4(ip.slice(7)) || isPrivate(ip.slice(7));
  return !v || blocked.check(ip, v === 6 ? 'ipv6' : 'ipv4');
}
const refuse = () => Object.assign(new Error('That address points to a private network and cannot be used.'), { code: 'EPRIVATE' });
const connector = buildConnector({
  timeout: 15000,
  lookup(host, opts, cb) {
    dns.lookup(host, { ...opts, all: true }, (err, list) => {
      if (err) return cb(err);
      if (list.some((a) => isPrivate(a.address))) return cb(refuse());
      opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
    });
  },
});
// Literal addresses never reach lookup(), so they are checked here as well. Every
// redirect opens its connection through this same function.
const guarded = new Agent({
  connect(opts, cb) {
    const host = opts.hostname.replace(/^\[|\]$/g, '');
    return net.isIP(host) && isPrivate(host) ? cb(refuse()) : connector(opts, cb);
  },
});
const open = process.env.HTTPS_PROXY || process.env.https_proxy ? new EnvHttpProxyAgent() : new Agent();

async function call(dispatcher, url, opts = {}) {
  const { timeout = 60000, ...o } = opts;
  try {
    return await ufetch(url, { ...o, dispatcher, signal: AbortSignal.timeout(timeout) });
  } catch (e) {
    const c = e.cause || e;
    throw new Error(c.code === 'EPRIVATE' ? c.message : `Could not reach ${new URL(url).hostname} (${c.code || c.message})`);
  }
}
export const safe = (url, opts) => {
  if (!/^https?:$/.test(new URL(url).protocol)) throw new Error('Only http and https addresses are supported.');
  return call(config.allowPrivateNet ? open : guarded, url, opts);
};
export const raw = (url, opts) => call(open, url, opts);

export async function readJson(res, what) {
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = {}; }
  const err = body.error;
  const code = typeof err === 'object' ? err?.code : null;
  if (!res.ok || (err && code !== 'ok')) {
    const msg = (typeof err === 'object' ? err?.message : null) || body.error_description || body.message || body.detail || (typeof err === 'string' ? err : '') || text.slice(0, 200);
    throw Object.assign(new Error(`${what}: ${msg || 'request failed'} (${res.status})`), { status: res.status });
  }
  return body;
}
/** Call a platform's JSON API. `json` and `form` set the body. */
export async function api(what, url, { json, form, bearer, headers = {}, fetcher = raw, ...o } = {}) {
  const h = { accept: 'application/json', ...headers };
  if (bearer) h.authorization = `Bearer ${bearer}`;
  if (json) { h['content-type'] = 'application/json'; o.body = JSON.stringify(json); }
  if (form) o.body = new URLSearchParams(form);
  if (o.body && !o.method) o.method = 'POST';
  return readJson(await fetcher(url, { ...o, headers: h }), what);
}
export async function download(url, file, { headers, max = config.maxUpload, fetcher = safe } = {}) {
  const res = await fetcher(url, { headers, timeout: 30 * 60000 });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  let n = 0;
  const cap = new Transform({ transform(c, _, cb) { n += c.length; cb(n > max ? new Error('File is larger than this server allows.') : null, c); } });
  try { await pipeline(Readable.fromWeb(res.body), cap, fs.createWriteStream(file)); } catch (e) { fs.rmSync(file, { force: true }); throw e; }
  return { type: res.headers.get('content-type') || '', size: n };
}
