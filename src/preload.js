const { contextBridge, ipcRenderer } = require('electron');
const call = (name) => (arg) => ipcRenderer.invoke(name, arg);
contextBridge.exposeInMainWorld('launcher', {
  init: call('init'),
  login: call('login'),
  logout: call('logout'),
  play: call('play'),
  repair: call('repair'),
  saveSettings: call('settings'),
  setLanguage: call('language'),
  openLink: call('link'),
  openPage: call('page-open'),
  closePage: call('page-close'),
  pageBounds: call('page-bounds'),
  pageSnapshot: call('page-snapshot'),
  coverPage: call('page-cover'),
  openFolder: call('folder'),
  openLog: call('log'),
  installUpdate: call('update'),
  minimize: call('minimize'),
  close: call('close'),
  on: (event, fn) => {
    if (['state', 'status', 'account', 'update', 'page'].includes(event)) ipcRenderer.on(event, (_e, data) => fn(data));
  },
});
