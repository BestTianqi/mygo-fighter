import { useEffect, useRef, useState } from "react";
import { KEYS1 } from "../../../../game/controls";
import type { TouchInput } from "../../runtime/input/InputController";
import { TouchActionIcon } from "./TouchActionIcon";

const HOLD_MS = 300;
type AttackGesture = "idle" | "pending" | "heavy";

/** A tap sends one J pulse; a hold sends K once and never also sends J. */
export function TouchAttackButton({
  input,
  disabled,
}: {
  input: TouchInput;
  disabled: boolean;
}) {
  const [phase, setPhase] = useState<AttackGesture>("idle");
  const gesture = useRef<AttackGesture>("idle");
  const pointers = useRef(new Set<number>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedAt = useRef(0);

  function finish(commit: boolean, updateView = true) {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    if (gesture.current === "heavy") input.release(KEYS1.heavy);
    else if (commit && gesture.current === "pending" && !disabled) {
      // A busy frame can delay the timer; duration still decides the gesture.
      const code =
        performance.now() - startedAt.current >= HOLD_MS
          ? KEYS1.heavy
          : KEYS1.light;
      input.press(code, true);
      input.release(code);
    }
    pointers.current.clear();
    gesture.current = "idle";
    if (updateView) setPhase("idle");
  }
  useEffect(() => {
    finish(false);
    const cancel = () => finish(false);
    const hidden = () => {
      if (document.hidden) cancel();
    };
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", hidden);
      finish(false, false);
    };
  }, [input]);
  useEffect(() => {
    if (disabled) finish(false);
  }, [disabled, input]);

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label="普攻与重击"
      aria-description="轻点普攻，按住300毫秒重击"
      aria-keyshortcuts="J K"
      aria-pressed={phase !== "idle"}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        pointers.current.add(event.pointerId);
        if (gesture.current !== "idle") return;
        gesture.current = "pending";
        startedAt.current = performance.now();
        setPhase("pending");
        timer.current = setTimeout(() => {
          timer.current = null;
          if (gesture.current !== "pending" || !pointers.current.size) return;
          gesture.current = "heavy";
          setPhase("heavy");
          input.press(KEYS1.heavy, true);
        }, HOLD_MS);
      }}
      onPointerUp={(event) => {
        if (!pointers.current.delete(event.pointerId)) return;
        if (!pointers.current.size) finish(true);
      }}
      onPointerCancel={() => finish(false)}
      onLostPointerCapture={(event) => {
        if (!pointers.current.delete(event.pointerId)) return;
        if (!pointers.current.size) finish(false);
      }}
      data-action="attack"
      data-phase={phase}
      className="pointer-events-auto absolute top-[76%] left-[80%] aspect-square w-[32%] -translate-x-1/2 -translate-y-1/2 touch-none rounded-full border-2 border-[#ffcb8c] bg-[radial-gradient(ellipse_at_45%_10%,#ff9e49,#da411df0_52%,#681920_96%)] text-white shadow-[0_0_0_2px_#170a16d9,inset_0_0_0_3px_#6c180dcc,0_3px_8px_#19061594] transition-[scale,filter] duration-75 outline-none select-none [container-type:inline-size] [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-white disabled:opacity-35 disabled:grayscale aria-pressed:scale-95 aria-pressed:brightness-110"
    >
      <TouchActionIcon action={phase === "heavy" ? "heavy" : "light"} />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-[10%] text-[clamp(10px,16cqw,15px)] font-black leading-none text-shadow-sm text-shadow-black"
      >
        {phase === "heavy" ? "K 重击" : "J / K"}
      </span>
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        className="pointer-events-none absolute inset-0 size-full -rotate-90"
      >
        <circle
          cx="50"
          cy="50"
          r="47"
          pathLength="100"
          fill="none"
          stroke="#fff79f"
          strokeWidth="6"
          strokeDasharray="100"
          strokeDashoffset={phase === "idle" ? 100 : 0}
          style={{
            transition:
              phase === "pending"
                ? `stroke-dashoffset ${HOLD_MS}ms linear`
                : "none",
          }}
        />
      </svg>
    </button>
  );
}
