import { memo, useEffect, useRef, useState, type PointerEvent } from "react";
import { KEYS1, schemeFor } from "../../../../game/controls";
import { MOVES } from "../../../../game/combatData";
import type { BattleRules } from "../../../../game/objects/BattleRules";
import type { FighterIdentity } from "../../../../game/objects/Fighter";
import type { TouchInput } from "../../runtime/input/InputController";
import { touchActionIconFor } from "./functions/touchActionIconFor";
import type { TouchAction } from "./objects/TouchAction";
import { TouchActionIcon } from "./TouchActionIcon";
import { TouchAttackButton } from "./TouchAttackButton";
import { TouchStick } from "./TouchStick";

type KeyAction = Exclude<TouchAction, "light" | "heavy">;
const keys = [
  {
    action: "skill1",
    label: "技能一",
    position: "left-[30%] top-[54%] w-[max(21%,44px)]",
  },
  {
    action: "skill2",
    label: "技能二",
    position: "left-[49%] top-[34%] w-[max(21%,44px)]",
  },
  {
    action: "skill3",
    label: "技能三",
    position: "left-[69.5%] top-[21%] w-[max(21%,44px)]",
  },
  {
    action: "transform",
    label: "变身",
    position: "left-[22%] top-[21%] w-[max(19%,44px)] [--rim:#d2a6ff]",
  },
  {
    action: "super",
    label: "奥义",
    position: "left-[88.5%] top-[38%] w-[23%] [--rim:#ffda74]",
  },
  {
    action: "dash",
    label: "冲刺",
    position: "left-[18%] top-[83%] w-[24%] [--rim:#6aebff]",
  },
] as const satisfies readonly {
  action: KeyAction;
  label: string;
  position: string;
}[];

function TouchKey({
  action,
  label,
  position,
  moveKey,
  input,
  disabled,
}: {
  action: KeyAction;
  label: string;
  position: string;
  moveKey?: string;
  input: TouchInput;
  disabled: boolean;
}) {
  const [pressed, setPressed] = useState(false);
  const pointers = useRef(new Set<number>());
  const code = KEYS1[action];
  const keyName = code.slice(3);
  const move = moveKey ? MOVES[moveKey] : undefined;
  function release() {
    if (!pointers.current.size) return;
    pointers.current.clear();
    setPressed(false);
    input.release(code);
  }
  function end(event: PointerEvent<HTMLButtonElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    if (pointers.current.size === 1) release();
    else pointers.current.delete(event.pointerId);
  }
  useEffect(() => {
    const hidden = () => {
      if (document.hidden) release();
    };
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", hidden);
      release();
    };
  }, [input, code]);
  useEffect(() => {
    if (disabled) release();
  }, [disabled]);
  const skill = action.startsWith("skill");
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={pressed}
      aria-label={label}
      aria-description={move?.name ?? "向当前方向冲刺"}
      aria-keyshortcuts={keyName}
      data-action={action}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        pointers.current.add(event.pointerId);
        if (pointers.current.size === 1) {
          setPressed(true);
          input.press(code, true);
        }
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      className={`pointer-events-auto absolute aspect-square -translate-x-1/2 -translate-y-1/2 touch-none rounded-full border-2 border-[var(--rim)] bg-[radial-gradient(ellipse_at_50%_110%,color-mix(in_srgb,var(--rim)_36%,transparent),transparent_73%)] bg-[#101828de] text-white shadow-[0_0_0_2px_#0b111bc7,inset_0_0_0_2px_#080e18a6,0_3px_6px_#05091e66] transition-[scale,filter] duration-75 outline-none select-none [container-type:inline-size] [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-white disabled:opacity-35 disabled:grayscale aria-pressed:scale-90 aria-pressed:brightness-150 ${position}`}
    >
      <TouchActionIcon action={touchActionIconFor(action, move)} />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 bottom-[6%] font-black leading-none text-[var(--rim)] text-shadow-sm text-shadow-black ${skill ? "text-[clamp(11px,26cqw,17px)] italic" : "text-[clamp(9px,18cqw,13px)]"}`}
      >
        {skill ? keyName : keyName + " " + label}
      </span>
    </button>
  );
}

// Keep the same thumb positions across forms, even if H is unavailable.
export const TouchControls = memo(function TouchControls({
  input,
  fighter,
  rules,
  interactionKey = "",
}: {
  input: TouchInput;
  fighter: FighterIdentity;
  rules?: BattleRules;
  interactionKey?: string;
}) {
  const scheme = schemeFor(fighter);
  const moveKeys = {
    skill1: scheme.base[0],
    skill2: scheme.base[1],
    skill3: scheme.base[2],
    transform: scheme.transform,
    super: scheme.super,
    dash: undefined,
  };
  const gestureKey = `${fighter.character}:${!!fighter.penguin}:${!!fighter.stageForm}:${interactionKey}`;
  return (
    <div
      role="group"
      aria-label="触屏操作"
      className="pointer-events-none flex w-full touch-none items-end justify-between font-[family-name:var(--fight-ui)] select-none"
    >
      <TouchStick input={input} interactionKey={interactionKey} />
      <div
        key={gestureKey}
        role="group"
        aria-label="攻击与技能"
        className="relative aspect-[25/18] w-[min(68%,316px)] shrink-0 [--rim:#c2eaff] landscape:w-[clamp(210px,min(37vw,68dvh),336px)]"
      >
        <TouchAttackButton input={input} disabled={!!rules?.disableNormals} />
        {keys.map((key) => {
          const { action } = key;
          if (action === "transform" && !scheme.transform) return null;
          return (
            <TouchKey
              key={action}
              {...key}
              input={input}
              moveKey={moveKeys[action]}
              disabled={
                !!(
                  (action === "super" && rules?.disableSupers) ||
                  (action === "transform" && rules?.disableTransform)
                )
              }
            />
          );
        })}
      </div>
    </div>
  );
});
