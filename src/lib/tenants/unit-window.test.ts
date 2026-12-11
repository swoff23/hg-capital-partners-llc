import test from "node:test";
import assert from "node:assert/strict";
import { unitWindow } from "./unit-window";

const unit = (n: number, current: number) => Array.from({ length: n }, (_, i) => ({ id: `l${i}`, current: i === current }));
const ids = (r: { shown: readonly { id: string }[] }) => r.shown.map((l) => l.id).join(",");

test("unitWindow: the household after and before, this one between", () => {
  const r = unitWindow(unit(12, 5), false);
  assert.equal(ids(r), "l4,l5,l6");
  assert.equal(r.folds, true);
});

test("unitWindow: at either end, the one neighbor", () => {
  assert.equal(ids(unitWindow(unit(12, 0), false)), "l0,l1");
  assert.equal(ids(unitWindow(unit(12, 11), false)), "l10,l11");
});

test("unitWindow: three or fewer, or Show all, is everyone", () => {
  assert.deepEqual(unitWindow(unit(3, 2), false), { shown: unit(3, 2), folds: false });
  assert.equal(ids(unitWindow(unit(12, 5), true)), unit(12, 5).map((l) => l.id).join(","));
});
