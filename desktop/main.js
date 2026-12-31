import { app, BrowserWindow, Menu, dialog, ipcMain, protocol, safeStorage, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

const here = import.meta.dirname, out = (p) => p.replace('app.asar', 'app.asar.unpacked');
if (process.env.ONPURPOSE_DATA) app.setPath('userData', process.env.ONPURPOSE_DATA);
process.env.DATA_DIR = path.join(app.getPath('userData'), 'OnPurpose');
process.env.FFMPEG_PATH = out((await import('ffmpeg-static')).default);
process.env.FFPROBE_PATH = out((await import('@ffprobe-installer/ffprobe')).default.path);
// Nothing goes online unless the person posts something: no dictionary or component downloads.
app.commandLine.appendSwitch('disable-component-update'); app.commandLine.appendSwitch('disable-background-networking');
protocol.registerSchemesAsPrivileged([{ scheme: 'desk', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
if (!app.requestSingleInstanceLock()) app.quit();

const work = await import('./work.js');
const { PLACES } = await import('./places.js');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.flac': 'audio/flac', '.ogg': 'audio/ogg' };
const CSP = "default-src 'none'; script-src desk://app; style-src desk://app 'unsafe-inline'; font-src desk://app; img-src desk: data:; media-src desk:; connect-src desk://app; base-uri 'none'; form-action 'none'";
let win;

function serve(req) {
  const u = new URL(req.url);
  let file;
  if (u.host === 'app') {
    file = path.join(here, 'ui', path.normalize(decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)));
    if (!file.startsWith(path.join(here, 'ui') + path.sep)) return new Response(null, { status: 404 });
    try { return new Response(fs.readFileSync(file), { headers: { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'content-security-policy': CSP } }); } catch { return new Response(null, { status: 404 }); }
  }
  // Only files the library already knows can be read, by id and never by path.
  const [, kind, id] = u.pathname.split('/');
  if (u.host !== 'media' || !Object.hasOwn(work.files, kind) || !/^[\w-]+$/.test(id)) return new Response(null, { status: 404 });
  let size; try { file = work.files[kind](id); size = fs.statSync(file).size; } catch { return new Response(null, { status: 404 }); }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || ''), headers = { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'accept-ranges': 'bytes' };
  let s = 0, e = size - 1;
  if (m && (m[1] || m[2])) { if (m[1]) { s = +m[1]; if (m[2]) e = Math.min(e, +m[2]); } else s = Math.max(0, size - m[2]); if (s > e) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } }); headers['content-range'] = `bytes ${s}-${e}/${size}`; }
  headers['content-length'] = String(e - s + 1);
  return new Response(Readable.toWeb(fs.createReadStream(file, { start: s, end: e })), { status: headers['content-range'] ? 206 : 200, headers });
}

const pick = async (o) => { const r = await dialog.showOpenDialog(win, o); return r.canceled ? null : r.filePaths; };
const MEDIA = [{ name: 'Video and sound', extensions: ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg'] }];
const calls = {
  state: work.state, add: work.add, edit: work.edit, remove: work.remove, wave: work.wave, view: work.view, suggest: work.suggest,
  saveBrand: work.saveBrand, removeBrand: work.removeBrand, make: work.make, stop: work.stop, clearJobs: work.clearJobs,
  connect: work.connect, disconnect: work.disconnect, post: work.post, results: work.results, savePage: work.savePage, removePage: work.removePage,
  async pickFiles() { const p = await pick({ properties: ['openFile', 'multiSelections'], filters: MEDIA }); return p ? work.add(p) : { added: [], problems: [] }; },
  async locate(id) { const p = await pick({ properties: ['openFile'], filters: MEDIA }); if (p) await work.relocate(id, p[0]); },
  async pickCaptions(id) { const p = await pick({ properties: ['openFile'], filters: [{ name: 'Captions', extensions: ['srt', 'vtt'] }] }); if (p) work.readCaptions(id, p[0]); return !!p; },
  async pickLogo(id) { const p = await pick({ properties: ['openFile'], filters: [{ name: 'Picture', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] }); if (p) await work.setLogo(id, p[0]); },
  dropLogo: (id) => work.setLogo(id, null),
  async pickFolder() { const p = await pick({ properties: ['openDirectory', 'createDirectory'] }); if (p) work.setFolder(p[0]); },
  async saveSrt(id, name) { const r = await dialog.showSaveDialog(win, { defaultPath: `${String(name).replace(/[\\/:*?"<>|]/g, ' ')}.srt` }); if (!r.canceled) fs.writeFileSync(r.filePath, work.srt(id)); return !r.canceled; },
  async savePageFile(id) { const r = await dialog.showSaveDialog(win, { defaultPath: 'index.html' }); if (!r.canceled) { fs.writeFileSync(r.filePath, work.pageHtml(id)); shell.showItemInFolder(r.filePath); } return !r.canceled; },
  showJob: (id) => shell.showItemInFolder(work.jobFile(id)),
  async openFolder() { fs.mkdirSync(work.folder(), { recursive: true }); await shell.openPath(work.folder()); },
  // Opens the platform and shows the finished file beside it, ready to drag in.
  async openPlace(place, job) { const p = PLACES.find((x) => x.id === place); if (job) shell.showItemInFolder(work.jobFile(job)); if (p?.url) await shell.openExternal(p.url); },
  async openSent(id) { const s = work.state().sent.find((x) => x.id === id); if (s?.url?.startsWith('https://')) await shell.openExternal(s.url); },
};
ipcMain.handle('call', async (e, name, args) => {
  if (e.senderFrame?.url && new URL(e.senderFrame.url).origin !== 'desk://app' && !e.senderFrame.url.startsWith('desk://app/')) return { error: 'Not allowed.' };
  if (!Object.hasOwn(calls, name)) return { error: 'Unknown action.' };
  try { return { value: await calls[name](...args) }; } catch (x) { return { error: x.message || 'Something went wrong.' }; }
});

function menu() {
  const mac = process.platform === 'darwin', send = (label, accelerator, what) => ({ label, accelerator, click: () => win?.webContents.send('menu', what) });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [send('Add recordings…', 'CmdOrCtrl+O', 'add'), send('Make videos…', 'CmdOrCtrl+E', 'make'), { type: 'separator' }, { label: 'Open video folder', click: () => calls.openFolder() }, { type: 'separator' }, { role: mac ? 'close' : 'quit' }] },
    { role: 'editMenu' }, { label: 'View', submenu: [{ role: 'togglefullscreen' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }])] }, { role: 'windowMenu' },
  ]));
}
async function openWindow() {
  win = new BrowserWindow({ width: 1320, height: 860, minWidth: 980, minHeight: 640, title: 'OnPurpose', backgroundColor: '#0f1713', show: false, icon: path.join(here, 'assets/icon.png'), webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', (e) => { if (work.busy() && dialog.showMessageBoxSync(win, { type: 'question', message: 'Videos are still being made.', detail: 'If you quit now, the unfinished ones are lost.', buttons: ['Keep working', 'Quit anyway'], defaultId: 0, cancelId: 0 }) === 0) e.preventDefault(); });
  win.on('closed', () => { win = null; });
  await win.loadURL('desk://app/');
}
// Not awaited: Electron only becomes ready once this file has finished loading.
app.whenReady().then(async () => {
  protocol.handle('desk', serve);
  session.defaultSession.setSpellCheckerEnabled(false);
  if (process.platform !== 'darwin') session.defaultSession.setSpellCheckerLanguages([]);
  // The window itself never needs the internet, so anything it or Chromium tries is refused.
  // Posting is done by work.js, outside the window.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_, done) => done({ cancel: true }));
  await session.defaultSession.setProxy({ mode: 'fixed_servers', proxyRules: 'http=127.0.0.1:9;https=127.0.0.1:9' });
  session.defaultSession.setPermissionRequestHandler((_, __, done) => done(false));
  const { encrypt, decrypt } = await import('./engine/util.js');
  work.setup({ outDir: path.join(app.getPath('videos'), 'OnPurpose'), font: out(path.join(here, 'assets/caption-font.otf')), vault: {
    // The keychain is only touched once someone connects an account. Without one, a key file is used.
    seal: (o) => (safeStorage.isEncryptionAvailable() ? `k:${safeStorage.encryptString(JSON.stringify(o)).toString('base64')}` : `f:${encrypt(o)}`),
    open: (s) => (s.startsWith('k:') ? JSON.parse(safeStorage.decryptString(Buffer.from(s.slice(2), 'base64'))) : decrypt(s.slice(2))),
  } });
  let due;
  work.events.on('change', () => { clearTimeout(due); due = setTimeout(() => win?.webContents.send('change'), 40); });
  work.events.on('progress', (id, p) => win?.webContents.send('progress', id, p));
  menu();
  await openWindow();
}).catch((e) => { dialog.showErrorBox('OnPurpose could not start', e.message); app.quit(); });
app.on('second-instance', () => { if (win?.isMinimized()) win.restore(); win?.focus(); });
app.on('activate', () => { if (!win) openWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
