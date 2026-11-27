import configData from '../data/config.json';
import triggersData from '../data/triggers.json';
import type {
  ActivePowerUp,
  BalconyPlatform,
  BannerAlert,
  BirdAltitude,
  BirdSpecies,
  ChaosLevel,
  DefeatCause,
  DisasterHazard,
  FloatingCallout,
  FlyingBird,
  GameConfig,
  GameState,
  GroundPit,
  HudSnapshot,
  LevelNumber,
  LevelPacingSpec,
  LevelTransitionState,
  Particle,
  PowerUpItem,
  PowerUpKind,
  RunSummary,
  RunnerState,
  ThrownNetProjectile,
  Tier,
  TriggerDefinition,
  TriggerProp,
  TriggerType,
} from '../types';
import { AudioEngine } from './AudioEngine';
import { ButterflyAI } from './ButterflyAI';
import { DisasterManager } from './DisasterManager';
import { Input, type InputSnapshot } from './Input';

const POWERUP_META: Record<
  PowerUpKind,
  { icon: string; label: string; color: string; shortCallout: string }
> = {
  speed: {
    icon: '⚡',
    label: 'SPEED',
    color: '#00E5FF',
    shortCallout: '⚡ SPEED!',
  },
  jump: {
    icon: '👟',
    label: 'JUMP',
    color: '#84CC16',
    shortCallout: '👟 JUMP!',
  },
  net_throw: {
    icon: '🕸️',
    label: 'NET!',
    color: '#FACC15',
    shortCallout: '🕸️ NET!',
  },
  heart: {
    icon: '❤️',
    label: 'HEART',
    color: '#FF4D6D',
    shortCallout: '+1 ♥',
  },
};

export class Game {
  public readonly config: GameConfig = configData as GameConfig;
  public readonly triggers: TriggerDefinition[] = triggersData as TriggerDefinition[];
  public readonly triggerMap: Map<TriggerType, TriggerDefinition>;

  public readonly audio: AudioEngine;
  public readonly butterfly: ButterflyAI;
  public readonly disasters: DisasterManager;

  public state: GameState = 'TITLE';
  public level: LevelNumber = 1;
  public visualLevel = 0; // smooth 0..2 for level palette transitions

  // Physical chase progress (0..100 used visually for Chase Bar & screen distance)
  public chaseProgress = 0;
  public visualChaseProgress = 0;

  // World coordinate system (1280x720 virtual baseline)
  public worldWidth = 1280;
  public worldHeight = 720;
  public groundY = 606;
  public balconyY = 450;

  public runner: RunnerState;
  public balconies: BalconyPlatform[] = [];
  public groundPits: GroundPit[] = [];
  public birds: FlyingBird[] = [];
  public powerUps: PowerUpItem[] = [];
  public activePowerUp: ActivePowerUp | null = null;
  public thrownNets: ThrownNetProjectile[] = [];
  public props: TriggerProp[] = [];
  public particles: Particle[] = [];
  public callouts: FloatingCallout[] = [];
  public banner: BannerAlert | null = null;

  public scrollDistance = 0;
  public scrollSpeed = 295;
  public elapsedTime = 0;
  public runTime = 0;
  public levelTime = 0;
  public level3Time = 0;
  public level3Dodges = 0;

  public transition: LevelTransitionState | null = null;

  public hearts = 3;
  public streak = 0;
  public fixedCount = 0;
  public missedCount = 0;

  public hitstopTimer = 0;
  public shakeTime = 0;
  public shakeMagnitude = 0;
  public missDartOffset = 0;
  public dashBufferTimer = 0;
  public speedEffectRatio = 0; // 0..1 for motion lines
  public netPullTimer = 0; // 1.5s pull after thrown net snags butterfly

  private nextBalconyId = 1;
  private nextPropId = 1;
  private nextPitId = 1;
  private nextBirdId = 1;
  private nextPowerUpId = 1;
  private nextThrownNetId = 1;

  private eventCount = 0;
  private nextEventTimer = 1.6;
  private nextPitTimer = 5.6;
  private nextBirdTimer = 4.5;
  private nextPowerUpTimer = 9.0;
  private nextL3ChaosTimer = 9.0;
  private nextHeartTimer = 10.0;
  private heartsLeftThisLevel = 1;
  private dodgeCooldown = 0;

  private lastEventType: TriggerType | null = null;
  private lastPowerUpKind: PowerUpKind | null = null;
  private lastDamageSource: DefeatCause = null;
  private summary: RunSummary | null = null;
  private endScreenLockTimer = 0;

  private readonly styles: BalconyPlatform['style'][] = [
    'awning_red',
    'brick_terrace',
    'awning_teal',
    'wood_balcony',
  ];

  constructor(audio: AudioEngine) {
    this.audio = audio;
    this.triggerMap = new Map(this.triggers.map((t) => [t.id, t]));
    this.butterfly = new ButterflyAI();
    this.disasters = new DisasterManager(this.config, this.triggers, {
      onDisasterErupt: (def, newChaos) => this.handleDisasterErupt(def, newChaos),
      onLightningStrike: (x, gy) => this.handleLightningStrike(x, gy),
      onBrickImpact: (x, gy) => this.handleBrickImpact(x, gy),
    });

    this.runner = this.createInitialRunner();
    this.seedInitialBalconies();
    this.butterfly.reset(this.worldWidth, this.groundY);
  }

  public getCurrentLevelSpec(): LevelPacingSpec {
    return (
      this.config.pacing.levels.find((l) => l.level === this.level) ??
      this.config.pacing.levels[0]
    );
  }

  /**
   * @param bottomReserve extra world units kept clear below the ground surface
   *   (e.g. for on-screen thumb controls) so they sit on the road, not over the action.
   */
  public setViewport(worldWidth: number, worldHeight: number, bottomReserve = 0): void {
    const prevGroundY = this.groundY;
    this.worldWidth = worldWidth;
    this.worldHeight = worldHeight;

    const aspect = worldWidth / Math.max(1, worldHeight);
    const reservedGroundY = worldHeight - 114 - Math.max(0, bottomReserve);
    if (aspect < 0.95) {
      this.groundY = Math.round(Math.min(worldHeight * 0.78, reservedGroundY));
    } else {
      this.groundY = Math.round(reservedGroundY);
    }
    this.balconyY = this.groundY - this.config.physics.balconyHeight;

    const dy = this.groundY - prevGroundY;
    const newBaseX = Math.round(Math.min(250, Math.max(142, worldWidth * 0.19)));

    this.runner.baseX = newBaseX;
    this.runner.x = newBaseX + this.runner.chaseOffset + this.runner.dashOffset;
    if (dy !== 0) {
      this.runner.y += dy;
      for (const node of this.runner.scarf) {
        node.y += dy;
      }
      for (const b of this.balconies) {
        b.y = this.balconyY;
      }
      for (const p of this.props) {
        p.y += dy;
      }
      for (const bird of this.birds) {
        bird.y += dy;
        bird.baseY += dy;
      }
      for (const pu of this.powerUps) {
        pu.y += dy;
        pu.baseY += dy;
      }
      for (const tn of this.thrownNets) {
        tn.y += dy;
        tn.startY += dy;
      }
      for (const h of this.disasters.hazards) {
        if (h.kind !== 'lightning_bolt') {
          h.y += dy;
        }
      }
      this.butterfly.state.y += dy;
    }

    if (this.state === 'TITLE') {
      this.runner.y = this.groundY;
      this.resetScarfNodes();
    }
  }

  public startRun(startLevel: LevelNumber = 1): void {
    this.state = 'PLAYING';
    this.level = startLevel;
    this.visualLevel = startLevel - 1;
    this.summary = null;
    this.transition = null;
    this.endScreenLockTimer = 0;

    this.chaseProgress = 0;
    this.visualChaseProgress = 0;
    this.scrollDistance = 0;
    this.runTime = 0;
    this.levelTime = 0;
    this.level3Time = 0;
    this.level3Dodges = 0;

    this.hearts = this.config.physics.maxHearts;
    this.streak = 0;
    this.fixedCount = 0;
    this.missedCount = 0;

    this.hitstopTimer = 0;
    this.shakeTime = 0;
    this.shakeMagnitude = 0;
    this.missDartOffset = 0;
    this.dashBufferTimer = 0;
    this.speedEffectRatio = 0;
    this.netPullTimer = 0;
    this.dodgeCooldown = 0;

    this.lastEventType = null;
    this.lastPowerUpKind = null;
    this.lastDamageSource = null;

    this.props = [];
    this.groundPits = [];
    this.birds = [];
    this.powerUps = [];
    this.activePowerUp = null;
    this.thrownNets = [];
    this.particles = [];
    this.callouts = [];

    this.runner = this.createInitialRunner();
    this.balconies = [];
    this.seedInitialBalconies();

    this.disasters.reset();
    this.butterfly.reset(this.worldWidth, this.groundY);

    this.setupLevelTimers(startLevel);
    this.disasters.configureForLevel(startLevel);

    const spec = this.getCurrentLevelSpec();
    this.scrollSpeed = spec.baseScrollSpeed;
    this.banner = {
      text: spec.badgeText,
      subtext: spec.subtitle,
      color: startLevel === 1 ? '#1FE066' : startLevel === 2 ? '#F97316' : '#FF1E2D',
      life: 2.0,
      maxLife: 2.0,
    };

    this.audio.unlock();
    this.audio.resetRunAudio();
    this.audio.setLevel(startLevel);
    this.audio.setChaosLevel(this.disasters.chaosLevel);
    this.audio.setMusicActive(true);
  }

  private setupLevelTimers(level: LevelNumber): void {
    const spec =
      this.config.pacing.levels.find((l) => l.level === level) ??
      this.config.pacing.levels[0];

    this.levelTime = 0;
    this.eventCount = 0;
    this.nextEventTimer =
      level === 1 ? this.config.pacing.firstTriggerDelay : 1.7;
    this.nextPitTimer = this.randRange(spec.pitIntervalMin, spec.pitIntervalMax) * 0.78;
    this.nextBirdTimer = this.randRange(spec.birdIntervalMin, spec.birdIntervalMax) * 0.72;
    // First independent power-up appears cleanly around 8.5–11s, then every 11–16s!
    this.nextPowerUpTimer = level === 1 ? 8.5 : 9.5;
    this.nextL3ChaosTimer = 7.5;
    // 1–2 rare heart pickups per level (Level 3 is endless: one every ~20s)
    this.heartsLeftThisLevel = level === 3 ? Number.POSITIVE_INFINITY : Math.random() < 0.5 ? 1 : 2;
    this.nextHeartTimer = this.randRange(9, 13);
  }

  public returnToTitle(): void {
    this.state = 'TITLE';
    this.level = 1;
    this.visualLevel = 0;
    this.chaseProgress = 0;
    this.visualChaseProgress = 0;
    this.summary = null;
    this.transition = null;
    this.disasters.reset();
    this.props = [];
    this.groundPits = [];
    this.birds = [];
    this.powerUps = [];
    this.activePowerUp = null;
    this.thrownNets = [];
    this.particles = [];
    this.callouts = [];
    this.banner = null;
    this.runner = this.createInitialRunner();
    this.balconies = [];
    this.seedInitialBalconies();
    this.butterfly.reset(this.worldWidth, this.groundY);
    this.audio.setMusicActive(false);
  }

  public update(dt: number, input: InputSnapshot): void {
    this.elapsedTime += dt;

    if (input.mutePressed) {
      this.audio.unlock();
      this.audio.toggleMute();
    }

    // Smooth atmospheric backdrop crossfade across the 3 levels (0 -> 1 -> 2)
    const targetVisualLevel = this.level - 1;
    const lvlLerp = 1 - Math.exp(-dt * 2.4);
    this.visualLevel += (targetVisualLevel - this.visualLevel) * lvlLerp;
    if (Math.abs(targetVisualLevel - this.visualLevel) < 0.002) {
      this.visualLevel = targetVisualLevel;
    }

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
    }

    if (this.banner) {
      this.banner.life -= dt;
      if (this.banner.life <= 0) {
        this.banner = null;
      }
    }

    this.updateParticles(dt);
    this.updateCallouts(dt);

    if (this.state === 'TITLE') {
      if (input.jumpPressed) {
        this.startRun(1);
        return;
      }
      this.updateTitle(dt);
      return;
    }

    if (this.state === 'GAME_OVER') {
      if (this.endScreenLockTimer > 0) {
        this.endScreenLockTimer -= dt;
      } else if (input.restartPressed || input.jumpPressed) {
        this.startRun(1);
        return;
      }
      this.scrollDistance += 45 * dt;
      this.butterfly.state.wingPhase += dt * 15;
      return;
    }

    if (this.state === 'LEVEL_TRANSITION') {
      this.updateLevelTransition(dt);
      return;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    this.updatePlaying(dt, input);
  }

  private updateTitle(dt: number): void {
    const gentleSpeed = 115;
    this.scrollDistance += gentleSpeed * dt;
    this.scrollBalconies(gentleSpeed * dt);
    this.ensureBalconyCoverage();

    this.runner.y = this.groundY;
    this.runner.grounded = true;
    this.runner.expression = 'happy';
    this.runner.runCycle += dt * 7.5;
    this.updateScarf(dt, gentleSpeed);

    this.butterfly.updateTitle(dt, this.worldWidth, this.groundY, (x, y, intense) =>
      this.spawnButterflyDust(x, y, intense)
    );
  }

  private updatePlaying(dt: number, input: InputSnapshot): void {
    const spec = this.getCurrentLevelSpec();

    this.runTime += dt;
    this.levelTime += dt;
    if (this.level === 3) {
      this.level3Time += dt;
    }

    if (this.dodgeCooldown > 0) {
      this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);
    }

    // Active Power-Up (SPEED / JUMP) + NET! Snag Pull
    this.updateActivePowerUp(dt);
    this.updateNetSnagPull(dt);

    // Smooth scroll speed
    const responsiveScale = Math.min(1, Math.max(0.78, this.worldWidth / 1120));
    const rawSpeed = Math.min(
      spec.maxScrollSpeed,
      spec.baseScrollSpeed + this.levelTime * spec.speedRampPerSecond
    );
    const floodDrag = this.runner.inFloodWater
      ? this.config.pacing.floodDragMultiplier
      : 1.0;
    const speedMult = this.activePowerUp?.kind === 'speed' ? 1.38 : 1.0;
    this.scrollSpeed = rawSpeed * responsiveScale * floodDrag * speedMult;

    const targetSpeedVis = this.activePowerUp?.kind === 'speed' ? 1 : 0;
    this.speedEffectRatio += (targetSpeedVis - this.speedEffectRatio) * Math.min(1, dt * 8);

    const dx = this.scrollSpeed * dt;
    this.scrollDistance += dx;

    // Steady passive closing-in keeps every level short and punchy
    this.addChaseProgress(spec.passiveChaseGain * dt);

    // Smooth visual chase progress interpolation for physical screen gap & Chase Bar
    this.visualChaseProgress +=
      (this.chaseProgress - this.visualChaseProgress) * (1 - Math.exp(-dt * 5.2));

    if (this.missDartOffset > 0) {
      this.missDartOffset = Math.max(0, this.missDartOffset - dt * 48);
    }

    // 1. Scroll & maintain Balconies + Ground Pits
    this.scrollBalconies(dx);
    this.ensureBalconyCoverage();
    this.updateGroundPits(dt, dx);

    // 2. Update Runner physics, jump, slide, pit rescue, net swipe
    this.updateRunner(dt, input);

    // 3. Direct Butterfly Mischiefs, Pits & Birds, and Independent Power-Ups
    this.updateEventDirector(dt, spec);
    this.updateObstacleDirectors(dt, spec);
    this.updatePowerUpDirector(dt);
    this.updateHeartDirector(dt);

    this.updateProps(dt, dx);
    this.updateBirds(dt, dx);
    this.updatePowerUps(dt, dx);
    this.updateThrownNets(dt);

    // 4. Update Butterfly AI (physically closes gap based on visualChaseProgress!)
    this.butterfly.update(
      dt,
      this.worldWidth,
      this.groundY,
      this.balconyY,
      this.runner.x,
      this.visualChaseProgress / 100,
      this.missDartOffset,
      this.props,
      (prop) => this.onButterflyTappedProp(prop),
      (x, y, intense) => this.spawnButterflyDust(x, y, intense)
    );

    // 5. Update Disasters, Escalation & Surging Tsunami
    this.disasters.update(
      dt,
      this.scrollSpeed,
      this.worldWidth,
      this.groundY,
      this.runner.x,
      this.level,
      this.level3Time,
      this.groundPits,
      true
    );
    this.audio.setChaosLevel(this.disasters.chaosLevel);
    this.extinguishSubmergedFires();

    // Level 3 periodic compounding storm chaos!
    if (this.level === 3) {
      this.nextL3ChaosTimer -= dt;
      if (this.nextL3ChaosTimer <= 0) {
        if (this.disasters.activeDisasters.length < 3) {
          const chaosTypes: TriggerType[] = ['fire', 'hydrant', 'brick', 'wire'];
          const pick = chaosTypes[Math.floor(Math.random() * chaosTypes.length)];
          this.disasters.startFuse(pick, 1.8);
        }
        this.nextL3ChaosTimer = Math.max(6.2, 10.5 - this.level3Time * 0.08);
      }
    }

    // 6. Check Fresh Mischief Fixes & Power-Up Collections
    this.checkTriggerFixes();
    this.checkPowerUpCollections();

    // 7. Check Level Catch (L1/L2) OR Level 3 Sly Dodge!
    this.checkChaseMilestones();

    // 8. Check Birds, Disaster Hazards & Level 3 Surging Tsunami Wave
    if (this.state === 'PLAYING') {
      this.checkBirdCollisions();
      this.checkHazardCollisions();

      if (this.level === 3 && this.disasters.tsunamiProgress >= 0.96) {
        this.disasters.pushBackTsunami();
        if (this.runner.invulnTimer <= 0) {
          this.damageRunner('tsunami', 'WAVE HIT!');
        }
      }
    }

    this.spawnAmbientWeather(dt);
  }

  private updateActivePowerUp(dt: number): void {
    const pu = this.activePowerUp;
    if (!pu) return;

    if (pu.kind === 'speed') {
      // Smoothly surges runner visibly closer to the butterfly across 3.5s!
      const gainRate =
        this.config.pacing.speedProgressGain / this.config.pacing.speedDuration;
      this.addChaseProgress(gainRate * dt);

      if (Math.random() < dt * 42) {
        this.particles.push({
          x: this.runner.x - 10,
          y: this.runner.y - 8,
          vx: -260 - Math.random() * 140,
          vy: -20 - Math.random() * 60,
          size: 4 + Math.random() * 3.5,
          alpha: 0.95,
          life: 0.28,
          maxLife: 0.28,
          color: Math.random() < 0.55 ? '#00E5FF' : '#FEF08A',
          shape: 'spark',
          rotation: 0,
          vRot: 0,
          gravity: 0,
        });
      }
    }

    pu.remaining -= dt;
    if (pu.remaining <= 0) {
      this.activePowerUp = null;
    }
  }

  private updateNetSnagPull(dt: number): void {
    if (this.netPullTimer <= 0) return;

    const step = Math.min(dt, this.netPullTimer);
    this.netPullTimer = Math.max(0, this.netPullTimer - dt);

    const pullRate =
      this.config.pacing.netSnagProgressGain / this.config.pacing.netSnagDuration;
    this.addChaseProgress(pullRate * step);
    this.missDartOffset = Math.max(0, this.missDartOffset - dt * 160);

    // Golden pull-spark stream from snagged butterfly toward runner!
    if (Math.random() < dt * 28) {
      const b = this.butterfly.state;
      const dx = this.runner.x - b.x;
      const dy = this.runner.y - 40 - b.y;
      const dist = Math.hypot(dx, dy) || 1;
      this.particles.push({
        x: b.x + (Math.random() - 0.5) * 24,
        y: b.y + (Math.random() - 0.5) * 20,
        vx: (dx / dist) * 290,
        vy: (dy / dist) * 290,
        size: 3.5 + Math.random() * 3,
        alpha: 0.95,
        life: 0.35,
        maxLife: 0.35,
        color: Math.random() < 0.5 ? '#FACC15' : '#FFFFFF',
        shape: 'star',
        rotation: Math.random() * Math.PI,
        vRot: 6,
        gravity: 0,
      });
    }
  }

  public addChaseProgress(delta: number): void {
    this.chaseProgress = Math.max(0, Math.min(100, this.chaseProgress + delta));
  }

  private checkChaseMilestones(): void {
    if (this.state !== 'PLAYING') return;

    // LEVEL 3: Whenever you near the butterfly (>82%), it slyly dodges and sparks fresh chaos!
    if (this.level === 3 && this.chaseProgress >= 82 && this.dodgeCooldown <= 0) {
      this.level3Dodges++;
      this.dodgeCooldown = 4.4;
      this.netPullTimer = 0;
      this.chaseProgress = 54;
      this.missDartOffset = 72;
      this.butterfly.startDodgeTaunt();
      this.audio.playCheekyDodge();
      this.triggerShake(9, 0.26);

      const taunts = ['NICE TRY!', 'TOO SLOW!', 'CHAOS!', 'NOPE!'];
      const text = taunts[(this.level3Dodges - 1) % taunts.length];
      this.callouts.push({
        x: Math.min(this.worldWidth - 110, this.butterfly.state.x),
        y: Math.max(105, this.butterfly.state.y - 38),
        vy: -58,
        text,
        color: '#FF1E2D',
        scale: 1.3,
        life: 1.15,
        maxLife: 1.15,
      });

      // Spark fresh chaos immediately!
      const pool: TriggerType[] = ['fire', 'wire', 'hydrant', 'brick'];
      const chaosType = pool[this.level3Dodges % pool.length];
      this.disasters.triggerImmediateDisaster(
        chaosType,
        this.worldWidth,
        this.groundY,
        this.runner.x,
        this.groundPits
      );
      this.spawnBirdFormation(true);
      return;
    }

    if (this.level === 3 && this.chaseProgress >= 92) {
      this.chaseProgress = 76;
      return;
    }

    // LEVEL 1 & LEVEL 2: REACH 100% -> PHYSICALLY LUNGE AND CATCH THE BUTTERFLY!
    if ((this.level === 1 || this.level === 2) && this.chaseProgress >= 100) {
      this.startLevelTransition(this.level);
    }
  }

  private startLevelTransition(completedLevel: 1 | 2): void {
    this.state = 'LEVEL_TRANSITION';
    const nextLevel: 2 | 3 = completedLevel === 1 ? 2 : 3;
    const duration = this.config.pacing.levelTransitionDuration; // snappy 1.5s!

    this.transition = {
      completedLevel,
      nextLevel,
      elapsed: 0,
      duration,
      escaped: false,
      stormTriggered: false,
    };

    this.netPullTimer = 0;
    this.props = [];
    this.birds = [];
    this.groundPits = [];
    this.powerUps = [];
    this.thrownNets = [];
    this.activePowerUp = null;
    this.disasters.clearForLevelTransition();

    this.runner.y = this.groundY;
    this.runner.vy = 0;
    this.runner.grounded = true;
    this.runner.onBalcony = false;
    this.runner.fallingInPit = false;
    this.runner.slideTimer = 0;
    this.runner.dashTimer = 0;
    this.runner.dashOffset = 38; // Visible physical lunge forward!
    this.runner.invulnTimer = 0;
    this.runner.expression = 'victory';
    this.runner.x = this.runner.baseX + this.runner.chaseOffset + this.runner.dashOffset;

    this.butterfly.markCaught(this.runner.x + 36, this.runner.y - 100);
    this.audio.playLevelClear();
    this.triggerShake(8, 0.2);

    this.banner = {
      text: `LEVEL ${completedLevel} CLEAR!`,
      subtext:
        completedLevel === 1 ? 'Wait… it wiggled free!' : 'Brace for total chaos!',
      color: '#FACC15',
      life: 1.45,
      maxLife: 1.45,
    };

    this.spawnCelebrationConfetti(this.runner.x + 30, this.runner.y - 88, 56);
  }

  private updateLevelTransition(dt: number): void {
    const tr = this.transition;
    if (!tr) return;

    tr.elapsed += dt;
    this.runner.dashOffset += (0 - this.runner.dashOffset) * Math.min(1, dt * 6);
    this.runner.x = this.runner.baseX + this.runner.chaseOffset + this.runner.dashOffset;
    this.updateScarf(dt, 60);

    const netX = this.runner.x + 36;
    const netY = this.runner.y - 100;
    this.butterfly.updateTransition(dt, netX, netY, (x, y, intense) =>
      this.spawnButterflyDust(x, y, intense)
    );

    // At 0.92s of the snappy 1.5s transition: butterfly wiggles free!
    if (!tr.escaped && tr.elapsed >= 0.92) {
      tr.escaped = true;
      this.runner.expression = 'surprised';
      this.runner.squashX = 0.88;
      this.runner.squashY = 1.15;

      this.butterfly.startEscape(this.worldWidth * 0.85, this.groundY - 220);
      this.audio.playButterflyEscape(tr.completedLevel === 2);

      this.callouts.push({
        x: netX + 16,
        y: netY - 28,
        vy: -55,
        text: 'ESCAPED!',
        color: '#FF1E2D',
        scale: 1.25,
        life: 0.95,
        maxLife: 0.95,
      });

      if (tr.completedLevel === 2 && !tr.stormTriggered) {
        tr.stormTriggered = true;
        this.disasters.lightningFlash = 0.9;
        this.triggerShake(13, 0.35);
        this.level = 3; // begin dark storm backdrop fade right away
      }
    }

    if (tr.elapsed >= tr.duration) {
      this.advanceToLevel(tr.nextLevel);
    }
  }

  private advanceToLevel(nextLevel: 2 | 3): void {
    this.transition = null;
    this.state = 'PLAYING';
    this.level = nextLevel;
    this.chaseProgress = 0;
    this.visualChaseProgress = 0;
    this.hearts = this.config.physics.maxHearts;
    this.runner.expression = 'focused';
    this.runner.chaseOffset = 0;
    this.runner.dashOffset = 0;
    this.butterfly.enterCruise();

    this.setupLevelTimers(nextLevel);
    this.disasters.configureForLevel(nextLevel);
    this.audio.setLevel(nextLevel);
    this.audio.setChaosLevel(this.disasters.chaosLevel);

    const spec = this.getCurrentLevelSpec();
    this.scrollSpeed = spec.baseScrollSpeed;
    this.banner = {
      text: spec.badgeText,
      subtext: spec.subtitle,
      color: nextLevel === 2 ? '#F97316' : '#FF1E2D',
      life: 2.0,
      maxLife: 2.0,
    };

    if (nextLevel === 3) {
      this.disasters.startFuse('wire', 2.0);
    }
  }

  // ==================== RUNNER PHYSICS + PITS ====================

  private isOverPit(x: number): GroundPit | null {
    const lipForgiveness = 12;
    for (const pit of this.groundPits) {
      if (x >= pit.x + lipForgiveness && x <= pit.x + pit.width - lipForgiveness) {
        return pit;
      }
    }
    return null;
  }

  private updateRunner(dt: number, input: InputSnapshot): void {
    const r = this.runner;
    const p = this.config.physics;
    const hasJumpBoost = this.activePowerUp?.kind === 'jump';
    const hasSpeedBoost = this.activePowerUp?.kind === 'speed';

    if (r.coyoteTimer > 0) r.coyoteTimer = Math.max(0, r.coyoteTimer - dt);
    if (r.jumpBufferTimer > 0) r.jumpBufferTimer = Math.max(0, r.jumpBufferTimer - dt);
    if (r.dropThroughTimer > 0) r.dropThroughTimer = Math.max(0, r.dropThroughTimer - dt);
    if (r.dashCooldown > 0) r.dashCooldown = Math.max(0, r.dashCooldown - dt);
    if (r.invulnTimer > 0) r.invulnTimer = Math.max(0, r.invulnTimer - dt);
    if (r.hurtRecoilTimer > 0) r.hurtRecoilTimer = Math.max(0, r.hurtRecoilTimer - dt);
    if (this.dashBufferTimer > 0) this.dashBufferTimer = Math.max(0, this.dashBufferTimer - dt);

    r.squashX += (1 - r.squashX) * Math.min(1, dt * 15);
    r.squashY += (1 - r.squashY) * Math.min(1, dt * 15);

    if (input.jumpPressed) {
      r.jumpBufferTimer = p.jumpBufferTime;
    }
    if (input.dashPressed) {
      this.dashBufferTimer = 0.095;
    }

    // Trigger Net Swipe
    if (this.dashBufferTimer > 0 && r.dashCooldown <= 0 && r.dashTimer <= 0 && !r.fallingInPit) {
      this.dashBufferTimer = 0;
      r.dashTimer = p.dashDuration;
      r.dashCooldown = p.dashCooldown;
      r.slideTimer = 0;
      r.squashX = 1.24;
      r.squashY = 0.84;
      if (r.vy > 120) {
        r.vy *= 0.35;
      }
      this.audio.playNetDash();
      this.spawnNetDashBurst(r.x + 32, r.y - r.height * 0.55);
    }

    // Down: Drop through balcony / Fast-fall / Street Slide (duck under mid-height birds)
    r.slideHeld = input.downHeld;
    if (input.downPressed && !r.fallingInPit) {
      if (r.onBalcony || !r.grounded) {
        r.dropThroughTimer = p.dropThroughDuration;
        if (r.onBalcony) {
          r.grounded = false;
          r.onBalcony = false;
          r.y += 6;
        }
        r.vy = Math.max(r.vy, p.fastFallVelocity);
        r.squashX = 0.84;
        r.squashY = 1.2;
      } else {
        r.slideTimer = p.slideDuration;
        r.squashX = 1.26;
        r.squashY = 0.64;
        this.audio.playSlide();
        this.spawnDustPuffs(r.x - 10, r.y, 4);
      }
    }

    if (r.slideTimer > 0) {
      r.slideTimer = Math.max(0, r.slideTimer - dt);
      if (r.slideHeld && r.grounded && !r.onBalcony) {
        r.slideTimer = Math.max(r.slideTimer, 0.06);
      }
    }
    const isSliding = r.slideTimer > 0 && r.grounded && !r.onBalcony;
    r.height = isSliding ? p.runnerSlideHeight : p.runnerHeight;

    // Jump / Double Jump (supercharged with JUMP power-up!)
    if (r.jumpBufferTimer > 0 && !r.fallingInPit) {
      if (r.grounded || r.coyoteTimer > 0) {
        r.vy = hasJumpBoost ? p.springJumpVelocity : p.jumpVelocity;
        r.grounded = false;
        r.onBalcony = false;
        r.coyoteTimer = 0;
        r.jumpBufferTimer = 0;
        r.jumpsRemaining = 1;
        r.slideTimer = 0;
        r.squashX = 0.76;
        r.squashY = 1.3;
        if (hasJumpBoost) {
          this.audio.playSpringJump();
          this.spawnSpringRing(r.x, r.y - 4);
        } else {
          this.audio.playJump(false);
          this.spawnDustPuffs(r.x, r.y, 6);
        }
      } else if (r.jumpsRemaining > 0) {
        r.vy = hasJumpBoost ? p.springDoubleJumpVelocity : p.doubleJumpVelocity;
        r.jumpsRemaining = 0;
        r.jumpBufferTimer = 0;
        r.dropThroughTimer = 0;
        r.squashX = 0.82;
        r.squashY = 1.24;
        if (hasJumpBoost) {
          this.audio.playSpringJump();
          this.spawnSpringRing(r.x, r.y - 4);
        } else {
          this.audio.playJump(true);
          this.spawnDoubleJumpRing(r.x, r.y - 6);
        }
      }
    }

    if (input.jumpReleased && r.vy < -180) {
      r.vy *= p.jumpCutMultiplier;
    }

    // Physical horizontal position surges forward with Chase Progress + SPEED sprint + Net Swipe!
    const targetChaseOffset =
      (this.visualChaseProgress / 100) * 76 + (hasSpeedBoost ? 40 : 0);
    r.chaseOffset += (targetChaseOffset - r.chaseOffset) * Math.min(1, dt * 6);

    if (r.dashTimer > 0) {
      r.dashTimer = Math.max(0, r.dashTimer - dt);
      const t = 1 - r.dashTimer / p.dashDuration;
      const targetOffset = Math.sin(t * Math.PI * 0.75) * p.dashForwardLunge;
      r.dashOffset += (targetOffset - r.dashOffset) * Math.min(1, dt * 28);
    } else {
      r.dashOffset += (0 - r.dashOffset) * Math.min(1, dt * 11);
    }

    const recoilX =
      r.hurtRecoilTimer > 0
        ? -Math.sin((r.hurtRecoilTimer / 0.25) * Math.PI) * 26
        : 0;
    r.x = r.baseX + r.chaseOffset + r.dashOffset + recoilX;

    // Vertical physics integration
    const wasGrounded = r.grounded;
    const prevY = r.y;

    let gravScale = r.dashTimer > 0 ? p.dashGravityScale : 1.0;
    if (hasJumpBoost && r.vy < 180) {
      gravScale *= p.springGravityScale;
    }
    r.vy += p.gravity * gravScale * dt;
    r.y += r.vy * dt;

    // Platform collision resolution (Balconies + Solid Ground minus Pits)
    let landedSurfaceY: number | null = null;
    let landedOnBalcony = false;

    if (r.vy >= 0 && r.dropThroughTimer <= 0 && !r.fallingInPit) {
      for (const b of this.balconies) {
        if (r.x + r.width * 0.42 >= b.x && r.x - r.width * 0.42 <= b.x + b.width) {
          if (prevY <= b.y + 12 && r.y >= b.y) {
            if (landedSurfaceY === null || b.y < landedSurfaceY) {
              landedSurfaceY = b.y;
              landedOnBalcony = true;
            }
          }
        }
      }
    }

    const activePit = this.isOverPit(r.x);
    const overOpenPit = activePit !== null && !activePit.triggered;

    if (!overOpenPit && !r.fallingInPit && r.y >= this.groundY) {
      if (landedSurfaceY === null || this.groundY < landedSurfaceY) {
        landedSurfaceY = this.groundY;
        landedOnBalcony = false;
      }
    } else if (overOpenPit && r.y > this.groundY + 4 && landedSurfaceY === null) {
      r.fallingInPit = true;
    }

    if (landedSurfaceY !== null) {
      if (!wasGrounded && r.vy > 180) {
        r.squashX = 1.24;
        r.squashY = 0.78;
        this.spawnDustPuffs(r.x, landedSurfaceY, 5);
      }
      r.y = landedSurfaceY;
      r.vy = 0;
      r.grounded = true;
      r.onBalcony = landedOnBalcony;
      r.fallingInPit = false;
      r.jumpsRemaining = 2;
      r.coyoteTimer = p.coyoteTime;
    } else {
      if (wasGrounded) {
        r.coyoteTimer = p.coyoteTime;
      }
      r.grounded = false;
      r.onBalcony = false;
    }

    // Fair Pit Rescue! Costs 1 Heart + smooth bounce back onto solid ground!
    if (r.y > this.groundY + 70) {
      this.handlePitFallRescue(activePit);
    }

    // Floodwater wading splash
    r.inFloodWater =
      this.disasters.floodLevel > 0.2 &&
      !r.onBalcony &&
      !r.fallingInPit &&
      r.y >= this.groundY - this.disasters.floodLevel * 44;

    if (r.inFloodWater && Math.random() < dt * 20) {
      this.particles.push({
        x: r.x + (Math.random() - 0.5) * 20,
        y: this.groundY - this.disasters.floodLevel * 32,
        vx: -this.scrollSpeed * 0.35 + (Math.random() - 0.5) * 90,
        vy: -130 - Math.random() * 140,
        size: 3 + Math.random() * 3.5,
        alpha: 0.85,
        life: 0.38,
        maxLife: 0.38,
        color: '#7DD3FC',
        shape: 'drop',
        rotation: 0,
        vRot: 0,
        gravity: 680,
      });
    }

    // Expressive cartoon face state
    if (r.hurtRecoilTimer > 0) {
      r.expression = 'hurt';
    } else if (r.fallingInPit) {
      r.expression = 'surprised';
    } else if (hasSpeedBoost || r.dashTimer > 0 || this.chaseProgress > 72) {
      r.expression = 'focused';
    } else {
      r.expression = 'happy';
    }

    if (r.grounded && !isSliding) {
      r.runCycle += dt * (this.scrollSpeed / 26);
    }

    this.updateScarf(dt, this.scrollSpeed);
  }

  private handlePitFallRescue(pit: GroundPit | null): void {
    const r = this.runner;
    if (pit) {
      pit.triggered = true;
    }
    for (const gp of this.groundPits) {
      if (gp.x < r.x + 150 && gp.x + gp.width > r.x - 40) {
        gp.triggered = true;
      }
    }

    r.fallingInPit = false;
    r.y = this.groundY - 14;
    r.vy = -800; // Smooth rescue bounce back onto solid ground!
    r.grounded = false;
    r.jumpsRemaining = 1;
    r.squashX = 0.78;
    r.squashY = 1.26;

    this.audio.playPitFall();
    this.spawnDustPuffs(r.x, this.groundY, 10);

    if (r.invulnTimer <= 0) {
      this.hearts = Math.max(0, this.hearts - 1);
      this.streak = 0;
      this.lastDamageSource = 'pit';
      this.addChaseProgress(-this.config.pacing.pitProgressPenalty);
      this.missDartOffset = Math.min(92, this.missDartOffset + 42);
      r.invulnTimer = this.config.physics.invulnerabilityDuration + 0.3;
      r.hurtRecoilTimer = 0.25;
      this.triggerShake(11, 0.3);
      this.disasters.onPlayerHurt();

      this.callouts.push({
        x: r.x,
        y: this.groundY - 76,
        vy: -72,
        text: 'OOPS!',
        color: '#FB7185',
        scale: 1.2,
        life: 1.0,
        maxLife: 1.0,
      });

      if (this.hearts <= 0) {
        this.triggerGameOver();
      }
    }
  }

  // ==================== PITS, BIRDS & 3 INDEPENDENT POWER-UPS ====================

  private updateGroundPits(_dt: number, dx: number): void {
    for (let i = this.groundPits.length - 1; i >= 0; i--) {
      const pit = this.groundPits[i];
      pit.x -= dx;
      if (pit.x + pit.width < -160) {
        this.groundPits.splice(i, 1);
      }
    }
  }

  private updateObstacleDirectors(dt: number, spec: LevelPacingSpec): void {
    // 1. Ground Pits
    this.nextPitTimer -= dt;
    if (this.nextPitTimer <= 0) {
      const width = Math.round(this.randRange(spec.pitWidthMin, spec.pitWidthMax));
      const spawnX = this.worldWidth + 110;
      if (this.canSpawnPitAt(spawnX, width)) {
        this.groundPits.push({
          id: this.nextPitId++,
          x: spawnX,
          width,
          triggered: false,
        });
        this.nextPitTimer = this.randRange(spec.pitIntervalMin, spec.pitIntervalMax);
      } else {
        this.nextPitTimer = 0.85;
      }
    }

    // 2. Flying Birds (Clear low/mid swooping pigeons & crows!)
    this.nextBirdTimer -= dt;
    if (this.nextBirdTimer <= 0) {
      const makeFlock = Math.random() < spec.birdFlockChance;
      if (this.spawnBirdFormation(makeFlock)) {
        this.nextBirdTimer = this.randRange(spec.birdIntervalMin, spec.birdIntervalMax);
      } else {
        this.nextBirdTimer = 0.8;
      }
    }
  }

  private canSpawnPitAt(x: number, width: number): boolean {
    for (const p of this.groundPits) {
      if (x + width + 250 >= p.x && x - 250 <= p.x + p.width) {
        return false;
      }
    }
    for (const prop of this.props) {
      if (prop.tier === 'street' && prop.x >= x - 130 && prop.x <= x + width + 130) {
        return false;
      }
    }
    for (const h of this.disasters.hazards) {
      if (
        (h.kind === 'quake_fissure' || h.kind === 'wildfire_wall' || h.kind === 'flood_surge') &&
        h.x >= x - 140 &&
        h.x <= x + width + 140
      ) {
        return false;
      }
    }
    const pitArrival = (x + width * 0.5 - this.runner.x) / Math.max(120, this.scrollSpeed);
    for (const bird of this.birds) {
      if (bird.knockedAway) continue;
      const birdSpeed = Math.abs(bird.vx) + this.scrollSpeed * 0.45;
      const birdArrival = (bird.x - this.runner.x) / Math.max(120, birdSpeed);
      if (Math.abs(birdArrival - pitArrival) < 0.65) {
        return false;
      }
    }
    return true;
  }

  private spawnBirdFormation(isFlock: boolean): boolean {
    const species: BirdSpecies =
      this.level === 1
        ? Math.random() < 0.7
          ? 'pigeon'
          : 'crow'
        : Math.random() < 0.48
          ? 'pigeon'
          : 'crow';
    const altitude: BirdAltitude = Math.random() < 0.5 ? 'low' : 'mid';
    const baseY = altitude === 'low' ? this.groundY - 32 : this.groundY - 68;
    const vx = -(155 + this.level * 26);
    const totalApproach = Math.abs(vx) + this.scrollSpeed * 0.45;
    const spawnX = this.worldWidth + 70;
    const arrival = (spawnX - this.runner.x) / Math.max(120, totalApproach);

    for (const pit of this.groundPits) {
      const pitArrival = (pit.x + pit.width * 0.5 - this.runner.x) / Math.max(120, this.scrollSpeed);
      if (Math.abs(arrival - pitArrival) < 0.72) {
        return false;
      }
    }

    const count = isFlock ? (this.level === 3 ? 3 : 2) : 1;
    for (let i = 0; i < count; i++) {
      const ox = i * 116;
      const oy = i % 2 === 0 ? 0 : altitude === 'low' ? -4 : 3;
      this.birds.push({
        id: this.nextBirdId++,
        species,
        altitude,
        x: spawnX + ox,
        y: baseY + oy,
        baseY: baseY + oy,
        vx,
        width: 46,
        height: 28,
        wingPhase: Math.random() * Math.PI * 2,
        bobPhase: Math.random() * Math.PI * 2,
        hitPlayer: false,
        knockedAway: false,
        knockVx: 0,
        knockVy: 0,
        knockRot: 0,
      });
    }
    return true;
  }

  private updateBirds(dt: number, dx: number): void {
    for (let i = this.birds.length - 1; i >= 0; i--) {
      const b = this.birds[i];
      if (b.knockedAway) {
        b.x += b.knockVx * dt;
        b.y += b.knockVy * dt;
        b.knockVy += 920 * dt;
        b.knockRot += 10 * dt;
        if (b.y > this.worldHeight + 120 || b.x > this.worldWidth + 200) {
          this.birds.splice(i, 1);
        }
        continue;
      }

      b.x += b.vx * dt - dx * 0.45;
      b.wingPhase += dt * 16;
      b.bobPhase += dt * 4.8;
      b.y = b.baseY + Math.sin(b.bobPhase) * 6;

      if (b.x + b.width < -120) {
        this.birds.splice(i, 1);
      }
    }
  }

  private updatePowerUpDirector(dt: number): void {
    // STRICT RULE: Power-ups ALWAYS spawn independently along the road/air — NEVER from the butterfly!
    this.nextPowerUpTimer -= dt;
    if (this.nextPowerUpTimer > 0) return;

    const allKinds: PowerUpKind[] = ['speed', 'jump', 'net_throw'];
    const pool = allKinds.filter((k) => k !== this.lastPowerUpKind);
    const kind = pool[Math.floor(Math.random() * pool.length)];
    this.lastPowerUpKind = kind;

    const spawnX = this.worldWidth + 115;
    const onHighPath = Math.random() < 0.38;
    const baseY = onHighPath ? this.balconyY - 84 : this.groundY - 84;

    this.powerUps.push({
      id: this.nextPowerUpId++,
      kind,
      x: spawnX,
      y: baseY,
      baseY,
      radius: 32,
      phase: Math.random() * Math.PI * 2,
      collected: false,
      collectAnim: 0,
    });

    this.nextPowerUpTimer = this.randRange(
      this.config.pacing.powerUpIntervalMin,
      this.config.pacing.powerUpIntervalMax
    );
  }

  private updateHeartDirector(dt: number): void {
    // Hearts spawn independently along the road / jump path — NEVER from the butterfly!
    if (this.heartsLeftThisLevel <= 0) return;
    this.nextHeartTimer -= dt;
    if (this.nextHeartTimer > 0) return;

    const crowded = this.powerUps.some((pu) => pu.x > this.worldWidth - 160);
    if (crowded) {
      this.nextHeartTimer = 1.5;
      return;
    }

    const onJumpPath = Math.random() < 0.45;
    const baseY = onJumpPath ? this.groundY - 150 : this.groundY - 84;
    this.powerUps.push({
      id: this.nextPowerUpId++,
      kind: 'heart',
      x: this.worldWidth + 115,
      y: baseY,
      baseY,
      radius: 32,
      phase: Math.random() * Math.PI * 2,
      collected: false,
      collectAnim: 0,
    });

    this.heartsLeftThisLevel--;
    this.nextHeartTimer = this.level === 3 ? this.randRange(18, 24) : this.randRange(8, 11);
  }

  public isFloodActive(): boolean {
    return (
      this.disasters.floodLevel > 0.12 ||
      this.disasters.activeDisasters.some((d) => d.type === 'hydrant')
    );
  }

  private extinguishSubmergedFires(): void {
    // Rising floodwater instantly puts out street-level flames — no fire burning underwater!
    if (this.disasters.floodLevel <= 0.12) return;

    for (let i = this.props.length - 1; i >= 0; i--) {
      const prop = this.props[i];
      if (prop.type !== 'fire' || prop.tier !== 'street' || prop.status === 'FIXED') continue;
      this.spawnSteamPuffs(prop.x, prop.y - 10);
      this.props.splice(i, 1);
    }

    const hazards = this.disasters.hazards;
    for (let i = hazards.length - 1; i >= 0; i--) {
      const h = hazards[i];
      if (h.kind !== 'wildfire_wall') continue;
      if (h.x > -60 && h.x < this.worldWidth + 60) {
        this.spawnSteamPuffs(h.x, this.groundY - 30);
      }
      hazards.splice(i, 1);
    }
  }

  private spawnSteamPuffs(x: number, y: number): void {
    for (let i = 0; i < 12; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 40,
        y: y + (Math.random() - 0.5) * 16,
        vx: -this.scrollSpeed * 0.3 + (Math.random() - 0.5) * 60,
        vy: -70 - Math.random() * 90,
        size: 9 + Math.random() * 9,
        alpha: 0.85,
        life: 0.9 + Math.random() * 0.4,
        maxLife: 1.3,
        color: '#F8FAFC',
        shape: 'smoke',
        rotation: 0,
        vRot: 0,
        gravity: -30,
      });
    }
  }

  private updatePowerUps(dt: number, dx: number): void {
    for (let i = this.powerUps.length - 1; i >= 0; i--) {
      const pu = this.powerUps[i];
      pu.x -= dx;
      pu.phase += dt * 4.4;
      if (pu.collected) {
        pu.collectAnim += dt;
        if (pu.collectAnim > 0.42) {
          this.powerUps.splice(i, 1);
        }
      } else {
        pu.y = pu.baseY + Math.sin(pu.phase) * 9;
        if (pu.x + pu.radius < -120) {
          this.powerUps.splice(i, 1);
        }
      }
    }
  }

  private checkPowerUpCollections(): void {
    const r = this.runner;
    const rcY = r.y - r.height * 0.5;

    for (const pu of this.powerUps) {
      if (pu.collected) continue;
      const dist = Math.hypot(pu.x - r.x, pu.y - rcY);
      if (dist <= pu.radius + 36) {
        this.collectPowerUp(pu);
      }
    }
  }

  private collectPowerUp(pu: PowerUpItem): void {
    pu.collected = true;
    pu.collectAnim = 0;

    const meta = POWERUP_META[pu.kind];
    this.triggerShake(5, 0.16);
    this.spawnPowerUpBurst(pu.x, pu.y, meta.color);

    if (pu.kind === 'heart') {
      const maxHearts = this.config.physics.maxHearts;
      if (this.hearts < maxHearts) {
        this.hearts++;
      } else {
        // Already full — still reward with a little chase boost
        this.addChaseProgress(6);
      }
      this.audio.playPowerUp('heart');
      this.spawnPowerUpBurst(pu.x, pu.y, '#FF4D6D');
    } else if (pu.kind === 'speed') {
      this.activePowerUp = {
        kind: 'speed',
        remaining: this.config.pacing.speedDuration,
        duration: this.config.pacing.speedDuration,
      };
      this.audio.playPowerUp('speed');
    } else if (pu.kind === 'jump') {
      this.activePowerUp = {
        kind: 'jump',
        remaining: this.config.pacing.jumpDuration,
        duration: this.config.pacing.jumpDuration,
      };
      this.audio.playPowerUp('jump');
    } else {
      // NET!: Immediately throws a glowing golden butterfly-net projectile across the screen!
      this.audio.playNetThrow();
      this.runner.squashX = 1.22;
      this.runner.squashY = 0.86;
      this.thrownNets.push({
        id: this.nextThrownNetId++,
        startX: this.runner.x + 28,
        startY: this.runner.y - 48,
        x: this.runner.x + 28,
        y: this.runner.y - 48,
        progress: 0,
        rotation: 0,
      });
    }

    this.callouts.push({
      x: pu.x,
      y: pu.y - 34,
      vy: -76,
      text: meta.shortCallout,
      color: meta.color,
      scale: 1.28,
      life: 1.1,
      maxLife: 1.1,
    });
  }

  private updateThrownNets(dt: number): void {
    const b = this.butterfly.state;

    for (let i = this.thrownNets.length - 1; i >= 0; i--) {
      const tn = this.thrownNets[i];
      tn.progress += dt / 0.34; // snappy 0.34s flight across screen!
      tn.rotation += dt * 18;

      const t = Math.min(1, tn.progress);
      const arcLift = Math.sin(t * Math.PI) * 76;
      tn.x = tn.startX + (b.x - tn.startX) * t;
      tn.y = tn.startY + (b.y - tn.startY) * t - arcLift;

      // Golden trail sparkles behind flying net!
      if (Math.random() < dt * 55) {
        this.particles.push({
          x: tn.x,
          y: tn.y,
          vx: -60 + (Math.random() - 0.5) * 50,
          vy: (Math.random() - 0.5) * 50,
          size: 4 + Math.random() * 3,
          alpha: 0.95,
          life: 0.3,
          maxLife: 0.3,
          color: Math.random() < 0.5 ? '#FACC15' : '#FFFFFF',
          shape: 'star',
          rotation: Math.random() * Math.PI,
          vRot: 6,
          gravity: 0,
        });
      }

      if (tn.progress >= 1) {
        this.thrownNets.splice(i, 1);
        this.onThrownNetHitButterfly();
      }
    }
  }

  private onThrownNetHitButterfly(): void {
    const b = this.butterfly.state;
    const snagDur = this.config.pacing.netSnagDuration;
    this.butterfly.snagInNet(snagDur);
    this.netPullTimer = snagDur;
    this.audio.playNetSnag();
    this.triggerShake(8, 0.22);
    this.spawnPowerUpBurst(b.x, b.y, '#FACC15');

    this.callouts.push({
      x: Math.min(this.worldWidth - 110, b.x),
      y: Math.max(95, b.y - 44),
      vy: -60,
      text: 'SNAGGED!',
      color: '#FACC15',
      scale: 1.35,
      life: 1.15,
      maxLife: 1.15,
    });
  }

  // ==================== BUTTERFLY MISCHIEF DIRECTOR (PURE MISCHIEF ONLY!) ====================

  private updateEventDirector(dt: number, spec: LevelPacingSpec): void {
    if (this.butterfly.state.mode === 'SNAGGED') {
      // Butterfly can't swoop while tangled inside the golden net!
      return;
    }

    this.nextEventTimer -= dt;
    if (this.nextEventTimer > 0) return;

    this.eventCount++;

    // Level 1: Immediate dramatic Fire, then Burst Hydrant, keeping Level 1 focused & welcoming!
    if (this.level === 1 && this.eventCount === 1) {
      this.spawnSoloEvent('fire', 'street');
      this.nextEventTimer = this.config.pacing.secondTriggerDelay;
      return;
    }

    if (this.level === 1 && this.eventCount === 2) {
      this.spawnSoloEvent('hydrant', 'street');
      this.nextEventTimer = spec.eventIntervalStart;
      return;
    }

    // Level 2: Showcase new Quake Brick & Lamp Wire quickly alongside Fire & Hydrant!
    if (this.level === 2 && this.eventCount === 1) {
      this.spawnSoloEvent('brick', 'balcony');
      this.nextEventTimer = 2.9;
      return;
    }
    if (this.level === 2 && this.eventCount === 2) {
      this.spawnSoloEvent('wire', 'balcony');
      this.nextEventTimer = spec.eventIntervalStart;
      return;
    }

    const nextType = this.pickRandomTriggerType();
    const def = this.triggerMap.get(nextType)!;
    const tier: Tier =
      def.allowedTiers[Math.floor(Math.random() * def.allowedTiers.length)];
    this.spawnSoloEvent(nextType, tier);

    const decayed = Math.max(
      spec.eventIntervalMin,
      spec.eventIntervalStart - this.eventCount * spec.intervalDecayPerEvent
    );
    this.nextEventTimer = decayed;
  }

  private pickRandomTriggerType(): TriggerType {
    // Level 1: Visible butterfly Fires & Hydrants!
    // Level 2 & Level 3: ALL 4 disasters (Fire, Hydrant/Flood, Brick/Quake, Wire/Lightning)!
    const baseIds: TriggerType[] =
      this.level === 1 ? ['fire', 'hydrant'] : ['fire', 'hydrant', 'brick', 'wire'];
    const candidates = baseIds.filter((id) => id !== this.lastEventType);
    const pool = candidates.length > 0 ? candidates : baseIds;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    this.lastEventType = chosen;
    return chosen;
  }

  private findSafeStreetX(desiredX: number): number {
    let x = desiredX;
    for (let tries = 0; tries < 4; tries++) {
      let conflict = false;
      for (const pit of this.groundPits) {
        if (x >= pit.x - 95 && x <= pit.x + pit.width + 95) {
          x = pit.x + pit.width + 115;
          conflict = true;
          break;
        }
      }
      if (!conflict) break;
    }
    return x;
  }

  private spawnSoloEvent(type: TriggerType, tier: Tier): void {
    if (type === 'fire' && tier === 'street' && this.isFloodActive()) {
      tier = 'balcony'; // never light a street fire under floodwater
    }
    let spawnX = Math.max(this.worldWidth * 0.88, this.runner.baseX + 640);
    if (tier === 'balcony') {
      this.ensureBalconyUnder(spawnX);
    } else {
      spawnX = this.findSafeStreetX(spawnX);
    }
    const y = tier === 'balcony' ? this.balconyY - 24 : this.groundY - 26;

    const prop: TriggerProp = {
      id: this.nextPropId++,
      type,
      tier,
      x: spawnX,
      y,
      radius: 30,
      status: 'APPROACHING',
      alertTime: 0,
      fixAnimTime: 0,
      rippleRadius: 0,
      wobblePhase: Math.random() * Math.PI * 2,
      mischiefFlash: 0,
    };

    this.props.push(prop);
    this.butterfly.assignSoloSwoop(prop.id);
  }

  private onButterflyTappedProp(prop: TriggerProp): void {
    if (prop.status !== 'APPROACHING') return;
    prop.status = 'ALERT';
    prop.alertTime = 0;
    prop.rippleRadius = 10;
    prop.mischiefFlash = 0.65;

    this.audio.playMischiefSpark(prop.type);
    this.triggerShake(prop.type === 'brick' ? 7 : 4.5, 0.18);

    // BRIGHT RED MISCHIEF FLASH RING + SPARK BURST!
    this.particles.push({
      x: prop.x,
      y: prop.y,
      vx: 0,
      vy: 0,
      size: 16,
      alpha: 1,
      life: 0.45,
      maxLife: 0.45,
      color: '#FF1E2D',
      shape: 'ring',
      rotation: 0,
      vRot: 0,
      gravity: 0,
    });

    for (let i = 0; i < 12; i++) {
      const ang = (Math.PI * 2 * i) / 12 + Math.random() * 0.3;
      const spd = 95 + Math.random() * 145;
      this.particles.push({
        x: prop.x,
        y: prop.y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 30,
        size: 4 + Math.random() * 3.5,
        alpha: 1,
        life: 0.44,
        maxLife: 0.44,
        color:
          i % 2 === 0
            ? '#FF1E2D'
            : prop.type === 'hydrant'
              ? '#38BDF8'
              : prop.type === 'wire'
                ? '#00E5FF'
                : '#FFE066',
        shape: 'star',
        rotation: ang,
        vRot: 4,
        gravity: 120,
      });
    }
  }

  private updateProps(dt: number, dx: number): void {
    const missX = this.runner.baseX - 80;

    for (let i = this.props.length - 1; i >= 0; i--) {
      const prop = this.props[i];
      prop.x -= dx;
      prop.wobblePhase += dt * 7.5;
      if (prop.mischiefFlash > 0) {
        prop.mischiefFlash = Math.max(0, prop.mischiefFlash - dt);
      }

      if (prop.status === 'APPROACHING' && prop.x < this.worldWidth * 0.72) {
        this.onButterflyTappedProp(prop);
      }

      if (prop.status === 'ALERT') {
        prop.alertTime += dt;
        prop.rippleRadius = (prop.rippleRadius + dt * 115) % 68;

        // Emit loud unmistakable live mini-disaster particles right on the active target!
        this.emitPropMischiefParticles(prop, dt);

        if (prop.x < missX) {
          prop.status = 'MISSED';
          this.handlePropMissed(prop);
        }
      } else if (prop.status === 'FIXED') {
        prop.fixAnimTime += dt;
        if (prop.fixAnimTime > 0.55 || prop.x < -120) {
          this.props.splice(i, 1);
        }
      } else if (prop.status === 'MISSED') {
        if (prop.x < -140) {
          this.props.splice(i, 1);
        }
      }
    }
  }

  private emitPropMischiefParticles(prop: TriggerProp, dt: number): void {
    if (this.particles.length > 260) return;

    if (prop.type === 'fire') {
      // Leaping orange/red flames & dark smoke!
      if (Math.random() < dt * 24) {
        this.particles.push({
          x: prop.x + (Math.random() - 0.5) * 24,
          y: prop.y - 16,
          vx: -this.scrollSpeed * 0.2 + (Math.random() - 0.5) * 45,
          vy: -110 - Math.random() * 110,
          size: 6 + Math.random() * 5,
          alpha: 0.95,
          life: 0.42,
          maxLife: 0.42,
          color: Math.random() < 0.45 ? '#FF3B1F' : Math.random() < 0.7 ? '#FF8C00' : '#FFE066',
          shape: 'flame',
          rotation: 0,
          vRot: 0,
          gravity: -50,
        });
      }
      if (Math.random() < dt * 12) {
        this.particles.push({
          x: prop.x + (Math.random() - 0.5) * 18,
          y: prop.y - 36,
          vx: -this.scrollSpeed * 0.35 + (Math.random() - 0.5) * 35,
          vy: -75 - Math.random() * 55,
          size: 8 + Math.random() * 7,
          alpha: 0.52,
          life: 0.75,
          maxLife: 0.75,
          color: '#334155',
          shape: 'smoke',
          rotation: 0,
          vRot: 0,
          gravity: -18,
        });
      }
    } else if (prop.type === 'hydrant') {
      // Tall foaming water geyser droplets!
      if (Math.random() < dt * 32) {
        this.particles.push({
          x: prop.x + (Math.random() - 0.5) * 14,
          y: prop.y - 24,
          vx: -this.scrollSpeed * 0.25 + (Math.random() - 0.5) * 120,
          vy: -320 - Math.random() * 180,
          size: 4 + Math.random() * 4,
          alpha: 0.92,
          life: 0.58,
          maxLife: 0.58,
          color: Math.random() < 0.4 ? '#FFFFFF' : '#38BDF8',
          shape: 'circle',
          rotation: 0,
          vRot: 0,
          gravity: 860,
        });
      }
    } else if (prop.type === 'brick') {
      // Crumbling stone dust & pebbles shaking loose from balcony ledge!
      if (Math.random() < dt * 16) {
        this.particles.push({
          x: prop.x + (Math.random() - 0.5) * 28,
          y: prop.y + 8,
          vx: -this.scrollSpeed * 0.25 + (Math.random() - 0.5) * 65,
          vy: 40 + Math.random() * 80,
          size: 4 + Math.random() * 3.5,
          alpha: 0.9,
          life: 0.5,
          maxLife: 0.5,
          color: Math.random() < 0.5 ? '#D95338' : '#A8A29E',
          shape: 'confetti',
          rotation: Math.random() * Math.PI,
          vRot: 8,
          gravity: 680,
        });
      }
    } else if (prop.type === 'wire') {
      // Bright crackling electric blue-cyan sparks!
      if (Math.random() < dt * 26) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 80 + Math.random() * 130;
        this.particles.push({
          x: prop.x,
          y: prop.y - 4,
          vx: Math.cos(ang) * spd - this.scrollSpeed * 0.2,
          vy: Math.sin(ang) * spd,
          size: 3.5 + Math.random() * 2.5,
          alpha: 1,
          life: 0.28,
          maxLife: 0.28,
          color: Math.random() < 0.6 ? '#00E5FF' : '#FEF08A',
          shape: 'spark',
          rotation: ang,
          vRot: 6,
          gravity: 160,
        });
      }
    }
  }

  private checkTriggerFixes(): void {
    const r = this.runner;
    const p = this.config.physics;
    const isDashing = r.dashTimer > 0;
    const runnerCenterY = r.y - r.height * 0.5;

    const hits: Array<{ prop: TriggerProp; dist: number }> = [];

    for (const prop of this.props) {
      if (prop.status !== 'ALERT') continue;

      const genRadius = prop.radius * p.netFixGenerosity;
      let hit = false;
      let dist = Infinity;

      // Net Swipe generous fix hitbox
      if (isDashing) {
        const netCenterX = r.x + 60;
        const netCenterY = runnerCenterY;
        const dx = prop.x - netCenterX;
        const dy = prop.y - netCenterY;
        const halfW = 74 * p.netFixGenerosity * 0.85;
        const halfH = 62;
        if (Math.abs(dx) <= halfW + genRadius * 0.5 && Math.abs(dy) <= halfH) {
          hit = true;
          dist = Math.hypot(dx, dy);
        }
      }

      // Clean body jump/stamp-out fix hitbox
      if (!hit) {
        const dx = prop.x - (r.x + 12);
        const dy = prop.y - runnerCenterY;
        const rx = r.width * 0.62 + genRadius;
        const ry = r.height * 0.58 + genRadius * 0.78;
        if (Math.abs(dx) <= rx && Math.abs(dy) <= ry) {
          hit = true;
          dist = Math.hypot(dx, dy);
        }
      }

      if (hit) {
        hits.push({ prop, dist });
      }
    }

    if (hits.length === 0) return;
    hits.sort((a, b) => a.dist - b.dist);
    for (const entry of hits) {
      this.fixProp(entry.prop);
    }
  }

  private fixProp(prop: TriggerProp): void {
    prop.status = 'FIXED';
    prop.fixAnimTime = 0;

    this.fixedCount++;
    this.streak++;

    const spec = this.getCurrentLevelSpec();
    this.addChaseProgress(spec.fixProgressGain);
    this.missDartOffset = Math.max(0, this.missDartOffset - 46);
    this.disasters.onTriggerFixed();

    this.hitstopTimer = this.config.pacing.hitstopFix;
    this.audio.playFix(this.streak);
    this.spawnFixBurst(prop.x, prop.y);

    this.callouts.push({
      x: prop.x,
      y: prop.y - 34,
      vy: -78,
      text: 'FIXED!',
      color: '#FACC15',
      scale: 1.25,
      life: 0.9,
      maxLife: 0.9,
    });
  }

  private handlePropMissed(prop: TriggerProp): void {
    this.missedCount++;
    this.streak = 0;
    this.missDartOffset = Math.min(92, this.missDartOffset + 40);

    this.callouts.push({
      x: Math.max(82, prop.x + 28),
      y: prop.y - 24,
      vy: -56,
      text: 'MISSED!',
      color: '#FF1E2D',
      scale: 1.08,
      life: 0.85,
      maxLife: 0.85,
    });

    this.disasters.startFuse(prop.type);
  }

  private handleDisasterErupt(def: TriggerDefinition, newChaos: ChaosLevel): void {
    this.hitstopTimer = this.config.pacing.hitstopDisaster;
    this.triggerShake(11 + newChaos * 2, 0.45);
    this.audio.playDisaster(def.id);
    this.audio.setChaosLevel(newChaos);

    this.banner = {
      text: def.bannerText,
      color: def.disasterColor,
      life: 1.9,
      maxLife: 1.9,
    };
  }

  private handleLightningStrike(x: number, groundY: number): void {
    this.audio.playLightningStrike();
    this.triggerShake(9, 0.24);
    for (let i = 0; i < 18; i++) {
      const ang = -Math.PI * Math.random();
      const spd = 130 + Math.random() * 250;
      this.particles.push({
        x,
        y: groundY - 4,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 3.5 + Math.random() * 3,
        alpha: 1,
        life: 0.44,
        maxLife: 0.44,
        color: i % 2 === 0 ? '#FFFFFF' : '#00E5FF',
        shape: 'spark',
        rotation: ang,
        vRot: 4,
        gravity: 480,
      });
    }
  }

  private handleBrickImpact(x: number, groundY: number): void {
    this.triggerShake(6.5, 0.16);
    for (let i = 0; i < 12; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 28,
        y: groundY - 6,
        vx: (Math.random() - 0.5) * 220,
        vy: -100 - Math.random() * 170,
        size: 4.5 + Math.random() * 4,
        alpha: 0.92,
        life: 0.48,
        maxLife: 0.48,
        color: i % 2 === 0 ? '#EA580C' : '#9A3412',
        shape: 'confetti',
        rotation: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 10,
        gravity: 650,
      });
    }
  }

  // ==================== COLLISIONS: BIRDS & DISASTER HAZARDS ====================

  private checkBirdCollisions(): void {
    const r = this.runner;
    const tighten = this.config.physics.hazardTightness;
    const rHalfW = r.width * 0.5 * tighten;
    const rLeft = r.x - rHalfW;
    const rRight = r.x + rHalfW;
    const rTop = r.y - r.height * tighten;
    const rBottom = r.y - 2;

    const hasSpeed = this.activePowerUp?.kind === 'speed';

    for (const bird of this.birds) {
      if (bird.hitPlayer || bird.knockedAway) continue;
      const bw = bird.width * 0.44 * tighten;
      const bh = bird.height * 0.44 * tighten;
      const hit =
        rRight >= bird.x - bw &&
        rLeft <= bird.x + bw &&
        rBottom >= bird.y - bh &&
        rTop <= bird.y + bh;

      if (!hit) continue;

      if (hasSpeed) {
        bird.knockedAway = true;
        bird.knockVx = 380;
        bird.knockVy = -350;
        this.audio.playShieldBlock();
        this.spawnPowerUpBurst(bird.x, bird.y, '#00E5FF');
        continue;
      }

      if (r.invulnTimer > 0) continue;

      bird.hitPlayer = true;
      this.damageRunner('bird', 'BONK!');
      return;
    }
  }

  private checkHazardCollisions(): void {
    const r = this.runner;
    if (r.invulnTimer > 0) return;

    const tighten = this.config.physics.hazardTightness;
    const rHalfW = r.width * 0.5 * tighten;
    const rLeft = r.x - rHalfW;
    const rRight = r.x + rHalfW;
    const rTop = r.y - r.height * tighten;
    const rBottom = r.y - 2;

    for (const h of this.disasters.hazards) {
      if (h.telegraph > 0 || h.hitPlayer) continue;

      if (this.hazardIntersectsRunner(h, rLeft, rRight, rTop, rBottom, tighten)) {
        h.hitPlayer = true;
        if (h.kind === 'quake_fissure') {
          r.vy = -540;
          r.grounded = false;
        }
        const label =
          h.kind === 'wildfire_wall'
            ? 'BURNED!'
            : h.kind === 'lightning_bolt'
              ? 'ZAPPED!'
              : h.kind === 'flood_surge'
                ? 'SPLASHED!'
                : 'OUCH!';
        this.damageRunner(h.sourceDisaster, label);
        return;
      }
    }
  }

  private hazardIntersectsRunner(
    h: DisasterHazard,
    rLeft: number,
    rRight: number,
    rTop: number,
    rBottom: number,
    tighten: number
  ): boolean {
    if (h.kind === 'lightning_bolt') {
      const halfW = h.width * 0.5 * tighten;
      return rRight >= h.x - halfW && rLeft <= h.x + halfW;
    }

    if (h.kind === 'quake_fissure') {
      const halfW = h.width * 0.42 * tighten;
      const onStreet = this.runner.y >= this.groundY - 10;
      return onStreet && rRight >= h.x - halfW && rLeft <= h.x + halfW;
    }

    const halfW = h.width * 0.45 * tighten;
    const halfH = h.height * 0.46 * tighten;
    const hLeft = h.x - halfW;
    const hRight = h.x + halfW;
    const hTop = h.y - halfH;
    const hBottom = h.y + halfH;

    return rRight >= hLeft && rLeft <= hRight && rBottom >= hTop && rTop <= hBottom;
  }

  private damageRunner(source: DefeatCause, calloutText: string): void {
    this.hearts = Math.max(0, this.hearts - 1);
    this.streak = 0;
    this.lastDamageSource = source;
    this.addChaseProgress(-this.config.pacing.hitProgressPenalty);
    this.missDartOffset = Math.min(92, this.missDartOffset + 44);

    this.runner.invulnTimer = this.config.physics.invulnerabilityDuration;
    this.runner.hurtRecoilTimer = 0.25;
    this.runner.squashX = 1.28;
    this.runner.squashY = 0.74;
    this.runner.expression = 'hurt';

    this.hitstopTimer = this.config.pacing.hitstopHit;
    this.triggerShake(12, 0.32);
    this.audio.playHit();
    this.disasters.onPlayerHurt();

    for (let i = 0; i < 14; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 90 + Math.random() * 190;
      this.particles.push({
        x: this.runner.x,
        y: this.runner.y - this.runner.height * 0.5,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 60,
        size: 3.5 + Math.random() * 3.5,
        alpha: 1,
        life: 0.48,
        maxLife: 0.48,
        color: i % 2 === 0 ? '#FF1E2D' : '#FDE047',
        shape: 'star',
        rotation: ang,
        vRot: 5,
        gravity: 340,
      });
    }

    this.callouts.push({
      x: this.runner.x,
      y: this.runner.y - this.runner.height - 20,
      vy: -68,
      text: calloutText,
      color: '#FF1E2D',
      scale: 1.22,
      life: 0.9,
      maxLife: 0.9,
    });

    if (this.hearts <= 0) {
      this.triggerGameOver();
    }
  }

  // ==================== GAME OVER & CITY CHAOS REPORT ====================

  private triggerGameOver(): void {
    this.audio.setMusicActive(false);
    this.audio.playGameOver();
    this.triggerShake(15, 0.45);
    this.finishRun();
  }

  private finishRun(): void {
    this.state = 'GAME_OVER';
    this.endScreenLockTimer = 0.45;

    const spec = this.getCurrentLevelSpec();
    const { headline, subheadline } = this.buildNewspaperHeadline();

    this.summary = {
      levelReached: this.level,
      levelBadge: spec.badgeText,
      levelName: spec.name,
      survivalSeconds: Math.max(1, Math.round(this.runTime)),
      level3Seconds: Math.round(this.level3Time),
      fixedCount: this.fixedCount,
      missedCount: this.missedCount,
      disastersTriggered: [...this.disasters.disastersTriggered],
      headline,
      subheadline,
      causeOfDefeat: this.lastDamageSource,
    };
  }

  private buildNewspaperHeadline(): { headline: string; subheadline: string } {
    // ONE short punchy line (max 6 words) describing how the run ended
    const lines: Record<Exclude<DefeatCause, null>, string> = {
      pit: 'Swallowed by a pothole!',
      bird: 'Bonked by a pigeon!',
      tsunami: 'Swept away by the wave!',
      fire: 'Toasted by the wildfire!',
      hydrant: 'Washed away by the flood!',
      brick: 'Flattened by falling bricks!',
      wire: 'Zapped by lightning!',
    };
    const headline = this.lastDamageSource ? lines[this.lastDamageSource] : 'The butterfly got away!';
    return { headline, subheadline: '' };
  }

  public getHudSnapshot(input: Input): HudSnapshot {
    const spec = this.getCurrentLevelSpec();

    const activePowerUp = this.activePowerUp
      ? {
          kind: this.activePowerUp.kind,
          icon: POWERUP_META[this.activePowerUp.kind].icon,
          label: POWERUP_META[this.activePowerUp.kind].label,
          ratio: Math.max(
            0,
            Math.min(1, this.activePowerUp.remaining / this.activePowerUp.duration)
          ),
          color: POWERUP_META[this.activePowerUp.kind].color,
        }
      : null;

    return {
      state: this.state,
      level: this.level,
      levelBadge: spec.badgeText,
      levelName: spec.name,
      chaseProgress: this.visualChaseProgress,
      hearts: this.hearts,
      maxHearts: this.config.physics.maxHearts,
      activePowerUp,
      muted: this.audio.isMuted(),
      isTouchDevice: input.isTouchDevice,
      touchHintsSeen: { ...input.touchHintsSeen },
      summary: this.summary,
    };
  }

  // ==================== BALCONIES & WORLD HELPERS ====================

  private seedInitialBalconies(): void {
    this.balconies = [];
    let cursor = 360;
    while (cursor < this.worldWidth + 620) {
      const width = 260 + Math.random() * 140;
      this.balconies.push({
        id: this.nextBalconyId++,
        x: cursor,
        y: this.balconyY,
        width,
        style: this.styles[this.nextBalconyId % this.styles.length],
        hasFlowerbox: Math.random() < 0.55,
      });
      cursor += width + 155 + Math.random() * 110;
    }
  }

  private scrollBalconies(dx: number): void {
    for (let i = this.balconies.length - 1; i >= 0; i--) {
      this.balconies[i].x -= dx;
      if (this.balconies[i].x + this.balconies[i].width < -160) {
        this.balconies.splice(i, 1);
      }
    }
  }

  private ensureBalconyCoverage(): void {
    let rightmost = 0;
    for (const b of this.balconies) {
      if (b.x + b.width > rightmost) {
        rightmost = b.x + b.width;
      }
    }

    while (rightmost < this.worldWidth + 560) {
      const gap = 150 + Math.random() * 110;
      const width = 260 + Math.random() * 150;
      const x = Math.max(this.worldWidth + 60, rightmost + gap);
      this.balconies.push({
        id: this.nextBalconyId++,
        x,
        y: this.balconyY,
        width,
        style: this.styles[this.nextBalconyId % this.styles.length],
        hasFlowerbox: Math.random() < 0.55,
      });
      rightmost = x + width;
    }
  }

  private ensureBalconyUnder(targetX: number): void {
    const neededStart = targetX - 135;
    const neededEnd = targetX + 115;

    for (const b of this.balconies) {
      if (b.x <= neededStart && b.x + b.width >= neededEnd) {
        return;
      }
      if (b.x <= neededEnd + 40 && b.x + b.width >= neededStart - 40) {
        const newLeft = Math.min(b.x, neededStart);
        const newRight = Math.max(b.x + b.width, neededEnd);
        b.x = newLeft;
        b.width = newRight - newLeft;
        return;
      }
    }

    this.balconies.push({
      id: this.nextBalconyId++,
      x: neededStart,
      y: this.balconyY,
      width: neededEnd - neededStart,
      style: this.styles[this.nextBalconyId % this.styles.length],
      hasFlowerbox: true,
    });
  }

  // ==================== RUNNER & SCARF ====================

  private createInitialRunner(): RunnerState {
    const p = this.config.physics;
    const baseX = Math.round(Math.min(250, Math.max(142, this.worldWidth * 0.19)));
    const scarf = Array.from({ length: 7 }, (_, i) => ({
      x: baseX - i * 9,
      y: this.groundY - 46,
    }));

    return {
      x: baseX,
      baseX,
      y: this.groundY,
      vx: 0,
      vy: 0,
      width: p.runnerWidth,
      height: p.runnerHeight,
      grounded: true,
      onBalcony: false,
      fallingInPit: false,
      jumpsRemaining: 2,
      coyoteTimer: 0,
      jumpBufferTimer: 0,
      slideTimer: 0,
      slideHeld: false,
      dropThroughTimer: 0,
      dashTimer: 0,
      dashCooldown: 0,
      dashOffset: 0,
      chaseOffset: 0,
      invulnTimer: 0,
      hurtRecoilTimer: 0,
      inFloodWater: false,
      runCycle: 0,
      squashX: 1,
      squashY: 1,
      expression: 'happy',
      scarf,
    };
  }

  private resetScarfNodes(): void {
    const r = this.runner;
    for (let i = 0; i < r.scarf.length; i++) {
      r.scarf[i].x = r.x - i * 9;
      r.scarf[i].y = r.y - 46;
    }
  }

  private updateScarf(dt: number, windSpeed: number): void {
    const r = this.runner;
    const isSliding = r.slideTimer > 0 && r.grounded && !r.onBalcony;
    const anchorX = r.x - 4;
    const anchorY = r.y - (isSliding ? 24 : 46);

    r.scarf[0].x = anchorX;
    r.scarf[0].y = anchorY;

    const segLen = 8.5;
    for (let i = 1; i < r.scarf.length; i++) {
      const prev = r.scarf[i - 1];
      const curr = r.scarf[i];

      curr.x -= (windSpeed * 0.62 + 95) * dt;
      curr.y += Math.sin(this.elapsedTime * 15 - i * 0.9) * 32 * dt;

      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      const dist = Math.hypot(dx, dy) || 0.001;
      curr.x = prev.x + (dx / dist) * segLen;
      curr.y = prev.y + (dy / dist) * segLen;
    }
  }

  // ==================== PARTICLES & FX ====================

  public triggerShake(magnitude: number, duration: number): void {
    this.shakeMagnitude = Math.max(this.shakeMagnitude, magnitude);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }

  private spawnDustPuffs(x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 18,
        y: y - 3,
        vx: -80 - Math.random() * 110,
        vy: -25 - Math.random() * 65,
        size: 5 + Math.random() * 5,
        alpha: 0.78,
        life: 0.35 + Math.random() * 0.15,
        maxLife: 0.5,
        color: '#FFFDF7',
        shape: 'circle',
        rotation: 0,
        vRot: 0,
        gravity: 40,
      });
    }
  }

  private spawnDoubleJumpRing(x: number, y: number): void {
    this.particles.push({
      x,
      y,
      vx: -40,
      vy: 15,
      size: 12,
      alpha: 0.92,
      life: 0.3,
      maxLife: 0.3,
      color: '#FFFFFF',
      shape: 'ring',
      rotation: 0,
      vRot: 0,
      gravity: 0,
    });
  }

  private spawnSpringRing(x: number, y: number): void {
    this.particles.push({
      x,
      y,
      vx: -30,
      vy: 10,
      size: 16,
      alpha: 0.98,
      life: 0.38,
      maxLife: 0.38,
      color: '#84CC16',
      shape: 'ring',
      rotation: 0,
      vRot: 0,
      gravity: 0,
    });
    for (let i = 0; i < 8; i++) {
      const ang = (Math.PI * 2 * i) / 8;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * 135,
        vy: Math.sin(ang) * 65 + 20,
        size: 4.5,
        alpha: 1,
        life: 0.38,
        maxLife: 0.38,
        color: i % 2 === 0 ? '#A3E635' : '#FEF08A',
        shape: 'star',
        rotation: ang,
        vRot: 5,
        gravity: 160,
      });
    }
  }

  private spawnNetDashBurst(x: number, y: number): void {
    for (let i = 0; i < 10; i++) {
      const ang = (Math.random() - 0.5) * 1.4;
      const spd = 85 + Math.random() * 175;
      this.particles.push({
        x,
        y: y + (Math.random() - 0.5) * 28,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 3.5 + Math.random() * 3,
        alpha: 0.95,
        life: 0.28,
        maxLife: 0.28,
        color: i % 2 === 0 ? '#FACC15' : '#FFFFFF',
        shape: 'star',
        rotation: ang,
        vRot: 4,
        gravity: 0,
      });
    }
  }

  private spawnFixBurst(x: number, y: number): void {
    // Crisp golden burst when stamping out a fresh mischief!
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 18,
      alpha: 1,
      life: 0.44,
      maxLife: 0.44,
      color: '#FACC15',
      shape: 'ring',
      rotation: 0,
      vRot: 0,
      gravity: 0,
    });

    for (let i = 0; i < 20; i++) {
      const ang = (Math.PI * 2 * i) / 20 + Math.random() * 0.2;
      const spd = 120 + Math.random() * 220;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        size: 4.5 + Math.random() * 3.5,
        alpha: 1,
        life: 0.55 + Math.random() * 0.2,
        maxLife: 0.75,
        color: i % 3 === 0 ? '#FFFFFF' : i % 3 === 1 ? '#FACC15' : '#FFE066',
        shape: 'star',
        rotation: ang,
        vRot: 6,
        gravity: 230,
      });
    }
  }

  private spawnPowerUpBurst(x: number, y: number, color: string): void {
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 20,
      alpha: 1,
      life: 0.48,
      maxLife: 0.48,
      color,
      shape: 'ring',
      rotation: 0,
      vRot: 0,
      gravity: 0,
    });
    for (let i = 0; i < 18; i++) {
      const ang = (Math.PI * 2 * i) / 18;
      const spd = 115 + Math.random() * 200;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        size: 4.5 + Math.random() * 3,
        alpha: 1,
        life: 0.55,
        maxLife: 0.55,
        color: i % 2 === 0 ? '#FFFFFF' : color,
        shape: 'star',
        rotation: ang,
        vRot: 7,
        gravity: 200,
      });
    }
  }

  private spawnCelebrationConfetti(x: number, y: number, count: number): void {
    const confettiColors = ['#FACC15', '#00E5FF', '#FF1E2D', '#1FE066', '#FB923C', '#FFFFFF'];
    for (let i = 0; i < count; i++) {
      const ang = -Math.PI * 0.92 + Math.random() * Math.PI * 0.84;
      const spd = 160 + Math.random() * 360;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 80,
        size: 5 + Math.random() * 5,
        alpha: 1,
        life: 1.5 + Math.random() * 0.6,
        maxLife: 2.1,
        color: confettiColors[i % confettiColors.length],
        shape: 'confetti',
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 12,
        gravity: 310,
      });
    }
  }

  private spawnButterflyDust(x: number, y: number, intense: boolean): void {
    // Sparkling golden + white/orange trail so everyone tracks the butterfly!
    this.particles.push({
      x,
      y,
      vx: -70 - Math.random() * 48,
      vy: (Math.random() - 0.5) * 38,
      size: intense ? 4.8 + Math.random() * 2.8 : 3.4 + Math.random() * 2.2,
      alpha: intense ? 0.98 : 0.88,
      life: 0.52 + Math.random() * 0.25,
      maxLife: 0.77,
      color:
        Math.random() < 0.48
          ? '#FFC400'
          : Math.random() < 0.55
            ? '#FFFFFF'
            : '#FF9F1C',
      shape: Math.random() < 0.62 ? 'star' : 'circle',
      rotation: Math.random() * Math.PI,
      vRot: 4,
      gravity: -12,
    });
  }

  private spawnAmbientWeather(dt: number): void {
    if (this.particles.length > 260) return;

    // Storm Rain in Level 3 or active Flood/Lightning Storm
    if (
      this.level === 3 ||
      this.disasters.floodLevel > 0.25 ||
      this.disasters.stormIntensity > 0.25
    ) {
      const rate = this.level === 3 ? 48 : 28 + this.disasters.floodLevel * 38;
      if (Math.random() < dt * rate) {
        this.particles.push({
          x: Math.random() * (this.worldWidth + 240),
          y: -15,
          vx: -260,
          vy: 780,
          size: 12,
          alpha: 0.45,
          life: 1.05,
          maxLife: 1.05,
          color: '#BAE6FD',
          shape: 'drop',
          rotation: 0.34,
          vRot: 0,
          gravity: 0,
        });
      }
    }

    // Rising glowing embers during Wildfire or Level 3 Chaos!
    if (
      (this.level === 3 || this.disasters.fireIntensity > 0.2) &&
      this.disasters.floodLevel < 0.12 &&
      Math.random() < dt * 26
    ) {
      this.particles.push({
        x: Math.random() * this.worldWidth,
        y: this.groundY + 10,
        vx: -100 - Math.random() * 140,
        vy: -85 - Math.random() * 120,
        size: 3.5 + Math.random() * 3.5,
        alpha: 0.94,
        life: 1.6,
        maxLife: 1.6,
        color: Math.random() < 0.5 ? '#FF3B1F' : '#FACC15',
        shape: 'circle',
        rotation: 0,
        vRot: 0,
        gravity: -28,
      });
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }

      if (pt.shape === 'ring') {
        pt.size += dt * 175;
      } else {
        pt.vy += pt.gravity * dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.rotation += pt.vRot * dt;
      }
    }
  }

  private updateCallouts(dt: number): void {
    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.life -= dt;
      c.y += c.vy * dt;
      c.vy *= Math.exp(-dt * 2.5);
      if (c.life <= 0) {
        this.callouts.splice(i, 1);
      }
    }
  }

  private randRange(min: number, max: number): number {
    return min + Math.random() * (max - min);
  }
}
