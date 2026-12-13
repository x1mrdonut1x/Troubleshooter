import { Button } from '@troubleshooter/shared';

type Axis = 'horizontal' | 'vertical';

// Bits of `buttons` in a pointer event. Unlike the event's type they also tell when one button
// is pressed or released while the other is held.
const PRIMARY_BUTTON = 1;
const SECONDARY_BUTTON = 2;

const KEY_BINDINGS: Record<string, { axis: Axis; direction: number }> = {
  KeyW: { axis: 'vertical', direction: -1 },
  ArrowUp: { axis: 'vertical', direction: -1 },
  KeyS: { axis: 'vertical', direction: 1 },
  ArrowDown: { axis: 'vertical', direction: 1 },
  KeyA: { axis: 'horizontal', direction: -1 },
  ArrowLeft: { axis: 'horizontal', direction: -1 },
  KeyD: { axis: 'horizontal', direction: 1 },
  ArrowRight: { axis: 'horizontal', direction: 1 },
};

/**
 * Keyboard and pointer state. When opposite keys are held, the one pressed last wins. The primary
 * button shoots. Holding the secondary one aims a wall instead: a click of the primary one then
 * places it, and holding that click keeps placing walls where the pointer goes.
 */
export class Input {
  pointerX = 0;
  pointerY = 0;
  aimingWall = false;

  private horizontal = 0;
  private vertical = 0;
  private primaryHeld = false;
  private wallPlaced = false;
  private readonly heldKeys = new Set<string>();

  constructor(pointerTarget: HTMLElement) {
    window.addEventListener('keydown', event => {
      const binding = KEY_BINDINGS[event.code];
      if (!binding || event.repeat) return;

      this.heldKeys.add(event.code);
      this[binding.axis] = binding.direction;
    });

    window.addEventListener('keyup', event => {
      const binding = KEY_BINDINGS[event.code];
      if (!binding) return;

      this.heldKeys.delete(event.code);
      this[binding.axis] = this.heldDirection(binding.axis, this[binding.axis]);
    });

    window.addEventListener('blur', () => {
      this.heldKeys.clear();
      this.horizontal = 0;
      this.vertical = 0;
      this.primaryHeld = false;
      this.aimingWall = false;
    });

    pointerTarget.addEventListener('pointerdown', event => this.trackPointer(event));
    window.addEventListener('pointermove', event => this.trackPointer(event));
    window.addEventListener('pointerup', event => this.trackPointer(event));
  }

  get buttons(): number {
    return (
      (this.vertical < 0 ? Button.Up : 0) |
      (this.vertical > 0 ? Button.Down : 0) |
      (this.horizontal < 0 ? Button.Left : 0) |
      (this.horizontal > 0 ? Button.Right : 0) |
      (this.primaryHeld && !this.aimingWall ? Button.Shoot : 0)
    );
  }

  /** Whether the click that places walls is still held down. */
  get holdingWallClick(): boolean {
    return this.aimingWall && this.primaryHeld;
  }

  /** Whether the player clicked to place the wall it is aiming since the last call. */
  takePlacedWall(): boolean {
    const placed = this.wallPlaced;
    this.wallPlaced = false;
    return placed;
  }

  private trackPointer(event: PointerEvent) {
    this.pointerX = event.clientX;
    this.pointerY = event.clientY;
    const primaryHeld = (event.buttons & PRIMARY_BUTTON) !== 0;
    this.aimingWall = (event.buttons & SECONDARY_BUTTON) !== 0;
    if (this.aimingWall && primaryHeld && !this.primaryHeld) this.wallPlaced = true;
    this.primaryHeld = primaryHeld;
  }

  private heldDirection(axis: Axis, preferred: number): number {
    let fallback = 0;
    for (const code of this.heldKeys) {
      const binding = KEY_BINDINGS[code];
      if (binding.axis !== axis) continue;
      if (binding.direction === preferred) return preferred;
      fallback = binding.direction;
    }
    return fallback;
  }
}
