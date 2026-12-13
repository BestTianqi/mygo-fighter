import type { Assets } from "../../../assets/objects/Assets";
import type { FighterIdentity } from "../../../game/objects/Fighter";
import { bandPortrait } from "../../../assets/bandArt";
import { ultimateFinishFor } from "./ultimateFinishFor";

export const soyoVictoryLine = "所以我要亲手结束它";

/** Mortis and Mutsumi share a frame, with Mutsumi's eyes near the top. */
export function isTwoShotResult(fighter: FighterIdentity) {
  return fighter.character === 8 && !!fighter.stageForm;
}

export function resultFocusFor(assets: Assets, fighter: FighterIdentity) {
  const form = fighter.stageForm
    ? "stage"
    : fighter.penguin
      ? "penguin"
      : "normal";
  return assets.resultFocus?.[fighter.character]?.[form] ?? 0.5;
}

/** The normal cast and alternate forms share the same art in both editions. */
export function showcaseArtFor(assets: Assets, fighter: FighterIdentity) {
  const id = fighter.character;
  const forms = assets.showcaseArts?.[id];
  const form = fighter.stageForm
    ? "stage"
    : fighter.penguin
      ? "penguin"
      : "normal";
  return (
    forms?.[form] ??
    forms?.normal ??
    bandPortrait(assets, id, form)?.portrait ??
    assets.characters[id].portrait
  );
}

/** Resolve both preloading and results against the form saved at the KO. */
export function finishArtFor(
  assets: Assets,
  fighter: FighterIdentity,
  ultimate = false,
) {
  const scene = ultimate ? ultimateFinishFor(assets, fighter) : undefined;
  const id = fighter.character;
  return (
    scene?.art ??
    assets.finishArts?.[id] ??
    (id === 1
      ? assets.soyoFinishArt
      : id === 7
        ? assets.uikaFinishArt
        : undefined) ??
    showcaseArtFor(assets, fighter)
  );
}
