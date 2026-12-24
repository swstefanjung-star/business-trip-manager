const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronArchive', {
  isElectron: true,
  getArchiveDir: () => ipcRenderer.invoke('archive:getDir'),
  pickArchiveDir: () => ipcRenderer.invoke('archive:pickDir'),
  saveArchiveZip: (fileName, bytes) => ipcRenderer.invoke('archive:saveZip', fileName, bytes),
  listArchiveFiles: () => ipcRenderer.invoke('archive:listFiles'),
  readArchiveZip: (fullPath) => ipcRenderer.invoke('archive:readZip', fullPath),
  reloadLatestApp: () => ipcRenderer.invoke('app:reloadLatest'),
});
