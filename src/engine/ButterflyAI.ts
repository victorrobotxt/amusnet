import type { ButterflyState, TriggerProp } from '../types';

export class ButterflyAI {
  public state: ButterflyState;
  private dustTimer = 0;

  constructor() {
    this.state = this.createInitialState(1000, 600);
  }

  private createInitialState(worldWidth: number, groundY: number): ButterflyState {
    return {
      x: worldWidth * 0.82,
      y: groundY - 210,
      vx: 0,
      vy: 0,
      wingPhase: 0,
      hoverTime: 0,
      mode: 'CRUISE',
      targetX: worldWidth * 0.82,
      targetY: groundY - 210,
      swoopPropId: null,
      boopTimer: 0,
      snagTimer: 0,
      snagDuration: 1.5,
      dodgeTimer: 0,
      mischiefFlashTimer: 0,
      glowIntensity: 1.25,
      facing: 1,
    };
  }

  public reset(worldWidth: number, groundY: number): void {
    this.state = this.createInitialState(worldWidth, groundY);
    this.dustTimer = 0;
  }

  public enterCruise(): void {
    this.state.mode = 'CRUISE';
    this.state.swoopPropId = null;
    this.state.boopTimer = 0;
    this.state.snagTimer = 0;
    this.state.dodgeTimer = 0;
  }

  public assignSoloSwoop(propId: number): void {
    if (
      this.state.mode === 'CAUGHT' ||
      this.state.mode === 'ESCAPING' ||
      this.state.mode === 'SNAGGED'
    ) {
      return;
    }
    this.state.mode = 'SWOOP_TO_PROP';
    this.state.swoopPropId = propId;
    this.state.boopTimer = 0;
  }

  public snagInNet(duration: number): void {
    if (this.state.mode === 'CAUGHT' || this.state.mode === 'ESCAPING') return;
    this.state.mode = 'SNAGGED';
    this.state.swoopPropId = null;
    this.state.boopTimer = 0;
    this.state.dodgeTimer = 0;
    this.state.snagTimer = duration;
    this.state.snagDuration = duration;
    this.state.glowIntensity = 1.65;
  }

  public startDodgeTaunt(): void {
    this.state.mode = 'DODGE_TAUNT';
    this.state.swoopPropId = null;
    this.state.boopTimer = 0;
    this.state.snagTimer = 0;
    this.state.dodgeTimer = 0.9;
    this.state.mischiefFlashTimer = 0.45;
  }

  public markCaught(x: number, y: number): void {
    this.state.mode = 'CAUGHT';
    this.state.swoopPropId = null;
    this.state.snagTimer = 0;
    this.state.x = x;
    this.state.y = y;
    this.state.vx = 0;
    this.state.vy = 0;
  }

  public startEscape(targetX: number, targetY: number): void {
    this.state.mode = 'ESCAPING';
    this.state.targetX = targetX;
    this.state.targetY = targetY;
    this.state.facing = 1;
    this.state.mischiefFlashTimer = 0.35;
  }

  public updateTitle(
    dt: number,
    worldWidth: number,
    groundY: number,
    spawnDust: (x: number, y: number, intense: boolean) => void
  ): void {
    const s = this.state;
    s.hoverTime += dt;
    s.wingPhase += dt * 20;

    const cx = worldWidth * 0.69;
    const cy = groundY - 220;
    const desiredX = cx + Math.sin(s.hoverTime * 1.15) * Math.min(180, worldWidth * 0.15);
    const desiredY = cy + Math.sin(s.hoverTime * 2.3) * 52 + Math.cos(s.hoverTime * 0.9) * 20;

    const prevX = s.x;
    const prevY = s.y;
    const smooth = 1 - Math.exp(-dt * 6);
    s.x += (desiredX - s.x) * smooth;
    s.y += (desiredY - s.y) * smooth;
    s.vx = (s.x - prevX) / Math.max(dt, 0.001);
    s.vy = (s.y - prevY) / Math.max(dt, 0.001);
    s.facing = s.vx >= -15 ? 1 : -1;
    s.glowIntensity = 1.3 + Math.sin(s.hoverTime * 5) * 0.14;

    this.emitDust(dt, spawnDust, false);
  }

  public updateTransition(
    dt: number,
    netX: number,
    netY: number,
    spawnDust: (x: number, y: number, intense: boolean) => void
  ): void {
    const s = this.state;
    s.hoverTime += dt;
    if (s.mischiefFlashTimer > 0) {
      s.mischiefFlashTimer = Math.max(0, s.mischiefFlashTimer - dt);
    }

    if (s.mode === 'CAUGHT') {
      s.wingPhase += dt * 34;
      s.x = netX + Math.sin(s.hoverTime * 18) * 5;
      s.y = netY + Math.cos(s.hoverTime * 22) * 4;
      s.glowIntensity = 1.4;
      return;
    }

    if (s.mode === 'ESCAPING') {
      s.wingPhase += dt * 38;
      const prevX = s.x;
      const prevY = s.y;
      const smooth = 1 - Math.exp(-dt * 5.8);
      s.x += (s.targetX - s.x) * smooth;
      s.y += (s.targetY - s.y) * smooth + Math.sin(s.hoverTime * 14) * 32 * dt;
      s.vx = (s.x - prevX) / Math.max(dt, 0.001);
      s.vy = (s.y - prevY) / Math.max(dt, 0.001);
      s.facing = 1;
      s.glowIntensity = 1.65;
      this.emitDust(dt, spawnDust, true);
    }
  }

  public update(
    dt: number,
    worldWidth: number,
    groundY: number,
    balconyY: number,
    runnerX: number,
    chaseRatio: number,
    missDartOffset: number,
    props: TriggerProp[],
    onPropTapped: (prop: TriggerProp) => void,
    spawnDust: (x: number, y: number, intense: boolean) => void
  ): void {
    const s = this.state;
    s.hoverTime += dt;
    if (s.mischiefFlashTimer > 0) {
      s.mischiefFlashTimer = Math.max(0, s.mischiefFlashTimer - dt);
    }

    if (s.mode === 'CAUGHT') {
      s.wingPhase += dt * 28;
      return;
    }

    const prevX = s.x;
    const prevY = s.y;

    const clampedChase = Math.max(0, Math.min(1, chaseRatio));
    const farX = Math.min(worldWidth - 78, worldWidth * 0.85);
    const nearX = Math.min(farX - 40, runnerX + 106);
    const anchorX = Math.max(
      runnerX + 86,
      Math.min(worldWidth - 58, farX - (farX - nearX) * clampedChase + missDartOffset)
    );
    const anchorY = balconyY - 56 + clampedChase * 48;

    if (s.mode === 'SNAGGED') {
      // Visibly tangled in golden butterfly net & pulled steadily closer toward the runner!
      s.wingPhase += dt * 44;
      s.snagTimer -= dt;
      const jitterX = Math.sin(s.hoverTime * 42) * 8;
      const jitterY = Math.cos(s.hoverTime * 36) * 7;
      const desiredX = Math.max(runnerX + 95, anchorX - 44);
      const desiredY = Math.min(groundY - 125, anchorY + 24);
      const smooth = 1 - Math.exp(-dt * 8.5);
      s.x += (desiredX + jitterX - s.x) * smooth;
      s.y += (desiredY + jitterY - s.y) * smooth;
      s.glowIntensity = 1.65;
      this.emitDust(dt, spawnDust, true);

      if (s.snagTimer <= 0) {
        s.snagTimer = 0;
        s.mode = 'CRUISE';
      }
    } else if (s.mode === 'DODGE_TAUNT') {
      s.wingPhase += dt * 38;
      s.dodgeTimer -= dt;
      const t = 1 - Math.max(0, s.dodgeTimer) / 0.9;
      const loopX = anchorX + Math.sin(t * Math.PI * 2) * 85 + 70;
      const loopY = Math.max(95, groundY - 260 - Math.sin(t * Math.PI) * 95);
      const smooth = 1 - Math.exp(-dt * 11);
      s.x += (loopX - s.x) * smooth;
      s.y += (loopY - s.y) * smooth;
      s.glowIntensity = 1.8;
      this.emitDust(dt, spawnDust, true);

      if (s.dodgeTimer <= 0) {
        s.mode = 'CRUISE';
      }
    } else if (s.mode === 'SWOOP_TO_PROP') {
      s.wingPhase += dt * 32;
      const prop = props.find((p) => p.id === s.swoopPropId);

      if (!prop || prop.status === 'FIXED' || prop.status === 'MISSED') {
        s.mode = 'CRUISE';
        s.swoopPropId = null;
      } else {
        const tx = prop.x;
        const ty = prop.y - 22;
        const dx = tx - s.x;
        const dy = ty - s.y;
        const dist = Math.hypot(dx, dy);

        const speed = 1140;
        const step = speed * dt;
        if (dist <= Math.max(26, step)) {
          s.x = tx;
          s.y = ty;
          s.mischiefFlashTimer = 0.45;
          onPropTapped(prop);
          s.mode = 'BOOP';
          s.boopTimer = 0.16;
          s.glowIntensity = 1.95;
        } else {
          s.x += (dx / dist) * step;
          s.y += (dy / dist) * step;
          s.glowIntensity = 1.55;
        }
        this.emitDust(dt, spawnDust, true);
      }
    } else if (s.mode === 'BOOP') {
      s.wingPhase += dt * 36;
      s.boopTimer -= dt;
      s.y -= 75 * dt;
      s.glowIntensity = 1.85;

      if (s.boopTimer <= 0) {
        s.mode = 'CRUISE';
        s.swoopPropId = null;
      }
      this.emitDust(dt, spawnDust, true);
    } else {
      // CRUISE: bright glowing golden butterfly weaving visibly ahead of the runner
      s.wingPhase += dt * (20 + clampedChase * 8);
      const weaveAmp = 28 - clampedChase * 10;
      const desiredX = anchorX + Math.sin(s.hoverTime * 2.3) * weaveAmp;
      const desiredY =
        anchorY + Math.sin(s.hoverTime * 3.5) * 32 + Math.cos(s.hoverTime * 1.6) * 16;

      const smooth = 1 - Math.exp(-dt * 6.4);
      s.x += (desiredX - s.x) * smooth;
      s.y += (desiredY - s.y) * smooth;
      s.glowIntensity = 1.25 + clampedChase * 0.35 + Math.sin(s.hoverTime * 6.5) * 0.15;
      this.emitDust(dt, spawnDust, true);
    }

    s.vx = (s.x - prevX) / Math.max(dt, 0.001);
    s.vy = (s.y - prevY) / Math.max(dt, 0.001);
    s.facing = s.vx < -45 ? -1 : 1;
  }

  private emitDust(
    dt: number,
    spawnDust: (x: number, y: number, intense: boolean) => void,
    intense: boolean
  ): void {
    this.dustTimer += dt;
    const rate = intense ? 0.026 : 0.042;
    while (this.dustTimer >= rate) {
      this.dustTimer -= rate;
      spawnDust(
        this.state.x + (Math.random() - 0.5) * 18,
        this.state.y + (Math.random() - 0.5) * 14,
        intense
      );
    }
  }
}
