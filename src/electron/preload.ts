import { contextBridge, ipcRenderer } from 'electron';

// Strictly sandbox-safe preload: uses only contextBridge + ipcRenderer (no Node fs/path/os).
const gameListeners = new Set<(games: unknown[]) => void>();

ipcRenderer.on('lan:games', (_e, games: unknown[]) => {
  for (const fn of gameListeners) {
    try {
      fn(games);
    } catch {}
  }
});

contextBridge.exposeInMainWorld('deadblockNative', {
  isElectron: true,
  version: () => ipcRenderer.invoke('app:version'),
  getLocalIps: () => ipcRenderer.invoke('net:localIps'),
  checkFirewallProfile: () => ipcRenderer.invoke('net:firewallProfile'),
  startHost: (opts: { lan: boolean; hostName: string }) => ipcRenderer.invoke('net:startHost', opts),
  stopHost: () => ipcRenderer.invoke('net:stopHost'),
  getHostInfo: () => ipcRenderer.invoke('net:getHostInfo'),
  discoverLan: (on: boolean) => ipcRenderer.invoke('net:discover', on),
  onLanGames: (fn: (games: unknown[]) => void) => {
    gameListeners.add(fn);
    return () => gameListeners.delete(fn);
  },
  setFullscreen: (on: boolean) => ipcRenderer.invoke('app:setFullscreen', on),
  quit: () => ipcRenderer.invoke('app:quit'),
});
