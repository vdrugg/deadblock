import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  LanDiscoveryClient,
  LanHostServer,
  checkWindowsFirewallProfile,
  rankLocalInterfaces,
} from './lanServer';
import { AppLogger } from './logger';
import { SaveStore } from './saveStore';

let win: BrowserWindow | null = null;
let hostServer: LanHostServer | null = null;
let hostIsLan = false;
let hostUrls: string[] = [];
let discovery: LanDiscoveryClient | null = null;
let logger: AppLogger | null = null;
let saveStore: SaveStore | null = null;

function getOrCreateHostToken(userDataDir: string): string {
  const tokenFile = join(userDataDir, 'host_token.txt');
  try {
    const existing = readFileSync(tokenFile, 'utf8').trim();
    if (existing.length >= 8) return existing;
  } catch {}
  const fresh = 'host_' + randomUUID().replace(/-/g, '').slice(0, 16);
  mkdirSync(userDataDir, { recursive: true });
  writeFileSync(tokenFile, fresh, 'utf8');
  return fresh;
}

function probeHealthz(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const req = httpGet(`http://127.0.0.1:${port}/healthz`, (res) => {
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(2000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function createWindow(): Promise<void> {
  const appRoot = app.getAppPath();
  const userDataDir = app.getPath('userData');
  const logsDir = app.getPath('logs');

  logger = new AppLogger(logsDir);
  logger.attachGlobalHandlers();
  saveStore = new SaveStore(userDataDir);

  win = new BrowserWindow({
    width: 1440,
    height: 860,
    minWidth: 960,
    minHeight: 540,
    show: false,
    backgroundColor: '#0b0d11',
    title: 'DEADBLOCK',
    autoHideMenuBar: true,
    icon: join(appRoot, 'build', 'icon.png'),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  Menu.setApplicationMenu(null);

  const smokePath = process.env.DEADBLOCK_SMOKE;
  let smokeErrors = 0;

  if (smokePath) {
    // Auto-start host server on 127.0.0.1/LAN to test complete Host + HTTP + WS + Renderer path
    const token = getOrCreateHostToken(userDataDir);
    hostServer = new LanHostServer({
      lan: true,
      hostName: 'SmokeHost',
      hostToken: token,
      appVersion: app.getVersion(),
      saveStore,
      webDistDir: join(appRoot, 'dist-web'),
      logger,
      fixedPin: '1234',
    });
    const info = await hostServer.start();
    hostIsLan = true;
    hostUrls = info.urls;

    setTimeout(() => {
      logger?.log('ERROR', 'Smoke test watchdog timeout');
      app.exit(1);
    }, 20_000);
  }

  win.webContents.on('did-fail-load', (_e, code, desc) => {
    logger?.log('ERROR', 'did-fail-load', { code, desc });
    smokeErrors++;
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    logger?.log('ERROR', 'render-process-gone', details);
    smokeErrors++;
    if (smokePath) app.exit(1);
  });
  win.webContents.on('console-message', (ev) => {
    if (ev.level === 'error') {
      logger?.log('ERROR', 'renderer console error', { message: ev.message });
      smokeErrors++;
    }
  });

  win.once('ready-to-show', () => {
    win?.maximize();
    win?.show();

    if (smokePath && win) {
      setTimeout(async () => {
        try {
          const healthy = hostServer ? await probeHealthz(hostServer.port) : false;
          if (!healthy) {
            logger?.log('ERROR', 'Smoke /healthz check failed');
            app.exit(1);
            return;
          }
          const img = await win!.webContents.capturePage();
          mkdirSync(dirname(smokePath), { recursive: true });
          writeFileSync(smokePath, img.toPNG());
          hostServer?.stop();
          app.exit(smokeErrors > 0 ? 1 : 0);
        } catch (err) {
          logger?.log('ERROR', 'Smoke capture error', { err: String(err) });
          app.exit(1);
        }
      }, 2500);
    }
  });

  // Prevent accidental F5 / Ctrl+R inside Electron host during active raid
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown') {
      const reloadKey = input.key === 'F5' || ((input.control || input.meta) && input.key.toLowerCase() === 'r');
      if (reloadKey && hostServer?.getPhase() === 'RAID_ACTIVE') {
        e.preventDefault();
      }
      if (input.key === 'F12' && !app.isPackaged) {
        win?.webContents.toggleDevTools();
      }
    }
  });

  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://') && !url.startsWith('http://127.0.0.1:')) e.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });

  win.on('close', (e) => {
    if (!smokePath && hostServer?.hasActiveExternalPlayers()) {
      const res = dialog.showMessageBoxSync(win!, {
        type: 'warning',
        buttons: ['Остаться в игре', 'Закрыть сервер'],
        defaultId: 0,
        cancelId: 0,
        title: 'Активный кооп-рейд',
        message: 'В рейде ещё находятся ваши друзья. Если закрыть окно сейчас, сервер остановится.',
      });
      if (res === 0) {
        e.preventDefault();
        return;
      }
    }
    discovery?.stop();
    hostServer?.stop();
  });

  const devUrl = process.env.DEADBLOCK_DEV_URL;
  if (devUrl) {
    await win.loadURL(devUrl);
  } else {
    await win.loadFile(join(appRoot, 'dist-web', 'index.html'));
  }
}

ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:setFullscreen', (_e, on: boolean) => {
  win?.setFullScreen(Boolean(on));
});
ipcMain.handle('app:quit', () => {
  app.quit();
});

ipcMain.handle('net:localIps', () => rankLocalInterfaces());
ipcMain.handle('net:firewallProfile', () => checkWindowsFirewallProfile());

ipcMain.handle('net:startHost', async (_e, opts: { lan: boolean; hostName: string }) => {
  try {
    hostServer?.stop();
    const userDataDir = app.getPath('userData');
    const hostToken = getOrCreateHostToken(userDataDir);
    hostServer = new LanHostServer({
      lan: Boolean(opts?.lan),
      hostName: String(opts?.hostName || 'Хост').slice(0, 18),
      hostToken,
      appVersion: app.getVersion(),
      saveStore: saveStore!,
      webDistDir: join(app.getAppPath(), 'dist-web'),
      logger: logger ?? undefined,
    });
    const res = await hostServer.start();
    hostIsLan = Boolean(opts?.lan);
    hostUrls = res.urls;
    return { ok: true, port: res.port, pin: res.pin, urls: res.urls, hostToken };
  } catch (err) {
    logger?.log('ERROR', 'Failed to start host', { err: String(err) });
    return { ok: false, error: String(err) };
  }
});

ipcMain.handle('net:stopHost', () => {
  hostServer?.stop();
  hostServer = null;
});

ipcMain.handle('net:getHostInfo', () => {
  if (!hostServer) return null;
  return {
    running: true,
    lan: hostIsLan,
    port: hostServer.port,
    pin: hostServer.pin,
    urls: hostUrls,
    phase: hostServer.getPhase(),
    hostToken: hostServer.getHostToken(),
  };
});

ipcMain.handle('net:discover', (_e, on: boolean) => {
  if (!on) {
    discovery?.stop();
    discovery = null;
    return;
  }
  if (!discovery) {
    discovery = new LanDiscoveryClient((games) => {
      if (win && !win.isDestroyed()) win.webContents.send('lan:games', games);
    }, logger ?? undefined);
    discovery.start();
  }
});

app.whenReady().then(() => void createWindow());
app.on('window-all-closed', () => app.quit());
