import { AudioEngine } from './engine/AudioEngine';
import { Game } from './engine/Game';
import { Input } from './engine/Input';
import { Renderer } from './engine/Renderer';
import type { HudSnapshot } from './types';

type FullscreenDoc = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};
type FullscreenEl = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

function requireEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el as T;
}

class App {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private audio: AudioEngine;
  private input: Input;
  private game: Game;
  private renderer: Renderer;

  // DOM HUD & Overlays
  private hudEl = requireEl<HTMLDivElement>('hud');
  private heartsEl = requireEl<HTMLDivElement>('hud-hearts');
  private levelBadgeEl = requireEl<HTMLSpanElement>('level-badge');
  private chaseFillEl = requireEl<HTMLDivElement>('chase-fill');
  private chaseRunnerDotEl = requireEl<HTMLDivElement>('chase-runner-dot');
  private muteBtnEl = requireEl<HTMLButtonElement>('btn-mute');

  private powerUpBarEl = requireEl<HTMLDivElement>('powerup-bar');
  private powerUpIconEl = requireEl<HTMLSpanElement>('powerup-icon');
  private powerUpFillEl = requireEl<HTMLDivElement>('powerup-fill');

  private fullscreenBtnEl = requireEl<HTMLButtonElement>('btn-fullscreen');
  private touchControlsEl = requireEl<HTMLDivElement>('touch-controls');

  private titleOverlayEl = requireEl<HTMLDivElement>('title-overlay');
  private endOverlayEl = requireEl<HTMLDivElement>('end-overlay');

  private endLineEl = requireEl<HTMLParagraphElement>('end-line');
  private statLevelEl = requireEl<HTMLDivElement>('stat-level');
  private statFixedEl = requireEl<HTMLDivElement>('stat-fixed');

  private touchControlsEnabled = false;
  private touchControlsActive = false;
  private lastHeartsKey = '';
  private lastMuted: boolean | null = null;
  private rafId = 0;
  private lastTimestamp = 0;
  private lastEndRenderKey = '';
  private endShownAt = 0;

  constructor() {
    this.canvas = requireEl<HTMLCanvasElement>('game-canvas');
    const context = this.canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D rendering context');
    }
    this.ctx = context;

    this.audio = new AudioEngine();
    this.input = new Input(this.canvas, () => this.audio.unlock());
    this.game = new Game(this.audio);
    this.renderer = new Renderer();

    this.bindUIEvents();
    this.setupTouchControls();
    this.setupFullscreen();
    this.setupAudioUnlock();

    this.handleResize();
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleOrientationChange);
    window.visualViewport?.addEventListener('resize', this.handleResize);

    // Expose read/test reference for verification
    (window as unknown as Record<string, unknown>).__STB__ = {
      game: this.game,
      input: this.input,
    };

    this.lastTimestamp = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private bindUIEvents(): void {
    requireEl<HTMLButtonElement>('btn-play').addEventListener('click', () => {
      this.input.clearTransient();
      this.game.startRun(1);
    });

    requireEl<HTMLButtonElement>('btn-play-again').addEventListener('click', () => {
      this.input.clearTransient();
      this.game.startRun(1);
    });

    // Tap anywhere on the report to play again (after a short lock so the fatal tap doesn't skip it)
    this.endOverlayEl.addEventListener('pointerup', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      if (performance.now() - this.endShownAt < 600) return;
      this.input.clearTransient();
      this.game.startRun(1);
    });

    this.muteBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      this.audio.toggleMute();
    });
  }

  /** Thumb buttons only on touch-capable devices (coarse pointer or touch events). */
  private setupTouchControls(): void {
    this.input.bindVirtualButton(requireEl<HTMLButtonElement>('tc-jump'), 'jump');
    this.input.bindVirtualButton(requireEl<HTMLButtonElement>('tc-duck'), 'duck');
    this.input.bindVirtualButton(requireEl<HTMLButtonElement>('tc-net'), 'net');

    const isTouch =
      window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.setTouchControlsEnabled(isTouch);
  }

  private setTouchControlsEnabled(enabled: boolean): void {
    if (enabled === this.touchControlsEnabled) return;
    this.touchControlsEnabled = enabled;
    this.touchControlsEl.classList.toggle('enabled', enabled);
    this.handleResize();
  }

  private setupFullscreen(): void {
    const doc = document as FullscreenDoc;
    const root = document.documentElement as FullscreenEl;
    const supported =
      (doc.fullscreenEnabled && typeof root.requestFullscreen === 'function') ||
      (doc.webkitFullscreenEnabled === true && typeof root.webkitRequestFullscreen === 'function');

    // e.g. iPhone Safari: no Fullscreen API -> keep the button hidden
    if (!supported) return;
    this.fullscreenBtnEl.classList.remove('hidden');

    this.fullscreenBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      const active = doc.fullscreenElement ?? doc.webkitFullscreenElement;
      try {
        if (active) {
          const exit = doc.exitFullscreen?.bind(doc) ?? doc.webkitExitFullscreen?.bind(doc);
          void Promise.resolve(exit?.()).catch(() => undefined);
        } else {
          const req =
            root.requestFullscreen?.bind(root) ?? root.webkitRequestFullscreen?.bind(root);
          void Promise.resolve(req?.()).catch(() => undefined);
        }
      } catch {
        // Fullscreen request rejected (permissions / not allowed) — ignore
      }
    });

    const syncIcon = (): void => {
      const active = !!(doc.fullscreenElement ?? doc.webkitFullscreenElement);
      this.fullscreenBtnEl.classList.toggle('is-fullscreen', active);
      this.fullscreenBtnEl.title = active ? 'Exit Fullscreen' : 'Toggle Fullscreen';
      this.handleResize();
    };
    document.addEventListener('fullscreenchange', syncIcon);
    document.addEventListener('webkitfullscreenchange', syncIcon);
  }

  /**
   * Resume Web Audio inside the very first user gesture (and any later one, in case
   * iOS suspended the context). Capture phase so it runs before handlers that
   * stop propagation; touchend covers iOS versions that only unlock on touchend.
   */
  private setupAudioUnlock(): void {
    const unlock = (): void => this.audio.unlock();
    const opts: AddEventListenerOptions = { capture: true, passive: true };
    for (const type of ['pointerdown', 'touchstart', 'touchend', 'mousedown', 'keydown']) {
      window.addEventListener(type, unlock, opts);
    }
  }

  private handleOrientationChange = (): void => {
    this.handleResize();
    // Some mobile browsers report the old size during orientationchange — re-measure
    window.setTimeout(this.handleResize, 250);
  };

  private handleResize = (): void => {
    const vv = window.visualViewport;
    const cssWidth = Math.max(1, Math.round(vv ? vv.width : window.innerWidth));
    const cssHeight = Math.max(1, Math.round(vv ? vv.height : window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    // Pin the canvas box to the exact visible viewport so the drawing covers it edge-to-edge
    this.canvas.style.width = `${cssWidth}px`;
    this.canvas.style.height = `${cssHeight}px`;
    const pxW = Math.round(cssWidth * dpr);
    const pxH = Math.round(cssHeight * dpr);
    if (this.canvas.width !== pxW) this.canvas.width = pxW;
    if (this.canvas.height !== pxH) this.canvas.height = pxH;

    // World is at least minWorldWidth wide (horizontal reaction distance) and
    // baseWorldHeight tall; the longer axis simply shows more world, so the logical
    // aspect ratio always matches the screen (no letterboxing in any orientation).
    const { minWorldWidth, baseWorldHeight } = this.game.config.physics;
    const scale = Math.min(cssWidth / minWorldWidth, cssHeight / baseWorldHeight);
    const worldWidth = cssWidth / scale;
    const worldHeight = cssHeight / scale;

    // Keep the ground surface above the thumb buttons so they never hide the runner or pits
    let bottomReserve = 0;
    if (this.touchControlsEnabled) {
      const rect = this.touchControlsEl.getBoundingClientRect();
      if (rect.height > 0) {
        const controlsTopFromBottom = cssHeight - rect.top + 10;
        bottomReserve = Math.max(0, controlsTopFromBottom / scale - 114);
      }
    }

    this.ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
    this.game.setViewport(worldWidth, worldHeight, bottomReserve);
  };

  private loop = (timestamp: number): void => {
    const rawDt = (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;

    const dt = Math.min(Math.max(rawDt, 0), 0.05);

    const inputSnap = this.input.consume();
    this.game.update(dt, inputSnap);
    this.renderer.render(this.ctx, this.game);

    const hudSnap = this.game.getHudSnapshot(this.input);
    this.syncUI(hudSnap);

    this.rafId = requestAnimationFrame(this.loop);
  };

  private syncUI(snap: HudSnapshot): void {
    const isPlaying = snap.state === 'PLAYING' || snap.state === 'LEVEL_TRANSITION';
    const isTitle = snap.state === 'TITLE';
    const isEnd = snap.state === 'GAME_OVER';

    this.titleOverlayEl.classList.toggle('hidden', !isTitle);
    this.hudEl.classList.toggle('hidden', !isPlaying);
    this.endOverlayEl.classList.toggle('hidden', !isEnd);

    // A hybrid device may only reveal touch on first tap
    if (!this.touchControlsEnabled && this.input.isTouchDevice) {
      this.setTouchControlsEnabled(true);
    }
    const showControls = this.touchControlsEnabled && snap.state === 'PLAYING';
    if (showControls !== this.touchControlsActive) {
      this.touchControlsActive = showControls;
      this.touchControlsEl.classList.toggle('active', showControls);
    }

    if (isPlaying) {
      this.syncHud(snap);
    }

    if (isEnd && snap.summary) {
      const renderKey = `${snap.summary.survivalSeconds}-${snap.summary.headline}`;
      if (renderKey !== this.lastEndRenderKey) {
        this.lastEndRenderKey = renderKey;
        this.endShownAt = performance.now();
        this.renderEndReport(snap);
      }
    } else {
      this.lastEndRenderKey = '';
    }
  }

  private syncHud(snap: HudSnapshot): void {
    // Hearts (rebuild only when the count changes)
    const heartsKey = `${snap.hearts}/${snap.maxHearts}`;
    if (heartsKey !== this.lastHeartsKey) {
      this.lastHeartsKey = heartsKey;
      let heartsHtml = '';
      for (let i = 0; i < snap.maxHearts; i++) {
        heartsHtml += `<span class="heart ${i >= snap.hearts ? 'lost' : ''}">❤️</span>`;
      }
      this.heartsEl.innerHTML = heartsHtml;
    }

    // Level pill
    if (this.levelBadgeEl.textContent !== snap.levelBadge) {
      this.levelBadgeEl.textContent = snap.levelBadge;
      this.levelBadgeEl.className = `level-badge level-${snap.level}`;
    }

    // Visual chase bar: runner icon slides toward the butterfly (no digits)
    const pct = Math.max(0, Math.min(100, snap.chaseProgress));
    this.chaseFillEl.style.width = `${pct.toFixed(1)}%`;
    this.chaseRunnerDotEl.style.left = `${Math.min(88, pct).toFixed(1)}%`;

    if (snap.muted !== this.lastMuted) {
      this.lastMuted = snap.muted;
      this.muteBtnEl.textContent = snap.muted ? '🔇' : '🔊';
    }

    // Active power-up pill (SPEED / JUMP)
    if (snap.activePowerUp) {
      const pu = snap.activePowerUp;
      this.powerUpBarEl.classList.remove('hidden');
      this.powerUpBarEl.style.borderColor = pu.color;
      this.powerUpIconEl.textContent = pu.icon;
      this.powerUpFillEl.style.width = `${(pu.ratio * 100).toFixed(1)}%`;
      this.powerUpFillEl.style.background = pu.color;
    } else {
      this.powerUpBarEl.classList.add('hidden');
    }
  }

  private renderEndReport(snap: HudSnapshot): void {
    const s = snap.summary;
    if (!s) return;
    this.endLineEl.textContent = s.headline;
    this.statLevelEl.textContent = String(s.levelReached);
    this.statFixedEl.textContent = String(s.fixedCount);
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleOrientationChange);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    this.input.destroy();
    this.audio.dispose();
  }
}

const app = new App();
window.addEventListener('beforeunload', () => app.dispose());
