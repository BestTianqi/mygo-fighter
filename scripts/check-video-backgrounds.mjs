import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";

const bundle = await build({
  stdin: {
    contents: `import { createElement } from "react";
      import { renderToStaticMarkup } from "react-dom/server";
      import { FinishBackground } from "./frontend/src/pages/GamePage/components/BattlePanel/FinishBackground";
      import { FinishOverlay } from "./frontend/src/pages/GamePage/components/BattlePanel/FinishOverlay";
      export { GameRuntime } from "./frontend/src/pages/GamePage/runtime/GameRuntime";
      export { finishMotion } from "./frontend/src/pages/GamePage/components/BattlePanel/functions/finishMotion";
      export const render = (props) => renderToStaticMarkup(createElement(FinishBackground, props));
      export const renderFinish = (props) => renderToStaticMarkup(createElement(FinishOverlay, props));`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  write: false,
});
const module = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
  createRequire(import.meta.url),
  module,
  module.exports,
);
const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
const props = {
  src: "/media/test.mp4",
  timeMs: 100,
  paused: false,
};
const originalMatchMedia = globalThis.matchMedia;
let reducedMotion = false;
globalThis.matchMedia = () => ({ matches: reducedMotion });
const finishProps = (age, side = 0, ultimate = true) => ({
  className: "",
  assets: {
    ultimateFinishes: {
      0: { normal: { art: "/art.webp", video: "/finish.mp4" } },
    },
    finishArts: { 0: "/art.webp" },
  },
  view: {
    phase: "roundOver",
    phaseMs: 2500 - age,
    paused: false,
    finishVideoMs: age,
    teamRemaining: [2, 1],
    wins: [0, 0],
    roundEnd: {
      tick: 42,
      winner: side,
      fighters: [{ character: 0 }, { character: 0 }],
      finisher: ultimate ? { character: 0, side, attack: "anonSuper" } : null,
    },
  },
});
try {
  for (const userAgent of [
    "Mozilla/5.0 (Linux; Android 14) baiduboxapp/13.0",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile baiduboxapp/13.0",
    "Mozilla/5.0 (Linux; Android 14) baidubrowser/6.0",
  ]) {
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { userAgent },
    });
    const html = module.exports.render(props);
    assert.ok(
      !html.includes("<video"),
      "Baidu backgrounds must not create a native media element",
    );
    assert.ok(
      !html.includes("test.mp4"),
      "Baidu must not load background videos",
    );
    const finish = module.exports.renderFinish(finishProps(1400));
    assert.ok(!finish.includes("<video"));
    assert.ok(
      !finish.includes("data-finish-foreground") && !finish.includes("<img"),
      "Baidu never replaces the disabled video with a portrait entrance",
    );
  }
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { userAgent: "Mozilla/5.0 Chrome/130.0 Safari/537.36" },
  });
  // A combat snapshot retains the last cast for the rest of the round.
  // A missing "ended" event, a still image or a late snapshot must not pin it.
  for (const media of [{ video: "/clip.mp4" }, { motionArt: true }]) {
    const cast = {
      id: 10,
      side: 0,
      character: 1,
      attack: "soyoSuper",
      form: "normal",
      elapsedMs: 1100,
    };
    let owner;
    const runtime = Object.assign(
      Object.create(module.exports.GameRuntime.prototype),
      {
        match: { round: 1, phase: "fighting", superCasts: [cast, null] },
        assets: {
          memeSkills: { 1: { slots: { p: { ...media, duration: 2.6 } } } },
          ultimateFinishes: { 1: { normal: { art: "/art.webp" } } },
        },
        lan: { connected: false },
        audio: {
          syncSupers(_casts, _round, active) {
            owner = active;
          },
        },
        view: { cutins: [null, null] },
        superVideos: new Map(),
        listeners: new Set(),
      },
    );
    runtime.syncSupers();
    assert(runtime.view.cutins[0] && owner === cast);
    cast.elapsedMs = 2600;
    runtime.syncSupers();
    assert.deepEqual(runtime.view.cutins, [null, null]);
    assert.equal(owner, null, "release the exclusive sound channel");
    assert(
      runtime.match.superCasts[0] === cast,
      "presentation must not mutate combat",
    );
    cast.elapsedMs = 2400;
    runtime.syncSupers();
    assert.equal(
      runtime.view.cutins[0],
      null,
      "late correction cannot reopen it",
    );
    cast.id++;
    runtime.syncSupers();
    assert(
      runtime.view.cutins[0],
      "repeated activation has an independent clock",
    );
  }
  const html = module.exports.render(props);
  assert.ok(
    html.includes("<video"),
    "ordinary browsers keep original video playback",
  );
  assert.ok(/playsinline/i.test(html));
  assert.ok(
    !/blur-|brightness-|scale-110/.test(html),
    "finish video remains sharp and unzoomed",
  );
  assert.ok(
    html.includes("object-contain"),
    "finish video preserves its full frame",
  );
  for (const side of [0, 1]) {
    for (const reduced of [false, true]) {
      reducedMotion = reduced;
      for (const age of [0, 239, 500, 701, 999, 1000, 1100, 1800, 2200]) {
        const finish = module.exports.renderFinish(finishProps(age, side));
        assert.ok(
          finish.includes('data-finish-background="true"'),
          `scene missing at ${age}ms`,
        );
        assert.doesNotMatch(
          finish,
          /data-finish-foreground|<img|<svg|ULTIMATE FINISH|clip-path/,
        );
      }
      const lite = finishProps(0, side);
      lite.assets.edition = "lite";
      assert.equal(module.exports.renderFinish(lite), "");
      const subtitled = finishProps(1200, side);
      subtitled.assets.ultimateFinishes[0].normal = {
        video: "/subtitled.mp4",
        line: "Test line",
        embeddedSubtitles: true,
      };
      const original = module.exports.renderFinish(subtitled);
      assert.match(original, /subtitled\.mp4/);
      assert.doesNotMatch(original, /Test line|data-motion-backdrop|<img/);
      subtitled.assets.ultimateFinishes[0].normal.embeddedSubtitles = false;
      assert.match(module.exports.renderFinish(subtitled), /Test line/);
      const normal = module.exports.renderFinish(
        finishProps(1400, side, false),
      );
      assert.ok(
        normal.includes("data-finish-foreground"),
        "ordinary KO timing retained",
      );
      const delayed = finishProps(2200, side);
      delayed.view.finishVideoMs = null;
      assert.match(
        module.exports.renderFinish(delayed),
        /style="opacity:0[;"]/,
        "queued finish overlay must not cover the continuing super video",
      );
      delayed.view.finishVideoMs = 500;
      const started = module.exports.renderFinish(delayed);
      assert.match(started, /data-finish-background/);
      assert.doesNotMatch(started, /data-finish-foreground|<img/);
      delayed.view.finishVideoMs = 3800;
      assert.ok(
        module.exports.renderFinish(delayed).includes("<video"),
        "long finish videos remain visible while the shared exit waits",
      );
      delayed.view.phaseMs = 150;
      assert.match(
        module.exports.renderFinish(delayed),
        reduced ? /opacity:1/ : /opacity:0.5/,
      );
      const exit = module.exports.finishMotion(150, side, reduced);
      assert.equal(
        exit.phase,
        "exit",
        "shared clock still drives the final exit",
      );
      assert.equal(exit.opacity, reduced ? 1 : 0.5);
    }
  }
  for (const side of [0, 1, 2, null]) {
    const cutins = Array.from({ length: 3 }, (_, i) => ({ video: `${i}.mp4` }));
    const prepared = [];
    const runtime = Object.assign(
      Object.create(module.exports.GameRuntime.prototype),
      {
        match: {
          roundEnd: { finisher: side === null ? null : { side } },
          fighters: [{}, {}, {}],
        },
        renderer: { consume() {} },
        audio: {
          consume() {},
          prepare(match) {
            prepared.push(match);
          },
        },
        input: { clear() {} },
        view: { cutins, finishVideoMs: 2000 },
        finishVideoMs: 2000,
        listeners: new Set(),
      },
    );
    runtime.consume([{ type: "result" }]);
    assert.deepEqual(
      runtime.view.cutins,
      cutins.map((media, i) => (i === side ? media : null)),
      "KO retains only the lethal super background, including three-way battles",
    );
    assert.equal(runtime.finishVideoMs, null);
    assert.equal(runtime.view.finishVideoMs, null);
    runtime.consume([{ type: "roundAdvance" }]);
    assert.deepEqual(runtime.view.cutins, [null, null, null]);
    assert.deepEqual(
      prepared,
      [runtime.match],
      "warm the next active fighters once",
    );
  }
} finally {
  globalThis.matchMedia = originalMatchMedia;
  if (original) Object.defineProperty(globalThis, "navigator", original);
  else delete globalThis.navigator;
}
console.log(
  "Verified continuous super-to-finish playback, unobstructed finish scenes, shared exits and Baidu video suppression.",
);
