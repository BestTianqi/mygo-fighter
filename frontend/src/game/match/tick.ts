import { MOVES, ROSTER, ROUND_END_TIMING, WORLD, bandFor } from "../combatData";
import { activeFrame } from "../data/strikePose";
import type { Match } from "../engine";
import type { Input } from "../objects/Input";
import type { Move, Pulse } from "../objects/Move";
import type { HitImpact } from "./hits";
import { meleeImpact, meleeShape } from "./collision";
import { resolveBrawlKOs, updateBrawlRespawns } from "./rounds";
import { bufferImpactMotion } from "./commands";
import { clamp } from "./combatMath";
import {
  advanceSuperClocks,
  alignSuperIntro,
  hasTimedSuper,
} from "./cinematics";

/** Advance one 10 ms step in rule order: lifecycle, inputs, contacts, persistent effects. */
export function step(match: Match, p1: Input, p2: Input, p3: Input = {}): void {
  // This clock includes ready/round transitions and hit freeze. inputTick
  // advances only when combat accepts input; LAN replay needs both clocks.
  match.simulationTick++;
  match.elapsed += 10;
  if (advanceSuperClocks(match)) {
    // The cast tick already advanced fighters. Finish its contacts exactly once
    // when the intro ends, before another fighter update can skip release cues.
    if (!match.superIntro) resolveContacts(match, match.previous);
    return;
  }
  if (match.phase === "ready") {
    match.phaseMs -= 10;
    match.previous = [p1, p2, p3]
      .slice(0, match.playerCount)
      .map((input) => ({ ...input }));
    if (match.phaseMs <= 0) {
      match.phase = "fighting";
      match.events.push({ type: "fight" });
    }
    return;
  }
  if (match.phase !== "fighting") {
    const previousPhaseMs = match.phaseMs;
    // Keep the art on screen until both presentations finish. Only the final
    // exit waits; KO, landing and the cut-in keep their original shared clock.
    const floor = match.finishReady.every(Boolean)
      ? 0
      : ROUND_END_TIMING.ultimateExit;
    match.phaseMs = Math.max(floor, match.phaseMs - 10);
    const artStart = ROUND_END_TIMING.total - ROUND_END_TIMING.knockout;
    if (
      match.roundEnd?.finisher &&
      previousPhaseMs > artStart &&
      match.phaseMs <= artStart
    )
      match.events.push({
        type: "ultimateFinish",
        side: match.roundEnd.finisher.side,
        attack: match.roundEnd.finisher.attack,
        finisher: match.roundEnd.finisher,
      });
    if (match.roundEnd && match.phaseMs > 0) {
      // Presentation only: settle the final hit without running attacks or changing resources.
      const elapsed = ROUND_END_TIMING.total - match.phaseMs;
      const t = Math.max(
        0,
        Math.min(
          1,
          (elapsed - ROUND_END_TIMING.impact) /
            (ROUND_END_TIMING.knockout - ROUND_END_TIMING.impact),
        ),
      );
      match.fighters.forEach((f, side) => {
        const start = match.roundEnd!.fighters[side];
        f.y =
          start.y +
          (start.landY - start.y) * t * t +
          (f.hp <= 0 ? 48 * Math.sin(Math.PI * t) : 0);
        if (t === 1) f.y = start.landY;
        if (elapsed >= ROUND_END_TIMING.impact) f.vy = 0;
      });
    }
    if (match.phase === "roundOver" && match.phaseMs <= 0) {
      const pendingTime = match.accumulator;
      match.nextRound();
      match.accumulator = pendingTime;
    }
    return;
  }
  updateBrawlRespawns(match);
  // Hitstop must not accumulate against a recorded sentence or musical score.
  // Keep the impact flashes/camera accents, but run timed supers at their authored cadence.
  if (hasTimedSuper(match)) match.freeze = 0;
  if (match.freeze > 0) {
    bufferImpactMotion(match, 0, p1);
    if (match.options.mode === "duel") {
      bufferImpactMotion(match, 1, p2);
      if (match.isBrawl) bufferImpactMotion(match, 2, p3);
    }
    match.freeze = Math.max(0, match.freeze - 10);
    return;
  }
  match.inputTick++;
  if (match.options.mode !== "practice" && !match.options.rules.infiniteTime)
    match.remaining = Math.max(0, match.remaining - 10);
  const dummy = match.options.dummy;
  const inputs = [
    p1,
    match.options.mode === "practice"
      ? {
          guard: dummy === "guard" || dummy === "crouch",
          crouch: dummy === "crouch",
        }
      : match.options.mode === "cpu"
        ? match.aiInput()
        : p2,
    ...(match.isBrawl
      ? [match.options.mode === "cpu" ? match.aiInput(2) : p3]
      : []),
  ];
  if (
    match.options.mode === "cpu" &&
    !match.isBrawl &&
    match.aiGuard > 0 &&
    !match.options.rules.disableGuard
  ) {
    match.aiGuard -= 10;
    inputs[1].guard = true;
    inputs[1].left = inputs[1].right = false;
  }
  match.updateBindings();
  for (let side = 0; side < match.playerCount; side++) {
    if (match.isBrawl && match.options.mode === "cpu" && side > 0)
      match.aiGoal = match.aiStates[side].goal;
    match.updateFighter(side, inputs[side]);
  }
  if (match.superIntro) {
    alignSuperIntro(match);
    if (match.options.mode !== "practice" && !match.options.rules.infiniteTime)
      match.remaining += 10;
    match.previous = inputs.map((input) => ({ ...input }));
    return;
  }
  resolveContacts(match, inputs);
}

// Test the resource on the release frame. Regeneration or another hit can
// fill it during startup. Both outcomes use the same cost and recast timer.
function releaseSupport(match: Match, side: number, move: Move): void {
  const f = match.fighters[side];
  const { maxHealth } = match.options.rules;
  if (move.healing && f.hp < maxHealth) {
    const amount = Math.min(move.healing, maxHealth - f.hp);
    f.hp += amount;
    match.events.push({ type: "heal", side, amount });
  } else if (move.energyGain && f.energy < 100) {
    const amount = Math.min(move.energyGain, 100 - f.energy);
    f.energy += amount;
    match.events.push({ type: "tune", side, amount });
  } else if (move.beatGain && f.beats < 4) {
    f.beats = Math.min(4, f.beats + move.beatGain);
    match.events.push({
      type: "beat",
      side,
      beats: f.beats,
      attack: f.attack!,
    });
  } else {
    const extra = move.whenFull!;
    if ("wave" in extra)
      match.spawnWave(side, extra.wave, { damage: extra.damage });
    else {
      f.shield = { hp: extra.durability, ms: extra.lifetime, hitMs: 0 };
      match.events.push({ type: "shieldSummon", side });
    }
    match.events.push({ type: "supportFull", side, name: extra.name });
  }
}

function resolveContacts(match: Match, inputs: Input[]): void {
  match.separate();
  match.updateBindings();
  match.updateSoyoSupers();
  // Resolve both active strikes together so simultaneous attacks can trade.
  const hits: {
    side: number;
    target: number;
    attack: string;
    impact: HitImpact;
    x?: number;
    y?: number;
  }[] = [];
  const releaseBuffs: { side: number; ratio: number; duration: number }[] = [];
  for (let side = 0; side < match.playerCount; side++) {
    if (!match.active(side)) continue;
    const f = match.fighters[side],
      move = MOVES[f.attack ?? ""];
    if (
      move?.lifestealBuff &&
      f.attackMs >= move.start &&
      f.attackMs < move.start + 10
    )
      releaseBuffs.push({ side, ...move.lifestealBuff });
    // Birth is observed after both inputs resolve, so simultaneous H casts trade.
    const transform = bandFor(f.character).transform;
    if (transform && f.stageForm?.ms === transform.duration) {
      const burst = MOVES[transform.move];
      for (const target of match.enemySides(side)) {
        const enemy = match.fighters[target];
        if (match.meleeConnects(f, enemy, burst, burst.reach!, burst.vertical!))
          hits.push({ side, target, attack: transform.move, impact: {} });
        for (const unit of [...(enemy.summons?.units ?? [])])
          if (
            match.meleeConnects(f, unit, burst, burst.reach!, burst.vertical!)
          )
            match.hitMinion(side, unit, transform.move);
      }
    }
    if (move?.counter) {
      // A successful parry ends the stance in hit(). An uncontested stance
      // instead releases one weaker wave on its first recovery tick.
      if (f.attackMs > move.end && !f.hit) {
        const attack = move.counterAttack || "penguinCryWave";
        const reply = MOVES[attack];
        match.spawnWave(side, attack, {
          damage: reply.damage * 0.5,
          stun: 180,
          push: (reply.push || 0) * 0.5,
        });
        f.hit = true;
        match.events.push({
          type: "counterRelease",
          side,
          attack,
          x: f.x + f.facing * 45,
          y: f.y + (reply.height || 90),
        });
      }
      continue;
    }
    if (
      !move ||
      !activeFrame(f, move) ||
      (f.hit &&
        (move.projectile ||
          move.delayedArea ||
          !move.damage ||
          f.attack === "summon"))
    )
      continue;
    if (move.targetLock) {
      // Acquisition happens once. Moving into a missed seal later cannot capture you.
      if (!f.hit) {
        f.hit = true;
        const target = match.targetSide(side);
        const other = match.fighters[target];
        const inside = match.meleeConnects(
          f,
          other,
          move,
          move.reach!,
          move.vertical!,
        );
        if (other.hp > 0 && inside && !match.invulnerable(other)) {
          f.binding = {
            target,
            x: other.x,
            y: other.y,
          };
          match.updateBindings();
        }
      }
      for (const [pulse, impact] of move.pulses!.entries()) {
        if (f.attackMs < impact.at || f.hitMarks.includes(pulse)) continue;
        f.hitMarks.push(pulse);
        match.events.push({
          type: "memePulse",
          side,
          attack: f.attack!,
          pulse,
          glyph: impact.glyph,
          x: f.binding?.x ?? f.attackTarget!.x,
          y: f.binding?.y ?? f.attackTarget!.y,
          radius: f.binding ? 125 : move.areaRadius,
        });
        if (f.binding)
          hits.push({
            side,
            target: f.binding.target,
            attack: f.attack!,
            x: f.binding.x,
            y: f.binding.y + 100,
            impact: { ...impact, stun: 30, push: 0, launch: 0, knockdown: 0 },
          });
      }
      continue;
    }
    if (move.category === "support") {
      releaseSupport(match, side, move);
      f.hit = true;
      continue;
    }
    if (move.durability) {
      f.shield = { hp: move.durability, ms: move.lifetime!, hitMs: 0 };
      f.hit = true;
      match.events.push({ type: "shieldSummon", side });
      continue;
    }
    if (f.attack === "summon") {
      f.summons = {
        ms: move.lifetime!,
        bornAt: match.elapsed,
        resonanceGranted: 0,
        units: [0, 1, 2].map((i) => ({
          id: i,
          hp: 20,
          maxHp: 20,
          called: false,
          x: clamp(f.x + (i - 1) * 52, WORLD.left + 32, WORLD.right - 32),
          y: f.y + 8,
          facing: f.facing,
          phase: "follow",
          cooldown: 350 + i * 320,
          phaseMs: 0,
          hitMs: 0,
        })),
      };
      f.hit = true;
      match.events.push({ type: "summon", side });
      continue;
    }
    if (move.delayedArea) {
      match.areas.push({
        owner: side,
        attack: f.attack!,
        x: f.attackTarget!.x,
        y: f.attackTarget!.y,
        warning: move.warning!,
        life: move.warning! + 100,
        radius: move.areaRadius!,
        platform: (match.options.terrain?.platforms || []).find(
          (p) =>
            f.attackTarget!.x >= p.left &&
            f.attackTarget!.x <= p.right &&
            Math.abs(p.height - f.attackTarget!.y) < 0.1,
        ),
      });
      match.events.push({
        type: "areaWarning",
        side,
        attack: f.attack!,
        x: f.attackTarget!.x,
        y: f.attackTarget!.y,
      });
      f.hit = true;
      continue;
    }
    if (!move.damage && !move.pulses) {
      f.hit = true;
      continue;
    }
    if (move.projectile) {
      if (move.shots) {
        const shot = move.shots.findIndex(
          (at, i) => f.attackMs >= at && !f.hitMarks.includes(i),
        );
        if (shot >= 0) {
          match.spawnWave(
            side,
            f.attack === "rikiShockBoost" && shot === 1
              ? "rikiShockExtra"
              : f.attack!,
            move.pulses?.[shot],
          );
          f.hitMarks.push(shot);
          match.events.push({
            type: "voicePulse",
            side,
            pulse: shot,
            attack: f.attack!,
          });
        }
        f.hit = f.hitMarks.length === move.shots.length;
      } else {
        match.spawnWave(side, f.attack!);
        f.hit = true;
      }
      continue;
    }
    const profile = ROSTER[f.character];
    const pulse = move.pulses?.findIndex(
      (p) => f.attackMs >= p.at && f.attackMs < p.at + 90,
    );
    if (move.pulses && pulse! < 0) continue;
    const impact: Partial<Pulse> = move.pulses ? move.pulses[pulse!] : {};
    if (impact.glyph && !f.runeMarks.includes(pulse!)) {
      f.runeMarks.push(pulse!);
      match.events.push({
        type: "memePulse",
        side,
        attack: f.attack!,
        pulse,
        glyph: impact.glyph,
        x: f.attackTarget?.x ?? f.x,
        y: f.attackTarget?.y ?? f.y,
        radius: move.areaRadius,
      });
    }
    const reach =
      impact.reach ||
      move.reach ||
      (f.attack === "light"
        ? profile.lightReach
        : f.attack === "heavy"
          ? profile.heavyReach
          : profile.specialReach);
    const vertical =
      move.vertical ||
      (f.attack === "special" ? profile.specialVertical || 130 : 88);
    const shape = meleeShape(f, move, reach, vertical);
    const headbutt = move.nonoka === "headbutt";
    const perTarget = match.isBrawl && move.category !== "throw" && !headbutt;
    const strike = pulse ?? -1;
    let connected = false;
    const targets = match.enemySides(side);
    // Throws acquire one body. Check the closest eligible opponent first even
    // when the opponent farther down the lane has a lower player index.
    if (move.category === "throw" && targets.length > 1)
      targets.sort(
        (a, b) =>
          Math.abs(match.fighters[a].x - f.x) -
          Math.abs(match.fighters[b].x - f.x),
      );
    for (const target of targets) {
      const other = match.fighters[target];
      if (move.category !== "throw" && other.summons) {
        const group = other.summons;
        for (const unit of group.units) {
          const mark = `${target}:${group.bornAt}:${unit.id}:${pulse ?? "strike"}`;
          if (!f.minionHitMarks.includes(mark) && meleeImpact(shape, unit)) {
            f.minionHitMarks.push(mark);
            match.hitMinion(side, unit, f.attack!, impact);
          }
        }
      }
      // A later entrant may still be hit within this active window. A block,
      // parry or hit consumes only that opponent's opportunity for this pulse.
      const used = perTarget
        ? f.meleeHits?.[target] === strike
        : headbutt
          ? f.hitMarks.includes(target)
          : move.pulses
            ? f.hitMarks.includes(pulse!)
            : f.hit;
      if (used || match.invulnerable(other)) continue;
      if (
        move.category === "throw" &&
        (!match.grounded(f) ||
          !match.grounded(other) ||
          Math.abs(f.y - other.y) > 25 ||
          other.stun)
      )
        continue;
      const contact = meleeImpact(shape, other);
      if (!contact) continue;
      connected = true;
      if (perTarget) (f.meleeHits ??= {})[target] = strike;
      // A traveling headbutt may meet another opponent later in the rush,
      // but cannot hit the same opponent again, even after block or parry.
      if (headbutt) f.hitMarks.push(target);
      hits.push({
        side,
        target,
        attack: f.attack!,
        impact: {
          ...impact,
          contact,
          beatEligible:
            f.character === 4 && move.category === "normal" && !f.beatGranted,
        },
      });
      // Throws acquire one opponent; other strikes may contact all opponents.
      if (move.category === "throw") break;
    }
    if (connected) {
      if (move.pulses) {
        if (f.hitMarks.at(-1) !== pulse) f.hitMarks.push(pulse!);
      } else if (!headbutt) f.hit = true;
    }
  }
  for (const hit of hits)
    match.hit(hit.side, hit.attack, hit.x, hit.y, hit.impact, hit.target);
  for (const f of match.fighters) {
    if ((f.attack === "dive" || f.attack === "ranaDive") && match.grounded(f)) {
      f.attack = null;
      f.cooldown = f.landingRecovery = f.contact ? 100 : 240;
      f.contact = false;
    }
  }
  // Grant after the opening strike, even on a whiff. Recasts refresh the
  // duration rather than stacking rates; a defeated caster cannot gain it.
  for (const buff of releaseBuffs) {
    const f = match.fighters[buff.side];
    if (f.hp <= 0) continue;
    f.lifesteal = { ratio: buff.ratio, ms: buff.duration };
    match.events.push({
      type: "lifestealStart",
      side: buff.side,
      amount: buff.ratio * 100,
      duration: buff.duration,
    });
  }
  if (match.fighters.some((f) => f.summons)) match.updateSummons();
  if (match.areas.length) match.updateAreas();
  if (match.waves.length) match.updateWaves();
  match.updateBindings();
  match.previous = inputs.map((input) => ({ ...input }));
  if (match.isBrawl) {
    resolveBrawlKOs(match);
    return;
  }
  if (
    match.options.mode !== "practice" &&
    ((!match.options.rules.infiniteTime && match.remaining <= 0) ||
      match.fighters.some((f) => f.hp <= 0))
  )
    match.endRound();
}
