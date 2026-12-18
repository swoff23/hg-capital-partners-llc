"use client";
import { useToast } from "@/components/toast";
import { callAction } from "@/lib/action-result";
import { noInvoiceAction, undoNoInvoiceAction } from "../jobs/[id]/invoice-actions";

/**
 * No invoice for this job (docs/specs/contractor-invoices/easier-sending.md): one tap, no question, and a toast with
 * Undo. The Send for review thank-you and Ready to invoice both use it. Resolves true once the mark is saved, so the
 * caller can take the job off its list; a refusal is the toast instead.
 */
export function useNoInvoice(onUndone?: (taskId: string) => void): (job: { taskId: string; title: string }) => Promise<boolean> {
  const { toast } = useToast();
  return async (job) => {
    const res = await callAction(() => noInvoiceAction(job.taskId));
    if (!res.ok) {
      toast({ message: res.error });
      return false;
    }
    toast({
      message: `Marked no invoice for ${job.title}.`,
      phoneMessage: "Marked no invoice.",
      action: {
        label: "Undo",
        onAction: async () => {
          const undo = await callAction(() => undoNoInvoiceAction(job.taskId));
          if (!undo.ok) toast({ message: undo.error });
          else onUndone?.(job.taskId);
        },
      },
    });
    return true;
  };
}
