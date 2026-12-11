"use client";
import { useOptimistic } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { InlineField, type InlineFieldProps } from "@/components/inline-field";
import { Money } from "@/components/money";
import { RailFact } from "@/components/rail";
import { StatusMenu } from "@/components/status-menu";
import { buttonClass, chromeIconClass, textLinkClass } from "@/components/ui";
import { useRun } from "@/components/use-run";
import { DEAL_FIELD_LABEL, DEAL_PASS_REASONS, dealStageLabel } from "@/lib/config";
import { dealPriceProblem, dealUnitsProblem } from "@/lib/deals/field-rules";
import { withStageConflictLine } from "@/lib/deals/save-conflict";
import { cn } from "@/lib/utils";
import { saveDealFields } from "../actions";
import { useClosedGate } from "../closed-gate";
import { ensureSpecAction } from "./spec/actions";

/**
 * The deal's editing pieces (forms 4.3), in its sheet (deal-sheet.tsx; there
 * is no deal page): the address as the sheet's heading, the facts of its
 * Details column, the stage, the pass reason. Each is an `InlineField` saved
 * through `saveDealFields` with the text it loaded, so a partner's newer
 * change to that field refuses the save and says who made it and when, where
 * before a stale page silently wrote over it. A refused save comes back with
 * the page as stored (the service refreshes it), so every field and the
 * stage show the current value.
 */

/** The sheet's heading, with the address field's suggestions and its duplicate line. */
export function DealAddress({ id, value }: { id: string; value: string }) {
  return (
    <InlineField
      kind="heading"
      label={DEAL_FIELD_LABEL.address}
      field="address"
      context="Deal address"
      value={value}
      minLength={4}
      blank="Enter the address."
      tooShort="Enter the full address, like 123 Main St."
      address={{ kind: "deal", excludeId: id }}
      onSave={(address, expected) => saveDealFields(id, { address }, { address: expected })}
    />
  );
}

type FactProps = Omit<InlineFieldProps, "label" | "onSave" | "field" | "value"> & {
  id: string;
  /** The deal column the patch carries: "theirPriceRaw". */
  field: "theirPriceRaw" | "ourPriceRaw" | "sourceUrl" | "passReason";
  label: string;
  value: string | null;
};

/** One text or price fact in the deal's rail. */
export function DealFact({ id, field, label, value, ...rest }: FactProps) {
  return (
    <RailFact label={label}>
      <InlineField
        {...rest}
        label={label}
        field={field}
        context={rest.context ?? `Deal · ${label}`}
        value={value ?? ""}
        onSave={(next, expected) => saveDealFields(id, { [field]: next === "" ? null : next }, { [field]: expected })}
      />
    </RailFact>
  );
}

/** The asking price and the target offer: money that may be text ("low 400s"), kept as typed. */
export function DealPrice({ id, which, raw }: { id: string; which: "their" | "our"; raw: string | null }) {
  const asking = which === "their";
  const label = asking ? DEAL_FIELD_LABEL.theirPrice : DEAL_FIELD_LABEL.ourPrice;
  return (
    <DealFact
      id={id}
      field={asking ? "theirPriceRaw" : "ourPriceRaw"}
      label={label}
      kind="money"
      allowText
      value={raw}
      empty={asking ? "Add asking price" : "Add target offer"}
      // The server's rule, before anything is sent: zero or more, under $10 billion.
      check={dealPriceProblem}
    />
  );
}

/** Units: a whole number from 1 to 10,000, or nothing. */
export function DealUnits({ id, value }: { id: string; value: number | null }) {
  return (
    <RailFact label={DEAL_FIELD_LABEL.units}>
      <InlineField
        kind="integer"
        label={DEAL_FIELD_LABEL.units}
        field="units"
        context="Deal · Units"
        value={value == null ? "" : String(value)}
        empty="Add units"
        // 1 to 10,000, the rule New deal and the server keep too, said before anything is sent.
        check={dealUnitsProblem}
        onSave={(next, expected) => saveDealFields(id, { units: next === "" ? null : Number(next.replace(/,/g, "")) }, { units: expected })}
      />
    </RailFact>
  );
}

/** The listing link: checked on blur, with a button that opens it. */
export function DealListingLink({ id, value }: { id: string; value: string | null }) {
  return (
    <DealFact
      id={id}
      field="sourceUrl"
      label={DEAL_FIELD_LABEL.sourceUrl}
      kind="url"
      value={value}
      empty="Add listing link"
      trailing={
        value ? (
          <a
            href={value}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open the listing"
            title={`Open ${value}`}
            className={cn(buttonClass({ variant: "ghost", size: "sm", icon: true }), "text-muted-foreground")}
          >
            <ExternalLink aria-hidden="true" className={chromeIconClass} />
          </a>
        ) : undefined
      }
    />
  );
}

/** The pass reason, from the twelve reasons, with a named "No reason". Shown by the page only at Pass. */
export function DealPassReason({ id, value }: { id: string; value: string | null }) {
  const options = [...new Set([value, ...DEAL_PASS_REASONS].filter((r): r is string => !!r))].map((r) => ({ id: r, label: r }));
  return (
    <DealFact
      id={id}
      field="passReason"
      label={DEAL_FIELD_LABEL.passReason}
      kind="choice"
      value={value}
      empty="Pick a reason"
      options={options}
      emptyLabel="No reason"
      emptyText="No reason matches."
    />
  );
}

/**
 * The stage, as the menu every stage uses: its ring, its word and a chevron.
 * A pick shows at once and toasts with Undo; a refusal (someone moved it
 * first) says who, when and what the stage is now in the toast, and the menu
 * shows that stage, which the refused save's answer brings back. Closed asks
 * for a spec first (useClosedGate). The deal sheet's Stage row and the Specs
 * list's rows both use it.
 */
export function DealStageMenu({ id, status, className, chevron }: { id: string; status: string; className?: string; chevron?: "always" | "hover" }) {
  const { run } = useRun();
  const [shown, setShown] = useOptimistic(status);
  const gate = useClosedGate(id);

  function change(to: string) {
    if (to === status) return;
    gate.guard(to, () => save(to));
  }

  function save(to: string) {
    run(() => saveDealFields(id, { status: to }, { status }).then((r) => withStageConflictLine(r)), {
      before: () => setShown(to),
      done: `${DEAL_FIELD_LABEL.status} set to ${dealStageLabel(to)}`,
      key: `deal:${id}:stage`,
      undo: () => saveDealFields(id, { status }, { status: to }).then((r) => withStageConflictLine(r)),
    });
  }

  return (
    <>
      <StatusMenu kind="stage" value={shown} onChange={change} chevron={chevron} className={className} />
      {gate.dialog}
    </>
  );
}

export function DealStageRow({ id, status }: { id: string; status: string }) {
  return (
    <RailFact label={DEAL_FIELD_LABEL.status}>
      {/* Pulled out by the ghost button's 10px padding, so the ring lines up with the values under it. */}
      <DealStageMenu id={id} status={status} className="-ml-2.5" />
    </RailFact>
  );
}

/**
 * The deal's Spec row (docs/specs/deal-specs.md, section 6): the estimate and days with Open, or Add spec, which
 * makes the spec and opens its page.
 */
export function DealSpecRow({ id, spec }: { id: string; spec: { estimate: number; days: number } | null }) {
  const router = useRouter();
  const { run } = useRun();
  const href = `/deals/${id}/spec`;

  function add() {
    run(() => ensureSpecAction(id), { succeeded: () => router.push(href) });
  }

  return (
    <RailFact label="Spec" empty="Add spec" onAdd={spec ? undefined : add}>
      {/* The figures are the link: "Open" beside them wrapped to a second line in the sheet's narrow rail. */}
      {spec && (
        <Link href={href} className={cn(textLinkClass, "whitespace-nowrap")}>
          <Money value={spec.estimate} />
          {spec.days > 0 && ` · ${spec.days} ${spec.days === 1 ? "day" : "days"}`}
        </Link>
      )}
    </RailFact>
  );
}
