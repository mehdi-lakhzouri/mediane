/**
 * Canvas charts of the AI live demo, ported from the AI service's own page
 * (AI module/dashboard_ai_models/static/charts.js):
 *   StripChart : a scrolling signal (ECG, PPG, accelerometer)
 *   FaceView   : the 68 face points of the current camera image
 *   drawSparkline : the history of one feature
 *   ProbChart  : each model's probability over the drive + the decision band
 *
 * Colours come from the dashboard theme (CSS variables), so the charts follow
 * the light and dark modes; the model colours are the same in both.
 */

export const MODELS = ["Cardiac", "Seizure", "Stroke"] as const;
export type ModelName = (typeof MODELS)[number];

export const MODEL_COLOR: Record<ModelName, string> = {
  Cardiac: "#c93636",
  Seizure: "#c98500",
  Stroke: "#9085e9",
};
/** Trace colours on the monitor panel: ECG green, pulse cyan, motion amber. */
export const TRACE_COLOR = {
  ecg: "#4ade80",
  ppg: "#38bdf8",
  acc: "#fbbf24",
} as const;
const STATE_COLOR: Record<string, string> = {
  Normal: "#0ca30c",
  ...MODEL_COLOR,
};
export const groupOf = (state: string | null | undefined): string =>
  (state || "Normal").split(" ")[0] ?? "Normal";

export interface Ink {
  primary: string;
  secondary: string;
  muted: string;
  grid: string;
  surface: string;
  band: string;
}

/** Reads the theme once per frame from an element inside the dashboard. */
export function readInk(element: Element): Ink {
  const style = getComputedStyle(element);
  const read = (name: string, fallback: string) =>
    style.getPropertyValue(name).trim() || fallback;
  return {
    primary: read("--foreground", "#101828"),
    secondary: read("--muted-foreground", "#667085"),
    muted: read("--muted-foreground", "#667085"),
    grid: read("--border", "#e5eaf2"),
    surface: read("--card", "#ffffff"),
    band: read("--muted", "#f3f6fb"),
  };
}

export function fmtTime(seconds: number): string {
  const t = Math.max(0, Math.round(seconds));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

/** Canvas sized for the screen's pixel density; drawing happens in CSS pixels. */
function fitCanvas(canvas: HTMLCanvasElement) {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(10, Math.round(rect.width));
  const h = Math.max(10, Math.round(rect.height));
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  const ctx = canvas.getContext("2d");
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

// ------------------------------------------------------------ scrolling signal
export class StripChart {
  private data: number[] = [];
  private tEnd = 0;
  private lo: number | null = null;
  private hi: number | null = null;
  private readonly keep: number;

  constructor(
    private readonly fs: number,
    private readonly span: number,
    private readonly color: string,
  ) {
    this.keep = span + 3;
  }

  reset(): void {
    this.data = [];
    this.tEnd = 0;
    this.lo = null;
    this.hi = null;
  }

  /** `values`: the samples that end at time `tEnd`. */
  push(tEnd: number, values: readonly (number | null)[]): void {
    for (const v of values) this.data.push(v === null ? Number.NaN : v);
    this.tEnd = tEnd;
    const max = Math.round(this.keep * this.fs);
    if (this.data.length > max) this.data.splice(0, this.data.length - max);
  }

  draw(canvas: HTMLCanvasElement, now: number, ink: Ink): void {
    const { ctx, w, h } = fitCanvas(canvas);
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    const t0 = now - this.span;
    const n = this.data.length;
    // One hairline per second, like a monitor.
    ctx.strokeStyle = ink.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let s = Math.ceil(t0); s <= now; s++) {
      const x = Math.round(((s - t0) / this.span) * w) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    ctx.stroke();
    if (!n) return;
    const i0 = Math.max(0, Math.floor(n - (this.tEnd - t0) * this.fs));
    const i1 = Math.min(n, Math.ceil(n - (this.tEnd - now) * this.fs));
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = i0; i < i1; i++) {
      const v = this.data[i]!;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (!Number.isFinite(lo)) return;
    if (hi - lo < 1e-9) {
      lo -= 0.5;
      hi += 0.5;
    }
    const pad = 0.12 * (hi - lo);
    lo -= pad;
    hi += pad;
    // Smooth the scale so the trace does not jump.
    this.lo = this.lo === null ? lo : this.lo + 0.15 * (lo - this.lo);
    this.hi = this.hi === null ? hi : this.hi + 0.15 * (hi - this.hi);
    const low = this.lo;
    const range = this.hi - low;
    const y = (v: number) => h - ((v - low) / range) * h;
    ctx.strokeStyle = this.color;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    let pen = false;
    for (let i = i0; i < i1; i++) {
      const v = this.data[i]!;
      if (!Number.isFinite(v)) {
        pen = false;
        continue;
      }
      const x = ((this.tEnd - (n - 1 - i) / this.fs - t0) / this.span) * w;
      if (pen) ctx.lineTo(x, y(v));
      else {
        ctx.moveTo(x, y(v));
        pen = true;
      }
    }
    ctx.stroke();
  }
}

// ------------------------------------------------------------ face points
type Point = readonly [number, number];
type FaceFrame = readonly [number, readonly Point[]];

const FACE_LINES: ReadonlyArray<readonly [number, number, boolean]> = [
  [0, 16, false],
  [17, 21, false],
  [22, 26, false],
  [27, 30, false],
  [31, 35, false],
  [36, 41, true],
  [42, 47, true],
  [48, 59, true],
  [60, 67, true],
];

export class FaceView {
  private frames: FaceFrame[] = [];
  private box: number[] | null = null;

  constructor(
    private readonly labels: { noClip: string; betweenClips: string },
  ) {}

  reset(): void {
    this.frames = [];
    this.box = null;
  }

  push(frames: readonly FaceFrame[]): void {
    for (const frame of frames) this.frames.push(frame);
    if (this.frames.length > 120)
      this.frames.splice(0, this.frames.length - 120);
  }

  /** Latest image not in the future, if recent. */
  private current(now: number): FaceFrame | null {
    let found: FaceFrame | null = null;
    for (const frame of this.frames) {
      if (frame[0] <= now) found = frame;
      else break;
    }
    return found && now - found[0] < 1.0 ? found : null;
  }

  draw(
    canvas: HTMLCanvasElement,
    now: number,
    ink: Ink,
    labels = this.labels,
  ): void {
    const { ctx, w, h } = fitCanvas(canvas);
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    const frame = this.current(now);
    if (!frame) {
      ctx.fillStyle = ink.muted;
      ctx.font = "14px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(
        this.frames.length ? labels.betweenClips : labels.noClip,
        w / 2,
        h / 2,
      );
      return;
    }
    const p = frame[1];
    if (p.length < 68) return;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const [x, y] of p) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    const box = [x0, x1, y0, y1];
    // Smooth the zoom so the face does not jump.
    this.box = this.box ? this.box.map((v, i) => v + 0.2 * (box[i]! - v)) : box;
    const [bx0, bx1, by0, by1] = this.box as [number, number, number, number];
    const s = 0.85 * Math.min(w / (bx1 - bx0), h / (by1 - by0));
    const cx = (bx0 + bx1) / 2;
    const cy = (by0 + by1) / 2;
    const X = (x: number) => w / 2 + (x - cx) * s;
    const Y = (y: number) => h / 2 + (y - cy) * s;
    const at = (i: number) => p[i]!;
    // Middle line used by the asymmetry features (nose top 27 to chin 8).
    ctx.strokeStyle = ink.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const mx = (at(27)[0] + at(8)[0]) / 2;
    ctx.moveTo(X(mx), 4);
    ctx.lineTo(X(mx), h - 4);
    ctx.stroke();
    ctx.strokeStyle = ink.muted;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const [a, b, closed] of FACE_LINES) {
      ctx.moveTo(X(at(a)[0]), Y(at(a)[1]));
      for (let i = a + 1; i <= b; i++) ctx.lineTo(X(at(i)[0]), Y(at(i)[1]));
      if (closed) ctx.lineTo(X(at(a)[0]), Y(at(a)[1]));
    }
    ctx.stroke();
    ctx.fillStyle = ink.primary;
    for (const [x, y] of p) {
      ctx.beginPath();
      ctx.arc(X(x), Y(y), 2.2, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
}

// ------------------------------------------------------------ sparkline
export function drawSparkline(
  canvas: HTMLCanvasElement,
  values: readonly (number | null)[],
  color: string,
  ink: Ink,
): void {
  const { ctx, w, h } = fitCanvas(canvas);
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);
  const finite = values.filter(
    (x): x is number => x !== null && Number.isFinite(x),
  );
  if (finite.length < 2) return;
  let lo = Math.min(...finite);
  let hi = Math.max(...finite);
  if (hi - lo < 1e-9) {
    lo -= 1;
    hi += 1;
  }
  const n = values.length;
  const X = (i: number) => 3 + (i / (n - 1)) * (w - 8);
  const Y = (x: number) => h - 4 - ((x - lo) / (hi - lo)) * (h - 8);
  ctx.strokeStyle = ink.muted;
  ctx.lineWidth = 1.5;
  ctx.lineJoin = "round";
  ctx.beginPath();
  let pen = false;
  values.forEach((x, i) => {
    if (x === null || !Number.isFinite(x)) {
      pen = false;
      return;
    }
    if (pen) ctx.lineTo(X(i), Y(x));
    else {
      ctx.moveTo(X(i), Y(x));
      pen = true;
    }
  });
  ctx.stroke();
  const last = values[n - 1];
  if (last !== null && last !== undefined && Number.isFinite(last)) {
    // Newest value: accent dot with a surface ring.
    ctx.fillStyle = ink.surface;
    ctx.beginPath();
    ctx.arc(X(n - 1), Y(last), 5, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(X(n - 1), Y(last), 3.5, 0, 2 * Math.PI);
    ctx.fill();
  }
}

// ------------------------------------------------------------ probability + decision band
export interface ProbLabels {
  event: string;
  decision: string;
}

export interface ProbHover {
  x: number;
  t: number;
  p: Record<ModelName, number | null>;
  state: string;
}

export class ProbChart {
  private duration = 1;
  private event: readonly [number, number] | null = null;
  private thresholds: Partial<Record<ModelName, number>> = {};
  private series: Record<ModelName, Array<[number, number]>> = {
    Cardiac: [],
    Seizure: [],
    Stroke: [],
  };
  private states: Array<[number, string]> = [[0, "Normal"]];
  /** Pointer position over the canvas, set by the component. */
  hoverX: number | null = null;

  reset(
    duration: number,
    event: readonly [number, number] | null,
    thresholds: Partial<Record<ModelName, number>>,
  ): void {
    this.duration = Math.max(1, duration);
    this.event = event;
    this.thresholds = thresholds;
    this.series = { Cardiac: [], Seizure: [], Stroke: [] };
    this.states = [[0, "Normal"]];
  }

  add(model: ModelName, t: number, p: number): void {
    this.series[model].push([t, p]);
  }

  state(t: number, s: string): void {
    this.states.push([t, s]);
  }

  private stateAt(t: number): string {
    let s = "Normal";
    for (const [a, x] of this.states) if (a <= t) s = x;
    return s;
  }

  private pAt(model: ModelName, t: number): number | null {
    let p: number | null = null;
    for (const [a, x] of this.series[model]) if (a <= t) p = x;
    return p;
  }

  /** Returns what the pointer is over, for the tooltip, or null. */
  draw(
    canvas: HTMLCanvasElement,
    now: number,
    ink: Ink,
    labels: ProbLabels,
  ): ProbHover | null {
    const { ctx, w, h } = fitCanvas(canvas);
    if (!ctx) return null;
    ctx.clearRect(0, 0, w, h);
    const band = 24;
    const L = 62;
    const R = 92;
    const T = 20;
    const B = 22 + band + 6;
    const pw = w - L - R;
    const ph = h - T - B;
    const X = (t: number) => L + (t / this.duration) * pw;
    const Y = (p: number) => T + (1 - p) * ph;
    ctx.font = "12px system-ui, sans-serif";
    // Event period (ground truth of the recording).
    if (this.event) {
      const a = X(this.event[0]);
      const b = Math.max(X(this.event[1]), a + 3);
      ctx.fillStyle = ink.band;
      ctx.fillRect(a, T, b - a, ph);
      ctx.fillStyle = ink.secondary;
      ctx.textAlign = "left";
      ctx.fillText(labels.event, a + 4, T - 6);
    }
    // Grid and the single y axis (probability 0-1).
    ctx.strokeStyle = ink.grid;
    ctx.lineWidth = 1;
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "right";
    for (const p of [0, 0.5, 1]) {
      const y = Math.round(Y(p)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(L, y);
      ctx.lineTo(L + pw, y);
      ctx.stroke();
      ctx.fillText(p.toFixed(1), L - 6, y + 4);
    }
    ctx.textAlign = "center";
    const step = this.duration > 200 ? 60 : 30;
    for (let t = 0; t <= this.duration + 0.01; t += step)
      ctx.fillText(fmtTime(t), X(t), T + ph + 16);
    // Thresholds: thin dashed reference lines in the model colour.
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    for (const [model, thr] of Object.entries(this.thresholds)) {
      if (thr === undefined) continue;
      ctx.strokeStyle = MODEL_COLOR[model as ModelName];
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.moveTo(L, Y(thr) + 0.5);
      ctx.lineTo(L + pw, Y(thr) + 0.5);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.setLineDash([]);
    // Each model: a step line (an answer holds until the next run) + dots.
    const ends: Array<[ModelName, number]> = [];
    for (const model of MODELS) {
      const pts = this.series[model];
      const last = pts[pts.length - 1];
      if (!last) continue;
      ctx.strokeStyle = MODEL_COLOR[model];
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.beginPath();
      pts.forEach(([t, p], i) => {
        if (i === 0) ctx.moveTo(X(t), Y(p));
        else {
          ctx.lineTo(X(t), Y(pts[i - 1]![1]));
          ctx.lineTo(X(t), Y(p));
        }
      });
      ctx.lineTo(
        X(Math.max(last[0], Math.min(now, this.duration))),
        Y(last[1]),
      );
      ctx.stroke();
      for (const [t, p] of pts.slice(-40)) {
        ctx.fillStyle = ink.surface;
        ctx.beginPath();
        ctx.arc(X(t), Y(p), 5, 0, 2 * Math.PI);
        ctx.fill();
        ctx.fillStyle = MODEL_COLOR[model];
        ctx.beginPath();
        ctx.arc(X(t), Y(p), 3.5, 0, 2 * Math.PI);
        ctx.fill();
      }
      ends.push([model, last[1]]);
    }
    // Direct labels at the right edge, where they do not collide.
    ends.sort((a, b) => b[1] - a[1]);
    let prevY = -100;
    ctx.textAlign = "left";
    ctx.fillStyle = ink.secondary;
    for (const [model, p] of ends) {
      const y = Y(p) + 4;
      if (y - prevY < 15) continue;
      ctx.fillText(`${model} ${p.toFixed(2)}`, L + pw + 6, y);
      prevY = y;
    }
    // "Now" line.
    const xn = X(Math.min(now, this.duration));
    ctx.strokeStyle = ink.secondary;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.moveTo(Math.round(xn) + 0.5, T);
    ctx.lineTo(Math.round(xn) + 0.5, T + ph);
    ctx.stroke();
    ctx.globalAlpha = 1;
    // Decision timeline band.
    const by = T + ph + 24;
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "right";
    ctx.fillText(labels.decision, L - 6, by + band / 2 + 4);
    for (let i = 0; i < this.states.length; i++) {
      const [a, label] = this.states[i]!;
      const next = this.states[i + 1];
      const b = next ? next[0] : Math.min(now, this.duration);
      if (b <= a && next) continue;
      const x0 = X(a);
      const x1 = Math.max(X(b), x0 + 2);
      const group = groupOf(label);
      ctx.fillStyle = STATE_COLOR[group] ?? STATE_COLOR.Normal!;
      ctx.fillRect(x0, by, Math.max(1, x1 - x0 - 2), band);
      if (ctx.measureText(label).width + 12 < x1 - x0) {
        ctx.fillStyle =
          group === "Seizure" || group === "Stroke" ? "#0b0b0b" : "#ffffff";
        ctx.textAlign = "left";
        ctx.fillText(label, x0 + 6, by + band / 2 + 4);
      }
    }
    // Hover: crosshair; the component renders the tooltip.
    if (this.hoverX === null || this.hoverX < L || this.hoverX > L + pw)
      return null;
    const t = ((this.hoverX - L) / pw) * this.duration;
    ctx.strokeStyle = ink.secondary;
    ctx.beginPath();
    ctx.moveTo(this.hoverX + 0.5, T);
    ctx.lineTo(this.hoverX + 0.5, by + band);
    ctx.stroke();
    return {
      x: Math.min(this.hoverX + 14, w - 170),
      t,
      p: {
        Cardiac: this.pAt("Cardiac", t),
        Seizure: this.pAt("Seizure", t),
        Stroke: this.pAt("Stroke", t),
      },
      state: this.stateAt(t),
    };
  }
}
