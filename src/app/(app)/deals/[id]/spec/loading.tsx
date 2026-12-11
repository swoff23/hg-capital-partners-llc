import { FactStrip } from "@/components/fact-strip";
import { Block, LoadingScreen, rowWidth } from "@/components/skeleton";

/**
 * A deal's spec while it loads (docs/specs/performance.md 4.3), on SpecView's layout (./spec-view.tsx): the heading,
 * the figures' labels and the switch draw at once; the street, the figures and the categories are --muted blocks.
 */
export default function SpecLoading() {
  return (
    <LoadingScreen className="max-w-300 space-y-6">
      <header className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 [grid-template-areas:'nav_more'_'title_title']">
        <div className="flex min-h-5 min-w-0 items-center [grid-area:nav] pointer-coarse:min-h-11">
          <Block text="text-meta" className="w-40" />
        </div>
        <div className="size-8 [grid-area:more]" />
        <h1 className="min-w-0 py-1 text-title font-semibold text-foreground [grid-area:title]">
          Spec
        </h1>
      </header>
      <FactStrip
        facts={["Estimate", "Optional", "Days"].map((label) => ({
          label,
          value: <Block inline className="h-5 w-24 max-w-full" />,
        }))}
      />
      <Block className="h-8 w-40 pointer-coarse:h-10" />
      <ul aria-hidden="true" className="border-t border-border">
        {Array.from({ length: 8 }, (_, i) => (
          <li
            key={i}
            className="flex min-h-11 items-center border-b border-border py-2"
          >
            <Block
              text="text-label"
              className={rowWidth(i, ["w-28", "w-36", "w-24"])}
            />
          </li>
        ))}
      </ul>
    </LoadingScreen>
  );
}
