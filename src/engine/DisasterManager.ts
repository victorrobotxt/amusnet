import type {
  ActiveDisaster,
  ChaosLevel,
  DisasterHazard,
  EscalationFuse,
  GameConfig,
  GroundPit,
  LevelNumber,
  TriggerDefinition,
  TriggerType,
} from '../types';

export interface DisasterCallbacks {
  onDisasterErupt: (def: TriggerDefinition, newChaos: ChaosLevel) => void;
  onLightningStrike: (x: number, groundY: number) => void;
  onBrickImpact: (x: number, groundY: number) => void;
}

export class DisasterManager {
  private config: GameConfig;
  private triggerMap: Map<TriggerType, TriggerDefinition>;
  private callbacks: DisasterCallbacks;

  public chaosLevel: ChaosLevel = 0;
  public visualChaos = 0;
  public minChaosLevel: ChaosLevel = 0;

  public fuses: EscalationFuse[] = [];
  public activeDisasters: ActiveDisaster[] = [];
  public hazards: DisasterHazard[] = [];

  public tsunamiProgress = 0; // 0 = offscreen, 1 = crashes into runner (Level 3)
  public fireIntensity = 0;
  public floodLevel = 0;
  public quakeRumble = 0;
  public stormIntensity = 0;
  public lightningFlash = 0;

  public disastersTriggered: TriggerType[] = [];
  public lastDisasterTriggered: TriggerType | null = null;

  private nextId = 1;
  private quakeAlternate = false;

  constructor(
    config: GameConfig,
    triggers: TriggerDefinition[],
    callbacks: DisasterCallbacks
  ) {
    this.config = config;
    this.callbacks = callbacks;
    this.triggerMap = new Map(triggers.map((t) => [t.id, t]));
  }

  public reset(): void {
    this.chaosLevel = 0;
    this.visualChaos = 0;
    this.minChaosLevel = 0;
    this.fuses = [];
    this.activeDisasters = [];
    this.hazards = [];
    this.tsunamiProgress = 0;
    this.fireIntensity = 0;
    this.floodLevel = 0;
    this.quakeRumble = 0;
    this.stormIntensity = 0;
    this.lightningFlash = 0;
    this.disastersTriggered = [];
    this.lastDisasterTriggered = null;
    this.nextId = 1;
    this.quakeAlternate = false;
  }

  public clearForLevelTransition(): void {
    this.fuses = [];
    this.activeDisasters = [];
    this.hazards = [];
    this.fireIntensity = 0;
    this.floodLevel = 0;
    this.quakeRumble = 0;
    this.stormIntensity = 0;
    this.lightningFlash = 0;
    this.tsunamiProgress = 0;
  }

  public configureForLevel(level: LevelNumber): void {
    if (level === 1) {
      this.minChaosLevel = 0;
      this.chaosLevel = 0;
      this.tsunamiProgress = 0;
    } else if (level === 2) {
      this.minChaosLevel = 1;
      this.chaosLevel = 1;
      this.tsunamiProgress = 0;
    } else {
      // Level 3: Endless Chaos Climax — surging tsunami wave behind you!
      this.minChaosLevel = 3;
      this.chaosLevel = 3;
      this.tsunamiProgress = 0.28;
      this.lightningFlash = 0.7;
    }
  }

  public startFuse(type: TriggerType, durationOverride?: number): EscalationFuse {
    const duration = durationOverride ?? this.config.pacing.fuseDuration;
    const fuse: EscalationFuse = {
      id: this.nextId++,
      type,
      remaining: duration,
      duration,
    };
    this.fuses.push(fuse);

    if (this.chaosLevel === 3) {
      this.tsunamiProgress = Math.min(0.92, this.tsunamiProgress + 0.07);
    }

    return fuse;
  }

  public onTriggerFixed(): void {
    if (this.tsunamiProgress > 0) {
      const floor = this.minChaosLevel === 3 ? 0.18 : 0;
      this.tsunamiProgress = Math.max(floor, this.tsunamiProgress - 0.14);
    }
  }

  public onPlayerHurt(): void {
    if (this.chaosLevel === 3) {
      this.tsunamiProgress = Math.min(0.95, this.tsunamiProgress + 0.12);
    }
  }

  public pushBackTsunami(): void {
    this.tsunamiProgress = 0.32;
  }

  public triggerImmediateDisaster(
    type: TriggerType,
    worldWidth: number,
    groundY: number,
    runnerX: number,
    pits: GroundPit[]
  ): void {
    this.eruptDisaster(type, worldWidth, groundY, runnerX, pits);
  }

  public update(
    dt: number,
    scrollSpeed: number,
    worldWidth: number,
    groundY: number,
    runnerX: number,
    level: LevelNumber,
    level3Seconds: number,
    pits: GroundPit[],
    allowEruptions: boolean
  ): void {
    const chaosLerp = 1 - Math.exp(-dt * 2.0);
    this.visualChaos += (this.chaosLevel - this.visualChaos) * chaosLerp;
    if (Math.abs(this.chaosLevel - this.visualChaos) < 0.002) {
      this.visualChaos = this.chaosLevel;
    }

    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.4);
    }

    // 1. Update short escalation fuses (unfixed mischief -> full disaster!)
    if (allowEruptions) {
      for (let i = this.fuses.length - 1; i >= 0; i--) {
        const fuse = this.fuses[i];
        fuse.remaining -= dt;
        if (fuse.remaining <= 0) {
          this.fuses.splice(i, 1);
          this.eruptDisaster(fuse.type, worldWidth, groundY, runnerX, pits);
        }
      }
    }

    // 2. Update active disasters and spawn unmistakable hazards
    let targetFire = 0;
    let targetFlood = 0;
    let targetQuake = 0;
    let targetStorm = 0;

    for (let i = this.activeDisasters.length - 1; i >= 0; i--) {
      const dis = this.activeDisasters[i];
      dis.remaining -= dt;

      const elapsed = dis.duration - dis.remaining;
      const fadeIn = Math.min(1, elapsed / 0.8);
      const fadeOut = Math.min(1, Math.max(0, dis.remaining / 1.2));
      dis.intensity = Math.min(fadeIn, fadeOut);

      if (dis.type === 'fire') targetFire = Math.max(targetFire, dis.intensity);
      if (dis.type === 'hydrant') targetFlood = Math.max(targetFlood, dis.intensity);
      if (dis.type === 'brick') targetQuake = Math.max(targetQuake, dis.intensity);
      if (dis.type === 'wire') targetStorm = Math.max(targetStorm, dis.intensity);

      if (dis.remaining > 1.3) {
        dis.spawnTimer -= dt;
        if (dis.spawnTimer <= 0) {
          this.spawnDisasterHazard(dis.type, worldWidth, groundY, runnerX, pits);
          const levelFactor = level === 3 ? 0.85 : level === 2 ? 0.96 : 1.15;
          dis.spawnTimer = this.getHazardInterval(dis.type) * levelFactor;
        }
      }

      if (dis.remaining <= 0) {
        this.activeDisasters.splice(i, 1);
      }
    }

    const envLerp = 1 - Math.exp(-dt * 4.5);
    this.fireIntensity += (targetFire - this.fireIntensity) * envLerp;
    this.floodLevel += (targetFlood - this.floodLevel) * envLerp;
    this.quakeRumble += (targetQuake - this.quakeRumble) * envLerp;
    this.stormIntensity += (targetStorm - this.stormIntensity) * envLerp;

    // 3. Surging Foamy Tsunami Wave in Level 3 Chaos!
    if (level === 3 && allowEruptions) {
      const l3Pressure = Math.min(0.024, level3Seconds * 0.0003);
      const creepRate = this.tsunamiProgress < 0.45 ? 0.07 : 0.015 + l3Pressure;
      this.tsunamiProgress = Math.min(1.0, this.tsunamiProgress + creepRate * dt);
    } else if (this.tsunamiProgress > 0) {
      this.tsunamiProgress = Math.max(0, this.tsunamiProgress - 0.35 * dt);
    }

    // 4. Update all spawned hazards
    this.updateHazards(dt, scrollSpeed, groundY);
  }

  private eruptDisaster(
    type: TriggerType,
    worldWidth: number,
    groundY: number,
    runnerX: number,
    pits: GroundPit[]
  ): void {
    const def = this.triggerMap.get(type);
    if (!def) return;

    this.disastersTriggered.push(type);
    this.lastDisasterTriggered = type;

    if (this.chaosLevel < 3) {
      this.chaosLevel = (this.chaosLevel + 1) as ChaosLevel;
    } else {
      this.tsunamiProgress = Math.min(0.95, this.tsunamiProgress + 0.09);
    }

    const existing = this.activeDisasters.find((d) => d.type === type);
    if (existing) {
      existing.remaining = this.config.pacing.disasterDuration;
      existing.duration = this.config.pacing.disasterDuration;
    } else {
      this.activeDisasters.push({
        id: this.nextId++,
        type,
        remaining: this.config.pacing.disasterDuration,
        duration: this.config.pacing.disasterDuration,
        intensity: 0.25,
        spawnTimer: 1.0,
      });
    }

    this.spawnDisasterHazard(type, worldWidth, groundY, runnerX, pits);

    if (type === 'wire') {
      this.lightningFlash = 0.85;
    }

    this.callbacks.onDisasterErupt(def, this.chaosLevel);
  }

  private getHazardInterval(type: TriggerType): number {
    switch (type) {
      case 'fire':
        return 2.05;
      case 'hydrant':
        return 2.0;
      case 'brick':
        return 1.75;
      case 'wire':
        return 1.75;
    }
  }

  private overlapsPit(x: number, width: number, pits: GroundPit[]): boolean {
    const left = x - width * 0.5 - 80;
    const right = x + width * 0.5 + 80;
    for (const pit of pits) {
      if (right >= pit.x && left <= pit.x + pit.width) {
        return true;
      }
    }
    return false;
  }

  private spawnDisasterHazard(
    type: TriggerType,
    worldWidth: number,
    groundY: number,
    runnerX: number,
    pits: GroundPit[]
  ): void {
    if (type === 'fire') {
      // Never spawn street flames while a flood is active (no fire underwater!)
      if (this.floodLevel > 0.12 || this.activeDisasters.some((d) => d.type === 'hydrant')) return;
      // Spreading burning WILDFIRE WALL hazard!
      const spawnX = worldWidth + 95;
      if (this.overlapsPit(spawnX, 74, pits)) return;
      this.hazards.push({
        id: this.nextId++,
        kind: 'wildfire_wall',
        sourceDisaster: 'fire',
        x: spawnX,
        y: groundY - 34,
        vx: -25,
        vy: 0,
        width: 68,
        height: 68,
        telegraph: 0,
        maxTelegraph: 0,
        activeTime: 10,
        maxActiveTime: 10,
        phase: Math.random() * Math.PI * 2,
        hitPlayer: false,
      });
      return;
    }

    if (type === 'hydrant') {
      // Rolling foaming FLOOD WAVE CREST hazard!
      const spawnX = worldWidth + 95;
      if (this.overlapsPit(spawnX, 82, pits)) return;
      this.hazards.push({
        id: this.nextId++,
        kind: 'flood_surge',
        sourceDisaster: 'hydrant',
        x: spawnX,
        y: groundY - 28,
        vx: -95,
        vy: 0,
        width: 78,
        height: 46,
        telegraph: 0,
        maxTelegraph: 0,
        activeTime: 10,
        maxActiveTime: 10,
        phase: Math.random() * Math.PI * 2,
        hitPlayer: false,
      });
      return;
    }

    if (type === 'brick') {
      // Earthquake: alternates jagged street cracks + clearly telegraphed falling bricks!
      this.quakeAlternate = !this.quakeAlternate;
      const fissureX = worldWidth + 85;
      if (this.quakeAlternate && !this.overlapsPit(fissureX, 92, pits)) {
        this.hazards.push({
          id: this.nextId++,
          kind: 'quake_fissure',
          sourceDisaster: 'brick',
          x: fissureX,
          y: groundY - 4,
          vx: 0,
          vy: 0,
          width: 92,
          height: 28,
          telegraph: 0,
          maxTelegraph: 0,
          activeTime: 10,
          maxActiveTime: 10,
          phase: Math.random() * Math.PI * 2,
          hitPlayer: false,
        });
      } else {
        const targetX = Math.min(
          worldWidth - 110,
          Math.max(runnerX + 100, runnerX + 185 + (Math.random() - 0.5) * 140)
        );
        this.hazards.push({
          id: this.nextId++,
          kind: 'quake_brick',
          sourceDisaster: 'brick',
          x: targetX,
          y: -50,
          vx: 0,
          vy: 0,
          width: 48,
          height: 38,
          telegraph: 0.85,
          maxTelegraph: 0.85,
          activeTime: 2.0,
          maxActiveTime: 2.0,
          phase: Math.random() * Math.PI * 2,
          hitPlayer: false,
        });
      }
      return;
    }

    if (type === 'wire') {
      // Clearly telegraphed vertical cyan/white LIGHTNING BOLT strike!
      const targetX = Math.min(
        worldWidth - 100,
        Math.max(runnerX + 75, runnerX + 175 + (Math.random() - 0.5) * 150)
      );
      this.hazards.push({
        id: this.nextId++,
        kind: 'lightning_bolt',
        sourceDisaster: 'wire',
        x: targetX,
        y: 0,
        vx: 0,
        vy: 0,
        width: 36,
        height: groundY,
        telegraph: 0.8,
        maxTelegraph: 0.8,
        activeTime: 0.26,
        maxActiveTime: 0.26,
        phase: Math.random() * Math.PI * 2,
        hitPlayer: false,
      });
    }
  }

  private updateHazards(
    dt: number,
    scrollSpeed: number,
    groundY: number
  ): void {
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.phase += dt * 6.0;

      if (h.kind === 'wildfire_wall') {
        h.x += (h.vx - scrollSpeed) * dt;
        h.y = groundY - h.height * 0.5;
        if (h.x + h.width < -140) {
          this.hazards.splice(i, 1);
        }
        continue;
      }

      if (h.kind === 'flood_surge') {
        h.x += (h.vx - scrollSpeed * 0.8) * dt;
        const waterLift = this.floodLevel * 20;
        h.y = groundY - 22 - waterLift + Math.sin(h.phase * 1.4) * 4;
        if (h.x + h.width < -140) {
          this.hazards.splice(i, 1);
        }
        continue;
      }

      if (h.kind === 'quake_fissure') {
        h.x -= scrollSpeed * dt;
        h.y = groundY - 4;
        if (h.x + h.width < -140) {
          this.hazards.splice(i, 1);
        }
        continue;
      }

      if (h.kind === 'quake_brick') {
        if (h.telegraph > 0) {
          h.telegraph -= dt;
          h.x -= scrollSpeed * 0.22 * dt;
          if (h.telegraph <= 0) {
            h.vy = 940;
          }
        } else {
          h.x -= scrollSpeed * 0.22 * dt;
          h.y += h.vy * dt;
          if (h.y + h.height * 0.5 >= groundY) {
            this.callbacks.onBrickImpact(h.x, groundY);
            this.hazards.splice(i, 1);
          }
        }
        continue;
      }

      if (h.kind === 'lightning_bolt') {
        h.height = groundY;
        if (h.telegraph > 0) {
          h.telegraph -= dt;
          h.x -= scrollSpeed * 0.12 * dt;
          if (h.telegraph <= 0) {
            this.lightningFlash = 0.78;
            this.callbacks.onLightningStrike(h.x, groundY);
          }
        } else {
          h.activeTime -= dt;
          if (h.activeTime <= 0) {
            this.hazards.splice(i, 1);
          }
        }
      }
    }
  }
}
