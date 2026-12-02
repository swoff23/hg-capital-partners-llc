"use client";
import { Fragment } from "react";
import { Mail } from "lucide-react";
import { Button as AriaButton } from "react-aria-components";
import { Popover, PopoverTrigger } from "@/components/popover";
import { Button, buttonClass, chromeIconClass } from "@/components/ui";
import { useCopy } from "@/components/use-copy";
import { cn } from "@/lib/utils";

/**
 * Invoice email, beside New invoice (drawing 19, option B, picked Dec 2): the address to forward bills to and a
 * message to paste to contractors, each with its own Copy, in a popover so the page stays as it was and the
 * partner reads the message before copying it. A Mail icon alone on a phone, as Tenants' header does, and New
 * invoice says "New" there, so the header row fits at 320 (the three need 317px of its 288). On a phone the
 * address's Copy sits on the label line, so the address has the box's whole width. The boxes are hairline edges,
 * not a fill: a darker well can't sit in a raised layer in dark (docs/brand-guidelines.md, section 4). The message
 * takes the address row's width (`w-0 min-w-full`), so the popover sizes to its content.
 */
export function InvoiceEmail({ address, message }: { address: string; message: string }) {
  const copy = useCopy();
  const at = address.indexOf("@");
  const [local, domain] = [address.slice(0, at), address.slice(at + 1)];
  // The address, free to break after its @ (a 320 phone), and only then anywhere (`wrap-anywhere`).
  const breakable = (
    <Fragment key="address">
      {local}@<wbr />
      {domain}
    </Fragment>
  );
  const copyAddress = {
    type: "button",
    variant: "ghost",
    size: "sm",
    "aria-label": `Copy ${address}`,
    onClick: () => copy(address, "Address copied"),
  } as const;
  return (
    <PopoverTrigger>
      <AriaButton className={cn(buttonClass({ variant: "secondary" }), "data-pressed:bg-muted max-sm:w-9 max-sm:px-0 pointer-coarse:max-sm:w-11")}>
        <Mail aria-hidden="true" className={chromeIconClass} />
        <span className="max-sm:sr-only">Invoice email</span>
      </AriaButton>
      <Popover aria-label="Invoice email" placement="bottom end" className="max-w-[calc(100vw-1.5rem)] p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-label text-foreground">Invoice email</p>
          {/* A phone's own Copy: beside the address, the box leaves the address 173 to 225 of its 272px. */}
          <Button {...copyAddress} className="-my-2 -mr-2.5 shrink-0 sm:hidden">
            Copy
          </Button>
        </div>
        <div className="mt-2 flex items-center gap-2 rounded-md border border-border py-2 pr-3 pl-3 sm:py-1 sm:pr-1">
          <span className="min-w-0 flex-1 text-body text-foreground wrap-anywhere">{breakable}</span>
          <Button {...copyAddress} className="shrink-0 max-sm:hidden">
            Copy
          </Button>
        </div>
        <p className="mt-4 text-label text-foreground">Message for contractors</p>
        <p className="mt-2 w-0 min-w-full rounded-md border border-border px-3 py-2 text-body text-fg-2 wrap-anywhere select-text">
          {message.split(address).flatMap((part, i) => (i === 0 ? [part] : [breakable, part]))}
        </p>
        <div className="mt-3 flex justify-end">
          <Button type="button" variant="secondary" size="sm" onClick={() => copy(message, "Message copied")}>
            Copy message
          </Button>
        </div>
      </Popover>
    </PopoverTrigger>
  );
}
