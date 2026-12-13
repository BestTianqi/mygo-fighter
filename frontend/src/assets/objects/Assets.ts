import type { Terrain } from "../../game/objects/Terrain";
import type { UltimateFinishPresentation } from "./UltimateFinishPresentation";
export interface SpriteFrame {
  name?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  ax: number;
  ay: number;
  height?: number;
}
export interface Atlas {
  atlas: string;
  frames: SpriteFrame[];
}
export interface CharacterArt extends Atlas {
  portrait: string;
  actionFrames?: SpriteFrame[];
}
export interface Portrait {
  portrait: string;
  face: string;
  idle: Atlas;
}
export interface Stage {
  id: string;
  name: string;
  thumbnail: string;
  artBounds: { left: number; top: number; width: number; height: number };
  terrain: Terrain;
  category: string;
  layout: string;
  ambience: string;
}
export interface Presentation {
  label: string;
  voice?: string;
  duration?: number;
  video?: string;
  videoRef?: string;
  motionArt?: boolean;
  backdrop?: string;
  slot?: string | null;
  videoRate?: number;
}
export interface Assets {
  edition?: "full" | "lite";
  characters: CharacterArt[];
  backgrounds: string[];
  stages: Stage[];
  mujicaForms: Record<string, Record<string, Atlas>>;
  mewtypeForms: Record<string, Record<string, Atlas>>;
  mujicaMaskForms: Record<string, Atlas>;
  memeCrawlForms: Record<string, Atlas>;
  mygoPortraits?: Record<string, Portrait>;
  mewtypePortraits?: Record<string, Portrait>;
  mujicaPortraits: Record<string, Record<string, Portrait>>;
  anonNormals: Atlas;
  milkDragon: Atlas;
  anonActions: Atlas;
  soyoActions: Atlas;
  soyoTensora: Atlas;
  tomoriActions: Atlas;
  penguin: Atlas;
  ranaParfaitActions: Atlas;
  sakikoCustomerActions: Atlas;
  jabActions: Atlas[];
  strikeAtlases: Record<
    string,
    Partial<Record<"base" | "stage" | "penguin", Atlas>>
  >;
  ranaParfait: { src: string; height: number };
  memeSkills: Record<
    string,
    {
      slots: Record<string, Presentation>;
      variants: Record<string, Presentation>;
    }
  >;
  memeVoices: Record<string, string>;
  penguinVoices: Record<string, string>;
  soyoVoices: Record<string, string>;
  summonVoices: Record<string, string>;
  transformMusic: Record<string, string>;
  soyoSuperVideo?: string;
  soyoFinishArt?: string;
  uikaFinishArt?: string;
  previewCloseups?: Record<
    string,
    Partial<
      Record<"normal" | "stage" | "penguin", { src: string; focus: number }>
    >
  >;
  showcaseArts?: Record<
    string,
    { normal: string; stage?: string; penguin?: string }
  >;
  resultFocus?: Record<
    string,
    Partial<Record<"normal" | "stage" | "penguin", number>>
  >;
  finishArts?: Record<string, string>;
  ultimateFinishes?: Record<string, Record<string, UltimateFinishPresentation>>;
  finishVoices?: Record<string, string>;
}
