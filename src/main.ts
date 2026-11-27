import { AudioEngine } from './engine/AudioEngine';
import { Game } from './engine/Game';
import { Input } from './engine/Input';
import { Renderer } from './engine/Renderer';
import type { HudSnapshot } from './types';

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

  private touchHintsEl = requireEl<HTMLDivElement>('touch-hints');
  private touchHintLeftEl = requireEl<HTMLDivElement>('touch-hint-left');
  private touchHintRightEl = requireEl<HTMLDivElement>('touch-hint-right');

  private titleOverlayEl = requireEl<HTMLDivElement>('title-overlay');
  private endOverlayEl = requireEl<HTMLDivElement>('end-overlay');

  private endLineEl = requireEl<HTMLParagraphElement>('end-line');
  private statLevelEl = requireEl<HTMLDivElement>('stat-level');
  private statFixedEl = requireEl<HTMLDivElement>('stat-fixed');

  private portraitQuery = window.matchMedia('(orientation: portrait) and (pointer: coarse)');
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
    this.handleResize();
    window.addEventListener('resize', this.handleResize);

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

  private handleResize = (): void => {
    const cssWidth = Math.max(320, window.innerWidth);
    const cssHeight = Math.max(320, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

    this.canvas.width = Math.round(cssWidth * dpr);
    this.canvas.height = Math.round(cssHeight * dpr);

    const { minWorldWidth, baseWorldHeight } = this.game.config.physics;
    const scale = Math.min(cssWidth / minWorldWidth, cssHeight / baseWorldHeight);
    const worldWidth = cssWidth / scale;
    const worldHeight = cssHeight / scale;

    this.ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
    this.game.setViewport(worldWidth, worldHeight);
  };

  private loop = (timestamp: number): void => {
    const rawDt = (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;

    // Portrait phones show the rotate prompt — pause the game until it's landscape
    if (this.portraitQuery.matches) {
      this.input.consume();
      this.rafId = requestAnimationFrame(this.loop);
      return;
    }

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
    // Hearts
    let heartsHtml = '';
    for (let i = 0; i < snap.maxHearts; i++) {
      heartsHtml += `<span class="heart ${i >= snap.hearts ? 'lost' : ''}">❤️</span>`;
    }
    if (this.heartsEl.innerHTML !== heartsHtml) {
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

    this.muteBtnEl.textContent = snap.muted ? '🔇' : '🔊';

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

    // Mobile touch-zone hints
    const showHints =
      snap.isTouchDevice &&
      snap.state === 'PLAYING' &&
      (!snap.touchHintsSeen.left || !snap.touchHintsSeen.right);
    this.touchHintsEl.classList.toggle('hidden', !showHints);
    if (showHints) {
      this.touchHintLeftEl.classList.toggle('faded', snap.touchHintsSeen.left);
      this.touchHintRightEl.classList.toggle('faded', snap.touchHintsSeen.right);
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
    this.input.destroy();
    this.audio.dispose();
  }
}

const app = new App();
window.addEventListener('beforeunload', () => app.dispose());
