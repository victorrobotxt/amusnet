export type GameState = 'TITLE' | 'PLAYING' | 'LEVEL_TRANSITION' | 'GAME_OVER';

export type LevelNumber = 1 | 2 | 3;

export type TriggerType = 'fire' | 'hydrant' | 'brick' | 'wire';

export type Tier = 'street' | 'balcony';

export type ChaosLevel = 0 | 1 | 2 | 3;

export type PowerUpKind = 'speed' | 'jump' | 'net_throw' | 'heart';

export type BirdSpecies = 'pigeon' | 'crow';

export type BirdAltitude = 'low' | 'mid';

export interface PhysicsConfig {
  baseWorldHeight: number;
  minWorldWidth: number;
  balconyHeight: number;
  gravity: number;
  jumpVelocity: number;
  doubleJumpVelocity: number;
  springJumpVelocity: number;
  springDoubleJumpVelocity: number;
  springGravityScale: number;
  jumpCutMultiplier: number;
  fastFallVelocity: number;
  coyoteTime: number;
  jumpBufferTime: number;
  slideDuration: number;
  dropThroughDuration: number;
  dashDuration: number;
  dashCooldown: number;
  dashForwardLunge: number;
  dashGravityScale: number;
  netFixGenerosity: number;
  hazardTightness: number;
  runnerWidth: number;
  runnerHeight: number;
  runnerSlideHeight: number;
  invulnerabilityDuration: number;
  maxHearts: number;
}

export interface LevelPacingSpec {
  level: LevelNumber;
  badgeText: string;
  name: string;
  subtitle: string;
  baseScrollSpeed: number;
  maxScrollSpeed: number;
  speedRampPerSecond: number;
  eventIntervalStart: number;
  eventIntervalMin: number;
  intervalDecayPerEvent: number;
  fixProgressGain: number;
  passiveChaseGain: number;
  pitIntervalMin: number;
  pitIntervalMax: number;
  pitWidthMin: number;
  pitWidthMax: number;
  birdIntervalMin: number;
  birdIntervalMax: number;
  birdFlockChance: number;
}

export interface PacingConfig {
  floodDragMultiplier: number;
  firstTriggerDelay: number;
  secondTriggerDelay: number;
  fuseDuration: number;
  disasterDuration: number;
  levelTransitionDuration: number;
  hitProgressPenalty: number;
  pitProgressPenalty: number;
  speedProgressGain: number;
  netSnagProgressGain: number;
  netSnagDuration: number;
  powerUpIntervalMin: number;
  powerUpIntervalMax: number;
  speedDuration: number;
  jumpDuration: number;
  fixScoreBase: number;
  streakBonusStep: number;
  hitstopFix: number;
  hitstopDisaster: number;
  hitstopHit: number;
  levels: LevelPacingSpec[];
}

export interface GameConfig {
  physics: PhysicsConfig;
  pacing: PacingConfig;
}

export interface TriggerDefinition {
  id: TriggerType;
  name: string;
  icon: string;
  disasterIcon: string;
  disasterName: string;
  bannerText: string;
  allowedTiers: Tier[];
  accentColor: string;
  disasterColor: string;
  missedHeadlineTemplates: string[];
  disasterHeadlineTemplates: string[];
}

export interface PaletteConfig {
  level: LevelNumber;
  name: string;
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  hazeColor: string;
  bgOutline: string;
  cloudFill: string;
  cloudShade: string;
  hillFar: string;
  hillNear: string;
  buildingPalette: string[];
  roofColor: string;
  windowLit: string;
  treeFoliage: string;
  treeShade: string;
  grassTop: string;
  grassHighlight: string;
  grassShade: string;
  earthBrick: string;
  earthBrickDark: string;
  earthMortar: string;
  balconyDeck: string;
  balconyTrim: string;
  awningA: string;
  awningB: string;
  lampGlow: string;
  platformDeck: string;
  platformTrim: string;
  platformAwningA: string;
  platformAwningB: string;
  platformAwningAlt: string;
}

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface InterpolatedPalette {
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  hazeColor: string;
  bgOutline: string;
  cloudFill: string;
  cloudShade: string;
  hillFar: string;
  hillNear: string;
  buildingPalette: string[];
  roofColor: string;
  windowLit: string;
  treeFoliage: string;
  treeShade: string;
  grassTop: string;
  grassHighlight: string;
  grassShade: string;
  earthBrick: string;
  earthBrickDark: string;
  earthMortar: string;
  balconyDeck: string;
  balconyTrim: string;
  awningA: string;
  awningB: string;
  lampGlow: string;
  platformDeck: string;
  platformTrim: string;
  platformAwningA: string;
  platformAwningB: string;
  platformAwningAlt: string;
}

export interface BalconyPlatform {
  id: number;
  x: number;
  y: number;
  width: number;
  style: 'awning_red' | 'awning_teal' | 'brick_terrace' | 'wood_balcony';
  hasFlowerbox: boolean;
}

export interface GroundPit {
  id: number;
  x: number;
  width: number;
  triggered: boolean;
}

export interface FlyingBird {
  id: number;
  species: BirdSpecies;
  altitude: BirdAltitude;
  x: number;
  y: number;
  baseY: number;
  vx: number;
  width: number;
  height: number;
  wingPhase: number;
  bobPhase: number;
  hitPlayer: boolean;
  knockedAway: boolean;
  knockVx: number;
  knockVy: number;
  knockRot: number;
}

export interface PowerUpItem {
  id: number;
  kind: PowerUpKind;
  x: number;
  y: number;
  baseY: number;
  radius: number;
  phase: number;
  collected: boolean;
  collectAnim: number;
}

export interface ActivePowerUp {
  kind: 'speed' | 'jump';
  remaining: number;
  duration: number;
}

export interface ThrownNetProjectile {
  id: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  progress: number;
  rotation: number;
}

export type TriggerStatus = 'APPROACHING' | 'ALERT' | 'FIXED' | 'MISSED';

export interface TriggerProp {
  id: number;
  type: TriggerType;
  tier: Tier;
  x: number;
  y: number;
  radius: number;
  status: TriggerStatus;
  alertTime: number;
  fixAnimTime: number;
  rippleRadius: number;
  wobblePhase: number;
  mischiefFlash: number;
}

export interface EscalationFuse {
  id: number;
  type: TriggerType;
  remaining: number;
  duration: number;
}

export interface ActiveDisaster {
  id: number;
  type: TriggerType;
  remaining: number;
  duration: number;
  intensity: number;
  spawnTimer: number;
}

export type HazardKind =
  | 'wildfire_wall'
  | 'flood_surge'
  | 'quake_fissure'
  | 'quake_brick'
  | 'lightning_bolt';

export interface DisasterHazard {
  id: number;
  kind: HazardKind;
  sourceDisaster: TriggerType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  telegraph: number;
  maxTelegraph: number;
  activeTime: number;
  maxActiveTime: number;
  phase: number;
  hitPlayer: boolean;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: string;
  shape: 'circle' | 'spark' | 'confetti' | 'drop' | 'smoke' | 'ring' | 'star' | 'flame';
  rotation: number;
  vRot: number;
  gravity: number;
}

export interface FloatingCallout {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
}

export interface BannerAlert {
  text: string;
  subtext?: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface ScarfNode {
  x: number;
  y: number;
}

export type RunnerExpression = 'happy' | 'focused' | 'surprised' | 'hurt' | 'victory';

export interface RunnerState {
  x: number;
  baseX: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  grounded: boolean;
  onBalcony: boolean;
  fallingInPit: boolean;
  jumpsRemaining: number;
  coyoteTimer: number;
  jumpBufferTimer: number;
  slideTimer: number;
  slideHeld: boolean;
  dropThroughTimer: number;
  dashTimer: number;
  dashCooldown: number;
  dashOffset: number;
  chaseOffset: number;
  invulnTimer: number;
  hurtRecoilTimer: number;
  inFloodWater: boolean;
  runCycle: number;
  squashX: number;
  squashY: number;
  expression: RunnerExpression;
  scarf: ScarfNode[];
}

export interface ButterflyState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  wingPhase: number;
  hoverTime: number;
  mode:
    | 'CRUISE'
    | 'SWOOP_TO_PROP'
    | 'BOOP'
    | 'SNAGGED'
    | 'DODGE_TAUNT'
    | 'CAUGHT'
    | 'ESCAPING';
  targetX: number;
  targetY: number;
  swoopPropId: number | null;
  boopTimer: number;
  snagTimer: number;
  snagDuration: number;
  dodgeTimer: number;
  mischiefFlashTimer: number;
  glowIntensity: number;
  facing: 1 | -1;
}

export type DefeatCause = TriggerType | 'tsunami' | 'pit' | 'bird' | null;

export interface LevelTransitionState {
  completedLevel: 1 | 2;
  nextLevel: 2 | 3;
  elapsed: number;
  duration: number;
  escaped: boolean;
  stormTriggered: boolean;
}

export interface RunSummary {
  levelReached: LevelNumber;
  levelBadge: string;
  levelName: string;
  survivalSeconds: number;
  level3Seconds: number;
  fixedCount: number;
  missedCount: number;
  disastersTriggered: TriggerType[];
  headline: string;
  subheadline: string;
  causeOfDefeat: DefeatCause;
}

export interface HudSnapshot {
  state: GameState;
  level: LevelNumber;
  levelBadge: string;
  levelName: string;
  chaseProgress: number; // 0..100 used ONLY visually for slider position
  hearts: number;
  maxHearts: number;
  activePowerUp: {
    kind: 'speed' | 'jump';
    icon: string;
    label: string;
    ratio: number;
    color: string;
  } | null;
  muted: boolean;
  isTouchDevice: boolean;
  touchHintsSeen: { left: boolean; right: boolean };
  summary: RunSummary | null;
}
