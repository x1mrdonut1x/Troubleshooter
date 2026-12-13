import { Powerup } from '@troubleshooter/shared';

interface PowerupStyle {
  name: string;
  letter: string;
  color: string;
}

const styles: Record<Powerup, PowerupStyle> = {
  [Powerup.FireRate]: { name: 'Fire rate', letter: 'F', color: '#ffb347' },
  [Powerup.Damage]: { name: 'Damage', letter: 'D', color: '#ff5d5d' },
  [Powerup.Blast]: { name: 'Blast', letter: 'B', color: '#c084fc' },
  [Powerup.Speed]: { name: 'Speed', letter: 'S', color: '#5eead4' },
};

/** How each powerup looks, on the ground and in the list of what the player has. Indexed by `Powerup`. */
export const POWERUP_STYLES: readonly PowerupStyle[] = Object.values(styles);
