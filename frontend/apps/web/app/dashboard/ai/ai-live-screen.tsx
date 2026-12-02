"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  CircleAlert,
  MoonStar,
  Pause,
  Play,
  PlayCircle,
  Radio,
  SunMedium,
  TriangleAlert,
} from "lucide-react";
import { Badge } from "@repo/ui/components/ui/badge";
import { Button } from "@repo/ui/components/ui/button";
import { Card } from "@repo/ui/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/components/ui/select";
import { cn } from "@repo/ui/lib/utils";
import { LanguageSwitch } from "../../components/language-switch";
import { MedianeWordmark } from "../../components/mediane-brand";
import { useToast } from "../../components/dashboard/toast-provider";
import { useMessages } from "../../../lib/i18n/locale-provider";
import {
  MODELS,
  MODEL_COLOR,
  TRACE_COLOR,
  fmtTime,
  readInk,
  type ModelName,
  type ProbHover,
} from "./ai-charts";
import {
  AiLiveStore,
  type AiLiveView,
  type Connection,
  type LogEntry,
  type ModelResult,
  type Summary,
} from "./ai-live-store";
import { aiLiveMessages } from "./ai-live.messages";
import { FeaturesPanel } from "./ai-features";
import "./ai-live.css";

type Messages = (typeof aiLiveMessages)["en"];

const THEME_KEY = "cg.ai-demo.theme";
const ALARMS = ["Cardiac", "Seizure", "Stroke"];
/** Model colours lightened to stay legible (4.5:1) on the navy monitor. */
const MONITOR_LABEL: Record<ModelName, string> = {
  Cardiac: "#ff8a8a",
  Seizure: "#f5bd4f",
  Stroke: "#b8afff",
};

const fixed = (value: unknown, digits = 2) =>
  typeof value === "number" && Number.isFinite(value)
    ? value.toFixed(digits)
    : "–";

function resultText(t: Messages, s: Summary): string {
  const alarms = s.other_alarms
    .map(([time, model]) => t.result.at(model, fmtTime(time)))
    .join(", ");
  if (s.expected === "Normal")
    return alarms ? t.result.falseAlarms(alarms) : t.result.stayedNormal;
  const detection =
    s.detected_at === null
      ? t.result.missed
      : s.delay < 0
        ? t.result.before(fmtTime(s.detected_at), s.delay.toFixed(0))
        : t.result.detected(fmtTime(s.detected_at), s.delay.toFixed(0));
  return t.result.expected(s.expected, detection, alarms);
}

// ------------------------------------------------------------ theme
/** Light by default; a visitor's choice is kept on this device. */
function useDemoTheme(): [boolean, () => void] {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(THEME_KEY);
    } catch {
      // Storage disabled: follow the system setting for this visit.
    }
    setDark(
      saved
        ? saved === "dark"
        : window.matchMedia("(prefers-color-scheme: dark)").matches,
    );
  }, []);
  useEffect(() => {
    // On <html>, so menus and drawers portalled to <body> follow it too.
    document.documentElement.classList.toggle("dark", dark);
    return () => document.documentElement.classList.remove("dark");
  }, [dark]);
  const toggle = () =>
    setDark((current) => {
      try {
        localStorage.setItem(THEME_KEY, current ? "light" : "dark");
      } catch {
        // The choice still applies to this visit.
      }
      return !current;
    });
  return [dark, toggle];
}

// ------------------------------------------------------------ small parts
function ConnectionBadge({
  connection,
  t,
}: {
  connection: Connection;
  t: Messages;
}) {
  const variant =
    connection === "live"
      ? "success"
      : connection === "connecting"
        ? "outline"
        : connection === "retrying"
          ? "warning"
          : "danger";
  return (
    <Badge variant={variant} className="gap-1.5" role="status">
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full bg-current",
          connection === "live" && "animate-pulse",
        )}
      />
      {t.connection[connection]}
    </Badge>
  );
}

function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
      <h2 className="text-[15px] font-semibold tracking-tight text-foreground">
        {title}
      </h2>
      {hint ? (
        <span className="text-[12px] text-muted-foreground">{hint}</span>
      ) : null}
    </div>
  );
}

function Swatch({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-2.5 shrink-0 rounded-[3px]"
      style={{ background: color }}
    />
  );
}

function NotAvailable({ title, body }: { title: string; body: string }) {
  return (
    <Card className="flex flex-row items-start gap-3 p-5">
      <CircleAlert className="mt-0.5 size-5 shrink-0 text-warning-strong" />
      <div>
        <p className="text-[14px] font-bold text-foreground">{title}</p>
        <p className="mt-1 text-[13px] text-muted-foreground">{body}</p>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------ header
function DemoHeader({
  view,
  t,
  dark,
  onToggleTheme,
}: {
  view: AiLiveView;
  t: Messages;
  dark: boolean;
  onToggleTheme: () => void;
}) {
  return (
    <header className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/"
          aria-label={t.home}
          className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
        >
          <MedianeWordmark height={28} surface={dark ? "dark" : "light"} />
        </Link>
        <div className="flex items-center gap-2">
          <LanguageSwitch variant="console" />
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={dark ? t.theme.toLight : t.theme.toDark}
            title={dark ? t.theme.toLight : t.theme.toDark}
            onClick={onToggleTheme}
          >
            {dark ? <SunMedium /> : <MoonStar />}
          </Button>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
          {t.eyebrow}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[30px] font-bold leading-tight tracking-[-0.035em] text-foreground sm:text-[36px]">
            {t.title}
          </h1>
          <ConnectionBadge connection={view.connection} t={t} />
        </div>
        <p className="max-w-3xl text-[14px] leading-6 text-muted-foreground">
          {t.subtitle}
        </p>
      </div>
    </header>
  );
}

// ------------------------------------------------------------ transport
function Transport({
  view,
  store,
  t,
}: {
  view: AiLiveView;
  store: AiLiveStore;
  t: Messages;
}) {
  const live = view.connection === "live";
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="ai-scenario" className="sr-only">
          {t.scenario}
        </label>
        <Select
          value={view.selected || undefined}
          onValueChange={(value) => store.select(value)}
          disabled={!live || !view.ready}
        >
          <SelectTrigger
            id="ai-scenario"
            className="w-[280px] max-w-full bg-card"
          >
            <SelectValue placeholder={t.scenario} />
          </SelectTrigger>
          <SelectContent>
            {view.scenarios.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          onClick={() => store.play()}
          disabled={!live || !view.ready || !view.selected}
        >
          <Play />
          {t.play}
        </Button>
        <Button
          variant="outline"
          onClick={() => store.playAll()}
          disabled={!live || !view.ready}
        >
          <PlayCircle />
          {t.playAll}
        </Button>
        <Button
          variant="outline"
          onClick={() => store.stopPlayback()}
          disabled={!live || !view.playing}
        >
          <Pause />
          {t.stop}
        </Button>
      </div>
      <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground lg:ml-auto lg:max-w-[300px]">
        <Radio className="size-3.5 shrink-0" aria-hidden="true" />
        {t.shared}
      </p>
    </div>
  );
}

// ------------------------------------------------------------ monitor
/** The decision, as the alarm strip across the top of the monitor. */
function DecisionStrip({ view, t }: { view: AiLiveView; t: Messages }) {
  const d = view.decision;
  const group = d.group || "Normal";
  const type =
    group === "Seizure" && d.state.includes("(")
      ? ` · ${(d.state.split("(")[1] ?? "").replace(")", "").toUpperCase()}`
      : "";
  const candidates = Object.entries(d.candidates)
    .map(([model, p]) => `${model} ${p.toFixed(2)}`)
    .join(", ");
  const why =
    group === "Waiting"
      ? t.whyWaiting
      : d.by
        ? t.whyBy(d.by.toLowerCase(), candidates)
        : t.whyNone;
  const truth =
    view.truth === "event"
      ? t.truth.event(view.scenario?.event_text ?? "")
      : t.truth[view.truth];
  const alarm = ALARMS.includes(group);
  return (
    <div
      role="status"
      aria-live="polite"
      data-state={group}
      className="ai-strip grid gap-x-8 gap-y-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end"
    >
      <div className="min-w-0">
        <p className="font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] opacity-80">
          {t.finalDecision}
        </p>
        <p className="mt-1 flex items-center gap-2.5 text-[30px] font-bold leading-none tracking-[-0.02em] sm:text-[40px]">
          {alarm ? (
            <TriangleAlert className="size-8 shrink-0" aria-hidden="true" />
          ) : null}
          {(t.states[group] ?? group) + type}
        </p>
        <p className="mt-2 text-[12.5px] leading-5 opacity-85">{why}</p>
      </div>
      <div className="sm:text-right">
        <p className="font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] opacity-80">
          {t.confidence}
        </p>
        <p className="font-mono text-[28px] font-semibold leading-tight tabular-nums">
          {d.confidence === null ? "–" : d.confidence.toFixed(2)}
        </p>
      </div>
      <div className="max-w-[240px] sm:text-right">
        <p className="font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] opacity-80">
          {t.inRecording}
        </p>
        <p className="mt-1 text-[14px] font-semibold leading-5">{truth}</p>
      </div>
    </div>
  );
}

/** One model's numeric readout, beside the signals it reads. */
function Numeric({
  model,
  view,
  t,
}: {
  model: ModelName;
  view: AiLiveView;
  t: Messages;
}) {
  const r: ModelResult | undefined = view.results[model];
  const threshold =
    r?.threshold ??
    view.models.find((m) => m.model === model)?.threshold ??
    0.5;
  const waiting = view.waiting[model];
  return (
    <div
      className={cn(
        "flex h-full flex-col justify-center gap-1.5 border-l border-[var(--border)] px-4 py-3",
        r?.alarm && "ai-numeric-alarm",
      )}
    >
      <p
        className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em]"
        style={{ color: MONITOR_LABEL[model] }}
      >
        {t.models[model]}
      </p>
      <p className="font-mono text-[34px] font-semibold leading-none tabular-nums text-[var(--foreground)] sm:text-[40px]">
        {r ? r.p.toFixed(2) : "–"}
      </p>
      <div
        className="relative h-1.5 rounded-full bg-[var(--muted)]"
        role="meter"
        aria-label={`${t.models[model]} ${t.monitor.probability}`}
        aria-valuemin={0}
        aria-valuemax={1}
        aria-valuenow={r?.p ?? 0}
      >
        <div
          className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500"
          style={{
            width: `${Math.min(100, (r?.p ?? 0) * 100)}%`,
            background: MODEL_COLOR[model],
          }}
        />
        <div
          className="absolute -inset-y-1 w-0.5 rounded bg-[var(--foreground)]"
          style={{ left: `${threshold * 100}%` }}
        />
      </div>
      <p className="truncate text-[11px] text-[var(--muted-foreground)]">
        {r
          ? r.alarm
            ? `⚠ ${t.detection.alarm}`
            : `${t.monitor.ok} ${threshold.toFixed(2)}`
          : waiting
            ? t.detection.waitingFor(waiting)
            : t.detection.waiting}
      </p>
    </div>
  );
}

function Lane({
  label,
  hint,
  color,
  children,
}: {
  label: string;
  hint: string;
  color?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0 px-4 py-2.5">
      <div className="mb-1 flex items-center gap-1.5 text-[11.5px]">
        {color ? <Swatch color={color} /> : null}
        <span className="font-medium text-[var(--foreground)]">{label}</span>
        <span className="truncate text-[var(--muted-foreground)]">{hint}</span>
      </div>
      {children}
    </div>
  );
}

function DriveProgress({ view, t }: { view: AiLiveView; t: Messages }) {
  const sc = view.scenario;
  const duration = sc?.duration ?? 0;
  const pct = (value: number) =>
    duration ? `${Math.min(100, (value / duration) * 100)}%` : "0%";
  return (
    <div className="flex items-center gap-4 border-t border-[var(--border)] px-5 py-3">
      <p className="shrink-0 font-mono text-[15px] font-semibold tabular-nums text-[var(--foreground)]">
        {fmtTime(view.clock)}
        <span className="font-normal text-[var(--muted-foreground)]">
          {" / "}
          {fmtTime(duration)}
        </span>
      </p>
      <div
        className="relative h-2 min-w-0 flex-1 rounded-full bg-[var(--muted)]"
        role="progressbar"
        aria-label={t.monitor.progress}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={view.clock}
      >
        {sc?.event ? (
          <div
            className="ai-event-band absolute -inset-y-1 rounded"
            title={t.monitor.eventBand}
            style={{
              left: pct(sc.event[0]),
              width: `calc(${pct(sc.event[1])} - ${pct(sc.event[0])})`,
            }}
          />
        ) : null}
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-[var(--foreground)] opacity-80"
          style={{ width: pct(view.clock) }}
        />
      </div>
      <p className="hidden shrink-0 text-[11.5px] text-[var(--muted-foreground)] sm:block">
        {sc
          ? sc.total > 1
            ? t.scenarioOf(sc.index + 1, sc.total)
            : sc.name
          : t.monitor.noDrive}
      </p>
    </div>
  );
}

// ------------------------------------------------------------ lower panels
function DetectionCard({
  model,
  view,
  t,
}: {
  model: ModelName;
  view: AiLiveView;
  t: Messages;
}) {
  const info = view.models.find((m) => m.model === model);
  const r: ModelResult | undefined = view.results[model];
  const extra = (r?.extra ?? {}) as Record<string, unknown>;
  let detail: string = t.detection.firstAnswer[model];
  if (r) {
    detail = t.detection.lastRun(fmtTime(r.t), r.threshold.toFixed(2));
    if (model === "Seizure" && extra.type)
      detail = `${t.detection.seizureType(String(extra.type), fixed(extra.p_type), String(extra.type_blocks ?? "–"))} · ${detail}`;
    if (model === "Stroke")
      detail = `${t.detection.stroke(fixed(extra.p_face), extra.p_voice === null || extra.p_voice === undefined ? null : fixed(extra.p_voice))} · ${detail}`;
    if (model === "Cardiac")
      detail += ` ${t.detection.cardiacHigh(fixed(extra.high_threshold))}`;
  }
  const waiting = view.waiting[model];
  return (
    <Card className="min-w-0 gap-2 overflow-hidden p-0">
      <div className="h-0.5" style={{ background: MODEL_COLOR[model] }} />
      <div className="flex flex-col gap-2 px-4 pt-2 pb-4">
        <div className="flex items-center gap-2">
          <Swatch color={MODEL_COLOR[model]} />
          <h3 className="text-[14px] font-semibold">{t.models[model]}</h3>
          <span
            className={cn(
              "ml-auto rounded-md px-2 py-0.5 text-[11px] font-semibold",
              r?.alarm
                ? "bg-danger text-white"
                : "bg-muted text-muted-foreground",
            )}
          >
            {r
              ? r.alarm
                ? `⚠ ${t.detection.alarm}`
                : `✓ ${r.status}`
              : t.detection.waiting}
          </span>
        </div>
        {info?.rule ? (
          <p className="text-[12.5px] leading-5 text-foreground">
            <span className="text-muted-foreground">
              {t.detection.rule}
              {t.colon}
            </span>
            {info.rule}
          </p>
        ) : null}
        <p className="text-[12px] leading-5 text-muted-foreground">
          {waiting ? t.detection.waitingFor(waiting) : detail}
        </p>
        {info?.files.length ? (
          <p className="truncate font-mono text-[10.5px] text-muted-foreground">
            {info.files.join(" + ")}
          </p>
        ) : null}
      </div>
    </Card>
  );
}

function LogLine({ entry, t }: { entry: LogEntry; t: Messages }) {
  let body: React.ReactNode;
  switch (entry.kind) {
    case "scenario":
      body = (
        <>
          <span className="font-semibold text-foreground">
            {t.log.scenario}
            {t.colon}
            {entry.name}
          </span>{" "}
          <span className="text-muted-foreground">({entry.eventText})</span>
        </>
      );
      break;
    case "change":
      body = (
        <>
          {entry.from} → <b className="text-foreground">{entry.to}</b>{" "}
          <span className="text-muted-foreground">
            {entry.by
              ? t.log.byModel(entry.by, fixed(entry.confidence))
              : t.log.noModel}
          </span>
        </>
      );
      break;
    case "end":
      body = (
        <span className="font-semibold text-foreground">
          {t.log.end}
          {t.colon}
          {resultText(t, entry.summary)}
        </span>
      );
      break;
    case "all":
      body = (
        <>
          <span className="font-semibold text-foreground">
            {t.log.all}
            {t.colon.trimEnd()}
          </span>
          <ul className="mt-0.5 pl-4">
            {entry.results.map((s) => (
              <li key={s.scenario}>
                {s.scenario}
                {t.colon}
                {resultText(t, s)}
              </li>
            ))}
          </ul>
        </>
      );
      break;
  }
  return (
    <li className="flex gap-3 border-b border-border py-1.5 last:border-0">
      <span className="w-9 shrink-0 font-mono text-[11.5px] tabular-nums text-muted-foreground">
        {fmtTime(entry.t)}
      </span>
      <span className="min-w-0">{body}</span>
    </li>
  );
}

function Pipeline({ view, t }: { view: AiLiveView; t: Messages }) {
  return (
    <Card className="gap-3 p-4">
      <SectionTitle title={t.pipeline} />
      <div className="overflow-x-auto">
        <div className="grid min-w-[880px] grid-cols-[110px_repeat(5,minmax(0,1fr))] items-center gap-x-4 gap-y-1.5 text-[12.5px]">
          {MODELS.map((model) => {
            const state = view.pipeline[model];
            return [
              <div
                key={`${model}-name`}
                className="flex items-center gap-2 font-semibold"
              >
                <Swatch color={MODEL_COLOR[model]} />
                {t.models[model]}
              </div>,
              ...t.steps[model].map((label, i) => {
                const ms = state.ms[i];
                const running = state.running && i >= 1 && i <= 3;
                return (
                  <div
                    key={`${model}-${i}`}
                    className={cn(
                      "ai-step relative flex justify-between gap-2 rounded-lg border border-transparent bg-muted px-2.5 py-1",
                      running && "ai-step-running border-muted-foreground",
                      state.done && !running && "border-border",
                      i < 4 && "ai-step-arrow",
                    )}
                  >
                    <span className="truncate text-muted-foreground">
                      {label}
                    </span>
                    <span className="shrink-0 font-mono text-[11.5px] font-semibold tabular-nums text-foreground">
                      {running
                        ? "…"
                        : !state.done
                          ? "–"
                          : ms === null || ms === undefined
                            ? t.inFeatures
                            : `${ms < 10 ? ms.toFixed(1) : ms.toFixed(0)} ms`}
                    </span>
                  </div>
                );
              }),
            ];
          })}
        </div>
      </div>
    </Card>
  );
}

function About({ view, t }: { view: AiLiveView; t: Messages }) {
  const sc = view.scenario;
  const g = view.gateway;
  return (
    <section className="flex flex-col gap-3" aria-label={t.about.title}>
      <SectionTitle title={t.about.title} hint={t.about.hint} />
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card className="gap-2 p-4 text-[12.5px] text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-foreground">{t.sources}</span>
            {sc?.simulated ? (
              <Badge variant="warning">{t.simulated}</Badge>
            ) : null}
          </div>
          {sc ? (
            <ul className="flex flex-col gap-0.5">
              {Object.entries(sc.sources).map(([k, v]) => (
                <li key={k} className="truncate">
                  <b className="text-foreground">
                    {k}
                    {t.colon.trimEnd()}
                  </b>{" "}
                  {v}
                </li>
              ))}
              {sc.notes.map((note) => (
                <li key={note}>ⓘ {note}</li>
              ))}
            </ul>
          ) : (
            <p>{t.whyWaiting}</p>
          )}
        </Card>
        <Card className="gap-1.5 p-4 text-[12.5px]" aria-live="polite">
          <div className="flex items-center gap-2">
            <b className="text-[13.5px]">{t.gateway.title}</b>
            <Badge variant="outline">REPLAY</Badge>
          </div>
          {!g ? (
            <p className="text-muted-foreground">{t.gateway.waiting}</p>
          ) : !g.enabled ? (
            <p className="text-muted-foreground">{t.gateway.local}</p>
          ) : (
            <>
              <p>{g.connected ? t.gateway.connected : t.gateway.unavailable}</p>
              <p className="font-mono text-[11.5px] tabular-nums text-muted-foreground">
                {t.gateway.delivery(g.sent, g.pending, g.quarantined)}
              </p>
              {g.error ? (
                <p className="text-warning-strong">{g.error}</p>
              ) : null}
            </>
          )}
          <p className="text-[11.5px] text-muted-foreground">
            {t.gateway.note}
          </p>
        </Card>
      </div>
    </section>
  );
}

// ------------------------------------------------------------ screen
export function AiLiveScreen() {
  const t = useMessages(aiLiveMessages);
  const toast = useToast();
  const [dark, toggleTheme] = useDemoTheme();
  const [store] = useState(
    () =>
      new AiLiveStore({
        noClip: t.signals.noClip,
        betweenClips: t.signals.betweenClips,
      }),
  );
  const view = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const [hover, setHover] = useState<ProbHover | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const monitor = useRef<HTMLDivElement>(null);
  const ecg = useRef<HTMLCanvasElement>(null);
  const ppg = useRef<HTMLCanvasElement>(null);
  const acc = useRef<HTMLCanvasElement>(null);
  const face = useRef<HTMLCanvasElement>(null);
  const prob = useRef<HTMLCanvasElement>(null);
  const labels = useRef(t);
  labels.current = t;

  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);

  useEffect(() => {
    store.onNotice((notice) => {
      if (notice.kind === "stopped") toast.info(labels.current.stopped);
      else if (notice.kind === "error")
        toast.error(labels.current.serverError, notice.text);
      else toast.info(notice.text);
    });
    return () => store.onNotice(null);
  }, [store, toast]);

  // One animation loop draws every live chart. The monitor has its own inks.
  useEffect(() => {
    let frame = 0;
    let lastHover = "";
    const draw = () => {
      const now = store.now();
      const m = labels.current;
      if (monitor.current) {
        const ink = readInk(monitor.current);
        if (ecg.current) store.ecg.draw(ecg.current, now, ink);
        if (ppg.current) store.ppg.draw(ppg.current, now, ink);
        if (acc.current) store.acc.draw(acc.current, now, ink);
        if (face.current)
          store.face.draw(face.current, now, ink, {
            noClip: m.signals.noClip,
            betweenClips: m.signals.betweenClips,
          });
      }
      if (root.current && prob.current) {
        const h = store.prob.draw(prob.current, now, readInk(root.current), {
          event: m.detection.event,
          decision: m.detection.decision,
        });
        const key = h
          ? `${Math.round(h.x)}|${Object.values(h.p).join()}|${h.state}`
          : "";
        if (key !== lastHover) {
          lastHover = key;
          setHover(h);
        }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [store]);

  const sc = view.scenario;
  const header = (
    <DemoHeader view={view} t={t} dark={dark} onToggleTheme={toggleTheme} />
  );

  if (view.connection === "unconfigured" || view.connection === "disabled") {
    return (
      <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
        {header}
        <NotAvailable
          title={
            view.connection === "disabled"
              ? t.disabledTitle
              : t.unconfiguredTitle
          }
          body={
            view.connection === "disabled" ? t.disabledBody : t.unconfiguredBody
          }
        />
      </div>
    );
  }

  return (
    <div
      ref={root}
      className="mx-auto flex w-full max-w-[1320px] flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
    >
      {header}

      <section aria-label={t.monitor.label} className="flex flex-col gap-3">
        <Transport view={view} store={store} t={t} />

        {/* The monitor: each row pairs signals with the model that reads them. */}
        <div ref={monitor} className="ai-monitor overflow-hidden rounded-2xl">
          <DecisionStrip view={view} t={t} />
          <div className="grid grid-cols-[minmax(0,1fr)_140px] sm:grid-cols-[minmax(0,1fr)_220px]">
            <div className="border-b border-[var(--border)]">
              <Lane
                label={t.signals.ecg}
                hint={t.signals.last10}
                color={TRACE_COLOR.ecg}
              >
                <canvas
                  ref={ecg}
                  aria-hidden="true"
                  className="block h-[78px] w-full"
                />
              </Lane>
              <Lane
                label={t.signals.ppg}
                hint={t.signals.last10}
                color={TRACE_COLOR.ppg}
              >
                <canvas
                  ref={ppg}
                  aria-hidden="true"
                  className="block h-[56px] w-full"
                />
              </Lane>
            </div>
            <div className="border-b border-[var(--border)]">
              <Numeric model="Cardiac" view={view} t={t} />
            </div>

            <div className="border-b border-[var(--border)]">
              <Lane
                label={t.signals.acc}
                hint={t.signals.last30}
                color={TRACE_COLOR.acc}
              >
                <canvas
                  ref={acc}
                  aria-hidden="true"
                  className="block h-[78px] w-full"
                />
              </Lane>
            </div>
            <div className="border-b border-[var(--border)]">
              <Numeric model="Seizure" view={view} t={t} />
            </div>

            <div>
              <Lane
                label={t.signals.face}
                hint={view.faceClip ? t.signals.clip(view.faceClip) : ""}
              >
                <canvas
                  ref={face}
                  aria-hidden="true"
                  className="block h-[150px] w-full"
                />
              </Lane>
            </div>
            <div>
              <Numeric model="Stroke" view={view} t={t} />
            </div>
          </div>
          <DriveProgress view={view} t={t} />
        </div>
        <p className="text-[11.5px] text-muted-foreground">
          {t.signals.rate}
          {sc?.sources["ECG + PPG"] ? ` · ${sc.sources["ECG + PPG"]}` : ""}
        </p>
      </section>

      <div className="grid items-stretch gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Card className="min-w-0 gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SectionTitle title={t.detection.chart} />
            <span className="flex flex-wrap items-center gap-x-3 text-[11.5px] text-muted-foreground">
              {MODELS.map((model) => (
                <span key={model} className="flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="inline-block h-[3px] w-3.5 rounded"
                    style={{ background: MODEL_COLOR[model] }}
                  />
                  {t.models[model]}
                </span>
              ))}
              <span className="flex items-center gap-1">
                <span
                  aria-hidden="true"
                  className="ai-dashed inline-block h-[3px] w-3.5"
                />
                {t.detection.threshold}
              </span>
            </span>
          </div>
          <div className="relative">
            <canvas
              ref={prob}
              aria-label={t.detection.chart}
              role="img"
              className="block h-[250px] w-full"
              onMouseMove={(event) => {
                store.prob.hoverX = event.nativeEvent.offsetX;
              }}
              onMouseLeave={() => {
                store.prob.hoverX = null;
              }}
            />
            {hover ? (
              <div
                className="pointer-events-none absolute top-2.5 min-w-[150px] rounded-lg border border-border bg-card px-2.5 py-1.5 text-[12px] shadow-md"
                style={{ left: hover.x }}
              >
                <b className="font-mono">{fmtTime(hover.t)}</b>
                {MODELS.map((model) => (
                  <div key={model} className="flex items-center gap-1.5">
                    <Swatch color={MODEL_COLOR[model]} />
                    {t.models[model]}
                    {t.colon}
                    <span className="font-mono">{fixed(hover.p[model])}</span>
                  </div>
                ))}
                <div>
                  {t.detection.tooltipDecision}
                  {t.colon}
                  {hover.state}
                </div>
              </div>
            ) : null}
          </div>
        </Card>
        <Card className="min-h-0 min-w-0 gap-2 p-4 lg:max-h-[322px]">
          <SectionTitle title={t.log.title} />
          <ul className="cg-scroll min-h-0 flex-1 overflow-y-auto text-[12.5px]">
            {view.log.length === 0 ? (
              <li className="text-muted-foreground">{t.log.empty}</li>
            ) : (
              view.log.map((entry) => (
                <LogLine key={entry.id} entry={entry} t={t} />
              ))
            )}
          </ul>
        </Card>
      </div>

      <section
        className="flex flex-col gap-3"
        aria-label={t.models_section.title}
      >
        <SectionTitle
          title={t.models_section.title}
          hint={t.models_section.hint}
        />
        <div className="grid gap-4 md:grid-cols-3">
          {MODELS.map((model) => (
            <DetectionCard key={model} model={model} view={view} t={t} />
          ))}
        </div>
      </section>

      <Pipeline view={view} t={t} />

      <FeaturesPanel view={view} />

      <About view={view} t={t} />
    </div>
  );
}
