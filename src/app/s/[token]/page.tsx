import type { Metadata } from "next";
import { Badge } from "@/components/ui";
import { shortAddress } from "@/lib/normalize";
import { specForLink } from "@/lib/specs/queries";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: { absolute: "Scope of work | HG Capital Partners" },
  robots: { index: false, follow: false },
  // The link is the key: never hand it to another site in a Referer.
  referrer: "no-referrer",
};

/**
 * The contractor link (docs/specs/deal-specs.md, S5): a deal's scope of work, public like the crew link at /j/<token>
 * (src/proxy.ts doesn't match /s, so nothing asks for a sign-in). The address, then each filled category with its
 * lines and "Optional" on the optional ones. No prices, estimate or timeline. A token we never made, or a link that
 * is off, reads the same short line.
 */
export default async function ScopeLinkPage({ params }: PageProps<"/s/[token]">) {
  const { token } = await params;
  const scope = await specForLink(token);
  if (!scope) {
    return (
      <main className="mx-auto flex max-w-2xl flex-col items-center px-4 py-20 text-center sm:px-6 lg:px-8">
        <h1 className="text-title text-balance text-foreground">This link is off. Ask HG Capital for a new one.</h1>
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
      <h1 className="text-title text-balance text-foreground">{shortAddress(scope.address) || scope.address} · Scope of work</h1>
      <div className="mt-8 space-y-8">
        {scope.categories.map((c) => (
          <section key={c.name}>
            <h2 className="text-label text-foreground">{c.name}</h2>
            <ul className="mt-2 divide-y divide-border">
              {c.lines.map((l, i) => (
                <li key={i} className="flex items-start gap-2 py-2 text-body text-foreground">
                  <span className="min-w-0 flex-1 break-words">{l.text}</span>
                  {l.optional && <Badge className="mt-0.5 shrink-0">Optional</Badge>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}
