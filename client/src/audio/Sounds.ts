import { levelOf } from '@troubleshooter/shared';

/**
 * One tone of an effect: an oscillator gliding from one frequency to another, or for `noise` a
 * burst of noise through a band filter at `from`. Times are in seconds from the effect's start.
 */
interface Tone {
  wave: OscillatorType | 'noise';
  from: number;
  to?: number;
  start?: number;
  duration: number;
  volume: number;
}

interface Effect {
  tones: Tone[];
  /** An effect asked for again sooner than this is skipped, so a burst of hits stays one sound. */
  minIntervalMs?: number;
}

const arpeggio = (
  wave: OscillatorType,
  frequencies: number[],
  step: number,
  duration: number,
  volume: number
): Tone[] =>
  frequencies.map((from, index) => ({ wave, from, start: index * step, duration, volume }));

const EFFECTS = {
  shoot: { tones: [{ wave: 'square', from: 900, to: 300, duration: 0.07, volume: 0.04 }] },
  hit: {
    tones: [{ wave: 'noise', from: 3000, duration: 0.05, volume: 0.08 }],
    minIntervalMs: 40,
  },
  kill: {
    tones: [
      { wave: 'noise', from: 1200, duration: 0.18, volume: 0.12 },
      { wave: 'square', from: 320, to: 60, duration: 0.15, volume: 0.05 },
    ],
    minIntervalMs: 50,
  },
  hurt: {
    tones: [{ wave: 'sawtooth', from: 260, to: 90, duration: 0.18, volume: 0.08 }],
    minIntervalMs: 120,
  },
  death: { tones: [{ wave: 'square', from: 440, to: 55, duration: 0.7, volume: 0.08 }] },
  gameOver: { tones: arpeggio('square', [392, 330, 262, 196], 0.18, 0.2, 0.07) },
  powerup: { tones: arpeggio('square', [523, 659, 784, 1047], 0.06, 0.08, 0.05) },
  heart: { tones: arpeggio('triangle', [523, 784], 0.08, 0.12, 0.12) },
  orb: {
    tones: [{ wave: 'triangle', from: 1320, to: 1760, duration: 0.05, volume: 0.05 }],
    minIntervalMs: 40,
  },
  levelUp: { tones: arpeggio('square', [392, 523, 659, 784, 1047], 0.07, 0.1, 0.05) },
  wave: { tones: arpeggio('square', [196, 262], 0.2, 0.3, 0.06) },
} satisfies Record<string, Effect>;

export type SoundEffect = keyof typeof EFFECTS;

const MUTED_STORAGE_KEY = 'muted';

/**
 * Short 8-bit effects made up on the spot with the Web Audio API, so there are no sound files.
 * Browsers keep audio silent until the page gets a click or a key, so it starts on the first one.
 * Whether the player muted them is kept in the browser, for the next visit.
 */
export class Sounds {
  muted = localStorage.getItem(MUTED_STORAGE_KEY) === 'true';
  private readonly context = new AudioContext();
  private readonly noise: AudioBuffer;
  private readonly lastPlayed = new Map<SoundEffect, number>();

  constructor() {
    const { context } = this;
    this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

    const unlock = () => void context.resume();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
  }

  /** Turns the sounds off, or back on. Returns whether they are muted now. */
  toggleMuted(): boolean {
    this.muted = !this.muted;
    localStorage.setItem(MUTED_STORAGE_KEY, String(this.muted));
    return this.muted;
  }

  play(name: SoundEffect) {
    const { context } = this;
    if (this.muted || context.state !== 'running') return;

    const effect: Effect = EFFECTS[name];
    const now = performance.now();
    const last = this.lastPlayed.get(name) ?? -Infinity;
    if (effect.minIntervalMs && now - last < effect.minIntervalMs) return;
    this.lastPlayed.set(name, now);

    for (const tone of effect.tones) this.playTone(tone, context.currentTime + (tone.start ?? 0));
  }

  private playTone({ wave, from, to, duration, volume }: Tone, start: number) {
    const { context } = this;
    const end = start + duration;
    const gain = context.createGain();
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    gain.connect(context.destination);

    let source: AudioScheduledSourceNode;
    if (wave === 'noise') {
      const noise = context.createBufferSource();
      noise.buffer = this.noise;
      const filter = context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = from;
      noise.connect(filter).connect(gain);
      source = noise;
    } else {
      const oscillator = context.createOscillator();
      oscillator.type = wave;
      oscillator.frequency.setValueAtTime(from, start);
      if (to) oscillator.frequency.exponentialRampToValueAtTime(to, end);
      oscillator.connect(gain);
      source = oscillator;
    }
    source.start(start);
    source.stop(end);
  }
}

/** What the sounds of the player's own progress are told about it with every snapshot. */
export interface ProgressState {
  alive: boolean;
  health: number;
  xp: number;
  powerups: Uint8Array;
  wave: number;
  gameOver: boolean;
}

interface ProgressMemory {
  alive: boolean;
  health: number;
  xp: number;
  level: number;
  powerupLevels: number;
  wave: number;
  gameOver: boolean;
}

/**
 * Plays a sound when the player's state moves on between snapshots: a pickup, a level, a death,
 * a new wave. What the first snapshot of a connection shows is taken as it is, without sounds.
 */
export class ProgressSounds {
  private last: ProgressMemory | undefined;

  constructor(private readonly sounds: Sounds) {}

  forget() {
    this.last = undefined;
  }

  update(state: ProgressState) {
    const now: ProgressMemory = {
      alive: state.alive,
      health: state.health,
      xp: state.xp,
      level: levelOf(state.xp).level,
      powerupLevels: state.powerups.reduce((sum, level) => sum + level, 0),
      wave: state.wave,
      gameOver: state.gameOver,
    };
    const { last, sounds } = this;
    this.last = now;
    if (!last) return;

    if (now.gameOver && !last.gameOver) sounds.play('gameOver');
    else if (!now.alive && last.alive) sounds.play('death');
    if (now.wave > last.wave) sounds.play('wave');
    if (now.alive && last.alive && now.health > last.health) sounds.play('heart');
    if (now.powerupLevels > last.powerupLevels) sounds.play('powerup');
    if (now.level > last.level) sounds.play('levelUp');
    else if (now.xp > last.xp) sounds.play('orb');
  }
}
