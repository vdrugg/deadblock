import { InputMask, type ClientInputCmd } from '../../protocol';

export interface InputShortcutHandlers {
  onToggleInventory?: () => void;
  onToggleMap?: () => void;
  onToggleTraders?: () => void;
  onToggleModules?: () => void;
  onEscape?: () => void;
  onBaseInteract?: () => void;
  onUseBeltSlot?: (slotIdx: 0 | 1 | 2 | 3) => void;
  onActiveSlotChanged?: (slot: 0 | 1 | 2) => void;
}

export class InputController {
  private keys = new Set<string>();
  private latchedEdges = 0;
  private mouseButtons = 0;
  private blockingChecker: () => boolean = () => false;

  mouseScreenX = 0;
  mouseScreenY = 0;
  activeSlot: 0 | 1 | 2 = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private handlers: InputShortcutHandlers = {},
  ) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  setBlockingChecker(fn: () => boolean): void {
    this.blockingChecker = fn;
  }

  setActiveSlot(slot: 0 | 1 | 2): void {
    if (this.activeSlot !== slot) {
      this.activeSlot = slot;
      this.handlers.onActiveSlotChanged?.(slot);
    }
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas.removeEventListener('mousemove', this.onMouseMove);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
  }

  private isTypingInInput(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape') {
      this.handlers.onEscape?.();
      return;
    }

    if (this.isTypingInInput(e.target)) return;

    if (e.code === 'Tab' || e.code === 'KeyI') {
      e.preventDefault();
      if (!e.repeat) this.handlers.onToggleInventory?.();
      return;
    }
    if (e.code === 'KeyM' && !e.repeat) {
      this.handlers.onToggleMap?.();
      return;
    }
    if (e.code === 'KeyN' && !e.repeat) {
      this.handlers.onToggleTraders?.();
      return;
    }
    if (e.code === 'KeyU' && !e.repeat) {
      this.handlers.onToggleModules?.();
      return;
    }

    if (this.blockingChecker()) return;

    if (!e.repeat) {
      if (e.code === 'Digit1') {
        this.setActiveSlot(0);
        return;
      }
      if (e.code === 'Digit2') {
        this.setActiveSlot(1);
        return;
      }
      if (e.code === 'Digit3') {
        this.setActiveSlot(2);
        return;
      }
      if (e.code === 'Digit4') {
        this.handlers.onUseBeltSlot?.(0);
        return;
      }
      if (e.code === 'Digit5') {
        this.handlers.onUseBeltSlot?.(1);
        return;
      }
      if (e.code === 'Digit6') {
        this.handlers.onUseBeltSlot?.(2);
        return;
      }
      if (e.code === 'Digit7') {
        this.handlers.onUseBeltSlot?.(3);
        return;
      }

      if (e.code === 'KeyE') {
        this.handlers.onBaseInteract?.();
      }

      // Latch instantaneous key taps so fast presses between 20Hz ticks never drop
      if (e.code === 'KeyF') this.latchedEdges |= InputMask.FLASHLIGHT;
      if (e.code === 'KeyR') this.latchedEdges |= InputMask.RELOAD;
      if (e.code === 'KeyQ') this.latchedEdges |= InputMask.USE_HEAL;
      if (e.code === 'KeyG') this.latchedEdges |= InputMask.THROW_FLARE;
      if (e.code === 'KeyH') this.latchedEdges |= InputMask.CYCLE_ORDNANCE;
      if (e.code === 'KeyB') this.latchedEdges |= InputMask.ECHO_DECOY;
      if (e.code === 'KeyX') this.latchedEdges |= InputMask.CYCLE_AMMO;
      if (e.code === 'KeyT') this.latchedEdges |= InputMask.TOGGLE_LASER;
      if (e.code === 'KeyV') this.latchedEdges |= InputMask.MELEE;
      if (e.code === 'KeyE') this.latchedEdges |= InputMask.INTERACT;
    }

    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.mouseButtons = 0;
    this.latchedEdges = 0;
  };

  private onMouseMove = (e: MouseEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    this.mouseScreenX = e.clientX - rect.left;
    this.mouseScreenY = e.clientY - rect.top;
  };

  private onMouseDown = (e: MouseEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    this.mouseScreenX = e.clientX - rect.left;
    this.mouseScreenY = e.clientY - rect.top;
    if (this.blockingChecker()) return;

    this.mouseButtons |= 1 << e.button;
    if (e.button === 0) {
      this.latchedEdges |= this.activeSlot === 2 ? InputMask.MELEE : InputMask.FIRE;
    }
    if (e.button === 2) {
      this.latchedEdges |= this.activeSlot === 2 ? InputMask.MELEE : InputMask.AIM_OPTIC;
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    this.mouseButtons &= ~(1 << e.button);
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  clearHeld(): void {
    this.keys.clear();
    this.mouseButtons = 0;
    this.latchedEdges = 0;
  }

  sampleCommand(aimAngle: number, inputSeq: number, viewTick: number): ClientInputCmd {
    if (this.blockingChecker()) {
      this.latchedEdges = 0;
      return {
        t: 'input',
        inputSeq,
        viewTick,
        sentAt: Date.now(),
        moveX: 0,
        moveY: 0,
        aimAngle,
        activeSlot: this.activeSlot,
        mask: 0,
      };
    }

    let mx = 0;
    let my = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) my -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) my += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }

    let mask = this.latchedEdges;
    this.latchedEdges = 0;

    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) mask |= InputMask.SPRINT;
    if (this.keys.has('ControlLeft') || this.keys.has('ControlRight') || this.keys.has('KeyC')) {
      mask |= InputMask.SNEAK;
    }
    if (this.keys.has('KeyE')) mask |= InputMask.INTERACT;
    if (this.keys.has('KeyV')) mask |= InputMask.MELEE;
    if (this.keys.has('KeyR')) mask |= InputMask.RELOAD;
    if (this.keys.has('KeyQ')) mask |= InputMask.USE_HEAL;
    if (this.keys.has('KeyF')) mask |= InputMask.FLASHLIGHT;
    if (this.keys.has('KeyG')) mask |= InputMask.THROW_FLARE;
    if (this.keys.has('KeyH')) mask |= InputMask.CYCLE_ORDNANCE;
    if (this.keys.has('KeyB')) mask |= InputMask.ECHO_DECOY;
    if (this.keys.has('KeyX')) mask |= InputMask.CYCLE_AMMO;
    if (this.keys.has('KeyT')) mask |= InputMask.TOGGLE_LASER;

    if (this.mouseButtons & 1) {
      mask |= this.activeSlot === 2 ? InputMask.MELEE : InputMask.FIRE;
    }
    if (this.mouseButtons & 4) {
      // button 2 sets bit 1 << 2 = 4!
      mask |= this.activeSlot === 2 ? InputMask.MELEE : InputMask.AIM_OPTIC;
    }

    return {
      t: 'input',
      inputSeq,
      viewTick,
      sentAt: Date.now(),
      moveX: Math.round(mx * 1000) / 1000,
      moveY: Math.round(my * 1000) / 1000,
      aimAngle: Math.round(aimAngle * 1000) / 1000,
      activeSlot: this.activeSlot,
      mask,
    };
  }
}
