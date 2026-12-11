import { Block, LoadingScreen, rowWidth } from "@/components/skeleton";
import { PageHeader, Table, Th } from "@/components/ui";

/**
 * Specs while it loads (docs/specs/performance.md 4.3): the title and the column headers draw at once, with the
 * page's own hiding classes; the switch and 5 rows are --muted blocks.
 */
export default function SpecsLoading() {
  return (
    <LoadingScreen>
      <PageHeader title="Specs" />
      <div className="mb-4 h-8 w-72 max-w-full bg-muted pointer-coarse:h-11" aria-hidden="true" />
      <Table bleed>
        <thead>
          <tr>
            <Th>Address</Th>
            <Th className="max-sm:hidden">Stage</Th>
            <Th numeric className="max-sm:hidden">
              Estimate
            </Th>
            <Th numeric className="max-sm:hidden">
              Days
            </Th>
            <Th className="max-md:hidden">Updated</Th>
          </tr>
        </thead>
        <tbody aria-hidden="true" className="divide-y divide-border">
          {Array.from({ length: 5 }, (_, i) => (
            <tr key={i}>
              <td className="h-12 px-3 py-2">
                <Block text="text-body" className={rowWidth(i, ["w-44", "w-36", "w-52"])} />
              </td>
              <td className="px-3 max-sm:hidden">
                <Block text="text-body" className="w-20" />
              </td>
              <td className="px-3 max-sm:hidden">
                <Block text="text-body" className="ml-auto w-16" />
              </td>
              <td className="px-3 max-sm:hidden">
                <Block text="text-body" className="ml-auto w-6" />
              </td>
              <td className="px-3 max-md:hidden">
                <Block text="text-body" className="w-12" />
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </LoadingScreen>
  );
}
