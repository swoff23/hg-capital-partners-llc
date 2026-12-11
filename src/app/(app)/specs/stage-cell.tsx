"use client";
import { DealStageMenu } from "../deals/[id]/deal-detail";

/** A Specs row's stage: the deal's own stage menu, so a deal passed on moves to Passed from here (Connor, Dec 11). */
export function SpecStageCell({ dealId, status }: { dealId: string; status: string }) {
  return <DealStageMenu id={dealId} status={status} chevron="hover" className="-ml-2.5" />;
}
