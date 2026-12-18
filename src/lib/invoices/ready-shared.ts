/**
 * Ready to invoice's shapes and sizes, safe for the browser: the Send invoice sheet and Your invoices read these,
 * and ready.ts (server only) fills them (docs/specs/contractor-invoices/easier-sending.md).
 */

/** The sheet's list shows this many before "Show 4 more" (drawing 30). */
export const READY_SHOWN = 8;

export interface ReadyJob {
  taskId: string;
  title: string;
  /** "767 Prospect · Upper", or null for a job with no property. */
  place: string | null;
  /** The unit alone, for the sheet's row ("Upper"); dropped at 320. */
  unitLabel: string | null;
  photoUrl: string | null;
}

/** What the Send invoice sheet's "Jobs on this invoice" offers: Ready to invoice, and the rest behind Add another job. */
export interface InvoiceSheetJobs {
  ready: ReadyJob[];
  /** Their other In review or Done jobs, already invoiced, marked No invoice or older: newest first. */
  more: ReadyJob[];
}

/** A link session's sheet: its one job, nothing else to tick. */
export const NO_SHEET_JOBS: InvoiceSheetJobs = { ready: [], more: [] };
