import { strikeForm, strikeIndex } from "../../../../game/data/strikePose";
import { createAnimator } from "./animation";
import { entranceFor } from "./animation/entrance";
import { bandFor } from "../../../../game/bands";
import { MOVES, ROUND_END_TIMING, type Match } from "../../../../game/engine";
import type {
  Assets,
  Atlas,
  SpriteFrame,
} from "../../../../assets/objects/Assets";
import type { CombatEvent } from "../../../../game/objects/CombatEvent";
import type { Fighter } from "../../../../game/objects/Fighter";
import type { MatchConfig } from "../../../../game/objects/MatchOptions";
import {
  bandAtlas,
  bandAtlases,
  bandPortrait,
} from "../../../../assets/bandArt";
import { finishArtFor } from "../../functions/finishArtFor";

import { createBattleScene } from "./createBattleScene";
import { PreScaledSpriteCache } from "./PreScaledSpriteCache";
import { TeamArt } from "./TeamArt";
import { FighterProjection } from "./FighterProjection";
import { maximumRenderScale, RENDER_SCALES } from "./renderResolution";
import {
  releaseRenderImage,
  retainRenderImage,
  type RenderImage,
} from "./RenderImage";

export interface SpriteSource {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Sprite {
  image: CanvasImageSource;
  frame: SpriteFrame;
  source?: SpriteSource;
  scale: number;
  animation: string | null;
}

const QUALITY_WARMUP_FRAMES = 30;
const SLOW_QUALITY_FRAMES = 30;
const FAST_QUALITY_FRAMES = 240;
const SLOW_RENDER_MS = 12;
const FAST_RENDER_MS = 4;
const SLOW_FRAME_MS = 24;
const FAST_FRAME_MS = 20;
const FRAME_PRESSURE_SAMPLES = 12;
const MAX_DECODED_IMAGE_BYTES = 384 * 1024 * 1024;

function qualityIndexFor(maximum: number) {
  const index = RENDER_SCALES.findIndex((scale) => scale >= maximum);
  return index < 0 ? RENDER_SCALES.length - 1 : index;
}

/** Canvas rendering owns no gameplay state. React owns menus, HUD and controls. */
export class CanvasRenderer {
  private readonly images = new Map<string, RenderImage>();
  private readonly loading = new Map<string, Promise<RenderImage>>();
  private teamArt?: TeamArt;
  private disposed = false;
  private prepareId = 0;
  private cancelHints?: () => void;
  private readonly animate = createAnimator();
  private readonly compact = matchMedia("(pointer: coarse)").matches;
  private readonly reducedMotion = matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  private offsets = [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ];
  private correctionMs = 0;
  private readonly projections: FighterProjection[] = [];
  private visual?: Match;
  private pausedFrame?: {
    tick: number;
    video: boolean;
    authority: Match | null;
  };
  resetCorrection() {
    this.pausedFrame = undefined;
    this.offsets = [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ];
    this.correctionMs = 0;
  }
  positions(match: Match) {
    return match.fighters.map((f, i) => this.visiblePosition(match, f, i));
  }
  private visiblePosition(match: Match, f: Fighter, side: number) {
    const offset = this.offsets[side];
    if (!offset || (!offset.x && !offset.y)) return { x: f.x, y: f.y };
    const x = f.x + offset.x;
    const floor = match.floorHeight(x);
    if (match.grounded(f)) {
      if (Math.abs(f.y - match.floorHeight(f.x)) < 0.1) return { x, y: floor };
      const ledge = match.options.terrain?.platforms.find(
        (p) =>
          f.x >= p.left && f.x <= p.right && Math.abs(p.height - f.y) < 0.1,
      );
      if (ledge) {
        const onLedge = Math.min(ledge.right, Math.max(ledge.left, x));
        return {
          x: onLedge,
          y: Math.max(ledge.height, match.floorHeight(onLedge)),
        };
      }
    }
    return { x, y: Math.max(floor, f.y + offset.y) };
  }
  correct(match: Match, before: { x: number; y: number }[], snap: boolean) {
    this.pausedFrame = undefined;
    let distance = 0;
    this.offsets = match.fighters.map((f, i) => {
      const x = (before[i]?.x ?? f.x) - f.x,
        y = (before[i]?.y ?? f.y) - f.y;
      const delta = Math.hypot(x, y);
      distance = Math.max(distance, delta);
      return snap || delta > 80 ? { x: 0, y: 0 } : { x, y };
    });
    this.correctionMs = 80;
    return distance;
  }
  private readonly context: CanvasRenderingContext2D;
  private readonly scene: ReturnType<typeof createBattleScene>;
  private readonly spriteCache = new PreScaledSpriteCache();
  private readonly resizeObserver: ResizeObserver;
  private viewportWidth = 960;
  private viewportHeight = 540;
  private renderScale = 1;
  private maximumRenderScale = 0;
  private qualityIndex = 0;
  private qualityFrames = 0;
  private slowQualityFrames = 0;
  private fastQualityFrames = 0;
  private averageRenderMs = 0;
  private averageFrameMs = 0;

  constructor(
    private readonly assets: Assets,
    private readonly canvas: HTMLCanvasElement,
  ) {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("浏览器无法启用游戏画布。");
    this.context = context;
    const bounds = canvas.getBoundingClientRect();
    if (bounds.width > 0 && bounds.height > 0) {
      this.viewportWidth = bounds.width;
      this.viewportHeight = bounds.height;
    }
    this.resizeObserver = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width <= 0 || entry.contentRect.height <= 0) return;
      this.viewportWidth = entry.contentRect.width;
      this.viewportHeight = entry.contentRect.height;
    });
    this.resizeObserver.observe(canvas);
    this.syncRenderQuality();
    this.renderScale = this.targetRenderScale();
    this.scene = createBattleScene(
      context,
      assets,
      (url) => this.imageFor(url),
      (match, side, direction, viewZoom) =>
        this.sprite(match, side, direction, viewZoom),
    );
  }

  private targetRenderScale() {
    return Math.min(this.maximumRenderScale, RENDER_SCALES[this.qualityIndex]);
  }

  private resetQualitySamples(warmup = true) {
    this.qualityFrames = warmup ? 0 : QUALITY_WARMUP_FRAMES;
    this.slowQualityFrames = 0;
    this.fastQualityFrames = 0;
    this.averageRenderMs = 0;
    this.averageFrameMs = 0;
  }

  private syncRenderQuality() {
    const maximum = maximumRenderScale(
      this.viewportWidth,
      this.viewportHeight,
      window.devicePixelRatio || 1,
    );
    if (maximum === this.maximumRenderScale) return;
    this.maximumRenderScale = maximum;
    this.qualityIndex = qualityIndexFor(maximum);
    this.resetQualitySamples();
  }

  private recordRenderCost(cost: number, frameMs: number) {
    const fresh = this.averageFrameMs === 0;
    this.averageRenderMs = fresh
      ? cost
      : this.averageRenderMs * 0.9 + cost * 0.1;
    this.averageFrameMs = fresh
      ? frameMs
      : this.averageFrameMs * 0.9 + frameMs * 0.1;
    this.qualityFrames++;
    if (this.qualityFrames < QUALITY_WARMUP_FRAMES) return;
    // Cached canvases can defer native raster work beyond the JS draw call.
    // Sustained missed-frame cadence catches that pressure as well.
    const framePressure = this.averageFrameMs > SLOW_FRAME_MS;
    if (this.averageRenderMs > SLOW_RENDER_MS || framePressure) {
      this.slowQualityFrames++;
      this.fastQualityFrames = 0;
      const required = framePressure
        ? FRAME_PRESSURE_SAMPLES
        : SLOW_QUALITY_FRAMES;
      if (this.slowQualityFrames >= required && this.qualityIndex > 0) {
        this.qualityIndex--;
        this.resetQualitySamples(false);
      }
    } else if (
      this.averageRenderMs < FAST_RENDER_MS &&
      this.averageFrameMs < FAST_FRAME_MS
    ) {
      this.fastQualityFrames++;
      this.slowQualityFrames = 0;
      if (
        this.fastQualityFrames >= FAST_QUALITY_FRAMES &&
        this.qualityIndex < qualityIndexFor(this.maximumRenderScale)
      ) {
        this.qualityIndex++;
        this.resetQualitySamples(false);
      }
    } else {
      this.slowQualityFrames = 0;
      this.fastQualityFrames = 0;
    }
  }

  private imageFor(url: string) {
    return this.teamArt?.get(url) ?? this.images.get(url);
  }

  private load(url: string, pin = true): Promise<RenderImage> {
    if (this.disposed)
      return Promise.reject(new Error("Renderer has been disposed."));
    if (this.images.has(url)) return Promise.resolve(this.images.get(url)!);
    const id = this.prepareId;
    if (!this.loading.has(url))
      this.loading.set(
        url,
        new Promise<RenderImage>((resolve, reject) => {
          const image = new Image();
          image.decoding = "async";
          image.fetchPriority = "high";
          image.onload = () => {
            if (!pin) {
              if (!this.disposed && id === this.prepareId) {
                this.images.set(url, image);
                this.loading.delete(url);
              }
              resolve(image);
              return;
            }
            image.decode().then(
              async () => {
                // Keep an immutable decoded surface. The browser may evict an
                // HTML image's decoded WebP and block drawImage to decode again.
                const drawable = await retainRenderImage(image);
                if (this.disposed || id !== this.prepareId) {
                  releaseRenderImage(drawable);
                  resolve(image);
                  return;
                }
                this.images.set(url, drawable);
                this.loading.delete(url);
                resolve(drawable);
              },
              (error: unknown) => {
                if (id === this.prepareId) this.loading.delete(url);
                reject(error);
              },
            );
          };
          image.onerror = () => {
            if (id === this.prepareId) this.loading.delete(url);
            reject(new Error("角色素材加载失败，请重试。"));
          };
          image.src = url;
        }),
      );
    return this.loading.get(url)!;
  }

  private trimDecodedImages(retain: Set<string>) {
    const sizes = new Map<string, number>();
    let total = 0,
      required = 0;
    for (const [url, image] of this.images) {
      const bytes = image.width * image.height * 4;
      sizes.set(url, bytes);
      total += bytes;
      if (retain.has(url)) required += bytes;
    }
    // Never evict a current/reserve fighter's required art. Older matches may
    // occupy the remaining budget, but cannot grow without bound across rosters.
    const budget = Math.max(MAX_DECODED_IMAGE_BYTES, required);
    for (const [url] of this.images) {
      if (total <= budget) break;
      if (retain.has(url)) continue;
      total -= sizes.get(url) ?? 0;
      releaseRenderImage(this.images.get(url)!);
      this.images.delete(url);
    }
  }

  private stopLoading() {
    this.prepareId++;
    this.loading.clear();
    this.teamArt?.dispose();
    this.teamArt = undefined;
    this.cancelHints?.();
    this.cancelHints = undefined;
  }

  cancelPrepare() {
    this.stopLoading();
    this.scene.reset(0);
    this.spriteCache.clear();
    this.projections.length = 0;
    this.pausedFrame = this.visual = undefined;
    for (const image of this.images.values()) releaseRenderImage(image);
    this.images.clear();
  }

  /** Allow four compressed downloads to get ahead of the two bitmap decoders. */
  private async prepareImages(
    urls: Set<string>,
    pinned: Set<string>,
    id: number,
    onProgress?: (n: number) => void,
  ) {
    const pending = [...urls];
    const hints = new Map<string, HTMLLinkElement>();
    let next = 0,
      hinted = 0,
      done = 0,
      closed = false;
    const close = () => {
      closed = true;
      for (const hint of hints.values()) hint.remove();
      hints.clear();
    };
    this.cancelHints = close;
    const worker = async () => {
      while (!closed && next < pending.length) {
        const url = pending[next++];
        while (hinted < Math.min(pending.length, next + 4)) {
          const ahead = pending[hinted++];
          if (this.images.has(ahead) || this.loading.has(ahead)) continue;
          const hint = document.createElement("link");
          hint.rel = "preload";
          hint.as = "image";
          hint.href = ahead;
          document.head.append(hint);
          hints.set(ahead, hint);
        }
        await this.load(url, pinned.has(url));
        if (closed) return;
        hints.get(url)?.remove();
        hints.delete(url);
        onProgress?.(++done / pending.length);
      }
    };
    try {
      await Promise.all([worker(), worker()]);
    } finally {
      close();
      if (id === this.prepareId) this.cancelHints = undefined;
    }
  }

  async prepare(config: MatchConfig, onProgress?: (fraction: number) => void) {
    if (this.disposed) return;
    this.stopLoading();
    const prepareId = this.prepareId;
    this.scene.reset(config.settings.arena);
    this.visual = undefined;
    this.projections.length = 0;
    this.resetCorrection();
    const ids = [...new Set(config.teams?.flat() ?? config.characters)];
    const atlases = ids.flatMap((id) => bandAtlases(this.assets, id));
    const teamArt =
      config.teams &&
      config.teams.some((team) => team.length > (this.compact ? 1 : 2))
        ? new TeamArt(
            this.assets,
            config.teams,
            config.characters,
            this.images,
            this.compact,
          )
        : undefined;
    this.teamArt = teamArt;
    const sheets = atlases.map((a) => a.atlas);
    const pinned = new Set([
      this.assets.backgrounds[config.settings.arena],
      ...ids.map(
        (id) =>
          bandPortrait(this.assets, id)?.portrait ??
          this.assets.characters[id].portrait,
      ),
      this.assets.ranaParfait.src,
      ...(teamArt ? [] : sheets),
    ]);
    // React owns finish overlays. Download their originals ahead of time, but
    // do not pin a second copy in a canvas bitmap that is never drawn.
    const urls = new Set([
      ...pinned,
      ...sheets,
      ...ids.flatMap((character) => [
        finishArtFor(this.assets, { character }),
        finishArtFor(this.assets, { character, stageForm: true }),
        finishArtFor(this.assets, { character }, true),
        finishArtFor(this.assets, { character, stageForm: true }, true),
        finishArtFor(this.assets, { character, penguin: true }, true),
      ]),
    ]);
    // A new team may reuse sheets previously pinned by a duel, or vice versa.
    for (const [url, image] of this.images) {
      const isBitmap = "close" in image;
      if (urls.has(url) && pinned.has(url) === isBitmap) continue;
      if (!teamArt && !urls.has(url)) continue;
      releaseRenderImage(image);
      this.images.delete(url);
    }
    await this.prepareImages(
      urls,
      pinned,
      prepareId,
      teamArt ? (fraction) => onProgress?.(fraction * 0.8) : onProgress,
    );
    if (this.disposed || prepareId !== this.prepareId) return;
    if (teamArt)
      await teamArt.warm((fraction) => onProgress?.(0.8 + fraction * 0.2));
    if (this.disposed || prepareId !== this.prepareId) return;
    // Decode and rasterize before the ready countdown starts.
    for (const art of atlases) {
      if (teamArt && !teamArt.get(art.atlas)) continue;
      const frame = art.frames[0];
      this.context.drawImage(
        this.imageFor(art.atlas)!,
        frame.x,
        frame.y,
        frame.w,
        frame.h,
        0,
        0,
        2,
        2,
      );
    }
    this.trimDecodedImages(urls);
  }

  private sprite(
    match: Match,
    side: number,
    blinkDirection = 0,
    viewZoom = 1,
  ): Sprite | null {
    const live = match.fighters[side],
      a = this.assets;
    const ending = match.roundEnd?.fighters[side];
    const impact =
      ending &&
      ROUND_END_TIMING.total - match.phaseMs < ROUND_END_TIMING.impact;
    const f: Fighter = ending
      ? Object.assign(Object.create(live), {
          stageForm: ending.stageForm ? (live.stageForm ?? { ms: 1 }) : null,
          penguin: ending.penguin ? (live.penguin ?? { ms: 1 }) : null,
          ...(impact
            ? { attack: ending.attack, attackMs: ending.attackMs }
            : {}),
        })
      : live;
    const animation = blinkDirection
      ? f.penguin
        ? blinkDirection * f.facing < 0
          ? "walk-pass"
          : "flipper-heavy"
        : blinkDirection * f.facing < 0
          ? "dash-back"
          : "dash-forward"
      : (entranceFor(match, side, this.reducedMotion)?.animation ??
        this.animate(match, side));
    const move = MOVES[f.attack ?? ""];
    let art: Atlas = a.characters[f.character];
    let frame = art.frames[match.pose(side)] ?? art.frames[0];
    let height = frame.height ?? (235 * frame.h) / art.frames[0].h;
    const band = bandFor(f.character);
    const slot =
      !blinkDirection && (match.phase === "fighting" || impact)
        ? strikeIndex(f, move)
        : -1;
    const strikes =
      slot >= 0 ? a.strikeAtlases[f.character]?.[strikeForm(f)] : undefined;
    if (strikes?.frames[slot]) {
      art = strikes;
      frame = strikes.frames[slot];
      height = frame.height!;
    } else if (band.id !== "mygo") {
      const form = band.formFor(f);
      art = bandAtlas(a, f.character, form);
      if (animation?.startsWith("mask-"))
        art = a.mujicaMaskForms[f.character] ?? art;
      else if (animation?.startsWith("customer-"))
        art = a.sakikoCustomerActions;
      else if (animation?.startsWith("crawl-"))
        art = a.memeCrawlForms[form] ?? art;
      else {
        const portrait = bandPortrait(a, f.character, form);
        if (animation === "idle" && portrait) art = portrait.idle;
      }
      frame =
        art.frames.find((frame) => frame.name === animation) ?? art.frames[0];
      height = frame.height ?? 235;
    } else if (
      f.character === 0 &&
      f.attack === "super" &&
      !f.stun &&
      !f.knockdown &&
      (match.phase === "fighting" || impact)
    ) {
      art = a.milkDragon;
      const t = f.attackMs;
      frame =
        art.frames[t < 350 ? 0 : t < 760 ? 1 : t < 1490 ? 2 : t < 1940 ? 3 : 1];
      height =
        360 *
        Math.min(1, 0.4 + t / 600) *
        (t > 2050 ? Math.max(0.35, 1 - (t - 2050) / 700) : 1);
    } else {
      if (
        f.character === 0 &&
        move &&
        !f.stun &&
        !f.knockdown &&
        (match.phase === "fighting" || impact) &&
        (move.normalIndex !== undefined ||
          move.artIndex !== undefined ||
          f.attack === "rising")
      ) {
        art = a.anonNormals;
        const index =
          f.attack === "rush"
            ? f.attackMs < 250
              ? 0
              : f.attackMs < 460
                ? 1
                : 2
            : (move.normalIndex ??
              move.artIndex ??
              (f.attackMs < 180 ? 8 : 14));
        frame =
          art.frames[f.attack === "thrust" && f.attackMs < 60 ? 0 : index];
        height = frame.height ?? 235;
      }
      if (
        animation &&
        !(
          animation === "idle" &&
          !f.penguin &&
          !a.mygoPortraits?.[f.character] &&
          f.character < 2
        )
      ) {
        if (f.penguin) art = a.penguin;
        else if (animation === "idle" && a.mygoPortraits?.[f.character])
          art = a.mygoPortraits[f.character].idle;
        else if (animation.startsWith("jab-") && f.character < 3)
          art = a.jabActions[f.character];
        else if (f.character === 3 && animation.startsWith("parfait-"))
          art = a.ranaParfaitActions;
        else
          art = [
            a.anonActions,
            a.soyoActions,
            a.tomoriActions,
            a.characters[3],
            a.characters[4],
          ][f.character];
        const frames =
          "actionFrames" in art
            ? ((art as Assets["characters"][number]).actionFrames ?? art.frames)
            : art.frames;
        frame = frames.find((frame) => frame.name === animation) ?? frame;
        height = frame.height ?? 235;
      }
    }
    const image = this.imageFor(art.atlas);
    if (!image) return null;
    const sprite = {
      image,
      frame,
      scale: height / frame.h,
      animation: strikes ? frame.name! : (animation ?? null),
    };
    return this.spriteCache.get(art.atlas, sprite, this.renderScale * viewZoom);
  }

  consume(match: Match, events: CombatEvent[]) {
    if (events.length) this.pausedFrame = undefined;
    this.scene.consume(match, events);
  }

  draw(
    match: Match,
    dt: number,
    videoBackground = false,
    authority: Match | null = null,
  ) {
    this.teamArt?.update(match.fighters);
    this.syncRenderQuality();
    const ratio = this.targetRenderScale();
    if (ratio !== this.renderScale) {
      this.renderScale = ratio;
      this.resetQualitySamples(false);
    }
    const width = Math.round(960 * ratio),
      height = Math.round(540 * ratio);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    } else if (
      match.paused &&
      this.pausedFrame?.tick === match.simulationTick &&
      this.pausedFrame.video === videoBackground &&
      this.pausedFrame.authority === authority &&
      this.visual &&
      Object.getPrototypeOf(this.visual) === match
    ) {
      return;
    }
    this.pausedFrame = match.paused
      ? { tick: match.simulationTick, video: videoBackground, authority }
      : undefined;
    this.context.setTransform(
      this.canvas.width / 960,
      0,
      0,
      this.canvas.height / 540,
      0,
      0,
    );
    // Assigning canvas.width/height resets sampling to the browser's low
    // default. Keep cel-shaded edges and facial details in the final draw.
    this.context.imageSmoothingEnabled = true;
    this.context.imageSmoothingQuality = "high";
    const renderStarted = performance.now();
    this.context.clearRect(0, 0, 960, 540);
    if (this.correctionMs > 0) {
      const next = Math.max(0, this.correctionMs - dt);
      for (const offset of this.offsets) {
        offset.x *= next / this.correctionMs;
        offset.y *= next / this.correctionMs;
      }
      this.correctionMs = next;
    }
    // Only the render projection moves: authoritative and predicted hitboxes remain untouched.
    if (!this.visual || Object.getPrototypeOf(this.visual) !== match) {
      this.visual = Object.create(match) as Match;
      this.visual.fighters = [];
    }
    const visual = this.visual;
    const confirmed = authority ?? match;
    visual.phase = confirmed.phase;
    visual.phaseMs =
      confirmed.phase === match.phase ? match.phaseMs : confirmed.phaseMs;
    visual.reason = confirmed.reason;
    visual.roundEnd = confirmed.roundEnd;
    visual.winner = confirmed.winner;
    visual.entrySides = confirmed.entrySides;
    visual.fighters.length = match.fighters.length;
    for (let i = 0; i < match.fighters.length; i++) {
      const f = match.fighters[i];
      if (this.projections[i]?.source !== f)
        this.projections[i] = new FighterProjection(f);
      const projection = this.projections[i];
      const offset = this.offsets[i];
      const corrected =
        offset && (offset.x || offset.y)
          ? this.visiblePosition(match, f, i)
          : undefined;
      projection.update(visual, confirmed.fighters[i].hp, corrected);
      visual.fighters[i] = projection.fighter;
    }
    this.scene.draw(visual, dt, videoBackground);
    this.recordRenderCost(performance.now() - renderStarted, dt);
  }

  dispose() {
    this.disposed = true;
    this.cancelPrepare();
    this.resizeObserver.disconnect();
  }
}
