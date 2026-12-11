import Link from "next/link";
import { Money } from "@/components/money";
import { Section, buttonClass } from "@/components/ui";
import { specSummaryForProperty } from "@/lib/specs/queries";

/**
 * The property's Spec section (docs/specs/deal-specs.md, section 6, Frozen): the spec of the deal it came from, as
 * its estimate and days with Open spec. It follows the Rehab section, which shows nothing without one, so it sits
 * after Rehab while one is open and after Tasks otherwise. A property with no spec shows nothing.
 */
export async function PropertySpecSection({ propertyId }: { propertyId: string }) {
  const spec = await specSummaryForProperty(propertyId);
  if (!spec) return null;
  return (
    <Section
      title="Spec"
      actions={
        <Link href={`/deals/${spec.dealId}/spec`} className={buttonClass({ variant: "secondary", size: "sm" })}>
          Open spec
        </Link>
      }
    >
      <p className="text-body text-foreground">
        <Money value={spec.estimate} />
        {spec.days > 0 && ` · ${spec.days} ${spec.days === 1 ? "day" : "days"}`}
      </p>
    </Section>
  );
}
