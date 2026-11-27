import type { LanBeaconGame, LanInterfaceInfo, MatchPhase } from '../protocol';

export interface DeadblockNativeBridge {
  isElectron: true;
  version(): Promise<string>;
  getLocalIps(): Promise<LanInterfaceInfo[]>;
  checkFirewallProfile(): Promise<{ isPublic: boolean; profileName: string }>;
  startHost(opts: { lan: boolean; hostName: string }): Promise<{
    ok: boolean;
    port?: number;
    pin?: string;
    urls?: string[];
    hostToken?: string;
    error?: string;
  }>;
  stopHost(): Promise<void>;
  getHostInfo(): Promise<{
    running: boolean;
    lan: boolean;
    port: number;
    pin: string;
    urls: string[];
    phase: MatchPhase;
    hostToken?: string;
  } | null>;
  discoverLan(on: boolean): Promise<void>;
  onLanGames(fn: (games: LanBeaconGame[]) => void): () => void;
  setFullscreen(on: boolean): Promise<void>;
  quit(): Promise<void>;
}

export const nativeBridge: DeadblockNativeBridge | null =
  (window as unknown as { deadblockNative?: DeadblockNativeBridge }).deadblockNative ?? null;

export type AppRunMode = 'ELECTRON' | 'LAN_WEB' | 'SOLO_WEB';

export function detectRunMode(): AppRunMode {
  if (nativeBridge) return 'ELECTRON';
  const params = new URLSearchParams(window.location.search);
  if (params.has('pin') || params.has('ws') || window.location.protocol === 'http:') {
    // Allow local Vite dev server (5177) to act as SOLO_WEB unless ?pin= or ?lan= is present
    if (window.location.port === '5177' && !params.has('pin') && !params.has('lan')) {
      return 'SOLO_WEB';
    }
    if (window.location.hostname !== 'localhost' || params.has('pin') || params.has('lan')) {
      return 'LAN_WEB';
    }
  }
  return 'SOLO_WEB';
}

const TOKEN_KEY = 'deadblock.profileToken';
const SESSION_TOKEN_KEY = 'deadblock.sessionToken';
const NAME_KEY = 'deadblock.playerName';

function makeUuid(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getPlayerToken(): string {
  const params = new URLSearchParams(window.location.search);
  if (params.get('newTab') === '1') {
    let tabTok = sessionStorage.getItem(SESSION_TOKEN_KEY);
    if (!tabTok) {
      tabTok = 'tab_' + makeUuid();
      sessionStorage.setItem(SESSION_TOKEN_KEY, tabTok);
    }
    return tabTok;
  }
  let tok = localStorage.getItem(TOKEN_KEY);
  if (!tok || tok.length < 8) {
    tok = 'usr_' + makeUuid();
    localStorage.setItem(TOKEN_KEY, tok);
  }
  return tok;
}

export function getStoredPlayerName(): string {
  return localStorage.getItem(NAME_KEY) || 'Выживший';
}

export function setStoredPlayerName(name: string): void {
  localStorage.setItem(NAME_KEY, name.trim().slice(0, 18) || 'Выживший');
}
