import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { evaluate } from "./kernel.mjs";

const rendering = "frontend/src/pages/GamePage/runtime/rendering/";
const { CanvasRenderer } = await evaluate(`${rendering}CanvasRenderer.ts`, [
  "CanvasRenderer",
]);
const { Match, MOVES } = await evaluate("frontend/src/game/engine.ts", [
  "Match",
  "MOVES",
]);
const { FighterProjection } = await evaluate(
  `${rendering}FighterProjection.ts`,
  ["FighterProjection"],
);
const { createAnimator } = await evaluate(
  `${rendering}animation/createAnimator.ts`,
  ["createAnimator"],
);
const { createStageRenderer } = await evaluate(
  `${rendering}createStageRenderer.ts`,
  ["createStageRenderer"],
);
const { retainRenderImage, releaseRenderImage } = await evaluate(
  `${rendering}RenderImage.ts`,
  ["retainRenderImage", "releaseRenderImage"],
);
const assets = JSON.parse(
  await readFile(new URL("../frontend/public/assets.json", import.meta.url)),
);
const originals = new Map(
  ["Image", "createImageBitmap", "document"].map((key) => [
    key,
    Object.getOwnPropertyDescriptor(globalThis, key),
  ]),
);
const created = [];
const hints = new Set();
globalThis.document = {
  head: {
    append(link) {
      hints.add(link);
    },
  },
  createElement(tag) {
    assert.equal(tag, "link");
    return {
      remove() {
        hints.delete(this);
      },
    };
  },
};
let decode = () => Promise.resolve();
let failLoad = false;
class FakeImage {
  width = 100;
  height = 200;
  decode() {
    return decode(this.url);
  }
  set src(url) {
    this.url = url;
    queueMicrotask(() => (failLoad ? this.onerror() : this.onload()));
  }
  constructor() {
    created.push(this);
  }
}
const bitmap = (width = 100, height = 200) => ({
  width,
  height,
  closed: 0,
  close() {
    this.closed++;
  },
});
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => (resolve = done));
  return { promise, resolve };
};
const flush = () => new Promise((resolve) => setImmediate(resolve));
// Exercise the real loading, preparation, eviction and disposal methods without
// constructing a canvas or running the combat renderer in a second browser.
const renderer = () => {
  const instance = Object.create(CanvasRenderer.prototype);
  Object.assign(instance, {
    assets,
    images: new Map(),
    loading: new Map(),
    disposed: false,
    prepareId: 0,
    projections: [],
    spriteCache: { clear() {}, get: (_, sprite) => sprite },
    resizeObserver: { disconnect() {} },
    scene: { reset() {} },
    context: {
      drawImage(image) {
        assert(image, "prepare must not warm a missing/disposed image");
      },
    },
  });
  return instance;
};
async function check(name, run) {
  created.length = 0;
  decode = () => Promise.resolve();
  failLoad = false;
  globalThis.Image = FakeImage;
  globalThis.createImageBitmap = async () => bitmap();
  await run();
  console.log("PASS", name);
}

try {
  await check(
    "settled backdrop is cached at display resolution, never across a pan, shake or resize",
    () => {
      let rasterized = 0,
        copied = 0;
      const art = bitmap(1600, 900);
      const context = {
        canvas: { width: 1280, height: 720 },
        save() {},
        restore() {},
        resetTransform() {},
        setTransform() {},
        translate() {},
        scale() {},
        clearRect() {},
        fillRect() {},
        createLinearGradient: () => ({ addColorStop() {} }),
        drawImage(image) {
          if (image === art) rasterized++;
          else copied++;
        },
      };
      const buffer = { getContext: () => ({ ...context, canvas: buffer }) };
      const create = document.createElement;
      document.createElement = () => buffer;
      try {
        const stage = createStageRenderer(
          context,
          {
            stages: [{ ...assets.stages[0], id: "plain" }],
            backgrounds: ["test"],
          },
          () => art,
          true,
        );
        const view = { x: 480, y: 230, zoom: 0.6 };
        for (let i = 0; i < 10; i++) stage.background(0, i, view);
        assert.equal(rasterized, 2);
        assert.equal(copied, 9);
        assert.equal(buffer.width, 1280);
        context.canvas.width = 1600;
        stage.background(0, 11, view);
        assert.equal(buffer.width, 1600);
        assert.equal(rasterized, 3);
        stage.background(0, 12, { ...view, x: 481 });
        stage.background(0, 13, { ...view, x: 481 }, true);
        assert.equal(rasterized, 5);
        assert.equal(copied, 10);
        stage.reset();
        assert.equal(buffer.width, 0);
      } finally {
        document.createElement = create;
      }
    },
  );

  await check(
    "paused frames redraw on resume, resize and video transitions",
    () => {
      const instance = renderer();
      const match = new Match({ mode: "duel" });
      match.start();
      match.setPaused(true);
      let draws = 0;
      instance.scene.draw = () => {
        draws++;
      };
      instance.canvas = { width: 960, height: 540 };
      instance.context = { setTransform() {}, clearRect() {} };
      instance.syncRenderQuality = instance.recordRenderCost = () => {};
      instance.targetRenderScale = () => 1;
      instance.resetCorrection();
      for (let i = 0; i < 120; i++) instance.draw(match, 8);
      assert.equal(draws, 1);
      instance.draw(match, 8, true);
      assert.equal(draws, 2);
      instance.canvas.width = 100;
      instance.draw(match, 8, true);
      assert.equal(draws, 3);
      match.setPaused(false);
      instance.draw(match, 8, true);
      assert.equal(draws, 4);
      instance.dispose();
    },
  );

  await check(
    "high refresh movement samples committed steps without changing combat",
    () => {
      for (const hz of [60, 120, 144]) {
        const match = new Match({ mode: "duel" });
        match.start();
        match.advance(match.phaseMs);
        const f = match.fighters[0];
        const projection = new FighterProjection(f);
        projection.update(match, f.hp);
        let prior = f.x;
        for (let i = 0; i < hz / 2; i++) {
          match.advance(1000 / hz, { left: true });
          const before = structuredClone(f);
          projection.update(match, f.hp);
          if (i > 2)
            assert.ok(
              Math.abs(projection.fighter.x - prior - f.vx / hz) < 1e-6,
              `constant velocity at ${hz}Hz`,
            );
          prior = projection.fighter.x;
          assert.deepEqual(f, before);
        }
        for (const [field, value] of [
          ["freeze", 10],
          ["superIntro", {}],
          ["paused", true],
        ]) {
          const previous = match[field];
          match[field] = value;
          projection.update(match, f.hp);
          assert.equal(projection.fighter.x, f.x, field);
          match[field] = previous;
        }
        projection.update(match, 42, { x: 37, y: 16 });
        assert.equal(projection.fighter.x, 37);
        assert.equal(projection.fighter.y, 16);
        assert.equal(projection.fighter.hp, 42);
        assert.notEqual(f.hp, 42);
        f.attack = "uppercut";
        f.attackMs = MOVES.uppercut.start;
        projection.update(match, f.hp);
        assert.equal(projection.fighter.x, f.x, "a strike never lags motion");
        assert.equal(projection.fighter.attackMs, f.attackMs);
      }
    },
  );

  await check(
    "ground interpolation follows painted slopes and stops at walls",
    () => {
      for (const stage of assets.stages) {
        const match = new Match({ mode: "duel", terrain: stage.terrain });
        match.phase = "fighting";
        const f = match.fighters[0];
        const projection = new FighterProjection(f);
        projection.update(match, f.hp);
        for (let i = 0; i < 380; i++) {
          match.advance(1000 / 120, { left: true });
          projection.update(match, f.hp);
          const shown = projection.fighter;
          assert.equal(shown.y, match.floorHeight(shown.x), stage.id);
        }
        assert.equal(projection.fighter.x, f.x, stage.id + " wall");
      }
    },
  );

  await check(
    "contact cel and KO impact read the live fighter through the projection",
    async () => {
      const instance = renderer();
      instance.animate = createAnimator();
      await instance.prepare({ characters: [0, 1], settings: { arena: 0 } });
      const match = new Match({ mode: "duel", characters: [0, 1] });
      match.phase = "fighting";
      const live = match.fighters[0];
      const projection = new FighterProjection(live);
      const visual = Object.create(match);
      visual.fighters = [projection.fighter, match.fighters[1]];
      const drawn = () => {
        projection.update(match, live.hp);
        return instance.sprite(visual, 0).frame;
      };
      const contact = assets.strikeAtlases[0].base.frames[3];
      live.attack = "uppercut";
      live.attackMs = MOVES.uppercut.start - 10;
      assert.notEqual(drawn(), contact);
      live.attackMs = MOVES.uppercut.start;
      assert.equal(drawn(), contact);
      live.attackMs = MOVES.uppercut.end;
      assert.equal(drawn(), contact);
      live.attackMs += 10;
      assert.notEqual(drawn(), contact);
      live.attackMs = MOVES.uppercut.start;
      match.fighters[1].hp = 0;
      match.endRound();
      live.attack = null;
      assert.equal(drawn(), contact, "KO keeps the recorded impact cel");
      instance.dispose();
    },
  );

  await check(
    "large rosters pin only active and next sheets, including rollback",
    async () => {
      const instance = renderer();
      const teams = [
        [0, 1, 2],
        [3, 4, 5],
      ];
      await instance.prepare({
        characters: [0, 3],
        teams,
        settings: { arena: 0 },
      });
      const active = assets.anonActions.atlas;
      const reserve = assets.tomoriActions.atlas;
      const current = instance.imageFor(active);
      assert.equal(current.closed, 0);
      assert(instance.imageFor(reserve) instanceof FakeImage);
      instance.teamArt.update([{ character: 1 }, { character: 3 }]);
      await flush();
      assert.equal(current.closed, 1);
      assert(instance.imageFor(active) instanceof FakeImage);
      const next = instance.imageFor(reserve);
      assert.equal(next.closed, 0);
      instance.teamArt.update([{ character: 0 }, { character: 3 }]);
      await flush();
      assert.equal(next.closed, 1);
      assert.equal(instance.imageFor(active).closed, 0);
      const gate = deferred();
      globalThis.createImageBitmap = () => gate.promise;
      instance.teamArt.update([{ character: 1 }, { character: 3 }]);
      const late = bitmap();
      instance.dispose();
      gate.resolve(late);
      await flush();
      assert.equal(late.closed, 1);
      assert.equal(current.closed, 1);
      assert.equal(instance.images.size, 0);
      globalThis.createImageBitmap = async () => bitmap();
      const resumed = renderer();
      await resumed.prepare({
        characters: [1, 3],
        teams,
        settings: { arena: 0 },
      });
      assert(resumed.imageFor(active) instanceof FakeImage);
      assert.equal(resumed.imageFor(reserve).closed, 0);
      resumed.dispose();
    },
  );

  await check(
    "touch teams keep the entrance readable and pin attacks on swap",
    async () => {
      const instance = renderer();
      instance.compact = true;
      await instance.prepare({
        characters: [0, 3],
        teams: [
          [0, 1],
          [3, 4],
        ],
        settings: { arena: 0 },
      });
      const entrance = assets.soyoActions.atlas;
      const special = assets.soyoTensora.atlas;
      const active = instance.imageFor(assets.anonNormals.atlas);
      assert.equal(active.closed, 0);
      assert.equal(instance.imageFor(entrance).closed, 0);
      assert(instance.imageFor(special) instanceof FakeImage);
      instance.teamArt.update([{ character: 1 }, { character: 3 }]);
      await flush();
      assert.equal(active.closed, 1);
      assert.equal(instance.imageFor(special).closed, 0);
      instance.dispose();
    },
  );

  await check(
    "decoded bitmap is retained and cached; concurrent loads share it",
    async () => {
      const instance = renderer();
      const first = instance.load("same.webp");
      assert.equal(instance.load("same.webp"), first);
      const result = await first;
      assert.notEqual(result, created[0]);
      assert.equal(result.closed, 0);
      assert.equal(instance.images.get("same.webp"), result);
      assert.equal(await instance.load("same.webp"), result);
      assert.equal(created.length, 1);
      assert.equal(instance.loading.size, 0);
      instance.dispose();
      instance.dispose();
      assert.equal(
        result.closed,
        1,
        "a retained surface is released exactly once",
      );
      assert.equal(instance.images.size, 0);
    },
  );

  for (const [name, factory] of [
    ["unsupported", undefined],
    ["rejected", () => Promise.reject(new Error("decode unsupported"))],
    [
      "synchronous failure",
      () => {
        throw new Error("bitmap unavailable");
      },
    ],
  ])
    await check(
      `${name} bitmap creation uses the decoded HTML image`,
      async () => {
        globalThis.createImageBitmap = factory;
        const image = new FakeImage();
        assert.equal(await retainRenderImage(image), image);
        releaseRenderImage(image);
        const instance = renderer();
        assert.equal(await instance.load("fallback.webp"), created[1]);
        instance.dispose();
      },
    );

  for (const stage of ["load", "decode"])
    await check(
      `${stage} failure clears in-flight state and allows retry`,
      async () => {
        const instance = renderer();
        if (stage === "load") failLoad = true;
        else decode = () => Promise.reject(new Error("bad decode"));
        await assert.rejects(instance.load("retry.webp"));
        assert.equal(instance.images.size, 0);
        assert.equal(instance.loading.size, 0);
        failLoad = false;
        decode = () => Promise.resolve();
        const result = await instance.load("retry.webp");
        assert.equal(instance.images.get("retry.webp"), result);
        instance.dispose();
      },
    );

  for (const stage of ["decode", "bitmap"])
    await check(
      `dispose during pending ${stage} closes the late bitmap`,
      async () => {
        const gate = deferred();
        const result = bitmap();
        if (stage === "decode") decode = () => gate.promise;
        globalThis.createImageBitmap = () =>
          stage === "bitmap" ? gate.promise : Promise.resolve(result);
        const instance = renderer();
        const pending = instance.load("late.webp");
        await flush();
        instance.dispose();
        gate.resolve(stage === "bitmap" ? result : undefined);
        await pending;
        assert.equal(result.closed, 1);
        assert.equal(instance.images.size, 0);
        assert.equal(instance.loading.size, 0);
        const count = created.length;
        await assert.rejects(instance.load("after-dispose.webp"));
        assert.equal(created.length, count);
      },
    );

  await check(
    "dispose interrupts prepare before subsequent loads and canvas warmup",
    async () => {
      const gate = deferred();
      const surfaces = [];
      decode = () => gate.promise;
      globalThis.createImageBitmap = async () => {
        const result = bitmap();
        surfaces.push(result);
        return result;
      };
      const instance = renderer();
      instance.context.drawImage = () =>
        assert.fail("disposed prepare must not draw");
      const pending = instance.prepare({
        characters: [0, 1],
        settings: { arena: Object.keys(assets.backgrounds)[0] },
      });
      await flush();
      assert.equal(created.length, 2, "loading concurrency stays bounded");
      instance.dispose();
      gate.resolve();
      await pending;
      assert.equal(created.length, 2, "no later batch loads after disposal");
      assert.equal(surfaces.length, 2);
      assert(surfaces.every((surface) => surface.closed === 1));
      await instance.prepare({});
      assert.equal(instance.images.size, 0);
    },
  );

  await check(
    "cancelled or superseded preparation cannot warm or trim the next match",
    async () => {
      const gate = deferred();
      decode = () => gate.promise;
      const instance = renderer();
      let warms = 0;
      instance.context.drawImage = () => {
        warms++;
      };
      const prior = instance.prepare({
        characters: [0, 1],
        settings: { arena: 0 },
      });
      await flush();
      assert.equal(created.length, 2);
      assert.ok(
        hints.size > 2 && hints.size <= 6,
        "compressed requests run ahead of the two decoders",
      );
      instance.cancelPrepare();
      assert.equal(
        hints.size,
        0,
        "leaving preparation drops pending preload hints",
      );
      decode = () => Promise.resolve();
      await instance.prepare({ characters: [3, 4], settings: { arena: 1 } });
      const count = created.length,
        warmed = warms;
      assert(warmed > 0);
      gate.resolve();
      await prior;
      assert.equal(
        created.length,
        count,
        "old preparation stops after its in-flight pair",
      );
      assert.equal(
        warms,
        warmed,
        "old preparation cannot draw over a new match",
      );
      const current = instance.images.get(assets.backgrounds[1]);
      instance.cancelPrepare();
      assert.equal(current.closed, 1);
      assert.equal(
        instance.images.size,
        0,
        "leaving battle releases retained art",
      );
      instance.dispose();
    },
  );

  await check(
    "trimming closes oldest nonrequired images within the memory budget",
    () => {
      const instance = renderer();
      // Each surface represents 256 MiB without allocating actual pixel buffers.
      const retained = bitmap(8192, 8192);
      const oldest = bitmap(8192, 8192);
      const recent = bitmap(4096, 4096);
      instance.images = new Map([
        ["required", retained],
        ["oldest", oldest],
        ["recent", recent],
      ]);
      instance.trimDecodedImages(new Set(["required"]));
      assert.equal(oldest.closed, 1);
      assert.equal(retained.closed, 0);
      assert.equal(recent.closed, 0);
      assert.deepEqual([...instance.images.keys()], ["required", "recent"]);
      instance.dispose();
      assert.equal(oldest.closed, 1, "evicted bitmap is not closed twice");
      assert.equal(retained.closed, 1);
      assert.equal(recent.closed, 1);
    },
  );

  await check(
    "required art above the budget survives while all older art is released",
    () => {
      const instance = renderer();
      const required = bitmap(16384, 8192);
      const old = bitmap();
      instance.images = new Map([
        ["old", old],
        ["required", required],
      ]);
      instance.trimDecodedImages(new Set(["required"]));
      assert.equal(old.closed, 1);
      assert.equal(required.closed, 0);
      assert.deepEqual([...instance.images.keys()], ["required"]);
      instance.dispose();
    },
  );
} finally {
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
}
