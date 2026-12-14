import {
  PLAYER_MAX_HEALTH,
  PLAYER_RADIUS,
  decodeAim,
  distanceToBuildCell,
  type Snapshot,
} from '@troubleshooter/shared';
import type { PlayerSprite } from '../render/PlayerSprite';
import type { Renderer } from '../render/Renderer';
import type { Hud } from '../ui/Hud';
import { PositionTrack } from './PositionTrack';

const MOVING_THRESHOLD = 0.01;

interface PlayerView {
  sprite: PlayerSprite;
  track: PositionTrack;
  health: number;
  alive: boolean;
  shielded: boolean;
  aim: number;
  hat: number;
  lastSeenTick: number;
}

/** Where the local player is drawn this frame. It comes from prediction, not from snapshots. */
export interface LocalPlayerPose {
  slot: number;
  x: number;
  y: number;
  facingLeft: boolean;
  moving: boolean;
}

/** Every player in the room as the server last reported them. Remote ones are interpolated. */
export class Players {
  private readonly views = new Map<number, PlayerView>();

  constructor(
    private readonly renderer: Renderer,
    private readonly hud: Hud
  ) {}

  get(slot: number): PlayerView | undefined {
    return this.views.get(slot);
  }

  clear() {
    for (const view of this.views.values()) this.renderer.removePlayer(view.sprite);
    this.views.clear();
  }

  /** Whether there are players and every one of them is dead, which is when the game is over. */
  get allDead(): boolean {
    if (this.views.size === 0) return false;
    for (const { alive } of this.views.values()) if (alive) return false;
    return true;
  }

  /** Plays the shooting animation of a player who just fired. */
  shot(slot: number) {
    this.views.get(slot)?.sprite.shoot(this.renderer.time);
  }

  /** Where the living player nearest to the point was last drawn. */
  nearestLiving(x: number, y: number): { x: number; y: number } | undefined {
    let nearest: { x: number; y: number } | undefined;
    let nearestDistanceSquared = Infinity;
    for (const { sprite, alive } of this.views.values()) {
      if (!alive) continue;

      const position = sprite.container;
      const distanceSquared = (position.x - x) ** 2 + (position.y - y) ** 2;
      if (distanceSquared >= nearestDistanceSquared) continue;

      nearest = position;
      nearestDistanceSquared = distanceSquared;
    }
    return nearest;
  }

  /** Whether a living player stands in the cell of the build grid or reaches into it, going by where each was last drawn. */
  isAnyTouchingCell(cell: number): boolean {
    for (const { sprite, alive } of this.views.values()) {
      const { x, y } = sprite.container;
      if (alive && distanceToBuildCell(cell, x, y) < PLAYER_RADIUS) return true;
    }
    return false;
  }

  update(snapshot: Snapshot, serverTime: number) {
    for (let i = 0; i < snapshot.playerCount; i++) {
      const record = snapshot.players[i];
      let view = this.views.get(record.slot);
      if (!view) {
        view = {
          sprite: this.renderer.createPlayer(record.slot),
          track: new PositionTrack(),
          health: PLAYER_MAX_HEALTH,
          alive: true,
          shielded: false,
          aim: 0,
          hat: 0,
          lastSeenTick: 0,
        };
        this.views.set(record.slot, view);
        this.hud.log(`Player ${record.slot + 1} connected`);
      }
      view.track.push(serverTime, record.x, record.y);
      view.health = record.health;
      view.alive = record.alive;
      view.shielded = record.shielded;
      view.aim = record.aim;
      view.hat = record.hat;
      view.lastSeenTick = snapshot.tick;
    }

    for (const [slot, view] of this.views) {
      if (view.lastSeenTick === snapshot.tick) continue;
      this.renderer.removePlayer(view.sprite);
      this.views.delete(slot);
      this.hud.log(`Player ${slot + 1} disconnected`);
    }
  }

  draw(renderTime: number, animationSeconds: number, local: LocalPlayerPose) {
    for (const [slot, view] of this.views) {
      const { sprite, track, hat, health, alive, shielded } = view;
      if (slot === local.slot) {
        sprite.update(
          local.x,
          local.y,
          local.facingLeft,
          local.moving,
          hat,
          health,
          alive,
          shielded,
          animationSeconds
        );
        continue;
      }

      const lastX = track.x;
      const lastY = track.y;
      track.sample(renderTime);
      const moving = Math.abs(track.x - lastX) + Math.abs(track.y - lastY) > MOVING_THRESHOLD;
      const facingLeft = Math.abs(decodeAim(view.aim)) > Math.PI / 2;
      sprite.update(
        track.x,
        track.y,
        facingLeft,
        moving,
        hat,
        health,
        alive,
        shielded,
        animationSeconds
      );
    }
  }
}
