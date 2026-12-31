import { h, $, api, act, when, toast } from './lib.js';
const token = location.pathname.split('/')[2], root = $('#root');
async function load() {
  let d; try { d = await api(`/review/${token}`); } catch (e) { root.replaceChildren(h('h1', {}, 'Nothing to review here'), h('p', { class: 'soft' }, e.message)); return; }
  const w = d.workspace;
  document.title = `Review – ${w.name}`; document.documentElement.style.setProperty('--brand', w.color);
  root.replaceChildren(...[h('header', { class: 'brand' }, w.logo ? h('img', { src: w.logo, alt: w.name }) : h('strong', {}, w.name)), h('h1', {}, d.posts.length ? `${d.posts.length} ${d.posts.length === 1 ? 'post' : 'posts'} to review` : 'You’re all caught up'),
    d.posts.length ? null : h('p', { class: 'soft' }, 'There is nothing waiting for you right now. This link will keep working.'), ...d.posts.map(card)].filter(Boolean));
  function card(p) {
    const note = h('textarea', { rows: 2, 'aria-label': 'What should change?', placeholder: 'What should change?' });
    const el = h('article', { class: 'card rev' });
    const send = (a) => act(async () => { await api(`/review/${token}/${p.id}/${a}`, { method: 'POST', body: { note: note.value } }); toast(a === 'approve' ? 'Approved' : 'Sent back'); await load(); });
    const frag = p.end != null ? `#t=${p.start || 0},${p.end}` : '';
    el.append(p.media ? (p.kind === 'image' ? h('img', { src: p.media, alt: '' }) : h(p.kind, { src: p.media + frag, controls: true, preload: 'metadata' })) : h('p', { class: 'soft' }, 'The file has not been downloaded yet.'),
      h('div', {}, h('p', { class: 'soft' }, `${p.channel} · ${when(p.at, w.tz)}`), h('h2', {}, p.title), h('p', { class: 'pre' }, p.description), note, h('div', { class: 'row' }, h('button', { class: 'btn brandbtn', onclick: send('approve') }, 'Approve'), h('button', { class: 'btn quiet', onclick: send('reject') }, 'Ask for changes'))));
    return el;
  }
}
load();
