"use client";
import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { Money } from "@/components/money";
import { Section } from "@/components/ui";
import type { Ymd } from "@/lib/dates";
import { monthYear, type LeaseStatus } from "@/lib/tenants/status";
import { unitWindow } from "@/lib/tenants/unit-window";
import { cn } from "@/lib/utils";

export type UnitLease = {
  id: string;
  names: string[];
  status: LeaseStatus;
  movesIn: Ymd | null;
  movesOut: Ymd | null;
  rent: number | null;
  /** The lease this page shows. */
  current: boolean;
};

/** "Mar 2023 to Feb 2025", "Moves in Mar 2027", or "Since Mar 2023" when they're still there. */
function stay(l: UnitLease): string {
  if (l.status === "upcoming") return `Moves in ${monthYear(l.movesIn)}`;
  if (l.movesOut) return l.movesIn ? `${monthYear(l.movesIn)} to ${monthYear(l.movesOut)}` : `Until ${monthYear(l.movesOut)}`;
  return l.movesIn ? `Since ${monthYear(l.movesIn)}` : "Current";
}

/**
 * At this unit (docs/specs/lease-dates.md, 04-others-at-unit.svg): every household the unit has had, newest first,
 * with this lease shaded in its place. Closed, it shows the household right after and right before this one;
 * Show all opens the whole run in the same order. With two others or fewer it's all of them. On a phone the names,
 * then the dates under them, as Past tenants reads on the property page; the rent drops.
 */
export function AtThisUnit({ leases }: { leases: UnitLease[] }) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  if (leases.length < 2) return null;
  const { shown, folds } = unitWindow(leases, all);

  function showAll() {
    setAll(true);
    // The button goes away, so focus moves to the first household it showed.
    requestAnimationFrame(() => list.current?.querySelector("a")?.focus());
  }

  return (
    <Section title="At this unit">
      <ul ref={list} className="-mt-1">
        {shown.map((l) => (
          <li key={l.id} className="border-b border-border last:border-0">
            {l.current ? (
              <div aria-current="page" className="-mx-2 flex min-h-10 items-center rounded-md bg-muted px-2 py-1.5 pointer-coarse:min-h-12">
                <Line l={l} tag={<span className="font-semibold text-foreground"> · This lease</span>} />
              </div>
            ) : (
              <Link
                href={`/tenants/${l.id}`}
                className="-mx-2 flex min-h-10 items-center rounded-md px-2 py-1.5 transition-colors pointer-fine:hover:bg-muted pointer-coarse:min-h-12"
              >
                <Line l={l} />
              </Link>
            )}
          </li>
        ))}
      </ul>
      {folds && !all && (
        <button
          type="button"
          onClick={showAll}
          className="flex min-h-10 w-full items-center text-left text-label text-fg-2 transition-colors hover:text-foreground pointer-coarse:min-h-12"
        >
          Show all {leases.length}
        </button>
      )}
    </Section>
  );
}

/** One household: one line from sm; on a phone the names over the dates, so neither is cut. */
function Line({ l, tag }: { l: UnitLease; tag?: ReactNode }) {
  const names = l.names.join(", ");
  return (
    <>
      <span className={cn("hidden min-w-0 truncate text-body sm:block", l.current ? "text-fg-2" : "text-foreground")}>
        {names}
        <span className="text-muted-foreground"> · {stay(l)}</span>
        {l.rent !== null && (
          <span className="text-muted-foreground">
            {" · "}
            <Money value={l.rent} />
          </span>
        )}
        {tag}
      </span>
      <span className="flex min-w-0 flex-col sm:hidden">
        <span className={cn("truncate text-body", l.current ? "text-fg-2" : "text-foreground")}>{names}</span>
        <span className="truncate text-meta text-muted-foreground">
          {stay(l)}
          {tag}
        </span>
      </span>
    </>
  );
}
