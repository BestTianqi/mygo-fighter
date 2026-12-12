import type { Match } from "../../../../game/engine";
import type { Fighter } from "../../../../game/objects/Fighter";

const STEP_MS = 10;

/** Sample only completed locomotion steps. Attacks, contacts and pose clocks
 * stay on the simulation tick. Never predict through an opponent or a wall. */
export class FighterProjection {
  readonly fighter: Fighter;
  private tick = -1;
  private x = 0;
  private y = 0;
  private dx = 0;
  private dy = 0;

  constructor(readonly source: Fighter) {
    // Stable identity for the animator, with all nonvisual fields read live.
    this.fighter = Object.create(source);
  }

  update(match: Match, hp: number, corrected?: { x: number; y: number }) {
    const f = this.source;
    const shown = this.fighter;
    shown.hp = hp;
    shown.x = corrected?.x ?? f.x;
    shown.y = corrected?.y ?? f.y;
    const steps = match.simulationTick - this.tick;
    if (steps !== 0) {
      // At high refresh rates multiple frames can share the same tick. Keep
      // this displacement until a new committed position arrives.
      const dx = (f.x - this.x) / steps;
      const dy = (f.y - this.y) / steps;
      const continuous = this.tick >= 0 && steps > 0 && steps <= 5;
      this.dx =
        continuous && Math.abs(dx - (f.vx * STEP_MS) / 1000) < 1e-5 ? dx : 0;
      this.dy =
        continuous && Math.sign(dy) === Math.sign(f.vy)
          ? Math.sign(dy) *
            Math.min(Math.abs(dy), Math.abs((f.vy * STEP_MS) / 1000))
          : 0;
      this.x = f.x;
      this.y = f.y;
      this.tick = match.simulationTick;
    }
    if (
      corrected ||
      match.paused ||
      match.phase !== "fighting" ||
      match.freeze ||
      match.superIntro ||
      f.hp <= 0 ||
      f.attack ||
      f.stun ||
      f.knockdown ||
      f.pushVx ||
      f.binding ||
      f.landingRecovery ||
      (!this.dx && !this.dy)
    )
      return;
    const remaining = 1 - match.accumulator / STEP_MS;
    const x = f.x - this.dx * remaining;
    if (match.grounded(f)) {
      if (Math.abs(f.y - match.floorHeight(f.x)) < 0.1) {
        shown.x = x;
        shown.y = match.floorHeight(x);
      } else {
        // Never step off a ledge on a frame that is still grounded.
        if (Math.abs(match.surfaceBelow(x, f.y, f.dropMs) - f.y) < 0.1)
          shown.x = x;
      }
    } else {
      const y = f.y - this.dy * remaining;
      if (y > match.surfaceBelow(x, y, f.dropMs) + 0.1) {
        shown.x = x;
        shown.y = y;
      }
    }
  }
}
