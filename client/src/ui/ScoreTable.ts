import type { GameScore } from '@troubleshooter/shared';
import { pixelTextCanvas } from './pixelText';

// ponytail: only the best rows fit on screen during the game over pause. Page or scroll the
// table if every game ever played has to be readable.
const SHOWN_ROWS = 10;
const HEADER_COLOR = '#ffd54a';
const ROW_COLOR = '#f2f2f2';
const PIXEL_SIZE = 3;

/** The best games played on the server, shown under the game over banner. */
export class ScoreTable {
  private readonly table = document.getElementById('scoreboard')!;

  show(scores: GameScore[]) {
    const cells = [
      pixelTextCanvas('WAVE', HEADER_COLOR, PIXEL_SIZE),
      pixelTextCanvas('PLAYERS', HEADER_COLOR, PIXEL_SIZE),
    ];
    for (const { wave, names } of scores.slice(0, SHOWN_ROWS)) {
      cells.push(
        pixelTextCanvas(`${wave}`, ROW_COLOR, PIXEL_SIZE),
        pixelTextCanvas(names.join(', '), ROW_COLOR, PIXEL_SIZE)
      );
    }
    if (scores.length === 0) cells.push(pixelTextCanvas('NO SCORES', ROW_COLOR, PIXEL_SIZE));

    this.table.replaceChildren(...cells);
    this.table.hidden = false;
  }

  hide() {
    this.table.hidden = true;
  }
}
