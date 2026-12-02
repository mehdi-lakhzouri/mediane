"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BrainCircuit,
  Clock3,
  HeartPulse,
  ListFilter,
  ScanFace,
  Search,
  SlidersHorizontal,
  TriangleAlert,
  X,
} from "lucide-react";
import { Badge } from "@repo/ui/components/ui/badge";
import { Button } from "@repo/ui/components/ui/button";
import { Card } from "@repo/ui/components/ui/card";
import { Input } from "@repo/ui/components/ui/input";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@repo/ui/components/ui/sheet";
import { cn } from "@repo/ui/lib/utils";
import { useMessages } from "../../../lib/i18n/locale-provider";
import {
  MODELS,
  MODEL_COLOR,
  drawSparkline,
  fmtTime,
  readInk,
  type ModelName,
} from "./ai-charts";
import type { AiLiveView } from "./ai-live-store";
import { aiLiveMessages } from "./ai-live.messages";

type Messages = (typeof aiLiveMessages)["en"];
const MODEL_ICON = {
  Cardiac: HeartPulse,
  Seizure: BrainCircuit,
  Stroke: ScanFace,
};

function reading(value: number | null, unit: string): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const magnitude = Math.abs(value);
  const digits =
    unit === "%" || unit === "bpm" || magnitude >= 100
      ? 0
      : magnitude >= 10
        ? 1
        : magnitude >= 0.1 || magnitude === 0
          ? 2
          : 3;
  return value.toFixed(digits);
}

function rawReading(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value))
    return "—";
  const magnitude = Math.abs(value);
  if (magnitude !== 0 && (magnitude < 0.0001 || magnitude >= 1_000_000))
    return value.toExponential(3);
  return Number(value.toPrecision(6)).toString();
}

function FeatureTrend({
  values,
  model,
  t,
}: {
  values: ReadonlyArray<number | null>;
  model: ModelName;
  t: Messages;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const hasHistory =
    values.filter((value) => value !== null && Number.isFinite(value)).length >
    1;
  useEffect(() => {
    const canvas = ref.current;
    if (canvas && hasHistory)
      drawSparkline(
        canvas,
        values.slice(-30),
        MODEL_COLOR[model],
        readInk(canvas),
      );
  }, [values, model, hasHistory]);
  return (
    <div
      className="flex h-8 w-[68px] items-center justify-center"
      title={hasHistory ? t.features.trendHint : t.features.noTrend}
    >
      {hasHistory ? (
        <canvas ref={ref} aria-hidden="true" className="h-8 w-[68px]" />
      ) : (
        <span aria-hidden="true" className="h-px w-10 bg-border" />
      )}
      <span className="sr-only">
        {hasHistory ? t.features.trendHint : t.features.noTrend}
      </span>
    </div>
  );
}

function FeatureCard({
  model,
  view,
  t,
  onInspect,
}: {
  model: ModelName;
  view: AiLiveView;
  t: Messages;
  onInspect: (model: ModelName) => void;
}) {
  const result = view.results[model];
  const extra = result?.extra ?? {};
  const Icon = MODEL_ICON[model];
  return (
    <section
      aria-label={t.models[model]}
      className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card"
    >
      <div className="h-0.5" style={{ backgroundColor: MODEL_COLOR[model] }} />
      <header className="space-y-3 px-4 pt-4 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted">
            <Icon
              aria-hidden="true"
              className="size-[18px]"
              style={{ color: MODEL_COLOR[model] }}
            />
          </span>
          <h3 className="min-w-0 flex-1 text-[14px] font-semibold">
            {t.models[model]}
          </h3>
          <Badge variant="outline" className="px-2 py-0.5 text-[10px]">
            {result
              ? t.features.selected(
                  result.key.length,
                  Object.keys(result.features).length,
                )
              : t.detection.waiting}
          </Badge>
        </div>
        <p className="min-h-9 text-[12px] leading-[18px] text-muted-foreground">
          {t.features.pace[model]}
        </p>
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Clock3 aria-hidden="true" className="size-3.5 shrink-0" />
          <span>
            {result
              ? t.features.computedAt(fmtTime(result.t))
              : t.features.waitingFirst}
          </span>
        </div>
      </header>
      {result ? (
        <div className="px-4">
          <div className="grid grid-cols-[minmax(0,1fr)_auto_68px] gap-3 border-y border-border bg-muted/35 py-2 text-[10px] font-medium text-muted-foreground">
            <span>{t.drawer.feature}</span>
            <span>{t.drawer.now}</span>
            <span className="text-center">{t.features.trend}</span>
          </div>
          <dl className="divide-y divide-border/60">
            {result.key.map((feature) => {
              const change = view.changes[model]?.get(feature.id);
              const Direction =
                (change?.direction ?? 0) > 0 ? ArrowUpRight : ArrowDownRight;
              return (
                <div
                  key={`${feature.id}-${change?.count ?? 0}`}
                  className={cn(
                    "grid grid-cols-[minmax(0,1fr)_auto_68px] items-center gap-3 rounded-md border border-transparent py-3",
                    change?.direction && "ai-flash",
                  )}
                >
                  <dt
                    className="min-w-0 text-[12px] leading-[18px] text-muted-foreground"
                    title={feature.id}
                  >
                    {feature.label}
                  </dt>
                  <dd className="flex items-baseline justify-end gap-1 whitespace-nowrap text-[18px] font-semibold tracking-tight tabular-nums">
                    {change?.direction ? (
                      <span
                        className="self-center text-warning-strong"
                        title={
                          change.direction > 0 ? t.features.up : t.features.down
                        }
                      >
                        <Direction aria-hidden="true" className="size-3.5" />
                        <span className="sr-only">
                          {change.direction > 0
                            ? t.features.up
                            : t.features.down}
                        </span>
                      </span>
                    ) : null}
                    {reading(feature.value, feature.unit)}
                    {feature.value !== null &&
                    Number.isFinite(feature.value) &&
                    feature.unit ? (
                      <span className="text-[10px] font-normal tracking-normal text-muted-foreground">
                        {feature.unit}
                      </span>
                    ) : null}
                  </dd>
                  <dd>
                    <FeatureTrend
                      values={view.history[model]?.get(feature.id) ?? []}
                      model={model}
                      t={t}
                    />
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      ) : (
        <div className="mx-4 flex min-h-36 flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/20 p-5 text-center">
          <SlidersHorizontal
            aria-hidden="true"
            className="size-5 text-muted-foreground/60"
          />
          <p className="text-[12px] font-medium">{t.features.noReadings}</p>
          <p className="max-w-64 text-[12px] leading-5 text-muted-foreground">
            {t.detection.firstAnswer[model]}
          </p>
        </div>
      )}
      {result && model === "Seizure" ? (
        <div className="space-y-1.5 px-4 pt-2 text-[11px] leading-4 text-muted-foreground">
          <p>{t.features.hrSource(String(extra.hr_source ?? "—"))}</p>
          {extra.type && extra.type_warning ? (
            <p className="flex items-start gap-1.5 text-warning-strong">
              <TriangleAlert
                aria-hidden="true"
                className="mt-0.5 size-3.5 shrink-0"
              />
              {String(extra.type_warning)}
            </p>
          ) : null}
        </div>
      ) : null}
      {result && model === "Stroke" ? (
        <p className="px-4 pt-2 text-[11px] leading-4 text-muted-foreground">
          {t.features.clipNote(
            String(extra.clip ?? "—"),
            extra.voice ? String(extra.voice) : null,
          )}
        </p>
      ) : null}
      <footer className="mt-auto px-4 pt-4 pb-3">
        <Button
          variant="ghost"
          size="sm"
          disabled={!result}
          className="w-full justify-between border border-border text-[12px]"
          onClick={() => onInspect(model)}
        >
          {t.features.inspect(t.models[model])}
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Button>
      </footer>
    </section>
  );
}

function FeaturesDrawer({
  open,
  onOpenChange,
  model,
  onModelChange,
  view,
  t,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  model: ModelName;
  onModelChange: (model: ModelName) => void;
  view: AiLiveView;
  t: Messages;
}) {
  const [query, setQuery] = useState("");
  const [keyOnly, setKeyOnly] = useState(false);
  const result = view.results[model];
  const previous = view.previous[model] ?? {};
  const keyIds = new Set(result?.key.map((feature) => feature.id) ?? []);
  const labels = new Map(
    result?.key.map((feature) => [feature.id, feature.label]) ?? [],
  );
  const all = Object.entries(result?.features ?? {});
  const normalized = query.trim().toLowerCase();
  const filtered = all.filter(
    ([id]) =>
      (!keyOnly || keyIds.has(id)) &&
      (!normalized ||
        `${id} ${labels.get(id) ?? ""}`.toLowerCase().includes(normalized)),
  );
  return (
    <Sheet
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setQuery("");
          setKeyOnly(false);
        }
        onOpenChange(nextOpen);
      }}
    >
      <SheetContent className="w-full text-foreground sm:max-w-[640px]">
        <SheetHeader>
          <SheetTitle>{t.drawer.title}</SheetTitle>
          <SheetDescription>
            {result
              ? t.drawer.intro(all.length, fmtTime(result.t))
              : t.drawer.none}
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-3 border-b border-border px-4 py-4 sm:px-6">
          <div
            role="group"
            aria-label={t.drawer.model}
            className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1"
          >
            {MODELS.map((item) => {
              const Icon = MODEL_ICON[item];
              return (
                <Button
                  key={item}
                  aria-pressed={model === item}
                  variant="ghost"
                  size="sm"
                  className={cn(
                    "min-w-0 gap-1.5 px-1 text-[12px]",
                    model === item && "bg-card shadow-sm hover:bg-card",
                  )}
                  onClick={() => {
                    setQuery("");
                    onModelChange(item);
                  }}
                >
                  <Icon
                    aria-hidden="true"
                    className="size-3.5"
                    style={{ color: MODEL_COLOR[item] }}
                  />
                  <span className="truncate">{t.models[item]}</span>
                </Button>
              );
            })}
          </div>
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground"
            />
            <Input
              aria-label={t.drawer.search}
              placeholder={t.drawer.search}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="h-10 pr-10 pl-9"
            />
            {query ? (
              <Button
                variant="ghost"
                size="icon-sm"
                className="absolute top-1 right-1"
                aria-label={t.drawer.clearSearch}
                onClick={() => setQuery("")}
              >
                <X className="size-3.5" />
              </Button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              size="sm"
              variant={keyOnly ? "secondary" : "outline"}
              aria-pressed={keyOnly}
              className="text-[12px]"
              onClick={() => setKeyOnly(!keyOnly)}
            >
              <ListFilter aria-hidden="true" className="size-3.5" />
              {t.drawer.keyOnly}
            </Button>
            <p
              role="status"
              className="text-[11px] tabular-nums text-muted-foreground"
            >
              {t.drawer.showing(filtered.length, all.length)}
            </p>
          </div>
        </div>
        <SheetBody className="min-h-0 px-4 py-0 sm:px-6">
          {!result ? (
            <div className="flex min-h-56 flex-col items-center justify-center gap-3 text-center text-muted-foreground">
              <Clock3 aria-hidden="true" className="size-6" />
              <p className="text-[13px]">{t.drawer.none}</p>
              <p className="max-w-72 text-[12px]">
                {t.detection.firstAnswer[model]}
              </p>
            </div>
          ) : !filtered.length ? (
            <div className="flex min-h-56 flex-col items-center justify-center gap-3 text-center">
              <Search
                aria-hidden="true"
                className="size-6 text-muted-foreground"
              />
              <p className="text-[13px] font-medium">{t.drawer.noMatches}</p>
              <p className="text-[12px] text-muted-foreground">
                {t.drawer.trySearch}
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setQuery("");
                  setKeyOnly(false);
                }}
              >
                {t.drawer.resetFilters}
              </Button>
            </div>
          ) : (
            <table className="w-full table-fixed border-collapse text-[12px] tabular-nums">
              <caption className="sr-only">
                {t.models[model]} — {t.drawer.title}
              </caption>
              <thead className="sticky top-0 z-10 bg-card">
                <tr className="border-b border-border text-[11px] text-muted-foreground">
                  <th
                    scope="col"
                    className="w-[52%] py-3 pr-3 text-left font-medium"
                  >
                    {t.drawer.feature}
                  </th>
                  <th scope="col" className="py-3 pr-3 text-right font-medium">
                    {t.drawer.now}
                  </th>
                  <th scope="col" className="py-3 text-right font-medium">
                    {t.drawer.previous}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filtered.map(([id, value]) => (
                  <tr key={id} className="hover:bg-muted/40">
                    <th scope="row" className="py-3 pr-3 text-left font-normal">
                      <span
                        className={cn(
                          "block wrap-anywhere leading-5",
                          keyIds.has(id)
                            ? "font-semibold text-foreground"
                            : "text-muted-foreground",
                        )}
                      >
                        {labels.get(id) ?? id}
                      </span>
                      {labels.has(id) ? (
                        <span className="block font-mono text-[10px] leading-4 text-muted-foreground wrap-anywhere">
                          {id}
                        </span>
                      ) : null}
                      {keyIds.has(id) ? (
                        <span className="mt-1 inline-block rounded bg-muted px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground">
                          {t.drawer.keyFeature}
                        </span>
                      ) : null}
                    </th>
                    <td className="py-3 pr-3 text-right font-medium wrap-anywhere">
                      {rawReading(value)}
                    </td>
                    <td className="py-3 text-right text-muted-foreground wrap-anywhere">
                      {rawReading(previous[id])}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </SheetBody>
        <p className="border-t border-border bg-muted/25 px-4 py-3 text-[11px] leading-4 text-muted-foreground sm:px-6">
          {t.drawer.rawNote}
        </p>
      </SheetContent>
    </Sheet>
  );
}

export function FeaturesPanel({ view }: { view: AiLiveView }) {
  const t = useMessages(aiLiveMessages);
  const [open, setOpen] = useState(false);
  const [model, setModel] = useState<ModelName>("Cardiac");
  const available = MODELS.filter((item) => view.results[item]).length;
  function inspect(item: ModelName) {
    setModel(item);
    setOpen(true);
  }
  return (
    <section aria-label={t.features.title}>
      <Card className="min-w-0 gap-5 p-4 sm:p-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-muted/40">
              <SlidersHorizontal
                aria-hidden="true"
                className="size-[18px] text-muted-foreground"
              />
            </span>
            <div>
              <h2 className="text-[16px] font-semibold tracking-tight">
                {t.features.title}
              </h2>
              <p className="mt-0.5 max-w-lg text-[12px] leading-5 text-muted-foreground">
                {t.features.hint}
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="text-[12px]"
            onClick={() =>
              inspect(MODELS.find((item) => view.results[item]) ?? "Cardiac")
            }
          >
            <ListFilter aria-hidden="true" className="size-3.5" />
            {t.features.showAll}
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Button>
        </header>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-4">
          {MODELS.map((item) => (
            <FeatureCard
              key={item}
              model={item}
              view={view}
              t={t}
              onInspect={inspect}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] leading-5 text-muted-foreground">
          <p>{t.features.trendHint}</p>
          <p className="tabular-nums">
            {t.features.ready(available, MODELS.length)}
          </p>
        </div>
      </Card>
      <FeaturesDrawer
        open={open}
        onOpenChange={setOpen}
        model={model}
        onModelChange={setModel}
        view={view}
        t={t}
      />
    </section>
  );
}
