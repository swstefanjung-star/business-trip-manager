const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const CONFIG_FILE = path.join(app.getPath('userData'), 'archive-settings.json');

function getArchiveDir() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
      if (cfg.archiveDir && fs.existsSync(cfg.archiveDir)) return cfg.archiveDir;
    }
  } catch {
    // fallback to default
  }
  const fallback = path.join(app.getPath('documents'), 'TripFlow_Archives');
  if (!fs.existsSync(fallback)) fs.mkdirSync(fallback, { recursive: true });
  return fallback;
}

function setArchiveDir(dir) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ archiveDir: dir }, null, 2), 'utf-8');
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 960,
    minHeight: 680,
    autoHideMenuBar: true,
    title: 'TripFlow — 출장관리앱 (PC)',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // 외부 지도/웹 링크는 Windows 기본 브라우저에서 열기
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('tel:') || url.startsWith('sms:')) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  ipcMain.handle('archive:getDir', () => getArchiveDir());

  ipcMain.handle('archive:pickDir', async () => {
    const res = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] });
    if (res.canceled || !res.filePaths[0]) return null;
    setArchiveDir(res.filePaths[0]);
    return res.filePaths[0];
  });

  ipcMain.handle('archive:saveZip', async (_ev, fileName, bytes) => {
    try {
      const dir = getArchiveDir();
      const safeName = path.basename(fileName);
      const target = path.join(dir, safeName);
      fs.writeFileSync(target, Buffer.from(bytes));
      return { ok: true, savedPath: target };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('archive:listFiles', async () => {
    const dir = getArchiveDir();
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith('.zip'))
      .map((name) => {
        const fullPath = path.join(dir, name);
        const stat = fs.statSync(fullPath);
        return {
          name,
          fullPath,
          size: stat.size,
          modifiedAt: stat.mtime.toISOString(),
        };
      })
      .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  });

  ipcMain.handle('archive:readZip', async (_ev, fullPath) => {
    if (!fs.existsSync(fullPath)) return null;
    return new Uint8Array(fs.readFileSync(fullPath));
  });

  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
