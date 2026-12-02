import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RecentKind, TaskStatus } from "@prisma/client";
import { PORTAL_COOKIE_HTTP, PORTAL_COOKIE_HTTPS } from "@/lib/portal/cookie";
import { newToken } from "@/lib/portal/tokens";
import { readSessionToken, signSessionToken } from "@/lib/session-token";
import { lineHasProbe, propertyLines, type KeyedProperty, type KeyProbe } from "@/lib/search-keys";
import {
  answerRecent,
  MAX_QUERY,
  answerSearch,
  parseSearchParams,
  runSearch,
  type SearchDb,
  type SearchGroup,
  type SearchType,
  type TenantSearchRow,
  type TaskSearchRow,
} from "@/lib/search-results";

// ---------------------------------------------------------------------------
// An in-memory database that answers the calls the search makes. It reads the
// same `where` the route sends Prisma, so a Template filter dropped from the
// query shows up here as a Template row in the answer.
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;

function matches(row: Row, cond: Row): boolean {
  return Object.entries(cond).every(([key, value]) => {
    if (key === "AND") return (value as Row[]).every((c) => matches(row, c));
    if (key === "OR") return (value as Row[]).some((c) => matches(row, c));
    if (key === "NOT") return !matches(row, value as Row);
    const have = row[key];
    if (value !== null && typeof value === "object" && !(value instanceof Date)) {
      const filter = value as Row;
      if ("contains" in filter) {
        return typeof have === "string" && have.toLowerCase().includes(String(filter.contains).toLowerCase());
      }
      if ("not" in filter) return have !== filter.not;
      if ("in" in filter) return (filter.in as unknown[]).includes(have);
      // A to-many relation: one of its rows has to match.
      if ("some" in filter) return Array.isArray(have) && have.some((r) => matches(r as Row, filter.some as Row));
      // A relation: the row it points at has to match.
      return have !== null && have !== undefined && matches(have as Row, filter);
    }
    return have === value;
  });
}

function table(rows: Row[], log: string[], name: string) {
  const sorted = (list: Row[], orderBy?: { updatedAt?: "desc" }) =>
    orderBy?.updatedAt === "desc" ? [...list].sort((a, b) => +(b.updatedAt as Date) - +(a.updatedAt as Date)) : list;
  return {
    async findMany(args: { where?: Row; orderBy?: { updatedAt?: "desc" }; take?: number; select?: { checklist?: { where: Row } } }) {
      log.push(`${name}.findMany`);
      const found = sorted(rows.filter((r) => matches(r, args.where ?? {})), args.orderBy).slice(0, args.take);
      // A task brings along only the checklist items its select's where keeps, as Prisma does.
      const items = args.select?.checklist?.where;
      return items ? found.map((r) => ({ ...r, checklist: (r.checklist as Row[]).filter((i) => matches(i, items)) })) : found;
    },
    async count(args: { where?: Row }) {
      log.push(`${name}.count`);
      return rows.filter((r) => matches(r, args.where ?? {})).length;
    },
  };
}

type Data = { properties?: Row[]; tasks?: Row[]; deals?: Row[]; contacts?: Row[]; tenants?: Row[] };

function fakeDb(data: Data = {}) {
  const log: string[] = [];
  const db = {
    property: table(data.properties ?? [], log, "property"),
    task: table(data.tasks ?? [], log, "task"),
    deal: table(data.deals ?? [], log, "deal"),
    contact: table(data.contacts ?? [], log, "contact"),
    tenant: table(data.tenants ?? [], log, "tenant"),
    // The SQL in propertyKeyHits, read with its JS twin (lib/search-keys.ts lineHasProbe); search-keys.test.ts
    // and the database check hold the two together. The values are the probes' terms, kinds and texts.
    async $queryRaw(_sql: TemplateStringsArray, terms: number[], kinds: KeyProbe["kind"][], texts: string[]) {
      log.push("property.$queryRaw");
      return (data.properties ?? []).flatMap((p) => {
        if (p.archivedAt) return [];
        const lines = propertyLines(p as unknown as KeyedProperty);
        return texts.flatMap((text, k) => (lines.some((l) => lineHasProbe(l, { kind: kinds[k], text })) ? [{ id: p.id, term: terms[k] }] : []));
      });
    },
  } as unknown as SearchDb;
  return { db, log };
}

const day = (n: number) => new Date(Date.UTC(2026, 9, n));

const property = (id: string, address: string, extra: Row = {}): Row => ({
  id,
  address,
  llcOwner: "HG Buffalo Holding 1 LLC",
  unitCount: 4,
  units: [],
  photoUrl: null,
  archivedAt: null,
  updatedAt: day(1),
  ...extra,
});

const task = (id: string, title: string, status: TaskStatus, extra: Row = {}): Row => ({
  id,
  title,
  status,
  bucket: "Property",
  dueDate: null,
  assigneeName: null,
  updatedAt: day(1),
  property: { address: "767 Prospect Ave, Buffalo, NY 14213" },
  deal: null,
  assignee: null,
  assigneeContact: null,
  checklist: [],
  ...extra,
});

const deal = (id: string, address: string, status: string, extra: Row = {}): Row => ({
  id,
  address,
  status,
  theirPrice: null,
  convertedPropertyId: null,
  archivedAt: null,
  updatedAt: day(1),
  ...extra,
});

const contact = (id: string, fullName: string, extra: Row = {}): Row => ({
  id,
  fullName,
  company: null,
  tradeLinks: [],
  active: true,
  archivedAt: null,
  updatedAt: day(1),
  ...extra,
});

const ymd = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

type LeaseSpec = { id: string; address?: string; unit?: string | null; movesIn?: Date | null; movesOut?: Date | null };
const onLease = ({ id, address = "647 Prospect Ave, Buffalo, NY 14213", unit = "Front", movesIn = ymd(2020, 1, 1), movesOut = null }: LeaseSpec): Row => ({
  lease: { id, unitLabel: unit, movesIn, movesOut, property: { address } },
});

const tenant = (id: string, fullName: string, leases: Row[], extra: Row = {}): Row => ({
  id,
  fullName,
  email: null,
  phone: null,
  phoneE164: null,
  updatedAt: day(1),
  leases,
  ...extra,
});

const search = (db: SearchDb, q: string, extra: { type?: SearchType; limit?: number } = {}) =>
  runSearch(db, { q, ...extra });

const ids = (g: SearchGroup | undefined) => g?.rows.map((r) => r.id);
const group = (groups: SearchGroup[], type: SearchGroup["type"]) => groups.find((g) => g.type === type);

// ---------------------------------------------------------------------------
// Template rows
// ---------------------------------------------------------------------------

test("a Template task never comes back, in the rows or the total", async () => {
  const { db } = fakeDb({
    tasks: [
      task("live", "Coordinate closing time", "OPEN"),
      task("playbook", "Coordinate closing time", "OPEN", { bucket: "Template", property: null }),
      task("playbook-done", "Coordinate closing time", "DONE", { bucket: "Template", property: null }),
    ],
  });
  const { groups } = await search(db, "coordinate closing");
  const tasks = group(groups, "task");
  assert.deepEqual(ids(tasks), ["live"]);
  assert.equal(tasks?.total, 1);

  // Narrowed to tasks, and counted as "hits elsewhere" from another type, the same.
  assert.deepEqual(ids(group((await search(db, "coordinate closing", { type: "task" })).groups, "task")), ["live"]);
  const elsewhere = await search(db, "coordinate closing", { type: "deal" });
  assert.deepEqual(elsewhere.groups.map((g) => [g.type, g.total, g.rows.length]), [["task", 1, 0]]);
});

// A draft Claude saved isn't a task until a partner adds it (docs/specs/tasks-from-claude.md 6.2): search finds it
// nowhere, though its title, its property and its contractor would each match.
test("a draft from Claude never comes back: not in the rows, the totals, the counts elsewhere or Recent", async () => {
  const { db } = fakeDb({
    tasks: [task("live", "Fix gutters pulling off the back", "OPEN"), task("draft", "Fix gutters pulling off the back", "DRAFT"), task("done", "Fix gutters at the rear", "DONE")],
  });
  const tasks = group((await search(db, "fix gutters")).groups, "task");
  assert.deepEqual(ids(tasks)?.sort(), ["done", "live"]);
  assert.equal(tasks?.total, 2);
  assert.deepEqual(ids(group((await search(db, "fix gutters", { type: "task" })).groups, "task"))?.sort(), ["done", "live"]);
  const elsewhere = await search(db, "fix gutters", { type: "deal" });
  assert.deepEqual(elsewhere.groups.map((g) => [g.type, g.total, g.rows.length]), [["task", 2, 0]]);

  // Opened a moment ago (a partner looked at the draft's page): still not a Recent row.
  const recent = await answerRecent({ id: "u1" }, db, async () => [
    { kind: "TASK" as RecentKind, recordId: "draft" },
    { kind: "TASK" as RecentKind, recordId: "live" },
  ]);
  assert.equal(recent.status, 200);
  if (recent.status === 200) assert.deepEqual(recent.body.rows.map((r) => r.id), ["live"]);
});

test("the route source takes the Template filter from the shared where, not a copy of its own", () => {
  const source = readFileSync(join(__dirname, "..", "..", "..", "lib", "search-results.ts"), "utf8");
  assert.match(source, /paletteTaskWhere\(q\)/);
  assert.match(source, /listedTask/);
});

// ---------------------------------------------------------------------------
// Who may search
// ---------------------------------------------------------------------------

test("no signed-in staff user: 401, and nothing is read", async () => {
  const { db, log } = fakeDb({ tasks: [task("t", "Fix porch light", "OPEN")] });
  const answer = await answerSearch(null, new URLSearchParams({ q: "porch" }), db);
  assert.equal(answer.status, 401);
  assert.deepEqual(answer.body, { error: "signed-out" });
  assert.deepEqual(log, []);

  const recent = await answerRecent(null, db, async () => {
    throw new Error("read the recents of nobody");
  });
  assert.equal(recent.status, 401);
  assert.deepEqual(log, []);
});

test("a contractor's portal session is not a staff session, so it gets the 401", () => {
  // getCurrentUser() reads the staff cookie and verifies it with readSessionToken. The portal keeps its
  // own cookie, by name, and its token is a random string: neither can pass for a staff session.
  assert.notEqual(PORTAL_COOKIE_HTTP, "hgos_session");
  assert.notEqual(PORTAL_COOKIE_HTTPS, "hgos_session");
  const secret = "test-secret-test-secret-test-secret";
  assert.equal(readSessionToken(newToken(), { secret, now: Date.now() }), null);
  const staff = signSessionToken("zack@hg.test", { secret, now: Date.now(), ttlMs: 60_000 });
  assert.equal(readSessionToken(staff, { secret, now: Date.now() })?.email, "zack@hg.test");
});

test("both routes ask who is calling before they answer anything", () => {
  for (const file of [["route.ts"], ["recent", "route.ts"]]) {
    const source = readFileSync(join(__dirname, ...file), "utf8");
    assert.match(source, /getCurrentUser/, `${file.join("/")} checks the staff session`);
    assert.ok(
      source.indexOf("getCurrentUser()") < source.search(/answer(Search|Recent)\(/),
      `${file.join("/")} looks up the user before it answers`,
    );
    assert.doesNotMatch(source, /getPortalPrincipal|requirePortalPrincipal/);
  }
});

// ---------------------------------------------------------------------------
// The answer
// ---------------------------------------------------------------------------

test("under two characters, nothing is searched", async () => {
  const { db, log } = fakeDb({ properties: [property("p", "767 Prospect Ave")] });
  assert.deepEqual(await search(db, "7"), { groups: [] });
  assert.deepEqual(await search(db, " - . "), { groups: [] });
  assert.deepEqual(log, []);
});

test("groups come in a fixed order, four rows each, with every match counted", async () => {
  const many = Array.from({ length: 6 }, (_, i) => task(`t${i}`, `Roof check ${i}`, "OPEN", { updatedAt: day(i + 1), property: null }));
  const { db } = fakeDb({
    properties: [property("p1", "767 Prospect Ave, Buffalo, NY 14213")],
    tasks: many,
    deals: [deal("d1", "99 Prospect Ave, Buffalo, NY 14213", "2 - Medium", { theirPrice: "425000" })],
    contacts: [contact("c1", "Ana Prospect")],
  });
  const { groups } = await search(db, "prospect");
  assert.deepEqual(groups.map((g) => g.type), ["property", "deal", "contractor"]);

  const roofs = (await search(db, "roof")).groups;
  assert.deepEqual(roofs.map((g) => [g.type, g.total, g.rows.length]), [["task", 6, 4]]);
});

test("the order is Properties, Tasks, Deals, Contractors when all four match", async () => {
  const { db } = fakeDb({
    properties: [property("p1", "1 Maple St")],
    tasks: [task("t1", "Maple tree", "OPEN")],
    deals: [deal("d1", "2 Maple St", "5 - TBD")],
    contacts: [contact("c1", "Maple Co")],
  });
  assert.deepEqual((await search(db, "maple")).groups.map((g) => g.type), ["property", "task", "deal", "contractor"]);
});

test("rows carry what to choose by", async () => {
  const { db } = fakeDb({
    properties: [property("p1", "767 Prospect Ave, Buffalo, NY 14213", { units: [{ label: "1" }, { label: "2" }] })],
    tasks: [
      task("t1", "Fix porch light", "REVIEW", {
        dueDate: day(30),
        assignee: { name: "Zack", email: "z@hg.test" },
      }),
      task("t2", "Late one", "OPEN", { dueDate: new Date(Date.UTC(2020, 0, 2)), assigneeContact: { fullName: "Luis Ortiz" } }),
    ],
    deals: [deal("d1", "99 Prospect Ave, Buffalo, NY 14213", "CLOSED!", { theirPrice: "425000" })],
    contacts: [contact("c1", "Ana Prospect", { company: "Prospect Plumbing", tradeLinks: [{ trade: { id: "tr1", name: "Plumbing" } }], active: false })],
  });
  const { groups } = await search(db, "prospect");
  assert.deepEqual(group(groups, "property")?.rows[0], {
    type: "property",
    id: "p1",
    href: "/properties/p1",
    title: "767 Prospect Ave",
    units: 2,
    owner: "HG Buffalo Holding 1 LLC",
    photoUrl: null,
  });
  assert.deepEqual(group(groups, "deal")?.rows[0], {
    type: "deal",
    id: "d1",
    href: "/deals/d1",
    title: "99 Prospect Ave",
    stage: "CLOSED!",
    asking: "425000",
  });
  assert.deepEqual(group(groups, "contractor")?.rows[0], {
    type: "contractor",
    id: "c1",
    href: "/contractors/c1",
    title: "Ana Prospect",
    trade: "Plumbing",
    company: "Prospect Plumbing",
    active: false,
  });

  const tasks = (await search(db, "prospect")).groups.find((g) => g.type === "task")!.rows as TaskSearchRow[];
  const porch = tasks.find((t) => t.id === "t1")!;
  assert.deepEqual(
    { place: porch.place, due: porch.due, overdue: porch.overdue, assignee: porch.assignee, status: porch.status },
    { place: "767 Prospect Ave", due: "2026-10-30", overdue: porch.overdue, assignee: { name: "Zack", contractor: false }, status: "REVIEW" },
  );
  assert.equal(porch.overdue, false, "Review is never overdue");
  const late = tasks.find((t) => t.id === "t2")!;
  assert.equal(late.overdue, true);
  assert.deepEqual(late.assignee, { name: "Luis Ortiz", contractor: true });
});

test("a task's checklist finds it, and the row names the item when nothing it shows holds the word", async () => {
  const { db } = fakeDb({
    tasks: [
      task("turnover", "Unit turnover", "OPEN", {
        updatedAt: day(5),
        checklist: [{ title: "Paint the bedroom" }, { title: "Replace smoke detectors" }, { title: "Test smoke and CO alarms" }],
      }),
      task("smoke", "Replace smoke detectors", "OPEN", { updatedAt: day(1) }),
      task("other", "Fix porch light", "OPEN", { checklist: [{ title: "Buy bulbs" }] }),
    ],
  });
  const rows = async (q: string, type?: SearchType) => group((await search(db, q, { type })).groups, "task")?.rows as TaskSearchRow[] | undefined;

  const smoke = (await rows("smoke"))!;
  // The title hit ranks first; the checklist hit follows and says which item it was.
  assert.deepEqual(smoke.map((r) => r.id), ["smoke", "turnover"]);
  assert.equal(smoke[0].matched, undefined, "the title shows the word");
  assert.deepEqual(smoke[1].matched, { unit: null, label: "Checklist", value: "Replace smoke detectors", code: false, more: 0 });
  assert.equal(smoke[1].href, "/tasks/turnover");

  // The item holding the most words wins; words in the address don't need one.
  assert.equal((await rows("smoke alarms"))![0].matched?.value, "Test smoke and CO alarms");
  assert.equal((await rows("prospect bedroom"))![0].matched?.value, "Paint the bedroom");
  // Every word in what the row shows: no item named.
  assert.equal((await rows("unit turnover"))![0].matched, undefined);
  // Narrowed to tasks, and counted from another type, the same.
  assert.deepEqual((await rows("bulbs", "task"))?.map((r) => r.id), ["other"]);
  const elsewhere = await search(db, "bulbs", { type: "deal" });
  assert.deepEqual(elsewhere.groups.map((g) => [g.type, g.total, g.rows.length]), [["task", 1, 0]]);
});

test("a property row carries its front photo once one is set", async () => {
  const url = "https://abc.public.blob.vercel-storage.com/properties/p1/photo/front.jpg";
  const { db } = fakeDb({ properties: [property("p1", "767 Prospect Ave, Buffalo, NY 14213", { photoUrl: url })] });
  const { groups } = await search(db, "prospect");
  assert.equal((group(groups, "property")?.rows[0] as { photoUrl: string | null }).photoUrl, url);
});

test("live work ranks first: an open task before a done one, an active contractor before an inactive one", async () => {
  const { db } = fakeDb({
    tasks: [
      task("done", "Replace smoke detectors", "DONE", { updatedAt: day(20) }),
      task("canceled", "Replace smoke detectors", "CANCELED", { updatedAt: day(25) }),
      task("open", "Replace smoke detectors", "IN_PROGRESS", { updatedAt: day(2) }),
    ],
    deals: [deal("pass", "5 Oak St", "Pass", { updatedAt: day(9) }), deal("high", "7 Oak St", "1 - High", { updatedAt: day(1) })],
    contacts: [contact("gone", "Oak Roofing", { active: false, updatedAt: day(9) }), contact("here", "Oak Painting", { updatedAt: day(1) })],
  });
  assert.deepEqual(ids(group((await search(db, "smoke")).groups, "task")), ["open", "done", "canceled"]);
  const oak = (await search(db, "oak")).groups;
  assert.deepEqual(ids(group(oak, "deal")), ["high", "pass"]);
  assert.deepEqual(ids(group(oak, "contractor")), ["here", "gone"]);
});

test("narrowed to one type: up to 20 rows, and when it has none the types that do come back with totals", async () => {
  const tasks = Array.from({ length: 25 }, (_, i) => task(`t${i}`, `Check ${i}`, "OPEN", { updatedAt: day((i % 25) + 1) }));
  const { db } = fakeDb({ tasks, deals: [deal("d1", "3 Check St", "5 - TBD"), deal("d2", "4 Check St", "5 - TBD")] });
  const scoped = await search(db, "check", { type: "task" });
  assert.equal(scoped.groups.length, 1);
  assert.equal(scoped.groups[0].rows.length, 20);
  assert.equal(scoped.groups[0].total, 25);
  assert.equal((await search(db, "check", { type: "task", limit: 6 })).groups[0].rows.length, 6);
  assert.equal((await search(db, "check", { type: "task", limit: 500 })).groups[0].rows.length, 20);

  const none = await search(db, "check", { type: "contractor" });
  assert.deepEqual(none.groups.map((g) => [g.type, g.total, g.rows.length]), [["task", 25, 0], ["deal", 2, 0]]);
  assert.deepEqual((await search(db, "zzzz", { type: "contractor" })).groups, []);
});

test("searching everything, a closed deal already converted into a shown property folds into it", async () => {
  const { db } = fakeDb({
    properties: [property("p1", "88 Elm St, Buffalo, NY")],
    deals: [
      deal("closed", "88 Elm St, Buffalo, NY", "CLOSED!", { convertedPropertyId: "p1" }),
      deal("other", "88 Elm Ter", "5 - TBD"),
    ],
  });
  const all = (await search(db, "88 elm")).groups;
  assert.deepEqual(ids(group(all, "deal")), ["other"]);
  assert.equal(group(all, "deal")?.total, 1, "the group counts what it shows, so no row hides behind its total");
  const scoped = (await search(db, "88 elm", { type: "deal" })).groups;
  assert.deepEqual(ids(group(scoped, "deal"))?.sort(), ["closed", "other"]);
  assert.equal(group(scoped, "deal")?.total, 2, "the Deals scope still holds both");
});

test("a group whose every deal folded into a property is left out of All", async () => {
  const { db } = fakeDb({
    properties: [property("p1", "88 Elm St, Buffalo, NY")],
    deals: [deal("closed", "88 Elm St, Buffalo, NY", "CLOSED!", { convertedPropertyId: "p1" })],
  });
  const all = (await search(db, "88 elm")).groups;
  assert.deepEqual(all.map((g) => g.type), ["property"]);
  assert.deepEqual(ids(group((await search(db, "88 elm", { type: "deal" })).groups, "deal")), ["closed"]);
});

test("only a CLOSED! deal folds: one still being worked keeps its row beside its property", async () => {
  const { db } = fakeDb({
    properties: [property("p1", "88 Elm St, Buffalo, NY")],
    deals: [deal("open", "88 Elm St, Buffalo, NY", "2 - Medium", { convertedPropertyId: "p1" })],
  });
  const all = (await search(db, "88 elm")).groups;
  assert.deepEqual(ids(group(all, "deal")), ["open"]);
  assert.equal(group(all, "deal")?.total, 1);
});

test("parseSearchParams: type and limit are checked", () => {
  assert.deepEqual(parseSearchParams(new URLSearchParams("q= roof &type=task&limit=7")), { q: "roof", type: "task", limit: 7 });
  assert.deepEqual(parseSearchParams(new URLSearchParams("q=roof")), { q: "roof", type: undefined, limit: undefined });
  assert.deepEqual(parseSearchParams(new URLSearchParams("type=widget")), { error: "bad-type" });
});

test("the query is bounded: a pasted page of text costs what a title does", async () => {
  // 400 distinct words took 1,153 ms and a 5,000-character term 722 ms, against ~100 ms for a normal query.
  const words = Array.from({ length: 400 }, (_, i) => `w${i}`).join(" ");
  const long = new URLSearchParams({ q: words });
  const parsed = parseSearchParams(long);
  assert.ok(!("error" in parsed));
  assert.ok(parsed.q.length <= MAX_QUERY, `${parsed.q.length} characters`);
  assert.ok(words.startsWith(parsed.q));
  const one = parseSearchParams(new URLSearchParams({ q: "x".repeat(5000) }));
  assert.equal("q" in one ? one.q.length : -1, MAX_QUERY);

  // runSearch bounds it too, whoever calls it: no spelling sent to the database is longer than the cap.
  const seen: string[] = [];
  const record = (args: unknown) =>
    JSON.stringify(args, (key, value) => {
      if (key === "contains" && typeof value === "string") seen.push(value);
      return value;
    });
  const recording = { findMany: async (args: unknown) => (record(args), []), count: async (args: unknown) => (record(args), 0) };
  // The hidden-field probes go to the SQL as values, and count too.
  const $queryRaw = async (_sql: TemplateStringsArray, _terms: number[], _kinds: string[], texts: string[]) => (seen.push(...texts), []);
  const db = { property: recording, task: recording, deal: recording, contact: recording, tenant: recording, $queryRaw } as unknown as SearchDb;
  await runSearch(db, { q: "y".repeat(5000) });
  assert.ok(seen.length > 0);
  assert.ok(seen.every((s) => s.length <= MAX_QUERY), `longest spelling ${Math.max(...seen.map((s) => s.length))}`);
});

test("a bad type is a 400 and a database error is a 500 that is logged, not shown", async () => {
  const { db } = fakeDb();
  const staff = { id: "u1" };
  assert.equal((await answerSearch(staff, new URLSearchParams("q=roof&type=widget"), db)).status, 400);
  assert.equal((await answerSearch(staff, new URLSearchParams("q=roof"), db)).status, 200);

  const broken = { property: { findMany: async () => { throw new Error("db is down"); }, count: async () => 0 } } as unknown as SearchDb;
  const seen: unknown[] = [];
  const failed = await answerSearch(staff, new URLSearchParams("q=roof"), broken, (e) => seen.push(e));
  assert.equal(failed.status, 500);
  assert.deepEqual(failed.body, { error: "failed" });
  assert.equal(seen.length, 1);
});

// ---------------------------------------------------------------------------
// Recent
// ---------------------------------------------------------------------------

test("recent: newest first, records deleted since and Template tasks skipped, five shown", async () => {
  const { db } = fakeDb({
    properties: [property("p1", "767 Prospect Ave, Buffalo"), property("p2", "647 Prospect Ave, Buffalo")],
    tasks: [task("t1", "Fix porch light", "OPEN"), task("tpl", "Playbook step", "OPEN", { bucket: "Template" })],
    deals: [deal("d1", "99 Prospect Ave", "2 - Medium")],
    contacts: [contact("c1", "Luis Ortiz")],
  });
  const entries: { kind: RecentKind; recordId: string }[] = [
    { kind: "TASK", recordId: "tpl" },
    { kind: "PROPERTY", recordId: "gone" },
    { kind: "DEAL", recordId: "d1" },
    { kind: "TASK", recordId: "t1" },
    { kind: "CONTACT", recordId: "c1" },
    { kind: "PROPERTY", recordId: "p2" },
    { kind: "PROPERTY", recordId: "p1" },
  ];
  const answer = await answerRecent({ id: "u1" }, db, async (userId) => {
    assert.equal(userId, "u1");
    return entries;
  });
  assert.equal(answer.status, 200);
  if (answer.status !== 200) return;
  assert.deepEqual(
    answer.body.rows.map((r) => `${r.type}:${r.id}`),
    ["deal:d1", "task:t1", "contractor:c1", "property:p2", "property:p1"],
  );
});

test("recent: nothing opened yet is an empty list, and a failed read is a 500", async () => {
  const { db, log } = fakeDb();
  const empty = await answerRecent({ id: "u1" }, db, async () => []);
  assert.deepEqual(empty, { status: 200, body: { rows: [] } });
  assert.deepEqual(log, [], "no kind to look up, no query");

  const failed = await answerRecent({ id: "u1" }, db, async () => {
    throw new Error("db is down");
  });
  assert.equal(failed.status, 500);
});

test("an archived property, deal or contractor is never found, counted or recent", async () => {
  const gone = { archivedAt: day(20) };
  const { db } = fakeDb({
    properties: [property("p1", "767 Prospect Ave, Buffalo"), property("p-gone", "765 Prospect Ave, Buffalo", gone)],
    deals: [deal("d1", "99 Prospect Ave", "2 - Medium"), deal("d-gone", "41 Prospect Ave", "1 - High", gone)],
    contacts: [contact("c1", "Prospect Plumbing"), contact("c-gone", "Prospect Painting", gone)],
  });
  const { groups } = await search(db, "prospect");
  assert.deepEqual(ids(group(groups, "property")), ["p1"]);
  assert.equal(group(groups, "property")?.total, 1);
  assert.deepEqual(ids(group(groups, "deal")), ["d1"]);
  assert.equal(group(groups, "deal")?.total, 1);
  assert.deepEqual(ids(group(groups, "contractor")), ["c1"]);
  assert.equal(group(groups, "contractor")?.total, 1);

  // Narrowed to a type with nothing live, the others' totals leave the archived ones out too.
  const only = await search(db, "painting", { type: "property" });
  assert.deepEqual(only.groups, []);

  const recent = await answerRecent({ id: "u1" }, db, async () => [
    { kind: "PROPERTY", recordId: "p-gone" },
    { kind: "DEAL", recordId: "d-gone" },
    { kind: "CONTACT", recordId: "c-gone" },
    { kind: "DEAL", recordId: "d1" },
  ]);
  assert.equal(recent.status, 200);
  if (recent.status !== 200) return;
  assert.deepEqual(recent.body.rows.map((r) => r.id), ["d1"]);
});

// ---------------------------------------------------------------------------
// Tenants
// ---------------------------------------------------------------------------

const tenantRows = (g: SearchGroup | undefined) => (g?.rows ?? []) as TenantSearchRow[];

test("a tenant is found by name, phone, email, or the address or unit of their lease", async () => {
  const { db } = fakeDb({
    tenants: [
      tenant("t1", "Dana Whitfield", [onLease({ id: "L1" })], {
        phone: "716-555-1234",
        phoneE164: "+17165551234",
        email: "dana@example.com",
      }),
      tenant("t2", "Omar Reyes", [onLease({ id: "L2", address: "12 Elmwood Ave, Buffalo, NY 14201", unit: "Upper" })]),
    ],
  });
  const found = async (q: string) => ids(group((await search(db, q)).groups, "tenant")) ?? [];
  assert.deepEqual(await found("whitfield"), ["t1"]);
  assert.deepEqual(await found("dana whit"), ["t1"]);
  assert.deepEqual(await found("555-1234"), ["t1"]);
  assert.deepEqual(await found("7165551234"), ["t1"]);
  assert.deepEqual(await found("dana@example"), ["t1"]);
  assert.deepEqual(await found("prospect"), ["t1"]);
  assert.deepEqual(await found("prospect front"), ["t1"]);
  assert.deepEqual(await found("elmwood"), ["t2"]);
  assert.deepEqual(await found("upper"), ["t2"]);
  assert.deepEqual(await found("whitfield elmwood"), []);
});

test("a tenant row says where they live and opens that lease", async () => {
  const { db } = fakeDb({
    tenants: [
      tenant("t1", "Dana Whitfield", [
        onLease({ id: "old", unit: "Back", movesIn: ymd(2018, 1, 1), movesOut: ymd(2019, 12, 31) }),
        onLease({ id: "now", unit: "Front", movesIn: ymd(2020, 1, 1) }),
        onLease({ id: "next", unit: "Upper", movesIn: ymd(2999, 1, 1) }),
      ]),
    ],
  });
  const [row] = tenantRows(group((await search(db, "dana")).groups, "tenant"));
  assert.equal(row.href, "/tenants/now");
  assert.equal(row.home, "647 Prospect Ave · Front");
  assert.equal(row.past, false);
});

test("with no current lease, the next one shows, else the latest past one", async () => {
  const upcoming = { id: "next", movesIn: ymd(2999, 1, 1) };
  const { db } = fakeDb({
    tenants: [
      tenant("up", "Una Upcoming", [onLease({ id: "a", movesIn: ymd(2999, 6, 1) }), onLease({ ...upcoming, unit: "Sooner" })]),
      tenant("pa", "Paul Past", [
        onLease({ id: "p1", unit: "Back", movesIn: ymd(2015, 1, 1), movesOut: ymd(2016, 1, 1) }),
        onLease({ id: "p2", unit: "Front", movesIn: ymd(2017, 1, 1), movesOut: ymd(2019, 1, 1) }),
      ]),
    ],
  });
  const [up] = tenantRows(group((await search(db, "upcoming")).groups, "tenant"));
  assert.equal(up.href, "/tenants/next");
  assert.equal(up.past, false);
  const [pa] = tenantRows(group((await search(db, "paul")).groups, "tenant"));
  assert.equal(pa.href, "/tenants/p2");
  assert.equal(pa.past, true);
});

test("a past tenant ranks after a current one, even when the name matches better", async () => {
  const { db } = fakeDb({
    tenants: [
      tenant("gone", "Sam Lee", [onLease({ id: "g", movesIn: ymd(2015, 1, 1), movesOut: ymd(2016, 1, 1) })], { updatedAt: day(9) }),
      tenant("here", "Pat Samuels", [onLease({ id: "h" })], { updatedAt: day(1) }),
    ],
  });
  const tenants = group((await search(db, "sam")).groups, "tenant");
  assert.deepEqual(ids(tenants), ["here", "gone"]);
});

test("a tenant on no lease has no page to open, so no row", async () => {
  const { db } = fakeDb({ tenants: [tenant("t1", "Dana Whitfield", [])] });
  assert.equal(group((await search(db, "dana")).groups, "tenant"), undefined);
});

test("Tenants come right after Properties", async () => {
  const { db } = fakeDb({
    properties: [property("p1", "647 Prospect Ave, Buffalo, NY 14213")],
    tasks: [task("t1", "Prospect gutters", "OPEN")],
    tenants: [tenant("n1", "Dana Prospect", [onLease({ id: "L1" })])],
    contacts: [contact("c1", "Ana Prospect")],
  });
  assert.deepEqual((await search(db, "prospect")).groups.map((g) => g.type), ["property", "tenant", "task", "contractor"]);
});

// ---------------------------------------------------------------------------
// Hidden fields (docs/specs/search-deeper-fields.md)
// ---------------------------------------------------------------------------

const prospect = (extra: Row = {}) =>
  property("p1", "767 Prospect Ave, Buffalo, NY 14213", {
    units: [
      {
        id: "u1",
        label: "Upper",
        lockboxCode: "4521",
        utilities: { nationalGridAcct: "1607524355", nationalFuelAcct: "9258618-10", waterAcct: "Meter - 05179975", nationalGridAutopay: "TENANT" },
        equipment: [
          { type: "Water Heater", model: "RG240S6N" },
          { type: "Refrigerator", model: "WRT518S7FM04" },
        ],
      },
      {
        label: "Lower",
        utilities: { nationalFuelAcct: "9291272-09\n(Meter #740347)" },
        equipment: [
          { type: "Refrigerator", model: "253.64722406" },
          { type: "Oven", model: "" },
        ],
      },
    ],
    ...extra,
  });

const propertyRows = async (db: SearchDb, q: string) => group((await search(db, q)).groups, "property")?.rows ?? [];

test("a property is found by an equipment model number, and the row names the unit and lands on the line", async () => {
  const { db } = fakeDb({ properties: [prospect(), property("p2", "118 Congress St")] });
  const [row, ...rest] = await propertyRows(db, "rg240");
  assert.equal(rest.length, 0);
  assert.deepEqual(row, {
    type: "property",
    id: "p1",
    href: "/properties/p1?find=u1.equipment.0",
    title: "767 Prospect Ave",
    units: 2,
    owner: "HG Buffalo Holding 1 LLC",
    photoUrl: null,
    matched: { unit: "Upper", label: "Water Heater", value: "RG240S6N", code: true, more: 0 },
  });
});

test("utility account numbers match with or without their dashes, spaces and leading zeros", async () => {
  const { db } = fakeDb({ properties: [prospect()] });
  for (const q of ["9258618-10", "925861810", "9258618 10", "1607524355", "05179975", "5179975"]) {
    assert.deepEqual((await propertyRows(db, q)).map((r) => r.id), ["p1"], q);
  }
  const fuel = (await propertyRows(db, "925861810"))[0] as { matched?: unknown; href: string };
  assert.deepEqual(fuel.matched, { unit: "Upper", label: "National Fuel", value: "9258618-10", code: true, more: 0 });
  assert.equal(fuel.href, "/properties/p1?find=u1.utilities.nationalFuelAcct");

  // A note inside the field finds the unit too, and the row shows the line that matched. A unit saved before ids
  // existed lands by its place in the list.
  const meter = (await propertyRows(db, "740347"))[0] as { matched?: { unit: string; value: string }; href: string };
  assert.deepEqual([meter.matched?.unit, meter.matched?.value], ["Lower", "(Meter #740347)"]);
  assert.equal(meter.href, "/properties/p1?find=unit-at-1.utilities.nationalFuelAcct");
});

test("a short number, a word without a digit, a lockbox code and the autopay fields never match", async () => {
  const { db } = fakeDb({ properties: [prospect()] });
  for (const q of ["160", "tenant", "4521"]) assert.deepEqual(await propertyRows(db, q), [], q);
});

test("a number split by dots or spaces is read whole: Kenmore's 253.64722406", async () => {
  const { db } = fakeDb({ properties: [prospect()] });
  const [row] = (await propertyRows(db, "253.64722406")) as { matched?: { unit: string; value: string } }[];
  assert.deepEqual([row?.matched?.unit, row?.matched?.value], ["Lower", "253.64722406"]);
});

test("equipment type words and everyday names find the building, with the model in the row", async () => {
  const { db } = fakeDb({ properties: [prospect(), property("p2", "118 Congress St")] });
  const [fridge] = (await propertyRows(db, "prospect fridge")) as { matched?: unknown; href: string }[];
  assert.deepEqual(fridge.matched, { unit: "Upper", label: "Refrigerator", value: "WRT518S7FM04", code: true, more: 1 });
  assert.equal(fridge.href, "/properties/p1?find=u1.equipment.1");

  const [heater] = (await propertyRows(db, "hot water tank")) as { matched?: { label: string } }[];
  assert.equal(heater.matched?.label, "Water Heater");
  const [stove] = (await propertyRows(db, "stove")) as { matched?: unknown }[];
  assert.deepEqual(stove.matched, { unit: "Lower", label: "Oven", value: "", code: false, more: 0 });
  assert.deepEqual(await propertyRows(db, "ov"), [], "two letters are too few for a type");
});

test("loan and policy numbers, the lender, servicer and insurer find the property and land on their section", async () => {
  const { db } = fakeDb({
    properties: [prospect({ loanNumber: "0012-345678", lender: "Vontive", loanServicer: "Fay Servicing", insurancePolicyNo: "88-1203", insuranceCarrier: "Erie" })],
  });
  const one = async (q: string) => (await propertyRows(db, q))[0] as { matched?: unknown; href: string } | undefined;
  assert.deepEqual((await one("12345678"))?.matched, { unit: null, label: "Loan", value: "0012-345678", code: true, more: 0 });
  assert.equal((await one("12345678"))?.href, "/properties/p1?find=loanNumber");
  assert.deepEqual((await one("881203"))?.matched, { unit: null, label: "Policy", value: "88-1203", code: true, more: 0 });
  assert.deepEqual((await one("vontive"))?.matched, { unit: null, label: "Lender", value: "Vontive", code: false, more: 0 });
  assert.equal((await one("fay servicing"))?.href, "/properties/p1?find=loanServicer");
  assert.deepEqual((await one("erie"))?.matched, { unit: null, label: "Insurer", value: "Erie", code: false, more: 0 });
});

test("a word in the address leaves the row as it was", async () => {
  const { db } = fakeDb({ properties: [prospect()] });
  const [row] = await propertyRows(db, "767 prospect");
  assert.equal(row.href, "/properties/p1");
  assert.equal("matched" in row, false);
});

test("an archived property is never found by its hidden fields", async () => {
  const { db } = fakeDb({ properties: [prospect({ archivedAt: day(2) })] });
  assert.deepEqual(await propertyRows(db, "rg240"), []);
});

test("a type with no match counts a property found by a model number among the others", async () => {
  const { db } = fakeDb({ properties: [prospect()] });
  const { groups } = await search(db, "rg240", { type: "deal" });
  assert.deepEqual(groups.map((g) => [g.type, g.total, g.rows.length]), [["property", 1, 0]]);
});

test("a contractor is found by phone, typed any way, or by email, and the row says which", async () => {
  const { db } = fakeDb({
    contacts: [
      contact("c1", "Luis Ortiz", { phone: "716-555-0142", phoneE164: "+17165550142", email: "luis@ortizplumbing.com", tradeLinks: [{ trade: { id: "t", name: "Plumbing" } }] }),
      contact("c2", "Ana Prospect", { phone: "716-555-0199", phoneE164: "+17165550199" }),
      // Imported before phoneE164 was written: the shown phone alone.
      contact("c3", "Jose Alvarez", { phone: "716-853-9547", phoneE164: null }),
    ],
  });
  const rows = async (q: string) => group((await search(db, q)).groups, "contractor")?.rows ?? [];
  for (const q of ["(716) 555-0142", "716-555-0142", "7165550142", "555-0142"]) {
    const found = (await rows(q)) as { id: string; matched?: unknown }[];
    assert.deepEqual(found.map((r) => r.id), ["c1"], q);
    assert.deepEqual(found[0].matched, { unit: null, label: "Phone", value: "716-555-0142", code: true, more: 0 }, q);
  }
  for (const q of ["(716) 853-9547", "716 853 9547", "7168539547", "8539547"]) {
    assert.deepEqual((await rows(q)).map((r) => r.id), ["c3"], q);
  }
  const [email] = (await rows("ortizplumbing")) as { matched?: unknown }[];
  assert.deepEqual(email.matched, { unit: null, label: "Email", value: "luis@ortizplumbing.com", code: false, more: 0 });
  const [byName] = await rows("luis plumbing");
  assert.equal("matched" in byName, false, "the name and trade are on the row already");
});

test("a tenant's phone typed with parentheses finds them", async () => {
  const { db } = fakeDb({
    tenants: [tenant("t1", "Dana Lee", [onLease({ id: "l1" })], { phone: "716-555-1234", phoneE164: "+17165551234" })],
  });
  const found = group((await search(db, "(716) 555-1234")).groups, "tenant");
  assert.deepEqual(ids(found), ["t1"]);
});
