import { LobbyState, type LobbyPlayer } from '@troubleshooter/shared';
import { pixelTextCanvas } from './pixelText';

const TEXT_COLOR = '#f2f2f2';
const READY_COLOR = '#4ade80';
const PLAYING_COLOR = '#ffd54a';
const TEXT_PIXEL_SIZE = 4;
const PORTRAIT_ZOOM = 2;

/**
 * The waiting room: every player in the room above whether it is ready or playing, and a ready
 * button under this client's own player while it waits.
 */
export class Lobby {
  private readonly element = document.getElementById('lobby')!;

  constructor(private readonly portrait: (slot: number, hat: number) => HTMLCanvasElement) {}

  show(players: readonly LobbyPlayer[], selfSlot: number, onReady: () => void) {
    this.element.replaceChildren(
      ...players.map(player => {
        const picture = this.portrait(player.slot, player.hat);
        picture.style.width = `${picture.width * PORTRAIT_ZOOM}px`;
        const card = document.createElement('div');
        card.className = 'lobby-player';
        card.append(picture, this.status(player, player.slot === selfSlot, onReady));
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
    if (player.state === LobbyState.Ready) {
      return pixelTextCanvas('READY', READY_COLOR, TEXT_PIXEL_SIZE);
    }
    if (!isSelf) return document.createElement('div');

    const button = document.createElement('button');
    button.className = 'pixel-button';
    button.ariaLabel = 'Ready';
    button.append(pixelTextCanvas('READY', TEXT_COLOR, TEXT_PIXEL_SIZE));
    button.addEventListener('click', () => {
      button.disabled = true;
      onReady();
    });
    return button;
  }
}
