import { bandFor, FEEL, MOVES, NORMAL_BUTTONS } from "../combatData";
import * as controls from "../controls";
import type { Match } from "../engine";
import type { Fighter } from "../objects/Fighter";
import type { Input } from "../objects/Input";
import { moveEnabled } from "../battleRules";

const ATTACK_PRIORITY = [
  "super",
  "shield",
  "throw",
  "dive",
  "thrust",
  "rush",
  "rising",
  "spin",
  "special",
  "heal",
  "summon",
  "anonCry",
  "sonic",
  "wave",
  "penguinTransform",
  "penguinKick",
  "penguinCry",
  "penguinHey",
  "penguinLaugh",
  "penguinCall",
  "tomoriChorus",
  "tomoriEcho",
  "tomoriNote",
  ...NORMAL_BUTTONS.slice().reverse(),
];

export function recordDirection(f: Fighter, input: Input): void {
  f.controlMs += 10;
  const horizontal = (Number(!!input.right) - Number(!!input.left)) * f.facing;
  const direction = 5 + horizontal + (input.crouch ? -3 : input.jump ? 3 : 0);
  while (f.motion.length && f.controlMs - f.motion[0].t > 500) f.motion.shift();
  if (f.motion.at(-1)?.d !== direction)
    f.motion.push({ d: direction, t: f.controlMs });
}

export function motionMatches(f: Fighter, pattern: number[]): boolean {
  let index = pattern.length - 1;
  for (let i = f.motion.length - 1; i >= 0; i--) {
    const { d, t } = f.motion[i];
    if (d === 5) continue;
    if (
      f.controlMs - t > (index === pattern.length - 1 ? 150 : 500) ||
      d !== pattern[index]
    )
      return false;
    if (--index < 0) return true;
  }
  return false;
}

/** A latched tap can outlive its direction, especially during hitstop. Use the
 * gesture captured on the button edge for the command, leaving movement live. */
export function strikeInput(
  input: Input,
  pressed: (key: "light" | "heavy") => boolean,
): Input {
  const directions = input.pressDirections;
  if (!directions) return input;
  const gesture = pressed("heavy")
    ? directions.heavy
    : pressed("light")
      ? directions.light
      : undefined;
  if (!gesture) return input;
  return {
    ...input,
    left: !!gesture.left,
    right: !!gesture.right,
    crouch: !!gesture.crouch,
    jump: !!gesture.jump,
  };
}

/** Keep a directional follow-up entered during the impact pause. The attack
 * clock and cancellation checks still advance only on live simulation ticks. */
export function bufferImpactMotion(match: Match, side: number, input: Input) {
  const f = match.fighters[side];
  if (
    (!input.unified && !bandFor(f.character).unified) ||
    !f.attack ||
    !f.contact ||
    f.stun ||
    f.knockdown ||
    !match.grounded(f)
  )
    return;
  const pressed = (key: "light" | "heavy") =>
    !!input[key] &&
    (!match.previous[side][key] ||
      (input.pressIds?.[key] ?? 0) > (f.pressIds[key] ?? 0));
  const command = strikeInput(input, pressed);
  recordDirection(f, command);
  const name = motionStrike(f, pressed("light"), pressed("heavy"));
  if (name && moveEnabled(match.options.rules, MOVES[name])) {
    f.buffer = name;
    f.bufferMs = FEEL.specialBuffer;
  } else if (
    pressed("light") &&
    !command.crouch &&
    MOVES[f.attack].jab &&
    (!f.buffer || MOVES[f.buffer].category === "normal")
  ) {
    const next = match.resolveAttack(f, command, (key) => key === "light");
    if (next && MOVES[next].chain) {
      f.buffer = next;
      f.bufferMs = FEEL.normalBuffer;
      f.bufferCrouch = false;
    }
  }
}

function motionStrike(f: Fighter, light: boolean, heavy: boolean) {
  if (heavy && motionMatches(f, [6, 2, 3])) return "dragonPunch";
  if (light && motionMatches(f, [2, 3, 6])) return "uppercut";
  return null;
}

export function resolveAttack(
  match: Match,
  f: Fighter,
  input: Input,
  pressed: (key: string) => boolean,
): string | null {
  const name = resolveRequestedAttack(match, f, input, pressed);
  return name && moveEnabled(match.options.rules, MOVES[name]) ? name : null;
}

function resolveRequestedAttack(
  match: Match,
  f: Fighter,
  input: Input,
  pressed: (key: string) => boolean,
): string | null {
  const band = bandFor(f.character);
  const requested = ATTACK_PRIORITY.find(pressed);
  if (
    !requested &&
    !pressed("skill1") &&
    !pressed("skill2") &&
    !pressed("skill3") &&
    !pressed("transform")
  )
    return null;
  if (input.unified || band.unified) {
    const grounded = match.grounded(f);
    if (grounded) {
      const strike = motionStrike(f, pressed("light"), pressed("heavy"));
      if (strike) return strike;
    }
    const skill = controls.resolveSkill(f, input, pressed, !grounded);
    if (skill !== undefined) return skill;
  }
  if (!requested) return null;
  return band.command?.(match, f, requested, input) ?? null;
}

export function canCancel(
  match: Match,
  f: Fighter,
  name: string,
): boolean | null {
  const band = bandFor(f.character);
  if (band.transform && name === band.transform.move) return false;
  const chain = MOVES[name]?.chain;
  if (
    match.grounded(f) &&
    chain &&
    ((chain === 2 && f.attack === band.normalFor(f, "light")) ||
      (chain === 3 && MOVES[f.attack ?? ""]?.chain === 2))
  ) {
    return (
      f.attackMs >= (chain === 2 ? 120 : 130) &&
      f.attackMs <= (chain === 2 ? 280 : 300)
    );
  }
  if (
    !f.attack ||
    !f.contact ||
    (!f.hit && !f.hitMarks.length) ||
    f.cancelDepth >= band.cancelDepth(f)
  )
    return false;
  const current = MOVES[f.attack ?? ""],
    next = MOVES[name];
  if (
    !next ||
    f.attackMs < current.start + 20 ||
    f.attackMs > current.end + 150
  )
    return false;
  if (!match.grounded(f))
    return (
      current.stance === "air" &&
      (((band.airCancel?.(f, name) ?? false) &&
        match.airHeight(f) >= next.minHeight!) ||
        (f.penguin && name === "penguinKick"))
    );
  if (
    current.cancelAt &&
    (f.attackMs < current.cancelAt || f.lastHitAt < current.pulses!.at(-1)!.at)
  )
    return false;
  if (
    f.attack === "uppercut" &&
    next.category === "special" &&
    name !== "uppercut"
  ) {
    // Hit-confirm the launcher into an attacking skill of the current form.
    return (
      next.damage > 0 ||
      !!next.projectile ||
      !!next.pulses?.some((p) => p.damage > 0)
    );
  }
  if (next.category === "super")
    return current.category === "normal" || current.category === "special";
  if (band.extraCancel?.(match, f, name)) return true;
  return (
    current.category === "normal" &&
    (next.category === "special" ||
      (next.category === "normal" && next.strength! > current.strength!))
  );
}
