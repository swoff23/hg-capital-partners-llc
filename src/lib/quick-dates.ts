import { toYmd, type Ymd } from "./dates";

/**
 * The quick picks every date chip offers (docs/asana-migration-plan.md D7):
 * Today, Tomorrow, Friday, Monday, Next Friday, No date, each with the
 * weekday or date it resolves to, listed by the date they land on (No date
 * last). Friday is the end of this week, Monday the start of the next, and
 * Next Friday a week after Friday (Connor, Dec 12, 2026: these replaced In 1
 * week and In 2 weeks). Calendar dates only, never shifted by a timezone;
 * pass "today" in as a "YYYY-MM-DD" (todayYmdEastern() on the server). Pure;
 * see quick-dates.test.ts.
 *
 * Each pick owns its number key, always: Today 1, Tomorrow 2, Friday 3,
 * Monday 4, Next Friday 5, No date 6 (docs/specs/selectors.md 2). A pick that
 * hides keeps its number unused, so 5 is always Next Friday and the printed
 * keys read 1, 2, 4, 5, 6 when Friday hides. On a Saturday Monday lands
 * before Friday, so the printed keys read 1, 2, 4, 3, 5, 6.
 *
 * - Friday is the first Friday after today: on a Friday, the next one. On a
 *   Thursday that's tomorrow, so it hides.
 * - Monday is the first Monday after today: on a Monday, the next one. On a
 *   Sunday that's tomorrow, so it hides.
 * - Next Friday is always a week after Friday's date, hidden or not.
 */

export type QuickPickKey = "today" | "tomorrow" | "friday" | "monday" | "next-friday" | "none";

/** The number key that chooses each pick. */
export const QUICK_PICK_NUMBER: Record<QuickPickKey, number> = {
  today: 1,
  tomorrow: 2,
  friday: 3,
  monday: 4,
  "next-friday": 5,
  none: 6,
};

export interface QuickPick {
  key: QuickPickKey;
  /** The key (1 to 6) that chooses it, fixed whichever other picks show. */
  number: number;
  label: string;
  /** The date it sets, or null for No date. */
  value: Ymd | null;
  /** What it resolves to, shown on the right: "Thu", "Oct 26", "Thu, Oct 29". Empty for No date. */
  hint: string;
}

function utc(v: Ymd): Date {
  const [y, m, d] = v.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function ymdOf(d: Date): Ymd {
  return d.toISOString().slice(0, 10);
}

/** `v` moved by `n` calendar days. Null when `v` isn't a valid date. */
export function addDaysYmd(v: Ymd, n: number): Ymd | null {
  const y = toYmd(v);
  if (!y) return null;
  const d = utc(y);
  d.setUTCDate(d.getUTCDate() + n);
  return ymdOf(d);
}

/** 0 for Sunday through 6 for Saturday. */
export function weekdayOf(v: Ymd): number {
  return utc(v).getUTCDay();
}

/** The Friday the "Friday" pick sets: the first Friday after today, a week out on a Friday. */
export function fridayPick(today: Ymd): Ymd {
  const ahead = ((5 - weekdayOf(today) + 6) % 7) + 1; // Sat +6, Sun +5, Mon +4 … Thu +1, Fri +7
  return addDaysYmd(today, ahead)!;
}

/** The Monday the "Monday" pick sets: the first Monday after today, a week out on a Monday. */
export function mondayPick(today: Ymd): Ymd {
  const ahead = ((1 - weekdayOf(today) + 6) % 7) + 1; // Sun +1, Mon +7, Tue +6 … Sat +2
  return addDaysYmd(today, ahead)!;
}

const fmt = (v: Ymd, opts: Intl.DateTimeFormatOptions) => utc(v).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
const monthDay = (v: Ymd) => fmt(v, { month: "short", day: "numeric" });

/** The picks for `today`, by the date they land on. Friday hides on a Thursday, Monday on a Sunday: each would be Tomorrow. */
export function quickPicks(today: Ymd): QuickPick[] {
  const t = toYmd(today);
  if (!t) throw new Error(`quickPicks: not a calendar date: ${today}`);
  const dow = weekdayOf(t);
  const tomorrow = addDaysYmd(t, 1)!;
  const friday = fridayPick(t);
  const monday = mondayPick(t);
  const nextFriday = addDaysYmd(friday, 7)!;
  const pick = (key: QuickPickKey, label: string, value: Ymd | null, hint: string): QuickPick => ({
    key,
    number: QUICK_PICK_NUMBER[key],
    label,
    value,
    hint,
  });
  const picks = [
    pick("today", "Today", t, fmt(t, { weekday: "short" })),
    pick("tomorrow", "Tomorrow", tomorrow, fmt(tomorrow, { weekday: "short" })),
    // Thursday's Friday is Tomorrow.
    dow !== 4 ? pick("friday", "Friday", friday, monthDay(friday)) : null,
    // Sunday's Monday is Tomorrow.
    dow !== 0 ? pick("monday", "Monday", monday, monthDay(monday)) : null,
    pick("next-friday", "Next Friday", nextFriday, monthDay(nextFriday)),
    pick("none", "No date", null, ""),
  ].filter((p): p is QuickPick => p !== null);
  // By date, so the hints read in order (Saturday's Monday comes before its Friday). No date stays last.
  return picks.sort((a, b) => (a.value === b.value ? 0 : a.value === null ? 1 : b.value === null ? -1 : a.value < b.value ? -1 : 1));
}

/** The pick a number key (1 to 9) chooses, or null when that number has no pick today. */
export function quickPickForKey(picks: QuickPick[], key: string): QuickPick | null {
  if (!/^[1-9]$/.test(key)) return null;
  return picks.find((p) => p.number === Number(key)) ?? null;
}
