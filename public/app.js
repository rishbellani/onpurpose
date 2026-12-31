import { h, $, toast, api, sendFile, act, clock, when, modal } from './lib.js';
let me, ws, conns, platforms, templates;
const root = $('#root');
const W = (p) => `/w/${ws.id}${p}`;
const go = (p) => { if (location.hash === `#${p}`) route(); else location.hash = p; };
const canEdit = () => ws.role !== 'viewer';
const LABEL = { scheduled: 'Scheduled', approval: 'Needs approval', waiting: 'Needs original', rendering: 'Being made', publishing: 'Sending', published: 'Published', failed: 'Failed', canceled: 'Cancelled' };
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const F = (label, input, hint) => h('label', { class: 'f' }, label, input, hint && h('small', {}, hint));
const C = (label, checked, onchange) => h('label', { class: 'c' }, h('input', { type: 'checkbox', checked, onchange: (e) => onchange(e.target.checked) }), label);
const S = (value, opts, onchange, props) => h('select', { ...props, value: value ?? '', onchange: (e) => onchange?.(e.target.value) }, opts.map(([v, t]) => h('option', { value: v }, t)));
const B = (t, onclick, cls = 'quiet s') => h('button', { class: `btn ${cls}`, type: 'button', onclick }, t);
const edit = (...x) => (canEdit() ? x : []);
const plat = (id) => platforms.find((p) => p.id === id);
const dests = () => conns.filter((c) => plat(c.platform).roles.includes('destination'));
const sources = () => conns.filter((c) => plat(c.platform).roles.includes('source'));
const connLabel = (c) => (c.platform === 'upload' ? c.name : `${c.name} (${plat(c.platform).name})`);
const empty = (t, p, b) => h('div', { class: 'empty' }, h('h2', {}, t), h('p', {}, p), b);
const sure = (title, text, label, fn) => { const d = modal(title, h('div', { class: 'stack' }, h('p', {}, text), h('div', { class: 'row' }, h('button', { class: 'btn', onclick: act(async () => { await fn(); d.close(); }) }, label)))); };
const local = (ms) => { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
const shared = async () => { const [c, t] = await Promise.all([api(W('/connections')), api(W('/templates'))]); conns = c.connections; platforms = c.platforms; templates = t; };

function auth(kind) {
  const up = kind === 'signup';
  const f = h('form', { class: 'stack', onsubmit: act(async () => {
    const b = Object.fromEntries(new FormData(f));
    await api(`/auth/${kind}`, { method: 'POST', body: { ...b, invited: !!sessionStorage.invite, tz: Intl.DateTimeFormat().resolvedOptions().timeZone } });
    me = null; go(sessionStorage.invite ? `/join/${sessionStorage.invite}` : '/');
  }) }, h('a', { class: 'logo', href: '/' }, h('img', { src: '/icon.svg', alt: '', width: 28 }), 'OnPurpose'), h('h1', {}, up ? 'Make an account' : 'Sign in'),
    up && F('Name', h('input', { name: 'name', autocomplete: 'name', required: true })), F('Email', h('input', { name: 'email', type: 'email', autocomplete: 'email', required: true })),
    F('Password', h('input', { name: 'password', type: 'password', minlength: up ? 8 : null, autocomplete: up ? 'new-password' : 'current-password', required: true }), up && 'At least 8 characters'),
    h('button', { class: 'btn' }, up ? 'Make account' : 'Sign in'), h('p', { class: 'soft' }, up ? 'Already have one? ' : 'New here? ', h('a', { href: up ? '#/login' : '#/signup' }, up ? 'Sign in' : 'Make an account')));
  root.replaceChildren(h('main', { class: 'auth' }, f));
}
function shell(path, view) {
  const nav = [['/', 'Overview'], ['/library', 'Library'], ['/workflows', 'Workflows'], ['/calendar', 'Calendar'], ['/posts', 'Posts'], ['/results', 'Results'], ['/pages', 'Link pages'], ['/templates', 'Templates'], ['/connections', 'Connections'], ['/workspace', 'Workspace']];
  const pick = S(ws.id, [...me.workspaces.map((w) => [w.id, w.name]), ['+', '+ New workspace']], (v) => {
    if (v !== '+') { localStorage.ws = v; ws = me.workspaces.find((w) => w.id === v); go('/'); return; }
    pick.value = ws.id;
    const n = h('input', { required: true });
    const d = modal('New workspace', h('form', { class: 'stack', onsubmit: act(async () => { const r = await api('/workspaces', { method: 'POST', body: { name: n.value, tz: ws.tz } }); localStorage.ws = r.id; me = null; d.close(); go('/'); }) }, F('Name', n, 'Use one for each client or show.'), h('button', { class: 'btn' }, 'Make workspace')));
  }, { 'aria-label': 'Workspace' });
  root.replaceChildren(h('div', { class: 'shell' }, h('aside', {}, h('a', { class: 'logo', href: '#/' }, h('img', { src: '/icon.svg', alt: '', width: 28 }), 'OnPurpose'), pick,
    h('nav', { 'aria-label': 'App' }, nav.map(([p, t]) => h('a', { href: `#${p}`, 'aria-current': (p === '/' ? path === '/' : path.startsWith(p)) ? 'page' : null }, t))),
    h('div', { class: 'who' }, h('span', {}, me.user.email), B('Sign out', act(async () => { await api('/auth/logout', { method: 'POST' }); me = null; go('/login'); })))), h('main', { class: 'view' }, view)));
}

// ---------- posts
const quick = (p, a, done) => act(async () => { await api(W(`/posts/${p.id}/${a}`), { method: 'POST' }); await route(); }, done);
const postRow = (p) => h('li', {}, p.thumb ? h('img', { class: 'thumb', src: p.thumb, alt: '' }) : h('span', { class: 'thumb' }),
  h('div', { class: 'main' }, h('b', {}, p.title), h('span', { class: 'soft small' }, `${p.channel} · ${when(p.published || p.at, ws.tz)}`), p.error && h('span', { class: 'err' }, p.error)), h('span', { class: `tag ${p.status}` }, LABEL[p.status]),
  h('div', { class: 'row' }, p.url && h('a', { class: 'btn quiet s', href: p.url, target: '_blank', rel: 'noopener' }, 'Open'), ...edit(p.status === 'approval' && B('Approve', quick(p, 'approve', 'Approved')), p.status === 'waiting' && h('a', { class: 'btn quiet s', href: `#/item/${p.itemId}` }, 'Add original'), ['failed', 'canceled'].includes(p.status) && B('Try again', quick(p, 'retry', 'Queued')), ['scheduled', 'approval', 'waiting', 'failed', 'canceled'].includes(p.status) && B('Edit', () => editPost(p)))));
function editPost(p) {
  const t = h('input', { value: p.title }), d = h('textarea', { rows: 6, value: p.description }), at = h('input', { type: 'datetime-local', value: local(p.at) }), tp = S(p.templateId, [['', 'Original file'], ...templates.map((x) => [x.id, x.name])]);
  const limit = plat(p.platform).limit;
  const left = h('small', { class: 'soft' }); const count = () => { left.textContent = limit ? `${[...`${t.value}\n\n${d.value}`].length} of ${limit} characters. Longer text is shortened.` : ''; }; t.oninput = d.oninput = count; count();
  const open = ['scheduled', 'approval', 'waiting'].includes(p.status);
  const save = () => api(W(`/posts/${p.id}`), { method: 'PATCH', body: { title: t.value, description: d.value, at: new Date(at.value).getTime(), templateId: tp.value || null } });
  const m = modal(`Post to ${p.channel}`, h('form', { class: 'stack', onsubmit: act(async () => { await save(); m.close(); await route(); }, 'Saved') }, p.error && h('p', { class: 'err' }, p.error), F('Title', t), F('Description', d), left, h('div', { class: 'two' }, F('Time', at, 'In your device’s time zone'), F('Template', tp)),
    h('div', { class: 'row' }, h('button', { class: 'btn' }, 'Save'), open && B('Send now', act(async () => { await save(); await api(W(`/posts/${p.id}/now`), { method: 'POST' }); m.close(); await route(); }, 'On its way'), 'quiet'), open && B('Cancel post', act(async () => { await api(W(`/posts/${p.id}/cancel`), { method: 'POST' }); m.close(); await route(); }, 'Cancelled'), 'quiet danger'), !open && B('Delete', act(async () => { await api(W(`/posts/${p.id}`), { method: 'DELETE' }); m.close(); await route(); }, 'Deleted'), 'quiet danger'))));
}
async function overview() {
  await shared();
  const [s, next, issues] = await Promise.all([api(W('/stats')), api(W('/posts?status=scheduled,rendering,publishing&dir=asc')), api(W('/posts?status=failed,approval,waiting'))]);
  const steps = [[dests().length, 'Connect a channel to post to', '/connections'], [s.items, 'Add something to the library', '/library'], [s.workflows, 'Make a workflow', '/workflow/new']];
  return h('div', { class: 'stack' }, h('div', { class: 'bar' }, h('h1', {}, ws.name), edit(h('a', { class: 'btn', href: '#/workflow/new' }, 'New workflow'))),
    steps.some((x) => !x[0]) && h('section', { class: 'card' }, h('h2', {}, 'Getting started'), h('ul', { class: 'list gap' }, steps.map(([n, t, p]) => h('li', {}, h('span', { class: 'main' }, t), n ? h('span', { class: 'tag ok' }, 'Done') : h('a', { class: 'btn quiet s', href: `#${p}` }, 'Go'))))),
    h('dl', { class: 'stats' }, [['Published, last 30 days', s.published30], ['Scheduled', s.status.scheduled || 0], ['Active workflows', s.workflows], ['In the library', s.items]].map(([t, n]) => h('div', {}, h('dt', {}, t), h('dd', {}, String(n))))),
    issues.length > 0 && h('section', { class: 'gap' }, h('h2', {}, 'Needs you'), h('ul', { class: 'list' }, issues.slice(0, 8).map(postRow))),
    h('section', { class: 'gap' }, h('h2', {}, 'Coming up'), next.length ? h('ul', { class: 'list' }, next.slice(0, 8).map(postRow)) : h('p', { class: 'soft' }, 'Nothing is scheduled.')),
    s.channels.length > 0 && h('section', { class: 'gap' }, h('h2', {}, 'Published by channel, last 30 days'), h('ul', { class: 'list' }, s.channels.map((c) => h('li', {}, h('span', { class: 'main' }, `${c.name} (${plat(c.platform).name})`), h('b', {}, String(c.n)))))));
}
async function posts(q) {
  await shared();
  const st = q.get('status') || '';
  const list = await api(W(`/posts?${st ? `status=${st}` : ''}`));
  const failed = list.filter((p) => p.status === 'failed'), wait = list.filter((p) => p.status === 'approval');
  const every = (l, a) => act(async () => { for (const p of l) await api(W(`/posts/${p.id}/${a}`), { method: 'POST' }); await route(); }, 'Done');
  return h('div', {}, h('div', { class: 'bar' }, h('h1', {}, 'Posts'), h('div', { class: 'row' }, edit(failed.length > 1 && B(`Retry ${failed.length} failed`, every(failed, 'retry')), wait.length > 1 && B(`Approve ${wait.length}`, every(wait, 'approve'))), h('div', {}, S(st, [['', 'All posts'], ...Object.entries(LABEL)], (v) => go(`/posts?status=${v}`), { 'aria-label': 'Status' })))),
    list.length ? h('ul', { class: 'list' }, list.map(postRow)) : empty('No posts here', 'Posts appear when you send something from the library or switch on a workflow.', h('a', { class: 'btn quiet', href: '#/library' }, 'Open the library')));
}
async function calendar(q) {
  await shared();
  const now = new Date(), [y, m] = (q.get('m') || `${now.getFullYear()}-${now.getMonth() + 1}`).split('-').map(Number);
  const first = new Date(y, m - 1, 1), start = new Date(y, m - 1, 1 - first.getDay()), weeks = Math.ceil((first.getDay() + new Date(y, m, 0).getDate()) / 7);
  const key = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: ws.tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const list = await api(W(`/posts?dir=asc&from=${+start - 864e5}&to=${+new Date(y, m - 1, 1 - first.getDay() + weeks * 7 + 1)}`));
  const by = Object.groupBy(list.filter((p) => p.status !== 'canceled'), (p) => key(p.at)), today = key(now);
  const mv = (n) => { const d = new Date(y, m - 1 + n, 1); go(`/calendar?m=${d.getFullYear()}-${d.getMonth() + 1}`); };
  return h('div', {}, h('div', { class: 'bar' }, h('h1', {}, first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })), h('div', { class: 'row' }, h('span', { class: 'soft small' }, ws.tz.replace(/_/g, ' ')), B('Earlier', () => mv(-1)), B('Today', () => go('/calendar')), B('Later', () => mv(1)))),
    h('div', { class: 'cal' }, DAYS.map((d) => h('div', { class: 'dow' }, d.slice(0, 3))), Array.from({ length: weeks * 7 }, (_, i) => {
      const d = new Date(y, m - 1, 1 - first.getDay() + i), k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, ps = by[k] || [];
      return h('div', { class: `${d.getMonth() !== m - 1 ? 'off ' : ''}${k === today ? 'today ' : ''}${ps.length ? '' : 'none'}` }, h('span', { class: 'n' }, String(d.getDate())), ps.map((p) => h('button', { class: p.status, title: `${p.title} – ${p.channel} – ${LABEL[p.status]}`, onclick: () => (canEdit() && !['published', 'rendering', 'publishing'].includes(p.status) ? editPost(p) : modal(p.title, h('ul', { class: 'list' }, postRow(p)))) }, `${new Intl.DateTimeFormat(undefined, { timeZone: ws.tz, hour: 'numeric', minute: '2-digit' }).format(p.at)} ${p.channel}`)));
    })));
}

// ---------- library
function pickFiles(cb, accept = 'video/*,audio/*,image/*', multiple = true) { const i = h('input', { type: 'file', accept, multiple }); i.onchange = () => i.files.length && cb([...i.files]); i.click(); }
async function uploadAll(files, box) {
  for (const f of files) {
    const bar = h('progress', { max: 1, value: 0 }), line = h('div', { class: 'card' }, h('b', {}, f.name), bar); box.append(line);
    try { await sendFile(W(`/items/upload?name=${encodeURIComponent(f.name)}`), f, (v) => { bar.value = v; }); line.remove(); } catch (e) { bar.replaceWith(h('p', { class: 'err' }, e.message)); }
  }
  if (!box.children.length) route();
}
const STATE = { await: 'Needs original', remote: 'Not downloaded' };
async function library(q) {
  await shared();
  const page = Number(q.get('page')) || 0;
  const { items, more } = await api(W(`/items?${q}`));
  const sel = new Set(), box = h('div', { class: 'stack' }), bar = h('div', { class: 'selbar', hidden: true });
  const set = (k, v) => { const n = new URLSearchParams(q); n.delete('page'); v ? n.set(k, v) : n.delete(k); go(`/library?${n}`); };
  const paint = () => { bar.hidden = !sel.size; bar.replaceChildren(h('span', {}, `${sel.size} selected`), B('Post these', () => sendItems([...sel])), B('Delete', () => sure('Delete items?', 'Their files, clips and posts are deleted too. Anything already published stays online.', 'Delete', async () => { for (const i of sel) await api(W(`/items/${i}`), { method: 'DELETE' }); await route(); }))); };
  const up = () => pickFiles((f) => uploadAll(f, box));
  const v = h('div', {}, h('div', { class: 'bar' }, h('h1', {}, 'Library'), edit(B('Upload files', up, ''))),
    h('div', { class: 'two' }, S(q.get('source') || '', [['', 'All sources'], ...sources().map((c) => [c.id, connLabel(c)])], (x) => set('source', x), { 'aria-label': 'Source' }), S(q.get('kind') || '', [['', 'All files'], ['video', 'Video'], ['audio', 'Audio'], ['image', 'Images']], (x) => set('kind', x), { 'aria-label': 'File type' }), h('input', { type: 'search', placeholder: 'Search titles and descriptions', 'aria-label': 'Search', value: q.get('q') || '', onchange: (e) => set('q', e.target.value) })),
    h('div', { class: 'gap' }, box), items.length ? h('div', { class: 'grid gap' }, items.map((i) => h('div', { class: 'tile' }, h('a', { href: `#/item/${i.id}` }, h('div', { class: 'pic' }, i.thumb ? h('img', { src: i.thumb, alt: '', loading: 'lazy' }) : i.kind), h('div', { class: 't' }, h('b', {}, i.title), h('span', { class: 'soft small' }, [i.parentId ? 'Clip' : null, i.duration && clock(i.duration), STATE[i.status]].filter(Boolean).join(' · ') || i.kind))), edit(h('input', { type: 'checkbox', 'aria-label': `Select ${i.title}`, onchange: (e) => { e.target.checked ? sel.add(i.id) : sel.delete(i.id); paint(); } })))))
      : h('div', { class: 'gap' }, empty(q.size ? 'Nothing matches' : 'Your library is empty', 'Drop files anywhere on this page, or connect a source and new items will show up here.', edit(B('Upload files', up, '')))),
    h('div', { class: 'row gap' }, page > 0 && B('Newer', () => { q.set('page', page - 1); go(`/library?${q}`); }), more && B('Older', () => { q.set('page', page + 1); go(`/library?${q}`); })), bar);
  if (canEdit()) { v.ondragover = (e) => e.preventDefault(); v.ondrop = (e) => { e.preventDefault(); uploadAll([...e.dataTransfer.files], box); }; }
  return v;
}
function destPicker(chosen = []) {
  const state = new Map(chosen.map((d) => [d.connectionId, { ...d }]));
  const el = h('div', { class: 'stack' }, dests().length ? dests().map((c) => {
    const has = state.get(c.id), d = has || { connectionId: c.id, templateId: '', title: '{title}', description: '{description}' }, p = plat(c.platform);
    const more = h('div', { class: 'stack', hidden: !has }, F('Template', S(d.templateId, [['', 'Original file'], ...templates.map((t) => [t.id, t.name])], (v) => { d.templateId = v; })), h('details', {}, h('summary', {}, 'Wording'), h('div', { class: 'stack', style: 'margin-top:.8rem' }, F('Title', h('input', { value: d.title, oninput: (e) => { d.title = e.target.value; } })), F('Description', h('textarea', { rows: 3, value: d.description, oninput: (e) => { d.description = e.target.value; } }), `Fields: {title} {description} {firstline} {hashtags} {link} {date}${p.limit ? `. Up to ${p.limit} characters.` : ''}`))));
    return h('div', { class: 'card' }, C(connLabel(c), !!has, (on) => { on ? state.set(c.id, d) : state.delete(c.id); more.hidden = !on; }), more);
  }) : h('p', {}, 'No channels yet. ', h('a', { href: '#/connections', onclick: () => $('dialog')?.close() }, 'Connect one'), '.'));
  return { el, get: () => [...state.values()].map((d) => ({ ...d, templateId: d.templateId || null })) };
}
const timing = (many) => { const at = h('input', { type: 'datetime-local', min: local(Date.now()) }), gap = h('input', { type: 'number', min: 0, step: 0.5, value: 24 }); return { el: h('div', { class: 'two' }, F('When', at, 'Leave empty to send now'), many && F('Hours between items', gap)), get: () => ({ at: at.value ? new Date(at.value).getTime() : null, gapHours: many ? Number(gap.value) : 0 }) }; };
function sendItems(ids) {
  const d = destPicker(), t = timing(ids.length > 1); let ok = false;
  const m = modal(ids.length > 1 ? `Post ${ids.length} items` : 'Post this', h('form', { class: 'stack', onsubmit: act(async () => { const r = await api(W('/posts'), { method: 'POST', body: { itemIds: ids, destinations: d.get(), ...t.get(), approval: ok } }); m.close(); toast(`${r.created} ${r.created === 1 ? 'post' : 'posts'} queued`); go('/posts'); }) }, d.el, t.el, C('Ask for approval first', false, (v) => { ok = v; }), h('button', { class: 'btn' }, 'Queue posts')));
}
async function item(q, id) {
  await shared();
  const i = await api(W(`/items/${id}`)), clip = i.parentId;
  const t = h('input', { value: i.title }), d = h('textarea', { rows: 5, value: i.description });
  const player = i.url && (i.kind === 'image' ? h('img', { class: 'player', src: i.url, alt: '' }) : h(i.kind, { class: i.kind === 'video' ? 'player' : '', src: i.url + (clip ? `#t=${i.clipStart},${i.clipEnd}` : ''), controls: true, preload: 'metadata' }));
  const reload = () => route();
  const missing = i.status === 'await' ? empty('Add the original file', `${plat(conns.find((c) => c.id === i.connectionId)?.platform || 'upload').name} lets OnPurpose see this video but not download it. Add your own copy and any waiting posts will go out.`, edit(B('Choose file', () => pickFiles(async ([f]) => { toast('Uploading…'); try { await sendFile(W(`/items/${id}/original?name=${encodeURIComponent(f.name)}`), f); reload(); } catch (e) { toast(e.message, true); } }, undefined, false), '')))
    : i.status === 'remote' ? empty('Not downloaded yet', i.error || 'OnPurpose downloads files when a post needs them. Fetch it now to make clips or captions.', edit(B('Fetch now', act(async () => { await api(W(`/items/${id}/fetch`), { method: 'POST' }); reload(); }), ''))) : null;
  return h('div', { class: 'stack' }, h('div', { class: 'bar' }, h('div', {}, h('a', { class: 'small', href: clip ? `#/item/${i.parentId}` : '#/library' }, clip ? 'Full recording' : 'Library'), h('h1', {}, i.title)), h('div', { class: 'row' }, edit(B('Delete', () => sure('Delete this item?', 'Its file, clips and posts are deleted too. Anything already published stays online.', 'Delete', async () => { await api(W(`/items/${id}`), { method: 'DELETE' }); go(clip ? `/item/${i.parentId}` : '/library'); }), 'quiet danger'), B('Post this', () => sendItems([id]), '')))),
    h('div', { class: 'edit' }, h('div', { class: 'stack' }, missing || player, !missing && i.duration && !clip ? clips(i, player, reload) : null, !missing && i.kind !== 'image' ? captions(i, id) : null),
      h('div', { class: 'stack' }, h('form', { class: 'card stack', onsubmit: act(async () => { await api(W(`/items/${id}`), { method: 'PATCH', body: { title: t.value, description: d.value } }); await reload(); }, 'Saved') }, F('Title', t), F('Description', d), i.link && h('a', { href: i.link, target: '_blank', rel: 'noopener' }, 'Open the original post'), edit(h('button', { class: 'btn quiet' }, 'Save text'))),
        i.posts.length > 0 && h('div', {}, h('h2', {}, 'Posts'), h('ul', { class: 'list' }, i.posts.map(postRow))))));
}
function clips(i, player, reload) {
  const s = h('input', { type: 'number', step: 0.1, min: 0, value: 0 }), e = h('input', { type: 'number', step: 0.1, min: 0, value: Math.min(30, i.duration).toFixed(1) }), n = h('input', { placeholder: 'Clip title (optional)' }), min = h('input', { type: 'number', value: 20, min: 3 }), max = h('input', { type: 'number', value: 60, min: 4 }), out = h('div', { class: 'stack' });
  const save = async (list) => { await api(W(`/items/${i.id}/clips`), { method: 'POST', body: { clips: list } }); await reload(); };
  const suggest = act(async () => {
    const r = await api(W(`/items/${i.id}/suggest`), { method: 'POST', body: { min: +min.value, max: +max.value } });
    if (!r.clips.length) { out.replaceChildren(h('p', { class: 'soft' }, 'This recording is shorter than the shortest clip you asked for.')); return; }
    const on = new Set(r.clips);
    out.replaceChildren(h('ul', { class: 'list' }, r.clips.map((c) => h('li', {}, h('div', { class: 'main' }, C(`${clock(c.start)} – ${clock(c.end)}`, true, (v) => (v ? on.add(c) : on.delete(c)))), !c.natural && h('span', { class: 'soft small' }, 'No pause found, cut at full length'), B('Play', () => { player.currentTime = c.start; player.play(); })))), B('Save chosen clips', act(() => save([...on])), ''));
  });
  return h('section', { class: 'card stack' }, h('h2', {}, 'Clips'), i.clips.length > 0 && h('ul', { class: 'list' }, i.clips.map((c) => h('li', {}, h('a', { class: 'main', href: `#/item/${c.id}` }, h('b', {}, c.title)), h('span', { class: 'soft' }, `${clock(c.clipStart)} – ${clock(c.clipEnd)}`)))), i.clips.length > 1 && edit(B(`Post all ${i.clips.length} clips`, () => sendItems(i.clips.map((c) => c.id)))),
    edit(h('div', { class: 'two' }, F('Start (seconds)', h('span', { class: 'row' }, s, B('Use playhead', () => { s.value = player.currentTime.toFixed(1); }))), F('End (seconds)', h('span', { class: 'row' }, e, B('Use playhead', () => { e.value = player.currentTime.toFixed(1); }))), F('Title', n)), h('div', {}, B('Save clip', act(() => save([{ start: +s.value, end: +e.value, title: n.value }])))),
      h('hr', { style: 'width:100%;border:0;border-top:1px solid var(--rule)' }), h('div', { class: 'two' }, F('Shortest (seconds)', min), F('Longest (seconds)', max)), h('div', {}, B('Suggest clips at natural pauses', suggest)), out));
}
function captions(i, id) {
  let list = i.captions; const box = h('div', { class: 'caps' });
  const paint = () => box.replaceChildren(...(list.length ? list.map((c, n) => h('div', { class: 'cap' }, h('input', { type: 'number', step: 0.1, value: c.s.toFixed(1), 'aria-label': 'Start', oninput: (e) => { c.s = +e.target.value; } }), h('input', { type: 'number', step: 0.1, value: c.e.toFixed(1), 'aria-label': 'End', oninput: (e) => { c.e = +e.target.value; } }), h('input', { value: c.t, 'aria-label': 'Text', oninput: (e) => { c.t = e.target.value; } }), B('×', () => { list.splice(n, 1); paint(); }))) : [h('p', { class: 'soft' }, 'No captions yet.')]));
  paint();
  return h('section', { class: 'card stack' }, h('h2', {}, 'Captions'), box, edit(h('div', { class: 'row' }, list.length > 0 && B('Save captions', act(() => api(W(`/items/${id}`), { method: 'PATCH', body: { captions: list } }), 'Saved'), ''), B('Add line', () => { const s = list.at(-1)?.e || 0; list.push({ s, e: s + 2, t: '' }); paint(); }), B('Upload SRT or VTT', () => pickFiles(async ([f]) => { try { await sendFile(W(`/items/${id}/captions`), f); route(); } catch (e) { toast(e.message, true); } }, '.srt,.vtt', false)), me.features.transcribe && B('Write them for me', act(async () => { toast('Listening. Long recordings take a while.'); await api(W(`/items/${id}/transcribe`), { method: 'POST' }); await route(); }))), !me.features.transcribe && h('p', { class: 'soft small' }, 'Automatic captions are off on this server.')), list.length > 0 && h('a', { href: `/api${W(`/items/${id}/captions.srt`)}` }, 'Download SRT'));
}

// ---------- workflows
async function workflows() {
  await shared();
  const list = await api(W('/workflows'));
  const how = (c) => ({ manual: 'By hand', asap: 'As soon as it appears', schedule: `${c.slots.length} ${c.slots.length === 1 ? 'slot' : 'slots'} a week` }[c.mode]);
  return h('div', {}, h('div', { class: 'bar' }, h('h1', {}, 'Workflows'), edit(h('a', { class: 'btn', href: '#/workflow/new' }, 'New workflow'))), list.length ? h('ul', { class: 'list' }, list.map((w) => h('li', {}, h('div', { class: 'main' }, h('b', {}, w.name), h('div', { class: 'route' }, conns.find((c) => c.id === w.sourceId)?.name, h('i'), w.config.destinations.map((d) => conns.find((c) => c.id === d.connectionId)?.name || 'Removed channel').join(', ')), h('span', { class: 'soft small' }, `${how(w.config)} · ${w.queued} waiting · ${w.done} published`)), h('span', { class: `tag ${w.active ? 'ok' : ''}` }, w.active ? 'On' : 'Paused'),
    edit(h('div', { class: 'row' }, B('Pick items', () => runFlow(w)), B(w.active ? 'Pause' : 'Switch on', act(async () => { await api(W(`/workflows/${w.id}/active`), { method: 'POST', body: { active: !w.active } }); await route(); })), h('a', { class: 'btn quiet s', href: `#/workflow/${w.id}` }, 'Edit')))))) : empty('No workflows yet', 'A workflow watches one source and sends what it finds to the channels you choose.', edit(h('a', { class: 'btn', href: '#/workflow/new' }, 'Make a workflow'))));
}
async function runFlow(w) {
  const list = await api(W(`/workflows/${w.id}/candidates`)).catch((e) => toast(e.message, true)); if (!list) return;
  const on = new Set(), t = timing(true);
  const m = modal(`Send items through “${w.name}”`, list.length ? h('form', { class: 'stack', onsubmit: act(async () => { const r = await api(W(`/workflows/${w.id}/run`), { method: 'POST', body: { itemIds: [...on], ...t.get() } }); m.close(); toast(`${r.created} ${r.created === 1 ? 'post' : 'posts'} queued`); await route(); }) }, h('ul', { class: 'list' }, list.map((i) => h('li', {}, h('div', { class: 'main' }, C(i.title, false, (v) => (v ? on.add(i.id) : on.delete(i.id)))), h('span', { class: 'soft small' }, i.duration ? clock(i.duration) : i.kind)))), t.el, h('button', { class: 'btn' }, 'Queue posts')) : h('p', {}, 'This workflow has already used everything in its source.'), { wide: true });
}
async function workflow(q, id) {
  await shared();
  const w = id === 'new' ? null : (await api(W('/workflows'))).find((x) => x.id === id);
  if (!w && id !== 'new') throw new Error('That workflow was not found.');
  const c = structuredClone(w?.config || { mode: 'asap', content: 'new', order: 'oldest', slots: [], stagger: 0, approval: false, filters: { kinds: [] }, destinations: [] });
  c.filters.kinds ||= [];
  const name = h('input', { value: w?.name || '', required: true, placeholder: 'Podcast to short video' }), src = S(w?.sourceId || q.get('source'), [['', 'Choose…'], ...sources().map((x) => [x.id, connLabel(x)])], null, { required: true }), d = destPicker(c.destinations), slots = h('div', { class: 'slots' }), when2 = h('div', { class: 'stack' });
  const paintSlots = () => slots.replaceChildren(...DAYS.map((n, day) => { const t = h('input', { type: 'time', value: '09:00', 'aria-label': `Time on ${n}` }); return h('div', {}, h('b', {}, n.slice(0, 3)), c.slots.filter((x) => x.day === day).sort((a, b) => a.time.localeCompare(b.time)).map((x) => h('span', { class: 'slot' }, x.time, h('button', { type: 'button', 'aria-label': `Remove ${n} ${x.time}`, onclick: () => { c.slots.splice(c.slots.indexOf(x), 1); paintSlots(); } }, '×'))), t, B('Add', () => { if (t.value && !c.slots.some((x) => x.day === day && x.time === t.value)) c.slots.push({ day, time: t.value }); paintSlots(); })); }));
  const paintWhen = () => { when2.hidden = c.mode !== 'schedule'; }; paintSlots(); paintWhen();
  const every = h('input', { type: 'time', value: '09:00', 'aria-label': 'Time for every day' });
  when2.append(h('p', { class: 'soft' }, `Times are in ${ws.tz.replace(/_/g, ' ')}. Each slot sends one item to all of the channels above.`), slots, h('div', { class: 'row' }, h('span', { style: 'width:130px' }, every), B('Add to every day', () => { for (let day = 0; day < 7; day++) if (!c.slots.some((x) => x.day === day && x.time === every.value)) c.slots.push({ day, time: every.value }); paintSlots(); })), h('div', { class: 'two' }, F('Which items', S(c.content, [['new', 'Only new ones'], ['existing', 'Only the back catalogue'], ['both', 'Both']], (v) => { c.content = v; })), F('Order', S(c.order, [['oldest', 'Oldest first'], ['newest', 'Newest first']], (v) => { c.order = v; }))));
  const f = c.filters, T = (k, ph) => h('input', { value: f[k] || '', placeholder: ph, oninput: (e) => { f[k] = e.target.value; } }), N = (k) => h('input', { type: 'number', min: 0, value: f[k] || '', oninput: (e) => { f[k] = +e.target.value; } });
  return h('form', { class: 'stack', style: 'max-width:820px', onsubmit: act(async () => { const body = { name: name.value, sourceId: src.value, config: { ...c, destinations: d.get() } }; await api(W(w ? `/workflows/${w.id}` : '/workflows'), { method: w ? 'PUT' : 'POST', body }); go('/workflows'); }, 'Workflow saved') }, h('div', { class: 'bar' }, h('h1', {}, w ? 'Edit workflow' : 'New workflow'), w && B('Delete', () => sure('Delete this workflow?', 'Its planned posts are removed. Published posts stay in your history.', 'Delete', async () => { await api(W(`/workflows/${w.id}`), { method: 'DELETE' }); go('/workflows'); }), 'quiet danger')),
    h('div', { class: 'two' }, F('Name', name), F('Source', src, h('a', { href: '#/connections' }, 'Connect another'))), h('fieldset', {}, h('legend', {}, 'Send to'), d.el), h('fieldset', {}, h('legend', {}, 'When'), [['asap', 'As soon as something new appears'], ['schedule', 'At set times each week'], ['manual', 'Only when I pick items']].map(([v, t]) => h('label', { class: 'c' }, h('input', { type: 'radio', name: 'mode', checked: c.mode === v, onchange: () => { c.mode = v; paintWhen(); } }), t)), when2, h('div', { class: 'two' }, F('Minutes between channels', h('input', { type: 'number', min: 0, max: 1440, value: c.stagger, oninput: (e) => { c.stagger = +e.target.value; } }))), C('Ask for approval before anything goes out', c.approval, (v) => { c.approval = v; })),
    h('fieldset', {}, h('legend', {}, 'Filters'), h('div', { class: 'two' }, F('Must mention', T('include', 'tips, #short'), 'Any of these words, split by commas'), F('Skip if it mentions', T('exclude', 'trailer, rerun')), F('Shortest (seconds)', N('min')), F('Longest (seconds)', N('max'))), h('div', { class: 'row' }, [['video', 'Video'], ['audio', 'Audio'], ['image', 'Images']].map(([k, t]) => C(t, f.kinds.includes(k), (v) => { f.kinds = v ? [...f.kinds, k] : f.kinds.filter((x) => x !== k); })), h('span', { class: 'soft small' }, 'Leave all off to allow every type'))), h('div', {}, h('button', { class: 'btn' }, w ? 'Save workflow' : 'Make workflow')));
}

// ---------- templates
async function templatesView() {
  await shared();
  const say = (c) => [c.output === 'audio' ? 'Audio only' : c.aspect === 'original' ? 'Original shape' : c.aspect, c.output !== 'audio' && c.captions && 'captions', c.output !== 'audio' && c.headline && 'headline', c.output !== 'audio' && c.progress && 'progress bar', c.output !== 'audio' && c.logo && 'logo'].filter(Boolean).join(', ');
  return h('div', {}, h('div', { class: 'bar' }, h('h1', {}, 'Templates'), edit(h('a', { class: 'btn', href: '#/template/new' }, 'New template'))), templates.length ? h('ul', { class: 'list' }, templates.map((t) => h('li', {}, h('div', { class: 'main' }, h('b', {}, t.name), h('span', { class: 'soft small' }, say(t.config))), edit(h('a', { class: 'btn quiet s', href: `#/template/${t.id}` }, 'Edit'))))) : empty('No templates', 'A template sets the shape, captions and branding of a post.', edit(h('a', { class: 'btn', href: '#/template/new' }, 'Make a template'))));
}
async function template(q, id) {
  await shared();
  const t = templates.find((x) => x.id === id);
  const c = { ...(t?.config || { aspect: '9:16', fit: 'blur', background: '#14211b', accent: '#ff5a36', output: 'media', captions: true, captionStyle: 'outline', captionPos: 'bottom', captionColor: '#ffffff', captionSize: 1, headline: '', headlinePos: 'top', headlineColor: '#ffffff', progress: false, logo: false, logoPos: 'tr', loudness: true }) };
  const { items } = await api(W('/items')); const usable = items.filter((i) => i.status === 'ready');
  const name = h('input', { value: t?.name || '', required: true }), pic = S(usable[0]?.id, usable.map((i) => [i.id, i.title])), see = h('div', { class: 'stack' }, h('p', { class: 'soft' }, usable.length ? 'Make a preview to see the first 8 seconds.' : 'Upload something to the library to see a preview.'));
  const s = (k, o) => S(c[k], o, (v) => { c[k] = v; }), col = (k) => h('input', { type: 'color', value: c[k], oninput: (e) => { c[k] = e.target.value; } }), k = (l, x) => C(l, c[x], (v) => { c[x] = v; });
  return h('div', {}, h('div', { class: 'bar' }, h('h1', {}, t ? 'Edit template' : 'New template'), t && B('Delete', () => sure('Delete this template?', 'Workflows and planned posts that use it will send the original file instead.', 'Delete', async () => { await api(W(`/templates/${id}`), { method: 'DELETE' }); go('/templates'); }), 'quiet danger')),
    h('div', { class: 'edit' }, h('form', { class: 'stack', onsubmit: act(async () => { await api(W(t ? `/templates/${id}` : '/templates'), { method: t ? 'PUT' : 'POST', body: { name: name.value, config: c } }); go('/templates'); }, 'Template saved') }, F('Name', name),
      h('fieldset', {}, h('legend', {}, 'Shape'), h('div', { class: 'two' }, F('Make', s('output', [['media', 'Video or image'], ['audio', 'Audio only (MP3)']])), F('Shape', s('aspect', [['9:16', 'Vertical 9:16'], ['4:5', 'Portrait 4:5'], ['1:1', 'Square 1:1'], ['16:9', 'Wide 16:9'], ['original', 'Same as original']])), F('Empty space', s('fit', [['blur', 'Blurred backdrop'], ['pad', 'Solid colour'], ['crop', 'Crop to fill']])), F('Background', col('background')), F('Accent', col('accent'), 'Waveform, progress bar and bold captions')), k('Even out the volume', 'loudness')),
      h('fieldset', {}, h('legend', {}, 'Captions'), k('Show captions when the item has them', 'captions'), h('div', { class: 'two' }, F('Style', s('captionStyle', [['outline', 'Outline'], ['box', 'Dark box'], ['pop', 'Big and bold']])), F('Position', s('captionPos', [['bottom', 'Bottom'], ['middle', 'Middle'], ['top', 'Top']])), F('Size', S(String(c.captionSize), [['0.8', 'Small'], ['1', 'Medium'], ['1.3', 'Large']], (v) => { c.captionSize = +v; })), F('Colour', col('captionColor')))),
      h('fieldset', {}, h('legend', {}, 'Branding'), F('Headline', h('input', { value: c.headline, oninput: (e) => { c.headline = e.target.value; } }), 'Fixed text, or {title} for the post’s title'), h('div', { class: 'two' }, F('Headline position', s('headlinePos', [['top', 'Top'], ['bottom', 'Bottom']])), F('Headline colour', col('headlineColor')), F('Logo corner', s('logoPos', [['tr', 'Top right'], ['tl', 'Top left'], ['br', 'Bottom right'], ['bl', 'Bottom left']]))), k('Show the workspace logo', 'logo'), k('Progress bar', 'progress')), h('div', {}, h('button', { class: 'btn' }, 'Save template'))),
    h('div', { class: 'see stack' }, h('h2', {}, 'Preview'), usable.length > 0 && F('Try it on', pic), usable.length > 0 && edit(B('Make preview', act(async () => { see.replaceChildren(h('p', { class: 'soft' }, 'Rendering…')); try { const r = await api(W(`/items/${pic.value}/preview`), { method: 'POST', body: { config: c } }); see.replaceChildren(r.type === 'image' ? h('img', { src: r.url, alt: 'Preview' }) : h(r.type, { src: r.url, controls: true, autoplay: true, muted: true, loop: true })); } catch (e) { see.replaceChildren(h('p', { class: 'err' }, e.message)); } }), 'quiet')), see)));
}

// ---------- connections
async function connections(q) {
  await shared();
  if (q.get('ok')) toast(`Connected ${q.get('ok')}`); if (q.get('error')) toast(q.get('error'), true);
  if (q.size) history.replaceState(null, '', '#/connections');
  const add = (p) => {
    if (p.auth === 'oauth') return act(async () => { location.href = (await api(W('/connections/oauth'), { method: 'POST', body: { platform: p.id } })).url; })();
    const inp = p.fields.map((f) => [f, f.long ? h('textarea', { rows: 3 }) : h('input', { type: f.secret ? 'password' : 'text', placeholder: f.placeholder, required: !f.optional, autocomplete: 'off' })]);
    const m = modal(`Connect ${p.name}`, h('form', { class: 'stack', onsubmit: act(async () => { await api(W('/connections'), { method: 'POST', body: { platform: p.id, fields: Object.fromEntries(inp.map(([f, i]) => [f.key, i.value])) } }); m.close(); await route(); }, 'Connected') }, h('p', { class: 'soft' }, p.note), inp.map(([f, i]) => F(f.label + (f.optional ? ' (optional)' : ''), i)), h('button', { class: 'btn' }, 'Connect')));
  };
  const setup = (c) => { const p = plat(c.platform), n = h('input', { value: c.name }), inp = p.settings.map((s) => [s, s.options ? S(c.settings[s.key] || s.options[0], s.options.map((o) => [o, o.toLowerCase().replace(/_/g, ' ')])) : h('input', { value: c.settings[s.key] || '', placeholder: s.placeholder })]); const m = modal(c.name, h('form', { class: 'stack', onsubmit: act(async () => { await api(W(`/connections/${c.id}`), { method: 'PATCH', body: { name: n.value, settings: Object.fromEntries(inp.map(([s, i]) => [s.key, i.value])) } }); m.close(); await route(); }, 'Saved') }, F('Name', n), inp.map(([s, i]) => F(s.label, i)), h('div', { class: 'row' }, h('button', { class: 'btn' }, 'Save'), c.platform !== 'upload' && B('Disconnect', () => { m.close(); sure(`Disconnect ${c.name}?`, 'Its library items, planned posts and workflows are removed from OnPurpose. Anything already published stays online.', 'Disconnect', async () => { await api(W(`/connections/${c.id}`), { method: 'DELETE' }); await route(); }); }, 'quiet danger')))); };
  const roles = (p) => (p.roles.length > 1 ? 'Read and post' : p.roles[0] === 'source' ? 'Read' : 'Post');
  return h('div', { class: 'stack' }, h('h1', {}, 'Connections'), h('ul', { class: 'list' }, conns.map((c) => h('li', {}, h('div', { class: 'main' }, h('b', {}, c.name), h('span', { class: 'soft small' }, `${plat(c.platform).name} · ${roles(plat(c.platform))}${c.synced ? ` · checked ${when(c.synced, ws.tz)}` : ''}`), c.feed && h('span', { class: 'small' }, h('a', { href: c.feed, target: '_blank' }, c.feed)), c.error && h('span', { class: 'err' }, c.error)), edit(h('div', { class: 'row' }, plat(c.platform).roles.includes('source') && c.platform !== 'upload' && B('Check now', act(async () => { const r = await api(W(`/connections/${c.id}/sync`), { method: 'POST' }); toast(`${r.added} new ${r.added === 1 ? 'item' : 'items'}`); await route(); })), B('Settings', () => setup(c))))))),
    edit(h('section', { class: 'gap' }, h('h2', {}, 'Add a connection'), h('p', { class: 'soft' }, 'Add as many accounts as you like on each platform.'), h('ul', { class: 'list' }, platforms.filter((p) => p.auth !== 'none').sort((a, b) => b.ready - a.ready).map((p) => h('li', {}, h('div', { class: 'main' }, h('b', {}, p.name), h('span', { class: 'soft small' }, `${roles(p)}. ${p.note}`)), p.ready ? B('Connect', () => add(p)) : h('span', { class: 'soft small' }, `Needs ${p.env}_CLIENT_ID on the server`)))))));
}

// ---------- results and link pages
const num = (n) => (n == null ? '–' : new Intl.NumberFormat().format(n));
const tbl = (heads, rows) => h('div', { style: 'overflow-x:auto' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, heads.map((x) => h('th', {}, x)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((x, i) => h(i ? 'td' : 'th', {}, x)))))));
async function results(q) {
  await shared();
  const days = q.get('days') ?? '30', r = await api(W(`/results?days=${days}`));
  return h('div', { class: 'stack' }, h('div', { class: 'bar' }, h('h1', {}, 'Results'), h('div', { class: 'row' }, h('div', {}, S(days, [['7', 'Posted in the last 7 days'], ['30', 'Last 30 days'], ['365', 'Last year'], ['0', 'All time']], (v) => go(`/results?days=${v}`), { 'aria-label': 'Period' })), edit(B('Update now', act(async () => { const x = await api(W('/results'), { method: 'POST' }); await route(); toast(x.errors[0] || 'Up to date', !!x.errors.length); }))))),
    r.posts.length ? [h('h2', {}, 'By channel'), tbl(['Channel', 'Posts', 'Views', 'Likes', 'Comments'], r.channels.map((c) => [`${c.channel} (${plat(c.platform).name})`, num(c.posts), num(c.views), num(c.likes), num(c.comments)])), h('h2', { class: 'gap' }, 'By post'), tbl(['Post', 'Channel', 'Views', 'Likes', 'Comments'], r.posts.map((p) => [p.url ? h('a', { href: p.url, target: '_blank', rel: 'noopener' }, p.title) : p.title, p.channel, num(p.views), num(p.likes), num(p.comments)])), h('p', { class: 'soft small' }, 'A dash means the platform does not share that number with OnPurpose.')]
      : empty('No results yet', 'Numbers show up a few hours after a post goes out on YouTube, TikTok, Instagram, Facebook, Bluesky or Mastodon.'));
}
async function pages() {
  const list = await api(W('/pages'));
  return h('div', {}, h('div', { class: 'bar' }, h('h1', {}, 'Link pages'), edit(h('a', { class: 'btn', href: '#/page/new' }, 'New page'))), list.length ? h('ul', { class: 'list' }, list.map((p) => h('li', {}, h('div', { class: 'main' }, h('b', {}, p.config.title), h('a', { class: 'small', href: p.url, target: '_blank' }, p.url)), h('span', { class: 'soft small' }, `${num(p.views)} visits · ${num(p.clicks)} clicks`), h('a', { class: 'btn quiet s', href: `#/page/${p.id}` }, 'Open')))) : empty('No link pages yet', 'Make one page for your profile link. It lists your links and picks up new posts by itself.', edit(h('a', { class: 'btn', href: '#/page/new' }, 'Make a page'))));
}
async function linkPage(q, id) {
  const p = id === 'new' ? null : (await api(W('/pages'))).find((x) => x.id === id);
  if (!p && id !== 'new') throw new Error('That page was not found.');
  const s = p && await api(W(`/pages/${id}`)), c = p?.config || { title: ws.name, about: '', color: ws.color, posts: 6, logo: true, links: [{ label: '', url: '' }] };
  const slug = h('input', { value: p?.slug || '', required: true, placeholder: 'your-name', autocapitalize: 'none' }), box = h('div', { class: 'stack' });
  const paint = () => box.replaceChildren(...c.links.map((l, i) => h('div', { class: 'two card' }, F('Text', h('input', { value: l.label, oninput: (e) => { l.label = e.target.value; } })), F('Address', h('input', { type: 'url', value: l.url, placeholder: 'https://', oninput: (e) => { l.url = e.target.value; } })), h('div', { class: 'row' }, i > 0 && B('Move up', () => { c.links.splice(i - 1, 0, c.links.splice(i, 1)[0]); paint(); }), B('Remove', () => { c.links.splice(i, 1); paint(); }))))); paint();
  const story = act(async () => {
    const { items } = await api(W('/items')), it = S(items[0]?.id, items.filter((i) => i.status !== 'await').map((i) => [i.id, i.title])), l = h('input', { placeholder: 'Same as the item’s title' }), u = h('input', { type: 'url', placeholder: 'https://' }), d = h('input', { type: 'number', min: 1, max: 365, value: 7 });
    const m = modal('Add a story', items.length ? h('form', { class: 'stack', onsubmit: act(async () => { await api(W(`/pages/${id}/stories`), { method: 'POST', body: { itemId: it.value, label: l.value, link: u.value, days: +d.value } }); m.close(); await route(); }, 'Story added') }, F('Item', it), F('Text (optional)', l), F('Link (optional)', u), F('Days to show it', d), h('button', { class: 'btn' }, 'Add story')) : h('p', {}, 'Add something to the library first.'));
  });
  const last = s?.days.slice(-30) || [], sum = (k) => last.reduce((a, d) => a + d[k], 0);
  return h('div', { class: 'stack', style: 'max-width:820px' }, h('div', { class: 'bar' }, h('h1', {}, p ? c.title : 'New link page'), p && h('div', { class: 'row' }, h('a', { class: 'btn quiet', href: p.url, target: '_blank' }, 'View page'), edit(B('Delete', () => sure('Delete this page?', 'The address stops working and its counts are lost.', 'Delete', async () => { await api(W(`/pages/${id}`), { method: 'DELETE' }); go('/pages'); }), 'quiet danger')))),
    h('form', { class: 'stack', onsubmit: act(async () => { const r = await api(W(p ? `/pages/${id}` : '/pages'), { method: p ? 'PUT' : 'POST', body: { slug: slug.value, config: c } }); p ? await route() : go(`/page/${r.id}`); }, 'Page saved') }, h('div', { class: 'two' }, F('Address', slug, `${location.host}/@…`), F('Title', h('input', { value: c.title, oninput: (e) => { c.title = e.target.value; } })), F('Colour', h('input', { type: 'color', value: c.color, oninput: (e) => { c.color = e.target.value; } })), F('Newest posts to show', h('input', { type: 'number', min: 0, max: 24, value: c.posts, oninput: (e) => { c.posts = +e.target.value; } }))), F('About', h('textarea', { rows: 2, value: c.about, oninput: (e) => { c.about = e.target.value; } })), C('Show the workspace logo', c.logo, (v) => { c.logo = v; }), h('h2', {}, 'Links'), box, edit(h('div', { class: 'row' }, B('Add link', () => { c.links.push({ label: '', url: '' }); paint(); }), h('button', { class: 'btn' }, 'Save page')))),
    p && h('section', { class: 'gap' }, h('div', { class: 'bar' }, h('h2', {}, 'Stories'), edit(B('Add a story', story))), s.stories.length ? h('ul', { class: 'list' }, s.stories.map((x) => h('li', {}, h('b', { class: 'main' }, x.label), h('span', { class: 'soft small' }, `Until ${when(x.expires, ws.tz)}`), edit(B('Remove', act(async () => { await api(W(`/pages/${id}/stories/${x.id}`), { method: 'DELETE' }); await route(); })))))) : h('p', { class: 'soft' }, 'Nothing is showing right now.')),
    p && h('section', { class: 'gap stack' }, h('h2', {}, 'Visits'), h('dl', { class: 'stats' }, [['Visits, last 30 active days', sum('views')], ['Clicks', sum('clicks')]].map(([t, n]) => h('div', {}, h('dt', {}, t), h('dd', {}, num(n))))), s.top.length > 0 && tbl(['What people opened', 'Clicks'], s.top.map((x) => [x.name, num(x.n)])), s.from.length > 0 && tbl(['Where they came from', 'Visits'], s.from.map((x) => [x.ref === 'direct' ? 'Typed in or unknown' : x.ref, num(x.n)]))));
}

// ---------- workspace
async function workspace() {
  const team = await api(W('/team')), own = ws.role === 'owner';
  const name = h('input', { value: ws.name }), tz = S(ws.tz, [...new Set(['UTC', ws.tz, ...Intl.supportedValuesOf('timeZone')])].map((z) => [z, z.replace(/_/g, ' ')])), color = h('input', { type: 'color', value: ws.color });
  const link = (title, url, note) => modal(title, h('div', { class: 'stack' }, h('p', {}, note), h('input', { value: url, readonly: true, onfocus: (e) => e.target.select(), 'aria-label': 'Link' }), B('Copy link', act(() => navigator.clipboard.writeText(url), 'Copied'), '')));
  const roles = [['owner', 'Owner'], ['editor', 'Editor'], ['viewer', 'Viewer']];
  const ask = (title, body, run) => { const m = modal(title, h('form', { class: 'stack', onsubmit: act(async () => { const r = await run(); m.close(); await route(); r(); }) }, body, h('button', { class: 'btn' }, 'Make link'))); };
  return h('div', { class: 'stack', style: 'max-width:820px' }, h('h1', {}, 'Workspace'),
    own && h('form', { class: 'card stack', onsubmit: act(async () => { await api(W(''), { method: 'PATCH', body: { name: name.value, tz: tz.value, color: color.value } }); me = null; await route(); }, 'Saved') }, h('div', { class: 'two' }, F('Name', name), F('Time zone', tz), F('Brand colour', color, 'Used on client review pages')), h('div', { class: 'row' }, ws.logo && h('img', { src: ws.logo, alt: 'Logo', style: 'max-height:48px' }), B(ws.logo ? 'Change logo' : 'Add logo', () => pickFiles(async ([f]) => { try { await sendFile(W('/logo'), f); me = null; route(); } catch (e) { toast(e.message, true); } }, 'image/png,image/jpeg,image/webp', false))), h('div', {}, h('button', { class: 'btn' }, 'Save'))),
    h('section', { class: 'gap' }, h('div', { class: 'bar' }, h('h2', {}, 'People'), own && B('Invite someone', () => { const l = h('input'), r = S('editor', roles); ask('Invite someone', [F('Who is it for? (optional)', l), F('Role', r, 'Viewers can look. Editors can post. Owners can manage people.')], async () => { const x = await api(W('/invites'), { method: 'POST', body: { label: l.value, role: r.value } }); return () => link('Invite link', x.url, 'Send this link. It works once, for 14 days.'); }); })), h('ul', { class: 'list' }, team.members.map((m) => h('li', {}, h('div', { class: 'main' }, h('b', {}, m.name), h('span', { class: 'soft small' }, m.email)), own && m.id !== me.user.id ? [h('div', {}, S(m.role, roles, (v) => act(() => api(W(`/members/${m.id}`), { method: 'PATCH', body: { role: v } }), 'Saved')(), { 'aria-label': `Role of ${m.name}` })), B('Remove', () => sure(`Remove ${m.name}?`, 'They lose access to this workspace.', 'Remove', async () => { await api(W(`/members/${m.id}`), { method: 'DELETE' }); await route(); }))] : h('span', { class: 'tag' }, m.role))), team.invites.map((v) => h('li', {}, h('div', { class: 'main' }, h('b', {}, v.label || 'Open invite'), h('span', { class: 'soft small' }, `${v.role}, until ${when(v.expires)}`)), B('Withdraw', act(async () => { await api(W(`/invites/${v.id}`), { method: 'DELETE' }); await route(); })))))),
    h('section', { class: 'gap' }, h('div', { class: 'bar' }, h('h2', {}, 'Client review links'), edit(B('New review link', () => { const l = h('input', { required: true }); ask('New review link', F('Client', l), async () => { const x = await api(W('/shares'), { method: 'POST', body: { label: l.value } }); return () => link('Review link', x.url, 'Anyone with this link can approve posts that need approval. Copy it now: it is not shown again.'); }); }))), team.shares.length ? h('ul', { class: 'list' }, team.shares.map((s) => h('li', {}, h('b', { class: 'main' }, s.label), h('span', { class: 'soft small' }, `Made ${when(s.created)}`), edit(B('Switch off', act(async () => { await api(W(`/shares/${s.id}`), { method: 'DELETE' }); await route(); })))))) : h('p', { class: 'soft' }, 'Clients open a review link to approve posts. They do not need an account.')),
    /OnPurposeApp/.test(navigator.userAgent) && h('section', { class: 'gap stack' }, h('h2', {}, 'This phone'), h('p', { class: 'soft' }, `Connected to ${location.host}`), h('div', {}, h('a', { class: 'btn quiet', href: 'onpurpose://server' }, 'Use another server'))),
    own && h('section', { class: 'gap' }, B('Delete workspace', () => sure(`Delete ${ws.name}?`, 'All of its files, channels, workflows and history are deleted. This cannot be undone.', 'Delete workspace', async () => { await api(W(''), { method: 'DELETE' }); delete localStorage.ws; me = null; go('/'); }), 'quiet danger')));
}

const views = [[/^\/$/, overview], [/^\/library$/, library], [/^\/item\/([\w-]+)$/, item], [/^\/workflows$/, workflows], [/^\/workflow\/([\w-]+)$/, workflow], [/^\/calendar$/, calendar], [/^\/posts$/, posts], [/^\/templates$/, templatesView], [/^\/template\/([\w-]+)$/, template], [/^\/connections$/, connections], [/^\/results$/, results], [/^\/pages$/, pages], [/^\/page\/([\w-]+)$/, linkPage], [/^\/workspace$/, workspace]];
let turn = 0;
async function route() {
  const mine = ++turn, [path, qs] = (location.hash.slice(1) || '/').split('?'), q = new URLSearchParams(qs);
  if (path === '/login' || path === '/signup') return auth(path.slice(1));
  try {
    if (path.startsWith('/join/')) { sessionStorage.invite = path.slice(6); await api('/me'); const r = await api('/invites/accept', { method: 'POST', body: { token: sessionStorage.invite } }).finally(() => delete sessionStorage.invite); localStorage.ws = r.id; me = null; toast('Welcome aboard'); return go('/'); }
    if (!me) { me = await api('/me'); if (!me.workspaces.length) { const r = await api('/workspaces', { method: 'POST', body: { name: 'My workspace', tz: Intl.DateTimeFormat().resolvedOptions().timeZone } }); localStorage.ws = r.id; me = await api('/me'); } }
    ws = me.workspaces.find((w) => w.id === localStorage.ws) || me.workspaces[0];
    const [re, fn] = views.find(([r]) => r.test(path)) || views[0];
    const y = scrollY, same = root.dataset.path === path;
    const v = await fn(q, ...(re.exec(path)?.slice(1) || []));
    if (mine !== turn) return;
    const section = path.replace(/^\/item\/.*/, '/library').replace(/^\/(workflow|template|page)\/.*/, '/$1s');
    shell(section, v); root.dataset.path = path; scrollTo(0, same ? y : 0);
    document.title = `${v.querySelector('h1')?.textContent || 'OnPurpose'} – OnPurpose`;
  } catch (e) {
    if (mine !== turn) return;
    if (e.status === 401) { me = null; return go(sessionStorage.invite ? '/signup' : '/login'); }
    if (me && ws) shell(path, empty('This could not be loaded', e.message, B('Try again', () => route()))); else root.replaceChildren(h('main', { class: 'auth' }, empty('This could not be loaded', e.message, B('Try again', () => route()))));
  }
}
addEventListener('hashchange', () => { $('dialog')?.close(); route(); });
// Keep moving posts fresh while someone is watching them.
setInterval(() => { if (!document.hidden && !$('dialog') && /^#\/(posts|calendar)?(\?|$)/.test(location.hash || '#/') && me && !root.contains(document.activeElement?.closest?.('select,input'))) route(); }, 10000);
route();
