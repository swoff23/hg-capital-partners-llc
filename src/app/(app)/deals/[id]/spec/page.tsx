import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { shortAddress } from "@/lib/normalize";
import { getSpecPage } from "@/lib/specs/queries";
import { assigneeOptions } from "@/lib/tasks/assignee-options";
import { SpecView } from "./spec-view";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const page = await getSpecPage((await params).id);
  return {
    title: page
      ? `Spec · ${shortAddress(page.deal.address) || page.deal.address}`
      : "Spec",
  };
}

/**
 * A deal's spec (docs/specs/deal-specs.md, S8): its scope, estimate and timeline, on a page of its own since the
 * deal's sheet is too narrow for 22 categories and a Gantt. Read only once the deal is Closed (S7).
 */
export default async function SpecPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const page = await getSpecPage(id);
  if (!page) notFound();
  const people = page.spec
    ? await assigneeOptions(
        page.spec.rows.flatMap((r) =>
          r.assignee && "contactId" in r.assignee ? [r.assignee.contactId] : [],
        ),
        user.id,
      )
    : null;

  return (
    <SpecView
      dealId={page.deal.id}
      street={shortAddress(page.deal.address) || page.deal.address}
      spec={page.spec}
      people={
        people
          ? {
              users: people.users,
              contractors: people.contractors,
              recent: people.recent,
            }
          : { users: [], contractors: [], recent: [] }
      }
      meId={user.id}
    />
  );
}

export const dynamic = "force-dynamic";
