"use client";
import { useMemo, useRef, useState } from "react";
import { useMove } from "react-aria";
import {
  AssigneePicker,
  type AssigneeValue,
} from "@/components/assignee-picker";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DatePicker } from "@/components/due-date-picker";
import { FormSheet } from "@/components/form-sheet";
import { InlineField } from "@/components/inline-field";
import { NumberInput, numberProblem } from "@/components/number-input";
import { Select } from "@/components/select";
import { useRun } from "@/components/use-run";
import { AddRow, Button, FormField, Input } from "@/components/ui";
import { fmtDay, type Ymd } from "@/lib/dates";
import {
  afterChoices,
  movedLag,
  placeRows,
  resizedDays,
  totalDays,
  weekOf,
  type Placed,
} from "@/lib/specs/figures";
import type { SpecRowView, SpecView } from "@/lib/specs/queries";
import { cn } from "@/lib/utils";
import {
  addRowAction,
  deleteRowAction,
  patchRowAction,
  setCloseOnAction,
} from "./actions";
import { daysText, type People } from "./spec-view";

/** One day's width on the Gantt, in px: four weeks fill a laptop's box. */
const DAY = 20;
/** Every row's height in the table and on the Gantt, so a row and its bar line up exactly. */
const ROW = "h-11";
/** The rows table's columns: Row, Who, Days, Starts after. */
const COLS = "grid grid-cols-[minmax(0,1fr)_8.5rem_4.5rem_9rem] items-center";

type Override = { lagDays?: number; days?: number };

/** "Mar 3", day 1 being the close date. */
function dateOf(closeOn: Ymd, day: number): string {
  const d = new Date(`${closeOn}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + day - 1);
  return fmtDay(d.toISOString().slice(0, 10), { year: "auto" });
}

/** "Week 2", or the week's first date once there's a close date. */
function weekLabel(week: number, closeOn: Ymd | null): string {
  return closeOn ? dateOf(closeOn, (week - 1) * 7 + 1) : `Week ${week}`;
}

/** Where a row sits, for a phone's list line and a bar's name: "Week 2, 4 days", or "Mar 10, 4 days". */
function whenText(p: Placed, days: number | null, closeOn: Ymd | null): string {
  if (days == null) return "No days yet";
  return `${closeOn ? dateOf(closeOn, p.start) : `Week ${weekOf(p.start)}`}, ${daysText(days)}`;
}

/**
 * Timeline (docs/specs/deal-specs.md S6, S9): a row per filled category plus the rows Pieter adds, each with who,
 * days and the row it starts after; the Gantt lays itself out from them. From sm the rows table sits beside the
 * Gantt (stacked under lg) and bars drag: moving one sets the days it waits, dragging its end sets its days. On a
 * phone the rows are a list, each opening a sheet, with the Gantt read only above it.
 */
export function TimelineView({
  spec,
  people,
  meId,
}: {
  spec: SpecView;
  people: People;
  meId: string;
}) {
  const [overrides, setOverrides] = useState<Record<string, Override>>({});
  const [editing, setEditing] = useState<SpecRowView | null>(null);
  const [adding, setAdding] = useState(false);
  const frozen = spec.frozen;
  const closeRun = useRun();

  const rows = useMemo(
    () =>
      spec.rows
        .filter((r) => r.shown)
        .map((r) => ({ ...r, ...overrides[r.id] })),
    [spec.rows, overrides],
  );
  const placed = useMemo(
    () => placeRows(spec.rows.map((r) => ({ ...r, ...overrides[r.id] }))),
    [spec.rows, overrides],
  );
  const total = totalDays(rows, placed);
  const saved = useMemo(
    () =>
      new Map(
        spec.rows.map((r) => [r.id, { lagDays: r.lagDays, days: r.days }]),
      ),
    [spec.rows],
  );
  const span = Math.max(28, Math.ceil((total + 7) / 7) * 7);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <span className="text-label text-fg-2">Close date</span>
        <DatePicker
          value={spec.closeOn}
          label="Close date"
          placeholder="Not set"
          isDisabled={frozen}
          onChange={(v) =>
            closeRun.run(() => setCloseOnAction(spec.id, v), {
              done: v
                ? `Close date set to ${fmtDay(v, { year: "auto" })}`
                : "Close date cleared",
              key: `spec:${spec.id}:close`,
            })
          }
        />
      </div>

      {rows.length === 0 ? (
        <p className="py-3 text-meta text-muted-foreground">
          Price a category in Scope and it shows here.
        </p>
      ) : (
        <>
          {/* Phone: the Gantt to look at, then a list that opens each row. */}
          <div className="space-y-3 sm:hidden">
            <Gantt
              rows={rows}
              placed={placed}
              span={span}
              closeOn={spec.closeOn}
            />
            <ul className="divide-y divide-border border-y border-border">
              {rows.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    disabled={frozen}
                    aria-haspopup="dialog"
                    onClick={() => setEditing(r)}
                    className="flex min-h-12 w-full min-w-0 flex-col justify-center py-2 text-left"
                  >
                    <span className="truncate text-body text-foreground">
                      {r.name}
                    </span>
                    <span className="truncate text-meta text-muted-foreground">
                      {[
                        r.who,
                        whenText(placed.get(r.id)!, r.days, spec.closeOn),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* sm and up: the rows table beside the Gantt from lg, stacked above it until then. */}
          <div className="grid gap-4 max-sm:hidden lg:grid-cols-[minmax(0,34rem)_minmax(0,1fr)] lg:gap-0">
            <RowsTable
              spec={spec}
              rows={rows}
              people={people}
              meId={meId}
              onOpen={setEditing}
            />
            <Gantt
              rows={rows}
              placed={placed}
              span={span}
              closeOn={spec.closeOn}
              header
              editable={!frozen}
              saved={saved}
              onPreview={(id, o) =>
                setOverrides((all) => ({ ...all, [id]: { ...all[id], ...o } }))
              }
              onSettled={(id) =>
                setOverrides((all) => {
                  const next = { ...all };
                  delete next[id];
                  return next;
                })
              }
            />
          </div>
        </>
      )}

      {!frozen && <AddRow onClick={() => setAdding(true)}>Add a row</AddRow>}
      {editing && (
        <RowSheet
          key={editing.id}
          spec={spec}
          row={editing}
          people={people}
          meId={meId}
          onClose={() => setEditing(null)}
        />
      )}
      {adding && (
        <AddRowSheet specId={spec.id} onClose={() => setAdding(false)} />
      )}
    </div>
  );
}

/** The rows' choices for Starts after: Close, then every row it can follow without a loop. */
function afterItems(spec: SpecView, row: SpecRowView) {
  const ok = new Set(afterChoices(spec.rows, row.id));
  return spec.rows
    .filter((r) => r.shown && ok.has(r.id))
    .map((r) => ({ id: r.id, label: r.name }));
}

function RowsTable({
  spec,
  rows,
  people,
  meId,
  onOpen,
}: {
  spec: SpecView;
  rows: SpecRowView[];
  people: People;
  meId: string;
  /** An added row's name opens its sheet, where it's renamed or deleted. */
  onOpen: (row: SpecRowView) => void;
}) {
  const frozen = spec.frozen;
  return (
    <div
      role="table"
      aria-label="Rows"
      className="min-w-0 border-t border-border"
    >
      <div
        role="row"
        className={cn(
          ROW,
          COLS,
          "border-b border-border text-meta font-medium text-fg-2",
        )}
      >
        <span role="columnheader" className="px-2">
          Row
        </span>
        <span role="columnheader" className="px-2">
          Who
        </span>
        <span role="columnheader" className="px-2 text-right">
          Days
        </span>
        <span role="columnheader" className="px-2">
          Starts after
        </span>
      </div>
      {rows.map((r) => (
        <div
          role="row"
          key={r.id}
          className={cn(ROW, COLS, "border-b border-border")}
        >
          <div role="cell" className="min-w-0 px-2">
            {r.extra && !frozen ? (
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => onOpen(r)}
                className="block w-full min-w-0 truncate rounded-sm text-left text-body text-foreground underline-offset-3 hover:underline"
              >
                {r.name}
              </button>
            ) : (
              <span className="block truncate text-body text-foreground">
                {r.name}
              </span>
            )}
          </div>
          <div role="cell" className="min-w-0 px-2">
            <WhoPicker
              row={r}
              people={people}
              meId={meId}
              isDisabled={frozen}
            />
          </div>
          <div role="cell" className="min-w-0 px-2 text-right">
            {frozen ? (
              <span className="text-body tabular-nums text-foreground">
                {r.days ?? "—"}
              </span>
            ) : (
              <InlineField
                kind="integer"
                label="Days"
                context={r.name}
                value={r.days == null ? "" : String(r.days)}
                empty="Add"
                check={(t) => (t && Number(t) < 1 ? "Enter 1 or more." : null)}
                message={(next) =>
                  next
                    ? `${r.name} set to ${daysText(Number(next))}`
                    : `${r.name} days cleared`
                }
                toastKey={`spec:row:${r.id}:days`}
                onSave={(next) =>
                  patchRowAction(r.id, { days: next ? Number(next) : null })
                }
              />
            )}
          </div>
          <div role="cell" className="min-w-0 px-2">
            <AfterSelect spec={spec} row={r} />
          </div>
        </div>
      ))}
    </div>
  );
}

function WhoPicker({
  row,
  people,
  meId,
  isDisabled,
}: {
  row: SpecRowView;
  people: People;
  meId: string;
  isDisabled?: boolean;
}) {
  const run = useRun();
  return (
    <AssigneePicker
      label="Who"
      subject={row.name}
      placeholder="Nobody yet"
      value={row.assignee}
      users={people.users}
      contractors={people.contractors}
      recent={people.recent}
      meId={meId}
      isDisabled={isDisabled}
      onChange={(assignee) =>
        run.run(() => patchRowAction(row.id, { assignee }), {
          done: "Who updated",
          key: `spec:row:${row.id}:who`,
          undo: () => patchRowAction(row.id, { assignee: row.assignee }),
        })
      }
    />
  );
}

function AfterSelect({ spec, row }: { spec: SpecView; row: SpecRowView }) {
  const run = useRun();
  return (
    <Select
      aria-label={`${row.name} starts after`}
      size="sm"
      emptyLabel="Close"
      items={afterItems(spec, row)}
      value={row.afterId}
      isDisabled={spec.frozen}
      onChange={(v) => {
        const afterId = v;
        if (afterId === row.afterId) return;
        run.run(() => patchRowAction(row.id, { afterId }), {
          done: "Start moved",
          key: `spec:row:${row.id}:after`,
          undo: () =>
            patchRowAction(row.id, {
              afterId: row.afterId,
              lagDays: row.lagDays,
            }),
        });
      }}
    />
  );
}

/**
 * The Gantt (S6; invented, said so in the spec's reuse check): a bar per row on a day grid, weeks marked along
 * the top. With `editable`, a bar drags along the days (its wait after the row it follows) and its right edge
 * drags its days; Left and Right move a focused bar a day, Shift with them changes its days.
 */
function Gantt({
  rows,
  placed,
  span,
  closeOn,
  header = false,
  editable = false,
  saved,
  onPreview,
  onSettled,
}: {
  rows: SpecRowView[];
  placed: Map<string, Placed>;
  span: number;
  closeOn: Ymd | null;
  header?: boolean;
  editable?: boolean;
  /** What each row holds on the server, before a drag's preview: a drag saves only a real change, and Undo puts this back. */
  saved?: Map<string, { lagDays: number; days: number | null }>;
  onPreview?: (id: string, o: Override) => void;
  onSettled?: (id: string) => void;
}) {
  const weeks = Math.ceil(span / 7);
  const width = span * DAY;
  return (
    <div
      className="overflow-x-auto rounded-md border border-border lg:rounded-l-none lg:border-l-0"
      role="group"
      aria-label="Gantt"
    >
      <div className="relative" style={{ width, minWidth: "100%" }}>
        {header && (
          <div className={cn(ROW, "flex border-b border-border")}>
            {Array.from({ length: weeks }, (_, i) => (
              <div
                key={i}
                className="flex shrink-0 items-center border-l border-border px-2 text-meta whitespace-nowrap text-muted-foreground first:border-l-0"
                style={{ width: 7 * DAY }}
              >
                {weekLabel(i + 1, closeOn)}
              </div>
            ))}
          </div>
        )}
        {!header && (
          <div className="flex h-7 border-b border-border">
            {Array.from({ length: weeks }, (_, i) => (
              <div
                key={i}
                className="flex shrink-0 items-center border-l border-border px-1.5 text-micro whitespace-nowrap text-muted-foreground first:border-l-0"
                style={{ width: 7 * DAY }}
              >
                {weekLabel(i + 1, closeOn)}
              </div>
            ))}
          </div>
        )}
        <div className="relative">
          {/* Week rules behind the bars. */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex"
          >
            {Array.from({ length: weeks }, (_, i) => (
              <div
                key={i}
                className="shrink-0 border-l border-border first:border-l-0"
                style={{ width: 7 * DAY }}
              />
            ))}
          </div>
          {rows.map((r) => (
            <div
              key={r.id}
              className={cn(
                header ? cn(ROW, "border-b border-border") : "h-7",
                "relative",
              )}
            >
              {r.days != null && (
                <Bar
                  row={r}
                  saved={saved?.get(r.id) ?? r}
                  place={placed.get(r.id)!}
                  closeOn={closeOn}
                  editable={editable}
                  compact={!header}
                  onPreview={(o) => onPreview?.(r.id, o)}
                  onSettled={() => onSettled?.(r.id)}
                />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Bar({
  row,
  saved,
  place,
  closeOn,
  editable,
  compact,
  onPreview,
  onSettled,
}: {
  row: SpecRowView;
  saved: { lagDays: number; days: number | null };
  place: Placed;
  closeOn: Ymd | null;
  editable: boolean;
  compact: boolean;
  onPreview: (o: Override) => void;
  onSettled: () => void;
}) {
  const run = useRun();
  // What the drag started from and how far it has gone, in px; a bar commits whole days when it's let go.
  const drag = useRef<{
    lag: number;
    days: number;
    px: number;
    resize: boolean;
  } | null>(null);
  const days = row.days ?? 1;

  function commit(next: Override) {
    if (
      (next.lagDays ?? saved.lagDays) === saved.lagDays &&
      (next.days ?? saved.days) === saved.days
    ) {
      onSettled();
      return;
    }
    onPreview(next);
    run.run(() => patchRowAction(row.id, next), {
      done:
        next.days !== undefined
          ? `${row.name} set to ${daysText(next.days)}`
          : `${row.name} moved`,
      key: `spec:row:${row.id}:bar`,
      undo: () =>
        patchRowAction(row.id, { lagDays: saved.lagDays, days: saved.days }),
      succeeded: onSettled,
      failed: onSettled,
    });
  }

  function start(resize: boolean) {
    drag.current = { lag: row.lagDays, days, px: 0, resize };
  }

  function move(e: { pointerType: string; deltaX: number; shiftKey: boolean }) {
    const d = drag.current;
    if (!d) return;
    if (e.pointerType === "keyboard") {
      if (!e.deltaX) return;
      const step = Math.sign(e.deltaX);
      if (e.shiftKey || d.resize) d.days = resizedDays(d.days, step);
      else d.lag = movedLag(d.lag, step);
      onPreview({ lagDays: d.lag, days: d.days });
      return;
    }
    d.px += e.deltaX;
    const by = Math.round(d.px / DAY);
    onPreview(
      d.resize
        ? { days: resizedDays(d.days, by) }
        : { lagDays: movedLag(d.lag, by) },
    );
  }

  function end() {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const by = Math.round(d.px / DAY);
    if (d.px)
      commit(
        d.resize
          ? { days: resizedDays(d.days, by) }
          : { lagDays: movedLag(d.lag, by) },
      );
    else commit({ lagDays: d.lag, days: d.days });
  }

  const { moveProps } = useMove({
    onMoveStart: () => start(false),
    onMove: move,
    onMoveEnd: end,
  });
  const { moveProps: endProps } = useMove({
    onMoveStart: () => start(true),
    onMove: move,
    onMoveEnd: end,
  });
  const left = (place.start - 1) * DAY;
  const width = Math.max(DAY, (place.end - place.start + 1) * DAY);
  const name = `${row.name}, ${whenText(place, row.days, closeOn)}`;

  return (
    <div
      className={cn(
        "absolute top-1/2 -translate-y-1/2 rounded-sm bg-chart-1",
        compact ? "h-3" : "h-6",
      )}
      style={{ left, width }}
      title={compact ? name : undefined}
    >
      {editable ? (
        <>
          <div
            {...moveProps}
            role="slider"
            tabIndex={0}
            aria-label={row.name}
            aria-valuetext={name}
            aria-valuenow={place.start}
            aria-valuemin={1}
            aria-keyshortcuts="ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight"
            className="absolute inset-0 cursor-grab touch-none rounded-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:cursor-grabbing"
          />
          <div
            {...endProps}
            aria-hidden="true"
            className="absolute inset-y-0 -right-1 w-3 cursor-ew-resize touch-none"
          />
        </>
      ) : null}
    </div>
  );
}

type RowForm = {
  label: string;
  assignee: AssigneeValue;
  days: string;
  afterId: string | null;
};

/** A row on a phone: who, days and what it starts after; an added row also its name and Delete. */
function RowSheet({
  spec,
  row,
  people,
  meId,
  onClose,
}: {
  spec: SpecView;
  row: SpecRowView;
  people: People;
  meId: string;
  onClose: () => void;
}) {
  const initial: RowForm = {
    label: row.name,
    assignee: row.assignee,
    days: row.days == null ? "" : String(row.days),
    afterId: row.afterId,
  };
  const [form, setForm] = useState<RowForm>(initial);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const run = useRun();
  const set = (patch: Partial<RowForm>) => {
    if (run.error) run.reset();
    setForm((f) => ({ ...f, ...patch }));
    setProblems({});
  };

  function submit() {
    const found: Record<string, string> = {};
    if (row.extra && !form.label.trim()) found.label = "Name the row.";
    const bad = numberProblem("integer", form.days, {});
    if (bad) found.days = bad;
    else if (form.days && Number(form.days) < 1)
      found.days = "Enter 1 or more.";
    if (Object.keys(found).length) {
      setProblems(found);
      return;
    }
    const days = form.days ? Number(form.days) : null;
    const same = (a: AssigneeValue, b: AssigneeValue) =>
      JSON.stringify(a) === JSON.stringify(b);
    const patch = {
      ...(row.extra && form.label.trim() !== row.name
        ? { label: form.label.trim() }
        : {}),
      ...(!same(form.assignee, row.assignee)
        ? { assignee: form.assignee }
        : {}),
      ...(days !== row.days ? { days } : {}),
      ...(form.afterId !== row.afterId ? { afterId: form.afterId } : {}),
    };
    if (!Object.keys(patch).length) {
      onClose();
      return;
    }
    run.run(() => patchRowAction(row.id, patch), {
      failure: "inline",
      succeeded: onClose,
      done: `${row.name} saved`,
      key: `spec:row:${row.id}`,
    });
  }

  const errors = { ...run.fieldErrors, ...problems };
  return (
    <>
      <FormSheet
        title={row.name}
        isOpen
        onOpenChange={(o) => !o && onClose()}
        onSubmit={submit}
        primary="Save row"
        pending={run.pending}
        values={form}
        discardTitle="Discard changes to this row?"
        leaveTitle="Leave without saving this row?"
        error={
          Object.keys(errors).some((k) =>
            ["label", "days", "afterId"].includes(k),
          )
            ? undefined
            : run.error
        }
        fieldErrors={errors}
      >
        {row.extra && (
          <FormField label="Name" error={errors.label}>
            {(p) => (
              <Input
                {...p}
                name="label"
                autoComplete="off"
                value={form.label}
                onChange={(e) => set({ label: e.target.value })}
              />
            )}
          </FormField>
        )}
        <div className="space-y-1">
          <p className="text-meta font-medium text-fg-2">Who</p>
          <AssigneePicker
            label="Who"
            subject={row.name}
            placeholder="Nobody yet"
            trigger="field"
            value={form.assignee}
            users={people.users}
            contractors={people.contractors}
            recent={people.recent}
            meId={meId}
            onChange={(assignee) => set({ assignee })}
          />
        </div>
        <FormField label="Days" optional error={errors.days}>
          {(p) => (
            <NumberInput
              kind="integer"
              {...p}
              value={form.days}
              onChange={(days) => set({ days })}
            />
          )}
        </FormField>
        <Select
          label="Starts after"
          emptyLabel="Close"
          items={afterItems(spec, row)}
          value={form.afterId}
          onChange={(v) => set({ afterId: v })}
          isInvalid={!!errors.afterId}
          errorMessage={errors.afterId}
        />
        {row.extra && (
          <div>
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={run.pending}
              onClick={() => setConfirming(true)}
            >
              Delete row
            </Button>
          </div>
        )}
      </FormSheet>
      {confirming && (
        <DeleteRowDialog
          row={row}
          onClose={() => setConfirming(false)}
          onDeleted={onClose}
        />
      )}
    </>
  );
}

function DeleteRowDialog({
  row,
  onClose,
  onDeleted,
}: {
  row: SpecRowView;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const run = useRun();
  return (
    <ConfirmDialog
      title={`Delete ${row.name}?`}
      body="Rows that start after it move up to start where it did."
      busy={run.pending}
      onClose={onClose}
      actions={
        <Button
          variant="danger"
          pending={run.pending}
          onClick={() =>
            run.run(() => deleteRowAction(row.id), {
              done: `${row.name} deleted`,
              key: `spec:row:${row.id}`,
              succeeded: () => {
                onClose();
                onDeleted();
              },
            })
          }
        >
          Delete row
        </Button>
      }
    />
  );
}

/** Add a row that isn't a category, like Tenant acquisition (S9). It starts after the last row. */
function AddRowSheet({
  specId,
  onClose,
}: {
  specId: string;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const run = useRun();

  function submit() {
    if (!name.trim()) {
      setProblem("Name the row.");
      return;
    }
    run.run(() => addRowAction(specId, name.trim()), {
      failure: "inline",
      succeeded: onClose,
      done: "Row added",
      key: `spec:${specId}:row`,
    });
  }

  const error = problem ?? run.fieldErrors?.label ?? null;
  return (
    <FormSheet
      title="Add a row"
      isOpen
      onOpenChange={(o) => !o && onClose()}
      onSubmit={submit}
      primary="Add row"
      pending={run.pending}
      values={{ name }}
      discardTitle="Discard the new row?"
      leaveTitle="Leave without adding this row?"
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
