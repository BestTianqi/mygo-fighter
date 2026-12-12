import type { RenderImage } from "./RenderImage";
import { createMujicaMotion } from "./animation";
import { Camera } from "./Camera";
import type { Match } from "../../../../game/engine";
import type { Assets } from "../../../../assets/objects/Assets";
import type { CombatEvent } from "../../../../game/objects/CombatEvent";
import { consumeEvent } from "./battleScene/events";
import { drawBattle } from "./battleScene/frame";
import type {
  BattleSceneContext,
  BattleSceneState,
} from "./battleScene/objects";
import type { Sprite } from "./CanvasRenderer";
import { createProjectileRenderer } from "./createProjectileRenderer";
import { createStageRenderer } from "./createStageRenderer";

/** Own visual state once per renderer; each frame receives an explicit match.
 * The frame module defines draw order. Effects never mutate combat state.
 */
export function createBattleScene(
  ctx: CanvasRenderingContext2D,
  assets: Assets,
  getImage: (url: string) => RenderImage | undefined,
  spriteFor: (
    match: Match,
    side: number,
    direction: number,
    viewZoom: number,
  ) => Sprite | null,
) {
  const camera = new Camera(),
    mujicaMotion = createMujicaMotion();
  const colors = ["#f6a4c7", "#65d1ee", "#f6c665"];
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const stageRenderer = createStageRenderer(
    ctx,
    assets,
    getImage,
    reducedMotion,
  );
  const drawWave = createProjectileRenderer(
    ctx,
    assets,
    getImage,
    reducedMotion,
  );
  const state: BattleSceneState = {
    battleArena: 0,
    visualTime: 0,
    cameraFighter: null,
    visibleSides: [],
    fx: [],
    flash: 0,
    inkMs: 0,
    inkMax: 200,
    impactMotion: null,
  };
  const context = (match: Match): BattleSceneContext => ({
    ctx,
    assets,
    getImage,
    spriteFor,
    camera,
    mujicaMotion,
    colors,
    reducedMotion,
    stageRenderer,
    drawWave,
    state,
    match,
  });
  return {
    reset(arena: number) {
      stageRenderer.reset();
      state.battleArena = arena;
      state.visualTime = state.flash = state.inkMs = 0;
      state.fx = [];
      state.impactMotion = null;
      state.cameraFighter = null;
    },
    consume(match: Match, events: CombatEvent[]) {
      if (!events.length) return;
      const scene = context(match);
      for (const event of events) consumeEvent(scene, event);
    },
    draw(match: Match, dt: number, videoBackground = false) {
      if (!match.paused) state.visualTime += dt;
      drawBattle(context(match), dt, videoBackground);
    },
  };
}
