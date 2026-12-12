// Publishing is a projection of one catalog. No alternate move data or clocks.
export function mediaUrls(value, urls = new Set()) {
  if (typeof value === "string" && value.startsWith("/media/")) urls.add(value);
  else if (value && typeof value === "object")
    for (const child of Object.values(value)) mediaUrls(child, urls);
  return urls;
}

// The same sheet may be used by several characters or by multiple animation lists.
export function remapFrames(catalog, entries) {
  const layouts = new Map();
  for (const row of entries) {
    if (!row.placements) continue;
    const rects = new Map();
    for (const point of row.placements) {
      const [x, y, w, h, left, top] = point;
      const key = [x, y, w, h].join();
      if (
        point.length !== 6 ||
        !point.every(Number.isInteger) ||
        rects.has(key) ||
        left < 0 ||
        top < 0 ||
        w <= 0 ||
        h <= 0 ||
        left + w > row.width ||
        top + h > row.height
      )
        throw new Error("Invalid packed frame in " + row.source);
      for (const box of rects.values()) {
        if (
          left < box.x + box.w &&
          left + w > box.x &&
          top < box.y + box.h &&
          top + h > box.y
        )
          throw new Error("Overlapping atlas frames in " + row.source);
      }
      rects.set(key, { x: left, y: top, w, h });
    }
    layouts.set(row.source, rects);
  }
  function visit(item) {
    if (!item || typeof item !== "object") return;
    const rects = layouts.get(item.atlas);
    if (rects) {
      for (const frame of [...item.frames, ...(item.actionFrames ?? [])]) {
        const position = rects.get([frame.x, frame.y, frame.w, frame.h].join());
        if (!position) throw new Error("Packed frame missing in " + item.atlas);
        Object.assign(frame, position);
      }
    } else for (const child of Object.values(item)) visit(child);
  }
  visit(catalog);
}

export function projectEdition(input, edition, cinema) {
  if (!["full", "lite"].includes(edition))
    throw new Error("Unknown edition " + edition);
  const data = structuredClone(input);
  data.edition = edition;
  const lite = edition === "lite";
  const lookup = new Map(cinema.map((item) => [item.source, item]));
  function change(scene, skill = false) {
    const src = scene.video ?? data[scene.videoRef];
    if (lite) delete scene.motionArt;
    if (!src) return;
    delete scene.videoRef;
    delete scene.video;
    delete scene.videoRate;
    if (lite) return;
    const entry = lookup.get(src);
    if (entry?.mode === "film" && entry.output) scene.video = entry.output;
    else if (entry?.mode === "art" && skill) scene.video = src;
    else if (entry?.mode === "art") scene.motionArt = true;
    else throw new Error("Missing cinema review for " + src);
  }
  for (const { slots, variants } of Object.values(data.memeSkills))
    for (const entry of [
      ...Object.values(slots ?? {}),
      ...Object.values(variants ?? {}),
    ])
      if (entry) change(entry, true);
  delete data.soyoSuperVideo;
  if (lite) {
    delete data.ultimateFinishes;
    delete data.finishVoices;
  } else {
    for (const forms of Object.values(data.ultimateFinishes))
      for (const scene of Object.values(forms)) change(scene);
  }
  return data;
}
