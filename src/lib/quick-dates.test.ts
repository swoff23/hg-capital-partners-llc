import test from "node:test";
import assert from "node:assert/strict";
import { addDaysYmd, fridayPick, mondayPick, quickPickForKey, quickPicks, weekdayOf } from "./quick-dates";

// 2026-10-18 is a Sunday; 2026-10-22 a Thursday; 2026-11-17 a Tuesday.

test("addDaysYmd: crosses months, years and leap days; refuses junk", () => {
  assert.equal(addDaysYmd("2026-10-22", 1), "2026-10-23");
  assert.equal(addDaysYmd("2026-10-31", 1), "2026-11-01");
  assert.equal(addDaysYmd("2026-12-31", 1), "2027-01-01");
  assert.equal(addDaysYmd("2028-02-28", 1), "2028-02-29");
  assert.equal(addDaysYmd("2026-03-01", -1), "2026-02-28");
  assert.equal(addDaysYmd("2026-02-30", 1), null);
  assert.equal(addDaysYmd("nope", 1), null);
});

test("addDaysYmd: the clock change weekend is still one day per day", () => {
  // US DST ends 2026-11-01. UTC arithmetic never sees it.
  assert.equal(addDaysYmd("2026-10-31", 2), "2026-11-02");
  assert.equal(addDaysYmd("2026-03-07", 2), "2026-03-09");
});

test("weekdayOf: 0 is Sunday", () => {
  assert.equal(weekdayOf("2026-10-22"), 4);
  assert.equal(weekdayOf("2026-10-25"), 0);
  assert.equal(weekdayOf("2026-10-26"), 1);
});

test("fridayPick: the first Friday after today; the coming week's on a weekend", () => {
  assert.equal(fridayPick("2026-10-19"), "2026-10-23"); // Mon
  assert.equal(fridayPick("2026-10-21"), "2026-10-23"); // Wed
  assert.equal(fridayPick("2026-10-22"), "2026-10-23"); // Thu: tomorrow (the pick hides)
  assert.equal(fridayPick("2026-10-23"), "2026-10-30"); // Fri: never today (the pick hides)
  assert.equal(fridayPick("2026-10-24"), "2026-10-30"); // Sat
  assert.equal(fridayPick("2026-10-25"), "2026-10-30"); // Sun
});

test("mondayPick: the first Monday after today", () => {
  assert.equal(mondayPick("2026-10-22"), "2026-10-26"); // Thu
  assert.equal(mondayPick("2026-10-24"), "2026-10-26"); // Sat
  assert.equal(mondayPick("2026-10-25"), "2026-10-26"); // Sun: tomorrow (the pick hides)
  assert.equal(mondayPick("2026-10-26"), "2026-11-02"); // Mon: never today (the pick hides)
  assert.equal(mondayPick("2026-10-27"), "2026-11-02"); // Tue
});

test("quickPicks: six picks by date with their resolved hints and fixed numbers", () => {
  const picks = quickPicks("2026-11-17"); // a Tuesday
  assert.deepEqual(
    picks.map((p) => [p.key, p.number, p.label, p.value, p.hint]),
    [
      ["today", 1, "Today", "2026-11-17", "Tue"],
      ["tomorrow", 2, "Tomorrow", "2026-11-18", "Wed"],
      ["friday", 3, "Friday", "2026-11-20", "Nov 20"],
      ["monday", 4, "Monday", "2026-11-23", "Nov 23"],
      ["next-friday", 5, "Next Friday", "2026-11-27", "Nov 27"],
      ["none", 6, "No date", null, ""],
    ],
  );
});

test("quickPicks: Friday hides on a Thursday (it's Tomorrow); Next Friday is still a week after it", () => {
  const thu = quickPicks("2026-10-22");
  assert.deepEqual(
    thu.map((p) => [p.key, p.value]),
    [
      ["today", "2026-10-22"],
      ["tomorrow", "2026-10-23"],
      ["monday", "2026-10-26"],
      ["next-friday", "2026-10-30"],
      ["none", null],
    ],
  );
  // The numbers stay with their picks: 3 is skipped, 4 is still Monday.
  assert.deepEqual(thu.map((p) => p.number), [1, 2, 4, 5, 6]);
});

test("quickPicks: on a Friday, Friday is a week out and Next Friday two", () => {
  assert.deepEqual(
    quickPicks("2026-10-23").map((p) => [p.key, p.value]),
    [
      ["today", "2026-10-23"],
      ["tomorrow", "2026-10-24"],
      ["monday", "2026-10-26"],
      ["friday", "2026-10-30"],
      ["next-friday", "2026-11-06"],
      ["none", null],
    ],
  );
});

test("quickPicks: on a Monday, Monday is a week out", () => {
  const picks = quickPicks("2026-10-26");
  assert.deepEqual(
    picks.map((p) => [p.key, p.value]),
    [
      ["today", "2026-10-26"],
      ["tomorrow", "2026-10-27"],
      ["friday", "2026-10-30"],
      ["monday", "2026-11-02"],
      ["next-friday", "2026-11-06"],
      ["none", null],
    ],
  );
});

test("quickPicks: Saturday lists Monday before Friday; Sunday's Monday is Tomorrow", () => {
  const sat = quickPicks("2026-12-12");
  assert.deepEqual(
    sat.map((p) => [p.key, p.label, p.value]),
    [
      ["today", "Today", "2026-12-12"],
      ["tomorrow", "Tomorrow", "2026-12-13"],
      ["monday", "Monday", "2026-12-14"],
      ["friday", "Friday", "2026-12-18"],
      ["next-friday", "Next Friday", "2026-12-25"],
      ["none", "No date", null],
    ],
  );
  // Keys stay with their picks, so Saturday prints them 1, 2, 4, 3.
  assert.deepEqual(sat.map((p) => p.number), [1, 2, 4, 3, 5, 6]);
  assert.deepEqual(
    quickPicks("2026-10-25").map((p) => [p.key, p.value]), // Sun
    [
      ["today", "2026-10-25"],
      ["tomorrow", "2026-10-26"],
      ["friday", "2026-10-30"],
      ["next-friday", "2026-11-06"],
      ["none", null],
    ],
  );
});

test("quickPicks: every day of the week, each pick lands on its weekday, in date order, and no two share a day", () => {
  for (let i = 0; i < 14; i++) {
    const today = addDaysYmd("2026-10-18", i)!;
    const dow = weekdayOf(today);
    const picks = quickPicks(today);
    const dates = picks.map((p) => p.value).filter((v): v is string => v !== null);
    assert.equal(new Set(dates).size, dates.length, `${today}: two picks land on one day`);
    assert.ok(dates.every((d) => d >= today), `${today}: a pick lands in the past`);
    assert.deepEqual(dates, [...dates].sort(), `${today}: picks out of date order`);
    assert.equal(picks.at(-1)!.key, "none", today);
    const friday = picks.find((p) => p.key === "friday");
    if (dow === 4) assert.equal(friday, undefined, today);
    else assert.equal(weekdayOf(friday!.value!), 5, today);
    const monday = picks.find((p) => p.key === "monday");
    if (dow === 0) assert.equal(monday, undefined, today);
    else assert.equal(weekdayOf(monday!.value!), 1, today);
    const next = picks.find((p) => p.key === "next-friday")!;
    assert.equal(next.value, addDaysYmd(fridayPick(today), 7), today);
  }
});

test("quickPicks: the numbers are the same on every day of the week", () => {
  for (let i = 0; i < 14; i++) {
    const today = addDaysYmd("2026-10-18", i)!;
    const byKey = Object.fromEntries(quickPicks(today).map((p) => [p.key, p.number]));
    assert.equal(byKey.today, 1, today);
    assert.equal(byKey.tomorrow, 2, today);
    if (byKey.friday !== undefined) assert.equal(byKey.friday, 3, today);
    if (byKey.monday !== undefined) assert.equal(byKey.monday, 4, today);
    assert.equal(byKey["next-friday"], 5, today);
    assert.equal(byKey.none, 6, today);
  }
});

test("quickPicks: an invalid today throws instead of offering wrong dates", () => {
  assert.throws(() => quickPicks("2026-02-30"));
});

test("quickPickForKey: a number chooses its pick; a number with no pick today, or any other key, is null", () => {
  const picks = quickPicks("2026-11-17");
  assert.equal(quickPickForKey(picks, "1")?.key, "today");
  assert.equal(quickPickForKey(picks, "3")?.key, "friday");
  assert.equal(quickPickForKey(picks, "5")?.key, "next-friday");
  assert.equal(quickPickForKey(picks, "6")?.key, "none");
  assert.equal(quickPickForKey(picks, "7"), null);
  assert.equal(quickPickForKey(picks, "0"), null);
  assert.equal(quickPickForKey(picks, "a"), null);
  assert.equal(quickPickForKey(picks, "Enter"), null);
});

test("quickPickForKey: a hidden pick's number is nothing, never handed to the next pick", () => {
  const thu = quickPicks("2026-10-22");
  assert.equal(quickPickForKey(thu, "3"), null, "Friday is hidden on a Thursday");
  assert.equal(quickPickForKey(thu, "4")?.key, "monday");
  const sun = quickPicks("2026-10-25");
  assert.equal(quickPickForKey(sun, "4"), null, "Monday is hidden on a Sunday");
  assert.equal(quickPickForKey(sun, "5")?.key, "next-friday");
  assert.equal(quickPickForKey(sun, "6")?.key, "none");
});
