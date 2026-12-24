const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const LIVE_APP_URL = 'https://swstefanjung-star.github.io/business-trip-manager/';
const CONFIG_FILE = path.join(app.getPath('userData'), 'archive-settings.json');

function isTrustedSender(event) {
  const url = event?.senderFrame?.url || '';
  return (
    url.startsWith(LIVE_APP_URL) ||
    url.startsWith('file://') ||
    url.startsWith('http://localhost:') ||
    url.startsWith('http://127.0.0.1:')
  );
}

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

let mainWin = null;

async function loadLatestOrOffline(win, bustCache = false) {
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    await win.loadURL(devUrl);
    return { mode: 'dev' };
  }

  try {
    if (bustCache) {
      await win.webContents.session.clearCache();
    }
    const targetUrl = bustCache ? `${LIVE_APP_URL}?v=${Date.now()}` : LIVE_APP_URL;
    await win.loadURL(targetUrl);
    return { mode: 'online' };
  } catch {
    // 오프라인 상태이면 로컬 번들 dist/index.html로 자동 폴백
    await win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
    return { mode: 'offline' };
  }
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

  mainWin = win;

  // 외부 지도/웹/메일 링크는 Windows 기본 브라우저에서 열기
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('tel:') || url.startsWith('sms:') || url.startsWith('mailto:')) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  // 네트워크 끊김 등으로 로드 실패 시 로컬 오프라인 버전으로 자동 전환
  win.webContents.on('did-fail-load', (_event, _code, _desc, validatedURL, isMainFrame) => {
    if (isMainFrame && validatedURL && validatedURL.startsWith('https://')) {
      void win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
    }
  });

  // 실행할 때마다 최신 버전 자동 로드 (캐시 무시)
  void loadLatestOrOffline(win, true);
}

app.whenReady().then(() => {
  ipcMain.handle('archive:getDir', (ev) => {
    if (!isTrustedSender(ev)) return '';
    return getArchiveDir();
  });

  ipcMain.handle('archive:pickDir', async (ev) => {
    if (!isTrustedSender(ev)) return null;
    const res = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] });
    if (res.canceled || !res.filePaths[0]) return null;
    setArchiveDir(res.filePaths[0]);
    return res.filePaths[0];
  });

  ipcMain.handle('archive:saveZip', async (ev, fileName, bytes) => {
    if (!isTrustedSender(ev)) return { ok: false, error: 'Untrusted origin' };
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

  ipcMain.handle('archive:listFiles', async (ev) => {
    if (!isTrustedSender(ev)) return [];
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

  ipcMain.handle('archive:readZip', async (ev, fullPath) => {
    if (!isTrustedSender(ev)) return null;
    if (!fs.existsSync(fullPath)) return null;
    return new Uint8Array(fs.readFileSync(fullPath));
  });

  ipcMain.handle('app:reloadLatest', async (ev) => {
    if (!isTrustedSender(ev) || !mainWin) return { mode: 'error' };
    return loadLatestOrOffline(mainWin, true);
  });

  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
