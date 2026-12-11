"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Ellipsis, Link2, Link2Off } from "lucide-react";
import { Button as AriaButton } from "react-aria-components";
import type {
  AssigneeContractor,
  AssigneeUser,
  AssigneeValue,
} from "@/components/assignee-picker";
import { BackLink } from "@/components/back-link";
import { FactStrip } from "@/components/fact-strip";
import { Menu, MenuItem, MenuTrigger } from "@/components/menu";
import { Money } from "@/components/money";
import { SegmentedControl } from "@/components/segmented-control";
import { useCopy } from "@/components/use-copy";
import { useRun } from "@/components/use-run";
import { Button, EmptyState, buttonClass } from "@/components/ui";
import { placeRows, specTotals, totalDays } from "@/lib/specs/figures";
import type { SpecView as Spec } from "@/lib/specs/queries";
import { cn } from "@/lib/utils";
import { ensureSpecAction, setLinkAction } from "./actions";
import { ScopeView } from "./scope";
import { TimelineView } from "./timeline";

export type People = {
  users: AssigneeUser[];
  contractors: AssigneeContractor[];
  recent: AssigneeValue[];
};

type Tab = "scope" | "timeline";

/** "24 days", or the dash with nothing planned. */
export function daysText(n: number): string {
  return n > 0 ? `${n} ${n === 1 ? "day" : "days"}` : "—";
}

/**
 * The spec page's layout (docs/specs/deal-specs.md, S8 and section 6): Back to the deal, "Spec" with Contractor link
 * and ⋯ beside it, the figures (Estimate, Optional, Days), then Scope or Timeline under one switch. A deal with no
 * spec yet shows Add spec. Closed (frozen) reads the same with nothing to change.
 */
export function SpecView({
  dealId,
  street,
  spec,
  people,
  meId,
}: {
  dealId: string;
  street: string;
  spec: Spec | null;
  people: People;
  meId: string;
}) {
  const [tab, setTab] = useState<Tab>("scope");
  const totals = useMemo(() => {
    if (!spec) return null;
    const money = specTotals(
      spec.categories.flatMap((c) => (c.section ? [c.section] : [])),
    );
    const rows = spec.rows.map((r) => ({ ...r }));
    return { ...money, days: totalDays(rows, placeRows(rows)) };
  }, [spec]);

  return (
    <div className="max-w-300 space-y-6">
      <header className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 [grid-template-areas:'nav_more'_'title_title']">
        <div className="flex min-w-0 items-center gap-1.5 [grid-area:nav]">
          <BackLink fallback={`/deals/${dealId}`} label={street} />
          {spec?.frozen && (
            <>
              <span
                aria-hidden="true"
                className="text-meta text-muted-foreground"
              >
                /
              </span>
              <span className="whitespace-nowrap text-meta text-muted-foreground">
                Closed
              </span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2 [grid-area:more]">
          {spec && <LinkControls spec={spec} />}
        </div>
        <h1 className="min-w-0 py-1 text-title font-semibold text-foreground [grid-area:title]">
          Spec
        </h1>
      </header>

      {!spec || !totals ? (
        <NoSpec dealId={dealId} />
      ) : (
        <>
          <FactStrip
            facts={[
              {
                label: "Estimate",
                value: <Money value={totals.estimate} />,
                key: true,
              },
              { label: "Optional", value: <Money value={totals.optional} /> },
              { label: "Days", value: daysText(totals.days) },
            ]}
          />
          <SegmentedControl
            aria-label="Spec view"
            size="md"
            value={tab}
            onChange={setTab}
            options={[
              { key: "scope", label: "Scope" },
              { key: "timeline", label: "Timeline" },
            ]}
          />
          {tab === "scope" ? (
            <ScopeView spec={spec} />
          ) : (
            <TimelineView spec={spec} people={people} meId={meId} />
          )}
        </>
      )}
    </div>
  );
}

function NoSpec({ dealId }: { dealId: string }) {
  const router = useRouter();
  const run = useRun();
  return (
    <EmptyState
      action={
        <Button
          variant="primary"
          pending={run.pending}
          onClick={() =>
            run.run(() => ensureSpecAction(dealId), {
              succeeded: () => router.refresh(),
            })
          }
        >
          Add spec
        </Button>
      }
    >
      No spec yet. A deal needs one before it can move to Closed.
    </EmptyState>
  );
}

/**
 * The contractor link (S5): Contractor link turns it on when it's off and copies it; ⋯ turns it off. The link
 * shows the scope with no prices.
 */
function LinkControls({ spec }: { spec: Spec }) {
  const run = useRun();
  const copy = useCopy();
  const url = (token: string) => `${window.location.origin}/s/${token}`;

  function share() {
    if (spec.linkToken) {
      void copy(
        url(spec.linkToken),
        "Link copied. It shows the scope without prices.",
      );
      return;
    }
    run.run(() => setLinkAction(spec.id, true), {
      succeeded: (data) => {
        if (data.token)
          void copy(
            url(data.token),
            "Link copied. It shows the scope without prices.",
          );
      },
    });
  }

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        pending={run.pending}
        onClick={share}
        aria-label="Contractor link"
        className="max-sm:px-2"
      >
        <Link2 aria-hidden="true" className="size-4" />
        <span className="max-sm:sr-only">Contractor link</span>
      </Button>
      {spec.linkToken && (
        <MenuTrigger>
          <AriaButton
            aria-label="More actions"
            className={cn(
              buttonClass({ variant: "ghost", size: "sm", icon: true }),
              "text-muted-foreground data-pressed:bg-muted",
            )}
          >
            <Ellipsis className="size-4" aria-hidden="true" />
          </AriaButton>
          <Menu>
            <MenuItem
              icon={<Link2Off />}
              onAction={() =>
                run.run(() => setLinkAction(spec.id, false), {
                  done: "Link turned off",
                  key: `spec:${spec.id}:link`,
                  undo: () => setLinkAction(spec.id, true),
                })
              }
            >
              Turn off link
            </MenuItem>
          </Menu>
        </MenuTrigger>
      )}
    </>
  );
}
