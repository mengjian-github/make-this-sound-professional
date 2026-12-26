// /pricing/ — the pricing page the contract defines: the plan grid carries
// one card per plan from the pricing contract (Free, Pro monthly/yearly,
// Team monthly/yearly) with the entry offer (Pro, $0 today) featured, then
// the comparison table and the FAQ from content. Every price is the
// contract's number. The site launches free first: the paid plans are
// shown with their checkout controls; every tier for sale links to the
// site's own /api/pay/checkout route with its tier id.
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { SiteEvents } from "@/components/SiteEvents";
import { Faq, Plans, PlanCard, Section } from "@/components/Layout";
import { DocTitle, DocTable as TableBlock } from "./pages";

// The checkout call to action for one tier: a link to the site's own
// checkout route, marked data-shipsite-checkout with the tier id. The
// Worker turns it into the payment platform's hosted checkout.
function CheckoutLink({ plan, children }: { plan: string; children: string }) {
  return (
    <a className="ss-primary ss-cta" href={`/api/pay/checkout?plan=${plan}`} data-shipsite-checkout data-product={plan}>
      {children}
    </a>
  );
}

export default function PricingPage({ content }: { content: any }) {
  const hero = content.hero;
  const sections = content.sections ?? [];
  const plans = sections.find((s: any) => s.id === "plans");
  const comparison = sections.find((s: any) => s.id === "comparison");
  const trustLine = sections.find((s: any) => s.id === "trust-line");
  const example = sections.find((s: any) => s.id === "example");
  const faq = content.faq ?? [];

  return (
    <>
      <SiteEvents />
      <SiteHeader />
      <main id="main" data-page="pricing" tabIndex={-1}>
        <DocTitle h1={content.h1} lede={hero?.description} />

        <Section id="plans" title={plans?.title ?? "Plans"} lead={plans?.body || undefined}>
          <Plans
            periods={{ month: "Monthly", year: "Yearly", label: "Billing period" }}
            defaultPeriod="month"
          >
            <PlanCard
              name="Free"
              price="$0"
              period="/month"
              terms="No card, no sign-in, no monthly quota."
              features={[
                "Every audience and tone preset",
                "Compare changes, undo, copy and TXT export",
                "Save 1 preset of your own",
              ]}
              action={
                <a className="ss-primary ss-cta" href="/#rewrite">
                  Rewrite a message
                </a>
              }
            />
            <PlanCard
              name="Pro"
              price="$0"
              period="today"
              terms="7-day free trial. Cancel anytime."
              featured
              features={[
                "Everything in Free, still on your device",
                "Save up to 20 style presets",
                "Up to 3 custom rule sets applied on every rewrite",
                "Sync presets and rules across your devices with an account",
              ]}
              action={<CheckoutLink plan="pro">Start the 7-day free trial</CheckoutLink>}
            />
            <PlanCard
              name="Pro yearly"
              price="$7.50"
              period="/month"
              terms="Billed $90 yearly. Save 17% against monthly."
              billing="year"
              features={[
                "The same Pro entitlements",
                "20 saved presets, 3 custom rule sets",
                "Cross-device sync",
              ]}
              action={<CheckoutLink plan="pro-annual">Get Pro yearly</CheckoutLink>}
            />
            <PlanCard
              name="Team"
              price="$19"
              period="/month"
              terms="Cancel anytime."
              features={[
                "Everything in Pro",
                "Shared rule library for up to 10 members",
                "10 shared rule sets and team style presets",
                "Priority email support",
              ]}
              action={<CheckoutLink plan="team">Start Team</CheckoutLink>}
            />
            <PlanCard
              name="Team yearly"
              price="$15.83"
              period="/month"
              terms="Billed $190 yearly."
              billing="year"
              features={[
                "The same Team entitlements",
                "10 members, 10 shared rule sets",
                "Priority email support",
              ]}
              action={<CheckoutLink plan="team-annual">Get Team yearly</CheckoutLink>}
            />
          </Plans>
        </Section>

        {example ? (
          <Section id="example" title={example.title} lead={example.body || undefined}>
            <div className="ss-example">
              {(example.items ?? []).map((item: any) => (
                <div key={item.title} className="ss-example-item">
                  <h3>{item.title}</h3>
                  <p>{renderCopy(item.body)}</p>
                </div>
              ))}
            </div>
          </Section>
        ) : null}

        {comparison?.table ? (
          <Section id="comparison" title={comparison.title}>
            <TableBlock table={comparison.table} />
          </Section>
        ) : null}

        {trustLine ? (
          <Section id={trustLine.id ?? "payments"} title={trustLine.title}>
            <p>{trustLine.body}</p>
          </Section>
        ) : null}

        <Section id="faq" title="Questions">
          <Faq items={faq} />
        </Section>
      </main>
      <SiteFooter />
    </>
  );
}


function renderCopy(value: string) {
  const text = String(value ?? "");
  const chunks = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g);
  return chunks.map((chunk, index) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(chunk);
    if (bold) return <strong key={index}>{bold[1]}</strong>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(chunk);
    if (!link) return chunk;
    const label = link[1];
    const href = link[2];
    if (href.startsWith("https://")) {
      return <a key={index} href={href} data-prose-link="" rel="nofollow noopener" target="_blank">{label}</a>;
    }
    return <a key={index} href={href} data-prose-link="">{label}</a>;
  });
}
