import { bandFor, MOVES } from "../combatData";
import type { Match } from "../engine";

/** At zero, finish only the already committed form action. A hit or KO
 * can still interrupt it. No cancellation can chain into extra form time. */
export function advanceForm(match: Match, side: number): boolean {
  const f = match.fighters[side];
  const timer = f.penguin ?? f.stageForm;
  if (!timer) return false;
  timer.ms = Math.max(0, timer.ms - 10);
  if (timer.ms) return false;
  const move = MOVES[f.attack ?? ""];
  if (move && (f.penguin ? move.penguinOnly : move.form === "stage"))
    return true;
  if (f.penguin) match.endPenguin(side);
  else match.endStageForm(side);
  return false;
}

export function endStageForm(match: Match, side: number): void {
  const f = match.fighters[side];
  if (!f.stageForm) return;
  const band = bandFor(f.character);
  f.stageForm = null;
  const form = MOVES[f.attack ?? ""]?.form;
  if (form && band.forms.includes(form) && form !== band.forms[0]) {
    f.attack = null;
    f.contact = false;
    f.hitMarks = [];
    f.cooldown = 0;
    f.vx = 0;
  }
  f.buffer = null;
  f.bufferMs = 0;
  match.events.push({ type: "stageFormEnd", side });
}

export function endPenguin(match: Match, side: number): void {
  const f = match.fighters[side];
  if (!f.penguin) return;
  f.penguin = null;
  const attack = MOVES[f.attack ?? ""];
  if (attack?.penguinOnly || attack?.category === "transformation") {
    f.attack = null;
    f.contact = false;
    f.hitMarks = [];
    f.cooldown = Math.min(f.cooldown, 120);
  }
  f.buffer = null;
  f.bufferMs = 0;
  match.events.push({ type: "penguinEnd", side });
}
