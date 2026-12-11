/** The Specs list's views (docs/specs/deal-specs.md, Q10), by the deal's stage, Being specced first. Pure, for the page and the switch. */
export const SPEC_VIEWS = ["specced", "bought", "passed", "all"] as const;
export type SpecListView = (typeof SPEC_VIEWS)[number];

/** `?view=` as a view; anything else is Being specced. */
export function specListView(raw: unknown): SpecListView {
  return (SPEC_VIEWS as readonly unknown[]).includes(raw) ? (raw as SpecListView) : "specced";
}
