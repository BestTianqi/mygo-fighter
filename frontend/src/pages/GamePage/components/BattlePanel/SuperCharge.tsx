import { MOVES } from "../../../../game/combatData";
import type { GameView } from "../../objects/GameView";
import { longSuperVideoOwner } from "../../functions/superStageTransition";

/** No cinema layer: keep the stage visible and show the real time to release. */
export function SuperCharge({ view }: { view: GameView }) {
  if (view.phase !== "fighting") return null;
  const cast = longSuperVideoOwner(view.superCasts);
  if (!cast) return null;
  const move = MOVES[cast.attack];
  const timing = move.cinematic!;
  const elapsed = cast.elapsedMs + (timing.mediaDelayMs ?? 0);
  if (elapsed >= timing.leadInMs) return null;
  const color = view.fighters[cast.side]?.color;
  return (
    <div
      data-super-charge=""
      className="pointer-events-none absolute inset-x-0 top-[27%] flex justify-center"
    >
      <div className="relative max-w-[78%] overflow-hidden bg-void/85 px-5 py-1 text-center text-[11px] font-bold text-ivory sm:text-sm">
        {move.name}
        <span
          className="absolute inset-x-0 bottom-0 h-[2px] origin-left"
          style={{
            backgroundColor: color,
            transform: `scaleX(${Math.max(0, elapsed / timing.leadInMs)})`,
          }}
        />
      </div>
    </div>
  );
}
