# Template button in New task

Connor had a new tenant and went to New task to set up the move-in tasks. The templates (then called Playbooks) were only on a property page's Tasks section and in ⌘K, so he couldn't find them. Decided with Connor on Dec 4, 2026.

## Decisions

1. **Option A: a Template button in the New task header, beside the ✕** ([01-header-button.svg](new-task-template/01-header-button.svg)). Not picked: B, a button in the footer before Create more ([02](new-task-template/02-footer-button.svg)), and C, a Task | Template switch at the top ([03](new-task-template/03-task-playbook-switch.svg)). The mockups still say "Playbook"; the name changed after they were drawn.
2. **The menu** lists every template that isn't archived, by name, then a line and All templates. A pick opens that template's Apply page. If a property is picked in the form, it goes along (`?property=`). With no templates the button doesn't show.
3. **Leaving.** The items are links, so Cmd-click opens a new tab. A plain click goes through the LeaveGuard: a form with typing in it asks "Leave the new task?" first, and its draft stays.
4. **Sizes.** Laptop and tablet (the centered dialog) and phone (the bottom sheet) all show the button beside the ✕; the menu opens under it. The page version of New task (a pasted link or a reload) puts it at the end of the h1's row.
5. **"Templates", not "Playbooks".** Connor: "call them templates." Every word on screen changes: the Templates page and its back links, the property page's Apply template button (Template below 360px), ⌘K's Templates and Apply template, and the three refusals from applying one. The URL was already `/templates`. Code names (`playbookKind`, `applyPlaybook`) and the Asana import's report stay as they are.

## Reuse check

- **Reused:** `Sheet`'s `headerAction` slot (where a record's ⋯ sits), `Menu`, `MenuItem` with `href`, `MenuSeparator`, `MenuTrigger`, `buttonClass` secondary `sm`, `useLeaveGuard` with React Aria's `RouterProvider` (as the ⌘K palette's rows do), `PageHeader`'s `actions`.
- **Extended:** `FormSheet` and `CreateForm` pass a `headerAction` through to the sheet header and the page's h1 row.
- **New:** `app/(app)/tasks/new/template-menu.tsx`, a feature-only composition beside its page.

## References

- [ClickUp](https://mobbin.com/screens/9c42143c-8a74-41b5-882a-985a641572e7): a Templates button inside the create-task dialog.
- [Bonsai](https://mobbin.com/screens/7c03e48c-6b29-41fe-96ba-02cd91b51357): pick a task template and a project, then create the tasks.
- [hilos](https://mobbin.com/screens/cfc3a3ab-6f54-4f77-949d-7360e405caea): a Task | Epic switch atop its New task dialog (option C's model).
