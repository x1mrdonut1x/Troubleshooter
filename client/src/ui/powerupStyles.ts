import { Powerup } from '@troubleshooter/shared';

interface PowerupStyle {
  name: string;
  color: string;
}

const styles: Record<Powerup, PowerupStyle> = {
  [Powerup.FireRate]: { name: 'Fire rate', color: '#ffb347' },
  [Powerup.Damage]: { name: 'Damage', color: '#ff5d5d' },
  [Powerup.Blast]: { name: 'Blast', color: '#c084fc' },
  [Powerup.Speed]: { name: 'Speed', color: '#5eead4' },
  [Powerup.Projectiles]: { name: 'Projectiles', color: '#48cf94' },
};

/** How each powerup looks, on the ground and in the list of what the player has. Indexed by `Powerup`. */
export const POWERUP_STYLES: readonly PowerupStyle[] = Object.values(styles);
