import { InputMask, type ClientInputCmd } from '../../protocol';

export type ClientInputMode = 'none' | 'base' | 'raid';

export class InputController {
  private keys = new Set<string>();
  private mouseDownLeft = false;
  private mouseDownRight = false;
  private mouseClientX = window.innerWidth / 2;
  private mouseClientY = window.innerHeight / 2;
  private activeSlot: 0 | 1 = 0;
  private seq = 1;
  private inputMode: ClientInputMode = 'none';
  private modalOpen = false;

  private pendingFlashlight = false;
  private pendingReload = false;
  private pendingHeal = false;
  private pendingEcho = false;
  private pendingFlare = false;
  showMinimap = false;
  showTelemetry = false;

  onSwitchSpectate?: () => void;
  onUnlockAudio?: () => void;
  onBaseInteract?: () => void;
  onBaseShortcut?: (panel: 'stash' | 'workbench' | 'map_gate' | 'radio' | 'escape') => void;

  constructor(canvas: HTMLCanvasElement, private screenToWorld: (cx: number, cy: number) => { x: number; y: number }) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('beforeunload', this.onBeforeUnload);
  }

  setInputMode(mode: ClientInputMode, modalOpen = false): void {
    const modeChanged = this.inputMode !== mode;
    this.inputMode = mode;
    this.modalOpen = modalOpen;
    if (mode === 'none' || modalOpen || modeChanged) {
      this.keys.clear();
      this.mouseDownLeft = false;
      this.mouseDownRight = false;
    }
    if (mode !== 'raid') {
      this.showMinimap = false;
    }
  }

  private onBeforeUnload = (e: BeforeUnloadEvent): void => {
    if (this.inputMode === 'raid') {
      e.preventDefault();
      e.returnValue = 'Выйти из рейда? Несохранённая добыча может быть потеряна.';
    }
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
  };

  private isTypingInInput(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    this.onUnlockAudio?.();
    if (this.isTypingInInput(e.target)) return;

    if (e.code === 'F3') {
      e.preventDefault();
      this.showTelemetry = !this.showTelemetry;
      return;
    }

    if (this.inputMode === 'base') {
      if (e.code === 'Escape') {
        if (this.modalOpen) {
          e.preventDefault();
          this.onBaseShortcut?.('escape');
        }
        return;
      }
      const wasDown = this.keys.has(e.code);
      if (!wasDown) {
        if (e.code === 'KeyI') {
          e.preventDefault();
          this.onBaseShortcut?.('stash');
          return;
        }
        if (e.code === 'KeyK') {
          e.preventDefault();
          this.onBaseShortcut?.('workbench');
          return;
        }
        if (e.code === 'KeyM') {
          e.preventDefault();
          this.onBaseShortcut?.('map_gate');
          return;
        }
        if (e.code === 'KeyL') {
          e.preventDefault();
          this.onBaseShortcut?.('radio');
          return;
        }
        if (e.code === 'KeyE' && !this.modalOpen) {
          e.preventDefault();
          this.onBaseInteract?.();
          return;
        }
      }
      if (this.modalOpen) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      this.keys.add(e.code);
      return;
    }

    if (this.inputMode !== 'raid') return;

    if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
    }

    const wasDown = this.keys.has(e.code);
    this.keys.add(e.code);

    if (!wasDown) {
      if (e.code === 'KeyF') this.pendingFlashlight = true;
      if (e.code === 'KeyR') this.pendingReload = true;
      if (e.code === 'KeyQ') this.pendingHeal = true;
      if (e.code === 'KeyG' || e.key.toLowerCase() === 'g') this.pendingFlare = true;
      if (e.code === 'Space') this.pendingEcho = true;
      if (e.code === 'Digit1') this.activeSlot = 0;
      if (e.code === 'Digit2') this.activeSlot = 1;
      if (e.code === 'Tab') {
        this.showMinimap = !this.showMinimap;
        this.onSwitchSpectate?.();
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onMouseMove = (e: MouseEvent): void => {
    this.mouseClientX = e.clientX;
    this.mouseClientY = e.clientY;
  };

  private onMouseDown = (e: MouseEvent): void => {
    this.onUnlockAudio?.();
    this.mouseClientX = e.clientX;
    this.mouseClientY = e.clientY;
    if (this.modalOpen || this.inputMode === 'none') return;
    if (e.button === 0) this.mouseDownLeft = true;
    if (e.button === 2) this.mouseDownRight = true;
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.mouseDownLeft = false;
    if (e.button === 2) this.mouseDownRight = false;
  };

  computeAimAngle(playerX: number, playerY: number): number {
    const world = this.screenToWorld(this.mouseClientX, this.mouseClientY);
    return Math.atan2(world.y - playerY, world.x - playerX);
  }

  sampleCmd(playerX: number, playerY: number, viewTick: number): ClientInputCmd {
    let mx = 0;
    let my = 0;
    if (!this.modalOpen && this.inputMode !== 'none') {
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) my -= 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) my += 1;
    }

    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }

    let mask = 0;
    if (!this.modalOpen && this.inputMode === 'base') {
      if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) mask |= InputMask.SPRINT;
    } else if (this.inputMode === 'raid') {
      if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) mask |= InputMask.SPRINT;
      if (this.keys.has('KeyC')) mask |= InputMask.SNEAK;
      if (this.mouseDownLeft) mask |= InputMask.FIRE;
      if (this.mouseDownRight) mask |= InputMask.MELEE;
      if (this.keys.has('KeyE')) mask |= InputMask.INTERACT;
      if (this.pendingFlashlight) {
        mask |= InputMask.FLASHLIGHT;
        this.pendingFlashlight = false;
      }
      if (this.pendingReload) {
        mask |= InputMask.RELOAD;
        this.pendingReload = false;
      }
      if (this.pendingHeal) {
        mask |= InputMask.USE_HEAL;
        this.pendingHeal = false;
      }
      if (this.pendingEcho) {
        mask |= InputMask.ECHO_DECOY;
        this.pendingEcho = false;
      }
      if (this.pendingFlare) {
        mask |= InputMask.THROW_FLARE;
        this.pendingFlare = false;
      }
    }

    return {
      t: 'input',
      inputSeq: this.seq++,
      viewTick,
      sentAt: Date.now(),
      moveX: mx,
      moveY: my,
      aimAngle: this.computeAimAngle(playerX, playerY),
      activeSlot: this.activeSlot,
      mask,
    };
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('beforeunload', this.onBeforeUnload);
  }
}
