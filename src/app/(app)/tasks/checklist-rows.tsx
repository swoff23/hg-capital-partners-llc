"use client";
import { type ReactNode } from "react";
import { Check, MoreHorizontal, Trash2 } from "lucide-react";
import { Button as AriaButton } from "react-aria-components";
import { AddItemRow, pastedLines } from "@/components/add-item-row";
import { Menu, MenuItem, MenuTrigger } from "@/components/menu";
import { buttonClass, editRowClass, editRowWordsClass } from "@/components/ui";
import { CHECKLIST_ITEM_MAX, NEW_CHECKLIST_MAX } from "@/lib/tasks/limits";
import { cn } from "@/lib/utils";

/**
 * A checklist's rows, shared by the task page (tasks/[id]/checklist.tsx, which saves each change) and New task's
 * Checklist section (tasks/new/new-task-checklist.tsx, which holds the items until Create): the round box, the item's
 * row with its ⋯ and Delete item, and Add item. With a mouse the ⋯ shows on the row; touch has no hover, so it stays.
 */


/**
 * A pasted list as items: one per line, trimmed, blank lines dropped, each held to the item limit. Null when the paste
 * is one line, which the field takes as typing.
 */
export function pastedItems(typed: string, pasted: string): string[] | null {
  return pastedLines(typed, pasted, CHECKLIST_ITEM_MAX, NEW_CHECKLIST_MAX);
}

/** The round box: on an --input edge, filled with ink once ticked (docs/brand-guidelines.md, section 9). */
export const checkBoxClass = (done: boolean) =>
  cn(
    "relative flex size-4.5 shrink-0 items-center justify-center rounded-full border transition-colors",
    done ? "border-primary bg-primary text-primary-foreground" : "border-input text-transparent",
  );

/** The box on New task, where nothing can be ticked yet: the same shape, not a control. */
export function InertBox() {
  return (
    <span aria-hidden="true" className={checkBoxClass(false)}>
      <Check className="size-3" strokeWidth={3} />
    </span>
  );
}

/** A row of editable words: the hover every such row shares (components/ui.tsx `editRowClass`, `editRowWordsClass`). */
const rowHoverClass = editRowClass;

export const itemWordsClass = editRowWordsClass;

/** One item: its box, its words and its ⋯ with Delete item. */
export function ChecklistItemRow({ title, box, onDelete, children }: { title: string; box: ReactNode; onDelete: () => void; children: ReactNode }) {
  return (
    <li className={cn("group/item flex min-h-9 items-center gap-2.5 pointer-coarse:min-h-11", rowHoverClass)}>
      {box}
      <div className="flex min-w-0 flex-1 items-center">{children}</div>
      <MenuTrigger>
        <AriaButton
          aria-label={`${title} actions`}
          className={cn(
            buttonClass({ variant: "ghost", size: "sm", icon: true }),
            // On the row's --muted fill, its own hover and press take --accent, as hover inside a raised layer does.
            "-mr-2 shrink-0 text-muted-foreground not-disabled:hover:bg-accent data-pressed:bg-accent",
            // With a mouse the menu shows on the row; touch has no hover, so it stays.
            "pointer-fine:opacity-0 pointer-fine:focus-visible:opacity-100 pointer-fine:group-hover/item:opacity-100 pointer-fine:data-pressed:opacity-100",
          )}
        >
          <MoreHorizontal aria-hidden="true" strokeWidth={1.5} className="size-4" />
        </AriaButton>
        <Menu sheetTitle="Checklist item">
          <MenuItem variant="destructive" icon={<Trash2 />} onAction={onDelete}>
            Delete item
          </MenuItem>
        </Menu>
      </MenuTrigger>
    </li>
  );
}

/**
 * "Add item", then the row to type in: the shared AddItemRow (components/add-item-row.tsx) with the checklist's box
 * and limits. `startOpen` opens the row at once (New task, where the section always shows it).
 */
export function AddChecklistItem({
  onAdd,
  startOpen = false,
  disabled = false,
}: {
  onAdd: (titles: string[], putBack: (text: string) => void) => void;
  startOpen?: boolean;
  disabled?: boolean;
}) {
  return (
    <AddItemRow
      label="Add item"
      inputLabel="New checklist item"
      mark={<span className="size-4.5 shrink-0 rounded-full border border-dashed border-input" aria-hidden="true" />}
      maxLength={CHECKLIST_ITEM_MAX}
      most={NEW_CHECKLIST_MAX}
      startOpen={startOpen}
      disabled={disabled}
      onAdd={onAdd}
    />
  );
}
