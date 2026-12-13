import type { CSSProperties } from "react";
import type { Assets } from "../../../assets/objects/Assets";
import type { FighterIdentity } from "../../../game/objects/Fighter";
import {
  finishArtFor,
  isTwoShotResult,
  resultFocusFor,
  showcaseArtFor,
} from "../functions/finishArtFor";

export function FighterArtwork({
  assets,
  fighter,
  result = false,
  ultimate = false,
}: {
  assets: Assets;
  fighter: FighterIdentity;
  result?: boolean;
  ultimate?: boolean;
}) {
  const id = fighter.character;
  const form = fighter.stageForm
    ? "stage"
    : fighter.penguin
      ? "penguin"
      : "normal";
  const preview = !result ? assets.previewCloseups?.[id]?.[form] : undefined;
  const src = result
    ? finishArtFor(assets, fighter, ultimate)
    : (preview?.src ?? showcaseArtFor(assets, fighter));
  return (
    <span
      className="fighter-art"
      data-closeup={!!preview || result}
      data-two-shot={result && isTwoShotResult(fighter) ? true : undefined}
      style={
        {
          "--focus": preview?.focus ?? resultFocusFor(assets, fighter),
        } as CSSProperties
      }
    >
      <img key={src} src={src} alt="" draggable={false} />
    </span>
  );
}
