"use client";
import type { ReactNode } from "react";
import { RailFold } from "@/components/rail-fold";
import { Section } from "@/components/ui";
import { shortAddress } from "@/lib/normalize";
import { findElementId } from "@/lib/find-target";
import { onPropertyFieldRequest, onPropertyFieldReveal, openPropertyField } from "./edit-field-event";
import { MissingTitle, useMissingFields } from "./missing-context";
import { ChangeCodeMenu, PropertyEscrow, PropertyFact, PropertyKeyDate, isBlank } from "./property-fact";

export type EditableLoan = {
  id: string;
  /** The property's address, to name the record in a one-field sheet. */
  address: string;
  /** The property's value; edited under Details, and read with the balance in the fact strip. */
  value: string | null;
  currentLoan: string | null;
  lender: string | null;
  loanServicer: string | null;
  loanNumber: string | null;
  loanType: string | null;
  loanOriginalAmount: string | null;
  loanRate: string | null;
  loanPaymentMonthly: string | null;
  loanEscrow: boolean;
  loanOriginationDate: string | null;
  loanMaturityDate: string | null;
  /** Months as text ("360"); "" is interest only. */
  loanAmortMonths: string | null;
};

/** The terms a loan amortizes over (docs/specs/loan-equity.md section 2); blank is interest only. */
const AMORTIZATION = [180, 240, 300, 360].map((m) => ({ id: String(m), label: `${m / 12} years` }));

/**
 * Loan (forms 4.2, 3.2 A): maturity first, since its reminder only exists
 * once it's set, then the balance, the lender, the rate and the payment,
 * always shown and each changed where it stands. Servicer, loan number, loan
 * type, original amount, escrow and origination fold behind "N more fields",
 * filled or not (docs/specs/property-page.md 2.2). Equity and LTV
 * aren't repeated here: the fact strip over the record shows both (charts
 * question 3). The loan number is a code: one tap copies it, and the
 * section's ⋯ holds "Change loan number".
 */
export function PropertyLoanSection({ loan: p, equity }: { loan: EditableLoan; equity?: ReactNode }) {
  const missing = useMissingFields();
  const context = `Loan · ${shortAddress(p.address) || p.address}`;
  const common = { id: p.id, context };
  const loanNumber = p.loanNumber?.trim();
  return (
    <Section title={<MissingTitle section="loan">Loan</MissingTitle>} actions={loanNumber ? <ChangeCodeMenu title="Loan" field="loanNumber" change="Change loan number" /> : undefined}>
      <RailFold
        missing={missing}
        listen={onPropertyFieldRequest}
        reopen={openPropertyField}
        reveal={onPropertyFieldReveal}
        rows={[
          {
            key: "loanMaturityDate",
            empty: isBlank(p.loanMaturityDate),
            keep: true,
            node: <PropertyKeyDate {...common} field="loanMaturityDate" label="Maturity" date={p.loanMaturityDate} addLabel="Add maturity date" leadDays={60} />,
          },
          {
            key: "currentLoan",
            empty: isBlank(p.currentLoan),
            keep: true,
            node: <PropertyFact {...common} field="currentLoan" label="Balance" kind="money" value={p.currentLoan} empty="Add balance" />,
          },
          {
            key: "lender",
            empty: isBlank(p.lender),
            keep: true,
            node: <PropertyFact {...common} field="lender" anchor={findElementId("lender")} label="Lender" kind="text" value={p.lender} empty="Add lender" />,
          },
          {
            key: "loanServicer",
            empty: isBlank(p.loanServicer),
            fold: true,
            node: <PropertyFact {...common} field="loanServicer" anchor={findElementId("loanServicer")} label="Servicer" kind="text" value={p.loanServicer} empty="Add servicer" />,
          },
          {
            key: "loanNumber",
            empty: isBlank(p.loanNumber),
            fold: true,
            node: (
              <PropertyFact
                {...common}
                field="loanNumber"
                anchor={findElementId("loanNumber")}
                label="Loan #"
                name="Loan number"
                kind="text"
                code="Loan number"
                value={p.loanNumber}
                empty="Add loan number"
              />
            ),
          },
          {
            key: "loanType",
            empty: isBlank(p.loanType),
            fold: true,
            node: <PropertyFact {...common} field="loanType" label="Loan type" kind="text" value={p.loanType} empty="Add loan type" />,
          },
          {
            key: "loanOriginalAmount",
            empty: isBlank(p.loanOriginalAmount),
            fold: true,
            node: (
              <PropertyFact
                {...common}
                field="loanOriginalAmount"
                label="Original loan"
                name="Original amount"
                kind="money"
                value={p.loanOriginalAmount}
                empty="Add original amount"
              />
            ),
          },
          {
            key: "loanAmortMonths",
            empty: false,
            fold: true,
            node: (
              <PropertyFact
                {...common}
                field="loanAmortMonths"
                label="Amortization"
                kind="choice"
                value={p.loanAmortMonths}
                options={AMORTIZATION}
                emptyLabel="Interest only"
              />
            ),
          },
          {
            key: "loanRate",
            empty: isBlank(p.loanRate),
            keep: true,
            node: <PropertyFact {...common} field="loanRate" label="Rate" kind="percent" value={p.loanRate} empty="Add rate" />,
          },
          {
            key: "loanPaymentMonthly",
            empty: isBlank(p.loanPaymentMonthly),
            keep: true,
            node: <PropertyFact {...common} field="loanPaymentMonthly" label="Payment / mo" name="Payment" kind="money" value={p.loanPaymentMonthly} empty="Add payment" />,
          },
          { key: "loanEscrow", empty: false, fold: true, node: <PropertyEscrow id={p.id} escrow={p.loanEscrow} /> },
          {
            key: "loanOriginationDate",
            empty: isBlank(p.loanOriginationDate),
            fold: true,
            node: (
              <PropertyFact
                {...common}
                field="loanOriginationDate"
                label="Originated"
                name="Origination date"
                kind="date"
                value={p.loanOriginationDate}
                empty="Add origination date"
              />
            ),
          },
        ]}
      />
      {equity}
    </Section>
  );
}
