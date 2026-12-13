import { HEART_PICKUP } from '@troubleshooter/shared';
import iconsUrl from '../assets/icons/Icons.png';
import pickupsUrl from '../assets/icons/Pickups.png';

/** A sprite sheet of one row of square cells, a picture centred in each. */
export interface Sheet {
  url: string;
  cellSize: number;
  cells: number;
}

export const ICONS: Sheet = { url: iconsUrl, cellSize: 18, cells: 8 };
/** One cell per pickup type: the powerups in `Powerup` order, then the heart. */
export const PICKUPS: Sheet = { url: pickupsUrl, cellSize: 36, cells: HEART_PICKUP + 1 };

/** The cell of the icon sheet with the heart shown beside the player's health. */
export const HEART_ICON = 1;

/** An element that shows one cell of a sheet, each of its pixels `pixelSize` screen pixels wide. */
export function sheetElement(sheet: Sheet, cell: number, pixelSize: number): HTMLElement {
  const element = document.createElement('span');
  const size = sheet.cellSize * pixelSize;
  Object.assign(element.style, {
    display: 'inline-block',
    width: `${size}px`,
    height: `${size}px`,
    background: `url(${sheet.url}) ${-cell * size}px 0 / ${sheet.cells * size}px ${size}px`,
    imageRendering: 'pixelated',
  });
  return element;
}
