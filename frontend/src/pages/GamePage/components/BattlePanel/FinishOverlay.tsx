import type { Assets } from "../../../../assets/objects/Assets";
import { teamSizeFor } from "../../../../game/battleRules";
import { MOVES, ROSTER, ROUND_END_TIMING } from "../../../../game/engine";
import { finishArtFor, soyoVictoryLine } from "../../functions/finishArtFor";
import { ultimateFinishFor } from "../../functions/ultimateFinishFor";
import type { GameView } from "../../objects/GameView";
import { backgroundVideoEnabled } from "../../runtime/display/backgroundVideoEnabled";
import { MotionBackdrop } from "./MotionBackdrop";
import { FinishBackground } from "./FinishBackground";
import { FinishEffects } from "./FinishEffects";
import { finishMotion } from "./functions/finishMotion";

/** Finish video and its entrance follow the queued voice; the shared clock owns the exit. */
export function FinishOverlay({
  view,
  assets,
  className,
}: {
  view: GameView;
  assets: Assets;
  className: string;
}) {
  const finish = view.roundEnd;
  if (!finish || (view.phase !== "roundOver" && view.phase !== "finished"))
    return null;
  if (finish.finisher && assets.edition === "lite") return null;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ultimate = finish.finisher;
  const presentation = ultimate
    ? ultimateFinishFor(assets, ultimate)
    : undefined;
  const showVideo =
    !!(presentation?.video || presentation?.motionArt) &&
    backgroundVideoEnabled();
  const waitingForVoice = !!presentation && view.finishVideoMs === null;
  const presentationMs = presentation ? (view.finishVideoMs ?? 0) : undefined;
  const motion = finishMotion(
    view.phaseMs,
    finish.winner,
    reducedMotion,
    undefined,
    presentationMs,
  );
  if (!motion) return null;
  // Start the one-second cut-in with the finish sentence, even after a long super.
  // Keep static art visible where native video is disabled (Baidu).
  const foreground = showVideo
    ? finishMotion(
        view.phaseMs,
        finish.winner,
        reducedMotion,
        ROUND_END_TIMING.ultimateArt,
        presentationMs,
      )
    : motion;
  const winner =
    ultimate ?? (finish.winner >= 0 ? finish.fighters[finish.winner] : null);
  const left = finish.winner === 0;
  const finishArt = winner ? finishArtFor(assets, winner, !!ultimate) : "";
  const line = winner?.character === 1 ? soyoVictoryLine : presentation?.line;
  const closeup =
    winner?.character === 1 ||
    (winner?.character === 0 && !ultimate) ||
    (winner?.character === 2 && !winner.penguin);
  // Position each close-up away from the verdict. The mirrored side inherits
  // the same crop; on a portrait screen the title moves below the face.
  const focus =
    winner?.character === 0 ? "67%" : winner?.character === 1 ? "40%" : "50%";
  const transitionDuration = view.paused || reducedMotion ? "0ms" : "34ms";
  return (
    <div
      data-finish-cutin={motion.phase}
      data-winner-side={finish.winner}
      data-ultimate-finish={!!ultimate}
      data-finish-attack={ultimate?.attack}
      data-finish-scene={!!presentation}
      className={`${className} pointer-events-none flex items-center overflow-hidden bg-void [container-type:size] transition-[opacity,clip-path] ease-linear motion-reduce:transition-none`}
      style={{
        opacity: waitingForVoice ? 0 : motion.opacity,
        clipPath: motion.clipPath,
        transitionDuration,
      }}
    >
      {showVideo && presentation?.motionArt && (
        <MotionBackdrop
          src={presentation.art}
          timeMs={view.finishVideoMs ?? 0}
          durationMs={presentation.durationMs ?? 2500}
          line={presentation.line}
        />
      )}
      {showVideo && presentation?.video && (
        <FinishBackground
          key={`${finish.tick}:${presentation.video}`}
          src={presentation.video}
          prepared={view.preparedSuperVideos?.get(presentation.video)}
          timeMs={view.finishVideoMs}
          paused={view.paused}
        />
      )}
      {showVideo && presentation?.video && line && !foreground && (
        <p className="absolute inset-x-[7%] bottom-[7%] text-center font-bold text-balance text-white text-shadow-lg text-shadow-black [font-size:clamp(13px,2.1cqw,34px)] portrait:bottom-[20%] portrait:text-base">
          {line}
        </p>
      )}
      {foreground && (
        <div
          data-finish-foreground={foreground.phase}
          className="absolute inset-0 flex items-center portrait:items-end"
          style={{ opacity: foreground.opacity, transitionDuration }}
        >
          {winner && (
            <img
              src={finishArt}
              alt={`${ROSTER[winner.character].name} · ${ultimate ? "奥义终结" : "获胜"}`}
              draggable={false}
              className={`absolute inset-y-0 h-full object-cover transition-transform ease-linear motion-reduce:transition-none ${left ? "left-0" : "right-0"} ${
                closeup
                  ? "w-[69%] [mask-image:linear-gradient(to_right,black_69%,transparent)] portrait:h-[67%] portrait:w-full portrait:[mask-image:linear-gradient(to_bottom,black_73%,transparent)]"
                  : "w-full object-[24%_top]"
              }`}
              style={{
                objectPosition: closeup ? `${focus} center` : undefined,
                transform: `translate3d(${foreground.artX}%,0,0) scale(${foreground.artScale})${!left ? " scaleX(-1)" : ""}`,
                transitionDuration,
              }}
            />
          )}
          <div
            aria-hidden="true"
            className={`absolute inset-0 ${left ? "bg-linear-to-l" : "bg-linear-to-r"} from-void/95 via-void/25 to-transparent portrait:bg-linear-to-t portrait:via-void/65 portrait:to-transparent portrait:to-70%`}
          />
          {ultimate && (
            <div className={`absolute inset-0 ${left ? "" : "-scale-x-100"}`}>
              <FinishEffects
                age={motion.age}
                color={ROSTER[ultimate.character].color}
                reducedMotion={reducedMotion}
              />
            </div>
          )}
          <div
            className={`relative w-[49%] px-[5cqw] text-shadow-md text-shadow-black transition-[transform,opacity] ease-linear motion-reduce:transition-none portrait:w-full portrait:pb-[9cqh] portrait:text-center! ${left ? "ml-auto text-right" : "mr-auto text-left"}`}
            style={{
              transform: `translate3d(${foreground.textX}%,0,0)`,
              opacity: foreground.textOpacity,
              transitionDuration,
            }}
          >
            <p className="mb-[1cqh] font-bold tracking-[.24em] text-ember [font-size:clamp(9px,1.2cqw,18px)]">
              {ultimate ? "ULTIMATE FINISH" : view.reason}
            </p>
            <p
              className={`finish-verdict leading-tight font-black italic [font-size:clamp(22px,min(7cqw,15cqh),120px)] portrait:[font-size:clamp(34px,12cqw,76px)] ${ultimate ? "text-amber-100 drop-shadow-[0_3px_0_#9b4a21]" : ""}`}
            >
              {ultimate ? "奥义终结" : winner ? "胜 利" : "平 局"}
            </p>
            {ultimate && (
              <p className="mt-[1.75cqh] font-bold tracking-widest text-gold [font-size:clamp(11px,1.7cqw,26px)] portrait:text-base">
                {MOVES[ultimate.attack]?.name}
              </p>
            )}
            {line && (
              <p className="mt-[1.5cqh] text-balance text-white [font-size:clamp(11px,1.6cqw,25px)] portrait:text-base">
                「{line}」
              </p>
            )}
            <p className="mt-[1.75cqh] font-bold tracking-widest [font-size:clamp(13px,2cqw,32px)] portrait:text-lg">
              {winner ? ROSTER[winner.character].name : "不分胜负"}
            </p>
            {!ultimate && (
              <p className="mt-[1.5cqh] text-muted [font-size:clamp(11px,1.35cqw,22px)] portrait:text-sm">
                {teamSizeFor(view.config?.format) > 1
                  ? `剩余队员 ${view.teamRemaining.join(" : ")}`
                  : `回合比分 ${view.wins.join(" : ")}`}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
