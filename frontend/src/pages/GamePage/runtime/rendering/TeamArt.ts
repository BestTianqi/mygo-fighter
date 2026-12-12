import {
  bandAtlases,
  bandDefaultAtlas,
  bandPortrait,
} from "../../../../assets/bandArt";
import type { Assets } from "../../../../assets/objects/Assets";
import type { Fighter } from "../../../../game/objects/Fighter";
import {
  releaseRenderImage,
  retainRenderImage,
  type RenderImage,
} from "./RenderImage";

/**
 * Large teams keep all downloaded sheets drawable as browser-managed images.
 * Only the current fighters and their immediate replacements need pinned
 * bitmaps. Keep the originals available for a restart or a LAN rollback.
 */
export class TeamArt {
  private readonly active: number[];
  private readonly pinned = new Map<string, RenderImage>();
  private generation = 0;

  constructor(
    private readonly assets: Assets,
    private readonly teams: number[][],
    characters: number[],
    private readonly images: Map<string, RenderImage>,
    private readonly compact = false,
  ) {
    this.active = teams.map((team, side) =>
      team.includes(characters[side]) ? characters[side] : team[0],
    );
  }

  get(url: string) {
    return this.pinned.get(url);
  }

  update(fighters: Fighter[]) {
    let changed = false;
    for (let i = 0; i < fighters.length; i++) {
      if (this.active[i] === fighters[i].character) continue;
      this.active[i] = fighters[i].character;
      changed = true;
    }
    if (changed) void this.warm();
  }

  async warm(onProgress?: (fraction: number) => void) {
    const generation = ++this.generation;
    const needed = new Set<string>();
    for (const [side, id] of this.active.entries()) {
      const team = this.teams[side];
      const next = team[team.indexOf(id) + 1];
      for (const art of bandAtlases(this.assets, id)) needed.add(art.atlas);
      if (next === undefined) continue;
      if (!this.compact) {
        for (const art of bandAtlases(this.assets, next)) needed.add(art.atlas);
        continue;
      }
      // Touch devices only pin the immediate reserve's entrance and idle cels.
      // The rest stay drawable and are pinned as soon as the line-up changes.
      const a = this.assets;
      const entrance =
        [a.anonActions, a.soyoActions, a.tomoriActions][next] ??
        bandDefaultAtlas(next, a.characters[next], a);
      needed.add(entrance.atlas);
      const idle = bandPortrait(a, next)?.idle;
      if (idle) needed.add(idle.atlas);
    }
    for (const [url, bitmap] of this.pinned) {
      if (needed.has(url)) continue;
      this.pinned.delete(url);
      releaseRenderImage(bitmap);
    }
    // Decode sequentially off the draw path. A superseding roster must not
    // receive or retain the result of a pending createImageBitmap call.
    for (const url of needed) {
      if (this.pinned.has(url)) continue;
      const image = this.images.get(url);
      if (!image || "close" in image) continue;
      const bitmap = await retainRenderImage(image);
      if (generation !== this.generation) {
        releaseRenderImage(bitmap);
        return;
      }
      this.pinned.set(url, bitmap);
      onProgress?.(this.pinned.size / needed.size);
    }
  }

  dispose() {
    this.generation++;
    for (const bitmap of this.pinned.values()) releaseRenderImage(bitmap);
    this.pinned.clear();
  }
}
