"use client";
import { useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { SearchInput } from "@/components/search-field";
import { SegmentedControl } from "@/components/segmented-control";
import { StatusBadge } from "@/components/status-badge";
import { AfterDueMark } from "@/components/after-due-mark";
import { LinkPending } from "@/components/link-pending";
import { Button, EmptyState, Section, pendingRowFill } from "@/components/ui";
import { useUploadQueue } from "@/components/upload-queue";
import type { Ymd } from "@/lib/dates";
import { contractorMaySetDate } from "@/lib/portal/job-link-paths";
import { readyRowLabel } from "@/lib/portal/job-view";
import {
  JOBS_GROUP_COOKIE,
  addressLine,
  groupJobs,
  rowUploadLine,
  shownDay,
  type JobCard,
  type JobsGroup,
  type JobsTab,
} from "@/lib/portal/job-view";
import { isAfterDue } from "@/lib/tasks/rules";
import { isActiveStatus } from "@/lib/task-scope";
import { matchesSearch } from "@/lib/text-match";
import { cn } from "@/lib/utils";
import { DueDate } from "./due-date";

const TABS = [
  { key: "open", label: "Open" },
  { key: "done", label: "Done" },
] as const;

// Phones under 375 (360, 320) get the short labels, and under 360 the segments
// tighten to 10px sides, so the row fits the content width and ends on the
// edge the rules and notices share. Tailwind's max-[N] is width < N, so each
// pair in this file uses the same N.
const GROUPS = [
  {
    key: "date",
    label: (
      <>
        <span className="max-[375px]:hidden">By date</span>
        <span className="min-[375px]:hidden">Date</span>
      </>
    ),
  },
  {
    key: "property",
    label: (
      <>
        <span className="max-[375px]:hidden">By property</span>
        <span className="min-[375px]:hidden">Property</span>
      </>
    ),
  },
] as const;

const tightAt320 = "max-[360px]:[&>button]:px-2.5";

/**
 * My jobs (§6, D31): Open | Done, and By date | By property with By date
 * first. The tab is in the URL, so Back from a job returns to it; the
 * grouping is remembered in a cookie the page reads. The tab moves as soon
 * as it's tapped, while the other list loads. The Done tab, which keeps up
 * to 500 jobs, has a "Search jobs" field over it that filters the list in
 * place by address, unit and title (search spec, portal).
 */
export function MyJobs({
  jobs,
  tab,
  initialGroup,
  today,
  readyCount = 0,
}: {
  jobs: JobCard[];
  tab: JobsTab;
  initialGroup: JobsGroup;
  today: Ymd;
  /** Their finished jobs Ready to invoice: one neutral row at the top of Open (easier-sending.md, E4, drawing 23 A). */
  readyCount?: number;
}) {
  const router = useRouter();
  const [group, setGroup] = useState(initialGroup);
  const [shownTab, setShownTab] = useOptimistic(tab);
  const [, startTabChange] = useTransition();
  const [query, setQuery] = useState("");

  function chooseTab(next: JobsTab) {
    // A search belongs to the Done list; the other tab starts clear.
    setQuery("");
    startTabChange(() => {
      setShownTab(next);
      router.replace(next === "open" ? "/p" : "/p?view=done", { scroll: false });
    });
  }

  function chooseGroup(next: JobsGroup) {
    setGroup(next);
    try {
      document.cookie = `${JOBS_GROUP_COOKIE}=${next}; path=/p; max-age=31536000; samesite=lax`;
    } catch {}
  }

  const searching = tab === "done" && query.trim() !== "";
  const shown = searching ? jobs.filter((j) => matchesSearch(query, j.address, j.unitLabel, j.title)) : jobs;
  const groups = groupJobs(shown, { tab, group, today });

  return (
    <>
      <div className={cn("flex items-center justify-between gap-2", tab === "done" && jobs.length > 0 ? "mb-3" : "mb-5")}>
        <SegmentedControl
          aria-label="Open or done"
          size="md"
          options={TABS}
          value={shownTab}
          onChange={chooseTab}
          className={tightAt320}
        />
        <SegmentedControl
          aria-label="Group jobs"
          size="md"
          options={GROUPS}
          value={group}
          onChange={chooseGroup}
          className={tightAt320}
        />
      </div>

      {/* A shortcut, not a warning: neutral, and gone when nothing is ready (not every job needs an invoice). */}
      {shownTab === "open" && readyCount > 0 && (
        <Link
          href="/p/invoices"
          className="mb-5 flex min-h-11 items-center justify-between gap-3 rounded-lg border border-border px-4 py-2 text-body text-foreground hover:bg-accent pointer-fine:min-h-10"
        >
          <span className="min-w-0 truncate">{readyRowLabel(readyCount)}</span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Link>
      )}

      {tab === "done" && jobs.length > 0 && (
        <SearchInput placeholder="Search jobs" value={query} onChange={setQuery} className="mb-5 sm:max-w-xs" />
      )}

      {jobs.length === 0 ? (
        // What happens next, in one line (docs/brand-guidelines.md, section 9, Empty).
        <EmptyState>{tab === "open" ? "New jobs from HG Capital show up here." : "Approved jobs show up here."}</EmptyState>
      ) : shown.length === 0 ? (
        <EmptyState
          action={
            <Button type="button" variant="secondary" size="sm" onClick={() => setQuery("")}>
              Clear search
            </Button>
          }
        >
          No jobs match “{query.trim()}”.
        </EmptyState>
      ) : (
        <div className="space-y-8 pointer-coarse:space-y-6">
          {groups.map((g) => (
            <Section key={g.key} title={<span className="block truncate">{g.label}</span>}>
              {/* The rows sit on hairlines; the heading's rule is the first one. */}
              <ul className="-mt-3 divide-y divide-border">
                {g.jobs.map((job) => (
                  <li key={job.id}>
                    <JobRow job={job} today={today} byProperty={group === "property"} />
                  </li>
                ))}
              </ul>
            </Section>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * One job, 72px (docs/brand-guidelines.md, section 5 Density), the whole row
 * opening it (§6): the title, then the address and unit and the day ("Due date Today", or "Scheduled Mon, Nov 23" once they set one),
 * with the status as its mark and word in one fixed column. Below 480 the
 * column drops and the status leads the subline instead, in its tone. The
 * subline is status, date and place (section 5 Density): the date before the
 * place, so on a narrow phone the place is what truncates and the date always
 * shows. By property the group's heading names the street, so the place is
 * the unit alone. A finished job's date is only its old due date, so Done
 * rows leave it out, as the job page does.
 *
 * New updates are one dot hung in the row's leading gutter, centered 8px
 * before the title, so titles line up whether or not a row has one (no photo
 * tile: Connor, Nov 22) (activity 3.5 A; 4px clear of the screen edge inside the 16px gutter).
 * The row opens at #new, and screen readers hear the count. While the job has
 * files going up, the subline leads with it: "Uploading 3 photos", or "2
 * photos didn't upload" in danger (uploads 2.1).
 */
function JobRow({ job, today, byProperty }: { job: JobCard; today: Ymd; byProperty: boolean }) {
  const where = byProperty ? job.unitLabel?.trim() || null : addressLine(job.address, job.unitLabel, { short: true });
  // Their scheduled day while Scheduled, else Due (Q8); a finished job's old day stays off.
  const day = isActiveStatus(job.status) ? shownDay(job) : null;
  const kind = job.scheduled ? "scheduled" : "due";
  const afterDue = isAfterDue(job.scheduled, job.due);
  // A job they can still set a day on and haven't: said on the row, so what needs scheduling shows at a glance (Connor, Nov 22).
  const unscheduled = contractorMaySetDate(job.status) && !job.scheduled;
  const uploading = rowUploadLine(useUploadQueue(`portal-task:${job.id}`));

  return (
    <Link
      href={job.newCount > 0 ? `/p/jobs/${job.id}#new` : `/p/jobs/${job.id}`}
      className={cn("relative flex min-h-18 items-center gap-3 py-2.5 transition-colors hover:bg-muted focus-visible:-outline-offset-2", pendingRowFill)}
    >
      <LinkPending />
      {job.newCount > 0 && (
        <span aria-hidden="true" className="absolute -left-2 top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium text-foreground">
          {job.newCount > 0 && <span className="sr-only">{job.newCount} new, </span>}
          {job.title}
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1 text-meta text-muted-foreground">
          {uploading && (
            <>
              {/* The urgent state leads and keeps its words; the place and the date are what truncate (uploads 3.1). */}
              <span className={cn("shrink-0", uploading.tone === "danger" && "text-destructive")}>{uploading.text}</span>
              {(day || where) && (
                <span aria-hidden="true" className="shrink-0">
                  ·
                </span>
              )}
            </>
          )}
          {/* Below 480 the status leads the subline, except while the job has files in flight: the upload line has the room then. */}
          <span className={cn("shrink-0 items-center gap-1 min-[480px]:hidden", uploading ? "hidden" : "flex")}>
            <StatusBadge status={job.status} />
            {(unscheduled || day || where) && <span aria-hidden="true">·</span>}
          </span>
          {/* Gives way to an upload line, as the status does: both can't fit at 320 beside the date. */}
          {unscheduled && !uploading && (
            <span className="flex shrink-0 items-center gap-1 text-foreground">
              Not scheduled
              {(day || where) && (
                <span aria-hidden="true" className="text-muted-foreground">
                  ·
                </span>
              )}
            </span>
          )}
          {day && (
            <span className="flex min-w-0 items-center gap-1">
              {/* The mark follows the day and never shrinks; the address drops before either. */}
              <span className="min-w-0 truncate">
                <DueDate day={day} kind={kind} today={today} shortBelow480 />
              </span>
              {afterDue && job.due && <AfterDueMark due={job.due} today={today} inLink />}
              {where && (
                <span aria-hidden="true" className={cn("shrink-0", uploading && "max-[360px]:hidden")}>
                  ·
                </span>
              )}
            </span>
          )}
          {/* The place fills what's left from a zero basis, so the date only shrinks once the
              place is gone. A shrink-999 place still left the date a fraction of a pixel short
              of its text, and that was enough to fire its ellipsis ("Due Toda…"). Under 360 it
              gives way to a date beside the upload line; with no date it is all that follows. */}
          {where && <span className={cn("min-w-0 flex-1 truncate", uploading && day && "max-[360px]:hidden")}>{where}</span>}
        </span>
      </span>
      <StatusBadge status={job.status} className="w-28 shrink-0 max-[479px]:hidden" />
    </Link>
  );
}
