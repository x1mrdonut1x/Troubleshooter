import { EnemyKind } from '@troubleshooter/shared';
import type { EnemyType } from './EnemyType';
import { Monkey } from './Monkey';
import { Monster } from './Monster';
import { Slime } from './Slime';

export type { EnemyAttack, EnemyType } from './EnemyType';

/** One of each kind. They hold no state of their own, so every enemy of a kind shares it. */
export const ENEMY_TYPES: Record<EnemyKind, EnemyType> = {
  [EnemyKind.Monster]: new Monster(),
  [EnemyKind.Slime]: new Slime(),
  [EnemyKind.Monkey]: new Monkey(),
};
