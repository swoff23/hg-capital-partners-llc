import { INVOICE_INBOX } from "./fields";

/** Where invoices are received when no sending domain is set: the domain Resend receives for (4.3). */
export const DEFAULT_INVOICE_DOMAIN = "mail.hgcapitalpartners.com";

/**
 * The address a contractor can email an invoice to (docs/contractor-invoices-plan.md, 4.3, 6 item 6): the invoice
 * inbox on the sending domain, as a job email's reply address is (email/inbound.ts replyAddress), so it follows
 * whichever domain Resend receives for. `from` is EMAIL_FROM, "HG Capital <jobs@mail.hgcapitalpartners.com>" or a
 * bare address; with none, the production domain.
 */
export function invoiceAddress(from: string | null | undefined): string {
  const address = /<([^>]+)>/.exec(from ?? "")?.[1] ?? from ?? "";
  const domain = address.split("@")[1]?.trim().toLowerCase();
  return `${INVOICE_INBOX}@${domain || DEFAULT_INVOICE_DOMAIN}`;
}

/**
 * The message a partner pastes to contractors from the Invoices page's Invoice email (drawing 19, option B, picked
 * Dec 2): where to send invoices, in what form, and one per email, since a forward with three bills makes one
 * invoice (inbound.ts). Signed with the partner's first name, or "Thanks" alone without one.
 */
export function invoiceEmailMessage(address: string, first: string): string {
  const thanks = first.trim() ? `Thanks, ${first.trim()}` : "Thanks";
  return `Hi, please email your invoices for HG Capital to ${address}. Attach the bill as a PDF or photo, put the property address in the email, and send one invoice per email. ${thanks}`;
}
