import palettesData from '../data/palettes.json';
import type {
  GroundPit,
  BalconyPlatform,
  DisasterHazard,
  FlyingBird,
  InterpolatedPalette,
  PaletteConfig,
  PowerUpItem,
  RGB,
  TriggerProp,
} from '../types';
import type { Game } from './Game';

const INK = '#1E1B24';

interface ParsedPalette {
  skyTop: RGB;
  skyMid: RGB;
  skyBottom: RGB;
  hazeColor: RGB;
  bgOutline: RGB;
  cloudFill: RGB;
  cloudShade: RGB;
  hillFar: RGB;
  hillNear: RGB;
  buildingPalette: RGB[];
  roofColor: RGB;
  windowLit: RGB;
  treeFoliage: RGB;
  treeShade: RGB;
  grassTop: RGB;
  grassHighlight: RGB;
  grassShade: RGB;
  earthBrick: RGB;
  earthBrickDark: RGB;
  earthMortar: RGB;
  balconyDeck: RGB;
  balconyTrim: RGB;
  awningA: RGB;
  awningB: RGB;
  lampGlow: RGB;
  platformDeck: RGB;
  platformTrim: RGB;
  platformAwningA: RGB;
  platformAwningB: RGB;
  platformAwningAlt: RGB;
}

interface CozyBuildingSpec {
  x: number;
  w: number;
  h: number;
  roof: 'gable' | 'mansard' | 'flat_trim';
  colorIdx: number;
  cols: number;
  hasAwning: boolean;
  hasChimney: boolean;
  hasTreeAfter: boolean;
}

export class Renderer {
  private palettes: ParsedPalette[];
  private midBuildings: CozyBuildingSpec[] = [];
  private cachedPalette: InterpolatedPalette | null = null;
  private cachedPaletteLevel = Number.NaN;
  private visiblePitsScratch: GroundPit[] = [];
  private static byX = (a: { x: number }, b: { x: number }): number => a.x - b.x;
  private readonly midLoopWidth = 1520;


  constructor() {
    const raw = palettesData as PaletteConfig[];
    this.palettes = raw.map((p) => ({
      skyTop: this.hexToRgb(p.skyTop),
      skyMid: this.hexToRgb(p.skyMid),
      skyBottom: this.hexToRgb(p.skyBottom),
      hazeColor: this.hexToRgb(p.hazeColor),
      bgOutline: this.hexToRgb(p.bgOutline),
      cloudFill: this.hexToRgb(p.cloudFill),
      cloudShade: this.hexToRgb(p.cloudShade),
      hillFar: this.hexToRgb(p.hillFar),
      hillNear: this.hexToRgb(p.hillNear),
      buildingPalette: p.buildingPalette.map((c) => this.hexToRgb(c)),
      roofColor: this.hexToRgb(p.roofColor),
      windowLit: this.hexToRgb(p.windowLit),
      treeFoliage: this.hexToRgb(p.treeFoliage),
      treeShade: this.hexToRgb(p.treeShade),
      grassTop: this.hexToRgb(p.grassTop),
      grassHighlight: this.hexToRgb(p.grassHighlight),
      grassShade: this.hexToRgb(p.grassShade),
      earthBrick: this.hexToRgb(p.earthBrick),
      earthBrickDark: this.hexToRgb(p.earthBrickDark),
      earthMortar: this.hexToRgb(p.earthMortar),
      balconyDeck: this.hexToRgb(p.balconyDeck),
      balconyTrim: this.hexToRgb(p.balconyTrim),
      awningA: this.hexToRgb(p.awningA),
      awningB: this.hexToRgb(p.awningB),
      lampGlow: this.hexToRgb(p.lampGlow),
      platformDeck: this.hexToRgb(p.platformDeck),
      platformTrim: this.hexToRgb(p.platformTrim),
      platformAwningA: this.hexToRgb(p.platformAwningA),
      platformAwningB: this.hexToRgb(p.platformAwningB),
      platformAwningAlt: this.hexToRgb(p.platformAwningAlt),
    }));

    this.generateCozyNeighborhood();
  }

  private generateCozyNeighborhood(): void {
    const specs: Array<[number, number, CozyBuildingSpec['roof'], number, boolean, boolean, boolean]> = [
      [134, 185, 'gable', 3, true, true, true],
      [112, 152, 'mansard', 2, false, false, false],
      [148, 214, 'gable', 3, true, true, true],
      [122, 172, 'flat_trim', 3, false, false, true],
      [138, 198, 'mansard', 3, true, true, false],
      [108, 148, 'gable', 2, false, false, true],
      [152, 222, 'mansard', 4, true, true, true],
      [126, 168, 'gable', 3, false, false, false],
      [136, 192, 'flat_trim', 3, true, true, true],
    ];

    let x = 0;
    for (let i = 0; i < specs.length; i++) {
      const [w, h, roof, cols, hasAwning, hasChimney, hasTreeAfter] = specs[i];
      this.midBuildings.push({
        x,
        w,
        h,
        roof,
        colorIdx: i % 5,
        cols,
        hasAwning,
        hasChimney,
        hasTreeAfter,
      });
      x += w + (hasTreeAfter ? 44 : 18);
    }
  }

  public render(ctx: CanvasRenderingContext2D, game: Game): void {
    const w = game.worldWidth;
    const h = game.worldHeight;
    const pal = this.getInterpolatedPalette(game.visualLevel);

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Camera Shake (Impact shake + Earthquake tremor)
    let shakeX = 0;
    let shakeY = 0;
    if (game.shakeTime > 0) {
      const mag = game.shakeMagnitude * Math.min(1, game.shakeTime * 3.5);
      shakeX += (Math.random() - 0.5) * mag * 2;
      shakeY += (Math.random() - 0.5) * mag * 2;
    }
    if (game.disasters.quakeRumble > 0.05 && game.state === 'PLAYING') {
      const q = game.disasters.quakeRumble * 4.5;
      shakeX += Math.sin(game.elapsedTime * 55) * q;
      shakeY += Math.cos(game.elapsedTime * 68) * q * 0.85;
    }
    if (shakeX !== 0 || shakeY !== 0) {
      ctx.translate(shakeX, shakeY);
    }

    // 1. VIBRANT STORYBOOK SKY, SUN/ECLIPSE & FLUFFY OUTLINED CLOUDS
    this.drawSkyAndClouds(ctx, game, pal, w, h);

    // 2. FAR ROLLING STORYBOOK HILLS (0.14x parallax)
    this.drawFarHills(ctx, game, pal, w);

    // 3. COZY DETAILED BUILDINGS, TREES & STREETLAMPS (0.36x parallax)
    this.drawCozyBuildings(ctx, game, pal, w);

    // Atmospheric perspective: misty wash pushes the whole backdrop into the distance
    ctx.fillStyle = this.withAlpha(pal.hazeColor, 0.32);
    ctx.fillRect(-25, -25, w + 50, game.groundY + 25);

    // 4. FOREGROUND TILED GRASS + COBBLESTONE GROUND WITH REAL PITS!
    this.drawIllustratedGroundWithPits(ctx, game, pal, w, h);

    // 5. BALCONIES & STRIPED CAFE AWNINGS
    this.drawBalconies(ctx, game, pal);

    // 6. EARTHQUAKE FISSURES
    this.drawFissures(ctx, game);

    // 7. BUTTERFLY MISCHIEF TARGETS (fire / hydrant / brick / wire)
    for (const prop of game.props) {
      this.drawTriggerProp(ctx, prop, game);
    }

    // 8. INDEPENDENT POWER-UP BADGES (SPEED / JUMP / NET!)
    for (const pu of game.powerUps) {
      this.drawPowerUpItem(ctx, pu, game);
    }

    // 9. FLYING BIRDS (FLAPPING PIGEONS & CROWS AT 2 ALTITUDES)
    for (const bird of game.birds) {
      this.drawFlyingBird(ctx, bird, game);
    }

    // 10. DISASTER HAZARDS
    for (const hazard of game.disasters.hazards) {
      if (hazard.kind === 'quake_fissure') continue;
      this.drawHazard(ctx, hazard, game);
    }

    // 11. FLASH FLOOD WATER LAYER
    if (game.disasters.floodLevel > 0.02) {
      this.drawFloodWater(ctx, game, w, h);
    }

    // 12. HIGH-CONTRAST RUNNER + NET
    this.drawRunner(ctx, game);

    // 13. VIVID CRIMSON GLOWING BUTTERFLY
    this.drawButterfly(ctx, game);

    // 14. THROWN NET! PROJECTILES
    for (const tn of game.thrownNets) {
      this.drawThrownNet(ctx, tn.x, tn.y, tn.rotation);
    }

    // 15. SPEED SPRINT MOTION LINES
    if (game.speedEffectRatio > 0.04) {
      this.drawTurboSpeedLines(ctx, game, w, h);
    }

    // 16. PARTICLES
    this.drawParticles(ctx, game);

    // 17. SURGING FOAMY TSUNAMI WAVE (LEVEL 3)
    if (game.disasters.tsunamiProgress > 0.02) {
      this.drawTsunamiWave(ctx, game, w, h);
    }

    // 18. LIGHTNING SCREEN FLASH
    if (game.disasters.lightningFlash > 0.01) {
      ctx.fillStyle = `rgba(224, 242, 254, ${game.disasters.lightningFlash * 0.4})`;
      ctx.fillRect(-20, -20, w + 40, h + 40);
    }

    // 19. CALLOUTS & BANNERS
    this.drawCallouts(ctx, game);
    if (game.banner) {
      this.drawBanner(ctx, game, w);
    }

    ctx.restore();
  }

  // ==================== LAYER 1: SKY, SUN & FLUFFY CARTOON CLOUDS ====================

  private drawSkyAndClouds(
    ctx: CanvasRenderingContext2D,
    game: Game,
    pal: InterpolatedPalette,
    w: number,
    h: number
  ): void {
    const grad = ctx.createLinearGradient(0, 0, 0, game.groundY + 40);
    grad.addColorStop(0, pal.skyTop);
    grad.addColorStop(0.55, pal.skyMid);
    grad.addColorStop(1, pal.skyBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(-25, -25, w + 50, h + 50);

    // Soft hazy horizon band (atmospheric perspective — NO sun, nothing bright competing with gameplay)
    const hazeBand = ctx.createLinearGradient(0, game.groundY - 300, 0, game.groundY);
    hazeBand.addColorStop(0, this.withAlpha(pal.hazeColor, 0));
    hazeBand.addColorStop(1, this.withAlpha(pal.hazeColor, 0.55));
    ctx.fillStyle = hazeBand;
    ctx.fillRect(-25, game.groundY - 300, w + 50, 340);

    // Level 3 dramatic background storm cracks & ambient lightning bolts!
    if (game.visualLevel > 1.4) {
      const stormAlpha = Math.min(1, (game.visualLevel - 1.4) / 0.6);
      const flashPulse = Math.sin(game.elapsedTime * 3.7) > 0.88 ? 0.85 : 0.18;
      ctx.save();
      ctx.strokeStyle = `rgba(186, 230, 253, ${stormAlpha * flashPulse * 0.55})`;
      ctx.lineWidth = 2;
      this.traceLightningPath(ctx, w * 0.24, 0, game.groundY - 190, 3);
      ctx.stroke();
      this.traceLightningPath(ctx, w * 0.63, 0, game.groundY - 210, 9);
      ctx.stroke();
      ctx.restore();
    }

    // Fluffy outlined Mario/storybook clouds!
    const cloudLoop = w + 420;
    const cloudOffset = (game.scrollDistance * 0.055) % cloudLoop;
    for (let i = 0; i < 6; i++) {
      const cx =
        (((i * 285 - cloudOffset) % cloudLoop) + cloudLoop) % cloudLoop - 180;
      const cy = Math.max(76, game.groundY - 420 + (i % 3) * 62);
      const scale = 0.82 + (i % 3) * 0.22;
      this.drawFluffyCartoonCloud(ctx, cx, cy, scale, pal);
    }
  }

  private drawFluffyCartoonCloud(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    s: number,
    pal: InterpolatedPalette
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);

    // Seamless outer cartoon ink silhouette (zero internal arc seams!)
    const drawPuffs = (pad: number) => {
      ctx.beginPath();
      ctx.arc(8, -2, 18 + pad, 0, Math.PI * 2);
      ctx.arc(30, -14, 24 + pad, 0, Math.PI * 2);
      ctx.arc(58, -11, 21 + pad, 0, Math.PI * 2);
      ctx.arc(78, -1, 16 + pad, 0, Math.PI * 2);
      ctx.fill();
      this.roundRect(ctx, -10 - pad, -2, 104 + pad * 2, 18 + pad, 10);
      ctx.fill();
    };

    // Soft hazy cloud — no ink outline so it recedes into the sky
    ctx.globalAlpha = 0.75;

    // 1. Soft lower belly shading layer
    ctx.fillStyle = pal.cloudShade;
    drawPuffs(0);

    // 3. Bright cream sunlit upper puff layer
    ctx.fillStyle = pal.cloudFill;
    ctx.beginPath();
    ctx.arc(8, -4, 16.5, 0, Math.PI * 2);
    ctx.arc(30, -16, 22.5, 0, Math.PI * 2);
    ctx.arc(58, -13, 19.5, 0, Math.PI * 2);
    ctx.arc(78, -3, 14.5, 0, Math.PI * 2);
    ctx.fill();
    this.roundRect(ctx, -6, -6, 96, 14, 7);
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  // ==================== LAYER 2: ROLLING STORYBOOK HILLS ====================

  private drawFarHills(
    ctx: CanvasRenderingContext2D,
    game: Game,
    pal: InterpolatedPalette,
    w: number
  ): void {
    const gy = game.groundY;
    const farSpan = 520;
    const farOff = (game.scrollDistance * 0.12) % farSpan;

    // Back gentle rolling hills
    ctx.fillStyle = pal.hillFar;
    ctx.strokeStyle = this.withAlpha(pal.bgOutline, 0.45);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-40, gy + 10);
    for (let x = -farSpan - farOff; x <= w + farSpan; x += farSpan) {
      ctx.quadraticCurveTo(x + farSpan * 0.25, gy - 235, x + farSpan * 0.5, gy - 125);
      ctx.quadraticCurveTo(x + farSpan * 0.78, gy - 205, x + farSpan, gy - 110);
    }
    ctx.lineTo(w + 60, gy + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Closer Mario-style rounded storybook hills
    const nearSpan = 420;
    const nearOff = (game.scrollDistance * 0.2) % nearSpan;
    ctx.fillStyle = pal.hillNear;
    ctx.beginPath();
    ctx.moveTo(-40, gy + 10);
    for (let x = -nearSpan - nearOff; x <= w + nearSpan; x += nearSpan) {
      ctx.quadraticCurveTo(x + nearSpan * 0.3, gy - 155, x + nearSpan * 0.62, gy - 70);
      ctx.quadraticCurveTo(x + nearSpan * 0.82, gy - 125, x + nearSpan, gy - 68);
    }
    ctx.lineTo(w + 60, gy + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // ==================== LAYER 3: COZY ILLUSTRATED BUILDINGS & TREES ====================

  private drawCozyBuildings(
    ctx: CanvasRenderingContext2D,
    game: Game,
    pal: InterpolatedPalette,
    w: number
  ): void {
    const baseY = game.groundY;
    const offset = (game.scrollDistance * 0.36) % this.midLoopWidth;
    const blackoutFlicker = 0.85;

    for (let tile = -1; tile <= Math.ceil(w / this.midLoopWidth) + 1; tile++) {
      const startX = tile * this.midLoopWidth - offset;
      if (startX > w + 180 || startX + this.midLoopWidth < -180) continue;

      for (let idx = 0; idx < this.midBuildings.length; idx++) {
        const b = this.midBuildings[idx];
        const bx = startX + b.x;
        if (bx > w + 120 || bx + b.w + 55 < -120) continue;
        const topY = baseY - b.h;

        // Chimney
        if (b.hasChimney) {
          ctx.fillStyle = pal.roofColor;
          ctx.strokeStyle = this.withAlpha(pal.bgOutline, 0.55);
          ctx.lineWidth = 1.5;
          ctx.fillRect(bx + b.w - 30, topY - 40, 18, 36);
          ctx.strokeRect(bx + b.w - 30, topY - 40, 18, 36);
          ctx.fillRect(bx + b.w - 33, topY - 44, 24, 6);
          ctx.strokeRect(bx + b.w - 33, topY - 44, 24, 6);
        }

        // Building Facade Body
        ctx.fillStyle = pal.buildingPalette[b.colorIdx % pal.buildingPalette.length];
        ctx.strokeStyle = this.withAlpha(pal.bgOutline, 0.55);
        ctx.lineWidth = 1.6;
        ctx.fillRect(bx, topY, b.w, b.h + 4);
        ctx.strokeRect(bx, topY, b.w, b.h + 4);

        // Subtle side shadow for hand-crafted depth
        ctx.fillStyle = 'rgba(30, 27, 36, 0.12)';
        ctx.fillRect(bx + b.w - 14, topY + 2, 13, b.h);

        // Charming Roofs (Pitched Brick Gable / Cozy Mansard / Cornice Trim)
        ctx.fillStyle = pal.roofColor;
        ctx.strokeStyle = this.withAlpha(pal.bgOutline, 0.55);
        ctx.lineWidth = 1.6;
        if (b.roof === 'gable') {
          ctx.beginPath();
          ctx.moveTo(bx - 10, topY + 3);
          ctx.lineTo(bx + b.w * 0.5, topY - 34);
          ctx.lineTo(bx + b.w + 10, topY + 3);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (b.roof === 'mansard') {
          ctx.beginPath();
          ctx.moveTo(bx - 8, topY + 2);
          ctx.lineTo(bx + 14, topY - 26);
          ctx.lineTo(bx + b.w - 14, topY - 26);
          ctx.lineTo(bx + b.w + 8, topY + 2);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillRect(bx - 6, topY - 12, b.w + 12, 14);
          ctx.strokeRect(bx - 6, topY - 12, b.w + 12, 14);
        }

        // Cozy Lit Windows with Mullions & Sills!
        const rows = Math.max(1, Math.floor((b.h - 62) / 38));
        const colStep = b.w / (b.cols + 1);
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < b.cols; c++) {
            const wx = bx + colStep * (c + 1) - 10;
            const wy = topY + 18 + r * 38;
            const isLit = (idx * 5 + r * 3 + c * 7) % 4 !== 0;

            ctx.fillStyle = isLit
              ? this.withAlpha(pal.windowLit, blackoutFlicker)
              : this.withAlpha(pal.bgOutline, 0.35);
            ctx.strokeStyle = this.withAlpha(pal.bgOutline, 0.55);
            ctx.lineWidth = 2;
            this.roundRect(ctx, wx, wy, 20, 24, 4);
            ctx.fill();
            ctx.stroke();

            // Window cross mullions
            ctx.beginPath();
            ctx.moveTo(wx + 10, wy);
            ctx.lineTo(wx + 10, wy + 24);
            ctx.moveTo(wx, wy + 12);
            ctx.lineTo(wx + 20, wy + 12);
            ctx.stroke();

            // Cozy sill
            ctx.fillStyle = pal.balconyTrim;
            ctx.fillRect(wx - 2, wy + 23, 24, 4);
            ctx.strokeRect(wx - 2, wy + 23, 24, 4);
          }
        }

        // Ground-floor Striped Cafe Awning
        if (b.hasAwning) {
          const awX = bx + 10;
          const awY = baseY - 48;
          const awW = b.w - 20;
          const stripes = Math.max(4, Math.floor(awW / 18));
          const sw = awW / stripes;
          for (let s = 0; s < stripes; s++) {
            ctx.fillStyle = s % 2 === 0 ? pal.awningA : pal.awningB;
            ctx.strokeStyle = this.withAlpha(pal.bgOutline, 0.55);
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(awX + s * sw, awY);
            ctx.lineTo(awX + (s + 1) * sw, awY);
            ctx.lineTo(awX + (s + 1) * sw, awY + 14);
            ctx.arc(awX + (s + 0.5) * sw, awY + 14, sw * 0.5, 0, Math.PI);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
        }

        // Cozy Fluffy Mario Tree + Glowing Streetlamp between buildings!
        if (b.hasTreeAfter) {
          const treeX = bx + b.w + 22;
          this.drawCartoonTree(ctx, treeX, baseY, pal);
        }

        const lampX = bx + b.w + 8;
        this.drawStreetLamp(ctx, lampX, baseY, pal, game, idx);
      }
    }
  }

  private drawCartoonTree(
    ctx: CanvasRenderingContext2D,
    x: number,
    baseY: number,
    pal: InterpolatedPalette
  ): void {
    // Sturdy brown trunk
    ctx.fillStyle = pal.treeShade;
    ctx.strokeStyle = this.withAlpha(pal.bgOutline, 0.55);
    ctx.lineWidth = 1.5;
    ctx.fillRect(x - 6, baseY - 46, 12, 46);
    ctx.strokeRect(x - 6, baseY - 46, 12, 46);

    const fillCrown = (pad: number) => {
      ctx.beginPath();
      ctx.arc(x - 14, baseY - 56, 17 + pad, 0, Math.PI * 2);
      ctx.arc(x + 14, baseY - 56, 17 + pad, 0, Math.PI * 2);
      ctx.arc(x, baseY - 72, 21 + pad, 0, Math.PI * 2);
      ctx.fill();
    };

    // Soft low-contrast outline so trees recede into the haze
    ctx.fillStyle = this.withAlpha(pal.bgOutline, 0.5);
    fillCrown(1.5);

    // Rich lower foliage shade
    ctx.fillStyle = pal.treeShade;
    fillCrown(0);

    // Sunny highlight upper puffs
    ctx.fillStyle = pal.treeFoliage;
    ctx.beginPath();
    ctx.arc(x - 12, baseY - 60, 13.5, 0, Math.PI * 2);
    ctx.arc(x + 12, baseY - 60, 13.5, 0, Math.PI * 2);
    ctx.arc(x, baseY - 75, 17.5, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawStreetLamp(
    ctx: CanvasRenderingContext2D,
    x: number,
    baseY: number,
    pal: InterpolatedPalette,
    game: Game,
    seed: number
  ): void {
    ctx.fillStyle = pal.roofColor;
    ctx.strokeStyle = this.withAlpha(pal.bgOutline, 0.55);
    ctx.lineWidth = 2;
    ctx.fillRect(x - 2.5, baseY - 78, 5, 78);
    ctx.strokeRect(x - 2.5, baseY - 78, 5, 78);

    const lampOn =
      game.disasters.stormIntensity < 0.35 ||
      (seed + Math.floor(game.elapsedTime * 8)) % 3 === 0;

    // Warm sunset/storm lamp halo (especially rich in Level 2 Golden Sunset City!)
    if (lampOn) {
      const glowRadius = game.visualLevel > 0.5 ? 36 : 22;
      const glowAlpha = game.visualLevel > 0.5 ? 0.4 : 0.22;
      const g = ctx.createRadialGradient(x, baseY - 82, 2, x, baseY - 82, glowRadius);
      g.addColorStop(0, this.withAlpha(pal.lampGlow, glowAlpha));
      g.addColorStop(1, this.withAlpha(pal.lampGlow, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, baseY - 82, glowRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = lampOn ? pal.lampGlow : '#64748B';
    ctx.strokeStyle = this.withAlpha(pal.bgOutline, 0.55);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, baseY - 82, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // ==================== LAYER 4: MARIO-STYLE TILED GROUND + REAL PITS ====================

  private drawIllustratedGroundWithPits(
    ctx: CanvasRenderingContext2D,
    game: Game,
    pal: InterpolatedPalette,
    w: number,
    h: number
  ): void {
    const gy = game.groundY;
    const groundH = h - gy + 40;

    // Sort visible pits left-to-right to slice solid road segments cleanly!
    const visiblePits = this.visiblePitsScratch;
    visiblePits.length = 0;
    for (const p of game.groundPits) {
      if (p.x + p.width > -40 && p.x < w + 40) visiblePits.push(p);
    }
    visiblePits.sort(Renderer.byX);

    // Draw dark chasm background inside every pit first
    for (const pit of visiblePits) {
      const pitGrad = ctx.createLinearGradient(0, gy, 0, h + 20);
      pitGrad.addColorStop(0, '#1C1427');
      pitGrad.addColorStop(0.55, '#0F0B16');
      pitGrad.addColorStop(1, '#07050A');
      ctx.fillStyle = pitGrad;
      ctx.fillRect(pit.x, gy, pit.width, groundH);

      // Subtle depth wall shading inside pit
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(pit.x, gy, 10, groundH);
      ctx.fillRect(pit.x + pit.width - 10, gy, 10, groundH);

      // Subtle down-arrow hazard cue inside pit so even brand-new players immediately read "PIT!"
      const pulse = 0.55 + Math.sin(game.elapsedTime * 8) * 0.25;
      ctx.fillStyle = `rgba(250, 204, 21, ${pulse})`;
      ctx.beginPath();
      const cx = pit.x + pit.width * 0.5;
      ctx.moveTo(cx, gy + 44);
      ctx.lineTo(cx - 10, gy + 30);
      ctx.lineTo(cx + 10, gy + 30);
      ctx.closePath();
      ctx.fill();
    }

    // Build contiguous solid ground segments between pits
    const segments: Array<{ start: number; end: number; leftPit: boolean; rightPit: boolean }> = [];
    let cursor = -40;
    for (const pit of visiblePits) {
      if (pit.x > cursor) {
        segments.push({
          start: cursor,
          end: pit.x,
          leftPit: cursor > -40,
          rightPit: true,
        });
      }
      cursor = Math.max(cursor, pit.x + pit.width);
    }
    if (cursor < w + 40) {
      segments.push({
        start: cursor,
        end: w + 40,
        leftPit: cursor > -40,
        rightPit: false,
      });
    }

    const brickW = 48;
    const brickH = 26;
    const scrollOff = game.scrollDistance;

    for (const seg of segments) {
      const segW = seg.end - seg.start;
      if (segW <= 0) continue;

      ctx.save();
      ctx.beginPath();
      ctx.rect(seg.start, gy - 4, segW, groundH + 10);
      ctx.clip();

      // 1. Cobblestone / Brick Earth Base
      ctx.fillStyle = pal.earthMortar;
      ctx.fillRect(seg.start, gy + 16, segW, groundH);

      const rows = Math.ceil(groundH / brickH) + 1;
      for (let row = 0; row < rows; row++) {
        const by = gy + 18 + row * brickH;
        const rowShift = (row % 2) * (brickW * 0.5);
        const startCol = Math.floor((seg.start + scrollOff - rowShift) / brickW) - 1;
        const endCol = Math.ceil((seg.end + scrollOff - rowShift) / brickW) + 1;

        for (let col = startCol; col <= endCol; col++) {
          const bx = col * brickW + rowShift - scrollOff;
          const isAlt = (Math.abs(col * 7 + row * 13) % 3) === 0;
          ctx.fillStyle = isAlt ? pal.earthBrickDark : pal.earthBrick;
          this.roundRect(ctx, bx + 2, by + 2, brickW - 4, brickH - 4, 4);
          ctx.fill();

          // Warm top bevel highlight on each brick
          ctx.fillStyle = 'rgba(255, 245, 225, 0.14)';
          ctx.fillRect(bx + 5, by + 4, brickW - 10, 4);

          ctx.strokeStyle = this.withAlpha(INK, 0.65);
          ctx.lineWidth = 1.6;
          this.roundRect(ctx, bx + 2, by + 2, brickW - 4, brickH - 4, 4);
          ctx.stroke();
        }
      }

      // Level 3 glowing apocalypse earth cracks!
      if (game.visualLevel > 1.4) {
        const crackAlpha = Math.min(0.75, (game.visualLevel - 1.4) * 1.1);
        ctx.strokeStyle = `rgba(255, 90, 54, ${crackAlpha})`;
        ctx.lineWidth = 2.4;
        const crackSpan = 240;
        const cOff = scrollOff % crackSpan;
        for (let cx = -cOff; cx < w + crackSpan; cx += crackSpan) {
          ctx.beginPath();
          ctx.moveTo(cx + 30, gy + 24);
          ctx.lineTo(cx + 42, gy + 44);
          ctx.lineTo(cx + 34, gy + 66);
          ctx.lineTo(cx + 52, gy + 88);
          ctx.stroke();
        }
      }

      // 2. Lush Mario-Style Green Grass Top Strip!
      const grassH = 20;
      ctx.fillStyle = pal.grassTop;
      ctx.fillRect(seg.start, gy, segW, grassH);

      // Sunny top grass highlight
      ctx.fillStyle = pal.grassHighlight;
      ctx.fillRect(seg.start, gy + 2, segW, 6);

      // Scalloped grass hanging overhangs scrolling smoothly
      const tuftW = 28;
      const tStart = Math.floor((seg.start + scrollOff) / tuftW) - 1;
      const tEnd = Math.ceil((seg.end + scrollOff) / tuftW) + 1;
      for (let t = tStart; t <= tEnd; t++) {
        const tx = t * tuftW - scrollOff;
        ctx.fillStyle = pal.grassShade;
        ctx.beginPath();
        ctx.arc(tx + tuftW * 0.5, gy + grassH - 2, tuftW * 0.42, 0, Math.PI);
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }

      // Crisp bold top ground outline
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(seg.start, gy);
      ctx.lineTo(seg.end, gy);
      ctx.stroke();

      ctx.restore();

      // 3. BRIGHT WARNING CURB EDGES AT PIT LIPS (100% READABLE!)
      if (seg.rightPit) {
        this.drawPitWarningCurb(ctx, seg.end - 18, gy, 'left');
      }
      if (seg.leftPit) {
        this.drawPitWarningCurb(ctx, seg.start, gy, 'right');
      }
    }
  }

  private drawPitWarningCurb(
    ctx: CanvasRenderingContext2D,
    x: number,
    gy: number,
    side: 'left' | 'right'
  ): void {
    // Yellow/Black hazard striped curb stone right at the pit rim!
    ctx.save();
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    this.roundRect(ctx, x, gy - 2, 18, 28, 3);
    ctx.fill();

    // Diagonal black hazard stripes
    ctx.save();
    ctx.clip();
    ctx.fillStyle = INK;
    for (let i = -1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(x - 4, gy + i * 10);
      ctx.lineTo(x + 22, gy + i * 10 - 8);
      ctx.lineTo(x + 22, gy + i * 10 - 3);
      ctx.lineTo(x - 4, gy + i * 10 + 5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    this.roundRect(ctx, x, gy - 2, 18, 28, 3);
    ctx.stroke();

    // Cute tiny red-white warning post on the approach side!
    if (side === 'left') {
      const px = x + 4;
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(px, gy - 18, 8, 16);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(px, gy - 12, 8, 5);
      ctx.strokeRect(px, gy - 18, 8, 16);
    }

    ctx.restore();
  }

  // ==================== BALCONIES ====================

  private drawBalconies(
    ctx: CanvasRenderingContext2D,
    game: Game,
    pal: InterpolatedPalette
  ): void {
    for (const b of game.balconies) {
      this.drawSingleBalcony(ctx, b, pal);
    }
  }

  private drawSingleBalcony(
    ctx: CanvasRenderingContext2D,
    b: BalconyPlatform,
    pal: InterpolatedPalette
  ): void {
    const x = b.x;
    const y = b.y;
    const w = b.width;

    ctx.save();
    // Wooden/iron under-brackets
    ctx.fillStyle = '#6B3E26';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(x + 12, y + 16);
    ctx.lineTo(x + 12, y + 36);
    ctx.lineTo(x + 32, y + 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x + w - 12, y + 16);
    ctx.lineTo(x + w - 12, y + 36);
    ctx.lineTo(x + w - 32, y + 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (b.style === 'awning_red' || b.style === 'awning_teal') {
      const stripeCount = Math.max(5, Math.floor(w / 24));
      const sw = w / stripeCount;
      const colorA = b.style === 'awning_red' ? pal.platformAwningA : pal.platformAwningAlt;
      for (let i = 0; i < stripeCount; i++) {
        ctx.fillStyle = i % 2 === 0 ? colorA : pal.platformAwningB;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + i * sw, y + 5);
        ctx.lineTo(x + (i + 1) * sw, y + 5);
        ctx.lineTo(x + (i + 1) * sw, y + 22);
        ctx.arc(x + (i + 0.5) * sw, y + 22, sw * 0.5, 0, Math.PI);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    } else {
      // Cozy decorative railing behind deck
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(x + 8, y - 16);
      ctx.lineTo(x + w - 8, y - 16);
      for (let px = x + 12; px <= x + w - 12; px += 20) {
        ctx.moveTo(px, y);
        ctx.lineTo(px, y - 16);
      }
      ctx.stroke();

      // Main brick/wood platform deck body
      ctx.fillStyle = pal.platformDeck;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      this.roundRect(ctx, x, y + 4, w, 16, 4);
      ctx.fill();
      ctx.stroke();

      // Terracotta flowerbox with colorful flowers
      if (b.hasFlowerbox) {
        const fx = x + w * 0.36;
        ctx.fillStyle = '#D96B43';
        ctx.fillRect(fx, y - 10, 44, 10);
        ctx.strokeRect(fx, y - 10, 44, 10);

        ctx.fillStyle = '#4CAF50';
        ctx.beginPath();
        ctx.arc(fx + 10, y - 12, 6, 0, Math.PI * 2);
        ctx.arc(fx + 22, y - 14, 7, 0, Math.PI * 2);
        ctx.arc(fx + 34, y - 12, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Tiny bright flower blossoms!
        ctx.fillStyle = '#FDE047';
        ctx.beginPath();
        ctx.arc(fx + 10, y - 13, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FF5C8A';
        ctx.beginPath();
        ctx.arc(fx + 22, y - 15, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(fx + 34, y - 13, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Bright readable landing deck top lip
    ctx.fillStyle = pal.platformTrim;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    this.roundRect(ctx, x - 3, y - 1, w + 6, 8, 4);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // ==================== FLYING BIRDS (PIGEONS & CROWS AT 2 ALTITUDES) ====================

  private drawFlyingBird(
    ctx: CanvasRenderingContext2D,
    bird: FlyingBird,
    game: Game
  ): void {
    // Crisp right-edge heads-up cue right before the bird enters!
    if (!bird.knockedAway && bird.x > game.worldWidth - 10 && bird.x < game.worldWidth + 240) {
      ctx.save();
      const pulse = 0.72 + Math.sin(game.elapsedTime * 18) * 0.28;
      const edgeX = game.worldWidth - 44;
      ctx.globalAlpha = pulse;
      const duck = bird.altitude === 'mid';
      const cy = bird.baseY;
      ctx.fillStyle = duck ? '#F59E0B' : '#EF4444';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(edgeX, cy, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Big icon-only cue: ▲ jump over low birds, ▼ duck under mid birds
      const dir = duck ? 1 : -1;
      ctx.fillStyle = '#FFFFFF';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(edgeX, cy + dir * 13);
      ctx.lineTo(edgeX - 12, cy - dir * 4);
      ctx.lineTo(edgeX - 5, cy - dir * 4);
      ctx.lineTo(edgeX - 5, cy - dir * 13);
      ctx.lineTo(edgeX + 5, cy - dir * 13);
      ctx.lineTo(edgeX + 5, cy - dir * 4);
      ctx.lineTo(edgeX + 12, cy - dir * 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.translate(bird.x, bird.y);
    if (bird.knockedAway) {
      ctx.rotate(bird.knockRot);
    }

    const flap = Math.sin(bird.wingPhase);
    const isCrow = bird.species === 'crow';

    const bodyCol = isCrow ? '#31344D' : '#9EB3C8';
    const wingCol = isCrow ? '#23263B' : '#7C94AD';
    const bellyCol = isCrow ? '#434869' : '#D5E1EC';
    const beakCol = isCrow ? '#FACC15' : '#FB923C';

    // Back flapping wing
    ctx.fillStyle = wingCol;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-2, -3);
    ctx.quadraticCurveTo(6, -24 * flap - 4, 15, -14 * flap - 2);
    ctx.lineTo(10, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Tail feathers
    ctx.fillStyle = wingCol;
    ctx.beginPath();
    ctx.moveTo(14, -2);
    ctx.lineTo(25, -7);
    ctx.lineTo(23, 3);
    ctx.lineTo(14, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Plump cartoon body
    ctx.fillStyle = bodyCol;
    ctx.beginPath();
    ctx.ellipse(0, 1, 16, 10, -0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Soft belly highlight / Pigeon iridescent teal neck patch!
    ctx.fillStyle = isCrow ? bellyCol : '#2EC4B6';
    ctx.beginPath();
    ctx.arc(-8, 1, 6, 0, Math.PI * 2);
    ctx.fill();

    // Head
    ctx.fillStyle = bodyCol;
    ctx.beginPath();
    ctx.arc(-13, -5, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Expressive cartoon eye
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-15, -7, 3.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(-16, -7, 1.6, 0, Math.PI * 2);
    ctx.fill();

    // Cheeky furrowed brow on crows
    if (isCrow) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-19, -10);
      ctx.lineTo(-12, -8.5);
      ctx.stroke();
    }

    // Pointy cartoon beak
    ctx.fillStyle = beakCol;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-20, -6);
    ctx.lineTo(-29, -3);
    ctx.lineTo(-20, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Front flapping wing (bold silhouette & white pigeon stripe!)
    ctx.fillStyle = isCrow ? '#3B4060' : '#B8C9DA';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.quadraticCurveTo(4, -24 * flap, 14, -12 * flap + 2);
    ctx.quadraticCurveTo(6, 7, -4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  // ==================== RARE, MEANINGFUL POWER-UPS ====================

  private drawPowerUpItem(
    ctx: CanvasRenderingContext2D,
    pu: PowerUpItem,
    game: Game
  ): void {
    ctx.save();
    if (pu.collected) {
      const fade = Math.max(0, 1 - pu.collectAnim / 0.45);
      ctx.globalAlpha = fade;
      ctx.translate(pu.x, pu.y - pu.collectAnim * 45);
      ctx.scale(1 + pu.collectAnim * 1.1, 1 + pu.collectAnim * 1.1);
    } else {
      ctx.translate(pu.x, pu.y);
    }

    const accent =
      pu.kind === 'speed'
        ? '#00E5FF'
        : pu.kind === 'jump'
          ? '#A3E635'
          : pu.kind === 'heart'
            ? '#FFC2D1'
            : '#FACC15';
    const label =
      pu.kind === 'speed'
        ? 'SPEED'
        : pu.kind === 'jump'
          ? 'JUMP'
          : pu.kind === 'heart'
            ? 'HEART'
            : 'NET!';
    const R = 34;

    // Strong pulsing glow so the badge reads instantly from across the room
    const pulse = 1 + Math.sin(game.elapsedTime * 6) * 0.08;
    const halo = ctx.createRadialGradient(0, 0, R * 0.6, 0, 0, R * 1.9 * pulse);
    halo.addColorStop(0, this.withAlpha(accent, 0.75));
    halo.addColorStop(1, this.withAlpha(accent, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, R * 1.9 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Solid bright badge with bold dark outline
    ctx.fillStyle = accent;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner white ring for crispness
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, R - 6, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (pu.kind === 'speed') {
      // Lightning boot: chunky boot + big bolt
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-16, -14);
      ctx.lineTo(-4, -14);
      ctx.lineTo(-4, 4);
      ctx.lineTo(12, 6);
      ctx.quadraticCurveTo(18, 8, 17, 15);
      ctx.lineTo(-16, 15);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FDE047';
      ctx.beginPath();
      ctx.moveTo(8, -22);
      ctx.lineTo(-2, -4);
      ctx.lineTo(5, -4);
      ctx.lineTo(0, 10);
      ctx.lineTo(16, -9);
      ctx.lineTo(9, -9);
      ctx.lineTo(14, -22);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (pu.kind === 'jump') {
      // Spring shoe: shoe on top of a zig-zag spring
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-10, 20);
      ctx.lineTo(10, 15);
      ctx.lineTo(-10, 10);
      ctx.lineTo(10, 5);
      ctx.lineTo(-10, 0);
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-16, -2);
      ctx.lineTo(-16, -20);
      ctx.lineTo(-4, -20);
      ctx.lineTo(-4, -10);
      ctx.lineTo(12, -8);
      ctx.quadraticCurveTo(18, -6, 17, -2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (pu.kind === 'heart') {
      // Crisp red cartoon heart
      ctx.fillStyle = '#FF1E3C';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(0, 18);
      ctx.bezierCurveTo(-26, 2, -20, -22, 0, -10);
      ctx.bezierCurveTo(20, -22, 26, 2, 0, 18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.ellipse(-9, -6, 4, 2.6, -0.6, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Butterfly net: handle + hoop + mesh
      ctx.strokeStyle = INK;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(-18, 20);
      ctx.lineTo(-2, 2);
      ctx.stroke();
      ctx.strokeStyle = '#92400E';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(7, -8, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) {
        ctx.moveTo(7 + i * 5, -21);
        ctx.lineTo(7 + i * 5, 5);
        ctx.moveTo(-6, -8 + i * 5);
        ctx.lineTo(20, -8 + i * 5);
      }
      ctx.save();
      ctx.beginPath();
      ctx.arc(7, -8, 13, 0, Math.PI * 2);
      ctx.clip();
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) {
        ctx.moveTo(7 + i * 5, -21);
        ctx.lineTo(7 + i * 5, 5);
        ctx.moveTo(-6, -8 + i * 5);
        ctx.lineTo(20, -8 + i * 5);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Crisp bold 1-word label right underneath
    if (!pu.collected) {
      ctx.font = '900 20px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(label).width + 22;
      ctx.fillStyle = INK;
      this.roundRect(ctx, -tw / 2, R + 8, tw, 28, 14);
      ctx.fill();
      ctx.fillStyle = pu.kind === 'heart' ? '#FF4D6D' : accent;
      ctx.fillText(label, 0, R + 23);
    }

    ctx.restore();
  }

  private drawThrownNet(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    rotation: number
  ): void {
    ctx.save();
    ctx.translate(x, y);

    const glow = ctx.createRadialGradient(0, 0, 6, 0, 0, 46);
    glow.addColorStop(0, 'rgba(250, 204, 21, 0.85)');
    glow.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 46, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(rotation);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-30, 0);
    ctx.stroke();
    ctx.strokeStyle = '#B45309';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = 'rgba(254, 240, 138, 0.75)';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(14, 0, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(14, 0, 16, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  // ==================== WEAK-SPOT PROPS & DOUBLE SWOOP ====================

  private drawTriggerProp(
    ctx: CanvasRenderingContext2D,
    prop: TriggerProp,
    game: Game
  ): void {
    const def = game.triggerMap.get(prop.type);
    const accent = def ? def.accentColor : '#FBBF24';

    ctx.save();

    if (prop.status === 'FIXED') {
      const fade = Math.max(0, 1 - prop.fixAnimTime / 0.55);
      ctx.globalAlpha = fade;
      ctx.translate(prop.x, prop.y - prop.fixAnimTime * 28);
      ctx.scale(1 + prop.fixAnimTime * 0.5, 1 + prop.fixAnimTime * 0.5);
    } else {
      ctx.translate(prop.x, prop.y);
    }
    // Props drawn larger than life so mischief reads on a projector
    ctx.scale(1.3, 1.3);

    if (prop.status === 'ALERT') {
      const pulse = 0.65 + Math.sin(game.elapsedTime * 14) * 0.35;

      const glow = ctx.createRadialGradient(0, 0, 6, 0, 0, 46);
      glow.addColorStop(0, this.withAlpha('#FEF08A', 0.68 * pulse));
      glow.addColorStop(0.55, this.withAlpha(accent, 0.35 * pulse));
      glow.addColorStop(1, this.withAlpha(accent, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, 46, 0, Math.PI * 2);
      ctx.fill();

      const ringAlpha = Math.max(0, 1 - prop.rippleRadius / 62);
      ctx.strokeStyle = this.withAlpha('#FDE047', ringAlpha * 0.9);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, prop.rippleRadius, 0, Math.PI * 2);
      ctx.stroke();

      // Bold cartoon bouncing overhead arrow!
      const arrowY = -44 + Math.sin(game.elapsedTime * 12) * 5;
      ctx.fillStyle = '#FACC15';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(0, arrowY + 13);
      ctx.lineTo(-10, arrowY);
      ctx.lineTo(10, arrowY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.rotate(Math.sin(prop.wobblePhase * 2.2) * 0.14);
    }

    if (prop.mischiefFlash > 0) {
      const f = prop.mischiefFlash / 0.65;
      ctx.save();
      ctx.fillStyle = this.withAlpha('#FF1E2D', 0.35 * f);
      ctx.strokeStyle = this.withAlpha('#FF1E2D', f);
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(0, 0, 30 + (1 - f) * 40, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;

    if (prop.type === 'hydrant') {
      ctx.fillStyle = '#E53935';
      this.roundRect(ctx, -11, -12, 22, 34, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#EF5350';
      ctx.fillRect(-16, -2, 32, 8);
      ctx.strokeRect(-16, -2, 32, 8);

      const capLift =
        prop.status === 'ALERT'
          ? -5 - Math.abs(Math.sin(game.elapsedTime * 16)) * 8
          : 0;
      ctx.fillStyle = '#FFCDD2';
      ctx.beginPath();
      ctx.arc(0, -12 + capLift, 10, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      if (prop.status === 'ALERT') {
        ctx.fillStyle = '#38BDF8';
        ctx.beginPath();
        ctx.arc(-5, -22 + capLift, 4, 0, Math.PI * 2);
        ctx.arc(6, -25 + capLift, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else if (prop.type === 'brick') {
      // Loose brick teetering on the balcony ledge
      const jiggle =
        prop.status === 'ALERT' ? Math.sin(game.elapsedTime * 30) * 3 : 0;
      ctx.translate(jiggle, 0);
      ctx.fillStyle = '#C2410C';
      this.roundRect(ctx, -20, 2, 40, 22, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#EA580C';
      this.roundRect(ctx, -20, 2, 40, 7, 3);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-4, 9);
      ctx.lineTo(2, 16);
      ctx.lineTo(-2, 24);
      ctx.stroke();
    } else if (prop.type === 'wire') {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(0, -34);
      ctx.quadraticCurveTo(10, -16, Math.sin(game.elapsedTime * 12) * 8, 6);
      ctx.stroke();

      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#475569';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.fillRect(-9, -38, 18, 10);
      ctx.strokeRect(-9, -38, 18, 10);

      const sx = Math.sin(game.elapsedTime * 12) * 8;
      ctx.fillStyle = '#FDE047';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const ang = (Math.PI * 2 * i) / 8 + game.elapsedTime * 6;
        const rad = i % 2 === 0 ? 15 : 6;
        const px = sx + Math.cos(ang) * rad;
        const py = 6 + Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // Metal trash bin — erupts into leaping flames once the butterfly sparks it
      ctx.fillStyle = '#64748B';
      ctx.beginPath();
      ctx.moveTo(-15, -10);
      ctx.lineTo(15, -10);
      ctx.lineTo(12, 26);
      ctx.lineTo(-12, 26);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-6, -6);
      ctx.lineTo(-5, 22);
      ctx.moveTo(6, -6);
      ctx.lineTo(5, 22);
      ctx.stroke();
      ctx.fillStyle = '#94A3B8';
      ctx.lineWidth = 2.6;
      this.roundRect(ctx, -18, -14, 36, 6, 3);
      ctx.fill();
      ctx.stroke();

      if (prop.status === 'ALERT') {
        const t = game.elapsedTime;
        const layers: Array<[string, number]> = [
          ['#E11D2E', 1],
          ['#FF7A1A', 0.7],
          ['#FFE066', 0.4],
        ];
        for (const [color, sc] of layers) {
          ctx.fillStyle = color;
          ctx.strokeStyle = INK;
          ctx.lineWidth = color === '#E11D2E' ? 2.6 : 0;
          ctx.beginPath();
          ctx.moveTo(-16 * sc, -12);
          ctx.quadraticCurveTo(-20 * sc, -30 * sc, -8 * sc, (-44 + Math.sin(t * 17) * 5) * sc - 12);
          ctx.quadraticCurveTo(-4 * sc, -26 * sc, 0, (-58 + Math.sin(t * 13) * 6) * sc - 12);
          ctx.quadraticCurveTo(6 * sc, -28 * sc, 10 * sc, (-42 + Math.sin(t * 19) * 5) * sc - 12);
          ctx.quadraticCurveTo(20 * sc, -26 * sc, 16 * sc, -12);
          ctx.closePath();
          ctx.fill();
          if (ctx.lineWidth > 0) ctx.stroke();
        }
      }
    }

    ctx.restore();
  }

  // ==================== DISASTERS & HAZARDS ====================

  private drawFissures(ctx: CanvasRenderingContext2D, game: Game): void {
    for (const h of game.disasters.hazards) {
      if (h.kind !== 'quake_fissure') continue;
      const left = h.x - h.width * 0.5;
      const top = game.groundY;

      ctx.save();
      ctx.fillStyle = '#180B14';
      ctx.beginPath();
      ctx.moveTo(left, top);
      ctx.lineTo(left + h.width * 0.2, top + 34);
      ctx.lineTo(left + h.width * 0.48, top + 58);
      ctx.lineTo(left + h.width * 0.78, top + 30);
      ctx.lineTo(left + h.width, top);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#FB923C';
      ctx.lineWidth = 3.5;
      ctx.stroke();

      const pulse = 0.6 + Math.sin(game.elapsedTime * 12 + h.phase) * 0.3;
      ctx.fillStyle = `rgba(249, 115, 22, ${pulse})`;
      ctx.beginPath();
      ctx.moveTo(left + h.width * 0.24, top + 20);
      ctx.lineTo(left + h.width * 0.48, top + 44);
      ctx.lineTo(left + h.width * 0.72, top + 20);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private drawHazard(
    ctx: CanvasRenderingContext2D,
    h: DisasterHazard,
    game: Game
  ): void {
    ctx.save();

    if (h.kind === 'wildfire_wall') {
      // Roaring wall of leaping flames anchored to the street
      const baseY = game.groundY;
      const left = h.x - h.width * 0.5;
      const glow = ctx.createRadialGradient(h.x, baseY - 30, 6, h.x, baseY - 30, h.width);
      glow.addColorStop(0, 'rgba(255, 120, 30, 0.55)');
      glow.addColorStop(1, 'rgba(255, 60, 20, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(h.x, baseY - 30, h.width, 0, Math.PI * 2);
      ctx.fill();

      const tongues = 5;
      const layers: Array<[string, number]> = [
        ['#E11D2E', 1],
        ['#FF7A1A', 0.72],
        ['#FFE066', 0.42],
      ];
      for (const [color, scale] of layers) {
        ctx.fillStyle = color;
        ctx.strokeStyle = INK;
        ctx.lineWidth = color === '#E11D2E' ? 3 : 0;
        ctx.beginPath();
        ctx.moveTo(left, baseY);
        for (let i = 0; i < tongues; i++) {
          const tx = left + (h.width / tongues) * (i + 0.5);
          const flick = Math.sin(h.phase * 1.7 + i * 1.9) * 8;
          const tall = (h.height + 14 + (i % 2) * 12) * scale + flick;
          ctx.quadraticCurveTo(
            tx - (h.width / tongues) * 0.6,
            baseY - tall * 0.5,
            tx,
            baseY - tall
          );
          ctx.quadraticCurveTo(
            tx + (h.width / tongues) * 0.6,
            baseY - tall * 0.5,
            left + (h.width / tongues) * (i + 1),
            baseY - 6
          );
        }
        ctx.lineTo(left + h.width, baseY);
        ctx.closePath();
        ctx.fill();
        if (ctx.lineWidth > 0) ctx.stroke();
      }
    } else if (h.kind === 'flood_surge') {
      // Foaming flood wave crest
      ctx.translate(h.x, h.y);
      const hw = h.width * 0.5;
      const hh = h.height * 0.5;
      ctx.fillStyle = '#0EA5E9';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-hw, hh + 6);
      ctx.quadraticCurveTo(-hw * 0.6, -hh * 1.4, hw * 0.25, -hh);
      ctx.quadraticCurveTo(hw * 0.9, -hh * 0.8, hw * 0.55, -hh * 0.1);
      ctx.quadraticCurveTo(hw * 0.2, -hh * 0.45, hw * 0.05, hh * 0.1);
      ctx.lineTo(hw, hh + 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      for (let i = 0; i < 4; i++) {
        const fx = -hw * 0.3 + i * 12;
        const fy = -hh * 1.0 + Math.sin(h.phase * 2 + i) * 3;
        ctx.beginPath();
        ctx.arc(fx, fy, 6 - i * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (h.kind === 'quake_brick') {
      if (h.telegraph > 0) {
        const ratio = 1 - h.telegraph / h.maxTelegraph;
        const pulse = 0.45 + Math.sin(game.elapsedTime * 28) * 0.35;

        ctx.fillStyle = `rgba(239, 68, 68, ${0.16 + ratio * 0.18})`;
        ctx.fillRect(h.x - h.width * 0.5, 0, h.width, game.groundY);

        ctx.strokeStyle = `rgba(254, 202, 202, ${pulse})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.moveTo(h.x, 0);
        ctx.lineTo(h.x, game.groundY);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#EF4444';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(h.x, game.groundY - 2, 24 * (0.7 + ratio * 0.3), 7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = '900 18px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 4;
        ctx.strokeText('!', h.x, game.groundY - 14);
        ctx.fillText('!', h.x, game.groundY - 14);
      } else {
        ctx.translate(h.x, h.y);
        ctx.rotate(h.phase * 1.6);
        ctx.fillStyle = '#D95338';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.8;
        this.roundRect(ctx, -h.width * 0.5, -h.height * 0.5, h.width, h.height, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#9A3412';
        ctx.fillRect(-h.width * 0.5 + 4, -2, h.width - 8, 4);
      }
    } else if (h.kind === 'lightning_bolt') {
      if (h.telegraph > 0) {
        const ratio = 1 - h.telegraph / h.maxTelegraph;
        ctx.strokeStyle = `rgba(103, 232, 249, ${0.45 + ratio * 0.55})`;
        ctx.lineWidth = 2.5 + ratio * 4;
        ctx.beginPath();
        ctx.moveTo(h.x, 0);
        ctx.lineTo(h.x, game.groundY);
        ctx.stroke();

        const gGrad = ctx.createRadialGradient(h.x, game.groundY, 2, h.x, game.groundY, 34);
        gGrad.addColorStop(0, 'rgba(207, 250, 254, 0.95)');
        gGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = gGrad;
        ctx.beginPath();
        ctx.arc(h.x, game.groundY, 34, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const alpha = Math.min(1, h.activeTime / 0.14);
        // Cheap glow: wide translucent strokes instead of shadowBlur (slow on mobile GPUs)
        this.traceLightningPath(ctx, h.x, 0, game.groundY, h.id);
        ctx.strokeStyle = `rgba(0, 229, 255, ${alpha * 0.16})`;
        ctx.lineWidth = 46;
        ctx.stroke();
        ctx.strokeStyle = `rgba(0, 229, 255, ${alpha * 0.28})`;
        ctx.lineWidth = 30;
        ctx.stroke();

        ctx.strokeStyle = `rgba(0, 229, 255, ${alpha})`;
        ctx.lineWidth = 18;
        this.traceLightningPath(ctx, h.x, 0, game.groundY, h.id);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
        ctx.lineWidth = 6;
        this.traceLightningPath(ctx, h.x, 0, game.groundY, h.id);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private traceLightningPath(
    ctx: CanvasRenderingContext2D,
    x: number,
    y0: number,
    y1: number,
    seed: number
  ): void {
    ctx.beginPath();
    ctx.moveTo(x, y0);
    const steps = 10;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const jitter = Math.sin(seed * 13 + i * 7.3) * 18;
      ctx.lineTo(x + jitter, y0 + (y1 - y0) * t);
    }
    ctx.lineTo(x, y1);
  }

  private drawFloodWater(
    ctx: CanvasRenderingContext2D,
    game: Game,
    w: number,
    h: number
  ): void {
    const level = game.disasters.floodLevel;
    const waterHeight = level * 52;
    const baseY = game.groundY - waterHeight;

    ctx.save();
    ctx.fillStyle = `rgba(14, 165, 233, ${0.42 * level})`;
    ctx.beginPath();
    ctx.moveTo(-20, h + 20);
    for (let x = -20; x <= w + 40; x += 28) {
      const wy = baseY - 4 + Math.sin(x * 0.025 + game.elapsedTime * 5.2) * 5;
      ctx.lineTo(x, wy);
    }
    ctx.lineTo(w + 40, h + 20);
    ctx.closePath();
    ctx.fill();

    const waterGrad = ctx.createLinearGradient(0, baseY, 0, game.groundY + 50);
    waterGrad.addColorStop(0, `rgba(56, 189, 248, ${0.65 * level})`);
    waterGrad.addColorStop(1, `rgba(3, 105, 161, ${0.84 * level})`);
    ctx.fillStyle = waterGrad;
    ctx.beginPath();
    ctx.moveTo(-20, h + 20);
    for (let x = -20; x <= w + 40; x += 24) {
      const wy = baseY + Math.sin(x * 0.032 + game.elapsedTime * 7.5 + 1.4) * 6;
      ctx.lineTo(x, wy);
    }
    ctx.lineTo(w + 40, h + 20);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = `rgba(255, 255, 255, ${0.9 * level})`;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    for (let x = -20; x <= w + 40; x += 24) {
      const wy = baseY + Math.sin(x * 0.032 + game.elapsedTime * 7.5 + 1.4) * 6;
      if (x === -20) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawTurboSpeedLines(
    ctx: CanvasRenderingContext2D,
    game: Game,
    w: number,
    h: number
  ): void {
    const alpha = game.speedEffectRatio * 0.55;
    ctx.save();
    ctx.strokeStyle = `rgba(165, 243, 252, ${alpha})`;
    ctx.lineWidth = 3;
    for (let i = 0; i < 14; i++) {
      const speed = 1550 + (i % 3) * 380;
      const sx = w - (((game.elapsedTime * speed + i * 190) % (w + 260)) - 130);
      const sy = 40 + ((i * 53) % Math.max(220, h - 80));
      const len = 95 + (i % 4) * 45;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + len, sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawTsunamiWave(
    ctx: CanvasRenderingContext2D,
    game: Game,
    _w: number,
    h: number
  ): void {
    const p = game.disasters.tsunamiProgress;
    const frontX = -65 + p * (game.runner.baseX + 105);
    const waveHeight = Math.min(game.groundY * 0.84, 240 + p * 235);
    const topY = game.groundY - waveHeight;

    ctx.save();

    // Illustrated surging foamy storm tsunami wave!
    const wallGrad = ctx.createLinearGradient(frontX - 240, topY, frontX + 40, game.groundY);
    wallGrad.addColorStop(0, '#162447');
    wallGrad.addColorStop(0.5, '#1F4E78');
    wallGrad.addColorStop(1, '#0F766E');

    ctx.fillStyle = wallGrad;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-40, h + 30);
    ctx.lineTo(-40, topY + 25);
    ctx.bezierCurveTo(
      frontX - 40,
      topY - 28,
      frontX + 90,
      topY - 16,
      frontX + 58,
      topY + 68
    );
    ctx.bezierCurveTo(
      frontX + 20,
      topY + 40,
      frontX - 18,
      topY + 90,
      frontX + 18,
      game.groundY + 12
    );
    ctx.lineTo(frontX + 40, h + 30);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Bright turquoise curl highlight
    ctx.strokeStyle = '#67E8F9';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(frontX - 95, topY + 14);
    ctx.bezierCurveTo(
      frontX - 10,
      topY - 22,
      frontX + 86,
      topY - 10,
      frontX + 56,
      topY + 66
    );
    ctx.stroke();

    // Outlined cartoon white foam bubbles tumbling down the crest!
    ctx.fillStyle = '#F0FDFA';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      const fx =
        frontX - 12 + Math.sin(game.elapsedTime * 11 + i * 1.3) * 20 + (1 - t) * 44;
      const fy = topY + 52 + t * (waveHeight - 46);
      const rad = 11 + Math.sin(game.elapsedTime * 9 + i) * 4 + t * 9;
      ctx.beginPath();
      ctx.arc(fx, fy, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  // ==================== EXPRESSIVE CARTOON RUNNER ====================

  private drawRunner(ctx: CanvasRenderingContext2D, game: Game): void {
    const r = game.runner;

    if (r.invulnTimer > 0 && Math.floor(r.invulnTimer * 18) % 2 === 0) {
      return;
    }

    const isSliding = r.slideTimer > 0 && r.grounded && !r.onBalcony;
    const isDashing = r.dashTimer > 0;
    const isPoseStanding = game.state === 'LEVEL_TRANSITION';
    const hasTurbo = game.activePowerUp?.kind === 'speed';
    const hasSprings = game.activePowerUp?.kind === 'jump';
    const hasGoldenNet = false;

    // 1. Vibrant Outlined Fluttering Scarf
    ctx.save();
    if (r.scarf.length > 1) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Bold dark ink border under scarf
      ctx.strokeStyle = INK;
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.moveTo(r.scarf[0].x, r.scarf[0].y);
      for (let i = 1; i < r.scarf.length; i++) {
        ctx.lineTo(r.scarf[i].x, r.scarf[i].y);
      }
      ctx.stroke();

      // Warm sunny crimson/amber scarf body
      ctx.strokeStyle = '#FF4D4D';
      ctx.lineWidth = 8.5;
      ctx.stroke();

      // Playful golden highlight stripe
      ctx.strokeStyle = '#FFE066';
      ctx.lineWidth = 2.8;
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.scale(r.squashX, r.squashY);

    // Ground contact shadow
    if (r.grounded) {
      ctx.fillStyle = 'rgba(30, 27, 36, 0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 2, isSliding ? 26 : 19, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft light backlight so the runner always separates from dark backdrops
    const rim = ctx.createRadialGradient(0, -34, 8, 0, -34, 54);
    rim.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
    rim.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = rim;
    ctx.beginPath();
    ctx.arc(0, -34, 54, 0, Math.PI * 2);
    ctx.fill();

    const shoeColor = hasTurbo ? '#00E5FF' : hasSprings ? '#A3E635' : '#F8FAFC';

    if (isSliding) {
      // Expressive crouched baseball slide!
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;

      // Extended sliding leg + sneaker
      ctx.lineWidth = 10;
      ctx.strokeStyle = INK;
      ctx.beginPath();
      ctx.moveTo(4, -12);
      ctx.lineTo(24, -6);
      ctx.stroke();
      ctx.lineWidth = 5.5;
      ctx.strokeStyle = '#1D4ED8';
      ctx.stroke();

      this.drawCartoonShoe(ctx, 25, -5, shoeColor, hasTurbo, hasSprings);

      // Torso jacket leaned low
      ctx.fillStyle = '#1FE066';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(-4, -15, 19, 10, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Head + cap + expressive eyes
      this.drawRunnerHead(ctx, -14, -26, r.expression);

      // Net held cleanly forward
      this.drawButterflyNet(
        ctx,
        16,
        -16,
        -0.08,
        isDashing,
        r.dashCooldown,
        hasGoldenNet,
        false,
        game
      );
    } else {
      const stride = r.grounded && !isPoseStanding ? Math.sin(r.runCycle) : 0.72;
      const lean = isPoseStanding
        ? -0.02
        : hasTurbo
          ? 0.26
          : isDashing
            ? 0.3
            : 0.12;
      ctx.rotate(lean);

      // Back pumping arm
      if (!isPoseStanding) {
        const backHandX = -15 - stride * 9;
        const backHandY = -31 + Math.abs(stride) * 4;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(-4, -44);
        ctx.lineTo(backHandX, backHandY);
        ctx.stroke();
        ctx.strokeStyle = '#16B954';
        ctx.lineWidth = 5.5;
        ctx.stroke();
        // Cute glove hand
        ctx.fillStyle = '#FFFDF7';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(backHandX, backHandY, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Animated Pumping Legs + Cartoon Sneakers!
      const legA = isPoseStanding ? -9 : stride * 16;
      const legB = isPoseStanding ? 10 : -stride * 16;
      const footLiftA = isPoseStanding ? 0 : Math.max(0, -stride) * 7;
      const footLiftB = isPoseStanding ? 0 : Math.max(0, stride) * 7;

      // Back leg
      this.drawCartoonLeg(ctx, -2, -25, legB, -4 - footLiftB, '#1E3A8A');
      this.drawCartoonShoe(ctx, legB + 2, -4 - footLiftB, shoeColor, hasTurbo, hasSprings);

      // Front leg
      this.drawCartoonLeg(ctx, 2, -25, legA, -4 - footLiftA, '#1D4ED8');
      this.drawCartoonShoe(ctx, legA + 2, -4 - footLiftA, shoeColor, hasTurbo, hasSprings);

      // Vibrant Cartoon Jacket + Cream Tee + Golden Overalls Buttons!
      ctx.fillStyle = '#1FE066';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.6;
      this.roundRect(ctx, -11, -50, 22, 27, 8);
      ctx.fill();
      ctx.stroke();

      // Bright shirt highlight stripe
      ctx.fillStyle = '#8CF5B0';
      ctx.fillRect(-7, -46, 4, 18);

      // Two Mario-charm golden buttons
      ctx.fillStyle = '#FACC15';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(-2, -33, 2.6, 0, Math.PI * 2);
      ctx.arc(6, -33, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Expressive Head + Adventure Cap!
      this.drawRunnerHead(ctx, 2, -60, r.expression);

      // Forward arm + Wooden-Handled Butterfly Net!
      if (isPoseStanding) {
        // Raised triumphant arm holding net high!
        ctx.strokeStyle = INK;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(5, -44);
        ctx.lineTo(19, -68);
        ctx.stroke();
        ctx.strokeStyle = '#1FE066';
        ctx.lineWidth = 5.5;
        ctx.stroke();

        ctx.fillStyle = '#FFFDF7';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(19, -68, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        const hasHoleInNet =
          game.state === 'LEVEL_TRANSITION' && Boolean(game.transition?.escaped);
        this.drawButterflyNet(
          ctx,
          19,
          -70,
          -1.32,
          false,
          0,
          false,
          hasHoleInNet,
          game
        );
      } else {
        const handX = isDashing ? 26 : 21;
        const handY = isDashing ? -42 : -40 + Math.sin(r.runCycle) * 2.5;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(5, -44);
        ctx.lineTo(handX, handY);
        ctx.stroke();
        ctx.strokeStyle = '#1FE066';
        ctx.lineWidth = 5.5;
        ctx.stroke();

        ctx.fillStyle = '#FFFDF7';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(handX, handY, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Net visibly swings in an arc during Net Dash!
        let netAngle = -0.18 + Math.sin(r.runCycle) * 0.09;
        if (isDashing) {
          const swingProgress = 1 - r.dashTimer / game.config.physics.dashDuration;
          netAngle = -0.75 + swingProgress * 1.35;
        }
        this.drawButterflyNet(
          ctx,
          handX,
          handY,
          netAngle,
          isDashing,
          r.dashCooldown,
          hasGoldenNet,
          false,
          game
        );
      }
    }

    ctx.restore();

    // Crisp floating power-up timer bar right above runner when active!
    if (game.activePowerUp && game.state === 'PLAYING') {
      const pu = game.activePowerUp;
      const ratio = Math.max(0, Math.min(1, pu.remaining / pu.duration));
      const barW = 54;
      const barH = 7;
      const bx = r.x - barW * 0.5;
      const by = r.y - r.height - 28;
      const col = pu.kind === 'speed' ? '#00E5FF' : '#A3E635';

      ctx.save();
      ctx.fillStyle = INK;
      this.roundRect(ctx, bx - 2, by - 2, barW + 4, barH + 4, 5);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      this.roundRect(ctx, bx, by, barW, barH, 3.5);
      ctx.fill();
      ctx.fillStyle = col;
      this.roundRect(ctx, bx, by, barW * ratio, barH, 3.5);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawCartoonLeg(
    ctx: CanvasRenderingContext2D,
    hx: number,
    hy: number,
    fx: number,
    fy: number,
    pantsColor: string
  ): void {
    const midX = (hx + fx) * 0.5 + 3;
    const midY = (hy + fy) * 0.5;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 10.5;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(midX, midY);
    ctx.lineTo(fx, fy);
    ctx.stroke();

    ctx.strokeStyle = pantsColor;
    ctx.lineWidth = 6;
    ctx.stroke();
  }

  private drawCartoonShoe(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    color: string,
    hasTurbo: boolean,
    hasSprings: boolean
  ): void {
    ctx.save();
    ctx.translate(x, y);

    // Coiled green cartoon spring underneath shoe when Spring Sneakers active!
    if (hasSprings) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-5, 3);
      ctx.lineTo(5, 6);
      ctx.lineTo(-5, 9);
      ctx.lineTo(5, 12);
      ctx.stroke();
      ctx.strokeStyle = '#4ADE80';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.fillStyle = color;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(2, 0, 9.5, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Crisp white sneaker sole
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-5, 2, 14, 3);

    // Golden speed wing on shoe during Turbo Boots!
    if (hasTurbo) {
      ctx.fillStyle = '#FEF08A';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-5, -2);
      ctx.lineTo(-15, -7);
      ctx.lineTo(-11, 1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawRunnerHead(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    expression: Game['runner']['expression']
  ): void {
    ctx.save();
    ctx.translate(x, y);

    // Warm peach illustrated face!
    ctx.fillStyle = '#FFD3B6';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cute hair tuft peeking behind ear
    ctx.fillStyle = '#5C3A21';
    ctx.beginPath();
    ctx.arc(-9, -1, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rosy cartoon cheek
    ctx.fillStyle = 'rgba(255, 107, 129, 0.45)';
    ctx.beginPath();
    ctx.ellipse(4, 3.5, 3.2, 2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Expressive Cartoon Eye (white sclera + pupil)
    if (expression === 'hurt') {
      // Comic > < wince eye!
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(3, -4);
      ctx.lineTo(8, -1.5);
      ctx.lineTo(3, 1);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(6, -2, 3.6, 4.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(7.2, -2, 1.8, 0, Math.PI * 2);
      ctx.fill();

      // Tiny sparkling eye highlight
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(7.8, -3.2, 0.8, 0, Math.PI * 2);
      ctx.fill();

      // Determined angled eyebrow when focused!
      if (expression === 'focused') {
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(2, -7.5);
        ctx.lineTo(10, -5.5);
        ctx.stroke();
      }
    }

    // Expressive Mouth
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    if (expression === 'surprised') {
      ctx.fillStyle = '#B91C1C';
      ctx.beginPath();
      ctx.arc(7, 5, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (expression === 'victory' || expression === 'happy') {
      ctx.beginPath();
      ctx.arc(6, 3.5, 3.8, 0.15, Math.PI * 0.85);
      ctx.stroke();
    } else if (expression === 'hurt') {
      ctx.beginPath();
      ctx.arc(6.5, 7, 3, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    } else {
      // Determined little grin
      ctx.beginPath();
      ctx.moveTo(4, 5);
      ctx.lineTo(9.5, 4);
      ctx.stroke();
    }

    // Iconic Vibrant Red Mario-Inspired Adventure Cap!
    ctx.fillStyle = '#E53935';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(-1, -4, 12.5, Math.PI * 1.04, Math.PI * 1.98);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cap brim jutting forward
    ctx.fillStyle = '#C62828';
    ctx.beginPath();
    ctx.moveTo(3, -7);
    ctx.quadraticCurveTo(15, -9, 18, -4.5);
    ctx.quadraticCurveTo(12, -3, 2, -4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cute white emblem badge on front of cap
    ctx.fillStyle = '#FFFDF7';
    ctx.beginPath();
    ctx.arc(4, -10.5, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  private drawButterflyNet(
    ctx: CanvasRenderingContext2D,
    handX: number,
    handY: number,
    angle: number,
    isDashing: boolean,
    dashCooldown: number,
    hasGoldenNet: boolean,
    hasHole: boolean,
    game: Game
  ): void {
    ctx.save();
    ctx.translate(handX, handY);
    ctx.rotate(angle);
    if (hasGoldenNet) {
      ctx.scale(1.48, 1.48);
    }

    // Warm Wooden Pole Handle with dark ink outline!
    ctx.strokeStyle = INK;
    ctx.lineWidth = 7.5;
    ctx.beginPath();
    ctx.moveTo(-6, 0);
    ctx.lineTo(31, 0);
    ctx.stroke();

    ctx.strokeStyle = hasGoldenNet ? '#FACC15' : '#C67C3B';
    ctx.lineWidth = 3.8;
    ctx.stroke();

    // Translucent Cross-Hatched Net Bag trailing back
    ctx.fillStyle = hasGoldenNet
      ? 'rgba(254, 240, 138, 0.58)'
      : isDashing
        ? 'rgba(254, 240, 138, 0.62)'
        : 'rgba(255, 255, 255, 0.52)';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(31, -14);
    ctx.quadraticCurveTo(9, -19, 7, -4);
    ctx.quadraticCurveTo(9, 17, 31, 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Subtle mesh crisscross lines inside bag
    ctx.strokeStyle = 'rgba(30, 27, 36, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(15, -13);
    ctx.lineTo(23, 12);
    ctx.moveTo(22, -13);
    ctx.lineTo(13, 10);
    ctx.stroke();

    // Comical jagged hole in the net after the butterfly escapes in Level 1/2!
    if (hasHole) {
      ctx.fillStyle = '#1E1B24';
      ctx.beginPath();
      ctx.arc(17, -2, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Gleaming Net Hoop
    const ready = dashCooldown <= 0;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(31, 0, 7.5, 14.5, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = hasGoldenNet
      ? '#FDE047'
      : isDashing
        ? '#FFFFFF'
        : ready
          ? '#FACC15'
          : '#CBD5E1';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Recharge arc if on cooldown
    if (!ready && !isDashing) {
      const pct = 1 - dashCooldown / game.config.physics.dashCooldown;
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(31, 0, 19, -Math.PI * 0.5, -Math.PI * 0.5 + pct * Math.PI * 2);
      ctx.stroke();
    }

    // Juicy Golden Comic Crescent Net-Swipe Arc!
    if (isDashing || hasGoldenNet) {
      const alpha = isDashing ? 0.92 : 0.34;
      ctx.save();
      const grad = ctx.createRadialGradient(24, 0, 14, 36, 0, 62);
      grad.addColorStop(0, 'rgba(253, 224, 71, 0)');
      grad.addColorStop(0.55, `rgba(253, 224, 71, ${0.55 * alpha})`);
      grad.addColorStop(0.85, `rgba(255, 255, 255, ${alpha})`);
      grad.addColorStop(1, 'rgba(253, 224, 71, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(24, 0, 62, -Math.PI * 0.45, Math.PI * 0.45);
      ctx.arc(12, 0, 44, Math.PI * 0.4, -Math.PI * 0.4, true);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  // ==================== RICH ILLUSTRATED MONARCH BUTTERFLY ====================

  private drawButterfly(ctx: CanvasRenderingContext2D, game: Game): void {
    const b = game.butterfly.state;
    const flap = Math.sin(b.wingPhase);
    const wingScaleY = 0.3 + Math.abs(flap) * 0.82;

    ctx.save();
    ctx.translate(b.x, b.y);

    // Strong luminous golden aura — trackable from across the room
    const pulse = 1 + Math.sin(game.elapsedTime * 6) * 0.08;
    const haloRad = 50 * Math.max(1, b.glowIntensity) * pulse;
    const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, haloRad);
    glow.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    glow.addColorStop(0.22, 'rgba(255, 224, 102, 0.8)');
    glow.addColorStop(0.55, 'rgba(255, 176, 0, 0.35)');
    glow.addColorStop(1, 'rgba(255, 176, 0, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, haloRad, 0, Math.PI * 2);
    ctx.fill();

    // Tangled in a golden net while SNAGGED
    if (b.mode === 'SNAGGED') {
      ctx.save();
      // Dark mesh so the net reads clearly against the yellow wings
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = -3; i <= 3; i++) {
        ctx.moveTo(i * 10, -34);
        ctx.lineTo(i * 10, 34);
        ctx.moveTo(-34, i * 10);
        ctx.lineTo(34, i * 10);
      }
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, 33, 0, Math.PI * 2);
      ctx.clip();
      ctx.beginPath();
      for (let i = -3; i <= 3; i++) {
        ctx.moveTo(i * 10, -34);
        ctx.lineTo(i * 10, 34);
        ctx.moveTo(-34, i * 10);
        ctx.lineTo(34, i * 10);
      }
      ctx.stroke();
      ctx.restore();
      ctx.restore();
    }

    // Slightly larger than life so it reads on a projector
    ctx.scale(1.2, 1.2);

    // Cheeky subtle banking
    const bank = Math.max(-0.45, Math.min(0.45, b.vy * 0.0008));
    ctx.rotate(bank);
    ctx.scale(b.facing, 1);

    // Golden-yellow wings with bold black outlines + white rim spots
    ctx.save();
    ctx.scale(1, wingScaleY);

    // Back Wing Pair (deep gold with bold black rim)
    ctx.fillStyle = '#F5B300';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(-9, -15, 16, 20, -0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(-7, 11, 11, 14, 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Front Wing Pair (bright yellow + bold black border)
    ctx.fillStyle = '#FFD21E';
    ctx.beginPath();
    ctx.ellipse(6, -17, 19, 23, 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(5, 12, 12, 15, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Bright inner glow panel on front wing
    ctx.fillStyle = '#FFF3A3';
    ctx.beginPath();
    ctx.ellipse(5, -16, 10, 12, 0.28, 0, Math.PI * 2);
    ctx.fill();

    // Dark Wing Veins
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(2, -4);
    ctx.lineTo(14, -27);
    ctx.moveTo(2, -4);
    ctx.lineTo(20, -14);
    ctx.moveTo(2, 4);
    ctx.lineTo(13, 18);
    ctx.stroke();

    // White rim spots
    ctx.fillStyle = '#FFFFFF';
    const spots: Array<[number, number, number]> = [
      [17, -26, 2.7],
      [20, -18, 2.4],
      [18, -9, 2.1],
      [-15, -24, 2.3],
      [-18, -16, 2.0],
      [11, 20, 2.2],
      [-12, 17, 2.0],
    ];
    for (const [sx, sy, sr] of spots) {
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Plump Dark Monarch Body + Cute Eyes + Curled Antennae
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(0, 0, 11.5, 4.2, -0.1, 0, Math.PI * 2);
    ctx.fill();

    // Tiny golden stripes on abdomen
    ctx.fillStyle = '#FF8A00';
    ctx.fillRect(-5, -2, 2.5, 4);
    ctx.fillRect(0, -2, 2.5, 4);

    // Expressive cheeky little eye
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(9, -1.5, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(9.8, -1.5, 1.1, 0, Math.PI * 2);
    ctx.fill();

    // Curled Antennae
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(10, -3);
    ctx.quadraticCurveTo(17, -14, 21, -11);
    ctx.moveTo(10, -2);
    ctx.quadraticCurveTo(18, -8, 22, -4);
    ctx.stroke();

    ctx.restore();
  }

  // ==================== CAUSAL TRAILS, PARTICLES, CALLOUTS & BANNERS ====================

  private drawParticles(ctx: CanvasRenderingContext2D, game: Game): void {
    for (const pt of game.particles) {
      const ratio = Math.max(0, pt.life / pt.maxLife);
      ctx.save();
      ctx.globalAlpha = pt.alpha * ratio;

      if (pt.shape === 'ring') {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 4 * ratio;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.stroke();
      } else if (pt.shape === 'drop') {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y);
        ctx.lineTo(pt.x - pt.vx * 0.02, pt.y - pt.vy * 0.02);
        ctx.stroke();
      } else if (pt.shape === 'star') {
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rotation);
        ctx.fillStyle = pt.color;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const ang = (Math.PI * 2 * i) / 8;
          const r = i % 2 === 0 ? pt.size * 1.35 : pt.size * 0.5;
          if (i === 0) ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
          else ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (pt.shape === 'spark') {
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rotation);
        ctx.fillStyle = pt.color;
        ctx.fillRect(-pt.size * 1.4, -pt.size * 0.45, pt.size * 2.8, pt.size * 0.9);
      } else if (pt.shape === 'confetti') {
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rotation);
        ctx.fillStyle = pt.color;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.2;
        ctx.fillRect(-pt.size * 0.7, -pt.size * 0.4, pt.size * 1.4, pt.size * 0.8);
        ctx.strokeRect(-pt.size * 0.7, -pt.size * 0.4, pt.size * 1.4, pt.size * 0.8);
      } else {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  private drawCallouts(ctx: CanvasRenderingContext2D, game: Game): void {
    for (const c of game.callouts) {
      const ratio = Math.max(0, c.life / c.maxLife);
      const pop = c.life > c.maxLife - 0.14 ? 1.22 : 1.0;
      ctx.save();
      ctx.globalAlpha = Math.min(1, ratio * 1.6);
      ctx.translate(c.x, c.y);
      ctx.scale(c.scale * pop, c.scale * pop);
      ctx.font = '900 22px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.strokeText(c.text, 0, 0);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, 0, 0);
      ctx.restore();
    }
  }

  private drawBanner(
    ctx: CanvasRenderingContext2D,
    game: Game,
    w: number
  ): void {
    const b = game.banner;
    if (!b) return;
    const elapsed = b.maxLife - b.life;
    const enter = Math.min(1, elapsed / 0.18);
    const exit = Math.min(1, b.life / 0.32);
    const alpha = Math.min(enter, exit);
    const scale = 0.85 + enter * 0.15;

    ctx.save();
    ctx.globalAlpha = alpha;
    const bannerY =
      game.worldHeight > 950
        ? Math.max(320, Math.min(game.groundY - 460, game.worldHeight * 0.25))
        : 190;
    ctx.translate(w * 0.5, bannerY);
    ctx.scale(scale, scale);

    ctx.font = '800 17px system-ui, -apple-system, sans-serif';
    const subW = b.subtext ? ctx.measureText(b.subtext).width + 48 : 0;
    ctx.font = '900 36px system-ui, -apple-system, sans-serif';
    const textW = Math.max(340, ctx.measureText(b.text).width + 72, subW);
    const boxH = b.subtext ? 92 : 62;

    // Warm storybook cartoon banner plaque with ink drop shadow!
    ctx.fillStyle = INK;
    this.roundRect(ctx, -textW * 0.5 + 4, -boxH * 0.5 + 5, textW, boxH, 16);
    ctx.fill();

    ctx.fillStyle = '#FFFDF5';
    this.roundRect(ctx, -textW * 0.5, -boxH * 0.5, textW, boxH, 16);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.stroke();

    // Accent inner stripe
    ctx.fillStyle = b.color;
    this.roundRect(ctx, -textW * 0.5 + 4, -boxH * 0.5 + 4, textW - 8, 7, 4);
    ctx.fill();

    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(b.text, 0, b.subtext ? -8 : 4);

    if (b.subtext) {
      ctx.fillStyle = '#3B3548';
      ctx.font = '800 17px system-ui, -apple-system, sans-serif';
      ctx.fillText(b.subtext, 0, 26);
    }

    ctx.restore();
  }

  // ==================== COLOR & SHAPE UTILITIES ====================

  private getInterpolatedPalette(visualLevel: number): InterpolatedPalette {
    // visualLevel only moves during level transitions — reuse the last blend otherwise
    if (this.cachedPalette && this.cachedPaletteLevel === visualLevel) {
      return this.cachedPalette;
    }
    const pal = this.buildInterpolatedPalette(visualLevel);
    this.cachedPalette = pal;
    this.cachedPaletteLevel = visualLevel;
    return pal;
  }

  private buildInterpolatedPalette(visualLevel: number): InterpolatedPalette {
    const clamped = Math.max(0, Math.min(this.palettes.length - 1, visualLevel));
    const idx = Math.min(this.palettes.length - 2, Math.floor(clamped));
    const t = clamped - idx;
    const a = this.palettes[idx];
    const b = this.palettes[idx + 1];

    return {
      skyTop: this.lerpRgb(a.skyTop, b.skyTop, t),
      skyMid: this.lerpRgb(a.skyMid, b.skyMid, t),
      skyBottom: this.lerpRgb(a.skyBottom, b.skyBottom, t),
      hazeColor: this.lerpRgb(a.hazeColor, b.hazeColor, t),
      bgOutline: this.lerpRgb(a.bgOutline, b.bgOutline, t),
      cloudFill: this.lerpRgb(a.cloudFill, b.cloudFill, t),
      cloudShade: this.lerpRgb(a.cloudShade, b.cloudShade, t),
      hillFar: this.lerpRgb(a.hillFar, b.hillFar, t),
      hillNear: this.lerpRgb(a.hillNear, b.hillNear, t),
      buildingPalette: a.buildingPalette.map((c, i) =>
        this.lerpRgb(c, b.buildingPalette[i] ?? c, t)
      ),
      roofColor: this.lerpRgb(a.roofColor, b.roofColor, t),
      windowLit: this.lerpRgb(a.windowLit, b.windowLit, t),
      treeFoliage: this.lerpRgb(a.treeFoliage, b.treeFoliage, t),
      treeShade: this.lerpRgb(a.treeShade, b.treeShade, t),
      grassTop: this.lerpRgb(a.grassTop, b.grassTop, t),
      grassHighlight: this.lerpRgb(a.grassHighlight, b.grassHighlight, t),
      grassShade: this.lerpRgb(a.grassShade, b.grassShade, t),
      earthBrick: this.lerpRgb(a.earthBrick, b.earthBrick, t),
      earthBrickDark: this.lerpRgb(a.earthBrickDark, b.earthBrickDark, t),
      earthMortar: this.lerpRgb(a.earthMortar, b.earthMortar, t),
      balconyDeck: this.lerpRgb(a.balconyDeck, b.balconyDeck, t),
      balconyTrim: this.lerpRgb(a.balconyTrim, b.balconyTrim, t),
      awningA: this.lerpRgb(a.awningA, b.awningA, t),
      awningB: this.lerpRgb(a.awningB, b.awningB, t),
      lampGlow: this.lerpRgb(a.lampGlow, b.lampGlow, t),
      platformDeck: this.lerpRgb(a.platformDeck, b.platformDeck, t),
      platformTrim: this.lerpRgb(a.platformTrim, b.platformTrim, t),
      platformAwningA: this.lerpRgb(a.platformAwningA, b.platformAwningA, t),
      platformAwningB: this.lerpRgb(a.platformAwningB, b.platformAwningB, t),
      platformAwningAlt: this.lerpRgb(a.platformAwningAlt, b.platformAwningAlt, t),
    };
  }

  private hexToRgb(hex: string): RGB {
    const clean = hex.replace('#', '');
    const num = Number.parseInt(clean, 16);
    return {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255,
    };
  }

  private lerpRgb(a: RGB, b: RGB, t: number): string {
    const r = Math.round(a.r + (b.r - a.r) * t);
    const g = Math.round(a.g + (b.g - a.g) * t);
    const bl = Math.round(a.b + (b.b - a.b) * t);
    return `rgb(${r}, ${g}, ${bl})`;
  }

  private withAlpha(color: string, alpha: number): string {
    if (color.startsWith('rgb(')) {
      return color.replace('rgb(', 'rgba(').replace(')', `, ${alpha})`);
    }
    if (color.startsWith('#')) {
      const rgb = this.hexToRgb(color);
      return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
    }
    return color;
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }
}
