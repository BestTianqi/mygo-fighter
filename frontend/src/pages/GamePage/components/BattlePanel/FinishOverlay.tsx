import type { Assets } from "../../../../assets/objects/Assets";
import { teamSizeFor } from "../../../../game/battleRules";
import { ROSTER, ROUND_END_TIMING } from "../../../../game/engine";
import { finishArtFor, soyoVictoryLine } from "../../functions/finishArtFor";
import { ultimateFinishFor } from "../../functions/ultimateFinishFor";
import type { GameView } from "../../objects/GameView";
import { backgroundVideoEnabled } from "../../runtime/display/backgroundVideoEnabled";
import { MotionBackdrop } from "./MotionBackdrop";
import { FinishBackground } from "./FinishBackground";
import { finishMotion } from "./functions/finishMotion";

/** Only regular KOs have a portrait entrance. Finish scenes follow the queued voice. */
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
  if (
    !finish ||
    view.phaseMs <= 0 ||
    (view.phase !== "roundOver" && view.phase !== "finished")
  )
    return null;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (finish.finisher) {
    if (assets.edition === "lite") return null;
    const scene = ultimateFinishFor(assets, finish.finisher);
    if (!scene) return null;
    const time = view.finishVideoMs;
    const playVideo = !!scene.video && backgroundVideoEnabled();
    const animated = !playVideo && !!scene.motionArt;
    const leaving = view.phaseMs < ROUND_END_TIMING.ultimateExit;
    const line = finish.finisher.character === 1 ? soyoVictoryLine : scene.line;
    return (
      <div
        data-ultimate-finish="true"
        data-finish-attack={finish.finisher.attack}
        data-finish-scene="true"
        data-winner-side={finish.winner}
        className={`${className} pointer-events-none overflow-hidden [container-type:size] ${playVideo || animated ? "bg-black" : ""}`}
        style={{
          opacity:
            time === null
              ? 0
              : leaving && !reducedMotion
                ? view.phaseMs / ROUND_END_TIMING.ultimateExit
                : 1,
        }}
      >
        {playVideo && scene.video && (
          <FinishBackground
            key={`${finish.tick}:${scene.video}`}
            src={scene.video}
            prepared={view.preparedSuperVideos?.get(scene.video)}
            timeMs={time}
            paused={view.paused}
          />
        )}
        {animated && (
          <MotionBackdrop
            src={scene.art}
            timeMs={time ?? 0}
            durationMs={scene.durationMs ?? 2500}
            line={line}
          />
        )}
        {!animated && line && time !== null && (
          <p className="absolute inset-x-[7%] bottom-[7%] text-center font-bold text-balance text-white text-shadow-lg text-shadow-black [font-size:clamp(13px,2.1cqw,34px)] portrait:bottom-[20%] portrait:text-base">
            {line}
          </p>
        )}
      </div>
    );
  }

  const motion = finishMotion(view.phaseMs, finish.winner, reducedMotion);
  if (!motion) return null;
  const winner = finish.winner >= 0 ? finish.fighters[finish.winner] : null;
  const left = finish.winner === 0;
  const finishArt = winner ? finishArtFor(assets, winner) : "";
  const line = winner?.character === 1 ? soyoVictoryLine : undefined;
  const closeup =
    winner?.character === 1 ||
    winner?.character === 0 ||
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
      data-ultimate-finish="false"
      className={`${className} pointer-events-none flex items-center overflow-hidden bg-void [container-type:size] transition-[opacity,clip-path] ease-linear motion-reduce:transition-none`}
      style={{
        opacity: motion.opacity,
        clipPath: motion.clipPath,
        transitionDuration,
      }}
    >
      <div
        data-finish-foreground={motion.phase}
        className="absolute inset-0 flex items-center portrait:items-end"
        style={{ opacity: motion.opacity, transitionDuration }}
      >
        {winner && (
          <img
            src={finishArt}
            alt={`${ROSTER[winner.character].name} · 获胜`}
            draggable={false}
            className={`absolute inset-y-0 h-full object-cover transition-transform ease-linear motion-reduce:transition-none ${left ? "left-0" : "right-0"} ${
              closeup
                ? "w-[69%] [mask-image:linear-gradient(to_right,black_69%,transparent)] portrait:h-[67%] portrait:w-full portrait:[mask-image:linear-gradient(to_bottom,black_73%,transparent)]"
                : "w-full object-[24%_top]"
            }`}
            style={{
              objectPosition: closeup ? `${focus} center` : undefined,
              transform: `translate3d(${motion.artX}%,0,0) scale(${motion.artScale})${!left ? " scaleX(-1)" : ""}`,
              transitionDuration,
            }}
          />
        )}
        <div
          aria-hidden="true"
          className={`absolute inset-0 ${left ? "bg-linear-to-l" : "bg-linear-to-r"} from-void/95 via-void/25 to-transparent portrait:bg-linear-to-t portrait:via-void/65 portrait:to-transparent portrait:to-70%`}
        />
        <div
          className={`relative w-[49%] px-[5cqw] text-shadow-md text-shadow-black transition-[transform,opacity] ease-linear motion-reduce:transition-none portrait:w-full portrait:pb-[9cqh] portrait:text-center! ${left ? "ml-auto text-right" : "mr-auto text-left"}`}
          style={{
            transform: `translate3d(${motion.textX}%,0,0)`,
            opacity: motion.textOpacity,
            transitionDuration,
          }}
        >
          <p className="mb-[1cqh] font-bold tracking-[.24em] text-ember [font-size:clamp(9px,1.2cqw,18px)]">
            {view.reason}
          </p>
          <p className="finish-verdict leading-tight font-black italic [font-size:clamp(22px,min(7cqw,15cqh),120px)] portrait:[font-size:clamp(34px,12cqw,76px)]">
            {winner ? "胜 利" : "平 局"}
          </p>
          {line && (
            <p className="mt-[1.5cqh] text-balance text-white [font-size:clamp(11px,1.6cqw,25px)] portrait:text-base">
              「{line}」
            </p>
          )}
          <p className="mt-[1.75cqh] font-bold tracking-widest [font-size:clamp(13px,2cqw,32px)] portrait:text-lg">
            {winner ? ROSTER[winner.character].name : "不分胜负"}
          </p>
          <p className="mt-[1.5cqh] text-muted [font-size:clamp(11px,1.35cqw,22px)] portrait:text-sm">
            {teamSizeFor(view.config?.format) > 1
              ? `剩余队员 ${view.teamRemaining.join(" : ")}`
              : `回合比分 ${view.wins.join(" : ")}`}
          </p>
        </div>
      </div>
    </div>
  );
}
