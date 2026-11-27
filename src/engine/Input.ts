export interface InputSnapshot {
  jumpPressed: boolean;
  jumpHeld: boolean;
  jumpReleased: boolean;
  downPressed: boolean;
  downHeld: boolean;
  dashPressed: boolean;
  restartPressed: boolean;
  mutePressed: boolean;
}

export type VirtualButton = 'jump' | 'duck' | 'net';

interface VirtualBinding {
  el: HTMLElement;
  action: VirtualButton;
  pointers: Set<number>;
  onDown: (e: PointerEvent) => void;
  onUp: (e: PointerEvent) => void;
  onTouch: (e: TouchEvent) => void;
}

interface TouchTrack {
  id: number;
  side: 'left' | 'right';
  startX: number;
  startY: number;
  startTime: number;
  swipedDown: boolean;
}

export class Input {
  private canvas: HTMLCanvasElement;
  private onInteract: () => void;

  private keysDown = new Set<string>();
  private touches = new Map<number, TouchTrack>();

  private jumpPressedFlag = false;
  private jumpReleasedFlag = false;
  private downPressedFlag = false;
  private dashPressedFlag = false;
  private restartPressedFlag = false;
  private mutePressedFlag = false;

  private touchJumpHeld = false;
  private touchDownHeld = false;
  private virtualJumpHeld = false;
  private virtualDownHeld = false;
  private virtualBindings: VirtualBinding[] = [];

  public isTouchDevice = false;
  public touchHintsSeen = { left: false, right: false };

  constructor(canvas: HTMLCanvasElement, onInteract: () => void) {
    this.canvas = canvas;
    this.onInteract = onInteract;

    this.isTouchDevice =
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      window.matchMedia('(pointer: coarse)').matches;

    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);

    this.canvas.addEventListener('mousedown', this.handleMouseDown);
    this.canvas.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    this.canvas.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    this.canvas.addEventListener('touchend', this.handleTouchEnd, { passive: false });
    this.canvas.addEventListener('touchcancel', this.handleTouchEnd, { passive: false });
  }

  public consume(): InputSnapshot {
    const jumpHeld =
      this.keysDown.has('Space') ||
      this.keysDown.has('KeyW') ||
      this.keysDown.has('ArrowUp') ||
      this.touchJumpHeld ||
      this.virtualJumpHeld;

    const downHeld =
      this.keysDown.has('KeyS') ||
      this.keysDown.has('ArrowDown') ||
      this.touchDownHeld ||
      this.virtualDownHeld;

    const snapshot: InputSnapshot = {
      jumpPressed: this.jumpPressedFlag,
      jumpHeld,
      jumpReleased: this.jumpReleasedFlag,
      downPressed: this.downPressedFlag,
      downHeld,
      dashPressed: this.dashPressedFlag,
      restartPressed: this.restartPressedFlag,
      mutePressed: this.mutePressedFlag,
    };

    this.jumpPressedFlag = false;
    this.jumpReleasedFlag = false;
    this.downPressedFlag = false;
    this.dashPressedFlag = false;
    this.restartPressedFlag = false;
    this.mutePressedFlag = false;

    return snapshot;
  }

  public clearTransient(): void {
    this.jumpPressedFlag = false;
    this.jumpReleasedFlag = false;
    this.downPressedFlag = false;
    this.dashPressedFlag = false;
    this.restartPressedFlag = false;
    this.mutePressedFlag = false;
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.onInteract();

    const code = e.code;
    const isGameKey =
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowRight' ||
      code === 'KeyW' ||
      code === 'KeyS' ||
      code === 'KeyD' ||
      code === 'KeyE' ||
      code === 'ShiftLeft' ||
      code === 'ShiftRight' ||
      code === 'KeyR' ||
      code === 'KeyM';

    if (isGameKey) {
      e.preventDefault();
    }

    if (e.repeat) return;

    const wasJumpHeld = this.isKeyJumpHeld();

    this.keysDown.add(code);

    if (code === 'Space' || code === 'KeyW' || code === 'ArrowUp') {
      if (!wasJumpHeld) {
        this.jumpPressedFlag = true;
      }
    }

    if (code === 'KeyS' || code === 'ArrowDown') {
      this.downPressedFlag = true;
    }

    if (
      code === 'ShiftLeft' ||
      code === 'ShiftRight' ||
      code === 'KeyE' ||
      code === 'KeyD' ||
      code === 'ArrowRight'
    ) {
      this.dashPressedFlag = true;
    }

    if (code === 'KeyR') {
      this.restartPressedFlag = true;
    }

    if (code === 'KeyM') {
      this.mutePressedFlag = true;
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const code = e.code;
    this.keysDown.delete(code);

    if (code === 'Space' || code === 'KeyW' || code === 'ArrowUp') {
      const stillHeld =
        this.keysDown.has('Space') ||
        this.keysDown.has('KeyW') ||
        this.keysDown.has('ArrowUp') ||
        this.touchJumpHeld ||
        this.virtualJumpHeld;
      if (!stillHeld) {
        this.jumpReleasedFlag = true;
      }
    }
  };

  private isKeyJumpHeld(): boolean {
    return (
      this.keysDown.has('Space') || this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')
    );
  }

  /**
   * Wire an on-screen thumb button. Uses pointerdown (no click delay) and tracks every
   * pointer on the button so multi-touch works: jump + net together, and duck stays held
   * until the last finger lifts.
   */
  public bindVirtualButton(el: HTMLElement, action: VirtualButton): void {
    const binding: VirtualBinding = {
      el,
      action,
      pointers: new Set<number>(),
      onDown: (e: PointerEvent) => {
        e.preventDefault();
        this.isTouchDevice = true;
        this.onInteract();
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // Capture is best-effort; release still arrives via pointerup/pointercancel
        }
        const wasIdle = binding.pointers.size === 0;
        binding.pointers.add(e.pointerId);
        if (wasIdle) {
          el.classList.add('pressed');
          this.virtualPress(action);
        }
      },
      onUp: (e: PointerEvent) => {
        if (!binding.pointers.delete(e.pointerId)) return;
        if (binding.pointers.size === 0) {
          el.classList.remove('pressed');
          this.virtualRelease(action);
        }
      },
      // Block iOS double-tap zoom, callouts and synthetic mouse/click events.
      // Also a reliable user-gesture hook for unlocking Web Audio on iOS.
      onTouch: (e: TouchEvent) => {
        e.preventDefault();
        this.onInteract();
      },
    };

    el.addEventListener('pointerdown', binding.onDown, { passive: false });
    el.addEventListener('pointerup', binding.onUp);
    el.addEventListener('pointercancel', binding.onUp);
    el.addEventListener('lostpointercapture', binding.onUp);
    el.addEventListener('touchstart', binding.onTouch, { passive: false });
    el.addEventListener('touchend', binding.onTouch, { passive: false });
    el.addEventListener('contextmenu', this.preventDefault);
    this.virtualBindings.push(binding);
  }

  private preventDefault = (e: Event): void => {
    e.preventDefault();
  };

  private virtualPress(action: VirtualButton): void {
    if (action === 'jump') {
      if (!this.virtualJumpHeld && !this.touchJumpHeld && !this.isKeyJumpHeld()) {
        this.jumpPressedFlag = true;
      }
      this.virtualJumpHeld = true;
    } else if (action === 'duck') {
      this.downPressedFlag = true;
      this.virtualDownHeld = true;
    } else {
      this.dashPressedFlag = true;
    }
  }

  private virtualRelease(action: VirtualButton): void {
    if (action === 'jump') {
      this.virtualJumpHeld = false;
      if (!this.touchJumpHeld && !this.isKeyJumpHeld()) {
        this.jumpReleasedFlag = true;
      }
    } else if (action === 'duck') {
      this.virtualDownHeld = false;
    }
  }

  private releaseVirtualButtons(): void {
    for (const b of this.virtualBindings) {
      b.pointers.clear();
      b.el.classList.remove('pressed');
    }
    this.virtualJumpHeld = false;
    this.virtualDownHeld = false;
  }

  private handleMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0) return;
    this.onInteract();
    this.dashPressedFlag = true;
  };

  private handleTouchStart = (e: TouchEvent): void => {
    e.preventDefault();
    this.isTouchDevice = true;
    this.onInteract();

    const rect = this.canvas.getBoundingClientRect();
    const midX = rect.left + rect.width * 0.5;

    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      const side: 'left' | 'right' = t.clientX < midX ? 'left' : 'right';

      this.touches.set(t.identifier, {
        id: t.identifier,
        side,
        startX: t.clientX,
        startY: t.clientY,
        startTime: performance.now(),
        swipedDown: false,
      });

      if (side === 'left') {
        this.touchHintsSeen.left = true;
        this.jumpPressedFlag = true;
        this.touchJumpHeld = true;
      } else {
        this.touchHintsSeen.right = true;
        this.dashPressedFlag = true;
      }
    }
  };

  private handleTouchMove = (e: TouchEvent): void => {
    e.preventDefault();
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      const track = this.touches.get(t.identifier);
      if (!track || track.side !== 'left' || track.swipedDown) continue;

      const dy = t.clientY - track.startY;
      if (dy > 28) {
        track.swipedDown = true;
        this.touchJumpHeld = false;
        this.jumpReleasedFlag = true;
        this.downPressedFlag = true;
        this.touchDownHeld = true;
      }
    }
  };

  private handleTouchEnd = (e: TouchEvent): void => {
    e.preventDefault();
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      const track = this.touches.get(t.identifier);
      if (!track) continue;

      this.touches.delete(t.identifier);

      if (track.side === 'left') {
        let anyLeftJump = false;
        let anyLeftDown = false;
        for (const active of this.touches.values()) {
          if (active.side === 'left') {
            if (active.swipedDown) anyLeftDown = true;
            else anyLeftJump = true;
          }
        }
        if (!anyLeftJump && this.touchJumpHeld) {
          this.touchJumpHeld = false;
          this.jumpReleasedFlag = true;
        }
        this.touchDownHeld = anyLeftDown;
      }
    }
  };

  private handleBlur = (): void => {
    this.keysDown.clear();
    this.touches.clear();
    this.touchJumpHeld = false;
    this.touchDownHeld = false;
    this.releaseVirtualButtons();
  };

  public destroy(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    this.canvas.removeEventListener('touchstart', this.handleTouchStart);
    this.canvas.removeEventListener('touchmove', this.handleTouchMove);
    this.canvas.removeEventListener('touchend', this.handleTouchEnd);
    this.canvas.removeEventListener('touchcancel', this.handleTouchEnd);
    for (const b of this.virtualBindings) {
      b.el.removeEventListener('pointerdown', b.onDown);
      b.el.removeEventListener('pointerup', b.onUp);
      b.el.removeEventListener('pointercancel', b.onUp);
      b.el.removeEventListener('lostpointercapture', b.onUp);
      b.el.removeEventListener('touchstart', b.onTouch);
      b.el.removeEventListener('touchend', b.onTouch);
      b.el.removeEventListener('contextmenu', this.preventDefault);
    }
    this.virtualBindings = [];
  }
}
