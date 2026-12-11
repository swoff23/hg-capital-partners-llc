import test from "node:test";
import assert from "node:assert/strict";
import { afterChoices, canStartAfter, movedLag, placeRows, resizedDays, sectionFigures, specCounts, specTotals, totalDays, weekOf, type RowIn } from "./figures";

const line = (price: number | null, optional = false, included = false) => ({ price, optional, included });

test("a category priced once keeps its price; its unpriced lines are words", () => {
  const f = sectionFigures({ price: 3000, lines: [line(null), line(null)] });
  assert.deepEqual(f, { estimate: 3000, optional: 0, linesPriced: false, filled: true });
});

test("priced lines add up and replace the category's own price", () => {
  const f = sectionFigures({ price: 9999, lines: [line(1200), line(1200), line(null)] });
  assert.equal(f.estimate, 2400);
  assert.equal(f.linesPriced, true);
});

test("an optional line stays out of the estimate until it's marked In", () => {
  assert.deepEqual(sectionFigures({ price: null, lines: [line(4800, true)] }), { estimate: 0, optional: 4800, linesPriced: false, filled: true });
  assert.deepEqual(sectionFigures({ price: null, lines: [line(4800, true, true)] }), { estimate: 4800, optional: 0, linesPriced: false, filled: true });
});

test("an optional add-on beside a category priced once adds to that price when In", () => {
  assert.equal(sectionFigures({ price: 3000, lines: [line(null), line(1200, true, true)] }).estimate, 4200);
  assert.equal(sectionFigures({ price: 3000, lines: [line(null), line(1200, true)] }).estimate, 3000);
});

test("an empty category isn't filled; a price of zero or one line is", () => {
  assert.equal(sectionFigures({ price: null, lines: [] }).filled, false);
  assert.equal(sectionFigures({ price: 0, lines: [] }).filled, true);
  assert.equal(sectionFigures({ price: null, lines: [line(null)] }).filled, true);
});

test("cents add up exactly", () => {
  const t = specTotals([{ price: 0.1, lines: [] }, { price: 0.2, lines: [] }]);
  assert.equal(t.estimate, 0.3);
});

test("the spec's totals and the Closed gate", () => {
  const sections = [
    { price: 3000, lines: [] },
    { price: null, lines: [line(1200), line(1200)] },
    { price: null, lines: [line(4800, true), line(1200, true)] },
  ];
  assert.deepEqual(specTotals(sections), { estimate: 5400, optional: 6000 });
  assert.equal(specCounts(sections), true);
  assert.equal(specCounts([{ price: null, lines: [line(4800, true)] }, { price: 0, lines: [] }]), false);
  assert.equal(specCounts([]), false);
});

const row = (id: string, days: number | null, afterId: string | null = null, lagDays = 0, shown = true): RowIn => ({ id, days, afterId, lagDays, shown });

test("rows chain through after, starting at close", () => {
  const rows = [row("demo", 5), row("plumb", 4, "demo"), row("elec", 4, "demo"), row("dry", 6, "elec"), row("paint", 5, "dry")];
  const p = placeRows(rows);
  assert.deepEqual(p.get("demo"), { start: 1, end: 5 });
  assert.deepEqual(p.get("plumb"), { start: 6, end: 9 });
  assert.deepEqual(p.get("elec"), { start: 6, end: 9 });
  assert.deepEqual(p.get("dry"), { start: 10, end: 15 });
  assert.equal(totalDays(rows, p), 20);
});

test("a dragged bar moves the rows after it", () => {
  const p = placeRows([row("a", 3), row("b", 2, "a", 4), row("c", 1, "b")]);
  assert.deepEqual(p.get("b"), { start: 8, end: 9 });
  assert.deepEqual(p.get("c"), { start: 10, end: 10 });
});

test("a row with no days or hidden takes no time", () => {
  const p = placeRows([row("a", 3), row("b", null, "a"), row("c", 2, "b"), row("d", 5, "c", 0, false), row("e", 1, "d")]);
  assert.deepEqual(p.get("b"), { start: 4, end: 3 });
  assert.deepEqual(p.get("c"), { start: 4, end: 5 });
  assert.deepEqual(p.get("e"), { start: 6, end: 6 });
  assert.equal(totalDays([row("a", 3), row("hidden", 9, null, 0, false)]), 3);
});

test("a loop is cut rather than hanging", () => {
  const p = placeRows([row("a", 2, "b"), row("b", 2, "a")]);
  assert.ok(p.get("a") && p.get("b"));
});

test("after offers every row but itself and those that follow it", () => {
  const rows = [row("a", 1), row("b", 1, "a"), row("c", 1, "b"), row("d", 1)];
  assert.deepEqual(afterChoices(rows, "a"), ["d"]);
  assert.deepEqual(afterChoices(rows, "c"), ["a", "b", "d"]);
  assert.equal(canStartAfter(rows, "a", "c"), false);
  assert.equal(canStartAfter(rows, "a", null), true);
});

test("drags never go before the row followed or under a day", () => {
  assert.equal(movedLag(2, -5), 0);
  assert.equal(movedLag(2, 3), 5);
  assert.equal(resizedDays(3, -7), 1);
  assert.equal(resizedDays(3, 2), 5);
});

test("weeks count from close", () => {
  assert.equal(weekOf(1), 1);
  assert.equal(weekOf(7), 1);
  assert.equal(weekOf(8), 2);
});
