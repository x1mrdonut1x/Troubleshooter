import {
  BUILD_CELL_SIZE,
  BUILD_COLUMNS,
  BUILD_ROWS,
  MAX_PLAYERS,
  TICK_RATE,
  clamp,
  type WallGrid,
} from '@troubleshooter/shared';
import type { Buildings } from './Buildings';
import type { Players } from './Players';

// An enemy is wider than a cell of the build grid but fits into two by two of them, so the
// routes run along the corners where four cells meet. The corners on the edge of the map are
// left out, nobody's centre gets that close to it.
const COLUMNS = BUILD_COLUMNS + 1;
const ROWS = BUILD_ROWS + 1;
const CORNERS = COLUMNS * ROWS;

const STRAIGHT_COST = 10;
const DIAGONAL_COST = 14;
// A corner with a wall at it counts as this many steps longer. Enemies walk around walls while
// the detour is shorter than that, and break through where it is longer or where there is no
// way around at all.
const WALL_DETOUR_STEPS = 20;
const WALL_COST = STRAIGHT_COST * WALL_DETOUR_STEPS;
const UNREACHED = 0xffffffff;
const NEIGHBOUR_COLUMNS = [1, -1, 0, 0, 1, 1, -1, -1];
const NEIGHBOUR_ROWS = [0, 0, 1, -1, 1, -1, 1, -1];
const STRAIGHT_NEIGHBOURS = 4;
// No corner is farther from a player than a walk straight across the map through nothing but
// walls, and a corner on the list was reached in one more step from a corner that close.
const MAX_ROUTE_COST = (COLUMNS + ROWS) * (STRAIGHT_COST + WALL_COST);
const MAX_LISTED_COST = MAX_ROUTE_COST + STRAIGHT_COST + WALL_COST;
// A corner is listed once for each neighbour that improves it, and once as a start.
const MAX_LISTED = CORNERS * NEIGHBOUR_COLUMNS.length + MAX_PLAYERS;
const NONE = -1;
// Routes that are a moment old do little harm: an enemy walks a few pixels toward where a player
// just was, or into a wall that was just built. Planning them takes a good part of a tick's work.
const PLAN_INTERVAL_TICKS = TICK_RATE / 5;

const columnAt = (x: number) => clamp(Math.round(x / BUILD_CELL_SIZE), 1, COLUMNS - 2);
const rowAt = (y: number) => clamp(Math.round(y / BUILD_CELL_SIZE), 1, ROWS - 2);
const cornerAt = (x: number, y: number) => rowAt(y) * COLUMNS + columnAt(x);

/**
 * Routes for all enemies at once: for every corner of the build grid the neighbouring corner
 * that lies on the cheapest way to a living player. Finding a path per enemy would not fit a
 * tick with a thousand of them, this is one search over the grid however many there are, and it
 * only runs again when a wall appears or disappears or a player gets nearer to another corner.
 */
export class FlowField {
  /** The column and row of the corner an enemy heads for, as of the last `aim`. */
  aimColumn = 0;
  aimRow = 0;

  // Where an enemy at each corner goes next. The corner a player stands at points at itself.
  private readonly next = new Uint16Array(CORNERS);
  private readonly cost = new Uint32Array(CORNERS);
  private readonly isWalled = new Uint8Array(CORNERS);
  // The corners still to visit, as one linked list for every cost a corner can have. Costs are
  // small whole numbers, so going through the lists in order visits the cheapest corner first
  // without the sorting a heap would do.
  private readonly firstListed = new Int32Array(MAX_LISTED_COST + 1);
  private readonly listedCorner = new Uint16Array(MAX_LISTED);
  private readonly listedNext = new Int32Array(MAX_LISTED);
  private listedCount = 0;

  private plannedLayout = NONE;
  private readonly plannedTargets = new Int32Array(MAX_PLAYERS).fill(NONE);
  private ticksSincePlan = PLAN_INTERVAL_TICKS;

  /** Brings the routes up to date. Without walls nobody asks for a route, so nothing is planned. */
  update(players: Players, buildings: Buildings) {
    if (++this.ticksSincePlan < PLAN_INTERVAL_TICKS || buildings.count === 0) return;

    let stale = this.plannedLayout !== buildings.layoutVersion;
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      const player = players.slots[slot];
      const target = player?.alive ? cornerAt(player.x, player.y) : NONE;
      if (target !== this.plannedTargets[slot]) {
        this.plannedTargets[slot] = target;
        stale = true;
      }
    }
    if (!stale) return;

    this.plannedLayout = buildings.layoutVersion;
    this.ticksSincePlan = 0;
    this.plan(buildings.health);
  }

  /** Sets `aimColumn` and `aimRow` to the corner an enemy standing at the given point heads for next. */
  aim(x: number, y: number) {
    const next = this.next[cornerAt(x, y)];
    this.aimColumn = next % COLUMNS;
    this.aimRow = (next - this.aimColumn) / COLUMNS;
  }

  /** Dijkstra's search outward from the players, so every corner learns its way back to the nearest one. */
  plan(walls: WallGrid) {
    const { cost, next, isWalled, firstListed, listedCorner, listedNext } = this;
    cost.fill(UNREACHED);
    firstListed.fill(NONE);
    this.listedCount = 0;
    this.findWalledCorners(walls);

    let unvisited = 0;
    for (const target of this.plannedTargets) {
      if (target === NONE || cost[target] === 0) continue;
      next[target] = target;
      this.list(target, 0);
      unvisited++;
    }

    for (let cornerCost = 0; unvisited > 0; cornerCost++) {
      for (let listed = firstListed[cornerCost]; listed !== NONE; listed = listedNext[listed]) {
        unvisited--;
        const corner = listedCorner[listed];
        // Listed again at a lower cost since, and visited then.
        if (cost[corner] !== cornerCost) continue;

        const column = corner % COLUMNS;
        const row = (corner - column) / COLUMNS;
        // An enemy coming from a neighbour has to get to this corner, through its walls if it has any.
        const entryCost = isWalled[corner] ? WALL_COST : 0;

        for (let k = 0; k < NEIGHBOUR_COLUMNS.length; k++) {
          const neighbourColumn = column + NEIGHBOUR_COLUMNS[k];
          const neighbourRow = row + NEIGHBOUR_ROWS[k];
          if (
            neighbourColumn < 1 ||
            neighbourColumn > COLUMNS - 2 ||
            neighbourRow < 1 ||
            neighbourRow > ROWS - 2
          ) {
            continue;
          }

          const neighbour = neighbourRow * COLUMNS + neighbourColumn;
          const diagonal = k >= STRAIGHT_NEIGHBOURS;
          // Nobody squeezes diagonally past a wall, and walls are broken head on.
          if (
            diagonal &&
            (isWalled[corner] ||
              isWalled[neighbour] ||
              isWalled[row * COLUMNS + neighbourColumn] ||
              isWalled[neighbourRow * COLUMNS + column])
          ) {
            continue;
          }

          const neighbourCost = cornerCost + entryCost + (diagonal ? DIAGONAL_COST : STRAIGHT_COST);
          if (neighbourCost < cost[neighbour]) {
            next[neighbour] = corner;
            this.list(neighbour, neighbourCost);
            unvisited++;
          }
        }
      }
    }
  }

  /** An enemy cannot stand at a corner while any of the four cells that meet there holds a wall. */
  private findWalledCorners(walls: WallGrid) {
    const { isWalled } = this;
    isWalled.fill(0);

    for (let row = 0; row < BUILD_ROWS; row++) {
      for (let column = 0; column < BUILD_COLUMNS; column++) {
        if (walls[row * BUILD_COLUMNS + column] === 0) continue;

        const corner = row * COLUMNS + column;
        isWalled[corner] = 1;
        isWalled[corner + 1] = 1;
        isWalled[corner + COLUMNS] = 1;
        isWalled[corner + COLUMNS + 1] = 1;
      }
    }
  }

  private list(corner: number, cornerCost: number) {
    const listed = this.listedCount++;
    this.cost[corner] = cornerCost;
    this.listedCorner[listed] = corner;
    this.listedNext[listed] = this.firstListed[cornerCost];
    this.firstListed[cornerCost] = listed;
  }
}
