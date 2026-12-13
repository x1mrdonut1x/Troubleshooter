import {
  createPowerupLevels,
  stepPlayer,
  type PlayerInput,
  type PlayerState,
  type Snapshot,
  type WallGrid,
} from '@troubleshooter/shared';

const MAX_PENDING_INPUTS = 120;
const TELEPORT_DISTANCE = 100;
const ROUND_TRIP_SMOOTHING = 0.1;

/**
 * The player this client controls. It is predicted: every input is applied immediately and
 * replayed on top of each authoritative state the server sends back.
 */
export class LocalPlayer {
  readonly state: PlayerState = {
    x: 0,
    y: 0,
    fireCooldown: 0,
    shotSequence: 0,
    alive: false,
    powerups: createPowerupLevels(),
  };
  roundTripMs = 0;
  isMoving = false;

  /** The inputs the server has not acknowledged yet, oldest first. */
  readonly pendingInputs: PlayerInput[] = [];

  private previousX = 0;
  private previousY = 0;
  private readonly pendingSentAt: number[] = [];
  private nextSeq = 1;

  /** Drops the inputs still in flight, a new connection will never acknowledge them. */
  forgetPendingInputs() {
    this.pendingInputs.length = 0;
    this.pendingSentAt.length = 0;
  }

  /** Advances one tick by a new input, added to `pendingInputs`. Returns whether it fired a shot. */
  predict(buttons: number, aim: number, now: number, walls: WallGrid): boolean {
    const { state } = this;
    this.previousX = state.x;
    this.previousY = state.y;

    const input: PlayerInput = { seq: this.nextSeq++, buttons, aim };
    const fired = stepPlayer(state, input, walls);
    this.isMoving = state.x !== this.previousX || state.y !== this.previousY;

    this.pendingInputs.push(input);
    this.pendingSentAt.push(now);
    if (this.pendingInputs.length > MAX_PENDING_INPUTS) {
      this.pendingInputs.shift();
      this.pendingSentAt.shift();
    }
    return fired;
  }

  /** Rewinds to the server's state and replays every input the server has not processed yet. */
  reconcile(snapshot: Snapshot, alive: boolean, now: number, walls: WallGrid) {
    while (this.pendingInputs.length > 0 && this.pendingInputs[0].seq <= snapshot.ackSeq) {
      this.pendingInputs.shift();
      const roundTrip = now - this.pendingSentAt.shift()!;
      this.roundTripMs += (roundTrip - this.roundTripMs) * ROUND_TRIP_SMOOTHING;
    }

    const { state } = this;
    const predictedX = state.x;
    const predictedY = state.y;

    state.x = snapshot.selfX;
    state.y = snapshot.selfY;
    state.fireCooldown = snapshot.selfFireCooldown;
    state.shotSequence = snapshot.selfShotSequence;
    state.powerups.set(snapshot.selfPowerups);
    state.alive = alive;
    for (const input of this.pendingInputs) stepPlayer(state, input, walls);

    // A correction this large is a respawn or a fresh connection, gliding there would look wrong.
    if (Math.hypot(state.x - predictedX, state.y - predictedY) > TELEPORT_DISTANCE) {
      this.previousX = state.x;
      this.previousY = state.y;
    }
  }

  /** Position between the previous and the current tick, `blend` being how far into the tick the frame is. */
  renderX(blend: number) {
    return this.previousX + (this.state.x - this.previousX) * blend;
  }

  renderY(blend: number) {
    return this.previousY + (this.state.y - this.previousY) * blend;
  }
}
