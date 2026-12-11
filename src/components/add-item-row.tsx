"use client";
import { useRef, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";

/**
 * A pasted list as rows: one per line, trimmed, blank lines dropped, each held to `max` characters and the list to
 * `most` rows. Null when the paste is one line, which the field takes as typing.
 */
export function pastedLines(typed: string, pasted: string, max: number, most: number): string[] | null {
  if (!/\r|\n/.test(pasted)) return null;
  return `${typed}${pasted}`
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim().slice(0, max))
    .filter(Boolean)
    .slice(0, most);
}

/**
 * Add a row to a list by typing it in place (a task's checklist, a spec's work lines): the `label` verb, then the row
 * to type in. Enter adds it and keeps focus there for the next, a blur adds what's typed, and Esc empties and closes
 * it. A pasted list adds one row per line. `onAdd` gets the rows and a way to put the words back when they didn't
 * save. `startOpen` opens the row at once (New task, where the section always shows it). `open` and `onOpenChange`
 * let the list open it from elsewhere (a spec's empty category, from its header); `trigger={false}` then hides the
 * verb while it's closed. `mark` sits where the list's rows have theirs (a box, a bullet).
 */
export function AddItemRow({
  label,
  inputLabel,
  onAdd,
  mark,
  maxLength,
  most = 100,
  startOpen = false,
  disabled = false,
  open: openProp,
  onOpenChange,
  trigger = true,
}: {
  label: string;
  inputLabel: string;
  onAdd: (items: string[], putBack: (text: string) => void) => void;
  mark?: ReactNode;
  maxLength: number;
  most?: number;
  startOpen?: boolean;
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: boolean;
}) {
  const [openState, setOpenState] = useState(startOpen);
  const open = openProp ?? openState;
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  // Esc closes the row, and a browser may fire blur as the input goes away,
  // with the typed text still in that render's handler. This keeps that blur from adding it.
  const cancelled = useRef(false);
  // Put the text back if it didn't save, unless something newer was typed since.
  const putBack = (t: string) => setText((cur) => cur || t);

  if (!open) {
    if (!trigger) return null;
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          // A fresh row: the blur after Esc never reaches onBlur in React 19 (the input is already gone), so this flag can be left set.
          cancelled.current = false;
          setOpen(true);
        }}
        className="-ml-1 mt-0.5 inline-flex h-8 items-center gap-1.5 rounded-md px-1 text-label text-fg-2 transition-colors hover:text-foreground disabled:opacity-50 pointer-coarse:h-11"
      >
        <Plus className="size-4" aria-hidden="true" />
        {label}
      </button>
    );
  }

  /** Adds what's typed; Enter keeps focus here for the next one, a blur lets it go. */
  function add(keepFocus: boolean) {
    const t = text.trim();
    if (!t) return;
    setText("");
    onAdd([t], putBack);
    if (keepFocus) input.current?.focus();
  }

  return (
    <div className="mt-0.5 flex min-h-9 items-center gap-2.5 pointer-coarse:min-h-11">
      {mark}
      <input
        ref={input}
        // Opened by a tap it takes focus; open from the start (New task) it waits for one.
        autoFocus={!startOpen}
        aria-label={inputLabel}
        placeholder={label}
        value={text}
        maxLength={maxLength}
        disabled={disabled}
        // Free text, not a login: password managers keep their icon and menu off it.
        autoComplete="off"
        data-1p-ignore
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          const items = pastedLines(text, e.clipboardData.getData("text"), maxLength, most);
          if (!items) return;
          e.preventDefault();
          setText("");
          if (items.length) onAdd(items, () => {});
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") {
            e.preventDefault();
            // Inside a form (New task), Enter here adds the row and never sends the form.
            e.stopPropagation();
            add(true);
          }
          if (e.key === "Escape" && (text || !startOpen)) {
            // One Esc closes one layer: it empties the row first, and only then reaches the sheet.
            e.preventDefault();
            e.stopPropagation();
            cancelled.current = true;
            setText("");
            if (!startOpen) setOpen(false);
          }
        }}
        onBlur={() => {
          if (!cancelled.current && text.trim()) add(false);
          cancelled.current = false;
          if (!startOpen) setOpen(false);
        }}
        className="min-w-0 flex-1 bg-transparent text-body text-foreground outline-none placeholder:text-muted-foreground"
      />
    </div>
  );
}
