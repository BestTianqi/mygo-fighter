import { buildBattleView } from "../functions/buildBattleView";
import { LobbyRoomMessage } from "../../../apis/rooms/LobbyRoomMessage";
import type { StatePacket } from "../../../apis/rooms/objects";
import { PauseRoomMessage } from "../../../apis/rooms/PauseRoomMessage";
import { FinishRoomMessage } from "../../../apis/rooms/FinishRoomMessage";
import { RestartRoomMessage } from "../../../apis/rooms/RestartRoomMessage";
import { RoomConnection } from "../../../apis/rooms/RoomConnection";
import { Match, MOVES, ROSTER, ROUND_END_TIMING } from "../../../game/engine";
import type { Assets } from "../../../assets/objects/Assets";
import type { CombatEvent } from "../../../game/objects/CombatEvent";
import type {
  Format,
  MatchConfig,
  Mode,
} from "../../../game/objects/MatchOptions";
import { Prediction } from "./network/Prediction";
import { normalizeBattleRules } from "../../../game/battleRules";
import { PresentationEvents } from "./network/PresentationEvents";
import type { GameView } from "../objects/GameView";
import { initialView } from "../objects/GameView";
import { AudioDirector } from "./audio/AudioDirector";
import { InputController } from "./input/InputController";
import { NetworkDiagnostics } from "./network/NetworkDiagnostics";
import { PendingSimulationState } from "./network/PendingSimulationState";
import { presentationFor } from "../functions/presentationFor";
import {
  longSuperVideoOwner,
  superStageTransition,
} from "../functions/superStageTransition";
import { CanvasRenderer } from "./rendering/CanvasRenderer";
import { backgroundVideoEnabled } from "./display/backgroundVideoEnabled";
import {
  prepareSuperVideos,
  releaseSuperVideos,
  rotateSuperVideos,
} from "./display/prepareSuperVideos";

/** Coordinates effects at the page boundary. Combat and React rendering stay independent. */
export class GameRuntime {
  private match: Match | null = null;
  private readonly renderer: CanvasRenderer;
  private readonly audio: AudioDirector;
  readonly input: InputController;
  readonly lan: RoomConnection;
  private view: GameView = initialView;
  private listeners = new Set<() => void>();
  private frameId = 0;
  private lastTime = 0;
  private lastPublish = 0;
  private readonly prediction = new Prediction();
  private readonly diagnostics = new NetworkDiagnostics();
  private readonly pendingState = new PendingSimulationState();
  private authoritativeMatch: Match | null = null;
  private readonly presentationEvents = new PresentationEvents();
  private request = 0;
  private battleConfig: MatchConfig | null = null;
  private loadingVideos: AbortController | null = null;
  private disposed = false;
  private dialogWasPaused = false;
  private finishVideoMs: number | null = null;
  private finishAck: number | null = null;
  private finishAckRetry = 0;
  private readonly superVideos = new Map<
    number,
    { key: string; endMs: number; ended: boolean }
  >();

  constructor(
    private readonly assets: Assets,
    private readonly canvas: HTMLCanvasElement,
    restoreRoom = true,
  ) {
    this.renderer = new CanvasRenderer(assets, canvas);
    this.audio = new AudioDirector(assets);
    this.input = new InputController(
      () => this.sendInput(true),
      () => {
        if (this.view.screen === "battle" && this.match && !this.match.paused)
          void this.pause(true);
      },
      () => this.showDialog("moves"),
    );
    this.lan = new RoomConnection({
      onView: (network) => this.publish({ network }),
      onPrepare: (config) => this.start(config, true),
      onState: (packet, wireBytes) => this.receive(packet, wireBytes),
      onInput: (seq, input, now, changed) => {
        if (this.match)
          this.prediction.record(this.match, this.lan.side, seq, input, now);
        if (changed) {
          this.diagnostics.input(now);
          this.diagnostics.inputSent(seq, now);
          if (this.match && (input.left || input.right || input.jump))
            this.diagnostics.motionInput(
              now,
              this.match.fighters[this.lan.side],
            );
        }
      },
      onDisconnect: () => {
        this.pendingState.clear();
        this.prediction.reset();
        this.renderer.resetCorrection();
        this.match?.setPaused(true);
        this.authoritativeMatch?.setPaused(true);
        this.input.clear();
        this.audio.pause(true);
        this.publishMatch();
      },
      onLobby: () => {
        this.pendingState.clear();
        this.request++;
        this.loadingVideos?.abort();
        this.renderer.cancelPrepare();
        releaseSuperVideos(this.view.preparedSuperVideos);
        this.battleConfig = null;
        this.match = null;
        this.audio.stop();
        this.input.clear();
        this.publish({
          screen: "menu",
          phase: "idle",
          fighters: [],
          roundEnd: null,
          lobbyOpen: this.lan.connected,
          cutins: [null, null],
          preparedSuperVideos: new Map(),
        });
      },
    });
    if (restoreRoom && this.lan.restore()) this.publish({ lobbyOpen: true });
    this.frameId = requestAnimationFrame(this.frame);
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.view;
  private publish(changes: Partial<GameView>) {
    if (this.disposed) return;
    this.view = { ...this.view, ...changes };
    this.listeners.forEach((listener) => listener());
  }
  private publishMatch() {
    if (!this.match) return;
    const m = this.lan.connected
      ? (this.authoritativeMatch ?? this.match)
      : this.match;
    this.publish({
      ...buildBattleView(m, this.finishVideoMs),
      superCasts: this.playbackCasts().map((cast) =>
        cast ? { ...cast } : null,
      ),
    });
  }
  private playbackCasts(): Match["superCasts"] {
    if (!this.match) return [];
    if (!this.lan.connected) return this.match.superCasts;
    const authority = this.authoritativeMatch;
    if (!authority) return [];
    const predicted = this.match.superCasts;
    const sameCast = (
      a: Match["superCasts"][number],
      b: Match["superCasts"][number],
    ) =>
      a?.id === b?.id &&
      a?.character === b?.character &&
      a?.attack === b?.attack &&
      a?.form === b?.form;
    const confirmedPrediction =
      this.match.round === authority.round &&
      predicted.every((cast, side) =>
        sameCast(cast, authority.superCasts[side]),
      );
    return authority.superCasts.map((cast, side) =>
      cast && confirmedPrediction && sameCast(cast, predicted[side])
        ? predicted[side]
        : cast,
    );
  }
  private syncSupers() {
    if (!this.match) return;
    const casts = this.playbackCasts().slice();
    const round = this.authoritativeMatch?.round ?? this.match.round;
    let cutins = this.view.cutins;
    const setCutin = (side: number, entry: GameView["cutins"][number]) => {
      if (cutins[side] === entry) return;
      if (cutins === this.view.cutins) cutins = cutins.slice();
      cutins[side] = entry;
    };
    for (let side = 0; side < casts.length; side++) {
      const cast = casts[side];
      if (!cast) {
        if (this.superVideos.delete(side)) setCutin(side, null);
        continue;
      }
      const key = `${round}:${cast.id}:${cast.character}:${cast.form}:${cast.attack}`;
      let playback = this.superVideos.get(side);
      if (playback?.key !== key) {
        const media = presentationFor(
          this.assets,
          {
            character: cast.character,
            stageForm: cast.form === "stage",
            penguin: cast.form === "penguin",
          },
          cast.attack,
        );
        playback = {
          key,
          endMs: Math.round((media?.duration ?? 3) * 1000),
          ended: false,
        };
        this.superVideos.set(side, playback);
        const visible =
          (media?.video || media?.backdrop) && backgroundVideoEnabled();
        setCutin(side, visible ? media : null);
      }
      // Simulation retains the last cast until the next one. Expire only the
      // presentation, including still backdrops that never emit a video end.
      // A late LAN correction must not resurrect a completed clip or voice.
      if (playback.ended || cast.elapsedMs >= playback.endMs) {
        playback.ended = true;
        casts[side] = null;
        setCutin(side, null);
      }
    }
    const owner = longSuperVideoOwner(casts, cutins);
    const audioOwner = owner ?? longSuperVideoOwner(casts);
    if (audioOwner) {
      for (const [side, playback] of this.superVideos) {
        if (side === audioOwner.side || !casts[side]) continue;
        playback.ended = true;
        setCutin(side, null);
      }
    }
    this.audio.syncSupers(casts, round, audioOwner);
    if (cutins !== this.view.cutins)
      this.publish({
        superCasts: casts.map((entry) => (entry ? { ...entry } : null)),
        cutins,
      });
  }
  begin(mode: Mode, format: Format = "1v1") {
    if (this.view.screen === "battle" && !this.lan.connected) this.back();
    this.publish({
      screen: "selection",
      config: {
        mode,
        format,
        characters: format === "3ffa" ? [0, 1, 2] : [0, 1],
        rules: this.view.config?.rules,
        settings: this.view.config?.settings ?? {
          arena: 0,
          difficulty: 1,
          terrain: true,
          sound: this.view.sound,
          dummy: "idle",
        },
      },
      error: "",
    });
  }
  openLobby() {
    this.publish({ lobbyOpen: true, error: "" });
    void this.audio.unlock(this.view.sound);
  }
  closeLobby() {
    void this.lan.leave();
    this.publish({ lobbyOpen: false });
  }
  returnToMenu() {
    // Invalidate an unfinished preload before leaving its screen.
    this.request++;
    this.loadingVideos?.abort();
    if (!this.lan.connected) {
      this.back();
      return;
    }
    this.renderer.cancelPrepare();
    releaseSuperVideos(this.view.preparedSuperVideos);
    this.battleConfig = null;
    // leave() clears the local session before its HTTP cleanup completes.
    void this.lan.leave();
    this.publish({
      screen: "menu",
      phase: "idle",
      roundEnd: null,
      superCasts: [],
      preparedSuperVideos: new Map(),
      cutins: [null, null],
      lobbyOpen: false,
      dialog: null,
      error: "",
    });
  }
  back() {
    this.loadingVideos?.abort();
    this.pendingState.clear();
    this.input.clear();
    this.audio.stop();
    this.match?.setPaused(true);
    if (this.lan.connected) {
      void this.runCommand(new LobbyRoomMessage(this.lan.token).send());
      return;
    }
    this.renderer.cancelPrepare();
    releaseSuperVideos(this.view.preparedSuperVideos);
    this.publish({
      screen: "menu",
      roundEnd: null,
      superCasts: [],
      preparedSuperVideos: new Map(),
      dialog: null,
      cutins: [null, null],
    });
  }
  async start(config: MatchConfig, network = false, resume?: Match) {
    config = {
      ...config,
      mode: !network && config.format === "3ffa" ? "cpu" : config.mode,
      rules: normalizeBattleRules(config.rules, config.format, ROSTER.length),
    };
    if (network)
      config = {
        ...config,
        settings: { ...config.settings, sound: this.view.sound },
      };
    const request = ++this.request;
    this.loadingVideos?.abort();
    const loading = new AbortController();
    this.loadingVideos = loading;
    releaseSuperVideos(this.view.preparedSuperVideos);
    const activeConfig = resume
      ? { ...config, characters: resume.fighters.map((f) => f.character) }
      : config;
    let unclaimed: ReadonlyMap<string, HTMLVideoElement> | undefined;
    this.pendingState.clear();
    this.diagnostics.reset();
    this.publish({
      screen: "loadingBattle",
      roundEnd: null,
      loadingProgress: 0,
      preparedSuperVideos: new Map(),
      superCasts: [],
      config,
      error: "",
      lastMove: "",
      cutins: Array.from(
        { length: config.format === "3ffa" ? 3 : 2 },
        () => null,
      ),
      dialog: null,
    });
    this.audio.stop();
    this.input.clear();
    void this.audio.unlock(config.settings.sound);
    this.superVideos.clear();
    this.finishVideoMs = null;
    this.finishAck = null;
    this.finishAckRetry = 0;
    try {
      let artProgress = 0;
      let videoProgress = 0;
      const progress = () => {
        if (!this.disposed && request === this.request)
          this.publish({
            loadingProgress: Math.floor(60 * artProgress + 39 * videoProgress),
          });
      };
      const [, preparedSuperVideos] = await Promise.all([
        this.renderer.prepare(activeConfig, (fraction) => {
          artProgress = fraction;
          progress();
        }),
        prepareSuperVideos(
          this.assets,
          activeConfig,
          loading.signal,
          (fraction) => {
            videoProgress = fraction;
            progress();
          },
        ).then((videos) => {
          unclaimed = videos;
          return videos;
        }),
        // Give the local face-off time to read when both fighters are cached.
        !resume &&
        !network &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? new Promise<void>((resolve) => window.setTimeout(resolve, 800))
          : undefined,
      ]);
      // Selection or lobby changes can supersede an in-flight image preload.
      if (this.disposed || request !== this.request) return;
      this.match =
        resume ??
        new Match({
          ...config,
          difficulty: config.settings.difficulty,
          dummy: config.settings.dummy,
          terrain: config.settings.terrain
            ? this.assets.stages[config.settings.arena].terrain
            : null,
        });
      if (resume) this.match.setPaused(false);
      else this.match.start();
      this.battleConfig = config;
      // Critical artwork is ready; warm only selected-character audio during READY.
      void this.audio.prepare(this.match);
      this.lastTime = performance.now();
      this.prediction.reset();
      this.authoritativeMatch = null;
      this.presentationEvents.reset();
      this.publish({ connectionStalled: false });
      this.renderer.resetCorrection();
      this.audio.pause(false);
      this.publish({
        screen: "battle",
        loadingProgress: 100,
        preparedSuperVideos,
        lobbyOpen: network,
        sound: config.settings.sound,
      });
      unclaimed = undefined;
      this.publishMatch();
      this.canvas.focus({ preventScroll: true });
    } catch (error) {
      if (request !== this.request) return;
      this.publish({
        screen: network ? "menu" : "selection",
        error: error instanceof Error ? error.message : "无法开始对战",
      });
      if (network) throw error;
    } finally {
      loading.abort();
      if (unclaimed) releaseSuperVideos(unclaimed);
      if (this.loadingVideos === loading) this.loadingVideos = null;
    }
  }
  async restart() {
    if (this.lan.connected)
      return this.runCommand(new RestartRoomMessage(this.lan.token).send());
    if (this.view.config) await this.start(this.view.config);
  }
  resume() {
    if (this.match && this.battleConfig && !this.lan.connected)
      void this.start(this.battleConfig, false, this.match);
  }
  async pause(paused = !this.match?.paused) {
    this.input.clear();
    if (this.lan.connected) {
      try {
        await new PauseRoomMessage(this.lan.token, paused).send();
      } catch (error) {
        this.publish({
          error: error instanceof Error ? error.message : "暂停失败",
        });
        return;
      }
    }
    this.match?.setPaused(paused);
    this.authoritativeMatch?.setPaused(paused);
    this.audio.pause(paused);
    this.publishMatch();
    if (!paused) this.canvas.focus({ preventScroll: true });
  }
  setSound(value: boolean) {
    this.publish({
      sound: value,
      config: this.view.config
        ? {
            ...this.view.config,
            settings: { ...this.view.config.settings, sound: value },
          }
        : null,
    });
    void this.audio.unlock(value);
  }
  showDialog(dialog: NonNullable<GameView["dialog"]>) {
    this.dialogWasPaused = this.match?.paused ?? true;
    if (this.view.screen === "battle") void this.pause(true);
    this.publish({ dialog });
  }
  closeDialog() {
    this.publish({ dialog: null });
    if (this.view.screen === "battle" && !this.dialogWasPaused)
      void this.pause(false);
  }
  clearCutin(side: number) {
    this.publish({
      cutins: this.view.cutins.map((entry, i) => (i === side ? null : entry)),
    });
  }
  async runCommand(command: Promise<unknown>) {
    try {
      await command;
      this.publish({ error: "" });
      return true;
    } catch (error) {
      this.publish({
        error: error instanceof Error ? error.message : "操作失败",
      });
      return false;
    }
  }
  private sendInput(force = false) {
    if (this.lan?.active)
      this.lan.sendInput(this.match?.paused ? {} : this.input.input(0), force);
  }

  private receive(packet: StatePacket, wireBytes: number) {
    if (!this.match || this.view.screen !== "battle") return;
    const now = performance.now();
    this.diagnostics.acknowledge(
      packet.inputState.received,
      packet.inputState.applied,
      this.lan.side,
      now,
    );
    if (this.diagnostics.enabled)
      this.diagnostics.snapshot(now, packet.serverUpdateMs, wireBytes);
    this.pendingState.push(packet, now);
  }
  private applyState(packet: StatePacket, receivedAt: number) {
    if (!this.match || this.view.screen !== "battle") return;
    const now = performance.now();
    const before = this.renderer.positions(this.match);
    const priorPhase = this.authoritativeMatch?.phase;
    const priorPause = this.authoritativeMatch?.paused;
    const reset = this.prediction.receive(
      this.match,
      packet,
      this.lan.side,
      receivedAt,
      this.lan.rtt,
    );
    // Prediction drives visible movement; keep the server snapshot separate so
    // speculative damage and energy never appear as confirmed HUD values.
    this.authoritativeMatch = Object.assign(
      Object.create(this.match),
      packet.state,
    );
    const events = this.presentationEvents.consume(packet, now, this.lan.rtt);
    const snap =
      reset ||
      this.match.paused ||
      this.match.phase !== "fighting" ||
      events.some((e) =>
        ["blink", "roundAdvance", "teamAdvance", "result"].includes(e.type),
      );
    const correction = this.renderer.correct(this.match, before, snap);
    this.diagnostics.add("correctionPx", correction);
    this.audio.pause(this.match.paused);
    this.syncSupers();
    this.consume(events);
    if (this.view.lobbyOpen) this.publish({ lobbyOpen: false });
    if (
      reset ||
      priorPhase !== packet.state.phase ||
      priorPause !== packet.state.paused
    )
      this.publishMatch();
  }
  private consume(events: CombatEvent[]) {
    if (!this.match) return;
    this.renderer.consume(this.match, events);
    this.audio.consume(this.match, events);
    let rosterChanged = false;
    for (const event of events) {
      if (event.type === "attack" && event.attack) {
        this.publish({ lastMove: MOVES[event.attack]?.name ?? "" });
        const side = event.side ?? 0,
          media = presentationFor(
            this.assets,
            this.match.fighters[side],
            event.attack,
          );
        if (
          !MOVES[event.attack]?.cinematic &&
          (media?.video || media?.backdrop) &&
          media.slot === "p" &&
          backgroundVideoEnabled()
        )
          this.publish({
            cutins: this.view.cutins.map((entry, i) =>
              i === side ? media : entry,
            ),
          });
      }
      if (event.type === "result") {
        this.input.clear();
        this.finishVideoMs = null;
        const finishingSide = this.match.roundEnd?.finisher?.side;
        this.publish({
          finishVideoMs: null,
          // Keep the lethal super visible while its sentence finishes and the
          // queued finish video is waiting for its audio clock to start.
          cutins: this.view.cutins.map((media, side) =>
            side === finishingSide ? media : null,
          ),
        });
      }
      if (["roundAdvance", "teamAdvance"].includes(event.type)) {
        this.input.clear();
        this.publish({ cutins: this.match.fighters.map(() => null) });
        rosterChanged = true;
      }
      if (
        ["fighterKO", "fighterRespawn", "fighterEliminated"].includes(
          event.type,
        )
      ) {
        this.clearCutin(event.side ?? 0);
        if (event.type === "fighterRespawn") rosterChanged = true;
        if (!this.lan.connected || event.side === this.lan.side)
          this.input.clear();
        this.publishMatch();
      }
    }
    if (rosterChanged) {
      const match = this.authoritativeMatch ?? this.match;
      void this.audio.prepare(match);
      if (!this.battleConfig || this.assets.edition === "lite") return;
      this.loadingVideos?.abort();
      const loading = new AbortController();
      this.loadingVideos = loading;
      void rotateSuperVideos(
        this.assets,
        {
          ...this.battleConfig,
          characters: match.fighters.map((f) => f.character),
        },
        this.view.preparedSuperVideos,
        loading.signal,
        (preparedSuperVideos) => this.publish({ preparedSuperVideos }),
      );
    }
  }
  private frame = (now: number) => {
    if (this.disposed) return;
    const elapsed = Math.max(0, now - (this.lastTime || now));
    const dt = Math.min(50, elapsed);
    if (this.view.screen === "battle") this.diagnostics.add("frameMs", elapsed);
    this.lastTime = now;
    // Drain even while the lobby overlay is open: the first authority packet
    // closes it. Coalescing avoids replaying obsolete states after a slow frame.
    const pending = this.pendingState.take();
    if (pending) this.applyState(pending.packet, pending.receivedAt);
    if (this.match && this.view.screen === "battle" && !this.view.lobbyOpen) {
      const previous = this.match.inputTick;
      if (this.lan.connected) {
        this.sendInput();
        // LAN cues come from deduplicated server events in receive(). Replaying
        // inputs here advances physics without playing attacks a second time.
        if (this.lan.active) this.prediction.advance(this.match, now, dt);
        const stalled = this.lan.active && this.prediction.stale(now);
        if (stalled !== this.view.connectionStalled)
          this.publish({ connectionStalled: stalled });
      } else {
        this.match.advance(dt, this.input.input(0), this.input.input(1));
        this.syncSupers();
        this.consume(this.match.drainEvents());
      }
      if (this.lan.connected) this.syncSupers();
      const authority = this.lan.connected
        ? this.authoritativeMatch
        : this.match;
      if (
        authority?.roundEnd?.finisher &&
        authority.phaseMs <= ROUND_END_TIMING.total - ROUND_END_TIMING.knockout
      ) {
        const playback = this.audio.updateFinish(
          authority.roundEnd,
          dt,
          authority.paused,
        );
        this.finishVideoMs = playback.videoMs;
        if (playback.complete && !authority.paused) {
          const tick = authority.roundEnd.tick;
          if (!this.lan.connected) {
            for (let side = 0; side < this.match.playerCount; side++)
              this.match.completeFinish(side, tick);
          } else if (
            !authority.finishReady[this.lan.side] &&
            this.finishAck !== tick &&
            now >= this.finishAckRetry
          ) {
            this.finishAck = tick;
            this.finishAckRetry = now + 1000;
            void new FinishRoomMessage(this.lan.token, tick)
              .send()
              .catch(() => {
                if (this.finishAck === tick) this.finishAck = null;
              });
          }
        }
      }
      if (previous !== this.match.inputTick) {
        this.input.consumed();
        this.diagnostics.simulated(now);
      }
      if (this.lan.active && this.diagnostics.enabled)
        this.diagnostics.motion(
          now,
          this.renderer.positions(this.match)[this.lan.side],
        );
      if (
        now - this.lastPublish >= 1000 / 30 &&
        (!this.match.paused ||
          this.view.paused !== this.match.paused ||
          this.lan.connected)
      ) {
        this.lastPublish = now;
        this.publishMatch();
      }
      const { showVideo } = superStageTransition(
        this.view.superCasts,
        this.view.cutins,
        this.view.phase,
      );
      this.renderer.draw(
        this.match,
        dt,
        showVideo,
        this.lan.connected ? this.authoritativeMatch : null,
      );
    }
    if (this.diagnostics.report(now))
      this.publish({ diagnostics: this.diagnostics.text });
    this.frameId = requestAnimationFrame(this.frame);
  };
  dispose() {
    this.disposed = true;
    this.pendingState.clear();
    this.request++;
    this.loadingVideos?.abort();
    releaseSuperVideos(this.view.preparedSuperVideos);
    cancelAnimationFrame(this.frameId);
    this.lan.dispose();
    this.input.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    this.listeners.clear();
  }
}
