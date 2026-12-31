import { phrases } from './phrases.js';
const $ = (s, r = document) => r.querySelector(s);
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) { if (v == null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (['value', 'checked', 'hidden'].includes(k)) e[k] = v; else e.setAttribute(k, v === true ? '' : v); }
  e.append(...kids.flat(9).filter((x) => x != null && x !== false)); if (tag === 'select') e.value = props?.value ?? ''; return e;
}
let tt; const toast = (m, bad) => { const t = $('#toast'); t.textContent = m; t.className = bad ? 'on bad' : 'on'; clearTimeout(tt); tt = setTimeout(() => { t.className = ''; }, bad ? 7000 : 3200); ($('dialog[open]') || document.body).append(t); };
const call = window.desk.call;
const act = (fn, done) => async (ev) => { ev?.preventDefault?.(); const b = ev?.submitter || ev?.currentTarget, l = b?.tagName === 'BUTTON' ? b : null; if (l) l.disabled = true; try { const r = await fn(ev); if (done && r !== false) toast(done); } catch (e) { toast(e.message, true); } finally { if (l) l.disabled = false; } };
const B = (t, on, cls = '') => h('button', { type: 'button', class: `btn ${cls}`, onclick: on }, t);
const F = (l, i, s) => h('label', { class: 'f' }, l, i, s && h('small', {}, s));
const C = (l, v, on) => h('label', { class: 'c' }, h('input', { type: 'checkbox', checked: v, onchange: (e) => on(e.target.checked) }), l);
const Sel = (v, o, on, p) => h('select', { ...p, value: v, onchange: (e) => on?.(e.target.value) }, o.map(([a, b]) => h('option', { value: a }, b)));
const clock = (s) => { s = Math.max(0, s || 0); const m = Math.floor(s / 60), x = (s % 60).toFixed(1).padStart(4, '0'); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const secs = (t) => { const p = String(t).trim().split(':').map(Number); return p.some(Number.isNaN) ? null : p.reduce((a, b) => a * 60 + b, 0); };
function modal(title, body) { const d = h('dialog', { 'aria-label': title }, h('div', { class: 'bar' }, h('h2', {}, title), B('Close', () => d.close())), body); d.addEventListener('close', () => { document.body.append($('#toast')); d.remove(); }); document.body.append(d); d.showModal(); return d; }
const sure = (title, text, label, fn) => { const d = modal(title, h('div', { class: 'stack' }, h('p', {}, text), h('div', { class: 'row' }, B(label, act(async () => { await fn(); d.close(); }), 'go')))); };
const COL = ['#ff5a36', '#1f5eff', '#12924a', '#e0a100', '#b0379b', '#0c8f9c'];

let S, view = 'home', cur = null, E = null, sel = null, tab = 'clips', shape = 'tall';
let undo = [], redo = [], saveT, wave = new Uint8Array(), win = [0, 1], images = {};
const media = document.createElement('video'); media.preload = 'auto';
const rec = () => S.items.find((i) => i.id === cur), brand = () => S.brands.find((b) => b.id === E.brand) || S.brands[0], look = () => E.look || brand().look;
const go = (v) => { flush(); if (v !== 'edit') media.pause(); view = v; paint(); };

// ---------- edits: saved by themselves, and undoable
const snap = () => JSON.stringify(E);
function change(fn, { quiet, group } = {}) { const was = snap(); fn(); if (snap() === was) return; if (!group || group !== change.last) undo.push(was); change.last = group || null; undo = undo.slice(-200); redo = []; later(); if (!quiet) pane(); draw(); drawTime(); }
function later() { clearTimeout(saveT); saveT = setTimeout(flush, 400); }
function flush() { if (!saveT) return; clearTimeout(saveT); saveT = null; const i = cur, b = structuredClone(E); if (i) call('edit', i, b).catch((e) => toast(e.message, true)); }
function step(from, to) { if (!from.length) return; to.push(snap()); E = JSON.parse(from.pop()); change.last = null; if (!E.clips.some((c) => c.id === sel)) sel = null; later(); edit(); }

async function open(i) {
  flush(); media.pause(); cur = i; const r = rec(); E = structuredClone({ title: r.title, text: r.text, clips: r.clips, captions: r.captions, look: r.look, brand: r.brand });
  undo = []; redo = []; sel = E.clips[0]?.id || null; win = [0, r.duration]; wave = new Uint8Array(); view = 'edit'; proxied = false;
  if (!r.missing) { media.src = `desk://media/source/${i}`; call('wave', i).then((w) => { if (cur === i) { wave = w; drawTime(); } }, () => {}); }
  images.thumb = r.thumb ? img(`desk://media/thumb/${i}`) : null; paint();
}
const img = (src) => { const x = new Image(); x.src = src; return x; };
let proxied = false;
async function useProxy() { const i = cur; if (proxied || !i || rec()?.missing) return; proxied = true; say('Getting this video ready to edit…', 'Your laptop is making a small copy for the preview. The finished video still uses the original.'); try { await call('view', i); if (cur !== i) return; media.src = `desk://media/proxy/${i}`; say(); } catch { say('This recording cannot be previewed', 'You can still cut it by typing times, and make videos from it.'); } }
media.addEventListener('error', () => { if (view === 'edit' && media.src) useProxy(); });
// Some phone videos play sound with no picture instead of failing.
media.addEventListener('loadedmetadata', () => { if (rec()?.kind === 'video' && !media.videoWidth) useProxy(); });
function say(t, p, b) { const s = $('.stage .say'); if (!s) return; s.hidden = !t; s.replaceChildren(...(t ? [h('h2', {}, t), h('p', { class: 'soft' }, p), b].filter(Boolean) : [])); }

// ---------- frame
function side() {
  const link = (v, t) => h('button', { type: 'button', 'aria-current': view === v ? 'page' : null, onclick: () => go(v) }, t), making = S.jobs.filter((j) => ['waiting', 'making'].includes(j.status)).length;
  const y = $('.recs')?.scrollTop || 0;
  $('#side').replaceChildren(h('div', { class: 'logo' }, h('img', { src: 'icon.svg', width: 26, alt: '' }), 'OnPurpose'), B('Add recordings', addFiles, 'go'),
    h('div', { class: 'recs' }, S.items.map((i) => h('button', { type: 'button', class: 'rec', 'aria-current': view === 'edit' && i.id === cur ? 'true' : null, onclick: () => open(i.id) }, i.thumb ? h('img', { src: `desk://media/thumb/${i.id}`, alt: '' }) : h('span', { class: 'no' }, 'Sound'), h('span', { class: 'grow' }, h('b', {}, i.id === cur && E ? E.title : i.title), h('span', { class: 'soft small' }, i.missing ? 'File moved' : clock(i.duration).replace(/\.\d$/, '')))))),
    h('div', { class: 'links' }, link('made', making ? `Finished videos (${making} to go)` : 'Finished videos'), link('brands', 'Brands'), link('posting', 'Posting'), link('pages', 'Link pages')));
  $('.recs').scrollTop = y;
}
function paint() {
  if (view === 'edit' && !rec()) view = 'home';
  side();
  if (view === 'edit') return edit();
  ({ home, made, brands, posting, pages })[view]();
}
const show = (...x) => $('#main').replaceChildren(...x);
function home() {
  if (S.items.length) return show(h('div', { class: 'empty' }, h('h1', {}, 'Pick up where you left off'), h('p', {}, 'Choose a recording on the left, or add another.'), B('Open the latest', () => open(S.items[0].id), 'go')));
  const ys = [30, 80, 130, 180], m = document.createElement('div'); m.innerHTML = `<svg viewBox="0 0 520 210" fill="none" stroke-width="8" stroke-linecap="round" aria-hidden="true">${ys.map((y, i) => { const x = i === 0 || i === 3 ? 200 : 250, s = Math.sign(y - 105), q = Math.min(20, Math.abs(y - 105) / 2); return `<path stroke="${COL[i]}" d="M80 105H${x - 22}Q${x} 105 ${x} ${105 + s * q}V${y - s * q}Q${x} ${y} ${x + 22} ${y}H420"/>`; }).join('')}<circle cx="80" cy="105" r="16" fill="var(--ground)" stroke="currentColor"/>${ys.map((y, i) => `<circle cx="430" cy="${y}" r="9" fill="var(--ground)" stroke="${COL[i]}" stroke-width="6"/>`).join('')}</svg>`;
  show(h('div', { class: 'empty' }, m.firstChild, h('h1', {}, 'Start with one recording'), h('p', {}, 'Add a video or podcast. Cut the good parts, add captions, and get a file in the right shape for every platform. It all stays on this laptop.'), B('Add recordings', addFiles, 'go')));
}
const added = async (r) => { S = await call('state'); if (r.problems.length) toast(r.problems.join(' '), true); if (r.added.length) await open(r.added[0]); };
const addFiles = act(async () => added(await call('pickFiles')));

// ---------- editor
function edit() {
  const r = rec();
  const title = h('input', { value: E.title, 'aria-label': 'Title', oninput: (e) => change(() => { E.title = e.target.value; }, { quiet: true, group: 'title' }) });
  show(h('div', { class: 'ed' }, h('div', { class: 'top' }, h('div', { class: 'grow' }, title), h('div', {}, Sel(shape, Object.entries(S.shapes).filter(([k]) => k !== 'sound').map(([k, s]) => [k, `Preview: ${s.name}`]), (v) => { shape = v; fit(); }, { 'aria-label': 'Preview shape' })), B('Remove', () => sure('Remove this recording?', 'Its clips and captions are removed from OnPurpose. The original file stays on your laptop.', 'Remove', async () => { clearTimeout(saveT); saveT = null; await call('remove', cur); cur = null; media.removeAttribute('src'); go('home'); })), B('Make videos', makeDialog, 'go')),
    h('div', { class: 'stage' }, h('canvas', { id: 'pic', onclick: toggle, 'aria-label': 'Preview' }), h('div', { class: 'say', hidden: true })),
    h('div', { class: 'insp' }, h('div', { class: 'tabs', role: 'tablist' }, [['clips', 'Clips'], ['captions', 'Captions'], ['look', 'Look']].map(([k, t]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === k), onclick: (e) => { tab = k; for (const x of e.currentTarget.parentNode.children) x.setAttribute('aria-selected', String(x === e.currentTarget)); $('.pane').scrollTop = 0; pane(); } }, t))), h('div', { class: 'pane' })),
    h('div', { class: 'time' }, h('div', { class: 'row', style: 'margin-bottom:.5rem' }, h('button', { type: 'button', class: 'btn sm', id: 'play', onclick: toggle }, 'Play'), h('span', { class: 'clock', id: 'at' }), h('span', { class: 'grow' }), B('Start clip here', () => mark('start'), 'sm'), B('End clip here', () => mark('end'), 'sm'), B('−', () => zoom(1.6), 'sm'), B('+', () => zoom(1 / 1.6), 'sm'), B('Fit', () => { win = [0, r.duration]; drawTime(); }, 'sm')), h('canvas', { id: 'line', 'aria-label': 'Timeline' }))));
  $('.time [class~=btn]:nth-last-child(3)').setAttribute('aria-label', 'Zoom out'); $('.time [class~=btn]:nth-last-child(2)').setAttribute('aria-label', 'Zoom in');
  if (r.missing) say('The original file has moved', `It was at ${r.path}`, B('Find it', act(async () => { await call('locate', cur); S = await call('state'); if (!rec().missing) await open(cur); }), 'go'));
  bindLine(); fit(); pane(); drawTime();
}
const toggle = () => { if (rec()?.missing) return; const c = clip(); if (media.paused) { if (media.ended) media.currentTime = 0; if (c && c.end - media.currentTime < 0.05 && media.currentTime - c.end < 0.05) media.currentTime = c.start; media.play().catch(() => {}); } else media.pause(); };
const clip = () => E?.clips.find((c) => c.id === sel);
const seek = (t) => { media.currentTime = Math.min(rec().duration, Math.max(0, t)); if (t < win[0] || t > win[1]) { const w = win[1] - win[0]; slide(t - w / 4, w); } drawTime(); };
const newId = () => crypto.randomUUID().slice(0, 8);
function mark(side) {
  const t = media.currentTime, d = rec().duration, c = clip();
  change(() => {
    if (c && side === 'start' && t < c.end - 0.2) c.start = t; else if (c && side === 'end' && t > c.start + 0.2) c.end = t;
    else { const n = { id: newId(), title: '', start: side === 'start' ? t : Math.max(0, t - 30), end: side === 'start' ? Math.min(d, t + 30) : t }; if (n.end - n.start < 0.2) return; E.clips.push(n); E.clips.sort((a, b) => a.start - b.start); sel = n.id; }
  });
}
function pane() {
  const p = $('.pane'); if (!p) return; const y = p.scrollTop, r = rec(), T = (v, on, l) => h('input', { value: clock(v), 'aria-label': l, onchange: (e) => { const s = secs(e.target.value); s == null ? (e.target.value = clock(v)) : on(s); } });
  p.replaceChildren(...{
    clips: () => {
      const min = h('input', { type: 'number', min: 3, value: 20 }), max = h('input', { type: 'number', min: 4, value: 60 });
      return [E.clips.length ? h('div', { class: 'stack' }, E.clips.map((c, n) => h('div', { class: `item ${c.id === sel ? 'on' : ''}`, onfocusin: () => { if (sel !== c.id) { sel = c.id; p.querySelectorAll('.item').forEach((x, k) => x.classList.toggle('on', E.clips[k]?.id === sel)); drawTime(); } } }, h('input', { value: c.title, placeholder: `Clip ${n + 1} title`, 'aria-label': `Clip ${n + 1} title`, oninput: (e) => change(() => { c.title = e.target.value; }, { quiet: true, group: `t${c.id}` }) }),
        h('div', { class: 'two' }, T(c.start, (s) => change(() => { c.start = Math.min(s, c.end - 0.2); }), 'Start'), T(c.end, (s) => change(() => { c.end = Math.max(c.start + 0.2, Math.min(s, r.duration)); }), 'End')), h('div', { class: 'row' }, h('span', { class: 'soft small grow' }, `${(c.end - c.start).toFixed(1)} seconds`), B('Play', () => { sel = c.id; seek(c.start); media.play(); pane(); }, 'sm'), B('Remove', () => change(() => { E.clips.splice(E.clips.indexOf(c), 1); if (sel === c.id) sel = null; }), 'sm bad'))))) : h('p', { class: 'soft' }, 'No clips yet. Drag across the timeline, or press I and O while it plays to set the start and end.'),
      r.hasAudio && h('div', { class: 'stack', style: 'margin-top:1.4rem' }, h('h2', {}, 'Find clips for me'), h('p', { class: 'soft small' }, 'Splits the recording where people pause.'), h('div', { class: 'two' }, F('Shortest (sec)', min), F('Longest (sec)', max)), B('Find clips', act(async () => { const l = await call('suggest', cur, { min: +min.value, max: +max.value }); if (!l.length) { toast('This recording is shorter than the shortest clip.'); return; } change(() => { E.clips.push(...l.map((x) => ({ id: newId(), title: '', start: x.start, end: x.end }))); E.clips.sort((a, b) => a.start - b.start); }); toast(`${l.length} ${l.length === 1 ? 'clip' : 'clips'} added`); })))];
    },
    captions: () => {
      const add = () => { const s = media.currentTime; change(() => { E.captions.push({ s, e: Math.min(r.duration, s + 2.5), t: 'New line' }); E.captions.sort((a, b) => a.s - b.s); }); };
      return [h('div', { class: 'row', style: 'margin-bottom:1rem' }, B('Add line here', add, 'sm'), B('Paste a script', pasteScript, 'sm'), B('Open SRT or VTT', act(async () => { flush(); if (await call('pickCaptions', cur)) { S = await call('state'); const l = rec().captions; change(() => { E.captions = structuredClone(l); }); } }), 'sm'), E.captions.length > 0 && B('Save as SRT', act(async () => { flush(); return call('saveSrt', cur, E.title); }, 'Saved'), 'sm'), E.captions.length > 0 && B('Clear', () => change(() => { E.captions = []; }), 'sm bad')),
        E.captions.length ? h('div', {}, E.captions.map((c) => h('div', { class: 'cap', 'data-s': c.s }, T(c.s, (s) => change(() => { c.s = Math.min(s, c.e - 0.1); }), 'Start'), T(c.e, (s) => change(() => { c.e = Math.max(s, c.s + 0.1); }), 'End'), h('input', { value: c.t, 'aria-label': 'Words', onfocus: () => { if (media.paused) seek(c.s + 0.01); }, oninput: (e) => change(() => { c.t = e.target.value; }, { quiet: true, group: `c${c.s}` }) }), h('button', { type: 'button', class: 'btn sm', 'aria-label': 'Remove line', onclick: () => change(() => { E.captions.splice(E.captions.indexOf(c), 1); }) }, '×')))) : h('p', { class: 'soft' }, 'No captions yet. Paste your script and OnPurpose spreads it over the parts where someone is talking, or open a caption file.')];
    },
    look: () => [h('div', { class: 'stack' }, F('Brand', Sel(E.brand, S.brands.map((b) => [b.id, b.name]), (v) => change(() => { E.brand = v; E.look = null; }))), h('p', { class: 'soft small' }, E.look ? 'This recording has its own look.' : `Using the look of ${brand().name}.`), E.look && h('div', { class: 'row' }, B('Use for the whole brand', act(async () => { await call('saveBrand', { id: brand().id, look: E.look }); S = await call('state'); change(() => { E.look = null; }); }, 'Brand updated'), 'sm'), B('Go back to brand look', () => change(() => { E.look = null; }), 'sm')), lookForm(look(), (k, v, q) => change(() => { E.look = { ...look(), [k]: v }; }, { quiet: q, group: q && k })))],
  }[tab]().filter(Boolean)); p.scrollTop = y;
}
function lookForm(c, set) {
  const s = (k, o) => Sel(String(c[k]), o, (v) => set(k, k === 'captionSize' ? +v : v)), col = (k) => h('input', { type: 'color', value: c[k], oninput: (e) => set(k, e.target.value, true) }), k = (l, x) => C(l, c[x], (v) => set(x, v));
  return h('div', { class: 'stack' }, h('div', { class: 'two' }, F('Empty space', s('fit', [['blur', 'Blurred backdrop'], ['pad', 'Solid colour'], ['crop', 'Crop to fill']])), F('Background', col('background')), F('Accent', col('accent'))), h('h2', {}, 'Captions'), k('Show captions', 'captions'), h('div', { class: 'two' }, F('Style', s('captionStyle', [['outline', 'Outline'], ['box', 'Dark box'], ['pop', 'Big and bold']])), F('Position', s('captionPos', [['bottom', 'Bottom'], ['middle', 'Middle'], ['top', 'Top']])), F('Size', s('captionSize', [['0.8', 'Small'], ['1', 'Medium'], ['1.3', 'Large']])), F('Colour', col('captionColor'))),
    h('h2', {}, 'Branding'), F('Headline', h('input', { value: c.headline, oninput: (e) => set('headline', e.target.value, true) }), 'Fixed words, or {title} for the clip’s title'), h('div', { class: 'two' }, F('Headline place', s('headlinePos', [['top', 'Top'], ['bottom', 'Bottom']])), F('Headline colour', col('headlineColor')), F('Logo corner', s('logoPos', [['tr', 'Top right'], ['tl', 'Top left'], ['br', 'Bottom right'], ['bl', 'Bottom left']]))), k('Show the logo', 'logo'), k('Progress bar', 'progress'), k('Even out the volume', 'loudness'));
}
function pasteScript() {
  const c = clip(), t = h('textarea', { rows: 9, required: true }); let only = !!c;
  const m = modal('Paste a script', h('form', { class: 'stack', onsubmit: act(async () => {
    const a = only ? c.start : 0, b = only ? c.end : rec().duration, lines = t.value.replace(/\s+/g, ' ').trim().split(/(?<=[.!?…])\s+/).flatMap((s) => { const w = s.split(' '), o = []; while (w.length) o.push(w.splice(0, 9).join(' ')); return o; }).filter(Boolean);
    // Spoken time only: quiet stretches get no words.
    const talk = []; for (let x = a; x < b; x += 0.05) if (!wave.length || wave[Math.floor(x * 20)] > 14) talk.push(x); if (talk.length < 5) for (let x = a; x < b; x += 0.05) talk.push(x);
    const all = lines.reduce((n, l) => n + l.length + 4, 0); let n = 0;
    const made = lines.map((l) => { const s = talk[Math.floor(n / all * (talk.length - 1))]; n += l.length + 4; return { s, e: talk[Math.floor(n / all * (talk.length - 1))], t: l }; }).filter((x) => x.e > x.s);
    change(() => { E.captions = [...E.captions.filter((x) => x.e <= a || x.s >= b), ...made].sort((x, y) => x.s - y.s); }); m.close();
  }, 'Added. Play it through and adjust any line that is early or late.') }, F('Words', t, 'The timing is an estimate, based on where the sound is.'), c && C('Only for the selected clip', true, (v) => { only = v; }), h('div', {}, h('button', { class: 'btn go' }, 'Add captions'))));
}

// ---------- preview: draws what the finished video will look like
const ASPECT = { tall: [1080, 1920], portrait: [1080, 1350], square: [1080, 1080], wide: [1920, 1080] }, small = document.createElement('canvas'); small.width = 48; small.height = 48;
function fit() { const c = $('#pic'); if (!c) return; [c.width, c.height] = ASPECT[shape].map((n) => n / 2); draw(); }
const RATIO = 0.826; // a subtitle size covers the whole line; canvas wants the letters
function words(g, text, w, size, max) { g.font = `700 ${size * RATIO}px Caption, sans-serif`; const out = []; let l = ''; for (const x of text.split(' ')) { const t = l ? `${l} ${x}` : x; if (l && g.measureText(t).width > max) { out.push(l); l = x; } else l = t; } if (l) out.push(l); return out; }
function label(g, text, W, H, size, color, back, box, pos, my) {
  const ls = words(g, text, W, size, W * 0.86), total = ls.length * size; let y = pos === 'top' ? my : pos === 'middle' ? (H - total) / 2 : H - my - total; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  for (const l of ls) { const m = y + size / 2; if (box) { const w = g.measureText(l).width, p = size * 0.28; g.fillStyle = back; g.fillRect((W - w) / 2 - p, y - p, w + 2 * p, size + 2 * p); } else { g.lineWidth = size * 0.18; g.strokeStyle = back; g.strokeText(l, W / 2, m); } g.fillStyle = color; g.fillText(l, W / 2, m); y += size; }
}
function draw() {
  const c = $('#pic'); if (!c || !E) return; const g = c.getContext('2d'), W = c.width, H = c.height, k = look(), r = rec(), t = media.currentTime, ci = clip(), inside = ci && t >= ci.start - 0.05 && t <= ci.end + 0.05, a = inside ? ci.start : 0, b = inside ? ci.end : r.duration;
  g.fillStyle = k.background; g.fillRect(0, 0, W, H);
  if (r.kind === 'video' && media.videoWidth && media.readyState >= 2) {
    const vw = media.videoWidth, vh = media.videoHeight, put = (x, s, y = g) => y.drawImage(media, (x.width - vw * s) / 2, (x.height - vh * s) / 2, vw * s, vh * s);
    if (k.fit === 'crop') put(c, Math.max(W / vw, H / vh));
    else { if (k.fit === 'blur') { const s = Math.max(W / vw, H / vh), sg = small.getContext('2d'); sg.drawImage(media, (vw - W / s) / 2, (vh - H / s) / 2, W / s, H / s, 0, 0, 48, 48); g.imageSmoothingQuality = 'high'; g.filter = 'blur(10px)'; g.drawImage(small, -20, -20, W + 40, H + 40); g.filter = 'none'; g.fillStyle = '#00000014'; g.fillRect(0, 0, W, H); } put(c, Math.min(W / vw, H / vh)); }
  } else if (r.kind === 'audio') {
    const art = images.thumb?.naturalWidth ? images.thumb : null, s = Math.min(W, H) * 0.46; if (art) { const z = Math.min(art.naturalWidth, art.naturalHeight); g.drawImage(art, (art.naturalWidth - z) / 2, (art.naturalHeight - z) / 2, z, z, (W - s) / 2, H * 0.4 - s / 2, s, s); }
    g.fillStyle = k.accent; const mid = art ? H * 0.69 : H * 0.44; for (let i = 0; i < 60; i++) { const v = Math.sqrt((wave[Math.floor(t * 20) + i - 30] || 0) / 255) * H * 0.08 + 1; g.fillRect(W * 0.08 + i * W * 0.014, mid - v, W * 0.009, v * 2); }
  }
  const base = Math.min(W, H), size = base * 0.062 * k.captionSize;
  if (k.captions && E.captions.length) { const near = E.captions.filter((x) => x.s <= t && x.e > t), p = phrases(near, k.captionStyle === 'pop' ? 3 : 7).find((x) => t >= x.s && t < x.e); if (p) label(g, k.captionStyle === 'pop' ? p.t.toUpperCase() : p.t, W, H, k.captionStyle === 'pop' ? size * 1.25 : size, k.captionStyle === 'pop' ? k.accent : k.captionColor, k.captionStyle === 'box' ? '#101010cf' : '#101010', k.captionStyle === 'box', k.captionPos, H * 0.14); }
  const head = k.headline.replaceAll('{title}', (inside && ci.title) || E.title).trim(); if (head) label(g, head, W, H, base * 0.066, k.headlineColor, k.accent, true, k.headlinePos, H * 0.07);
  if (k.progress) { g.fillStyle = k.accent; const y = Math.max(4, H * 0.008); g.fillRect(0, H - y, W * Math.max(0, Math.min(1, (t - a) / (b - a))), y); }
  const br = brand(); if (k.logo && br.logo) { const key = `${br.id}${br.logo}`; images[key] ||= img(`desk://media/logo/${br.id}?${br.logo}`); const l = images[key]; if (l.naturalWidth) { const w = W * 0.15, hh = w * l.naturalHeight / l.naturalWidth, m = W * 0.045; g.drawImage(l, k.logoPos[1] === 'l' ? m : W - w - m, k.logoPos[0] === 't' ? m : H - hh - m, w, hh); } }
}

// ---------- timeline
const slide = (a, w) => { const d = rec().duration; w = Math.min(d, Math.max(1, w)); a = Math.max(0, Math.min(d - w, a)); win = [a, a + w]; };
function zoom(f, at = media.currentTime) { const w = win[1] - win[0], q = Math.min(1, Math.max(0, (at - win[0]) / w)); slide(at - q * w * f, w * f); drawTime(); }
function drawTime() {
  const c = $('#line'); if (!c || !E) return; const q = devicePixelRatio, W = c.clientWidth, H = 96; if (c.width !== Math.round(W * q)) { c.width = Math.round(W * q); c.height = H * q; } const g = c.getContext('2d'), css = getComputedStyle(document.body), v = (n) => css.getPropertyValue(n).trim(); g.setTransform(q, 0, 0, q, 0, 0); g.clearRect(0, 0, W, H);
  const X = (t) => (t - win[0]) / (win[1] - win[0]) * W, span = win[1] - win[0];
  const gap = [0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600, 1800, 3600].find((x) => x / span * W > 70) || 7200; g.fillStyle = v('--soft'); g.font = '11px Instrument'; for (let t = Math.ceil(win[0] / gap) * gap; t < win[1]; t += gap) { g.fillRect(X(t), 0, 1, 5); g.fillText(clock(t).replace(gap >= 1 ? /\.\d$/ : /$^/, ''), X(t) + 3, 11); }
  E.clips.forEach((k, i) => { const a = X(k.start), b = X(k.end); if (b < 0 || a > W) return; const on = k.id === sel; g.globalAlpha = on ? 0.34 : 0.17; g.fillStyle = COL[i % 6]; g.fillRect(a, 18, b - a, H - 18); g.globalAlpha = 1; g.fillRect(a, 18, on ? 5 : 2, H - 18); g.fillRect(b - (on ? 5 : 2), 18, on ? 5 : 2, H - 18); });
  g.fillStyle = v('--ink'); g.globalAlpha = 0.65; for (let x = 0; x < W; x += 3) { const a = Math.floor((win[0] + x / W * span) * 20), b = Math.max(a + 1, Math.floor((win[0] + (x + 3) / W * span) * 20)); let m = 0; for (let i = a; i < b && i < wave.length; i++) if (wave[i] > m) m = wave[i]; const y = Math.max(1, m / 255 * 34); g.fillRect(x, 58 - y, 2, y * 2); } g.globalAlpha = 1;
  const p = X(media.currentTime); g.fillStyle = v('--signal'); g.fillRect(p - 1, 0, 2, H); g.beginPath(); g.arc(p, 6, 5, 0, 7); g.fill();
  const at = $('#at'); if (at) at.textContent = `${clock(media.currentTime)} / ${clock(rec().duration)}`;
}
function bindLine() {
  const c = $('#line'); let d = null; const T = (e) => win[0] + (e.clientX - c.getBoundingClientRect().left) / c.clientWidth * (win[1] - win[0]), near = (e) => { const px = c.clientWidth / (win[1] - win[0]), t = T(e), k = clip(); if (k) for (const s of ['start', 'end']) if (Math.abs(k[s] - t) * px < 8) return s; return null; };
  c.onpointerdown = (e) => { c.setPointerCapture(e.pointerId); const t = T(e), s = near(e); d = { x: e.clientX, t, side: s, was: snap() }; if (!s) { const hit = E.clips.find((k) => t >= k.start && t <= k.end); if (hit && hit.id !== sel) { sel = hit.id; pane(); } seek(t); } };
  c.onpointermove = (e) => { if (!d) { c.style.cursor = near(e) ? 'ew-resize' : ''; return; } const t = Math.max(0, Math.min(rec().duration, T(e)));
    if (!d.side && Math.abs(e.clientX - d.x) > 6) { const n = { id: newId(), title: '', start: Math.min(d.t, t), end: Math.max(d.t, t) }; E.clips.push(n); sel = n.id; d.side = t > d.t ? 'end' : 'start'; }
    if (d.side) { const k = clip(); if (d.side === 'start') k.start = Math.min(t, k.end - 0.2); else k.end = Math.max(t, k.start + 0.2); k.start = Math.max(0, k.start); seek(k[d.side]); } };
  c.onpointerup = c.onpointercancel = () => { if (d?.side && snap() !== d.was) { E.clips.sort((a, b) => a.start - b.start); undo.push(d.was); redo = []; change.last = null; later(); pane(); } d = null; };
  c.onwheel = (e) => { e.preventDefault(); if (e.ctrlKey || e.metaKey) zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, T(e)); else { const w = win[1] - win[0]; slide(win[0] + (e.deltaX || e.deltaY) / c.clientWidth * w, w); drawTime(); } };
}
let lastT = -1;
(function loop() { if (view === 'edit' && E && $('#pic')) { const t = media.currentTime, c = clip(); if (!media.paused && c && lastT < c.end && t >= c.end && t - c.end < 0.4) { media.pause(); media.currentTime = c.end; } if (t !== lastT || !media.paused) { if (!media.paused && t > win[1]) slide(t, win[1] - win[0]); draw(); drawTime(); if (tab === 'captions') { const i = E.captions.findIndex((x) => t >= x.s && t < x.e); document.querySelectorAll('.cap').forEach((x, n) => x.classList.toggle('on', n === i)); } lastT = t; } } requestAnimationFrame(loop); })();
for (const e of ['play', 'pause']) media.addEventListener(e, () => { const b = $('#play'); if (b) b.textContent = media.paused ? 'Play' : 'Pause'; });
for (const e of ['seeked', 'loadeddata']) media.addEventListener(e, () => { draw(); drawTime(); });
addEventListener('resize', drawTime);

// ---------- making and finished videos
function makeDialog() {
  if (view !== 'edit' || !rec() || $('dialog')) return; flush(); media.pause();
  const r = rec(), was = new Set(JSON.parse(localStorage.places || '["tiktok","shorts","reels"]')), parts = new Set(E.clips.map((c) => c.id)), sum = h('p', { class: 'soft', 'aria-live': 'polite' }), chosen = () => S.places.filter((p) => was.has(p.id) && (p.shape !== 'sound' || r.hasAudio));
  const count = () => { const n = (E.clips.length ? parts.size : 1) * new Set(chosen().map((p) => p.shape)).size; sum.textContent = n ? `This makes ${n} ${n === 1 ? 'file' : 'files'}. Places that want the same shape share a file.` : 'Pick at least one clip and one place.'; }; count();
  const m = modal('Make videos', h('form', { class: 'stack', onsubmit: act(async () => { if (E.clips.length && !parts.size) throw new Error('Pick at least one clip.'); await call('edit', cur, E); await call('make', cur, { clipIds: [...parts], places: [...was] }); localStorage.places = JSON.stringify([...was]); m.close(); S = await call('state'); go('made'); }) },
    E.clips.length ? h('div', {}, h('h2', {}, 'Clips'), E.clips.map((c, n) => C(`${c.title || `Clip ${n + 1}`} (${(c.end - c.start).toFixed(0)} sec)`, true, (v) => { v ? parts.add(c.id) : parts.delete(c.id); count(); }))) : h('p', {}, 'You have no clips, so the whole recording is used.'),
    h('div', { class: 'places' }, h('h2', {}, 'Where is it going?'), Object.entries(S.shapes).map(([k, s], i) => h('div', { class: 'line', style: `--c:${COL[i]}` }, h('strong', {}, s.name), h('div', { class: 'row' }, S.places.filter((p) => p.shape === k).map((p) => C(p.name, was.has(p.id), (v) => { v ? was.add(p.id) : was.delete(p.id); count(); })))))), sum, h('div', {}, h('button', { class: 'btn go' }, 'Make videos'))));
}
function made() {
  const st = { waiting: 'Waiting', done: 'Ready', failed: 'Failed', stopped: 'Stopped' }, list = [...S.jobs].reverse();
  show(h('div', { class: 'page' }, h('div', { class: 'bar' }, h('h1', {}, 'Finished videos'), h('div', { class: 'row' }, B('Open folder', act(() => call('openFolder'))), list.some((j) => st[j.status] && j.status !== 'waiting') && B('Clear list', act(() => call('clearJobs'))))), h('p', { class: 'soft small', style: 'margin-bottom:1rem' }, `Saved in ${S.folder} `, h('button', { type: 'button', class: 'btn sm', onclick: act(() => call('pickFolder')) }, 'Change')),
    list.length ? h('ul', { class: 'list' }, list.map((j) => h('li', {}, h('div', { class: 'grow' }, h('b', {}, `${j.title} – ${S.shapes[j.shape].name}`), j.status === 'making' ? h('progress', { 'data-job': j.id, value: j.progress, max: 1, 'aria-label': 'Progress' }) : h('span', { class: j.error ? 'err small' : 'soft small' }, j.error || st[j.status]), j.status === 'done' && h('div', { class: 'row', style: 'margin-top:.5rem' }, j.places.map((p) => S.places.find((x) => x.id === p)).filter((p) => p.url).map((p) => B(`Post on ${p.name}`, act(() => call('openPlace', p.id, j.id), 'Drag the file from the folder into the page'), 'sm')))),
      h('div', { class: 'row' }, ['waiting', 'making'].includes(j.status) && B('Stop', act(() => call('stop', j.id)), 'sm'), j.status === 'done' && [B('Show file', act(() => call('showJob', j.id)), 'sm'), S.accounts.length > 0 && B('Send from here', () => sendDialog(j), 'sm')])))) : h('p', { class: 'soft' }, 'Videos you make show up here. Clearing this list never deletes files.')));
}
function sendDialog(j) {
  const x = S.items.find((i) => i.id === j.itemId), t = h('textarea', { rows: 5, value: [j.title, x?.text].filter(Boolean).join('\n\n') }), on = new Set(); const done = new Set();
  const m = modal('Send now', h('form', { class: 'stack', onsubmit: act(async () => { if (!on.size) throw new Error('Pick at least one account.'); const bad = []; for (const a of on) { if (done.has(a)) continue; try { await call('post', a, j.id, t.value); done.add(a); } catch (e) { bad.push(`${S.accounts.find((y) => y.id === a).name}: ${e.message}`); } } if (bad.length) throw new Error(bad.join(' ')); m.close(); }, 'Posted') }, F('Words', t), h('div', {}, S.accounts.map((a) => { const p = S.platforms.find((y) => y.id === a.platform); return C(`${a.name} (${p.name}${p.maxMb ? `, up to ${p.maxMb} MB` : ''})`, false, (v) => (v ? on.add(a.id) : on.delete(a.id))); })), h('div', {}, h('button', { class: 'btn go' }, 'Post now'))));
}

// ---------- brands, posting, link pages
function brands() {
  show(h('div', { class: 'page' }, h('div', { class: 'bar' }, h('h1', {}, 'Brands'), B('New brand', () => brandDialog({}), 'go')), h('p', { class: 'soft', style: 'margin-bottom:1rem' }, 'Make one for each show or client. A brand sets the logo, colours and captions, and gets its own folder.'),
    h('ul', { class: 'list' }, S.brands.map((b) => h('li', {}, b.logo ? h('img', { src: `desk://media/logo/${b.id}?${b.logo}`, alt: '', style: 'width:44px;height:44px;object-fit:contain' }) : h('span', { style: `width:44px;height:44px;border-radius:8px;background:${b.look.accent}` }), h('b', { class: 'grow' }, b.name), B(b.logo ? 'Change logo' : 'Add logo', act(() => call('pickLogo', b.id)), 'sm'), b.logo && B('Remove logo', act(() => call('dropLogo', b.id)), 'sm'), B('Edit look', () => brandDialog(b), 'sm'), S.brands.length > 1 && B('Delete', () => sure(`Delete ${b.name}?`, 'Recordings that use it move to your first brand. Finished videos stay.', 'Delete', () => call('removeBrand', b.id)), 'sm bad'))))));
}
function brandDialog(b) { const n = h('input', { value: b.name || '', required: true }), l = structuredClone(b.look || S.brands[0].look), box = h('div'), re = () => box.replaceChildren(lookForm(l, (k, v, q) => { l[k] = v; if (!q) re(); })); re(); const m = modal(b.id ? 'Edit brand' : 'New brand', h('form', { class: 'stack', onsubmit: act(async () => { await call('saveBrand', { id: b.id, name: n.value, look: l }); m.close(); }, 'Brand saved') }, F('Name', n), box, h('div', {}, h('button', { class: 'btn go' }, 'Save brand')))); }
function posting() {
  const add = (p) => { const i = p.fields.map((f) => [f, h('input', { type: f.secret ? 'password' : 'text', placeholder: f.placeholder, required: !f.optional, autocomplete: 'off' })]); const m = modal(`Connect ${p.name}`, h('form', { class: 'stack', onsubmit: act(async () => { await call('connect', p.id, Object.fromEntries(i.map(([f, x]) => [f.key, x.value]))); m.close(); }, 'Connected') }, h('p', { class: 'soft' }, p.note), i.map(([f, x]) => F(f.label, x)), h('div', {}, h('button', { class: 'btn go' }, 'Connect')))); };
  show(h('div', { class: 'page stack' }, h('h1', {}, 'Posting'), h('p', { class: 'soft' }, 'Connect these to post straight from the app. For TikTok, YouTube, Instagram and the rest, OnPurpose opens the site and shows you the finished file to drop in.'),
    h('ul', { class: 'list' }, S.accounts.map((a) => h('li', {}, h('b', { class: 'grow' }, a.name), h('span', { class: 'soft' }, S.platforms.find((p) => p.id === a.platform).name), B('Disconnect', () => sure(`Disconnect ${a.name}?`, 'Its key is deleted from this laptop. Posts stay online.', 'Disconnect', () => call('disconnect', a.id)), 'sm')))), h('div', { class: 'row' }, S.platforms.map((p) => B(`Connect ${p.name}`, () => add(p)))),
    S.sent.length > 0 && h('div', { style: 'margin-top:1.5rem' }, h('div', { class: 'bar' }, h('h2', {}, 'Sent from here'), B('Update numbers', act(async () => { const p = await call('results'); if (p.length) throw new Error(p.join(' ')); }, 'Up to date'), 'sm')), h('ul', { class: 'list' }, S.sent.map((s) => h('li', {}, h('div', { class: 'grow' }, h('b', {}, s.title), h('span', { class: 'soft small' }, `${s.account}, ${new Date(s.at).toLocaleString()}`)), s.likes != null && h('span', {}, `${s.likes} likes, ${s.replies ?? 0} replies`), s.url && B('Open', act(() => call('openSent', s.id)), 'sm')))))));
}
function pages() {
  const ed = (p) => { const c = structuredClone(p.id ? p : { title: '', about: '', color: '#14211b', links: [{ label: '', url: '' }] }), box = h('div', { class: 'stack' }), re = () => box.replaceChildren(...c.links.map((l, i) => h('div', { class: 'row' }, h('div', { class: 'grow' }, h('input', { value: l.label, placeholder: 'Text', 'aria-label': 'Text', oninput: (e) => { l.label = e.target.value; } })), h('div', { class: 'grow' }, h('input', { value: l.url, placeholder: 'https://', 'aria-label': 'Address', oninput: (e) => { l.url = e.target.value; } })), B('×', () => { c.links.splice(i, 1); re(); }, 'sm')))); re();
    const m = modal(p.id ? 'Edit page' : 'New link page', h('form', { class: 'stack', onsubmit: act(async () => { await call('savePage', c); m.close(); }, 'Page saved') }, h('div', { class: 'two' }, F('Title', h('input', { value: c.title, required: true, oninput: (e) => { c.title = e.target.value; } })), F('Colour', h('input', { type: 'color', value: c.color, oninput: (e) => { c.color = e.target.value; } }))), F('About', h('textarea', { rows: 2, value: c.about, oninput: (e) => { c.about = e.target.value; } })), h('h2', {}, 'Links'), box, h('div', { class: 'row' }, B('Add link', () => { c.links.push({ label: '', url: '' }); re(); }), h('button', { class: 'btn go' }, 'Save page')))); };
  show(h('div', { class: 'page' }, h('div', { class: 'bar' }, h('h1', {}, 'Link pages'), B('New page', () => ed({}), 'go')), h('p', { class: 'soft', style: 'margin-bottom:1rem' }, 'One page with all your links, for your profile. Save it as a web page, then put it online with any host. GitHub Pages is free.'), S.pages.length ? h('ul', { class: 'list' }, S.pages.map((p) => h('li', {}, h('div', { class: 'grow' }, h('b', {}, p.title), h('span', { class: 'soft small' }, `${p.links.length} ${p.links.length === 1 ? 'link' : 'links'}`)), B('Edit', () => ed(p), 'sm'), B('Save as web page', act(() => call('savePageFile', p.id), 'Saved'), 'sm'), B('Delete', () => sure('Delete this page?', 'Copies you already put online stay there.', 'Delete', () => call('removePage', p.id)), 'sm bad')))) : null));
}

// ---------- wiring
window.desk.onChange(async () => { S = await call('state'); if (view === 'edit' && rec() && $('.ed')) side(); else paint(); });
window.desk.onProgress((i, p) => { const b = $(`[data-job="${i}"]`); if (b) b.value = p; });
window.desk.onMenu((w) => (w === 'add' ? addFiles() : makeDialog()));
let depth = 0;
addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { depth++; document.body.classList.add('drop'); } }); addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; document.body.classList.remove('drop'); } });
addEventListener('dragover', (e) => e.preventDefault()); addEventListener('drop', (e) => { e.preventDefault(); depth = 0; document.body.classList.remove('drop'); if (e.dataTransfer.files.length) act(async () => added(await window.desk.drop(e.dataTransfer.files)))(); });
addEventListener('keydown', (e) => {
  if (view !== 'edit' || !E || $('dialog') || e.target.closest('input,textarea,select')) return; const k = e.key.toLowerCase(), cmd = e.ctrlKey || e.metaKey;
  if (cmd && k === 'z') { e.preventDefault(); e.shiftKey ? step(redo, undo) : step(undo, redo); } else if (cmd && k === 'y') { e.preventDefault(); step(redo, undo); } else if (cmd || e.altKey) return;
  else if (k === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); toggle(); } else if (k === 'i') mark('start'); else if (k === 'o') mark('end'); else if (k === 'arrowleft' || k === 'arrowright') { e.preventDefault(); seek(media.currentTime + (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 5 : 0.1)); }
});
addEventListener('beforeunload', flush);
await document.fonts.load('700 20px Caption');
S = await call('state'); paint();
