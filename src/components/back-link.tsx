"use client";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useLeaveGuard } from "@/components/leave-guard";
import { buttonClass } from "@/components/ui";
import { cn } from "@/lib/utils";

/**
 * True when the history entry behind this one is a page of ours, so Back
 * restores it with its filters and scroll.
 *
 * The referrer alone can't tell: it's fixed when the document loads and
 * client-side navigations never change it, so someone who signed in or
 * opened the app from a text or an email has an empty one for the whole
 * visit. A document that has moved on from the URL it loaded at has
 * navigated inside the app, so the previous entry is ours.
 */
function cameFromApp(): boolean {
  if (window.history.length <= 1) return false;
  const loadedAt = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.name;
  if (loadedAt && withoutAsk(loadedAt) !== withoutAsk(window.location.href)) return true;
  return document.referrer.startsWith(window.location.origin);
}

/**
 * A URL without the `?do=` an email's button adds, which the page takes off its own address once it has opened what
 * was asked (job-link-paths.ts): that is the same page, not a move inside the app. The hash stays, as before.
 */
function withoutAsk(href: string): string {
  try {
    const url = new URL(href);
    url.searchParams.delete("do");
    return url.toString();
  } catch {
    return href;
  }
}

/**
 * Back the way BackLink goes, for a page that sends someone back once they've finished (marking an invoice paid):
 * the exact previous page when we came from inside the app, otherwise `fallback`.
 */
export function useGoBack(fallback: string): () => void {
  const router = useRouter();
  return () => {
    if (cameFromApp()) router.back();
    else router.push(fallback);
  };
}

/**
 * Back navigation: returns to the exact previous page (filters + scroll intact) when we
 * arrived from within the app, otherwise falls back to the section root.
 * A standalone link known by its place above the title: text-meta 500 in
 * --fg-2, underlined on hover, 44px tall on touch (docs/brand-guidelines.md,
 * section 9). `className` adjusts it, e.g. the portal header's. Inside a
 * LeaveGuard it asks first while something holds the page (photos still
 * uploading on the contractor's job).
 */
export function BackLink({
  fallback,
  label,
  className,
  iconOnly = false,
}: {
  fallback: string;
  label: string;
  className?: string;
  /** The arrow alone, as a 44px ghost icon button named by `label` (the contractor's job header; Connor, Nov 22). */
  iconOnly?: boolean;
}) {
  const goBack = useGoBack(fallback);
  const guard = useLeaveGuard();

  return (
    <button
      type="button"
      onClick={() => guard(goBack)}
      aria-label={iconOnly ? label : undefined}
      className={cn(
        iconOnly
          ? cn(buttonClass({ variant: "ghost", icon: true }), "h-11 w-11 print:hidden")
          : "inline-flex max-w-full min-w-0 items-center gap-1 text-meta font-medium text-fg-2 hover:text-foreground hover:underline pointer-coarse:min-h-11 print:hidden",
        className,
      )}
    >
      <ArrowLeft className={iconOnly ? "size-5" : "h-3.5 w-3.5 shrink-0"} aria-hidden="true" />
      {/* A long label (a deal's full street) ends in an ellipsis on one line rather than wrapping. */}
      {!iconOnly && <span className="min-w-0 truncate">{label}</span>}
    </button>
  );
}
