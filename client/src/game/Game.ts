import {
  EnemyHistory,
  EventType,
  MONEY_PER_KILL,
  Powerup,
  ServerMessage,
  SNAPSHOT_INTERVAL_MS,
  TICK_MS,
  TICK_RATE,
  forEachBulletOfShot,
  projectileCount,
  bulletOwnerOf,
  LobbyState,
  createSnapshot,
  decodeLobby,
  decodeSnapshot,
  encodeAim,
  encodeInputs,
  encodeReady,
  encodeWallRequest,
  messageTypeOf,
  type GameEvent,
  type GameScore,
} from '@troubleshooter/shared';
import { ProgressSounds, Sounds } from '../audio/Sounds';
import type { Connection } from '../net/connect';
import type { Renderer } from '../render/Renderer';
import type { Hud } from '../ui/Hud';
import { Lobby } from '../ui/Lobby';
import { Buildings } from './Buildings';
import { Bullets } from './Bullets';
import { Enemies } from './Enemies';
import type { Input } from './Input';
import { LocalPlayer } from './LocalPlayer';
import { Minimap } from './Minimap';
import { Orbs } from './Orbs';
import { Pickups } from './Pickups';
import { Players } from './Players';

// Remote entities are drawn this far in the past so there are always two snapshots to blend between.
const INTERPOLATION_DELAY_MS = SNAPSHOT_INTERVAL_MS * 2;
const CLOCK_SMOOTHING = 0.05;
const CLOCK_RESYNC_MS = 500;
const MAX_TICKS_PER_FRAME = 5;
const STALLED_FRAME_MS = 250;
const MUTE_KEY = 'KeyM';
const DAMAGE_TEXT_OFFSET_Y = -40;
const MONEY_TEXT_OFFSET_Y = -64;

// The welcome is not among them, the connection reads that one itself.
type GameMessage = Exclude<ServerMessage, typeof ServerMessage.Welcome>;
type Receiver = (data: ArrayBuffer) => void;

/**
 * Client side of the netcode: runs the prediction loop for the local player, feeds every
 * snapshot to the entities, and draws them on a clock that trails the server's.
 */
export class Game {
  private connection: Connection | undefined;
  private slot = 0;
  private snapshot = createSnapshot();
  private enemyHistory = new EnemyHistory();

  private readonly localPlayer = new LocalPlayer();
  private readonly players: Players;
  private readonly enemies: Enemies;
  private readonly bullets: Bullets;
  private readonly pickups: Pickups;
  private readonly orbs: Orbs;
  private readonly minimap = new Minimap();
  private readonly sounds = new Sounds();
  private readonly progressSounds = new ProgressSounds(this.sounds);
  private readonly buildings: Buildings;

  private hasSnapshot = false;
  /** In the lobby, waiting for the next game. */
  private waiting = false;
  private gameOverShown = false;
  private serverTimeOffset = 0;
  private lastFrameTime = performance.now();
  private accumulator = 0;

  private readonly receivers: Record<GameMessage, Receiver> = {
    [ServerMessage.Snapshot]: data => this.receiveSnapshot(data),
    [ServerMessage.EnemyMap]: data => this.minimap.setEnemies(data),
    [ServerMessage.Pickups]: data => this.pickups.update(data),
    [ServerMessage.Walls]: data => this.buildings.update(data),
    [ServerMessage.WallChanges]: data => this.buildings.update(data),
    [ServerMessage.Orbs]: data => this.orbs.update(data),
    [ServerMessage.OrbChanges]: data => this.orbs.update(data),
    [ServerMessage.Lobby]: data => this.receiveLobby(data),
  };
  private readonly lobby: Lobby;

  constructor(
    private readonly renderer: Renderer,
    private readonly input: Input,
    private readonly hud: Hud,
    private readonly loadScores: () => Promise<GameScore[]>
  ) {
    this.players = new Players(renderer, hud);
    this.enemies = new Enemies(renderer);
    this.bullets = new Bullets(renderer);
    this.pickups = new Pickups(renderer);
    this.orbs = new Orbs(renderer);
    this.buildings = new Buildings(renderer, this.minimap);
    this.lobby = new Lobby((slot, hat) => renderer.playerPortrait(slot, hat));
    window.addEventListener('keydown', event => {
      if (event.code !== MUTE_KEY || event.repeat) return;
      hud.log(this.sounds.toggleMuted() ? 'Sound off' : 'Sound on');
    });
    renderer.onFrame(() => this.frame());
  }

  /**
   * Starts over on a new connection. Nothing carries across: the server may have restarted, or
   * given this client another slot, and it resends everything in view anyway.
   */
  attach(connection: Connection) {
    this.progressSounds.forget();
    this.players.clear();
    this.enemies.clear();
    this.bullets.clear();
    this.pickups.clear();
    this.orbs.clear();
    this.buildings.clear();
    this.minimap.clear();
    this.localPlayer.forgetPendingInputs();
    this.snapshot = createSnapshot();
    this.enemyHistory = new EnemyHistory();
    this.hasSnapshot = false;
    this.showScoresWhileGameOver(false);

    this.connection = connection;
    this.slot = connection.slot;
    connection.onMessage = data => {
      const receive: Receiver | undefined = this.receivers[messageTypeOf(data) as GameMessage];
      receive?.(data);
    };
  }

  /** Freezes the game until the next `attach`, predicting without a server would only drift. */
  suspend() {
    this.hasSnapshot = false;
    this.lobby.hide();
  }

  private frame() {
    const now = performance.now();
    const elapsedMs = now - this.lastFrameTime;
    this.lastFrameTime = now;
    if (!this.hasSnapshot || this.waiting) return;

    this.accumulator = Math.min(this.accumulator + elapsedMs, MAX_TICKS_PER_FRAME * TICK_MS);
    while (this.accumulator >= TICK_MS) {
      this.accumulator -= TICK_MS;
      this.predictTick(now);
    }

    this.draw(now, elapsedMs);
  }

  private predictTick(now: number) {
    const { state } = this.localPlayer;
    const aim = encodeAim(
      Math.atan2(
        this.renderer.screenToWorldY(this.input.pointerY) - state.y,
        this.renderer.screenToWorldX(this.input.pointerX) - state.x
      )
    );

    const fired = this.localPlayer.predict(this.input.buttons, aim, now, this.buildings.walls);
    // Every message repeats the inputs still unacknowledged, so that losing one costs nothing.
    this.connection?.sendUnreliable(
      encodeInputs(this.enemyHistory.latestTick, this.localPlayer.pendingInputs)
    );
    if (fired) {
      const { x, y, shotSequence, powerups } = state;
      forEachBulletOfShot(
        this.slot,
        shotSequence,
        aim,
        projectileCount(powerups),
        (id, bulletAim) => this.bullets.spawn(id, x, y, bulletAim, 0, true, powerups[Powerup.Blast])
      );
      this.players.shot(this.slot);
      this.sounds.play('shoot');
    }
  }

  /** The game freezes while this client waits in the lobby, and goes on with the next snapshot once it plays. */
  private receiveLobby(data: ArrayBuffer) {
    const players = decodeLobby(data);
    this.waiting = players.find(({ slot }) => slot === this.slot)?.state !== LobbyState.Playing;
    if (!this.waiting) {
      this.lobby.hide();
      return;
    }

    this.hasSnapshot = false;
    this.lobby.show(players, this.slot, () => this.connection?.send(encodeReady()));
  }

  private receiveSnapshot(data: ArrayBuffer) {
    const now = performance.now();
    const snapshot = this.snapshot;
    if (!decodeSnapshot(data, snapshot, this.enemyHistory)) return;

    const serverTime = snapshot.tick * TICK_MS;
    this.syncClock(serverTime - now);
    this.players.update(snapshot, serverTime);
    this.showDeathBanner(snapshot.selfRespawnTicks);
    this.localPlayer.reconcile(
      snapshot,
      this.players.get(this.slot)?.alive ?? false,
      now,
      this.buildings.walls
    );

    // Events refer to enemies that this very snapshot may already have removed, so they go first.
    // They only spawn visuals, which nothing would age or remove while the tab is not drawing.
    if (now - this.lastFrameTime < STALLED_FRAME_MS) {
      for (const event of snapshot.events) this.handleEvent(event);
    }
    this.enemies.update(snapshot, serverTime);

    this.hud.setStatus(
      snapshot.wave,
      snapshot.enemiesRemaining,
      this.localPlayer.roundTripMs,
      this.connection?.usesUdp ?? false
    );
    this.hud.setHealth(this.players.get(this.slot)?.health ?? 0);
    this.hud.setMoney(snapshot.selfMoney);
    this.hud.setXp(snapshot.selfXp);
    const secondsUntilNextWave = Math.ceil(snapshot.ticksUntilNextWave / TICK_RATE);
    this.hud.setNextWave(secondsUntilNextWave);
    this.hud.setWaveCountdown(this.players.allDead ? undefined : secondsUntilNextWave);
    this.hud.setPowerups(snapshot.selfPowerups);
    const self = this.players.get(this.slot);
    this.progressSounds.update({
      alive: self?.alive ?? false,
      health: self?.health ?? 0,
      xp: snapshot.selfXp,
      powerups: snapshot.selfPowerups,
      wave: snapshot.wave,
      gameOver: this.players.allDead,
    });
    this.hasSnapshot = true;
  }

  private showDeathBanner(respawnTicks: number) {
    this.showScoresWhileGameOver(this.players.allDead);
    if (this.players.allDead) this.hud.showGameOver();
    else if (this.players.get(this.slot)?.alive === false) {
      this.hud.showRespawning(Math.ceil(respawnTicks / TICK_RATE));
    } else this.hud.hideBanner();
  }

  /** The server records the game before it reports everyone dead, so the scores include it. */
  private showScoresWhileGameOver(gameOver: boolean) {
    if (gameOver === this.gameOverShown) return;

    this.gameOverShown = gameOver;
    if (!gameOver) {
      this.hud.scores.hide();
      return;
    }
    this.loadScores()
      .catch(() => [])
      .then(scores => {
        if (this.gameOverShown) this.hud.scores.show(scores);
      });
  }

  private syncClock(offsetSample: number) {
    const drift = offsetSample - this.serverTimeOffset;
    this.serverTimeOffset =
      !this.hasSnapshot || Math.abs(drift) > CLOCK_RESYNC_MS
        ? offsetSample
        : this.serverTimeOffset + drift * CLOCK_SMOOTHING;
  }

  private handleEvent(event: GameEvent) {
    if (event.type === EventType.BulletSpawned) {
      // The local player's own bullets were already spawned by prediction.
      const owner = bulletOwnerOf(event.bulletId);
      if (owner !== this.slot) {
        this.players.shot(owner);
        this.bullets.spawn(
          event.bulletId,
          event.x,
          event.y,
          event.aim,
          event.ageTicks,
          false,
          event.blastLevel
        );
      }
    } else if (event.type === EventType.EnemyHit) {
      const enemy = this.enemies.positionOf(event.enemyId);
      const bullet = this.bullets.get(event.bulletId);

      if (bullet) this.bullets.impact(event.bulletId, enemy?.x ?? bullet.x, enemy?.y ?? bullet.y);
      if (!enemy) return;

      this.renderer.showText(enemy.x, enemy.y + DAMAGE_TEXT_OFFSET_Y, `${event.damage}`, 'damage');
      this.sounds.play(event.killed ? 'kill' : 'hit');
      if (event.killed) {
        this.renderer.showText(
          enemy.x,
          enemy.y + MONEY_TEXT_OFFSET_Y,
          `$${MONEY_PER_KILL}`,
          'money'
        );
        this.enemies.kill(event.enemyId);
      }
    } else {
      if (event.slot === this.slot) this.sounds.play('hurt');
      const player = this.players.get(event.slot);
      if (player) {
        this.renderer.showText(
          player.sprite.container.x,
          player.sprite.container.y + DAMAGE_TEXT_OFFSET_Y * 2,
          `${event.damage}`,
          'hurt'
        );
      }
    }
  }

  private draw(now: number, elapsedMs: number) {
    const renderTime = now + this.serverTimeOffset - INTERPOLATION_DELAY_MS;
    const blend = this.accumulator / TICK_MS;
    const x = this.localPlayer.renderX(blend);
    const y = this.localPlayer.renderY(blend);

    this.renderer.setCamera(x, y);
    this.players.draw(renderTime, this.renderer.time, {
      slot: this.slot,
      x,
      y,
      facingLeft: this.renderer.screenToWorldX(this.input.pointerX) < x,
      moving: this.localPlayer.isMoving,
    });
    this.pickups.draw();
    this.orbs.draw(elapsedMs / 1000, this.players);
    this.enemies.draw(renderTime);
    this.aimWall();
    this.bullets.draw(elapsedMs, this.enemies, this.buildings.walls);
    this.minimap.draw(this.players, this.slot, this.renderer.view);
    this.renderer.update(elapsedMs);
    this.hud.countFrame(now);
  }

  /** Call after the players and enemies were drawn: a wall cannot go where one of them stands. */
  private aimWall() {
    const { input, renderer } = this;
    const request = this.buildings.aim(
      input.aimingWall,
      input.takePlacedWall(),
      input.holdingWallClick,
      renderer.screenToWorldX(input.pointerX),
      renderer.screenToWorldY(input.pointerY),
      this.localPlayer.state.alive,
      this.snapshot.selfMoney,
      this.players,
      this.enemies
    );
    if (request) this.connection?.send(encodeWallRequest(request));
  }
}
