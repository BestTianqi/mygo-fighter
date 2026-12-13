import {
  useEffect,
  useCallback,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { KEYS1 } from "../../../../game/controls";
import type { TouchInput } from "../../runtime/input/InputController";
import { stickDirections } from "./functions/stickDirections";

const axes = [KEYS1.jump, KEYS1.right, KEYS1.crouch, KEYS1.left];

/** Keep the stick independent of the attacking finger. */
export function TouchStick({
  input,
  interactionKey,
}: {
  input: TouchInput;
  interactionKey: string;
}) {
  const pointer = useRef<number | null>(null);
  const held = useRef(new Set<string>());
  const knob = useRef<HTMLSpanElement>(null);
  const [lit, setLit] = useState(0);
  const drive = useCallback(
    (dx: number, dy: number) => {
      const length = Math.max(1, Math.hypot(dx, dy));
      const x = dx / length,
        y = dy / length;
      const next = stickDirections(x, y, held.current);
      for (const code of held.current) if (!next.has(code)) input.release(code);
      for (const code of next)
        if (!held.current.has(code)) input.press(code, true);
      held.current = next;
      setLit(
        axes.reduce((bits, k, i) => (next.has(k) ? bits | (1 << i) : bits), 0),
      );
      if (knob.current)
        knob.current.style.transform = `translate(${x * 77}%,${y * 77}%)`;
    },
    [input],
  );
  const release = useCallback(() => {
    pointer.current = null;
    drive(0, 0);
  }, [drive]);
  useEffect(() => {
    const hidden = () => {
      if (document.hidden) release();
    };
    window.addEventListener("blur", release);
    window.addEventListener("resize", release);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("blur", release);
      window.removeEventListener("resize", release);
      document.removeEventListener("visibilitychange", hidden);
      release();
    };
  }, [release, interactionKey]);
  function move(event: PointerEvent<HTMLButtonElement>) {
    if (pointer.current !== event.pointerId) return;
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    drive(
      ((event.clientX - box.left) * 2) / box.width - 1,
      ((event.clientY - box.top) * 2) / box.height - 1,
    );
  }
  function end(event: PointerEvent<HTMLButtonElement>) {
    if (pointer.current === event.pointerId) release();
  }
  return (
    <div className="relative mb-[min(3dvh,16px)] ml-[min(1vw,12px)] w-[min(31%,166px)] shrink-0 landscape:ml-[min(3vw,36px)] landscape:w-[clamp(100px,36dvh,176px)]">
      <button
        type="button"
        aria-label="方向摇杆，左右移动，上推跳跃，下推蹲下，后拉防御"
        data-stick={lit}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (pointer.current !== null) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          pointer.current = e.pointerId;
          move(e);
        }}
        onPointerMove={move}
        onPointerUp={end}
        onLostPointerCapture={end}
        onPointerCancel={end}
        className="pointer-events-auto relative block aspect-square w-full touch-none rounded-full border-2 border-white/50 bg-[radial-gradient(circle,#09122399_30%,#1a243456_58%,#0c1425ba)] shadow-[0_0_0_3px_#0c122755,inset_0_0_0_4px_#161c2b66] select-none [-webkit-touch-callout:none]"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          className="pointer-events-none absolute inset-0 size-full"
        >
          <circle
            cx="50"
            cy="50"
            r="32"
            fill="none"
            stroke="#ffffff66"
            strokeDasharray="1 4"
            strokeWidth="2"
          />
          {axes.map((key, i) => (
            <g
              key={key}
              transform={`rotate(${90 * i} 50 50)`}
              fill={lit & (1 << i) ? "#ffcb70" : "#fff9efcb"}
            >
              <path d="M39 16L50 5l11 11-11-4z" />
              <path opacity=".7" d="M44 20l6-5 6 5-6-2z" />
              {lit & (1 << i) ? (
                <path
                  d="M27 9A47 47 0 0 1 73 9"
                  stroke="#ff973f"
                  strokeWidth="3"
                  fill="none"
                />
              ) : null}
            </g>
          ))}
        </svg>
        <span
          ref={knob}
          aria-hidden="true"
          className="pointer-events-none absolute top-[29%] left-[29%] size-[42%] rounded-full border-2 border-white/85 bg-[radial-gradient(circle_at_35%_25%,#7e94ac,#263044_78%)] shadow-[inset_0_0_0_3px_#111c2e77,0_3px_8px_#06051199]"
        >
          <span
            className={`absolute inset-[34%] rounded-full ${lit ? "bg-[#ffb44e]" : "bg-white/80"}`}
          />
        </span>
      </button>
    </div>
  );
}
