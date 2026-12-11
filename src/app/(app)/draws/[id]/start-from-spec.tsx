"use client";
import { ChevronDown } from "lucide-react";
import { Button as AriaButton } from "react-aria-components";
import { Menu, MenuItem, MenuTrigger } from "@/components/menu";
import { useRun } from "@/components/use-run";
import { Button, buttonClass } from "@/components/ui";
import { shortAddress } from "@/lib/normalize";
import { startFromSpecAction } from "../actions";

/** A spec this rehab can start from: one per property that came from a deal with an estimate. */
export type SpecChoice = { specId: string; address: string };

/**
 * Start from the spec (docs/specs/deal-specs.md, S2), in an empty Budget: one button when there's one spec, a menu of
 * streets when a rehab covers several properties. It fills the budget with a line per category and says how many.
 */
export function StartFromSpec({ rehabId, specs }: { rehabId: string; specs: SpecChoice[] }) {
  const run = useRun();

  function start(specId: string) {
    run.run(() => startFromSpecAction(rehabId, specId), {
      succeeded: (data) => run.toast({ message: `${data.lines} ${data.lines === 1 ? "line" : "lines"} added from the spec`, key: `rehab:${rehabId}:spec` }),
    });
  }

  if (specs.length === 1) {
    return (
      <Button variant="secondary" pending={run.pending} onClick={() => start(specs[0].specId)}>
        Start from the spec
      </Button>
    );
  }
  return (
    <MenuTrigger>
      <AriaButton isDisabled={run.pending} className={buttonClass({ variant: "secondary" })}>
        Start from the spec
        <ChevronDown aria-hidden="true" className="size-4" />
      </AriaButton>
      <Menu placement="bottom">
        {specs.map((s) => (
          <MenuItem key={s.specId} id={s.specId} onAction={() => start(s.specId)}>
            {shortAddress(s.address) || s.address}
          </MenuItem>
        ))}
      </Menu>
    </MenuTrigger>
  );
}
