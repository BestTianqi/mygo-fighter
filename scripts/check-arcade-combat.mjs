import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { catalogRoot, evaluate } from "./kernel.mjs";

const { Match, MOVES, ROSTER } = await evaluate("frontend/src/game/engine.ts", [
  "Match",
  "MOVES",
  "ROSTER",
]);
const { bandFor } = await evaluate("frontend/src/game/combatData.ts", [
  "bandFor",
]);
const { overlaps, hurtbox, sweptContact, ringTouches } = await evaluate(
  "frontend/src/game/match/collision.ts",
  ["overlaps", "hurtbox", "sweptContact", "ringTouches"],
);
const { strikeIndex } = await evaluate("frontend/src/game/data/strikePose.ts", [
  "strikeIndex",
]);
const assets = JSON.parse(
  await readFile(new URL("assets.json", catalogRoot), "utf8"),
);
const boxes = JSON.parse(
  await readFile(
    new URL("../frontend/src/game/data/strikeBoxes.json", import.meta.url),
    "utf8",
  ),
);
function scenario(character, form, facing = 1, distance = 92) {
  const match = new Match({
    mode: "duel",
    characters: [character, 1],
    rules: { maxHealth: 1000, infiniteTime: true },
  });
  match.start();
  match.advance(match.phaseMs);
  const [a, b] = match.fighters;
  a.x = 400;
  b.x = a.x + distance * facing;
  a.facing = facing;
  b.facing = -facing;
  if (form === "penguin") a.penguin = { ms: 15000 };
  if (form === "stage") a.stageForm = { ms: 15000 };
  a.energy = 100;
  const forward = facing === 1 ? "right" : "left";
  const step = (input = {}, defense = {}) =>
    match.advance(
      10,
      { unified: true, ...input },
      { unified: true, ...defense },
    );
  const until = (condition, label, defense = {}) => {
    for (let i = 0; i < 115 && !condition(); i++) step({}, defense);
    assert.ok(
      condition(),
      `${ROSTER[character].key}/${form}/${facing} ${label} (${a.attack} at ${a.attackMs} ms, opponent HP ${b.hp})`,
    );
  };
  const hook = () => {
    step({ crouch: true });
    step({ crouch: true, [forward]: true });
    step({ [forward]: true, light: true });
  };
  const dragon = () => {
    step({ [forward]: true });
    step({ crouch: true });
    step({ crouch: true, [forward]: true, heavy: true });
  };
  return { match, a, b, step, until, hook, dragon };
}
let chains = 0;
let strikeWindows = 0;
for (const { id } of ROSTER) {
  const band = bandFor(id);
  const forms = band.transform
    ? ["base", "stage"]
    : id === 2
      ? ["base", "penguin"]
      : ["base"];
  assert.deepEqual(
    Object.keys(assets.strikeAtlases[id]).sort(),
    [...forms].sort(),
  );
  for (const form of forms) {
    const frames = assets.strikeAtlases[id][form].frames,
      contacts = boxes[id][form];
    assert.equal(frames.length, 5);
    assert.equal(contacts.length, 5);
    for (const [i, frame] of frames.entries()) {
      const [near, far, bottom, top, center, bodyHeight] = contacts[i];
      assert.ok(
        near < far &&
          bottom < top &&
          top <= frame.height &&
          Number.isFinite(center) &&
          bodyHeight > 0,
      );
      assert.ok(frame.w > 0 && frame.h > 0 && frame.ay === frame.h);
    }
    for (const facing of [-1, 1]) {
      const probe = scenario(id, form, facing);
      const source = probe.a,
        target = probe.b;
      const prefix = band.prefixFor(source);
      const attacks = [
        band.normalFor(source, "light"),
        prefix + "Jab2",
        prefix + "Jab3",
        "uppercut",
        "dragonPunch",
      ];
      for (const [slot, attack] of attacks.entries()) {
        const move = MOVES[attack];
        const [near, far, bottom, top, center, height] = contacts[slot];
        source.attack = attack;
        target.x = source.x + (facing * (near + far)) / 2;
        target.y = bottom;
        const connects = () =>
          probe.match.meleeConnects(
            source,
            target,
            move,
            move.reach,
            move.vertical,
          );
        for (const time of [
          move.start - 10,
          move.start,
          move.end,
          move.end + 10,
        ]) {
          source.attackMs = time;
          const active = time >= move.start && time <= move.end;
          assert.equal(strikeIndex(source, move), active ? slot : -1);
          assert.equal(connects(), active, attack + " active window");
        }
        source.attackMs = move.start;
        const body = hurtbox(source);
        assert.equal((body.left + body.right) / 2, source.x + facing * center);
        assert.equal(body.top, height);
        target.y = top;
        assert.equal(connects(), false, "upper edge misses");
        target.y -= 0.01;
        assert.equal(connects(), true, "partial overlap above");
        target.x = source.x + facing * (far + 32);
        assert.equal(connects(), false, "far edge misses");
        target.x -= facing * 0.01;
        assert.equal(connects(), true, "partial overlap at full reach");
        strikeWindows++;
      }
      const { a, b, step, match, until, hook, dragon } = scenario(
        id,
        form,
        facing,
      );
      step({ light: true });
      until(() => a.contact && match.freeze > 0, "opening hit");
      assert.equal(strikeIndex(a, MOVES[a.attack]), 0);
      // Enter the direction changes entirely inside hitstop, as a real player can.
      hook();
      until(
        () => a.attack === "uppercut" && a.contact && match.freeze > 0,
        "buffered uppercut",
      );
      assert.equal(strikeIndex(a, MOVES[a.attack]), 3);
      dragon();
      until(
        () => a.attack === "dragonPunch" && a.contact && a.y > 0,
        "rising finisher",
      );
      assert.equal(strikeIndex(a, MOVES[a.attack]), 4);
      assert.ok(a.combo >= 3 && b.hp < match.options.rules.maxHealth);
      chains++;
    }
    // A one-tick J tap during each impact pause must survive until cancellation.
    for (const facing of [-1, 1]) {
      const { a, b, step, until, match } = scenario(id, form, facing);
      for (let i = 0; i < 3; i++) {
        const before = b.hp;
        if (i) assert.ok(match.freeze > 0);
        step({ light: true });
        until(() => b.hp < before && a.contact, "normal " + (i + 1));
        assert.equal(strikeIndex(a, MOVES[a.attack]), i);
        assert.equal(a.combo, i + 1);
      }
    }
  }
}
{
  const { a, b, match, hook, until } = scenario(0, "base", 1, 420);
  hook();
  until(() => a.attack === "uppercut" && a.attackMs >= 110, "whiff recovery");
  assert.equal(b.hp, 1000);
  assert.equal(match.canCancel(a, "dragonPunch"), false);
}
{
  const { a, match, step, until, hook } = scenario(0, "base");
  hook();
  until(
    () => a.contact && a.attackMs >= 100 && !match.freeze,
    "confirmed hook",
  );
  const slot = bandFor(a.character)
    .schemeFor(a)
    .base.findIndex((name) => MOVES[name].damage > 0 || MOVES[name].projectile);
  assert.ok(slot >= 0);
  const attack = bandFor(a.character).schemeFor(a).base[slot];
  step({ ["skill" + (slot + 1)]: true });
  assert.equal(
    a.attack,
    attack,
    "a native attacking skill cancels a confirmed hook",
  );
}
{
  const { a, until, hook, match } = scenario(0, "base");
  hook();
  until(() => a.attack === "uppercut" && a.attackMs >= 110, "guarded hook", {
    guard: true,
  });
  assert.equal(a.contact, false);
  assert.equal(match.canCancel(a, "dragonPunch"), false);
}
{
  const { match, a, b } = scenario(0, "base");
  a.attack = "uppercut";
  a.attackMs = MOVES.uppercut.start;
  b.x = a.x + 104 + 32;
  assert.equal(
    match.meleeConnects(a, b, MOVES.uppercut, 104, 280),
    false,
    "touching edges",
  );
  b.x -= 0.01;
  assert.equal(match.meleeConnects(a, b, MOVES.uppercut, 104, 280), true);
  b.crouch = true;
  assert.equal(
    match.meleeConnects(a, b, MOVES.uppercut, 104, 280),
    false,
    "high fist passes over crouching target",
  );
  b.y = 400;
  assert.equal(
    match.meleeConnects(a, b, MOVES.uppercut, 104, 280),
    false,
    "clear vertical miss",
  );
  const target = hurtbox(b),
    edge = { ...target, bottom: target.top, top: target.top + 10 };
  assert.equal(overlaps(target, edge), false);
  assert.equal(ringTouches(target, b.x, b.y, 360, 300), false);
  assert.equal(ringTouches(target, b.x - 64, b.y, 44, 0), true);
  assert.equal(
    sweptContact(target, b.x - 350, b.y + 50, b.x + 350, b.y + 50, 2, 2),
    (350 - 36 - 2) / 700,
  );
  assert.equal(
    sweptContact(
      target,
      b.x - 350,
      target.top + 2,
      b.x + 350,
      target.top + 2,
      2,
      2,
    ),
    Infinity,
  );
}
for (const [x, hit] of [
  [534, true],
  [537, false],
]) {
  const { match, a, b } = scenario(0, "base");
  b.x = x;
  match.waves.push({
    owner: 0,
    attack: "wave",
    x: 490,
    y: 95,
    vx: 16000,
    age: 100,
    life: 10,
    rx: 4,
    ry: 6,
    originX: a.x,
    originY: 0,
    maxReach: 100,
    maxVertical: 220,
  });
  match.updateWaves();
  assert.equal(
    b.hp < 1000,
    hit,
    "last projectile sweep at its range cap, against the leading edge",
  );
  assert.equal(match.waves.length, 0);
}
for (const facing of [-1, 1]) {
  const { match, a, b } = scenario(0, "base", facing);
  b.character = 2;
  b.penguin = { ms: 8000 };
  b.attack = "penguinCry";
  b.attackMs = MOVES.penguinCry.start;
  match.spawnWave(0, "wave");
  match.updateWaves();
  assert.equal(match.waves.length, 1);
  const reply = match.waves[0];
  assert.equal(reply.attack, "penguinCryWave");
  assert.equal(reply.age, 0);
  assert.equal(reply.life, MOVES[reply.attack].lifetime);
  match.advance(match.freeze);
  assert.equal(reply.age, 0);
  match.advance(10);
  assert.equal(a.hp, 1000 - MOVES[reply.attack].damage);
  assert.equal(b.hp, 1000);
  assert.equal(match.waves.length, 0);
}
for (const height of [20, 26]) {
  const { match, a, b } = scenario(0, "base");
  match.setTerrain({
    ground: [
      { x: a.x, y: 0 },
      { x: b.x, y: height },
    ],
    platforms: [],
  });
  match.advance(120, { left: true, throw: true });
  assert.equal(b.hp < 1000, height <= 25, "throw elevation limit");
  assert.equal(a.x, height <= 25 ? 492 : 400);
  assert.equal(a.y, match.floorHeight(a.x));
  assert.ok(match.grounded(a));
  assert.ok(Math.abs(b.y - match.floorHeight(b.x)) < 0.1);
}
{
  const { step, until, a } = scenario(0, "base");
  step({ light: true });
  until(() => a.attackMs === 300, "late J");
  step({ light: true });
  until(() => a.attackMs === 0, "new opener");
  assert.equal(a.attack, "light", "a closed cancel window cannot start Jab2");
}
{
  const { step, until, a } = scenario(0, "base");
  step({ light: true });
  until(() => a.contact, "first hit");
  step({ crouch: true });
  step({ crouch: true, right: true });
  // The network may still latch down when J was pressed with only forward held.
  step({
    light: true,
    right: true,
    crouch: true,
    pressDirections: { light: { right: true } },
  });
  until(() => a.attack === "uppercut" && a.contact, "latched quarter circle");
}
{
  const { step, until, a, match } = scenario(0, "base");
  step({ light: true });
  until(() => a.contact && !match.freeze, "first hit resumes");
  step({ light: true });
  match.advance(100, { unified: true, crouch: true });
  assert.equal(a.attack, "anonJab2");
  assert.equal(
    a.attackCrouch,
    false,
    "late down cannot change buffered standing J",
  );
}
function brawl(delay) {
  const match = new Match({
    mode: "duel",
    format: "3ffa",
    teams: [
      [0, 1, 2],
      [1, 2, 3],
      [2, 3, 4],
    ],
  });
  match.start();
  match.advance(match.phaseMs);
  match.drainEvents();
  const [a, b, c] = match.fighters;
  a.x = 400;
  a.energy = 100;
  b.x = c.x = 492;
  match.setTerrain({ platforms: [{ left: 470, right: 650, height: 154 }] });
  c.y = 154;
  c.wakeInvuln = delay;
  return match;
}
for (const delay of [0, 100, 140, 150]) {
  const match = brawl(delay);
  match.advance(90, { light: true });
  const replay = Object.assign(
    new Match(match.options),
    JSON.parse(JSON.stringify(match)),
  );
  match.advance(500);
  for (let i = 0; i < 50; i++) replay.advance(10);
  assert.deepEqual(
    JSON.parse(JSON.stringify(match)),
    JSON.parse(JSON.stringify(replay)),
  );
  const hits = match.drainEvents().filter((e) => e.type === "hit");
  assert.deepEqual(
    hits.map((e) => e.target),
    delay <= 140 ? [1, 2] : [1],
  );
  for (const hit of hits) {
    assert.equal(hit.combo, 1);
    assert.equal(hit.damage, hits[0].damage);
    assert.ok(
      hit.y >= boxes[0].base[0][2] && hit.y <= boxes[0].base[0][3],
      "contact stays in the limb even for a raised opponent",
    );
  }
}
{
  const match = brawl(150);
  match.advance(1400, { rush: true });
  const hits = match.drainEvents().filter((e) => e.type === "hit");
  const sequence = (target) =>
    hits.filter((e) => e.target === target).map((e) => [e.damage, e.combo]);
  assert.equal(hits.length, 6, "three pulses per target");
  assert.deepEqual(sequence(1), sequence(2));
  assert.deepEqual(match.fighters[0].hitMarks, [0, 1, 2]);
}
for (const nearest of [1, 2]) {
  const match = brawl(0);
  match.setTerrain(null);
  for (const side of [1, 2]) {
    match.fighters[side].x = side === nearest ? 490 : 580;
    match.fighters[side].y = 0;
  }
  match.advance(150, { throw: true });
  const hits = match.drainEvents().filter((event) => event.type === "hit");
  assert.deepEqual(
    hits.map((hit) => hit.target),
    [nearest],
    "closest throw wins",
  );
}
console.log(
  `Verified ${strikeWindows} mirrored strike windows, ${chains} motion combos and ${chains} hitstop jab chains, guards, parries, slopes, brawl contacts and replay.`,
);
