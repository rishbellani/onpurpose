import fs from 'node:fs';
import path from 'node:path';
import { FormData } from 'undici';
import { raw } from '../net.js';
import { sleep } from '../util.js';

export const blob = (file, type) => fs.openAsBlob(file, { type });
export async function multipart(fields, fileField, file, mime, name) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v != null && v !== '') f.set(k, String(v));
  f.set(fileField, await blob(file, mime), name || path.basename(file));
  return f;
}
/** PUT a byte range of a file and return the response. */
export async function putPart(url, file, start, end, headers = {}, method = 'PUT') {
  const body = (await blob(file)).slice(start, end);
  const res = await raw(url, { method, headers, body, timeout: 30 * 60000 });
  if (!res.ok && res.status !== 308) throw new Error(`Upload failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return res;
}
export async function poll(what, fn, { every = 5000, minutes = 15 } = {}) {
  const stop = Date.now() + minutes * 60000;
  while (Date.now() < stop) { const r = await fn(); if (r) return r; await sleep(every); }
  throw new Error(`${what} is still processing after ${minutes} minutes.`);
}
export const trim = (s, n) => { const a = [...(s || '')]; return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };
/** Title and description as one caption, without saying the same thing twice. */
export const caption = (p, n) => trim(!p.description ? p.title : p.description.startsWith(p.title) ? p.description : `${p.title}\n\n${p.description}`, n);
