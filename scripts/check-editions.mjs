import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { evaluate } from "./kernel.mjs";
import { mediaUrls } from "./web-catalog.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = async (path) => JSON.parse(await readFile(path, "utf8"));
const raw = await read(join(root, "frontend/public/assets.json"));
const { presentationFor } = await evaluate(
  "frontend/src/pages/GamePage/functions/presentationFor.ts",
  ["presentationFor"],
);
const { schemeFor } = await evaluate("frontend/src/game/controls.ts", [
  "schemeFor",
]);
const { AudioDirector } = await evaluate(
  "frontend/src/pages/GamePage/runtime/audio/AudioDirector.ts",
  ["AudioDirector"],
);
const { prepareSuperVideos, rotateSuperVideos } = await evaluate(
  "frontend/src/pages/GamePage/runtime/display/prepareSuperVideos.ts",
  ["prepareSuperVideos", "rotateSuperVideos"],
);
const { superStageTransition } = await evaluate(
  "frontend/src/pages/GamePage/functions/superStageTransition.ts",
  ["superStageTransition"],
);
const size = async (dir) => {
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name);
    total += entry.isDirectory() ? await size(file) : (await stat(file)).size;
  }
  return total;
};

function atlasCheck(node, original) {
  if (!node || typeof node !== "object") return;
  if (typeof node.atlas === "string") {
    for (const key of ["frames", "actionFrames"]) {
      const props = (list) => list?.map(({ x, y, ...pose }) => pose);
      assert.deepEqual(
        props(node[key]),
        props(original[key]),
        "packed frames must retain extents, timing and pivots",
      );
    }
  } else
    for (const [key, v] of Object.entries(node)) atlasCheck(v, original[key]);
}
const editions = {};
for (const variant of ["full", "lite"]) {
  const folder = join(root, "output/editions/MyGO-Fighter-" + variant);
  const web = join(folder, "frontend/dist");
  const { toolchainRoots } = await import(
    pathToFileURL(join(folder, "scripts", "java.mjs"))
  );
  const ownTools = join(folder, "output/toolchain");
  const sharedTools = join(root, "output/toolchain");
  assert.deepEqual(toolchainRoots(undefined, ""), [ownTools, sharedTools]);
  const detached = join(root, "output", "other", variant);
  assert.deepEqual(toolchainRoots(detached, ""), [
    join(detached, "output/toolchain"),
  ]);
  assert.deepEqual(toolchainRoots(detached, sharedTools), [
    join(detached, "output/toolchain"),
    sharedTools,
  ]);
  const bundle = await read(join(folder, "edition.json"));
  assert.equal(bundle.edition, variant);
  for (const [path, name] of Object.entries(bundle.imports)) {
    assert(
      (await readFile(join(root, path))).equals(
        await readFile(join(web, "assets", name)),
      ),
    );
  }
  const bytes = await size(folder);
  assert(
    bytes <= 50_000_000 && (await stat(folder + ".zip")).size <= 50_000_000,
  );
  const a = await read(join(web, "assets.json"));
  editions[variant] = a;
  assert.equal(a.edition, variant);
  assert.deepEqual(
    a.stages.map((s) => s.terrain),
    raw.stages.map((s) => s.terrain),
  );
  for (const k of [
    "memeVoices",
    "penguinVoices",
    "soyoVoices",
    "summonVoices",
    "transformMusic",
  ])
    assert.deepEqual(a[k], raw[k]);
  const { showcaseArts, previewCloseups, resultFocus, ...otherAssets } = a;
  assert.deepEqual(
    Object.keys(previewCloseups),
    Object.keys(raw.ultimateFinishes),
  );
  for (const [id, forms] of Object.entries(previewCloseups)) {
    assert.deepEqual(
      Object.keys(forms).sort(),
      Object.keys(showcaseArts[id]).sort(),
    );
    for (const { src, focus } of Object.values(forms)) {
      assert.match(src, /^\/media\/[a-f0-9]{20}\.webp$/);
      assert(Number.isFinite(focus) && focus >= 0 && focus <= 1);
    }
  }
  atlasCheck(otherAssets, raw);
  for (const [id, forms] of Object.entries(raw.ultimateFinishes)) {
    assert.deepEqual(Object.keys(showcaseArts[id]), Object.keys(forms));
    for (const url of [
      ...Object.values(showcaseArts[id]),
      ...Object.values(previewCloseups[id]).map((item) => item.src),
    ]) {
      const image = await readFile(join(web, url.slice(1)));
      assert.equal(image.toString("ascii", 8, 12), "WEBP");
      const header = image.toString("ascii", 12, 16);
      const width =
        header === "VP8X"
          ? image.readUIntLE(24, 3) + 1
          : image.readUInt16LE(26) & 0x3fff;
      assert(width >= 1280, "HD showcase for " + id);
    }
  }
  assert.notEqual(showcaseArts[2].normal, showcaseArts[2].penguin);
  assert.equal(a.previewCloseups[1].normal.src, showcaseArts[1].normal);
  const oldPaintings = new Set(
    Object.values(raw.ultimateFinishes).flatMap((forms) =>
      Object.values(forms).map((scene) => scene.art),
    ),
  );
  assert(!a.finishArts && !a.uikaFinishArt && !a.soyoFinishArt);
  for (const [id, forms] of Object.entries(showcaseArts)) {
    for (const [form, src] of Object.entries(forms)) {
      assert(!oldPaintings.has(src), "Unreviewed victory painting " + src);
      const focus = resultFocus[id][form];
      assert(Number.isFinite(focus) && focus >= 0 && focus <= 1);
    }
    if (forms.stage) assert.notEqual(forms.stage, forms.normal);
  }
  assert.notEqual(previewCloseups[2].normal.src, showcaseArts[2].normal);
  const refs = mediaUrls(a);
  const files = await readdir(join(web, "media"));
  assert.deepEqual(
    new Set(files.map((s) => "/media/" + s)),
    refs,
    "no orphan or missing files",
  );
  for (const file of files) {
    const hash = createHash("sha256")
      .update(await readFile(join(web, "media", file)))
      .digest("hex");
    assert.equal(file.split(".")[0], hash.slice(0, 20));
  }
  const films = files.filter((s) => s.endsWith(".mp4"));
  if (variant === "lite") {
    assert.equal(films.length, 0);
    assert(!a.finishVoices && !a.ultimateFinishes && !a.soyoSuperVideo);
    assert(!JSON.stringify(a).includes("motionArt"));
    const warm = await prepareSuperVideos(
      a,
      { characters: [0, 6] },
      new AbortController().signal,
      () => {},
    );
    assert.equal(warm.size, 0);
    const director = new AudioDirector(a);
    assert.deepEqual(
      director.updateFinish(
        { tick: 2, finisher: { character: 1, side: 0 } },
        10,
        false,
      ),
      { complete: true, videoMs: null },
    );
    assert.equal(director.finish, null);
    director.dispose();
  } else {
    const approved = await read(
      join(root, "assets/optimized-web/cinema/manifest.json"),
    );
    const clips = approved.entries.filter((row) => row.mode === "film");
    const review = new Map(approved.entries.map((row) => [row.source, row]));
    const videoUrls = new Set(
      approved.entries.map((row) =>
        row.mode === "original" ? row.source : row.output,
      ),
    );
    assert.deepEqual(new Set(films.map((file) => "/media/" + file)), videoUrls);
    assert(clips.length > 0);
    for (const row of clips) {
      assert(refs.has(row.output) && !refs.has(row.source));
      assert(
        row.height >= 720 &&
          row.width * 9 === row.height * 16 &&
          row.segments.length > 0,
      );
    }
    for (const [id, forms] of Object.entries(raw.ultimateFinishes)) {
      for (const [form, base] of Object.entries(forms)) {
        const finish = a.ultimateFinishes[id][form];
        assert.equal(finish.voice, base.voice);
        assert.equal(finish.durationMs, base.durationMs);
        assert.equal(
          finish.line,
          id === "1" ? "所以我要亲手结束它" : base.line,
        );
        assert.equal(finish.art, a.showcaseArts[id][form]);
        assert(finish.video && !finish.motionArt);
        const row = review.get(base.video);
        assert.equal(finish.video, row.output ?? base.video);
        assert.equal(!!finish.embeddedSubtitles, !!row.embeddedSubtitles);
        if (["10", "11", "13", "14"].includes(id)) {
          assert.equal(row.mode, "portrait");
          assert.equal(
            row.sourceSha256.slice(0, 20),
            base.video.split("/").at(-1).split(".")[0],
          );
        }
        if (id === "12" || id === "15") {
          assert.equal(finish.video, base.video);
          assert(finish.embeddedSubtitles);
        }
      }
    }
  }
  console.log(
    variant,
    bytes,
    "bytes including source,",
    refs.size,
    "verified files,",
    films.length,
    "films",
  );
}

// Exercise decoder rotation across a wheel change, with a live survivor.
{
  const old = globalThis.document;
  const videos = [];
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, "video");
      const video = Object.assign(new EventTarget(), {
        pause() {
          this.paused = true;
        },
        removeAttribute() {
          this.src = "";
        },
        load() {
          if (this.src)
            queueMicrotask(() => this.dispatchEvent(new Event("loadeddata")));
        },
      });
      videos.push(video);
      return video;
    },
  };
  try {
    const config = {
      characters: [0, 1],
      teams: [
        [0, 2, 3],
        [1, 4, 5],
      ],
    };
    const controller = new AbortController();
    let map = await prepareSuperVideos(
      editions.full,
      config,
      controller.signal,
      () => {},
    );
    const survivor = editions.full.ultimateFinishes[1].normal.video;
    const departed = editions.full.ultimateFinishes[0].normal.video;
    const next = editions.full.ultimateFinishes[2].normal.video;
    const retained = map.get(survivor);
    const discarded = map.get(departed);
    assert(retained && discarded && !map.has(next));
    config.characters[0] = 2;
    await rotateSuperVideos(
      editions.full,
      config,
      map,
      controller.signal,
      (m) => {
        map = m;
      },
    );
    assert(map.has(next) && !map.has(departed));
    assert(discarded.paused && discarded.src === "");
    assert.equal(map.get(survivor), retained);
    assert(!retained.paused);
    config.characters[0] = 3;
    const pending = rotateSuperVideos(
      editions.full,
      config,
      map,
      controller.signal,
      (m) => {
        map = m;
      },
    );
    controller.abort();
    await pending;
    assert.equal(map.get(survivor), retained);
    assert.equal(
      videos.filter((v) => v.src).length,
      map.size,
      "no stale decoders after cancellation",
    );
  } finally {
    if (old) globalThis.document = old;
    else delete globalThis.document;
  }
}

let count = 0;
for (const [id, forms] of Object.entries(raw.ultimateFinishes)) {
  for (const form of Object.keys(forms)) {
    const identity = {
      character: Number(id),
      penguin: form === "penguin",
      stageForm: form === "stage",
    };
    const attack = schemeFor(identity).super;
    const [base, full, lite] = [raw, editions.full, editions.lite].map((a) =>
      presentationFor(a, identity, attack),
    );
    assert(
      base?.voice && full?.voice === base.voice && lite?.voice === base.voice,
    );
    assert.equal(base.duration, lite.duration);
    assert.equal(base.duration, full.duration);
    assert(full.video && !full.backdrop);
    assert(!lite.video && !lite.videoRef && !lite.backdrop);
    if (identity.penguin || identity.character >= 10)
      assert.equal(full.video, base.video);
    const cast = { side: 0, id: 42, attack, elapsedMs: 600 };
    assert.equal(
      superStageTransition([cast], [full], "fighting").showVideo,
      true,
    );
    assert.deepEqual(superStageTransition([cast], [lite], "fighting"), {
      showVideo: false,
      stageOpacity: 1,
      blackOpacity: 0,
    });
    count++;
  }
}
console.log(
  "Verified supers, voice timing, transitions and KO policy for",
  count,
  "forms.",
);
