import { LobbyState, type LobbyPlayer } from '@troubleshooter/shared';
import { pixelTextCanvas } from './pixelText';

const TEXT_COLOR = '#f2f2f2';
const NOT_READY_COLOR = '#8a8d99';
const PLAYING_COLOR = '#ffd54a';
const TEXT_PIXEL_SIZE = 4;
const NAME_PIXEL_SIZE = 3;
const PORTRAIT_ZOOM = 2;

/**
 * The waiting room: every player in the room under its name and above whether it is playing or, while it waits,
 * whether it is ready. This client's own player is made ready with a click.
 */
export class Lobby {
  private readonly element = document.getElementById('lobby')!;
  private shown = '';

  constructor(private readonly portrait: (slot: number, hat: number) => HTMLCanvasElement) {}

  /** The server repeats the lobby while nothing changes, a repeat leaves the page as it is. */
  show(players: readonly LobbyPlayer[], selfSlot: number, onReady: () => void) {
    const shown = JSON.stringify([players, selfSlot]);
    if (shown === this.shown && !this.element.hidden) return;

    this.shown = shown;
    this.element.replaceChildren(
      ...players.map(player => {
        const picture = this.portrait(player.slot, player.hat);
        picture.style.width = `${picture.width * PORTRAIT_ZOOM}px`;
        picture.className = 'portrait';
        const card = document.createElement('div');
        card.className = 'lobby-player';
        card.append(
          pixelTextCanvas(player.name, TEXT_COLOR, NAME_PIXEL_SIZE),
          picture,
          this.status(player, player.slot === selfSlot, onReady)
        );
        return card;
      })
    );
    this.element.hidden = false;
  }

  hide() {
    this.element.hidden = true;
  }

  private status(player: LobbyPlayer, isSelf: boolean, onReady: () => void): HTMLElement {
    if (player.state === LobbyState.Playing) {
      return pixelTextCanvas('PLAYING', PLAYING_COLOR, TEXT_PIXEL_SIZE);
    }

    const ready = player.state === LobbyState.Ready;
    const clickable = isSelf && !ready;
    const badge = document.createElement(clickable ? 'button' : 'div');
    badge.className = ready ? 'ready-badge is-ready' : 'ready-badge';
    badge.append(pixelTextCanvas('READY', ready ? TEXT_COLOR : NOT_READY_COLOR, TEXT_PIXEL_SIZE));
    if (clickable) {
      badge.ariaLabel = 'Ready';
      badge.addEventListener('click', onReady);
    }
    return badge;
  }
}
