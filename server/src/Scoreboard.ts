import type { GameScore } from '@troubleshooter/shared';

// ponytail: kept in memory, so a server restart forgets every game. Move to a database when the
// scores have to last.
/** Every game played on this server, shared by all its rooms. */
export class Scoreboard {
  private readonly scores: GameScore[] = [];

  record(score: GameScore) {
    this.scores.push(score);
  }

  /** The best wave first, and the newest game first among equal waves. */
  get best(): GameScore[] {
    return this.scores
      .map((score, order) => ({ score, order }))
      .sort((a, b) => b.score.wave - a.score.wave || b.order - a.order)
      .map(({ score }) => score);
  }
}
