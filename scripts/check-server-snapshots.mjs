import assert from "node:assert/strict";
import { evaluate } from "./kernel.mjs";
const { Match, ROSTER } = await evaluate("frontend/src/game/engine.ts", [
  "Match",
  "ROSTER",
]);
const { NetworkInputs } = await evaluate("frontend/src/game/NetworkInputs.ts", [
  "NetworkInputs",
]);
const { create } = await evaluate("frontend/src/game/serverSimulation.ts", [
  "create",
]);
let checks = 0;
let publishes = 0,
  batches = 0;
for (const format of ["1v1", "3ffa"]) {
  for (let character = 0; character < ROSTER.length; character++) {
    const options = {
      mode: "duel",
      format,
      seed: 128,
      characters: [character, (character + 1) % ROSTER.length],
      ...(format === "3ffa"
        ? {
            teams: Array.from({ length: 3 }, (_, side) =>
              Array.from(
                { length: 3 },
                (_, index) => (character + side + index) % ROSTER.length,
              ),
            ),
          }
        : {}),
      rules: { infiniteTime: true, initialEnergy: 100 },
    };
    const match = new Match(options),
      inputs = new NetworkInputs(match.playerCount);
    const server = create(JSON.stringify(options));
    let eventId = 0,
      epoch = 0;
    match.start();
    for (let tick = 0; tick < 1600; tick++) {
      if (tick % 20 === 0)
        for (let side = 0; side < match.playerCount; side++) {
          const input = {
            unified: true,
            [side ? "left" : "right"]: tick % 80 < 40,
            light: tick % 40 === 0,
            heavy: tick % 100 === 0,
            skill1: tick % 160 === 0,
            skill2: tick % 240 === 0,
            transform: tick % 300 === 0,
            super: tick % 400 === 0,
          };
          inputs.receive(side, tick, input);
          server.input(side, tick, JSON.stringify(input));
        }
      if (tick === 800 || tick === 820) {
        match.setPaused(tick === 800);
        inputs.clear();
        server.pause(tick === 800);
        epoch++;
      }
      if (tick === 1200) {
        match.restart();
        inputs.clear();
        server.restart();
        epoch++;
      }
      inputs.advance(match, 10);
      const time = (tick + 1) * 10;
      const status = server.advanceRoom(10, time);
      assert.equal(
        Boolean(status & 1),
        !match.paused && (match.phase !== "finished" || match.phaseMs > 0),
      );
      assert.equal(Boolean(status & 2), match.events.length > 0);
      if (tick % 40 === 0) {
        const { options: _options, events: _events, ...state } = match;
        const packet = JSON.parse(server.packet());
        assert.deepEqual(
          packet.state,
          JSON.parse(JSON.stringify(state)),
          `${format}/${character}/${tick}: every serializable Match field must be sent`,
        );
        assert.deepEqual(
          packet.inputState,
          JSON.parse(JSON.stringify(inputs.state)),
        );
        checks++;
      }
      // Publish every other advance. A skipped tick must not discard events or
      // assign IDs until the reliable batch is actually drained.
      if (tick % 2 === 1) {
        publishes++;
        if (!(status & 2)) continue;
        batches++;
        const expected = {
          epoch,
          time,
          events: match
            .drainEvents()
            .map((event) => ({ id: ++eventId, at: time, event })),
        };
        assert.deepEqual(
          JSON.parse(server.eventBatch()),
          JSON.parse(JSON.stringify(expected)),
        );
        assert.equal(server.eventBatch(), null);
      }
    }
  }
}
assert.ok(batches > 0 && batches < publishes);

// Reproduce the room's 120 Hz clock, interrupted by fractional and catch-up
// steps. Compare with the original fixed-step driver that always merges input.
{
  const options = {
    mode: "duel",
    characters: [0, 1],
    rules: { infiniteTime: true },
  };
  const match = new Match(options);
  const inputs = new NetworkInputs();
  const server = create(JSON.stringify(options));
  match.start();
  let time = 0;
  for (let i = 0; i < 600; i++) {
    const ms = [8.333333, 8.333334, 0.1, 1.25, 50, 7.875][i % 6];
    const side = i % 2,
      input = { unified: true, light: i % 11 === 0 };
    inputs.receive(side, i, input);
    server.input(side, i, JSON.stringify(input));
    let left = ms;
    while (left > 0) {
      const step = Math.min(left, 10 - match.accumulator);
      inputs.advance(match, step);
      left -= step;
    }
    time += ms;
    server.advanceRoom(ms, time);
    const packet = JSON.parse(server.packet());
    const { options: _options, events: _events, ...state } = match;
    assert.deepEqual(packet.state, JSON.parse(JSON.stringify(state)));
    assert.deepEqual(packet.inputState, inputs.state);
    assert.equal(packet.time, time);
  }
  server.pause(true);
  const idle = JSON.parse(server.packet());
  for (let i = 0; i < 8; i++) {
    time += 250;
    server.input(0, 700 + i, JSON.stringify({ right: true }));
    assert.equal(server.advanceRoom(0, time) & 1, 0);
    const packet = JSON.parse(server.packet());
    assert.equal(packet.time, time);
    assert.deepEqual(packet.state, idle.state);
    assert.equal(packet.inputState.received[0], 700 + i);
    assert.equal(packet.inputState.applied[0], idle.inputState.applied[0]);
  }
  server.pause(false);
  server.advanceRoom(10, time + 10);
  assert.equal(JSON.parse(server.packet()).tick, idle.tick + 1);
  server.restart();
  server.pause(true);
  const restarted = JSON.parse(server.packet());
  assert.equal(restarted.state.phase, "ready");
  assert.equal(
    restarted.tick,
    idle.tick + 1,
    "the match clock remains monotonic",
  );
  assert.equal(restarted.state.inputTick, 0);
}
console.log(
  `Verified ${checks} complete snapshots across all ${ROSTER.length} characters, 600 fractional steps and idle heartbeats. ${batches} reliable event calls for ${publishes} sends.`,
);
