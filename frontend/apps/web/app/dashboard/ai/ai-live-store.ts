/**
 * Connection to the AI service's live stream and the state the page renders.
 *
 * The page is public. Every connection starts with a 60-second, single-use
 * ticket from the API (POST /ai-dashboard/ticket, no session, rate-limited per
 * IP), sent as the first WebSocket message: the AI service streams only to
 * browsers that went through the API. Message formats: AI module/dashboard_ai_models
 * (server/car_loop.py, gateway/dashboard.py).
 *
 * High-rate signals (ECG/PPG at 250 Hz, every 200 ms) go straight into the
 * canvas charts and never through React; everything else is an immutable
 * snapshot for useSyncExternalStore.
 */
import {
  AI_DASHBOARD_WS_URL,
  issueAiDashboardTicket,
} from "../../../lib/api/ai-dashboard";
import { ApiError } from "../../../lib/api/client";
import {
  FaceView,
  MODELS,
  ProbChart,
  StripChart,
  TRACE_COLOR,
  type ModelName,
} from "./ai-charts";

// ------------------------------------------------------------ messages
export interface ModelInfo {
  model: ModelName;
  files: string[];
  threshold: number;
  rule: string;
}

interface Hello {
  type: "hello";
  scenarios: Array<{ name: string }>;
  models: ModelInfo[];
  playing: boolean;
}

export interface Scenario {
  type: "scenario";
  name: string;
  duration: number;
  event: [number, number] | null;
  event_text: string;
  index: number;
  total: number;
  simulated: boolean;
  sources: Record<string, string>;
  notes: string[];
}

export interface Gateway {
  type: "gateway";
  enabled: boolean;
  connected: boolean;
  api?: string;
  serial?: string | null;
  driver?: string | null;
  sent: number;
  pending: number;
  quarantined: number;
  error?: string | null;
}

export interface KeyFeature {
  id: string;
  label: string;
  value: number | null;
  unit: string;
}

export interface ModelResult {
  type: "model";
  model: ModelName;
  t: number;
  p: number;
  alarm: boolean;
  status: string;
  threshold: number;
  key: KeyFeature[];
  features: Record<string, number | null>;
  extra: Record<string, unknown>;
  ms: Record<
    "sensors" | "preprocessing" | "features" | "model" | "decision",
    number | null | undefined
  >;
}

export interface Decision {
  state: string;
  group: string;
  confidence: number | null;
  by: string | null;
  candidates: Record<string, number>;
}

interface DecisionMessage extends Decision {
  type: "decision";
  t: number;
  change?: {
    from: string;
    to: string;
    by: string | null;
    confidence: number | null;
  };
}

export interface Summary {
  scenario: string;
  expected: string;
  duration: number;
  detected_at: number | null;
  delay: number;
  other_alarms: Array<[number, string]>;
}

interface Signal {
  type: "signal";
  t: number;
  ecg: Array<number | null>;
  ppg: Array<number | null>;
  acc: Array<number | null>;
  face: Array<[number, Array<[number, number]>, string]>;
  event: boolean;
}

type Message =
  | Hello
  | Scenario
  | Gateway
  | ModelResult
  | DecisionMessage
  | Signal
  | { type: "job"; model: ModelName }
  | { type: "waiting"; model: ModelName; text: string }
  | { type: "end"; summary: Summary }
  | { type: "status"; text: string; seconds?: number }
  | { type: "idle"; stopped?: boolean; results?: Summary[] }
  | { type: "error"; text: string };

// ------------------------------------------------------------ view
export type Connection =
  "connecting" | "live" | "retrying" | "disabled" | "unconfigured";

type LogItem = { t: number } & (
  | { kind: "scenario"; name: string; eventText: string }
  | {
      kind: "change";
      from: string;
      to: string;
      by: string | null;
      confidence: number | null;
    }
  | { kind: "end"; summary: Summary }
  | { kind: "all"; results: Summary[] }
);
export type LogEntry = LogItem & { id: number };

export interface PipelineState {
  running: boolean;
  done: boolean;
  /** Sensors, preprocessing, features, model, decision (ms). */
  ms: Array<number | null | undefined>;
}

export interface FeatureChange {
  /** +1 up, -1 down. */
  direction: number;
  /** Bumped at every big change, to restart the highlight animation. */
  count: number;
}

export interface AiLiveView {
  connection: Connection;
  scenarios: string[];
  models: ModelInfo[];
  ready: boolean;
  playing: boolean;
  selected: string;
  scenario: Scenario | null;
  gateway: Gateway | null;
  /** Whole seconds of driving time shown. */
  clock: number;
  truth: "idle" | "normal" | "event" | "after";
  faceClip: string;
  results: Partial<Record<ModelName, ModelResult>>;
  previous: Partial<Record<ModelName, Record<string, number | null>>>;
  /** Keyed by feature id (from the stream): Maps, never plain objects. */
  history: Partial<
    Record<ModelName, ReadonlyMap<string, Array<number | null>>>
  >;
  changes: Partial<Record<ModelName, ReadonlyMap<string, FeatureChange>>>;
  waiting: Partial<Record<ModelName, string>>;
  decision: Decision;
  log: LogEntry[];
  pipeline: Record<ModelName, PipelineState>;
}

export type Notice =
  | { kind: "status"; text: string; seconds: number }
  | { kind: "error"; text: string }
  | { kind: "stopped" };

const WAITING: Decision = {
  state: "Waiting",
  group: "Waiting",
  confidence: null,
  by: null,
  candidates: {},
};
const NORMAL: Decision = { ...WAITING, state: "Normal", group: "Normal" };
const LOG_LIMIT = 200;
/** The screen plays 0.3 s behind the data so scrolling stays smooth. */
const DISPLAY_DELAY = 0.3;

const idlePipeline = (): Record<ModelName, PipelineState> => ({
  Cardiac: { running: false, done: false, ms: [] },
  Seizure: { running: false, done: false, ms: [] },
  Stroke: { running: false, done: false, ms: [] },
});

function initialView(connection: Connection): AiLiveView {
  return {
    connection,
    scenarios: [],
    models: [],
    ready: false,
    playing: false,
    selected: "",
    scenario: null,
    gateway: null,
    clock: 0,
    truth: "idle",
    faceClip: "",
    results: {},
    previous: {},
    history: {},
    changes: {},
    waiting: {},
    decision: WAITING,
    log: [],
    pipeline: idlePipeline(),
  };
}

/**
 * +1 / -1 when the newest value jumps much more than the usual step-to-step
 * change, else 0. Needs 4 earlier values, so the first computations of a
 * drive are never highlighted.
 */
export function bigChange(values: ReadonlyArray<number | null>): number {
  const n = values.length;
  if (n < 5) return 0;
  const cur = values[n - 1] ?? null;
  const prev = values[n - 2] ?? null;
  const fin = (x: number | null): x is number =>
    x !== null && Number.isFinite(x);
  // A value appears or disappears (e.g. no beat found).
  if (fin(prev) !== fin(cur)) return fin(cur) ? 1 : -1;
  if (!fin(cur) || !fin(prev)) return 0;
  const d = cur - prev;
  const older = values.slice(0, -1).filter(fin);
  if (older.length < 4) return 0;
  const steps = older
    .slice(1)
    .map((x, i) => Math.abs(x - older[i]!))
    .sort((a, b) => a - b);
  const typical = steps[Math.floor(steps.length / 2)]!;
  const spread = Math.max(...older) - Math.min(...older);
  const big =
    Math.abs(d) > 3 * typical &&
    Math.abs(d) > 0.5 * spread &&
    Math.abs(d) > 0.05 * Math.max(Math.abs(prev), Math.abs(cur));
  return big ? Math.sign(d) : 0;
}

function isModelName(value: unknown): value is ModelName {
  return typeof value === "string" && MODELS.some((name) => name === value);
}

/** The constant from MODELS equal to `value`, so no stream text is used as a key. */
function knownModel(value: ModelName): ModelName {
  return MODELS.find((name) => name === value) ?? "Cardiac";
}

export class AiLiveStore {
  // Bedside-monitor inks, drawn on the page's navy monitor panel.
  readonly ecg = new StripChart(250, 10, TRACE_COLOR.ecg);
  readonly ppg = new StripChart(250, 10, TRACE_COLOR.ppg);
  readonly acc = new StripChart(25, 30, TRACE_COLOR.acc);
  readonly face: FaceView;
  readonly prob = new ProbChart();

  private view: AiLiveView;
  private readonly listeners = new Set<() => void>();
  private noticeHandler: ((notice: Notice) => void) | null = null;
  private ws: WebSocket | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retries = 0;
  private stopped = true;
  private logId = 0;
  private readonly clock = { last: 0, wall: 0, shown: 0, active: false };

  constructor(
    faceLabels: { noClip: string; betweenClips: string },
    private readonly url: string | null = AI_DASHBOARD_WS_URL,
  ) {
    this.face = new FaceView(faceLabels);
    this.view = initialView(url ? "connecting" : "unconfigured");
  }

  // ---------------------------------------------------------- React bindings
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): AiLiveView => this.view;

  onNotice(handler: ((notice: Notice) => void) | null): void {
    this.noticeHandler = handler;
  }

  private set(patch: Partial<AiLiveView>): void {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  // ---------------------------------------------------------- connection
  start(): void {
    if (!this.url || !this.stopped) return;
    this.stopped = false;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close(1000);
  }

  private async connect(): Promise<void> {
    if (!this.url) return;
    this.set({ connection: this.retries ? "retrying" : "connecting" });
    let ticket: string;
    try {
      ({ ticket } = await issueAiDashboardTicket());
    } catch (error) {
      if (this.stopped) return;
      if (error instanceof ApiError && error.code === "AI_DASHBOARD_DISABLED") {
        this.set({ connection: "disabled" });
        return;
      }
      // Network, rate limit (429) or a stale CSRF token: try again later.
      this.retry();
      return;
    }
    if (this.stopped) return;

    const ws = new WebSocket(this.url);
    this.ws = ws;
    let authenticated = false;
    ws.onopen = () => ws.send(JSON.stringify({ cmd: "auth", ticket }));
    ws.onmessage = (event) => {
      if (this.ws !== ws || typeof event.data !== "string") return;
      if (!authenticated) {
        authenticated = true;
        this.retries = 0;
        this.set({ connection: "live" });
      }
      let message: Message;
      try {
        message = JSON.parse(event.data) as Message;
      } catch {
        return;
      }
      this.handle(message);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.clock.active = false;
      this.set({ connection: "retrying", ready: false, playing: false });
      if (!this.stopped) this.retry();
    };
  }

  /** 2, 4, 8, 16 then every 30 seconds: each attempt costs a ticket. */
  private retry(): void {
    const delay = Math.min(30_000, 2_000 * 2 ** Math.min(this.retries, 4));
    this.retries += 1;
    this.set({ connection: "retrying" });
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.stopped) void this.connect();
    }, delay);
  }

  // ---------------------------------------------------------- commands
  private send(command: Record<string, string>): void {
    if (this.ws?.readyState === WebSocket.OPEN)
      this.ws.send(JSON.stringify(command));
  }

  select(name: string): void {
    this.set({ selected: name });
  }

  play(): void {
    if (this.view.selected)
      this.send({ cmd: "play", scenario: this.view.selected });
  }

  playAll(): void {
    this.send({ cmd: "play_all" });
  }

  stopPlayback(): void {
    this.send({ cmd: "stop" });
  }

  // ---------------------------------------------------------- display clock
  /** Display time for this animation frame; also ticks the shown clock. */
  now(): number {
    const c = this.clock;
    if (c.active) {
      const t = Math.min(
        c.last,
        c.last - DISPLAY_DELAY + (performance.now() - c.wall) / 1000,
      );
      c.shown = Math.max(c.shown, t);
    }
    const second = Math.floor(c.shown);
    if (second !== this.view.clock) this.set({ clock: second });
    return c.shown;
  }

  // ---------------------------------------------------------- messages
  private notice(notice: Notice): void {
    this.noticeHandler?.(notice);
  }

  private addLog(entries: LogEntry[]): LogEntry[] {
    return [...entries, ...this.view.log].slice(0, LOG_LIMIT);
  }

  private entry(item: LogItem): LogEntry {
    this.logId += 1;
    return { ...item, id: this.logId };
  }

  private handle(m: Message): void {
    // Model names come from the stream and become object keys: only the
    // three known models are accepted.
    if (
      (m.type === "job" || m.type === "waiting" || m.type === "model") &&
      !isModelName(m.model)
    )
      return;
    switch (m.type) {
      case "gateway":
        return this.set({ gateway: m });
      case "hello":
        return this.set({
          scenarios: m.scenarios.map((s) => s.name),
          models: m.models,
          ready: true,
          playing: m.playing,
          selected: this.view.selected || m.scenarios[0]?.name || "",
          ...(m.playing ? {} : { pipeline: idlePipeline(), waiting: {} }),
        });
      case "scenario":
        return this.onScenario(m);
      case "signal":
        return this.onSignal(m);
      case "job": {
        const model = knownModel(m.model);
        return this.set({
          pipeline: {
            ...this.view.pipeline,
            [model]: { ...this.view.pipeline[model], running: true },
          },
        });
      }
      case "waiting": {
        const model = knownModel(m.model);
        return this.set({
          waiting: { ...this.view.waiting, [model]: m.text },
        });
      }
      case "model":
        return this.onModel(m);
      case "decision":
        return this.onDecision(m);
      case "end":
        this.clock.last = m.summary.duration;
        return this.set({
          log: this.addLog([
            this.entry({
              kind: "end",
              t: m.summary.duration,
              summary: m.summary,
            }),
          ]),
        });
      case "status":
        return this.notice({
          kind: "status",
          text: m.text,
          seconds: m.seconds ?? 4,
        });
      case "error":
        return this.notice({ kind: "error", text: m.text });
      case "idle":
        this.clock.active = false;
        if (m.stopped) this.notice({ kind: "stopped" });
        return this.set({
          playing: false,
          ...(m.results && m.results.length > 1
            ? {
                log: this.addLog([
                  this.entry({
                    kind: "all",
                    t: this.clock.shown,
                    results: m.results,
                  }),
                ]),
              }
            : {}),
        });
    }
  }

  private onScenario(m: Scenario): void {
    for (const chart of [this.ecg, this.ppg, this.acc]) chart.reset();
    this.face.reset();
    const thresholds: Partial<Record<ModelName, number>> = {};
    for (const info of this.view.models)
      if (isModelName(info.model))
        thresholds[knownModel(info.model)] = info.threshold;
    this.prob.reset(m.duration, m.event, thresholds);
    Object.assign(this.clock, {
      last: 0,
      wall: performance.now(),
      shown: 0,
      active: true,
    });
    this.logId = 0;
    const first = this.entry({
      kind: "scenario",
      t: 0,
      name: m.name,
      eventText: m.event_text,
    });
    this.set({
      scenario: m,
      selected: m.name,
      playing: true,
      clock: 0,
      truth: "normal",
      faceClip: "",
      results: {},
      previous: {},
      history: {},
      changes: {},
      waiting: {},
      decision: NORMAL,
      pipeline: idlePipeline(),
      log: [first],
    });
  }

  private onSignal(m: Signal): void {
    this.ecg.push(m.t, m.ecg);
    this.ppg.push(m.t, m.ppg);
    this.acc.push(m.t, m.acc);
    let faceClip = this.view.faceClip;
    if (m.face.length) {
      this.face.push(m.face.map((f) => [f[0], f[1]] as const));
      faceClip = m.face[m.face.length - 1]![2];
    }
    Object.assign(this.clock, { last: m.t, wall: performance.now() });
    const event = this.view.scenario?.event;
    const truth = m.event
      ? "event"
      : event && m.t > event[1]
        ? "after"
        : "normal";
    if (truth !== this.view.truth || faceClip !== this.view.faceClip)
      this.set({ truth, faceClip });
  }

  private onModel(m: ModelResult): void {
    const model = knownModel(m.model);
    const history = new Map(this.view.history[model]);
    const changes = new Map(this.view.changes[model]);
    for (const k of m.key) {
      const values = [...(history.get(k.id) ?? []), k.value].slice(-60);
      history.set(k.id, values);
      const direction = bigChange(values);
      const before = changes.get(k.id);
      if (direction)
        changes.set(k.id, { direction, count: (before?.count ?? 0) + 1 });
      else if (before) changes.set(k.id, { ...before, direction: 0 });
    }
    this.prob.add(model, m.t, m.p);
    const waiting = { ...this.view.waiting };
    delete waiting[model];
    const earlier = this.view.results[model];
    this.set({
      previous: {
        ...this.view.previous,
        ...(earlier ? { [model]: earlier.features } : {}),
      },
      results: { ...this.view.results, [model]: m },
      history: { ...this.view.history, [model]: history },
      changes: { ...this.view.changes, [model]: changes },
      waiting,
      pipeline: {
        ...this.view.pipeline,
        [model]: {
          running: false,
          done: true,
          ms: [
            m.ms.sensors,
            m.ms.preprocessing,
            m.ms.features,
            m.ms.model,
            m.ms.decision,
          ],
        },
      },
    });
  }

  private onDecision(m: DecisionMessage): void {
    const decision: Decision = {
      state: m.state,
      group: m.group || "Normal",
      confidence: m.confidence,
      by: m.by,
      candidates: m.candidates ?? {},
    };
    if (!m.change) return this.set({ decision });
    this.prob.state(m.t, m.change.to);
    this.set({
      decision,
      log: this.addLog([
        this.entry({
          kind: "change",
          t: m.t,
          from: m.change.from,
          to: m.change.to,
          by: m.change.by,
          confidence: m.change.confidence,
        }),
      ]),
    });
  }
}

export { MODELS };
