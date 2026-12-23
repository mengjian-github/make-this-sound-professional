// /pricing/ — the pricing page the contract defines: the plan grid carries
// one card per plan from the pricing contract (Free, Pro monthly/yearly,
// Team monthly/yearly) with the entry offer (Pro, $0 today) featured, then
// the comparison table and the FAQ from content. Every price is the
// contract's number, and every paid card's action is that tier's own
// checkout link — never a link back to this page.
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { SiteEvents } from "@/components/SiteEvents";
import { Faq, Plans, PlanCard, Section } from "@/components/Layout";
import { DocTitle, DocTable as TableBlock } from "./pages";

function checkoutHref(plan: string): string {
  return `/api/pay/checkout?plan=${plan}`;
}

function CheckoutLink({ plan, label, annual }: { plan: string; label: string; annual?: boolean }) {
  return (
    <a
      href={checkoutHref(plan)}
      className="ss-primary ss-cta"
      data-shipsite-checkout
      data-product={plan}
      data-shipsite-cta
      data-shipsite-moment="page"
      data-shipsite-offer={plan}
      {...(annual ? { "data-shipsite-period": "year" } : {})}
    >
      {label}
    </a>
  );
}

export default function PricingPage({ content }: { content: any }) {
  const hero = content.hero;
  const sections = content.sections ?? [];
  const plans = sections.find((s: any) => s.id === "plans");
  const comparison = sections.find((s: any) => s.id === "comparison");
  const trustLine = sections.find((s: any) => s.id === "trust-line");
  const faq = content.faq ?? [];

  return (
    <>
      <SiteEvents />
      <SiteHeader currentPath="/pricing/" />
      <main id="main" data-operation="pricing">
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
                <a className="ss-primary ss-cta" href="/#rewrite-a-message">
                  Rewrite a message
                </a>
              }
            />
            <PlanCard
              name="Pro"
              price="$0"
              period="today"
              terms="Then $9/month, cancel anytime. 7-day free trial."
              featured
              features={[
                "Everything in Free, still on your device",
                "Save up to 20 style presets",
                "Up to 3 custom rule sets applied on every rewrite",
                "Sync presets and rules across your devices with an account",
              ]}
              action={<CheckoutLink plan="pro" label="Start Pro free" />}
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
              action={<CheckoutLink plan="pro-annual" label="Start Pro yearly" annual />}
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
              action={<CheckoutLink plan="team" label="Get Team for my team" />}
            />
            <PlanCard
              name="Team yearly"
              price="$15.83"
              period="/month"
              terms="Billed $190 yearly. Save 17% against monthly."
              billing="year"
              features={[
                "The same Team entitlements",
                "10 members, 10 shared rule sets",
                "Priority email support",
              ]}
              action={<CheckoutLink plan="team-annual" label="Get Team yearly" annual />}
            />
          </Plans>
        </Section>

        {comparison?.table ? (
          <Section id="comparison" title={comparison.title}>
            <TableBlock table={comparison.table} />
          </Section>
        ) : null}

        {trustLine ? (
          <Section id="payments" title={trustLine.title}>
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
