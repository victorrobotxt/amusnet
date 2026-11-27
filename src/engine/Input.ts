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
      this.touchJumpHeld;

    const downHeld =
      this.keysDown.has('KeyS') ||
      this.keysDown.has('ArrowDown') ||
      this.touchDownHeld;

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

    const wasJumpHeld =
      this.keysDown.has('Space') ||
      this.keysDown.has('KeyW') ||
      this.keysDown.has('ArrowUp');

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
        this.touchJumpHeld;
      if (!stillHeld) {
        this.jumpReleasedFlag = true;
      }
    }
  };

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
  }
}
