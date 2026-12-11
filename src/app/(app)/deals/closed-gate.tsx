"use client";
import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useToast } from "@/components/toast";
import { Button } from "@/components/ui";
import { callAction } from "@/lib/action-result";
import { ensureSpecAction, specReadyAction } from "./[id]/spec/actions";

/** The stored word for Closed (lib/config.ts DEAL_STATUSES); lib/deals/property-link.ts is server-only. */
const CLOSED = "CLOSED!";

/**
 * The Closed gate (docs/specs/deal-specs.md, S1 and section 6): picking Closed on a deal without a spec opens "Add
 * a spec first" with Add spec, and the stage stays. Any other pick goes straight through. The stage save refuses
 * on its own too, so a spec emptied in another tab still can't close the deal.
 *
 *   const gate = useClosedGate(id);
 *   gate.guard(to, () => save(to));
 *   return <>{menu}{gate.dialog}</>;
 */
export function useClosedGate(dealId: string): {
  guard: (to: string, go: () => void) => void;
  dialog: ReactNode;
} {
  const router = useRouter();
  const { toast } = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, startBusy] = useTransition();

  function guard(to: string, go: () => void) {
    if (to !== CLOSED) return go();
    startBusy(async () => {
      const res = await callAction(() => specReadyAction(dealId));
      if (!res.ok) {
        toast({ message: res.error });
        return;
      }
      if (res.data.ready) go();
      else setAsking(true);
    });
  }

  function addSpec() {
    startBusy(async () => {
      const res = await callAction(() => ensureSpecAction(dealId));
      if (!res.ok) {
        toast({ message: res.error });
        return;
      }
      router.push(`/deals/${dealId}/spec`);
    });
  }

  const dialog = asking ? (
    <ConfirmDialog
      title="Add a spec first"
      body="A deal needs a spec before it moves to Closed."
      busy={busy}
      onClose={() => setAsking(false)}
      actions={
        <Button variant="primary" pending={busy} onClick={addSpec}>
          Add spec
        </Button>
      }
    />
  ) : null;

  return { guard, dialog };
}
