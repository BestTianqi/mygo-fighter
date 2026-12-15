import assert from "node:assert/strict";
import { evaluate } from "./kernel.mjs";

const { Match, MOVES, ROSTER } = await evaluate("frontend/src/game/engine.ts", [
  "Match",
  "MOVES",
  "ROSTER",
]);
const { bindingList, schemeFor } = await evaluate(
  "frontend/src/game/controls.ts",
  ["bindingList", "schemeFor"],
);

// Play the commands printed in F1 through the same tick path as the clients.
// A start event, animation, cost or cooldown by itself never counts as a hit.
const buttons = {
  U: "skill1",
  I: "skill2",
  O: "skill3",
  K: "heavy",
  H: "transform",
  P: "super",
};
const forms = ROSTER.flatMap(({ id: character }) => {
  const base = { character };
  const transform = schemeFor(base).transform;
  if (!transform) return [base];
  return [
    base,
    {
      character,
      [transform === "penguinTransform" ? "penguin" : "stageForm"]: true,
    },
  ];
});

function cast(
  form,
  { key, move },
  {
    facing = 1,
    brawl = false,
    lifetime = 20000,
    full = false,
    height = 140,
    distance = 80,
    rules = {},
  } = {},
) {
  const id = form.character;
  const match = new Match({
    mode: "duel",
    characters: [id, 0],
    rules: { maxHealth: 1000, infiniteTime: true, ...rules },
    ...(brawl
      ? {
          format: "3ffa",
          teams: [
            [id, (id + 1) % ROSTER.length, (id + 2) % ROSTER.length],
            [0, 1, 2],
            [2, 1, 0],
          ],
        }
      : {}),
  });
  match.start();
  match.advance(match.phaseMs);
  match.drainEvents();
  const [a, b, c] = match.fighters;
  Object.assign(a, {
    x: 0,
    facing,
    hp: full ? 1000 : 800,
    energy: !full && move === "ranaTune" ? 40 : 100,
    beats: full && id === 4 ? 4 : 0,
  });
  if (form.penguin) a.penguin = { ms: lifetime };
  if (form.stageForm) a.stageForm = { ms: lifetime };
  Object.assign(b, { x: facing * distance, facing: -facing });
  if (c) c.x = -facing * 900;
  const forward = facing > 0 ? "right" : "left";
  const back = facing > 0 ? "left" : "right";
  const step = (input) => match.advance(10, { unified: true, ...input });
  if (key.startsWith("空中")) Object.assign(a, { y: height, vy: -50 });
  if (key === "↓↘→＋J") {
    step({ crouch: true });
    step({ crouch: true, [forward]: true });
    step({ [forward]: true, light: true });
  } else if (key === "→↓↘＋K") {
    step({ [forward]: true });
    step({ crouch: true });
    step({ [forward]: true, crouch: true, heavy: true });
  } else {
    const button = buttons[key.at(-1)];
    assert.ok(button, "Untested command " + key);
    const direction = {
      [forward]: key.startsWith("前"),
      [back]: key.startsWith("后"),
      crouch: key.includes("↓"),
    };
    // A LAN tap can arrive after the stick has already returned to neutral.
    step({
      [button]: true,
      ...(brawl ? { pressDirections: { [button]: direction } } : direction),
    });
  }
  const label = [
    ROSTER[id].key,
    key,
    move,
    facing,
    brawl ? "3ffa" : "1v1",
    lifetime,
  ].join(" ");
  const expected = full && MOVES[move + "Boost"] ? move + "Boost" : move;
  if (key === "H") {
    assert.ok(a.penguin || a.stageForm, label);
    assert.equal(a.energy, 50, label);
  } else assert.equal(a.attack, expected, label);
  return {
    match,
    a,
    b,
    label,
    advance: (ms) => match.advance(ms + (match.superIntro?.durationMs ?? 0)),
  };
}

function checkShield({ a, b, match, label }, durability) {
  assert.equal(a.shield?.hp, durability, label);
  const before = a.hp;
  match.advance(400, {}, { unified: true, heavy: true });
  assert.equal(a.hp, before, label);
  assert.ok(a.shield.hp < durability && b.hp === 1000, label);
}

let count = 0,
  expiring = 0,
  boosted = 0;
for (const form of forms) {
  const rows = bindingList(form);
  for (const key of ["U", "I", "O", "后＋U", "后＋I", "后＋O", "P"])
    assert.equal(
      rows.filter((row) => row.key === key).length,
      1,
      ROSTER[form.character].key + " " + key,
    );
  for (const row of rows) {
    count++;
    const move = MOVES[row.move];
    assert.ok(move?.name, row.move);
    for (const brawl of [false, true]) {
      const distance = move.projectile ? 240 : 80;
      let referenceHp;
      const expectedHits = move.shots?.length ?? move.pulses?.length;
      for (const facing of [1, -1]) {
        const run = cast(form, row, {
          facing,
          brawl,
          distance,
        });
        const { a, b, label, advance, match } = run;
        if (move.durability) {
          advance(move.start);
          checkShield(run, move.durability);
        } else if (move.category === "support") {
          advance(move.duration);
          if (row.move === "heal") assert.equal(a.hp, 824, label);
          else if (row.move === "ranaTune") assert.equal(a.energy, 60, label);
          else if (row.move === "rikiCalibrate")
            assert.equal(a.beats, 2, label);
          else assert.fail("Add a support probe for " + label);
          assert.equal(b.hp, 1000, label);
        } else if (row.move !== "penguinTransform") {
          advance(move.duration + 1400);
          assert.ok(b.hp < 1000 && b.hp >= 0, label + " did no damage");
          if (expectedHits)
            assert.equal(
              match.events.filter((e) => e.type === "hit").length,
              expectedHits,
              label,
            );
          if (referenceHp !== undefined) assert.equal(b.hp, referenceHp, label);
          referenceHp = b.hp;
          if (row.move === "summon") {
            assert.equal(a.summons?.units.length, 3, label);
            assert.ok(
              match.events.some((e) => e.type === "minionStrike"),
              label,
            );
          }
          if (move.lifestealBuff) assert.equal(a.lifesteal?.ratio, 0.4, label);
          if (move.counter)
            assert.ok(
              match.events.some((e) => e.type === "counterRelease"),
              label,
            );
        }
      }
      if (move.penguinOnly || move.form === "stage") {
        const { match, a, b, label, advance } = cast(form, row, {
          brawl,
          lifetime: 20,
          distance,
        });
        advance(move.duration + 1400);
        assert.equal(b.hp, referenceHp, label + " damage changed on expiry");
        assert.ok(!a.penguin && !a.stageForm, label);
        assert.equal(
          match.events.filter(
            (e) => e.type === "stageFormEnd" || e.type === "penguinEnd",
          ).length,
          1,
          label,
        );
        expiring++;
      }
    }
    if (move.counter) {
      const { match, a, b, label, advance } = cast(form, row);
      advance(move.start);
      match.advance(950, {}, { unified: true, heavy: true });
      assert.ok(a.hp === 800 && b.hp < 1000, label);
      assert.ok(
        match.events.some(
          (e) => e.type === "counter" || e.type === "penguinCounter",
        ),
        label,
      );
      assert.ok(!match.events.some((e) => e.type === "counterRelease"), label);
    }
    if (MOVES[row.move + "Boost"]) {
      const { a, b, label, advance } = cast(form, row, { full: true });
      advance(move.duration + 800);
      assert.ok(a.beats === 0 && b.hp < 1000, label);
      boosted++;
    }
  }
}

// Repeat the same command at capacity. Neither the resource cap nor the
// built-in practice / unlimited-energy refill should swallow the action.
for (const [character, move, damage] of [
  [1, "heal", 0],
  [3, "ranaTune", 10],
  [4, "rikiCalibrate", 12],
]) {
  const input = { key: "↓＋I", move };
  const run = cast({ character }, input, {
    full: true,
    rules: { infiniteEnergy: character === 3 },
  });
  const { match, a, b, label, advance } = run;
  advance(MOVES[move].start);
  if (character === 1) checkShield(run, 24);
  if (character === 4) assert.equal(a.beats, 4);
  advance(1500);
  assert.equal(1000 - b.hp, damage, label);
  assert.equal(
    match.events.filter((e) => e.type === "supportFull").length,
    1,
    label,
  );
  const energy = a.energy;
  match.advance(200, { unified: true, skill2: true, crouch: true });
  assert.equal(a.energy, energy, label);
  assert.equal(a.attack, null, label + " recast bypass");
}
{
  const { a, advance } = cast(
    { character: 1 },
    { key: "↓＋I", move: "heal" },
    { rules: { healthRegen: 5 } },
  );
  a.hp = 999;
  advance(MOVES.heal.start);
  assert.equal(
    a.shield?.hp,
    24,
    "regeneration during startup still grants the shield",
  );
}

for (const [character, move] of [
  [0, "dive"],
  [3, "ranaDive"],
]) {
  for (const height of [MOVES[move].minHeight, 160]) {
    for (const distance of [80, 500]) {
      const { match, b, label, advance } = cast(
        { character },
        { key: "空中↓＋O", move },
        { height, distance },
      );
      advance(1200);
      const hits = match.events.filter((e) => e.type === "hit");
      assert.equal(hits.length, distance === 80 ? 1 : 0, label);
      assert.equal(
        b.hp,
        distance === 80 ? 1000 - MOVES[move].damage : 1000,
        label,
      );
    }
  }
}
{
  const form = { character: 8, stageForm: true };
  const row = bindingList(form).find((r) => r.key === "U");
  const { match, a, advance } = cast(form, row, {
    lifetime: 20,
    rules: { infiniteEnergy: true },
  });
  advance(MOVES[row.move].start + 100);
  match.advance(250, { unified: true, super: true });
  advance(2000);
  assert.equal(a.stageForm, null);
  assert.equal(
    match.events.filter((e) => e.type === "attack").length,
    1,
    "expired form cannot cancel into another stage action",
  );
}

console.log(
  `Verified ${count} command bindings across ${ROSTER.length} fighters / ${forms.length} forms, both directions in duels and brawls, ${expiring} expiry casts, ${boosted} beat upgrades, parries, shields, capped support and dive landings.`,
);
