import type { Prisma, PrismaClient, RecentKind, TaskStatus } from "@prisma/client";
import { SIGNED_OUT, type Answer, type Viewer } from "@/lib/api-answer";
import { ACTIVE_DEAL_STATUSES } from "@/lib/config";
import { TRADE_LINKS, tradeLine } from "@/lib/contractors/trades";
import { toYmd, todayYmdEastern, type Ymd } from "@/lib/dates";
import { shortAddress } from "@/lib/normalize";
import { propertyUnitCount } from "@/lib/property-types";
import { liveRecord } from "@/lib/record-scope";
import { propertyFindHref } from "@/lib/find-target";
import { containsText, everyTermMatches, rankRows, searchTerms, type Rankable } from "@/lib/search";
import {
  contactFoundLine,
  contactSearchWhere,
  gatherHits,
  keyProbes,
  propertyFoundLine,
  propertyWordsWhere,
  taskFoundLine,
  tenantPhoneWhere,
  type FoundLine,
  type KeyHits,
  type KeyProbe,
} from "@/lib/search-keys";
import {
  ALL_LIMIT,
  MAX_QUERY,
  MIN_QUERY,
  RECENT_SHOWN,
  SEARCH_TYPES,
  TYPE_LIMIT,
  type ContractorSearchRow,
  type DealSearchRow,
  type PropertySearchRow,
  type RecentResponse,
  type SearchGroup,
  type SearchResponse,
  type SearchRow,
  type SearchType,
  type TaskSearchRow,
  type TenantSearchRow,
} from "@/lib/search-types";
import { homeLabel, leaseStatus, type LeaseStatus } from "@/lib/tenants/status";
import { activeTask, closedTask, listedTask, isActiveStatus } from "@/lib/task-scope";
import { isOverdue } from "@/lib/tasks/list";
import { paletteTaskWhere } from "@/lib/tasks/list-query";

/**
 * What /api/search answers (docs/specs/search.md 2.10): records in groups with
 * the total of every match, each row carrying the context to choose by.
 * `answerSearch` and `answerRecent` take the database and the signed-in person
 * as arguments, so route.test.ts runs them with neither a server nor Prisma;
 * the route files in src/app/api/search wire in the real ones. An archived
 * property, deal or contractor is never found and leaves Recent
 * (lib/archive.ts); its page still opens from a link.
 *
 * Server code only. The shapes and limits the browser reads are in
 * search-types.ts (re-exported here), so the palette doesn't carry Prisma,
 * the task rules or this file's queries.
 */

export * from "@/lib/search-types";

/** The database calls a search makes. */
export type SearchDb = Pick<PrismaClient, "property" | "task" | "deal" | "contact" | "tenant" | "$queryRaw">;

/* ---------------- Rows ---------------- */

const PROPERTY_SELECT = {
  id: true,
  address: true,
  llcOwner: true,
  unitCount: true,
  units: true,
  photoUrl: true,
  updatedAt: true,
  // What a hit on a hidden field shows (lib/search-keys.ts propertyFoundLine).
  loanNumber: true,
  lender: true,
  loanServicer: true,
  insurancePolicyNo: true,
  insuranceCarrier: true,
} satisfies Prisma.PropertySelect;

const TASK_SELECT = {
  id: true,
  title: true,
  status: true,
  dueDate: true,
  assigneeName: true,
  updatedAt: true,
  property: { select: { address: true } },
  deal: { select: { address: true } },
  assignee: { select: { name: true, email: true } },
  assigneeContact: { select: { fullName: true } },
} satisfies Prisma.TaskSelect;

const DEAL_SELECT = {
  id: true,
  address: true,
  status: true,
  theirPrice: true,
  convertedPropertyId: true,
  updatedAt: true,
} satisfies Prisma.DealSelect;

const CONTACT_SELECT = {
  id: true,
  fullName: true,
  company: true,
  tradeLinks: TRADE_LINKS,
  active: true,
  updatedAt: true,
  phone: true,
  phoneE164: true,
  email: true,
} satisfies Prisma.ContactSelect;

const TENANT_SELECT = {
  id: true,
  fullName: true,
  updatedAt: true,
  leases: {
    select: {
      lease: {
        select: { id: true, unitLabel: true, movesIn: true, movesOut: true, property: { select: { address: true } } },
      },
    },
  },
} satisfies Prisma.TenantSelect;

type PropertyRecord = Prisma.PropertyGetPayload<{ select: typeof PROPERTY_SELECT }>;
type TaskRecord = Prisma.TaskGetPayload<{ select: typeof TASK_SELECT }>;
type DealRecord = Prisma.DealGetPayload<{ select: typeof DEAL_SELECT }>;
type ContactRecord = Prisma.ContactGetPayload<{ select: typeof CONTACT_SELECT }>;
type TenantRecord = Prisma.TenantGetPayload<{ select: typeof TENANT_SELECT }>;

/** A property row; `found`, a hit on a hidden field, names it and lands the link on it. */
export function propertyRow(p: PropertyRecord, found: FoundLine | null = null): PropertySearchRow {
  return {
    type: "property",
    id: p.id,
    href: found?.target ? propertyFindHref(p.id, found.target) : `/properties/${p.id}`,
    title: shortAddress(p.address) || p.address,
    units: propertyUnitCount(p),
    owner: p.llcOwner?.trim() || null,
    photoUrl: p.photoUrl,
    ...(found ? { matched: found.matched } : {}),
  };
}

/** A task row; `found`, a hit on a checklist item, names it. */
export function taskRow(t: TaskRecord, today: Ymd, found: FoundLine | null = null): TaskSearchRow {
  const due = toYmd(t.dueDate);
  const assigneeName = t.assignee ? (t.assignee.name ?? t.assignee.email) : (t.assigneeContact?.fullName ?? t.assigneeName);
  return {
    type: "task",
    id: t.id,
    href: `/tasks/${t.id}`,
    title: t.title,
    status: t.status,
    due,
    overdue: isOverdue({ status: t.status, due }, today),
    place: shortAddress(t.property?.address ?? t.deal?.address) || null,
    assignee: assigneeName ? { name: assigneeName, contractor: t.assignee === null && t.assigneeContact !== null } : null,
    ...(found ? { matched: found.matched } : {}),
  };
}

export function dealRow(d: DealRecord): DealSearchRow {
  const asking = d.theirPrice === null ? null : String(d.theirPrice);
  return {
    type: "deal",
    id: d.id,
    href: `/deals/${d.id}`,
    title: shortAddress(d.address) || d.address,
    stage: d.status,
    asking,
  };
}

/** A contractor row; `found`, a hit on the phone or email, names it. */
export function contractorRow(c: ContactRecord, found: FoundLine | null = null): ContractorSearchRow {
  return {
    type: "contractor",
    id: c.id,
    href: `/contractors/${c.id}`,
    title: c.fullName,
    trade: tradeLine(c.tradeLinks),
    company: c.company?.trim() || null,
    active: c.active,
    ...(found ? { matched: found.matched } : {}),
  };
}

const LATEST = "9999-12-31";
const EARLIEST = "0000-01-01";

/** A sortable string that reverses the order of a day. */
const invert = (ymd: string): string => [...ymd].map((c) => (/\d/.test(c) ? String(9 - Number(c)) : c)).join("");

/**
 * The lease a tenant is found by: the one they live in now, else the next one
 * waiting, else the latest past one. Null when they're on no lease.
 */
export function relevantLease(leases: TenantRecord["leases"], today: Ymd): { lease: TenantRecord["leases"][number]["lease"]; status: LeaseStatus } | null {
  const rank: Record<LeaseStatus, number> = { current: 0, upcoming: 1, past: 2 };
  // Within a status: the latest move-in among current ones, the soonest among upcoming ones, the latest move-out among past ones.
  const key = (l: TenantRecord["leases"][number]["lease"], status: LeaseStatus): string => {
    if (status === "past") return toYmd(l.movesOut) ?? EARLIEST;
    if (status === "upcoming") return invert(toYmd(l.movesIn) ?? LATEST);
    return toYmd(l.movesIn) ?? EARLIEST;
  };
  let best: { lease: TenantRecord["leases"][number]["lease"]; status: LeaseStatus; key: string } | null = null;
  for (const { lease } of leases) {
    const status = leaseStatus(lease, today);
    const k = key(lease, status);
    if (!best || rank[status] < rank[best.status] || (status === best.status && k > best.key)) best = { lease, status, key: k };
  }
  return best && { lease: best.lease, status: best.status };
}

/** A tenant row opens the lease it shows; a tenant on no lease has no page to open, so they aren't a row. */
export function tenantRow(t: TenantRecord, today: Ymd): TenantSearchRow | null {
  const found = relevantLease(t.leases, today);
  if (!found) return null;
  return {
    type: "tenant",
    id: t.id,
    href: `/tenants/${found.lease.id}`,
    title: t.fullName,
    home: homeLabel(found.lease.property.address, found.lease.unitLabel),
    past: found.status === "past",
  };
}

/* ---------------- Ranking inputs ---------------- */

/** Live work first: an open task, then a Done one, then a Canceled one. */
export const taskLive = (status: TaskStatus): number => (isActiveStatus(status) ? 0 : status === "DONE" ? 1 : 2);

/** A deal still being worked (High to To schedule) before the rest. */
export const dealLive = (stage: string): number => ((ACTIVE_DEAL_STATUSES as readonly string[]).includes(stage) ? 0 : 1);

const ranked = <T extends Rankable & { row: SearchRow }>(candidates: T[], q: string, limit: number): SearchRow[] =>
  rankRows(candidates, q)
    .slice(0, limit)
    .map((c) => c.row);

/* ---------------- Groups ---------------- */

/** Candidates ranked per type. A pool wider than the limit gives the ranking something to choose from. */
const POOL = 40;
const TASK_ACTIVE_POOL = 30;
const TASK_CLOSED_POOL = 10;

const newest = { updatedAt: "desc" } as const;

/** The stage a deal is in once it has become a property. */
const CLOSED_STAGE = "CLOSED!";

type Found = { rows: SearchRow[]; total: number };

/** The words, on live records only. */
const live = <T extends object>(where: T) => ({ AND: [liveRecord, where] });

/**
 * The live properties where each probe's number is in an equipment model, a
 * searched account (SEARCHED_ACCOUNTS), the loan or the policy number, or its
 * spelling starts a word of an equipment type. Prisma can't look inside the
 * units JSON, so this is SQL; each value is folded on its own (lowercase, a
 * to z and digits, as foldNumber does) so two values never run together.
 * Lockbox codes, autopay and LOFL fields are never read. The portfolio is
 * about 100 properties: if units grow into the thousands, a stored search
 * column written by the properties service replaces this.
 */
async function propertyKeyHits(db: SearchDb, probes: KeyProbe[]): Promise<KeyHits> {
  if (probes.length === 0) return gatherHits([]);
  const terms = probes.map((p) => p.term);
  const kinds = probes.map((p) => p.kind);
  const texts = probes.map((p) => p.text);
  const rows = await db.$queryRaw<{ id: string; term: number }[]>`
    SELECT DISTINCT p.id, k.term
    FROM "Property" p
    CROSS JOIN unnest(${terms}::int[], ${kinds}::text[], ${texts}::text[]) AS k(term, kind, text)
    WHERE p."archivedAt" IS NULL AND (
      (k.kind = 'number' AND (
        EXISTS (SELECT 1 FROM jsonb_path_query(p.units, '$[*].equipment[*].model') v
                WHERE strpos(regexp_replace(lower(v #>> '{}'), '[^a-z0-9]', '', 'g'), k.text) > 0)
        OR EXISTS (SELECT 1 FROM jsonb_path_query(p.units, '$[*].utilities.nationalGridAcct') v
                WHERE strpos(regexp_replace(lower(v #>> '{}'), '[^a-z0-9]', '', 'g'), k.text) > 0)
        OR EXISTS (SELECT 1 FROM jsonb_path_query(p.units, '$[*].utilities.nationalFuelAcct') v
                WHERE strpos(regexp_replace(lower(v #>> '{}'), '[^a-z0-9]', '', 'g'), k.text) > 0)
        OR EXISTS (SELECT 1 FROM jsonb_path_query(p.units, '$[*].utilities.waterAcct') v
                WHERE strpos(regexp_replace(lower(v #>> '{}'), '[^a-z0-9]', '', 'g'), k.text) > 0)
        OR strpos(regexp_replace(lower(coalesce(p."loanNumber", '')), '[^a-z0-9]', '', 'g'), k.text) > 0
        OR strpos(regexp_replace(lower(coalesce(p."insurancePolicyNo", '')), '[^a-z0-9]', '', 'g'), k.text) > 0
      ))
      OR (k.kind = 'type' AND EXISTS (SELECT 1 FROM jsonb_path_query(p.units, '$[*].equipment[*].type') v
                WHERE lower(v #>> '{}') ~ ('(^|[^a-z])' || k.text)))
    )`;
  return gatherHits(rows.map((r) => ({ id: r.id, term: Number(r.term) })));
}

/** The property search's where: the words (lib/search-keys.ts propertyWordsWhere), on live properties. */
async function propertyWhere(db: SearchDb, q: string, terms: string[][]): Promise<Prisma.PropertyWhereInput> {
  return live(propertyWordsWhere(terms, await propertyKeyHits(db, keyProbes(q, terms))));
}

async function findProperties(db: SearchDb, q: string, terms: string[][], limit: number): Promise<Found> {
  const where = await propertyWhere(db, q, terms);
  const [pool, total] = await Promise.all([
    db.property.findMany({ where, orderBy: newest, take: POOL, select: PROPERTY_SELECT }),
    db.property.count({ where }),
  ]);
  const rows = ranked(
    pool.map((p) => {
      const row = propertyRow(p, propertyFoundLine(p, q, terms));
      return { row, title: row.title, live: 0, updatedAt: p.updatedAt };
    }),
    q,
    limit,
  );
  return { rows, total };
}

/** Most checklist items a found task brings along to pick its matched line from. */
const CHECKLIST_PICK = 25;

/** A candidate task's checklist items that hold a typed word, in the page's order: what taskFoundLine picks from. */
const matchingChecklist = (terms: string[][]) =>
  ({
    where: { OR: terms.flatMap((spellings) => spellings.map((s) => ({ title: containsText(s) }))) },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    take: CHECKLIST_PICK,
    select: { title: true },
  }) satisfies Prisma.Task$checklistArgs;

async function findTasks(db: SearchDb, q: string, terms: string[][], limit: number): Promise<Found> {
  // Template rows are playbooks, not work, and a draft isn't a task until a partner adds it: paletteTaskWhere leaves
  // both out of the pool and the count alike.
  const where = paletteTaskWhere(q);
  const select = { ...TASK_SELECT, checklist: matchingChecklist(terms) } satisfies Prisma.TaskSelect;
  const [active, closed, total] = await Promise.all([
    db.task.findMany({ where: { AND: [where, activeTask] }, orderBy: newest, take: TASK_ACTIVE_POOL, select }),
    db.task.findMany({ where: { AND: [where, closedTask] }, orderBy: newest, take: TASK_CLOSED_POOL, select }),
    db.task.count({ where }),
  ]);
  const today = todayYmdEastern();
  const rows = ranked(
    [...active, ...closed].map((t) => ({
      row: taskRow(t, today, taskFoundLine(t, q, terms)),
      title: t.title,
      live: taskLive(t.status),
      updatedAt: t.updatedAt,
    })),
    q,
    limit,
  );
  return { rows, total };
}

async function findDeals(db: SearchDb, q: string, terms: string[][], limit: number, foldInto: ReadonlySet<string>): Promise<Found> {
  const where = live(everyTermMatches<Prisma.DealWhereInput>(terms, (t) => [{ address: t }]));
  // Searching everything, a CLOSED! deal already converted into a property in the Properties group folds
  // into it: one row per building. It stays in the Deals scope, and this group counts without it.
  const folds: Prisma.DealWhereInput = { status: CLOSED_STAGE, convertedPropertyId: { in: [...foldInto] } };
  const [pool, total, folded] = await Promise.all([
    db.deal.findMany({ where, orderBy: newest, take: POOL, select: DEAL_SELECT }),
    db.deal.count({ where }),
    foldInto.size > 0 ? db.deal.count({ where: { AND: [where, folds] } }) : 0,
  ]);
  const shown = pool.filter((d) => !(d.status === CLOSED_STAGE && d.convertedPropertyId && foldInto.has(d.convertedPropertyId)));
  const rows = ranked(
    shown.map((d) => {
      const row = dealRow(d);
      return { row, title: row.title, live: dealLive(d.status), updatedAt: d.updatedAt };
    }),
    q,
    limit,
  );
  return { rows, total: total - folded };
}

async function findContractors(db: SearchDb, q: string, terms: string[][], limit: number): Promise<Found> {
  const where = live(contactSearchWhere(q, terms));
  const [pool, total] = await Promise.all([
    db.contact.findMany({ where, orderBy: newest, take: POOL, select: CONTACT_SELECT }),
    db.contact.count({ where }),
  ]);
  // Inactive contractors stay findable, ranked last.
  const rows = ranked(
    pool.map((c) => ({
      row: contractorRow(c, contactFoundLine({ ...c, trade: tradeLine(c.tradeLinks) }, q, terms)),
      title: c.fullName,
      live: c.active ? 0 : 1,
      updatedAt: c.updatedAt,
    })),
    q,
    limit,
  );
  return { rows, total };
}

/**
 * A tenant is found by name, phone, email, or the address or unit of a lease
 * they're on. A phone also matches by its digits, typed with any dashes,
 * spaces or parentheses (lib/search-keys.ts).
 */
const tenantWhere = (q: string, terms: string[][]): Prisma.TenantWhereInput => {
  const phone = tenantPhoneWhere(q, terms);
  const words = everyTermMatches<Prisma.TenantWhereInput>(
    terms,
    (t) => [
      { fullName: t },
      { email: t },
      { phone: t },
      { phoneE164: t },
      { leases: { some: { lease: { OR: [{ property: { address: t } }, { unitLabel: t }] } } } },
    ],
    phone.more,
  );
  // A tenant on no lease has no page to open.
  return { AND: [{ leases: { some: {} } }, phone.whole.length > 0 ? { OR: [words, ...phone.whole] } : words] };
};

async function findTenants(db: SearchDb, q: string, terms: string[][], limit: number): Promise<Found> {
  const where = tenantWhere(q, terms);
  const [pool, total] = await Promise.all([
    db.tenant.findMany({ where, orderBy: newest, take: POOL, select: TENANT_SELECT }),
    db.tenant.count({ where }),
  ]);
  const today = todayYmdEastern();
  const candidates = pool.flatMap((t) => {
    const row = tenantRow(t, today);
    return row ? [{ row, title: t.fullName, live: row.past ? 1 : 0, updatedAt: t.updatedAt }] : [];
  });
  return { rows: ranked(candidates, q, limit), total };
}

/** How many of each type match, with no rows: for "See 3 deals" when the type asked for has none. */
async function countsOf(db: SearchDb, q: string, terms: string[][], types: readonly SearchType[]): Promise<Map<SearchType, number>> {
  const counts = await Promise.all(
    types.map(async (type): Promise<[SearchType, number]> => {
      switch (type) {
        case "property":
          return [type, await db.property.count({ where: await propertyWhere(db, q, terms) })];
        case "tenant":
          return [type, await db.tenant.count({ where: tenantWhere(q, terms) })];
        case "task":
          return [type, await db.task.count({ where: paletteTaskWhere(q) })];
        case "deal":
          return [type, await db.deal.count({ where: live(everyTermMatches<Prisma.DealWhereInput>(terms, (t) => [{ address: t }])) })];
        case "contractor":
          return [type, await db.contact.count({ where: live(contactSearchWhere(q, terms)) })];
      }
    }),
  );
  return new Map(counts);
}

export type SearchParams = { q: string; type?: SearchType; limit?: number };

/**
 * The groups for a typed query, in the fixed order Properties, Tenants, Tasks,
 * Deals, Contractors. Searching everything, a group with no match is left out. Narrowed
 * to one type, that group comes with up to `limit` rows; and if it has none,
 * the other types that do match follow with their totals and no rows, so the
 * panel can point to them.
 */
export async function runSearch(db: SearchDb, params: SearchParams): Promise<SearchResponse> {
  const q = boundQuery(params.q);
  const terms = searchTerms(q);
  if (q.length < MIN_QUERY || terms.length === 0) return { groups: [] };

  const only = params.type;
  const limit = clampLimit(params.limit, only ? TYPE_LIMIT : ALL_LIMIT);
  const wants = (type: SearchType) => only === undefined || only === type;

  // Properties first, since the Deals group folds into the ones it shows.
  const property = wants("property") ? await findProperties(db, q, terms, limit) : null;
  const foldInto = new Set(only === undefined ? (property?.rows.map((r) => r.id) ?? []) : []);
  const [tenant, task, deal, contractor] = await Promise.all([
    wants("tenant") ? findTenants(db, q, terms, limit) : null,
    wants("task") ? findTasks(db, q, terms, limit) : null,
    wants("deal") ? findDeals(db, q, terms, limit, foldInto) : null,
    wants("contractor") ? findContractors(db, q, terms, limit) : null,
  ]);

  const found: [SearchType, Found | null][] = [
    ["property", property],
    ["tenant", tenant],
    ["task", task],
    ["deal", deal],
    ["contractor", contractor],
  ];
  const groups: SearchGroup[] = found
    .filter((f): f is [SearchType, Found] => f[1] !== null && f[1].total > 0)
    .map(([type, f]) => ({ type, total: f.total, rows: f.rows }));

  if (only && groups.length === 0) {
    const others = await countsOf(db, q, terms, SEARCH_TYPES.filter((t) => t !== only));
    return {
      groups: SEARCH_TYPES.filter((t) => (others.get(t) ?? 0) > 0).map((type) => ({ type, total: others.get(type)!, rows: [] })),
    };
  }
  return { groups };
}

function clampLimit(limit: number | undefined, fallback: number): number {
  if (limit === undefined || !Number.isFinite(limit)) return fallback;
  return Math.min(TYPE_LIMIT, Math.max(1, Math.floor(limit)));
}

/* ---------------- Recent ---------------- */

/**
 * The records a person opened last as search rows, in the order they opened
 * them. A record deleted or archived since is skipped, and so is a Template
 * task (a playbook, not work) or a draft from Claude (not a task yet, though a
 * partner opened its page). `entries` come newest first; the result is cut to `take`.
 */
export async function recentRows(
  db: SearchDb,
  entries: readonly { kind: RecentKind; recordId: string }[],
  take: number = RECENT_SHOWN,
): Promise<SearchRow[]> {
  const idsOf = (kind: RecentKind) => entries.filter((e) => e.kind === kind).map((e) => e.recordId);
  const [properties, tasks, deals, contacts] = await Promise.all([
    idsOf("PROPERTY").length
      ? db.property.findMany({ where: { id: { in: idsOf("PROPERTY") }, ...liveRecord }, select: PROPERTY_SELECT })
      : [],
    idsOf("TASK").length
      ? db.task.findMany({ where: { AND: [{ id: { in: idsOf("TASK") } }, listedTask] }, select: TASK_SELECT })
      : [],
    idsOf("DEAL").length ? db.deal.findMany({ where: { id: { in: idsOf("DEAL") }, ...liveRecord }, select: DEAL_SELECT }) : [],
    idsOf("CONTACT").length ? db.contact.findMany({ where: { id: { in: idsOf("CONTACT") }, ...liveRecord }, select: CONTACT_SELECT }) : [],
  ]);
  const today = todayYmdEastern();
  const byKey = new Map<string, SearchRow>();
  for (const p of properties) byKey.set(`PROPERTY:${p.id}`, propertyRow(p));
  for (const t of tasks) byKey.set(`TASK:${t.id}`, taskRow(t, today));
  for (const d of deals) byKey.set(`DEAL:${d.id}`, dealRow(d));
  for (const c of contacts) byKey.set(`CONTACT:${c.id}`, contractorRow(c));
  return entries
    .map((e) => byKey.get(`${e.kind}:${e.recordId}`))
    .filter((r): r is SearchRow => r !== undefined)
    .slice(0, take);
}

/* ---------------- Answers ---------------- */

// Answer, Viewer and SIGNED_OUT moved to api-answer.ts, which the address field reaches from the browser.
export { SIGNED_OUT, type Answer, type Viewer } from "@/lib/api-answer";

/** What was typed, trimmed and cut to MAX_QUERY characters, so any length costs the same. */
export function boundQuery(q: string): string {
  return q.trim().slice(0, MAX_QUERY).trim();
}

/** Reads `q`, `type` and `limit` from a request's query string. */
export function parseSearchParams(sp: URLSearchParams): SearchParams | { error: string } {
  const type = sp.get("type");
  if (type !== null && type !== "" && !(SEARCH_TYPES as readonly string[]).includes(type)) return { error: "bad-type" };
  const limit = sp.get("limit");
  const n = limit === null || limit === "" ? undefined : Number(limit);
  return {
    q: boundQuery(sp.get("q") ?? ""),
    type: type ? (type as SearchType) : undefined,
    limit: n,
  };
}

/** GET /api/search. Nothing is read before the viewer is known. */
export async function answerSearch(
  viewer: Viewer,
  sp: URLSearchParams,
  db: SearchDb,
  onError: (err: unknown) => void = () => {},
): Promise<Answer<SearchResponse>> {
  if (!viewer) return SIGNED_OUT;
  const params = parseSearchParams(sp);
  if ("error" in params) return { status: 400, body: { error: params.error } };
  try {
    return { status: 200, body: await runSearch(db, params) };
  } catch (err) {
    onError(err);
    return { status: 500, body: { error: "failed" } };
  }
}

/** GET /api/search/recent. `read` lists this viewer's recent views (readRecents, in the route). */
export async function answerRecent(
  viewer: Viewer,
  db: SearchDb,
  read: (userId: string) => Promise<{ kind: RecentKind; recordId: string }[]>,
  onError: (err: unknown) => void = () => {},
): Promise<Answer<RecentResponse>> {
  if (!viewer) return SIGNED_OUT;
  try {
    return { status: 200, body: { rows: await recentRows(db, await read(viewer.id)) } };
  } catch (err) {
    onError(err);
    return { status: 500, body: { error: "failed" } };
  }
}
