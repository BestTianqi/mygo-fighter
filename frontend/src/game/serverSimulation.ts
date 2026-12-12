import { Match } from "./engine";
import { NetworkInputs } from "./NetworkInputs";
import { NETWORK_PROTOCOL, type Snapshot } from "./networkProtocol";
import type { Input } from "./objects/Input";
import type { MatchOptions } from "./objects/MatchOptions";

/** Runs inside a private JVM polyglot context. No DOM, Node, timers or host access. */
export function create(optionsJson: string) {
  const match = new Match(JSON.parse(optionsJson) as MatchOptions);
  const inputs = new NetworkInputs(match.playerCount);
  let time = 0,
    epoch = 0,
    eventId = 0;
  let idleState: string | undefined;
  match.start();

  function running() {
    return !match.paused && (match.phase !== "finished" || match.phaseMs > 0);
  }

  function advance(ms: number, now = time + ms) {
    time = now;
    let left = match.paused ? 0 : Math.max(0, ms);
    if (left > 0) idleState = undefined;
    // Each fixed step consumes latched taps once, including catch-up batches.
    while (left > 0) {
      // The 120 Hz room clock often leaves a fraction of the 10 ms step.
      // No input is observed until a complete step can execute.
      if (match.accumulator + left < 10) {
        match.accumulator += left;
        break;
      }
      const step = Math.min(left, 10 - match.accumulator);
      const phase = match.phase;
      inputs.advance(match, step);
      if (phase === "roundOver" && match.phase === "ready") {
        epoch++;
        inputs.clear();
      }
      left -= step;
    }
    return running();
  }

  return {
    input(side: number, seq: number, json: string) {
      inputs.receive(side, seq, JSON.parse(json) as Input);
    },
    advance,
    // Private Graal bridge only. Report pending events in the same crossing as
    // the clock status, even when the previous tick skipped its send deadline.
    advanceRoom(ms: number, now: number) {
      const active = advance(ms, now);
      return (active ? 1 : 0) | (match.events.length ? 2 : 0);
    },
    pause(value: boolean) {
      idleState = undefined;
      match.setPaused(value);
      inputs.clear();
      epoch++;
    },
    completeFinish(side: number, tick: number) {
      idleState = undefined;
      match.completeFinish(side, tick);
    },
    restart() {
      idleState = undefined;
      match.restart();
      inputs.clear();
      epoch++;
    },
    eventBatch() {
      if (!match.events.length) return null;
      const events = match.drainEvents();
      return JSON.stringify({
        epoch,
        time,
        events: events.map((event) => ({ id: ++eventId, at: time, event })),
      });
    },
    packet() {
      // The 4 Hz idle heartbeat needs fresh time and input receipts. Only the
      // immutable battle state can be reused between control changes.
      if (!running()) {
        idleState ??= JSON.stringify(snapshot());
        return `{"protocol":${NETWORK_PROTOCOL},"epoch":${epoch},"tick":${match.simulationTick},"time":${JSON.stringify(time)},"state":${idleState},"inputState":${JSON.stringify(inputs.state)}}`;
      }
      return JSON.stringify({
        protocol: NETWORK_PROTOCOL,
        epoch,
        tick: match.simulationTick,
        time,
        state: snapshot(),
        inputState: inputs.state,
      });
    },
  };

  function snapshot() {
    // Explicit fields avoid GraalJS's per-packet object-rest enumeration.
    // Snapshot makes a new serializable Match field a type error until mapped.
    return {
      teamIndices: match.teamIndices,
      teamCarry: match.teamCarry,
      teams: match.teams,
      seed: match.seed,
      wins: match.wins,
      round: match.round,
      phase: match.phase,
      paused: match.paused,
      elapsed: match.elapsed,
      accumulator: match.accumulator,
      winner: match.winner,
      fighters: match.fighters,
      roundEnd: match.roundEnd,
      finishReady: match.finishReady,
      remaining: match.remaining,
      waves: match.waves,
      areas: match.areas,
      freeze: match.freeze,
      superCasts: match.superCasts,
      superIntro: match.superIntro,
      inputTick: match.inputTick,
      simulationTick: match.simulationTick,
      previous: match.previous,
      aiThink: match.aiThink,
      aiGuard: match.aiGuard,
      aiGoal: match.aiGoal,
      phaseMs: match.phaseMs,
      entrySides: match.entrySides,
      reason: match.reason,
      soyoSuperId: match.soyoSuperId,
      aiStates: match.aiStates,
      respawnMs: match.respawnMs,
      eliminated: match.eliminated,
    } satisfies Snapshot;
  }
}
