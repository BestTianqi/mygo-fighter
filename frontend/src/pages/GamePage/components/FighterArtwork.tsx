import type { CSSProperties } from "react";
import type { Assets } from "../../../assets/objects/Assets";
import type { FighterIdentity } from "../../../game/objects/Fighter";
import { finishArtFor, showcaseArtFor } from "../functions/finishArtFor";

// Horizontal face anchors in the wide illustrations. The close-ups are already
// framed at head height, so they use the full image rather than a detail crop.
const anchors = [
  0.59, 0.3, 0.5, 0.23, 0.3, 0.29, 0.31, 0.3, 0.31, 0.27, 0.27, 0.29, 0.25, 0.3,
  0.24, 0.26,
];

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
  const dragon = id === 0 && result && ultimate && !!assets.ultimateFinishes;
  const soyo = id === 1 && result;
  const close = (id === 0 && !dragon) || soyo || (id === 2 && !fighter.penguin);
  const focus = soyo
    ? 0.39
    : dragon || fighter.penguin
      ? 0.27
      : (anchors[id] ?? 0.28);
  return (
    <span
      className="fighter-art"
      data-closeup={!!preview || close}
      style={{ "--focus": preview?.focus ?? focus } as CSSProperties}
    >
      <img key={src} src={src} alt="" draggable={false} />
    </span>
  );
}
