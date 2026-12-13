import {
  BUILD_COLUMNS,
  BUILD_ROWS,
  Button,
  EnemyHistory,
  EventWriter,
  MAP_HEIGHT,
  MAP_WIDTH,
  MAX_ENEMIES,
  MAX_PLAYERS,
  SNAPSHOT_EVERY_TICKS,
  SnapshotWriter,
  TICK_MS,
  TICK_RATE,
  encodeAim,
  encodeWallChanges,
  type EnemyKind,
} from '@troubleshooter/shared';
import { World } from './World';

// Worst case the game is designed for: a full room and a full horde, everybody shooting.
const TICKS = 1800;
const ROUTE_PLANS = 200;
const SNAPSHOTS_PER_SECOND = TICK_RATE / SNAPSHOT_EVERY_TICKS;
// Acknowledgements trail by two snapshots, as on a connection with a 100 ms round trip.
const ACK_DELAY_TICKS = 2 * SNAPSHOT_EVERY_TICKS;

// Square rings of wall around the middle of the map. The inner ones have a gate in the middle
// of every side, which the players walk out through and the enemies between the rings find their
// way in through. The outermost has none, so the enemies outside it have to break in.
const RING_RADII = [12, 24, 36, 48];
const GATE_HALF_WIDTH = 4;

function buildRings(world: World) {
  const centerColumn = BUILD_COLUMNS / 2;
  const centerRow = BUILD_ROWS / 2;

  for (const radius of RING_RADII) {
    for (let offset = -radius; offset < radius; offset++) {
      const inGate = offset >= -GATE_HALF_WIDTH && offset < GATE_HALF_WIDTH;
      if (inGate && radius !== RING_RADII.at(-1)) continue;

      for (const [column, row] of [
        [centerColumn + offset, centerRow - radius],
        [centerColumn + offset, centerRow + radius - 1],
        [centerColumn - radius, centerRow + offset],
        [centerColumn + radius - 1, centerRow + offset],
      ]) {
        world.buildings.add(row * BUILD_COLUMNS + column);
      }
    }
  }
}

function measure(title: string, build: (world: World) => void) {
  const events = new EventWriter();
  const world = new World(events);
  const snapshot = new SnapshotWriter();
  const histories = Array.from({ length: MAX_PLAYERS }, () => new EnemyHistory());

  for (let slot = 0; slot < MAX_PLAYERS; slot++) world.players.add(slot);
  build(world);
  const wallsBuilt = world.buildings.count;
  world.buildings.forgetChanges();

  const durations = new Float64Array(TICKS);
  let snapshotBytes = 0;
  let snapshots = 0;
  let wallChangeBytes = 0;

  for (let tick = 0; tick < TICKS; tick++) {
    while (world.enemies.count < MAX_ENEMIES) {
      world.enemies.spawn(Math.random() * MAP_WIDTH, Math.random() * MAP_HEIGHT);
    }

    const start = performance.now();
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      const aim = encodeAim(((tick / 30 + slot) % 6.28) - 3.14);
      world.applyInput(slot, { seq: tick + 1, buttons: Button.Shoot | (1 << slot), aim });
    }
    world.step();

    if (world.tick % SNAPSHOT_EVERY_TICKS === 0) {
      const { buildings, enemies, players } = world;
      if (buildings.changedCount > 0) {
        wallChangeBytes += encodeWallChanges(
          buildings.health,
          buildings.changedCells,
          buildings.changedCount
        ).length;
        buildings.forgetChanges();
      }

      for (let slot = 0; slot < MAX_PLAYERS; slot++) {
        snapshot.begin(
          world.tick,
          tick,
          players.slots[slot]!,
          world.waves.wave,
          0,
          world.waves.ticksUntilNextWave,
          players.slots
        );
        for (let i = 0; i < enemies.count; i++) {
          snapshot.addEnemy(
            enemies.id[i],
            enemies.x[i],
            enemies.y[i],
            enemies.health[i] / enemies.maxHealth[i],
            enemies.kind[i] as EnemyKind
          );
        }
        const ackedTick = Math.max(0, world.tick - ACK_DELAY_TICKS);
        snapshotBytes += snapshot.finish(histories[slot], ackedTick, events).length;
        snapshots++;
      }
      events.clear();
    }
    durations[tick] = performance.now() - start;
  }

  durations.sort();
  const mean = durations.reduce((sum, value) => sum + value, 0) / TICKS;
  const percentile = (p: number) => durations[Math.floor((TICKS - 1) * p)];
  const bytesPerSnapshot = snapshotBytes / snapshots;

  console.log(`${title}: ${MAX_PLAYERS} players, ${MAX_ENEMIES} enemies, ${TICKS} ticks`);
  console.log(
    `  tick ms: mean ${mean.toFixed(3)}, p99 ${percentile(0.99).toFixed(3)}, max ${percentile(1).toFixed(3)} (budget ${TICK_MS.toFixed(2)})`
  );
  console.log(
    `  snapshot of the whole horde: ${bytesPerSnapshot.toFixed(0)} bytes, ${((bytesPerSnapshot * SNAPSHOTS_PER_SECOND) / 1024).toFixed(1)} KiB/s per client`
  );
  if (wallsBuilt === 0) return;

  // Only a tick in which the routes went stale plans them, and this is what it pays on top.
  const planStart = performance.now();
  for (let i = 0; i < ROUTE_PLANS; i++) world.routes.plan(world.buildings.health);
  const planMs = (performance.now() - planStart) / ROUTE_PLANS;

  console.log(
    `  walls: ${wallsBuilt} built, ${world.buildings.count} left, changes cost ${(wallChangeBytes / (TICKS / TICK_RATE)).toFixed(0)} bytes/s per client`
  );
  console.log(`  planning the routes once: ${planMs.toFixed(3)} ms`);
}

measure('open field', () => undefined);
measure('walled in', buildRings);
