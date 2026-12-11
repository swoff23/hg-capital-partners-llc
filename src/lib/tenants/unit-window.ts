/**
 * Which of a unit's households At this unit shows (docs/specs/lease-dates.md section 7): closed, this lease with
 * the household right after and right before it; open, or with two others or fewer, all of them. `folds` says
 * whether Show all is offered. The list is newest first and holds this lease, marked `current`.
 */
export function unitWindow<T extends { current: boolean }>(leases: readonly T[], all: boolean): { shown: readonly T[]; folds: boolean } {
  const folds = leases.length > 3;
  if (all || !folds) return { shown: leases, folds };
  const at = Math.max(0, leases.findIndex((l) => l.current));
  return { shown: leases.slice(Math.max(0, at - 1), at + 2), folds };
}
