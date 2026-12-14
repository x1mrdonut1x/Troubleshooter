import { EnemyKind } from '@troubleshooter/shared';
import type { EnemyLook } from './EnemyLook';
import { MonkeyLook } from './MonkeyLook';
import { MonsterLook } from './MonsterLook';
import { SlimeLook } from './SlimeLook';

export type { EnemyLook } from './EnemyLook';

export async function loadEnemyLooks(): Promise<Record<EnemyKind, EnemyLook>> {
  const [monster, slime, monkey] = await Promise.all([
    MonsterLook.load(),
    SlimeLook.load(),
    MonkeyLook.load(),
  ]);
  return { [EnemyKind.Monster]: monster, [EnemyKind.Slime]: slime, [EnemyKind.Monkey]: monkey };
}
