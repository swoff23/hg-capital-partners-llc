"use client";
import { useState } from "react";
import { Ellipsis, Trash2, CircleDashed, CircleCheck } from "lucide-react";
import { Button as AriaButton } from "react-aria-components";
import { AddItemRow } from "@/components/add-item-row";
import { FormSheet } from "@/components/form-sheet";
import { InlineField } from "@/components/inline-field";
import { Menu, MenuItem, MenuSeparator, MenuTrigger } from "@/components/menu";
import { Money } from "@/components/money";
import { Switch } from "@/components/switch";
import { useRun } from "@/components/use-run";
import {
  AddRow,
  FormField,
  Input,
  buttonClass,
  editRowClass,
  editRowWordsClass,
  tagClass,
} from "@/components/ui";
import { sectionFigures } from "@/lib/specs/figures";
import type {
  SpecCategoryView,
  SpecLineView,
  SpecView,
} from "@/lib/specs/queries";
import { cn } from "@/lib/utils";
import {
  addCategoryAction,
  addLineAction,
  deleteLineAction,
  patchLineAction,
  restoreLineAction,
  setSectionPriceAction,
} from "./actions";

const priceText = (n: number | null) => (n == null ? "" : String(n));

/**
 * Scope (docs/specs/deal-specs.md S3, S4): every category on the shared list in job order. A filled one shows its
 * work lines and its estimate; an empty one is one dim row, so Pieter can still fill it. Lines and prices edit in
 * place with a mouse and in a one-field sheet on touch (InlineField); optional lines carry their own price and an
 * In switch. Read only once the deal is Closed.
 */
export function ScopeView({ spec }: { spec: SpecView }) {
  const [addingCategory, setAddingCategory] = useState(false);
  const frozen = spec.frozen;
  const shown = frozen
    ? spec.categories.filter(
        (c) => c.section && sectionFigures(c.section).filled,
      )
    : spec.categories;

  return (
    <div>
      {frozen && shown.length === 0 && (
        <p className="py-3 text-meta text-muted-foreground">
          Nothing was specced.
        </p>
      )}
      <ul className="divide-y divide-border border-y border-border">
        {shown.map((c) => (
          <li key={c.id}>
            <CategoryBlock specId={spec.id} category={c} frozen={frozen} />
          </li>
        ))}
      </ul>
      {!frozen && (
        <AddRow onClick={() => setAddingCategory(true)}>Add a category</AddRow>
      )}
      {addingCategory && (
        <AddCategorySheet onClose={() => setAddingCategory(false)} />
      )}
    </div>
  );
}

function CategoryBlock({
  specId,
  category,
  frozen,
}: {
  specId: string;
  category: SpecCategoryView;
  frozen: boolean;
}) {
  const section = category.section;
  const fig = section ? sectionFigures(section) : null;
  const filled = !!fig?.filled;
  // The add row under the lines. An empty category has no lines to sit it under, so its header's Add a line opens it.
  const [adding, setAdding] = useState(false);
  const { run } = useRun();

  /** Adds what was typed (a pasted list adds a line each), unpriced and not optional: the row's price and ⋯ do those. */
  function addLines(texts: string[], putBack: (text: string) => void) {
    run(
      async () => {
        for (const text of texts) {
          const r = await addLineAction(specId, category.id, {
            text,
            price: null,
            optional: false,
          });
          if (!r.ok) return r;
        }
        return { ok: true as const, data: undefined };
      },
      {
        key: `spec:${specId}:add`,
        failed: () => texts.length === 1 && putBack(texts[0]),
      },
    );
  }

  return (
    <div className={filled ? "py-2" : "py-0.5"}>
      <div className="flex min-h-10 items-center justify-between gap-3 pointer-coarse:min-h-12">
        <h3
          className={cn(
            "min-w-0 truncate text-label font-semibold",
            filled ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {category.name}
        </h3>
        <div className="flex shrink-0 items-center gap-1">
          {!filled && !frozen && !adding && (
            <AddLineButton onClick={() => setAdding(true)} />
          )}
          {fig?.linesPriced || frozen ? (
            <span className="px-1 text-body font-medium text-foreground tabular-nums">
              {filled ? <Money value={fig!.estimate} /> : "—"}
            </span>
          ) : (
            <InlineField
              kind="money"
              label={`${category.name} price`}
              context={category.name}
              value={priceText(section?.price ?? null)}
              empty="Add price"
              toastKey={`spec:${specId}:${category.id}:price`}
              onSave={(next) =>
                setSectionPriceAction(specId, category.id, next || null)
              }
            />
          )}
        </div>
      </div>
      {section && section.lines.length > 0 && (
        <ul className="pb-1 pl-3">
          {section.lines.map((l) => (
            <LineRow
              key={l.id}
              line={l}
              category={category.name}
              frozen={frozen}
              specId={specId}
            />
          ))}
        </ul>
      )}
      {!frozen && (filled || adding) && (
        // On the lines' bullet, so a new line is typed where it will show.
        <div className="pl-3">
          <AddItemRow
            label="Add a line"
            inputLabel={`New line in ${category.name}`}
            mark={
              <span aria-hidden="true" className="text-muted-foreground">
                •
              </span>
            }
            maxLength={2000}
            open={adding}
            onOpenChange={setAdding}
            trigger={filled}
            onAdd={addLines}
          />
        </div>
      )}
    </div>
  );
}

function AddLineButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-8 items-center px-1 text-label text-fg-2 transition-colors hover:text-foreground pointer-coarse:min-h-11"
    >
      Add a line
    </button>
  );
}

function LineRow({
  line,
  category,
  frozen,
  specId,
}: {
  line: SpecLineView;
  category: string;
  frozen: boolean;
  specId: string;
}) {
  const run = useRun();
  const key = `spec:${specId}:line:${line.id}`;

  function remove() {
    let snapshot: Parameters<typeof restoreLineAction>[0] | null = null;
    run.run(() => deleteLineAction(line.id), {
      succeeded: (data) => {
        snapshot = data;
      },
      done: "Line deleted",
      key,
      undo: () => restoreLineAction(snapshot!),
    });
  }

  return (
    // Below sm the line's words take their own row and its controls sit under them, right-aligned. One hover fill for
    // the whole row, as a task's checklist has (editRowClass).
    <li
      className={cn(
        "flex min-h-9 flex-wrap items-center gap-x-3 pointer-coarse:min-h-11",
        editRowClass,
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5 max-sm:basis-full sm:flex-1">
        <span aria-hidden="true" className="text-muted-foreground">
          •
        </span>
        <div className="min-w-0 flex-1">
          {frozen ? (
            <span className="block truncate text-body text-foreground">
              {line.text}
            </span>
          ) : (
            <InlineField
              kind="text"
              label="Line"
              context={category}
              value={line.text}
              minLength={1}
              blank="Say what gets done."
              className={editRowWordsClass}
              message={() => "Line saved"}
              toastKey={key}
              onSave={(next) => patchLineAction(line.id, { text: next })}
            />
          )}
        </div>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {line.optional && <span className={tagClass}>Optional</span>}
        {line.optional &&
          (frozen ? (
            <span className="text-meta text-muted-foreground">
              {line.included ? "In" : "Out"}
            </span>
          ) : (
            <Switch
              label="In"
              className="w-auto shrink-0"
              isSelected={line.included}
              onChange={(included) =>
                run.run(() => patchLineAction(line.id, { included }), {
                  done: included
                    ? "Counted in the estimate"
                    : "Out of the estimate",
                  key,
                  undo: () => patchLineAction(line.id, { included: !included }),
                })
              }
            />
          ))}
        <div className="w-24 shrink-0 text-right sm:w-28">
          {frozen ? (
            <span className="text-body text-fg-2 tabular-nums">
              {line.price != null ? <Money value={line.price} /> : ""}
            </span>
          ) : (
            <InlineField
              kind="money"
              label="Line price"
              context={line.text}
              value={priceText(line.price)}
              empty="Add price"
              className={cn(editRowWordsClass, "justify-end")}
              toastKey={`${key}:price`}
              onSave={(next) =>
                patchLineAction(line.id, { price: next || null })
              }
            />
          )}
        </div>
        {!frozen && (
          <MenuTrigger>
            <AriaButton
              aria-label={`More for ${line.text}`}
              className={cn(
                buttonClass({ variant: "ghost", size: "sm", icon: true }),
                "-mr-2 shrink-0 text-muted-foreground not-disabled:hover:bg-accent data-pressed:bg-accent",
              )}
            >
              <Ellipsis className="size-4" aria-hidden="true" />
            </AriaButton>
            <Menu>
              <MenuItem
                icon={line.optional ? <CircleCheck /> : <CircleDashed />}
                onAction={() =>
                  run.run(
                    () =>
                      patchLineAction(line.id, { optional: !line.optional }),
                    {
                      done: line.optional
                        ? "No longer optional"
                        : "Marked optional",
                      key,
                      undo: () =>
                        patchLineAction(line.id, {
                          optional: line.optional,
                          included: line.included,
                        }),
                    },
                  )
                }
              >
                {line.optional ? "Not optional" : "Make optional"}
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                variant="destructive"
                icon={<Trash2 />}
                onAction={remove}
              >
                Delete line
              </MenuItem>
            </Menu>
          </MenuTrigger>
        )}
      </div>
    </li>
  );
}

/** Add a category to the shared list (S3): every spec gets it, at the end. */
function AddCategorySheet({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const run = useRun();

  function submit() {
    if (!name.trim()) {
      setProblem("Name the category.");
      return;
    }
    run.run(() => addCategoryAction(name.trim()), {
      failure: "inline",
      succeeded: onClose,
      done: `${name.trim()} added to every spec`,
      key: "spec:category",
    });
  }

  const error = problem ?? run.fieldErrors?.name;
  return (
    <FormSheet
      title="Add a category"
      isOpen
      onOpenChange={(o) => !o && onClose()}
      onSubmit={submit}
      primary="Add category"
      pending={run.pending}
      values={{ name }}
      discardTitle="Discard the new category?"
      leaveTitle="Leave without adding this category?"
      error={error ? undefined : run.error}
      fieldErrors={error ? { name: error } : {}}
    >
      <FormField label="Name" error={error ?? undefined}>
        {(p) => (
          <Input
            {...p}
            name="name"
            autoComplete="off"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setProblem(null);
              if (run.error) run.reset();
            }}
          />
        )}
      </FormField>
    </FormSheet>
  );
}
