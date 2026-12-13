import type { GameScore } from '@troubleshooter/shared';

/** The games recorded by the server at `httpUrl`, best first. */
export async function fetchScores(httpUrl: string): Promise<GameScore[]> {
  const response = await fetch(`${httpUrl.replace(/\/+$/, '')}/scores`);
  if (!response.ok) throw new Error(`Scores request failed with ${response.status}`);
  return response.json();
}
