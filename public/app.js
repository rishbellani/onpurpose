import { h, $, toast, api, sendFile, act, when, modal } from './lib.js';
let me, ws, conns, platforms, section;
const root = $('#root');
const W = (p) => `/w/${ws.id}${p}`;
const go = (p) => { if (location.hash === `#${p}`) route(); else location.hash = p; };
const canEdit = () => ws.role !== 'viewer';
const edit = (...x) => (canEdit() ? x : []);
const F = (label, input, hint) => h('label', { class: 'f' }, label, input, hint && h('small', {}, hint));
const C = (label, checked, on) => h('label', { class: 'c' }, h('input', { type: 'checkbox', checked, onchange: (e) => on(e.target.checked) }), label);
const S = (value, opts, on, props) => h('select', { ...props, value: value ?? '', onchange: (e) => on?.(e.target.value) }, opts.map(([v, t]) => h('option', { value: v }, t)));
const B = (t, onclick, cls = 'quiet s') => h('button', { class: `btn ${cls}`, type: 'button', onclick }, t);
const num = (n) => (n == null ? '–' : new Intl.NumberFormat().format(n));
const empty = (t, p, b) => h('div', { class: 'empty card' }, h('h2', {}, t), h('p', {}, p), b);
const sure = (title, text, label, fn) => { const d = modal(title, h('div', { class: 'stack' }, h('p', {}, text), h('div', { class: 'row' }, h('button', { class: 'btn bad', type: 'button', onclick: act(async () => { await fn(); d.close(); }) }, label)))); };
const head = (t, p, ...b) => h('div', { class: 'bar head' }, h('div', {}, h('h1', {}, t), p && h('p', { class: 'soft' }, p)), h('div', { class: 'row' }, b));
const tbl = (heads, rows) => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, heads.map((x) => h('th', {}, x)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((x) => h('td', {}, x)))))));

// The channels on offer, in the order people look for them.
const SOCIAL = ['instagram', 'tiktok', 'youtube', 'facebook', 'x', 'linkedin', 'pinterest', 'threads', 'bluesky'], OTHER = ['rss', 'zoom'], STORE = ['drive', 'dropbox'];
const SHORT = { instagram: 'IG', tiktok: 'TT', youtube: 'YT', facebook: 'f', x: 'X', linkedin: 'in', pinterest: 'P', threads: '@', bluesky: 'Bs', rss: 'Pod', zoom: 'Zm', drive: 'GD', dropbox: 'Db', upload: 'Up' };
const ORIGINAL = ['youtube', 'tiktok']; // these never hand over the video itself
const plat = (id) => platforms.find((p) => p.id === id);
const badge = (id, name) => h('span', { class: `badge b-${id}`, title: name || plat(id)?.name, 'aria-hidden': 'true' }, SHORT[id] || '•');
const label = (c) => (c.platform === 'upload' ? 'Videos you upload here' : `${c.name} (${plat(c.platform).name})`);
const who = (c) => h('span', { class: 'who' }, badge(c.platform), h('span', {}, h('b', {}, c.platform === 'upload' ? 'Uploads' : c.name), h('small', {}, c.platform === 'upload' ? 'Videos you upload here' : plat(c.platform).name)));
const can = (role, ids) => conns.filter((c) => ids.includes(c.platform) && plat(c.platform).roles.includes(role));
const load = async () => { const c = await api(W('/connections')); conns = c.connections; platforms = c.platforms; };
const isBackup = (f) => f.config.destinations.every((d) => STORE.includes(conns.find((c) => c.id === d.connectionId)?.platform));

// ---------- signing in
function auth(kind) {
  const up = kind === 'signup';
  const f = h('form', { class: 'stack card', onsubmit: act(async () => {
    await api(`/auth/${kind}`, { method: 'POST', body: { ...Object.fromEntries(new FormData(f)), invited: !!sessionStorage.invite, tz: Intl.DateTimeFormat().resolvedOptions().timeZone } });
    me = null; go(sessionStorage.invite ? `/join/${sessionStorage.invite}` : '/');
  }) }, h('a', { class: 'logo', href: '/' }, h('img', { src: '/icon.svg', alt: '', width: 30 }), 'OnPurpose'), h('h1', {}, up ? 'Create your free account' : 'Welcome back'),
    up && F('Name', h('input', { name: 'name', autocomplete: 'name', required: true })), F('Email', h('input', { name: 'email', type: 'email', autocomplete: 'email', required: true })),
    F('Password', h('input', { name: 'password', type: 'password', minlength: up ? 8 : null, autocomplete: up ? 'new-password' : 'current-password', required: true }), up && 'At least 8 characters'),
    h('button', { class: 'btn' }, up ? 'Create account' : 'Log in'), h('p', { class: 'soft' }, up ? 'Already have an account? ' : 'New here? ', h('a', { href: up ? '#/login' : '#/signup' }, up ? 'Log in' : 'Create an account')));
  root.replaceChildren(h('main', { class: 'auth' }, f));
}

// ---------- frame
function shell(path, view) {
  const nav = [['/', 'Home'], ['/flows', 'Cross-posting'], ['/posts', 'Posts'], ['/results', 'Performance'], ['/pages', 'Link in bio'], ['/backups', 'Backups'], ['/connections', 'Accounts'], ['/clients', 'Clients']];
  const at = { flow: section, page: '/pages', new: '/posts' }[path.split('/')[1]] || path;
  root.replaceChildren(h('div', { class: 'app' }, h('aside', {}, h('a', { class: 'logo', href: '#/' }, h('img', { src: '/icon.svg', alt: '', width: 28 }), 'OnPurpose'),
    h('label', { class: 'client' }, h('small', {}, 'Client'), S(ws.id, me.workspaces.map((w) => [w.id, w.name]), (v) => { localStorage.ws = v; ws = me.workspaces.find((w) => w.id === v); go(/^\/(flow|page)\//.test(path) ? '/' : path); })),
    canEdit() && h('a', { class: 'btn', href: '#/new' }, 'New post'),
    h('nav', { 'aria-label': 'Main' }, nav.map(([p, t]) => h('a', { href: `#${p}`, 'aria-current': p === at ? 'page' : null }, t))),
    h('button', { class: 'out', type: 'button', onclick: act(async () => { await api('/auth/logout', { method: 'POST' }); me = null; go('/login'); }) }, 'Log out')), h('main', { id: 'main' }, view)));
}

// ---------- home
async function home() {
  const [flows, posts] = await Promise.all([api(W('/workflows')), api(W('/posts'))]);
  const social = conns.filter((c) => SOCIAL.includes(c.platform)).length, cross = flows.some((f) => !isBackup(f));
  const steps = [[social > 1, 'Connect your accounts', 'Add at least two, so there is somewhere to post from and to.', '#/connections', 'Connect'], [cross, 'Turn on cross-posting', 'Choose one account to watch and where its videos should go.', '#/flow/new', 'Set up'], [posts.some((p) => p.status === 'published'), 'See your first post go out', 'Post on the account you chose, or send a video yourself.', '#/new', 'New post']];
  return h('div', { class: 'stack' }, head(`Hi ${me.user.name.split(' ')[0]}`, 'Post once. OnPurpose takes it everywhere else.'),
    steps.some((s) => !s[0]) && h('ol', { class: 'setup card' }, steps.map(([ok, t, p, href, b], i) => h('li', { class: ok ? 'ok' : '' }, h('span', { class: 'n', 'aria-hidden': 'true' }, ok ? '✓' : i + 1), h('div', { class: 'grow' }, h('b', {}, t), h('p', { class: 'soft' }, ok ? 'Done' : p)), !ok && canEdit() && h('a', { class: 'btn quiet s', href }, b)))),
    h('section', { class: 'card' }, h('div', { class: 'bar' }, h('h2', {}, 'Latest posts'), h('a', { href: '#/posts' }, 'See all')), posts.length ? h('ul', { class: 'list' }, posts.slice(0, 6).map(postRow)) : h('p', { class: 'soft' }, 'Nothing has gone out yet.')));
}

// ---------- posts
const STATE = { scheduled: 'In line', approval: 'In line', waiting: 'Needs your video', rendering: 'Getting ready', publishing: 'Posting', published: 'Posted', failed: 'Did not post', canceled: 'Stopped' };
const pickFile = (cb, accept = 'video/*,image/*') => { const i = h('input', { type: 'file', accept }); i.onchange = () => i.files[0] && cb(i.files[0]); i.click(); };
function postRow(p) {
  const add = (e) => { const b = e.currentTarget; pickFile(async (f) => { b.disabled = true; try { await sendFile(W(`/items/${p.itemId}/original?name=${encodeURIComponent(f.name)}`), f, (x) => { b.textContent = `${Math.round(x * 100)}%`; }); toast('Thanks. It is on its way.'); await route(); } catch (x) { toast(x.message, true); b.disabled = false; b.textContent = 'Add the video'; } }, 'video/*'); };
  const to = (a, done) => act(async () => { await api(W(`/posts/${p.id}/${a}`), { method: 'POST' }); await route(); }, done);
  return h('li', {}, p.thumb ? h('img', { class: 'thumb', src: p.thumb, alt: '' }) : h('span', { class: 'thumb' }), h('div', { class: 'grow' }, h('b', { class: 'cut' }, p.title), h('span', { class: 'soft small line' }, badge(p.platform), `${p.channel}, ${when(p.published || p.at, ws.tz)}`), p.error && h('span', { class: 'err small' }, p.error)),
    h('span', { class: `pill ${p.status}` }, STATE[p.status]), h('div', { class: 'row' }, p.url && h('a', { class: 'btn quiet s', href: p.url, target: '_blank', rel: 'noopener' }, 'Open'), edit(p.status === 'waiting' && B('Add the video', add), ['failed', 'canceled'].includes(p.status) && B('Try again', to('retry', 'Trying again')), ['scheduled', 'waiting'].includes(p.status) && B('Stop', to('cancel', 'Stopped')))));
}
async function posts(q) {
  const s = q.get('show') || '', list = await api(W(`/posts${s ? `?status=${s}` : ''}`));
  if (list.some((p) => ['scheduled', 'rendering', 'publishing'].includes(p.status))) later(4000);
  return h('div', { class: 'stack' }, head('Posts', 'Everything that went out, and anything that needs you.', edit(h('a', { class: 'btn', href: '#/new' }, 'New post'))),
    h('div', { class: 'tabs' }, [['', 'All'], ['published', 'Posted'], ['waiting', 'Needs your video'], ['failed', 'Did not post']].map(([v, t]) => h('a', { href: `#/posts${v ? `?show=${v}` : ''}`, 'aria-current': v === s ? 'page' : null }, t))),
    list.length ? h('ul', { class: 'list card' }, list.map(postRow)) : empty('Nothing here', s ? 'No posts match this.' : 'Posts show up here as soon as they are made.'));
}
async function newPost() {
  const to = can('destination', SOCIAL); if (!to.length) return h('div', { class: 'stack' }, head('New post'), empty('Connect an account first', 'Then you can send a video to it from here.', h('a', { class: 'btn', href: '#/connections' }, 'Connect an account')));
  let file = null; const on = new Set(), own = new Map(), fits = { v: true }, text = h('textarea', { rows: 5, required: true, placeholder: 'Write your caption' }), name = h('p', { class: 'soft' }, 'A video or a picture'), box = h('div', { class: 'stack' }), bar = h('progress', { max: 1, value: 0, hidden: true, 'aria-label': 'Upload' });
  const set = (f) => { file = f; name.textContent = f.name; };
  const drop = h('button', { class: 'dropzone', type: 'button', onclick: () => pickFile(set), ondragover: (e) => e.preventDefault(), ondrop: (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) set(e.dataTransfer.files[0]); } }, h('b', {}, 'Choose a file or drop it here'), name);
  const paint = () => box.replaceChildren(...to.map((c) => { const p = plat(c.platform); return h('div', { class: `pick ${on.has(c.id) ? 'on' : ''}` }, h('label', { class: 'c' }, h('input', { type: 'checkbox', checked: on.has(c.id), onchange: (e) => { e.target.checked ? on.add(c.id) : on.delete(c.id); paint(); } }), who(c)), on.has(c.id) && (own.has(c.id) ? h('div', { class: 'stack' }, F(`Caption for ${p.name}`, h('textarea', { rows: 3, value: own.get(c.id), oninput: (e) => own.set(c.id, e.target.value) }), p.limit && `Up to ${num(p.limit)} characters`), B('Use the main caption', () => { own.delete(c.id); paint(); })) : B('Write a different caption', () => { own.set(c.id, text.value); paint(); }))); })); paint();
  const split = (t) => ({ title: t.trim().split('\n')[0].slice(0, 1000), description: t.trim() });
  return h('div', { class: 'stack narrow' }, head('New post', 'One video, every account you pick.'), h('form', { class: 'stack', onsubmit: act(async () => {
    if (!file) throw new Error('Choose a file first.'); if (!on.size) throw new Error('Pick at least one account.'); if ([...own].some(([i, t]) => on.has(i) && !t.trim())) throw new Error('One of the captions is empty.');
    bar.hidden = false; const i = await sendFile(W(`/items/upload?name=${encodeURIComponent(file.name)}`), file, (x) => { bar.value = x; });
    await api(W(`/items/${i.id}`), { method: 'PATCH', body: split(text.value) });
    await api(W('/posts'), { method: 'POST', body: { itemIds: [i.id], destinations: [...on].map((c) => ({ connectionId: c, fit: fits.v, ...split(own.get(c) ?? text.value) })) } }); go('/posts');
  }, 'Posting now') }, h('section', { class: 'card stack' }, drop, F('Caption', text)), h('section', { class: 'card stack' }, h('h2', {}, 'Where should it go?'), box, C('Fit the video to each platform’s shape', true, (v) => { fits.v = v; })), bar, h('div', {}, h('button', { class: 'btn' }, 'Post now'))));
}

// ---------- cross-posting and backups: watch one account, copy to the others
const flowCard = (f, back) => {
  const s = conns.find((c) => c.id === f.sourceId), d = f.config.destinations.map((x) => conns.find((c) => c.id === x.connectionId)).filter(Boolean);
  return h('li', { class: `card flow ${f.active ? '' : 'off'}` }, h('div', { class: 'path' }, who(s), h('span', { class: 'arrow', 'aria-label': 'goes to' }), h('div', { class: 'dests' }, d.map(who))), s.error && h('p', { class: 'err small' }, `${s.name}: ${s.error}`),
    h('div', { class: 'bar' }, h('span', { class: 'soft small' }, `${num(f.done)} ${back ? 'saved' : 'posted'}${f.queued ? `, ${num(f.queued)} in line` : ''}`), edit(h('div', { class: 'row' }, h('a', { class: 'btn quiet s', href: `#/flow/${f.id}` }, 'Edit'), h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': String(f.active), 'aria-label': f.active ? 'On' : 'Off', onclick: act(async () => { await api(W(`/workflows/${f.id}/active`), { method: 'POST', body: { active: !f.active } }); await route(); }, f.active ? 'Turned off' : 'Turned on. New videos will be picked up from now.') })))));
};
async function flows() {
  const l = (await api(W('/workflows'))).filter((f) => !isBackup(f));
  return h('div', { class: 'stack' }, head('Cross-posting', 'Post on one account and it goes to the others by itself.', edit(h('a', { class: 'btn', href: '#/flow/new' }, 'Add cross-posting'))), l.length ? h('ul', { class: 'flows' }, l.map((f) => flowCard(f))) : empty('Not set up yet', 'Pick the account you already post on, then choose where its videos should go.', edit(h('a', { class: 'btn', href: '#/flow/new' }, 'Set it up'))));
}
async function backups() {
  const l = (await api(W('/workflows'))).filter(isBackup);
  return h('div', { class: 'stack' }, head('Backups', 'A copy of every new video, saved to your own storage.', edit(h('a', { class: 'btn', href: '#/flow/new?backup=1' }, 'Add a backup'))), l.length ? h('ul', { class: 'flows' }, l.map((f) => flowCard(f, true))) : empty('Nothing is backed up yet', 'Connect Google Drive or Dropbox and pick an account to back up.', edit(h('a', { class: 'btn', href: '#/flow/new?backup=1' }, 'Set it up'))));
}
async function flow(q, id) {
  const f = id === 'new' ? null : (await api(W('/workflows'))).find((x) => x.id === id); if (!f && id !== 'new') throw new Error('That was not found.');
  const back = f ? isBackup(f) : q.get('backup') === '1', from = can('source', [...SOCIAL, ...OTHER, ...(back ? ['upload'] : STORE)]), all = can('destination', back ? STORE : SOCIAL), list = section = back ? '/backups' : '/flows';
  if (!from.length || !all.length) return h('div', { class: 'stack' }, head(back ? 'Add a backup' : 'Add cross-posting'), empty('Connect your accounts first', back ? 'You need Google Drive or Dropbox to save copies to.' : 'You need one account to watch and one to post to.', h('a', { class: 'btn', href: '#/connections' }, 'Connect accounts')));
  let src = f?.sourceId || from[0].id; const old = new Map(f?.config.destinations.map((d) => [d.connectionId, d])), on = new Set(old.keys()), own = new Map([...old].filter(([, d]) => d.description !== '{description}').map(([k, d]) => [k, d.description])); let fit = f ? f.config.destinations.some((d) => d.fit) : true;
  const box = h('div', { class: 'stack' }), note = h('p', { class: 'note' });
  const paint = () => { const s = conns.find((c) => c.id === src); on.delete(src); note.hidden = !ORIGINAL.includes(s.platform); note.textContent = `${plat(s.platform).name} doesn’t let apps download videos. OnPurpose spots each new one, then asks you for the video file under Posts.`;
    box.replaceChildren(...all.filter((c) => c.id !== src).map((c) => h('div', { class: `pick ${on.has(c.id) ? 'on' : ''}` }, h('label', { class: 'c' }, h('input', { type: 'checkbox', checked: on.has(c.id), onchange: (e) => { e.target.checked ? on.add(c.id) : on.delete(c.id); paint(); } }), who(c)), !back && on.has(c.id) && (own.has(c.id) ? h('div', { class: 'stack' }, F(`Caption for ${plat(c.platform).name}`, h('textarea', { rows: 3, value: own.get(c.id), oninput: (e) => own.set(c.id, e.target.value) }), '{description} is the original caption'), B('Use the original caption', () => { own.delete(c.id); paint(); })) : B('Change the caption', () => { own.set(c.id, '{description}'); paint(); }))))); }; paint();
  return h('div', { class: 'stack narrow' }, head(f ? (back ? 'Edit backup' : 'Edit cross-posting') : back ? 'Add a backup' : 'Add cross-posting', null, f && B('Delete', () => sure('Delete this?', 'New videos will no longer be copied. Posts that already went out stay up.', 'Delete', async () => { await api(W(`/workflows/${id}`), { method: 'DELETE' }); go(list); }), 'quiet danger s')),
    h('form', { class: 'stack', onsubmit: act(async () => {
      if (!on.size) throw new Error('Pick at least one place.');
      const body = { name: label(conns.find((c) => c.id === src)), sourceId: src, config: { mode: 'asap', destinations: [...on].map((c) => ({ connectionId: c, title: '{title}', description: own.get(c) ?? '{description}', fit: !back && fit })) } };
      await api(W(f ? `/workflows/${id}` : '/workflows'), { method: f ? 'PUT' : 'POST', body }); go(list);
    }, 'Saved. New videos will be picked up from now.') }, h('section', { class: 'card stack' }, F(back ? 'Back up everything from' : 'When I post on', S(src, from.map((c) => [c.id, label(c)]), (v) => { src = v; paint(); })), note), h('section', { class: 'card stack' }, h('h2', {}, back ? 'Save a copy to' : 'Also post it on'), box, !back && C('Fit the video to each platform’s shape', fit, (v) => { fit = v; })), h('div', {}, h('button', { class: 'btn' }, 'Save'))));
}

// ---------- performance
async function results(q) {
  const many = me.workspaces.length > 1, everyone = many && q.get('who') !== 'one', days = q.get('days') || '30', path = everyone ? '/results' : W('/results'), r = await api(`${path}?days=${days}`);
  const link = (o) => go(`/results?${new URLSearchParams({ who: everyone ? 'all' : 'one', days, ...o })}`), sum = (k) => (r.channels.some((c) => c[k] != null) ? r.channels.reduce((a, c) => a + (c[k] || 0), 0) : null);
  return h('div', { class: 'stack' }, head('Performance', 'How every post is doing, in one place.', B('Update now', act(async () => { const e = (await api(path, { method: 'POST' })).errors; await route(); if (e.length) throw new Error(e.join(' ')); }, 'Up to date'))),
    h('div', { class: 'row' }, many && S(everyone ? 'all' : 'one', [['all', 'All clients'], ['one', ws.name]], (v) => link({ who: v }), { 'aria-label': 'Clients' }), S(days, [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['365', 'Last year'], ['0', 'All time']], (v) => link({ days: v }), { 'aria-label': 'Period' })),
    r.posts.length ? [h('dl', { class: 'stats' }, [['Posts', r.channels.reduce((a, c) => a + c.posts, 0)], ['Views', sum('views')], ['Likes', sum('likes')], ['Comments', sum('comments')]].map(([t, n]) => h('div', { class: 'card' }, h('dt', {}, t), h('dd', {}, num(n))))),
      h('section', { class: 'card' }, h('h2', {}, 'By account'), tbl(['Account', ...(everyone ? ['Client'] : []), 'Posts', 'Views', 'Likes', 'Comments'], r.channels.map((c) => [h('span', { class: 'line' }, badge(c.platform), c.channel), ...(everyone ? [c.client] : []), num(c.posts), num(c.views), num(c.likes), num(c.comments)]))),
      h('section', { class: 'card' }, h('h2', {}, 'By post'), tbl(['Post', ...(everyone ? ['Client'] : []), 'Views', 'Likes', 'Comments'], r.posts.map((p) => [h('span', { class: 'line' }, badge(p.platform), p.url ? h('a', { href: p.url, target: '_blank', rel: 'noopener' }, p.title) : p.title), ...(everyone ? [p.client] : []), num(p.views), num(p.likes), num(p.comments)]))), h('p', { class: 'soft small' }, 'A dash means the platform does not share that number.')] : empty('No numbers yet', 'They show up a few hours after your first post.'));
}

// ---------- link in bio
async function pages() {
  const l = await api(W('/pages'));
  return h('div', { class: 'stack' }, head('Link in bio', 'One page with your links, newest posts and Stories. It updates itself when you post.', edit(h('a', { class: 'btn', href: '#/page/new' }, 'New page'))), l.length ? h('ul', { class: 'list card' }, l.map((p) => h('li', {}, h('span', { class: 'swatch', style: `background:${p.config.color}` }), h('div', { class: 'grow' }, h('b', {}, p.config.title), h('a', { class: 'small line', href: p.url, target: '_blank' }, p.url.replace(/^https?:\/\//, ''))), h('span', { class: 'soft small' }, `${num(p.views)} visits, ${num(p.clicks)} clicks`), h('a', { class: 'btn quiet s', href: `#/page/${p.id}` }, canEdit() ? 'Edit' : 'Look')))) : empty('No page yet', 'Make one and put its address in your profiles.', edit(h('a', { class: 'btn', href: '#/page/new' }, 'Make a page'))));
}
async function linkPage(q, id) {
  const p = id === 'new' ? null : (await api(W('/pages'))).find((x) => x.id === id); if (!p && id !== 'new') throw new Error('That page was not found.');
  const s = p && await api(W(`/pages/${id}`)), c = p?.config || { title: ws.name, about: '', color: '#101a3a', posts: 6, logo: true, links: [{ label: '', url: '' }] };
  const slug = h('input', { value: p?.slug || '', required: true, placeholder: 'your-name', autocapitalize: 'none' }), box = h('div', { class: 'stack' });
  const paint = () => box.replaceChildren(...c.links.map((l, i) => h('div', { class: 'linkrow' }, h('input', { value: l.label, placeholder: 'Text', 'aria-label': 'Text', oninput: (e) => { l.label = e.target.value; } }), h('input', { value: l.url, placeholder: 'https://', 'aria-label': 'Address', oninput: (e) => { l.url = e.target.value; } }), B('Remove', () => { c.links.splice(i, 1); paint(); })))); paint();
  const story = () => { let file; const l = h('input', { maxlength: 100, required: true }), u = h('input', { type: 'url', placeholder: 'https://' }), n = h('span', { class: 'soft' }, 'No file yet'); const m = modal('Add a Story', h('form', { class: 'stack', onsubmit: act(async () => { if (!file) throw new Error('Choose a file first.'); const i = await sendFile(W(`/items/upload?name=${encodeURIComponent(file.name)}`), file, (x) => { n.textContent = `${Math.round(x * 100)}%`; }); await api(W(`/pages/${id}/stories`), { method: 'POST', body: { itemId: i.id, label: l.value, link: u.value, days: 7 } }); m.close(); await route(); }, 'Story added') }, h('div', { class: 'row' }, B('Choose a video or picture', () => pickFile((f) => { file = f; n.textContent = f.name; })), n), F('Text', l), F('Link (optional)', u), h('p', { class: 'soft small' }, 'It stays on your page for 7 days.'), h('div', {}, h('button', { class: 'btn' }, 'Add Story')))); };
  const last = s?.days.slice(-30) || [], sum = (k) => last.reduce((a, d) => a + d[k], 0);
  return h('div', { class: 'stack narrow' }, head(p ? c.title : 'New page', null, p && h('a', { class: 'btn quiet s', href: p.url, target: '_blank' }, 'View page'), p && edit(B('Delete', () => sure('Delete this page?', 'The address stops working and its numbers are lost.', 'Delete', async () => { await api(W(`/pages/${id}`), { method: 'DELETE' }); go('/pages'); }), 'quiet danger s'))),
    h('form', { class: 'stack', onsubmit: act(async () => { const r = await api(W(p ? `/pages/${id}` : '/pages'), { method: p ? 'PUT' : 'POST', body: { slug: slug.value, config: c } }); p ? await route() : go(`/page/${r.id}`); }, 'Page saved') }, h('section', { class: 'card stack' }, h('div', { class: 'two' }, F('Name', h('input', { value: c.title, required: true, oninput: (e) => { c.title = e.target.value; } })), F('Address', slug, `${location.host}/@…`), F('Color', h('input', { type: 'color', value: c.color, oninput: (e) => { c.color = e.target.value; } }))), F('About', h('textarea', { rows: 2, value: c.about, oninput: (e) => { c.about = e.target.value; } }))), h('section', { class: 'card stack' }, h('h2', {}, 'Links'), box, edit(h('div', {}, B('Add a link', () => { c.links.push({ label: '', url: '' }); paint(); })))), edit(h('div', {}, h('button', { class: 'btn' }, 'Save page')))),
    p && h('section', { class: 'card' }, h('div', { class: 'bar' }, h('h2', {}, 'Stories'), edit(B('Add a Story', story))), s.stories.length ? h('ul', { class: 'list' }, s.stories.map((x) => h('li', {}, h('b', { class: 'grow' }, x.label), h('span', { class: 'soft small' }, `Until ${when(x.expires, ws.tz)}`), edit(B('Remove', act(async () => { await api(W(`/pages/${id}/stories/${x.id}`), { method: 'DELETE' }); await route(); })))))) : h('p', { class: 'soft' }, 'No Stories right now.')),
    p && h('section', { class: 'card stack' }, h('h2', {}, 'Visits'), h('p', {}, `${num(sum('views'))} visits and ${num(sum('clicks'))} clicks in the last 30 active days`), s.top.length > 0 && tbl(['What people opened', 'Clicks'], s.top.map((x) => [x.name, num(x.n)])), s.from.length > 0 && tbl(['Where they came from', 'Visits'], s.from.map((x) => [x.ref === 'direct' ? 'Typed in or unknown' : x.ref, num(x.n)]))));
}

// ---------- accounts
function connect(p) {
  if (p.auth === 'oauth') return act(async () => { location.href = (await api(W('/connections/oauth'), { method: 'POST', body: { platform: p.id } })).url; })();
  const i = p.fields.map((f) => [f, h('input', { type: f.secret ? 'password' : 'text', placeholder: f.placeholder || null, required: !f.optional, autocomplete: 'off' })]);
  const m = modal(`Connect ${p.name}`, h('form', { class: 'stack', onsubmit: act(async () => { await api(W('/connections'), { method: 'POST', body: { platform: p.id, fields: Object.fromEntries(i.map(([f, x]) => [f.key, x.value])) } }); m.close(); await route(); }, 'Connected') }, h('p', { class: 'soft' }, p.note), i.map(([f, x]) => F(f.label, x)), h('div', {}, h('button', { class: 'btn' }, 'Connect'))));
}
function settings(c) {
  const p = plat(c.platform), v = { ...c.settings }, say = { PUBLIC_TO_EVERYONE: 'Everyone', MUTUAL_FOLLOW_FRIENDS: 'Friends', SELF_ONLY: 'Only me', public: 'Everyone', unlisted: 'Anyone with the link', private: 'Only me', feed: 'Reel or post', story: 'Story', yes: 'Yes', no: 'No' };
  const m = modal(c.name, h('form', { class: 'stack', onsubmit: act(async () => { await api(W(`/connections/${c.id}`), { method: 'PATCH', body: { settings: v } }); m.close(); await route(); }, 'Saved') }, p.settings.map((s) => F(s.label, s.options ? S(v[s.key] || s.options[0], s.options.map((o) => [o, say[o] || o]), (x) => { v[s.key] = x; }) : h('input', { value: v[s.key] || '', placeholder: s.placeholder || null, oninput: (e) => { v[s.key] = e.target.value; } }))), h('div', {}, h('button', { class: 'btn' }, 'Save'))));
}
async function connections(q) {
  if (q.get('ok') || q.get('error')) { history.replaceState(null, '', '#/connections'); setTimeout(() => (q.get('error') ? toast(`${q.get('ok') ? `Connected ${q.get('ok')}. ` : ''}${q.get('error')}`, true) : toast(`Connected ${q.get('ok')}`))); }
  const block = (id) => { const p = plat(id), mine = conns.filter((c) => c.platform === id), full = ws.cap && mine.length >= ws.cap;
    return h('li', { class: 'card chan' }, h('div', { class: 'bar' }, h('span', { class: 'who' }, badge(id), h('span', {}, h('b', {}, p.name), h('small', {}, ws.cap ? `${mine.length} of ${ws.cap} used` : mine.length ? `${mine.length} connected` : 'Not connected'))), p.ready ? edit(h('button', { class: `btn s ${mine.length ? 'quiet' : ''}`, type: 'button', disabled: !!full, 'aria-label': `Connect ${p.name}`, onclick: () => connect(p) }, mine.length ? 'Add another' : 'Connect')) : h('span', { class: 'pill' }, 'Not switched on')),
      !p.ready && h('p', { class: 'soft small' }, `Needs a ${p.name} developer key. Whoever runs this site adds it.`), mine.length > 0 && h('ul', { class: 'list' }, mine.map((c) => h('li', {}, h('div', { class: 'grow' }, h('b', { class: 'cut' }, c.name), c.error && h('span', { class: 'err small' }, c.error)), edit(h('div', { class: 'row' }, p.settings.length > 0 && B('Settings', () => settings(c)), B('Remove', () => sure(`Remove ${c.name}?`, 'Cross-posting from or to it stops, and its history here is deleted. Posts that went out stay up.', 'Remove', async () => { await api(W(`/connections/${c.id}`), { method: 'DELETE' }); await route(); })))))))); };
  const part = (t, ids) => h('section', { class: 'stack' }, h('h2', {}, t), h('ul', { class: 'chans' }, ids.map(block)));
  return h('div', { class: 'stack' }, head('Accounts', `Connected for ${ws.name}. Add as many as you like${ws.cap ? `, up to ${ws.cap} on each platform` : ''}.`), part('Social', SOCIAL), part('Podcasts and recordings', OTHER), part('Storage', STORE));
}

// ---------- clients
async function clients() {
  const l = await api('/clients'), again = async () => { me = await api('/me'); ws = me.workspaces.find((w) => w.id === ws.id) || me.workspaces[0]; localStorage.ws = ws.id; await route(); };
  const form = (c) => { const n = h('input', { value: c?.name || '', required: true, maxlength: 200 }), cap = h('input', { type: 'number', min: 1, max: 1000, value: c?.cap ?? '', placeholder: 'No limit' }); const m = modal(c ? 'Edit client' : 'New client', h('form', { class: 'stack', onsubmit: act(async () => { const i = c?.id || (await api('/workspaces', { method: 'POST', body: { name: n.value, tz: Intl.DateTimeFormat().resolvedOptions().timeZone } })).id; await api(`/w/${i}`, { method: 'PATCH', body: { name: n.value, cap: cap.value || null } }); m.close(); await again(); }, 'Saved') }, F('Client name', n), F('Accounts per platform', cap, 'For example, 2 allows two Instagram accounts, two TikTok accounts and so on. Empty means no limit.'), h('div', { class: 'row' }, h('button', { class: 'btn' }, 'Save'), c && l.length > 1 && B('Delete client', () => { m.close(); sure(`Delete ${c.name}?`, 'Its accounts, cross-posting, pages and history here are deleted. Posts that went out stay up.', 'Delete', async () => { await api(`/w/${c.id}`, { method: 'DELETE' }); await again(); }); }, 'quiet danger')))); };
  const invite = (c) => act(async () => { const { url } = await api(`/w/${c.id}/invites`, { method: 'POST', body: { role: 'editor', label: c.name } }); const i = h('input', { value: url, readonly: true, onfocus: (e) => e.target.select() }); modal(`Invite ${c.name}`, h('div', { class: 'stack' }, h('p', {}, 'Send this link to your client. They make a login and connect their own accounts. They only see their own space.'), i, h('div', {}, B('Copy link', act(async () => { await navigator.clipboard.writeText(url); }, 'Copied'), '')), h('p', { class: 'soft small' }, 'It works once, for 14 days.'))); });
  return h('div', { class: 'stack' }, head('Clients', 'Each client has their own accounts, cross-posting and link pages.', B('New client', () => form(), '')), h('ul', { class: 'list card' }, l.map((c) => h('li', {}, h('div', { class: 'grow' }, h('b', {}, c.name), h('span', { class: 'soft small line' }, `${num(c.accounts)} ${c.accounts === 1 ? 'account' : 'accounts'}, ${num(c.posts)} posted, ${c.cap ? `limit of ${c.cap} per platform` : 'no account limit'}`)), h('div', { class: 'row' }, c.id !== ws.id && B('Open', () => { localStorage.ws = c.id; ws = me.workspaces.find((w) => w.id === c.id); go('/'); }), c.role === 'owner' && [B('Invite', invite(c)), B('Edit', () => form(c))])))));
}

// ---------- routes
let timer; const later = (ms) => { clearTimeout(timer); timer = setTimeout(() => { if (!$('dialog') && !document.hidden) route(true); else later(ms); }, ms); };
const VIEWS = { '': home, flows, flow, posts, new: newPost, results, pages, page: linkPage, backups, connections, clients };
let turn = 0;
async function route(quiet) {
  clearTimeout(timer); const t = ++turn, [path, qs] = (location.hash.slice(1) || '/').split('?'), [, name, arg] = path.split('/');
  if (name === 'login' || name === 'signup') return auth(name);
  if (name === 'join') sessionStorage.invite = arg;
  try {
    if (!me) me = await api('/me');
    if (name === 'join') { delete sessionStorage.invite; const r = await api('/invites/accept', { method: 'POST', body: { token: arg } }); localStorage.ws = r.id; me = await api('/me'); ws = null; return go('/connections'); }
    if (!me.workspaces.length) { await api('/workspaces', { method: 'POST', body: { name: me.user.name, tz: Intl.DateTimeFormat().resolvedOptions().timeZone } }); me = await api('/me'); }
    ws = me.workspaces.find((w) => w.id === (ws?.id || localStorage.ws)) || me.workspaces[0];
    await load(); const view = await (VIEWS[name] || home)(new URLSearchParams(qs), arg); if (t !== turn) return;
    const y = quiet === true ? scrollY : 0; shell(path, view); $('nav [aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' }); scrollTo(0, y);
  } catch (e) {
    if (e.status === 401) { me = null; return go(sessionStorage.invite ? '/signup' : '/login'); }
    if (t !== turn) return; if (quiet === true) return later(8000); toast(e.message, true); if (me && ws && conns) shell(path, empty('That didn’t load', e.message, B('Try again', () => route(), '')));
    else root.replaceChildren(h('main', { class: 'auth' }, empty('That didn’t load', e.message, B('Try again', () => route(), ''))));
  }
}
addEventListener('hashchange', () => route()); route();
