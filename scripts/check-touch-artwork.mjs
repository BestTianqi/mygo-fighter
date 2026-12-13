import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { evaluate } from "./kernel.mjs";

const panel = "frontend/src/pages/GamePage/components/BattlePanel";
const { TouchActionIcon } = await evaluate(panel + "/TouchActionIcon.tsx", [
  "TouchActionIcon",
]);
const { touchActionIconFor } = await evaluate(
  panel + "/functions/touchActionIconFor.ts",
  ["touchActionIconFor"],
);
const { stickDirections } = await evaluate(
  panel + "/functions/stickDirections.ts",
  ["stickDirections"],
);
const { BANDS } = await evaluate("frontend/src/game/bands/index.ts", ["BANDS"]);
const { MOVES, Match } = await evaluate("frontend/src/game/engine.ts", [
  "MOVES",
  "Match",
]);
const { KEYS1 } = await evaluate("frontend/src/game/controls.ts", ["KEYS1"]);
const { actions } = await evaluate("frontend/src/game/objects/Input.ts", [
  "actions",
]);
const { compactInput } = await evaluate("frontend/src/game/inputCodec.ts", [
  "compactInput",
]);
const { NetworkInputs } = await evaluate("frontend/src/game/NetworkInputs.ts", [
  "NetworkInputs",
]);
let forms = 0,
  icons = 0;
for (const band of BANDS)
  for (const character of band.characters) {
    const base = { character: character.id };
    const variants = band.forms.map((form) => ({
      ...base,
      stageForm: form === "stage",
    }));
    // MyGO's optional Penguin transformation shares the base roster entry.
    if (!band.transform && band.schemeFor(base).transform)
      variants.push({ ...base, stageForm: false, penguin: true });
    for (const fighter of variants) {
      forms++;
      const actions = [
        "light",
        "heavy",
        "dash",
        "skill1",
        "skill2",
        "skill3",
        "super",
      ];
      if (band.schemeFor(fighter).transform) actions.push("transform");
      for (const action of actions) {
        const index = ["skill1", "skill2", "skill3"].indexOf(action);
        const move =
          index < 0 ? undefined : MOVES[band.schemeFor(fighter).base[index]];
        const icon = TouchActionIcon({
          action: touchActionIconFor(action, move),
        });
        assert.equal(icon.type, "svg");
        assert.equal(icon.props.children.type, "path");
        assert.match(icon.props.children.props.d, /^M/);
        assert.ok(KEYS1[action] && actions.includes(action));
        icons++;
      }
    }
  }
assert.equal(KEYS1.dash, "KeyL");
assert.ok(!("blink" in KEYS1));
const idle = new Set();
assert.deepEqual(stickDirections(0.1, -0.1, idle), idle);
const low = stickDirections(-0.7, 0.7, idle);
assert.deepEqual(low, new Set([KEYS1.left, KEYS1.crouch]));
assert.deepEqual(stickDirections(-0.22, 0.23, low), low);
assert.deepEqual(stickDirections(0, 0, low), idle);
assert.deepEqual(
  stickDirections(0.7, -0.7, idle),
  new Set([KEYS1.right, KEYS1.jump]),
);

const boundary = await readFile(
  new URL(
    "../backend/src/main/scala/services/rooms/objects/PlayerInput.scala",
    import.meta.url,
  ),
  "utf8",
);
const allowed = boundary.match(/val actions[^=]*= Vector\(([^)]*)\)/)[1];
assert.deepEqual(
  new Set([...allowed.matchAll(/"([a-z0-9]+)"/g)].map((m) => m[1])),
  new Set(actions),
);
for (const action of ["blink", "dash"]) {
  const match = new Match({
    mode: "duel",
    characters: [0, 1],
    rules: { freeDash: true },
  });
  match.start();
  match.phase = "fighting";
  const player = match.fighters[0];
  const initial = player.x;
  const wire = new NetworkInputs();
  const tap = compactInput({
    [action]: true,
    pressIds: { [action]: 1 },
    pressDirections: { [action]: { left: true } },
  });
  wire.receive(0, 1, tap);
  wire.receive(0, 2, { ...tap, [action]: false });
  wire.advance(match, 10);
  assert.ok(
    player.x < initial,
    action + " preserves the captured direction after key up",
  );
}
console.log(
  `Verified ${icons} gesture icons across ${forms} forms, stick thresholds and network movement.`,
);
