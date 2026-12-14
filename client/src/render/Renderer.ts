import {
  BUILD_CELL_SIZE,
  MAP_HEIGHT,
  MAP_WIDTH,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  buildCellLeft,
  buildCellTop,
  cameraCenter,
  type EnemyKind,
} from '@troubleshooter/shared';
import {
  Application,
  Assets,
  Container,
  Rectangle,
  Sprite,
  Texture,
  TextureSource,
  TilingSprite,
} from 'pixi.js';
import groundUrl from '../assets/background/Ground_Tile_02.png';
import bulletUrl from '../assets/wizards/fire-wizard/Charge.png';
import hatsUrl from '../assets/player/Hats.png';
import playerUrl from '../assets/player/Player.png';
import { drawPixelText } from '../ui/pixelText';
import { PICKUPS } from '../ui/icons';
import { loadEnemyLooks, type EnemyLook } from './enemyLooks';
import { EnemySprite } from './EnemySprite';
import { sliceFrames } from './frames';
import { PlayerSprite, type PlayerFrames } from './PlayerSprite';
import { SpritePool } from './SpritePool';
import {
  BLAST_TEXTURE_RADIUS,
  ORB_TEXTURE_SCALE,
  WALL_FRAME_SCALE,
  paintBlast,
  paintOrb,
  paintSellMark,
  paintWall,
  paintWallFrame,
} from './textures';
import { WallSprite } from './WallSprite';

// The player sheet has a row of legs, standing then walking, and two rows for each arm: standing
// then walking, and shooting. Then a row of the body, the scarf, the head, the dead head and the
// ghost.
const PLAYER_FRAME_SIZE = 48;
const PLAYER_ROW = { legs: 0, nearArm: 1, farArm: 2, nearArmShoot: 3, farArmShoot: 4, parts: 5 };
const SHOOT_FRAMES = 4;
const BULLET_FRAME_SIZE = 64;
const BULLET_FLIGHT_FRAMES = 5;

// Where the collision circle's centre sits inside each sprite frame, as a fraction of the frame.
// The fireball is drawn facing right.
const BULLET_ANCHOR = { x: 0.81, y: 0.52 };
const PICKUP_ANCHOR = { x: 0.5, y: 0.5 };

const EFFECT_FRAMES_PER_SECOND = 15;
const PLAYER_TINTS = [0xffffff, 0x9fd0ff, 0xb5ff9f, 0xffe08a];

const MAX_DAMAGE_TEXTS = 64;
// How each kind of floating text looks: its colour, how many world units each of its pixels
// covers, how long it shows, how far it rises meanwhile, and whether it lands a little off from
// where it was asked to.
const TEXT_STYLES = {
  damage: { color: '#ffffff', pixelSize: 2.5, lifetimeMs: 500, rise: 8, jitter: true },
  hurt: { color: '#ff4d4d', pixelSize: 2.5, lifetimeMs: 500, rise: 8, jitter: false },
  money: { color: '#ffd54a', pixelSize: 3, lifetimeMs: 800, rise: 30, jitter: false },
};
export type TextStyle = keyof typeof TEXT_STYLES;
const TEXT_JITTER_X = 16;
const TEXT_JITTER_Y = 10;

const PICKUP_PULSE = 0.12;
const PICKUP_PULSES_PER_SECOND = 0.8;
const ORB_BOB_HEIGHT = 2;
const ORB_BOBS_PER_SECOND = 1.2;

// The preview is the wall itself, see-through, in a frame that tells whether it can be built.
// Without the frame it looks too much like a wall that stands.
const WALL_PREVIEW_ALPHA = 0.55;
const WALL_ALLOWED_TINT = 0x4ade80;
const WALL_REFUSED_TINT = 0xff4d4d;

const BLAST_LIFETIME_MS = 350;
const BLAST_START_SIZE = 0.35;

interface Effect {
  sprite: Sprite;
  frames: Texture[];
  pool: SpritePool;
  ageMs: number;
}

interface Blast {
  sprite: Sprite;
  radius: number;
  ageMs: number;
}

interface DamageText {
  sprite: Sprite;
  x: number;
  y: number;
  ageMs: number;
  lifetimeMs: number;
  rise: number;
}

function playerFrames(sheet: Texture, hats: Texture): PlayerFrames {
  const row = (index: number) => sliceFrames(sheet, PLAYER_FRAME_SIZE, index);
  const arm = (walkRow: number, shootRow: number) => {
    const [idle, ...walk] = row(walkRow);
    return { idle, walk, shoot: row(shootRow).slice(0, SHOOT_FRAMES) };
  };
  const [legsIdle, ...legsWalk] = row(PLAYER_ROW.legs);
  const [body, scarf, head, deadHead, ghost] = row(PLAYER_ROW.parts);
  return {
    legsIdle,
    legsWalk,
    nearArm: arm(PLAYER_ROW.nearArm, PLAYER_ROW.nearArmShoot),
    farArm: arm(PLAYER_ROW.farArm, PLAYER_ROW.farArmShoot),
    body,
    scarf,
    head,
    deadHead,
    ghost,
    hats: sliceFrames(hats, PLAYER_FRAME_SIZE),
  };
}

export class Renderer {
  /** The part of the world the window shows, as of the last `setCamera`. */
  readonly view = new Rectangle();

  private readonly world = new Container();
  private readonly wallLayer = new Container();
  private readonly orbLayer = new Container();
  private readonly pickupLayer = new Container();
  private readonly enemyLayer = new Container();
  private readonly enemyHealthLayer = new Container();
  private readonly playerLayer = new Container();
  private readonly bulletLayer = new Container();
  private readonly effectLayer = new Container();
  private readonly textLayer = new Container();

  // Enemies are pooled like the other sprites, a wave spawns and kills hundreds of them.
  private readonly freeEnemies: EnemySprite[] = [];
  private readonly bulletPool = new SpritePool(this.bulletLayer, BULLET_ANCHOR);
  private readonly impactPool = new SpritePool(this.effectLayer, BULLET_ANCHOR);
  // Serves every kind of enemy, a sprite takes the anchor of the look it shows.
  private readonly enemyDeathPool = new SpritePool(this.effectLayer, PICKUP_ANCHOR);
  private readonly pickupPool = new SpritePool(this.pickupLayer, PICKUP_ANCHOR);
  private readonly orbPool = new SpritePool(this.orbLayer, PICKUP_ANCHOR);
  private readonly orbTextures = [paintOrb(false), paintOrb(true)];
  private readonly blastPool = new SpritePool(this.effectLayer, PICKUP_ANCHOR);
  private readonly blastTexture = paintBlast();
  private readonly wallTexture = paintWall();
  private readonly freeWalls: WallSprite[] = [];
  private readonly wallPreview = new Container();
  private readonly wallPreviewFrame = new Sprite(paintWallFrame());
  private readonly wallSellMark = new Sprite(paintSellMark());

  private readonly effects: Effect[] = [];
  private readonly blasts: Blast[] = [];
  private readonly damageTexts: DamageText[] = [];
  private nextDamageText = 0;
  // Each text drawn once in pixel glyphs: a game shows the same few numbers over and over.
  private readonly textTextures = new Map<string, Texture>();
  private animationSeconds = 0;

  private constructor(
    private readonly app: Application,
    ground: Texture,
    private readonly enemyLooks: Record<EnemyKind, EnemyLook>,
    private readonly bulletFlightFrames: Texture[],
    private readonly bulletImpactFrames: Texture[],
    private readonly playerFrames: PlayerFrames,
    /** Indexed by pickup type. */
    private readonly pickupTextures: Texture[]
  ) {
    this.world.addChild(
      new TilingSprite({ texture: ground, width: MAP_WIDTH, height: MAP_HEIGHT }),
      this.wallLayer,
      this.wallPreview,
      this.orbLayer,
      this.pickupLayer,
      this.enemyLayer,
      this.enemyHealthLayer,
      this.playerLayer,
      this.bulletLayer,
      this.effectLayer,
      this.textLayer,
      this.wallSellMark
    );
    app.stage.addChild(this.world);

    const previewedWall = new Sprite(this.wallTexture);
    previewedWall.anchor.set(0.5);
    previewedWall.setSize(BUILD_CELL_SIZE, BUILD_CELL_SIZE);
    previewedWall.alpha = WALL_PREVIEW_ALPHA;
    this.wallPreviewFrame.anchor.set(0.5);
    this.wallPreviewFrame.setSize(
      BUILD_CELL_SIZE * WALL_FRAME_SCALE,
      BUILD_CELL_SIZE * WALL_FRAME_SCALE
    );
    this.wallPreview.addChild(previewedWall, this.wallPreviewFrame);
    this.wallPreview.visible = false;
    this.wallSellMark.anchor.set(0.5);
    this.wallSellMark.setSize(BUILD_CELL_SIZE, BUILD_CELL_SIZE);
    this.wallSellMark.visible = false;
  }

  static async create(parent: HTMLElement): Promise<Renderer> {
    TextureSource.defaultOptions.scaleMode = 'nearest';

    const app = new Application();
    await app.init({
      resizeTo: window,
      background: 0x101014,
      antialias: false,
      autoDensity: true,
      resolution: window.devicePixelRatio,
      powerPreference: 'high-performance',
    });
    parent.appendChild(app.canvas);

    const [[ground, bullet, player, hats, pickups], enemyLooks] = await Promise.all([
      Promise.all(
        [groundUrl, bulletUrl, playerUrl, hatsUrl, PICKUPS.url].map(url =>
          Assets.load<Texture>(url)
        )
      ),
      loadEnemyLooks(),
    ]);
    const bulletFrames = sliceFrames(bullet, BULLET_FRAME_SIZE);

    return new Renderer(
      app,
      ground,
      enemyLooks,
      bulletFrames.slice(0, BULLET_FLIGHT_FRAMES),
      bulletFrames.slice(BULLET_FLIGHT_FRAMES),
      playerFrames(player, hats),
      sliceFrames(pickups, PICKUPS.cellSize)
    );
  }

  get canvas(): HTMLCanvasElement {
    return this.app.canvas;
  }

  get time() {
    return this.animationSeconds;
  }

  onFrame(callback: () => void) {
    this.app.ticker.add(callback);
  }

  /** Scales the world so that no window, whatever its shape, shows more than the shared view size. */
  setCamera(playerX: number, playerY: number) {
    const { width, height } = this.app.screen;
    const scale = Math.max(width / VIEW_WIDTH, height / VIEW_HEIGHT);
    const { view } = this;
    view.width = width / scale;
    view.height = height / scale;
    const centerX = cameraCenter(playerX, view.width, MAP_WIDTH);
    const centerY = cameraCenter(playerY, view.height, MAP_HEIGHT);
    view.x = centerX - view.width / 2;
    view.y = centerY - view.height / 2;

    this.world.scale.set(scale);
    this.world.position.set(
      Math.round(width / 2 - centerX * scale),
      Math.round(height / 2 - centerY * scale)
    );
  }

  screenToWorldX(screenX: number) {
    return (screenX - this.world.x) / this.world.scale.x;
  }

  screenToWorldY(screenY: number) {
    return (screenY - this.world.y) / this.world.scale.y;
  }

  createPlayer(slot: number): PlayerSprite {
    const player = new PlayerSprite(this.playerFrames, PLAYER_TINTS[slot % PLAYER_TINTS.length]);
    this.playerLayer.addChild(player.container);
    return player;
  }

  /** The player of `slot` wearing `hat`, standing still, as a picture. */
  playerPortrait(slot: number, hat: number): HTMLCanvasElement {
    const player = new PlayerSprite(this.playerFrames, PLAYER_TINTS[slot % PLAYER_TINTS.length]);
    player.portrait(hat);
    const canvas = this.app.renderer.extract.canvas({ target: player.container, resolution: 1 });
    player.container.destroy({ children: true });
    return canvas as HTMLCanvasElement;
  }

  removePlayer(player: PlayerSprite) {
    player.container.destroy({ children: true });
  }

  createEnemy(kind: EnemyKind): EnemySprite {
    const look = this.enemyLooks[kind];
    const enemy =
      this.freeEnemies.pop() ?? new EnemySprite(this.enemyLayer, this.enemyHealthLayer, look);
    enemy.show(look);
    return enemy;
  }

  /** `tick` is the server tick being shown, for the kinds that move by the server's clock. */
  updateEnemy(enemy: EnemySprite, id: number, x: number, y: number, health: number, tick: number) {
    enemy.look.pose(enemy, id, x, y, health, tick, this.animationSeconds);
  }

  removeEnemy(enemy: EnemySprite) {
    enemy.hide();
    this.freeEnemies.push(enemy);
  }

  createWall(cell: number): WallSprite {
    const wall = this.freeWalls.pop() ?? new WallSprite(this.wallLayer, this.wallTexture);
    wall.show(cell);
    return wall;
  }

  updateWall(wall: WallSprite, health: number) {
    wall.update(health);
  }

  removeWall(wall: WallSprite) {
    wall.hide();
    this.freeWalls.push(wall);
  }

  /** A see-through wall in the cell the player is aiming at, framed green where it can be built and red where not. */
  showWallPreview(cell: number, allowed: boolean) {
    this.wallPreview.position.set(
      buildCellLeft(cell) + BUILD_CELL_SIZE / 2,
      buildCellTop(cell) + BUILD_CELL_SIZE / 2
    );
    this.wallPreviewFrame.tint = allowed ? WALL_ALLOWED_TINT : WALL_REFUSED_TINT;
    this.wallPreview.visible = true;
    this.wallSellMark.visible = false;
  }

  /** A cross over the wall the player is aiming at, which a click would sell. */
  showWallSellMark(cell: number) {
    this.wallSellMark.position.set(
      buildCellLeft(cell) + BUILD_CELL_SIZE / 2,
      buildCellTop(cell) + BUILD_CELL_SIZE / 2
    );
    this.wallSellMark.visible = true;
    this.wallPreview.visible = false;
  }

  hideWallAim() {
    this.wallPreview.visible = false;
    this.wallSellMark.visible = false;
  }

  createPickup(type: number, x: number, y: number): Sprite {
    const sprite = this.pickupPool.acquire(this.pickupTextures[type]);
    sprite.position.set(x, y);
    return sprite;
  }

  /** Pickups pulse, each a little out of step with its neighbours, so they stand out on the ground. */
  updatePickup(sprite: Sprite) {
    const phase = (this.animationSeconds * PICKUP_PULSES_PER_SECOND + sprite.x / 100) * Math.PI * 2;
    sprite.scale.set(1 + PICKUP_PULSE * Math.sin(phase));
  }

  removePickup(sprite: Sprite) {
    this.pickupPool.release(sprite);
  }

  createOrb(rare: boolean): Sprite {
    const sprite = this.orbPool.acquire(this.orbTextures[rare ? 1 : 0]);
    sprite.scale.set(ORB_TEXTURE_SCALE);
    return sprite;
  }

  /** Orbs bob up and down over where they lie, each out of step with the others. */
  updateOrb(sprite: Sprite, id: number, x: number, y: number) {
    const phase = (this.animationSeconds * ORB_BOBS_PER_SECOND + id * 0.37) * Math.PI * 2;
    sprite.position.set(x, y + Math.round(ORB_BOB_HEIGHT * Math.sin(phase)));
  }

  removeOrb(sprite: Sprite) {
    this.orbPool.release(sprite);
  }

  createBullet(rotation: number, scale: number): Sprite {
    const sprite = this.bulletPool.acquire(this.bulletFlightFrames[0]);
    sprite.rotation = rotation;
    sprite.scale.set(scale);
    return sprite;
  }

  updateBullet(sprite: Sprite, x: number, y: number) {
    sprite.position.set(x, y);
    const frame = Math.floor(this.animationSeconds * EFFECT_FRAMES_PER_SECOND);
    sprite.texture = this.bulletFlightFrames[frame % this.bulletFlightFrames.length];
  }

  removeBullet(sprite: Sprite) {
    this.bulletPool.release(sprite);
  }

  showImpact(x: number, y: number, rotation: number, scale: number) {
    const sprite = this.impactPool.acquire(this.bulletImpactFrames[0]);
    sprite.position.set(x, y);
    sprite.rotation = rotation;
    sprite.scale.set(scale);
    this.effects.push({ sprite, frames: this.bulletImpactFrames, pool: this.impactPool, ageMs: 0 });
  }

  /** A fireball that grows to `radius` and fades, for bullets that explode. */
  showBlast(x: number, y: number, radius: number) {
    const sprite = this.blastPool.acquire(this.blastTexture);
    sprite.position.set(x, y);
    sprite.blendMode = 'add';
    sprite.scale.set(0);
    this.blasts.push({ sprite, radius, ageMs: 0 });
  }

  showEnemyDeath(enemy: EnemySprite) {
    const { anchor, deathFrames } = enemy.look;
    const sprite = this.enemyDeathPool.acquire(deathFrames[0]);
    sprite.anchor.copyFrom(anchor);
    sprite.position.set(enemy.body.x, enemy.groundY);
    sprite.scale.copyFrom(enemy.body.scale);
    this.effects.push({ sprite, frames: deathFrames, pool: this.enemyDeathPool, ageMs: 0 });
  }

  /**
   * A short text that rises and fades: the damage of a hit, or the money for a kill. Reuses the
   * oldest one once the pool is full, so a burst of hits cannot flood the scene.
   */
  showText(x: number, y: number, text: string, styleName: TextStyle) {
    const style = TEXT_STYLES[styleName];
    let entry = this.damageTexts[this.nextDamageText];
    if (!entry) {
      const sprite = new Sprite();
      sprite.anchor.set(0.5);
      this.textLayer.addChild(sprite);
      entry = { sprite, x: 0, y: 0, ageMs: 0, lifetimeMs: 0, rise: 0 };
      this.damageTexts[this.nextDamageText] = entry;
    }
    this.nextDamageText = (this.nextDamageText + 1) % MAX_DAMAGE_TEXTS;

    entry.sprite.texture = this.textTexture(text, styleName);
    entry.sprite.scale.set(style.pixelSize);
    entry.sprite.visible = true;
    entry.x = x + (style.jitter ? (Math.random() - 0.5) * 2 * TEXT_JITTER_X : 0);
    entry.y = y + (style.jitter ? (Math.random() - 0.5) * 2 * TEXT_JITTER_Y : 0);
    entry.ageMs = 0;
    entry.lifetimeMs = style.lifetimeMs;
    entry.rise = style.rise;
  }

  private textTexture(text: string, styleName: TextStyle): Texture {
    const key = `${styleName}:${text}`;
    let texture = this.textTextures.get(key);
    if (!texture) {
      const canvas = document.createElement('canvas');
      drawPixelText(canvas, text, TEXT_STYLES[styleName].color, 1);
      texture = Texture.from(canvas);
      this.textTextures.set(key, texture);
    }
    return texture;
  }

  update(elapsedMs: number) {
    this.animationSeconds += elapsedMs / 1000;

    for (let i = this.effects.length - 1; i >= 0; i--) {
      const effect = this.effects[i];
      effect.ageMs += elapsedMs;
      const frame = Math.floor((effect.ageMs / 1000) * EFFECT_FRAMES_PER_SECOND);

      if (frame < effect.frames.length) {
        effect.sprite.texture = effect.frames[frame];
      } else {
        effect.pool.release(effect.sprite);
        this.effects[i] = this.effects[this.effects.length - 1];
        this.effects.pop();
      }
    }

    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const blast = this.blasts[i];
      blast.ageMs += elapsedMs;
      const progress = blast.ageMs / BLAST_LIFETIME_MS;

      if (progress < 1) {
        // Most of the growth comes first, the fireball then lingers at full size while it fades.
        const size = BLAST_START_SIZE + (1 - BLAST_START_SIZE) * (1 - (1 - progress) ** 3);
        blast.sprite.scale.set((size * blast.radius) / BLAST_TEXTURE_RADIUS);
        blast.sprite.alpha = 1 - progress * progress;
      } else {
        this.blastPool.release(blast.sprite);
        this.blasts[i] = this.blasts[this.blasts.length - 1];
        this.blasts.pop();
      }
    }

    for (const entry of this.damageTexts) {
      if (!entry.sprite.visible) continue;

      entry.ageMs += elapsedMs;
      const progress = entry.ageMs / entry.lifetimeMs;
      if (progress >= 1) {
        entry.sprite.visible = false;
        continue;
      }
      entry.sprite.position.set(entry.x, entry.y - entry.rise * progress);
      entry.sprite.alpha = 1 - progress * progress;
    }
  }
}
