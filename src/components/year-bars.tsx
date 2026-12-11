"use client";
import { useMemo, useState, type ReactNode } from "react";
import { Section } from "@/components/ui";
import { Money } from "@/components/money";
import { SegmentedControl } from "@/components/segmented-control";
import { BarPlot, type BarSlot } from "@/components/month-bars";
import { cn } from "@/lib/utils";
import { fmtLtv } from "@/lib/properties/figures";

/* The year chart (docs/specs/loan-equity.md section 5): the month chart's
   plot by year, with years after this one drawn as projections. A readout
   above names the picked year; "10 years | Full term" picks the span.
   References: Opendoor (actual and projected value drawn apart from today),
   Origin (a forecast after a Today marker), Rocket Money (the figure over
   the chart), as the spec lists. */

export interface YearPoint {
  year: number;
  /** The plotted figure; null draws nothing for the year. */
  figure: number | null;
  /** The readout's labeled figures under the plotted one: Value, Balance and the LTV between them. */
  value: number | null;
  balance: number;
  /** The year's spoken sentence. */
  spoken: string;
  running: boolean;
  projected: boolean;
}

type Span = "ten" | "full";

/**
 * One figure a year, actuals in --chart-1 and projected years as --chart-ref.
 * `tenFrom` is the first year of the 10-year span; the control hides when
 * the whole run is 10 years or fewer.
 */
export function YearBars({
  title,
  label,
  points,
  tenFrom,
  frame,
  footer,
  subline,
  id,
  className,
}: {
  /** The chart's heading: "Equity". */
  title: string;
  /** The readout's metric: "Equity". */
  label: string;
  points: YearPoint[];
  tenFrom: number;
  /** `section`: a page section of its own, as the portfolio's CapEx forecast; `plain`: inside another section. */
  frame: "section" | "plain";
  /** The section's anchor and spacing. */
  id?: string;
  className?: string;
  /** Under the plot: the growth rate. */
  footer?: ReactNode;
  /** One line under the heading: "Interest only until Mar 2027." */
  subline?: ReactNode;
}) {
  const [span, setSpan] = useState<Span>("ten");
  const canSpan = points.length > 10;
  const shownPoints = useMemo(() => {
    if (span === "full" || !canSpan) return points;
    const from = Math.min(tenFrom, points[points.length - 1].year - 9);
    return points.filter((p) => p.year >= from && p.year < from + 10);
  }, [points, span, canSpan, tenFrom]);

  // The running year by default; before a loan's first year, the first one.
  const defaultIndex = Math.max(
    0,
    shownPoints.findIndex((p) => p.running),
  );
  const [pickYear, setPickYear] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const found = pickYear == null ? -1 : shownPoints.findIndex((p) => p.year === pickYear);
  const pick = found >= 0 ? found : defaultIndex;
  const shown = hover ?? pick;
  const hasData = shownPoints.some((p) => p.figure != null);

  const slots: BarSlot[] = shownPoints.map((p) => ({
    key: String(p.year),
    value: p.figure ?? 0,
    style: p.figure == null ? "none" : p.projected ? "projected" : "solid",
    name: p.spoken,
  }));

  const control = canSpan ? (
    <SegmentedControl
      aria-label="Span"
      value={span}
      onChange={(v) => {
        setSpan(v);
        setHover(null);
        // 10 years goes back to this year; Full term picks the last year (Connor, Dec 10).
        setPickYear(v === "full" ? points[points.length - 1].year : null);
      }}
      options={[
        { key: "ten", label: "10 years" },
        { key: "full", label: "Full term" },
      ]}
    />
  ) : null;

  const point = shownPoints[shown];
  const body = (
    <>
      {hasData && (
        <div aria-hidden="true" className="mb-3">
          <p className="truncate text-meta text-muted-foreground">
            {label} · {point.year}
            {point.running ? " so far" : point.projected ? " projected" : ""}
          </p>
          <p className="flex h-7 items-center">
            {point.figure == null ? (
              <span className="truncate text-body text-muted-foreground">No value on file</span>
            ) : (
              // Swapped without a fade: a fading figure flickered green on Connor's screen while scrubbing (Dec 10).
              <Money value={point.figure} className="text-figure-m text-foreground" />
            )}
          </p>
          {/* Value, Balance and LTV, each labeled (Connor, Dec 10, option A). Three cells always, so nothing shifts while scrubbing. */}
          <dl className="mt-2 grid grid-cols-3 gap-x-4">
            {[
              { label: "Value", figure: point.value == null ? null : <Money value={point.value} /> },
              { label: "Balance", figure: <Money value={point.balance} /> },
              { label: "LTV", figure: point.value ? <span className="num">{fmtLtv(point.balance / point.value)}</span> : null },
            ].map((s) => (
              <div key={s.label} className="min-w-0">
                <dt className="truncate text-meta text-muted-foreground">{s.label}</dt>
                <dd className="truncate text-body text-foreground">{s.figure ?? <span className="text-muted-foreground">—</span>}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <BarPlot
        slots={slots}
        pick={pick}
        shown={shown}
        size="record"
        defaultIndex={defaultIndex}
        hasData={hasData}
        groupLabel={`${label} by year, ${shownPoints[0].year} to ${shownPoints[shownPoints.length - 1].year}`}
        empty="Add a value to see equity."
        onPick={(i) => {
          setPickYear(shownPoints[i].year);
          setHover(null);
        }}
        onHover={setHover}
        mark="outline"
        scale="fine"
        axis={(on) => <YearAxis years={shownPoints.map((p) => p.year)} shown={on} />}
      />
      {hasData && footer}
    </>
  );

  if (frame === "section") {
    return (
      <Section id={id} className={className} title={title} actions={control}>
        <div data-chart="" className="@container pt-4">
          {subline && <p className="mb-3 truncate text-meta text-muted-foreground">{subline}</p>}
          {body}
        </div>
      </Section>
    );
  }
  return (
    <div data-chart="" className="@container">
      <div className="mb-2 flex min-h-8 items-center justify-between gap-3">
        <h3 className="min-w-0 truncate text-meta font-medium text-fg-2">{title}</h3>
        {control}
      </div>
      {subline && <p className="-mt-1 mb-3 truncate text-meta text-muted-foreground">{subline}</p>}
      {body}
    </div>
  );
}

/**
 * Two-digit years under the slots. Past 12 slots, under a 480px plot, only
 * every fifth year keeps its label, as the month chart drops to initials,
 * and one within two slots of the picked year gives way to it.
 */
function YearAxis({ years, shown }: { years: number[]; shown: number }) {
  const thin = years.length > 12;
  return (
    <div
      aria-hidden="true"
      className="mt-1 grid text-meta text-muted-foreground"
      style={{ gridTemplateColumns: `repeat(${years.length}, minmax(0, 1fr))` }}
    >
      {years.map((y, i) => (
        <span
          key={y}
          className={cn(
            "num text-center whitespace-nowrap",
            i === shown && "text-foreground",
            thin && i !== shown && (y % 5 !== 0 || Math.abs(i - shown) <= 2) && "@max-[480px]:invisible",
          )}
        >
          {String(y).slice(2)}
        </span>
      ))}
    </div>
  );
}
