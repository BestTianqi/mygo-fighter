/** The shared cast / audio clock also drives motion, so pause and LAN correction
 * never leave a second animation running. Original art remains at its native aspect. */
export function MotionBackdrop({
  src,
  timeMs,
  durationMs,
  line,
  underHud = false,
}: {
  src: string;
  timeMs: number;
  durationMs: number;
  line?: string;
  underHud?: boolean;
}) {
  const t = Math.min(1, Math.max(0, timeMs / Math.max(durationMs, 1)));
  const drift = 0.5 - Math.cos(t * Math.PI) * 0.5;
  const sweep = Math.min(1, t * 2.1);
  return (
    <div
      data-motion-backdrop=""
      className={`relative h-full w-full min-w-0 shrink-0 overflow-hidden bg-void ${underHud ? "top-[20%] [mask-image:linear-gradient(transparent,black_10%)]" : ""}`}
    >
      <img
        src={src}
        alt=""
        draggable={false}
        className="absolute inset-0 h-full w-full origin-top object-cover object-[27%_top] motion-safe:transition-transform motion-safe:duration-[48ms] motion-safe:ease-linear motion-reduce:transform-none!"
        style={{
          transform: `translate3d(${1.7 - 3.4 * drift}%, 0, 0) scale(${1.045 + 0.092 * drift})`,
        }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-linear-to-t from-void/70 via-transparent to-void/25"
      />
      <div
        aria-hidden="true"
        className="absolute -inset-y-1/2 w-1/4 bg-linear-to-r from-transparent via-white/15 to-transparent motion-reduce:hidden"
        style={{
          transform: `translate3d(${-240 + 870 * sweep}%,0,0) skewX(-26deg)`,
        }}
      />
      {line && timeMs >= 900 && (
        <p className="absolute inset-x-[8%] bottom-[8%] text-center font-black text-balance text-ivory text-shadow-lg text-shadow-black [font-size:clamp(12px,2.4cqw,42px)]">
          {line}
        </p>
      )}
    </div>
  );
}
