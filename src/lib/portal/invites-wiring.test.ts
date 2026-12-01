import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Both ways of joining record the first sign-in inside the transaction that
 * makes the login, before the session starts, read from source as the repo's
 * other wiring tests do. The write itself is covered on Postgres by
 * join-sign-in.pg.test.ts. Without it, job emails never start for someone
 * who joined (job-emails.ts waits for lastSignInAt).
 */
const src = readFileSync(new URL("./invites.ts", import.meta.url), "utf8");

function body(name: string): string {
  const start = src.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, `${name} is in invites.ts`);
  const next = src.indexOf("\nexport ", start + 1);
  return src.slice(start, next < 0 ? undefined : next);
}

for (const [name, via] of [
  ["acceptInvite", "invite"],
  ["signUpWithLink", "link"],
] as const) {
  test(`${name} records the first sign-in with the login it makes`, () => {
    const fn = body(name);
    const made = fn.indexOf(`via: "${via}" });`);
    const recorded = fn.indexOf(`await recordJoinSignInIn(tx, `);
    const session = fn.indexOf("await startPortalSession(accountId);");
    assert.ok(made >= 0 && recorded > made, "recorded after the login is made, in the same transaction");
    assert.match(fn.slice(recorded), new RegExp(`^await recordJoinSignInIn\\(tx, [^;]*, "${via}"\\);`));
    assert.ok(session > recorded, "before the session starts");
  });
}
