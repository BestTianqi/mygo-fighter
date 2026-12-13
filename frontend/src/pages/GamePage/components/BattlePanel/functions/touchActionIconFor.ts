import type { Move } from "../../../../../game/objects/Move";
import type { TouchAction } from "../objects/TouchAction";

export function touchActionIconFor(action: TouchAction, move?: Move) {
  if (move?.category === "defense" || move?.counter) return "guardSkill";
  if (move?.healing) return "heal";
  if (action === "skill1" && move?.projectile) return "wave";
  return action;
}
