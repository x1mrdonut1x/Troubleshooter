import { EnemyKind } from '@troubleshooter/shared';
import type { EnemyLook } from './EnemyLook';
import { MonsterLook } from './MonsterLook';
import { SlimeLook } from './SlimeLook';

export type { EnemyLook } from './EnemyLook';

export async function loadEnemyLooks(): Promise<Record<EnemyKind, EnemyLook>> {
  const [monster, slime] = await Promise.all([MonsterLook.load(), SlimeLook.load()]);
  return { [EnemyKind.Monster]: monster, [EnemyKind.Slime]: slime };
}
