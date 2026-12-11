"use client";
import { useRouter } from "next/navigation";
import { SegmentedControl } from "@/components/segmented-control";
import type { SpecListView } from "@/lib/specs/views";

const LABEL: Record<SpecListView, string> = { specced: "Being specced", bought: "Bought", passed: "Passed", all: "All" };

/**
 * Being specced | Bought | Passed | All on Specs (docs/specs/deal-specs.md, Q10), kept in the URL (`?view=bought`)
 * so Back and a pasted link land on the same list. Only Being specced, the working list, shows a count, and it reads
 * "Open" below sm: four segments with four counts run past the page at 320, as on Invoices.
 */
export function SpecViewSwitch({ view, specced }: { view: SpecListView; specced: number }) {
  const router = useRouter();
  const options = (["specced", "bought", "passed", "all"] as const).map((key) => ({
    key,
    count: key === "specced" ? specced : undefined,
    ariaLabel: key === "specced" ? `${LABEL.specced}, ${specced}` : undefined,
    label:
      key === "specced" ? (
        <>
          <span className="max-sm:hidden">{LABEL.specced}</span>
          <span className="sm:hidden">Open</span>
        </>
      ) : (
        LABEL[key]
      ),
  }));
  return (
    <SegmentedControl
      aria-label="Specs"
      size="md"
      value={view}
      onChange={(next) => router.replace(next === "specced" ? "/specs" : `/specs?view=${next}`, { scroll: false })}
      options={options}
    />
  );
}
