export function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'muted') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter((x) => x != null && x !== false));
  if (tag === 'select' && props?.value != null) e.value = props.value;
  return e;
}
export const $ = (s, r = document) => r.querySelector(s);
let timer;
export function toast(msg, bad) { const t = $('#toast'); t.textContent = msg; t.className = bad ? 'on bad' : 'on'; clearTimeout(timer); timer = setTimeout(() => { t.className = ''; }, bad ? 7000 : 3500); }
export async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch(`/api${path}`, { method, headers: { 'x-onpurpose': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }).catch(() => { throw new Error('The server cannot be reached. Check your connection.'); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong.'), { status: r.status });
  return j;
}
export function sendFile(path, file, onprogress) {
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest();
    x.open('PUT', `/api${path}`); x.setRequestHeader('x-onpurpose', '1'); x.setRequestHeader('content-type', 'application/octet-stream');
    x.upload.onprogress = (e) => e.lengthComputable && onprogress?.(e.loaded / e.total);
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch { /* not json */ } x.status < 300 ? ok(j) : no(new Error(j.error || 'Upload failed.')); };
    x.onerror = () => no(new Error('Upload failed. Check your connection.'));
    x.send(file);
  });
}
/** Run an action from a button: lock it, show errors. */
export const act = (fn, done) => async (ev) => {
  ev?.preventDefault?.();
  const b = ev?.submitter || ev?.currentTarget; const btn = b?.tagName === 'BUTTON' ? b : null;
  if (btn) btn.disabled = true;
  try { const r = await fn(ev); if (done) toast(done); return r; } catch (e) { toast(e.message, true); } finally { if (btn) btn.disabled = false; }
};
export const clock = (s) => { s = Math.round(s || 0); const m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return s >= 3600 ? `${Math.floor(s / 3600)}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
export const when = (ms, tz) => new Intl.DateTimeFormat(undefined, { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(ms);
export function modal(title, body, { wide } = {}) {
  const d = h('dialog', { class: wide ? 'wide' : '', 'aria-label': title }, h('div', { class: 'bar' }, h('h2', {}, title), h('button', { class: 'btn quiet', type: 'button', onclick: () => d.close() }, 'Close')), body);
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
  return d;
}
