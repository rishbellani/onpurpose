const { contextBridge, ipcRenderer, webUtils } = require('electron');
const on = (name, fn) => { const f = (_, ...a) => fn(...a); ipcRenderer.on(name, f); return () => ipcRenderer.off(name, f); };
contextBridge.exposeInMainWorld('desk', {
  call: async (name, ...args) => { const r = await ipcRenderer.invoke('call', name, args); if (r.error) throw new Error(r.error); return r.value; },
  drop: async (files) => { const r = await ipcRenderer.invoke('call', 'add', [[...files].map((f) => webUtils.getPathForFile(f)).filter(Boolean)]); if (r.error) throw new Error(r.error); return r.value; },
  onChange: (fn) => on('change', fn), onProgress: (fn) => on('progress', fn), onMenu: (fn) => on('menu', fn),
});
