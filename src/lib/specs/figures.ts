/**
 * The deal spec figures (docs/specs/deal-specs.md, section 4): each category's
 * estimate and optional work, the spec's totals, and the timeline's schedule.
 * Nothing here is stored; the spec page, the deal sheet, the property page and
 * Start from the spec compute them on each read. Pure, and money is counted in
 * cents so a column adds up exactly.
 */

const cents = (n: number | null | undefined): number => Math.round((n ?? 0) * 100);
const dollars = (c: number): number => c / 100;

export interface LineIn {
  price: number | null;
  optional: boolean;
  included: boolean;
}

export interface SectionIn {
  price: number | null;
  lines: readonly LineIn[];
}

export interface SectionFigures {
  /** What the category adds to the estimate. */
  estimate: number;
  /** Its optional lines not yet marked In. */
  optional: number;
  /** Some line carries a price, so the category's own price is the lines' sum and isn't typed. */
  linesPriced: boolean;
  /** It has a price or a line: it shows, gets a timeline row and goes to the rehab. */
  filled: boolean;
}

/**
 * S4: price the category once, or price lines and it adds them up. An optional line counts once it's marked
 * In. With no priced line, the category's own price stands (optional lines included in it as text only).
 */
export function sectionFigures(s: SectionIn): SectionFigures {
  const priced = s.lines.filter((l) => l.price != null);
  const counted = priced.filter((l) => !l.optional || l.included);
  // Only lines that aren't optional decide whether the category's own price is replaced: an optional
  // add-on with a price beside a category priced once keeps that price.
  const linesPriced = priced.some((l) => !l.optional);
  const optionalOut = priced.filter((l) => l.optional && !l.included).reduce((t, l) => t + cents(l.price), 0);
  const included = counted.filter((l) => l.optional).reduce((t, l) => t + cents(l.price), 0);
  const base = linesPriced ? counted.filter((l) => !l.optional).reduce((t, l) => t + cents(l.price), 0) : cents(s.price);
  return {
    estimate: dollars(base + included),
    optional: dollars(optionalOut),
    linesPriced,
    filled: s.price != null || s.lines.length > 0,
  };
}

export interface SpecTotals {
  estimate: number;
  optional: number;
}

export function specTotals(sections: readonly SectionIn[]): SpecTotals {
  let estimate = 0;
  let optional = 0;
  for (const s of sections) {
    const f = sectionFigures(s);
    estimate += cents(f.estimate);
    optional += cents(f.optional);
  }
  return { estimate: dollars(estimate), optional: dollars(optional) };
}

/** A spec counts for the Closed gate once some category has an estimate above zero (deal-specs.md, defaults). */
export function specCounts(sections: readonly SectionIn[]): boolean {
  return sections.some((s) => sectionFigures(s).estimate > 0);
}

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

export interface RowIn {
  id: string;
  /** Null: not planned yet, so no bar. */
  days: number | null;
  /** The row it starts after; null starts at close. */
  afterId: string | null;
  lagDays: number;
  /** False for an emptied category's row: hidden, and a zero-length step for the rows after it. */
  shown: boolean;
}

export interface Placed {
  /** Day 1 is close. */
  start: number;
  /** The last day it works; start − 1 when it has no days (or is hidden). */
  end: number;
}

/**
 * Where each row sits (section 4): start = the day after the row it follows ends (day 1 after close), plus
 * the days its bar was dragged later; end = start + days − 1. A row with no days, or a hidden one, takes no
 * time, so the rows after it start where it would have. A loop through "after" (which the writes refuse) is
 * cut where it closes, as if that row started at close.
 */
export function placeRows(rows: readonly RowIn[]): Map<string, Placed> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const placed = new Map<string, Placed>();
  const visiting = new Set<string>();

  const place = (id: string): Placed => {
    const done = placed.get(id);
    if (done) return done;
    const row = byId.get(id)!;
    visiting.add(id);
    const after = row.afterId && byId.has(row.afterId) && !visiting.has(row.afterId) ? place(row.afterId) : null;
    visiting.delete(id);
    const start = (after ? after.end + 1 : 1) + Math.max(0, row.lagDays);
    const length = row.shown && row.days != null ? row.days : 0;
    const p = { start, end: start + length - 1 };
    placed.set(id, p);
    return p;
  };

  for (const r of rows) place(r.id);
  return placed;
}

/** The spec's Days: the last shown row's last day, or 0 with nothing planned. */
export function totalDays(rows: readonly RowIn[], placed: Map<string, Placed> = placeRows(rows)): number {
  let last = 0;
  for (const r of rows) {
    if (!r.shown || r.days == null) continue;
    last = Math.max(last, placed.get(r.id)!.end);
  }
  return last;
}

/**
 * The rows `id` could start after without a loop: every row but itself and the rows that start after it,
 * however far down the chain.
 */
export function afterChoices(rows: readonly RowIn[], id: string): string[] {
  const followers = new Map<string, string[]>();
  for (const r of rows) if (r.afterId) followers.set(r.afterId, [...(followers.get(r.afterId) ?? []), r.id]);
  const blocked = new Set<string>([id]);
  const stack = [id];
  while (stack.length) {
    for (const f of followers.get(stack.pop()!) ?? []) {
      if (blocked.has(f)) continue;
      blocked.add(f);
      stack.push(f);
    }
  }
  return rows.filter((r) => !blocked.has(r.id)).map((r) => r.id);
}

/** True when `afterId` is a row `id` may start after (or close). */
export function canStartAfter(rows: readonly RowIn[], id: string, afterId: string | null): boolean {
  return afterId === null || afterChoices(rows, id).includes(afterId);
}

/**
 * A drag (S6): moving the bar by `delta` days sets its lag, never before the day after the row it follows
 * ends; dragging its end by `delta` changes its days, never under one.
 */
export function movedLag(lagDays: number, delta: number): number {
  return Math.max(0, lagDays + delta);
}

export function resizedDays(days: number, delta: number): number {
  return Math.max(1, days + delta);
}

/** The week a timeline day falls in, counting from close: days 1 to 7 are Week 1. */
export function weekOf(day: number): number {
  return Math.floor((day - 1) / 7) + 1;
}
