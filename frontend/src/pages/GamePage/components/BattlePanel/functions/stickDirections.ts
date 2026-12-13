import { KEYS1 } from "../../../../../game/controls";

// Smaller release thresholds stop a resting thumb from repeating jumps or crouches.
export function stickDirections(
  x: number,
  y: number,
  held: ReadonlySet<string>,
) {
  const next = new Set<string>();
  if (x < -(held.has(KEYS1.left) ? 0.17 : 0.28)) next.add(KEYS1.left);
  if (x > (held.has(KEYS1.right) ? 0.17 : 0.28)) next.add(KEYS1.right);
  if (y < -(held.has(KEYS1.jump) ? 0.3 : 0.46)) next.add(KEYS1.jump);
  if (y > (held.has(KEYS1.crouch) ? 0.19 : 0.31)) next.add(KEYS1.crouch);
  return next;
}
