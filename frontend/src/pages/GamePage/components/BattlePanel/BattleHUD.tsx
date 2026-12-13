import type { Assets } from "../../../../assets/objects/Assets";
import { ROSTER } from "../../../../game/engine";
import type { GameView } from "../../objects/GameView";
import { FighterArtwork } from "../FighterArtwork";

export function BattleHUD({
  view,
  assets,
  mobile,
}: {
  view: GameView;
  assets: Assets;
  mobile: boolean;
}) {
  const brawl = view.config?.format === "3ffa";
  const rules = view.config?.rules;
  const clock = rules?.infiniteTime
    ? "∞"
    : String(Math.ceil(view.remaining / 1000)).padStart(2, "0");
  const timer = (
    <div
      className={`hud-clock flex shrink-0 items-center justify-center text-center text-shadow-md text-shadow-black ${brawl ? "gap-2" : "flex-col"}`}
    >
      <strong
        aria-label={rules?.infiniteTime ? "无限时间" : "剩余时间"}
        className={`font-[family-name:var(--fight-type)] leading-none font-black italic ${brawl ? "text-[1.5em]" : "text-[2.65em] @max-[640px]:text-[2.15em]"}`}
      >
        {clock}
      </strong>
      <span className="text-[max(9px,0.62em)] whitespace-nowrap">
        {brawl ? "三人混战" : `第 ${view.round} 回合`}
        {rules?.oneHitKO && <span className="block text-gold">一击决胜</span>}
      </span>
    </div>
  );
  return (
    <div
      aria-label="对战状态"
      data-hud={mobile ? "compact" : "arena"}
      className={`pointer-events-none @container font-[family-name:var(--fight-ui)] text-white tabular-nums ${mobile ? "w-full" : "absolute inset-x-0 top-0 z-10 bg-linear-to-b from-black/85 via-black/40 to-transparent pb-[4%]"}`}
    >
      <div
        className={`grid items-start ${brawl ? "grid-cols-3 gap-x-[1.6%]" : "grid-cols-[minmax(0,1fr)_minmax(50px,7.7%)_minmax(0,1fr)]"} ${mobile ? "text-[clamp(10px,1.7cqw,13px)]" : "px-[2.55%] pt-[0.8%] text-[clamp(11px,1.48cqw,30px)]"}`}
      >
        {brawl && <div className="col-span-3 mb-0.5">{timer}</div>}
        {view.fighters[0] && (
          <FighterHUD view={view} assets={assets} side={0} mobile={mobile} />
        )}
        {!brawl && timer}
        {view.fighters.slice(1).map((_, i) => (
          <FighterHUD
            key={i + 1}
            view={view}
            assets={assets}
            side={i + 1}
            mobile={mobile}
          />
        ))}
      </div>
    </div>
  );
}

function FighterHUD({
  view,
  assets,
  side,
  mobile,
}: {
  view: GameView;
  assets: Assets;
  side: number;
  mobile: boolean;
}) {
  const f = view.fighters[side];
  const brawl = view.config?.format === "3ffa";
  const reverse = !brawl && side === 1;
  const remaining = view.teamRemaining[side] ?? 0;
  const respawn = view.respawnMs[side] ?? 0;
  const lineup = view.config?.teams?.[side] ?? [];
  const current = lineup.length - remaining;
  const max = view.config?.rules?.maxHealth ?? 200;
  const hp = Math.min(max, Math.max(0, f.hp));
  const energy = Math.min(100, Math.max(0, f.energy));
  const label =
    view.network.room || view.config?.mode === "duel" || side === 0
      ? `${side + 1}P`
      : brawl
        ? `CPU ${side}`
        : "CPU";
  const self = view.network.room && view.network.side === side;
  const who = self ? label + " · 你" : label;
  const order = reverse ? "flex-row-reverse" : "";
  const hero = {
    character: f.character,
    penguin: f.character === 2 && f.transformed,
    stageForm: f.character !== 2 && f.transformed,
  };
  const status =
    brawl && !remaining
      ? "已淘汰"
      : respawn > 0
        ? `${Math.ceil(respawn / 1000)} 秒后上场`
        : f.lifesteal
          ? `吸血 ${Math.round(f.lifesteal.ratio * 100)}% · ${Math.ceil(f.lifesteal.ms / 1000)}秒`
          : view.config?.rules?.vampire
            ? "吸血 25%"
            : "";
  return (
    <div
      data-hud-side={side}
      aria-label={`${who} · ${f.name}`}
      className={`relative flex min-w-0 items-start text-shadow-sm text-shadow-black ${order} ${side === 0 ? "[--team:#ff8047]" : side === 1 ? "[--team:#58dcf8]" : "[--team:#d9abff]"} ${brawl && !remaining ? "opacity-55" : ""}`}
    >
      <div
        className={`relative shrink-0 border-(--team) bg-black ${mobile ? "size-[2.85em] border" : "mt-[0.38em] size-[3.23em] border-2"} ${brawl ? "@max-[620px]:hidden" : ""}`}
      >
        <FighterArtwork assets={assets} fighter={hero} />
      </div>
      <div className="min-w-0 flex-1">
        <div
          className={`flex h-[1.72em] items-center gap-[0.35em] px-[0.44em] ${order}`}
        >
          <strong className="min-w-0 truncate text-[1.13em] @max-[420px]:text-[1em] leading-none font-black italic">
            {f.name}
          </strong>
          <span className="shrink-0 text-[max(9px,0.65em)] font-bold whitespace-nowrap text-(--team)">
            {who}
            {f.transformed && " ✦"}
          </span>
          <div className="flex-1" />
          {lineup.length > 1 ? (
            <div
              aria-label={`${label} 出场顺序，剩余 ${remaining} 人`}
              className={`flex max-w-[46%] items-center gap-[0.24em] ${reverse ? "" : "flex-row-reverse"} ${brawl ? "@max-[770px]:hidden" : "@max-[540px]:hidden"}`}
            >
              {lineup.map((id, index) => {
                const active = index === current;
                const state =
                  index < current
                    ? "退场"
                    : active
                      ? respawn > 0
                        ? "待登场"
                        : "出战"
                      : "替补";
                return (
                  <span
                    key={index}
                    role="img"
                    aria-label={`${ROSTER[id].name} · ${state}`}
                    className={`relative aspect-square w-[1.43em] min-w-0 overflow-hidden ${active ? "ring-2 ring-(--team)" : index < current ? "opacity-30 grayscale" : ""}`}
                  >
                    <FighterArtwork
                      assets={assets}
                      fighter={
                        active && !respawn && f.character === id
                          ? hero
                          : { character: id }
                      }
                    />
                  </span>
                );
              })}
            </div>
          ) : (
            <small className="shrink-0 text-[max(9px,0.65em)] whitespace-nowrap text-ivory/85">
              胜 {view.wins[side] ?? 0}
            </small>
          )}
        </div>
        <div
          role="meter"
          aria-label={`${side + 1}P 生命`}
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={hp}
          className="h-[0.82em] overflow-hidden border-y border-black/60 bg-[#641e30]"
        >
          <div
            className={`h-full bg-(--team) transition-[width] duration-75 motion-reduce:transition-none ${reverse ? "" : "ml-auto"}`}
            style={{ width: `${(hp / max) * 100}%` }}
          />
        </div>
        <div
          className={`mt-[0.14em] flex items-center gap-[.5em] @max-[440px]:gap-[.28em] leading-none ${order}`}
        >
          <div
            role="meter"
            aria-label={`${side + 1}P 共鸣`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={energy}
            className="relative h-[0.34em] min-w-0 max-w-[53%] flex-1 bg-black/65 after:absolute after:inset-0 after:bg-[repeating-linear-gradient(to_right,transparent_0_calc(20%_-_1px),#261c21_calc(20%_-_1px)_20%)]"
          >
            <div
              className={`h-full bg-[#ffe5a0] ${reverse ? "ml-auto" : ""}`}
              style={{ width: `${energy}%` }}
            />
          </div>
          <strong className="text-[max(9px,0.64em)] whitespace-nowrap text-[#ffe5a0]">
            {view.config?.rules?.infiniteEnergy ? "∞" : Math.floor(energy)}
            <span className="@max-[430px]:hidden"> 共鸣</span>
          </strong>
          <small className="text-[max(9px,0.64em)] whitespace-nowrap">
            {Math.ceil(hp)}
            <span className="@max-[620px]:hidden"> / {max}</span> HP
          </small>
          {lineup.length > 1 && (
            <small
              className={`whitespace-nowrap text-[9px] ${brawl ? "@min-[770px]:hidden" : "@min-[540px]:hidden"}`}
            >
              余{remaining}
            </small>
          )}
        </div>
        {(status || f.beats > 0) && (
          <div
            className={`mt-0.5 text-[max(9px,0.7em)] text-rose-100 ${reverse ? "text-right" : ""}`}
          >
            {status} {f.beats > 0 && `${f.beats} 拍`}
          </div>
        )}
      </div>
      {f.combo > 1 && (
        <span
          className={`font-[family-name:var(--fight-type)] leading-none font-black text-gold italic text-shadow-md text-shadow-black ${mobile ? "absolute top-full z-10 text-[1.12em]" : "absolute top-full mt-[0.4em] text-[1.8em]"} ${reverse ? "right-0" : "left-0"}`}
        >
          {f.combo} HITS
        </span>
      )}
    </div>
  );
}
