import type { TouchAction } from "./objects/TouchAction";

// All paths use the same 48-unit grid and remain legible without the game atlases.
const fist =
  "M8 15l1-6 4-2 3 1 1 10-4 3-4-1zm10-9 5-2 3 2 1 10-4 3-4-1zm10 0 5-1 3 3 1 10-4 2-4-2zm10 4 5 1 2 3-1 8-4 1-2-3zM6 24l3-2 7 2 5-3 6-1 6 3 9 2-4 9-4 4v6H14v-6L5 30zm5 3 9 6 6-7 4-1-6-2-6 5z";
const paths = {
  light: fist,
  heavy: fist,
  dash: "M4 8h10l14 16-14 16H4l14-16zm17 0h10l14 16-14 16H21l14-16z",
  skill1:
    "M44 6C29 7 8 16 4 36c10-10 22-14 34-15L24 18zM9 42c6-10 19-17 34-18L30 37l1-6z",
  skill2:
    "M0 18l22-6C36 7 45 14 45 24s-10 17-23 12L2 31l18-1-4-4-15-2 17-3 3-3zm23 6a9 9 0 1018 0 9 9 0 10-18 0zm4 0a5 5 0 1010 0 5 5 0 10-10 0z",
  skill3:
    "M28 1l1 14 13-8-6 14 11 1-12 8 5 11-14-7-8 12-2-12-15 3 12-12L3 13l16 5zm-5 16-3 8-6 5 10-2 4 5 1-8 6-5-8 2z",
  transform: "M24 1l18 19-8 10-10-11-10 11-8-10zm0 25 15 16-15-6-15 6z",
  super:
    "M28 1l-4 14 17-5-20 23 4-14-15 5zm-15 7-4 7-5 9c-2 12 10 23 24 21C13 42 6 30 13 8zm26 12 6-5c4 19-7 30-25 32 13-5 19-14 19-27z",
  guardSkill: "M24 2l18 7v12q-1 15-18 24Q7 36 6 21V9zm0 6-13 5v8q1 11 13 18z",
  heal: "M17 4h14v13h13v14H31v13H17V31H4V17h13z",
  wave: "M3 15l6-4q11 13 0 26l-6-4q7-9 0-18zm11-5 6-4q15 18 0 36l-6-4q11-14 0-28zM26 6l6-4q20 22 0 44l-6-4q16-18 0-36z",
} satisfies Record<TouchAction | "guardSkill" | "heal" | "wave", string>;

export function TouchActionIcon({ action }: { action: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 48 48"
      fill="currentColor"
      className="pointer-events-none absolute top-[9%] left-1/2 size-[56%] -translate-x-1/2 drop-shadow-[0_1px_1px_#130f24]"
    >
      <path
        fillRule="evenodd"
        d={paths[action]}
        transform={action === "heavy" ? "rotate(-18 24 24)" : undefined}
      />
    </svg>
  );
}
