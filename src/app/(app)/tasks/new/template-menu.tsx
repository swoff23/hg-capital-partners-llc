"use client";
import { ChevronDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button as AriaButton, RouterProvider } from "react-aria-components";
import { useLeaveGuard } from "@/components/leave-guard";
import { Menu, MenuItem, MenuSeparator, MenuTrigger } from "@/components/menu";
import { buttonClass } from "@/components/ui";

export type TemplateChoice = { id: string; name: string };

/**
 * New task's Template button (docs/specs/new-task-template.md, option A): in
 * the sheet's header beside the X, and at the end of the page's h1. A menu of
 * the templates by name, then All templates. A pick opens that template's
 * Apply page with the property picked here, if any. The items are links, so
 * Cmd-click opens a new tab; a plain click goes through the LeaveGuard, so a
 * form with typing in it asks "Leave the new task?" first, as the palette's
 * rows do (RouterProvider).
 */
export function TemplateMenu({ templates, propertyId }: { templates: TemplateChoice[]; propertyId: string | null }) {
  const router = useRouter();
  const guard = useLeaveGuard();
  if (templates.length === 0) return null;
  const query = propertyId ? `?property=${encodeURIComponent(propertyId)}` : "";
  return (
    <RouterProvider navigate={(href) => guard(() => router.push(href))}>
      <MenuTrigger>
        <AriaButton className={buttonClass({ variant: "secondary", size: "sm" })}>
          Template
          <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground" />
        </AriaButton>
        <Menu placement="bottom start">
          {templates.map((t) => (
            <MenuItem key={t.id} id={t.id} href={`/templates/${t.id}/apply${query}`}>
              {t.name}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem id="all" href={`/templates${query}`}>
            All templates
          </MenuItem>
        </Menu>
      </MenuTrigger>
    </RouterProvider>
  );
}
