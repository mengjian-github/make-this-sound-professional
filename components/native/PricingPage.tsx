// /pricing/ — the pricing page the contract defines: the plan grid carries
// one card per plan from the pricing contract (Free, Pro monthly/yearly,
// Team monthly/yearly) with the entry offer (Pro, $0 today) featured, then
// the comparison table and the FAQ from content. Every price is the
// contract's number. Every paid tier's call to action buys it: a checkout
// link to /api/pay/checkout?plan=<tier id>, charged at exactly the price the
// card states (Pro's first period is its trial, applied at checkout).
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { SiteEvents } from "@/components/SiteEvents";
import { Faq, Plans, PlanCard, Section } from "@/components/Layout";
import { DocTitle, DocTable as TableBlock } from "./pages";
import CheckoutNotice from "./CheckoutNotice";

function CheckoutLink({ plan }: { plan: string }) {
  return (
    <a
      className="ss-primary ss-cta"
      href={`/api/pay/checkout?plan=${plan}`}
      data-shipsite-checkout
      data-product={plan}
      data-shipsite-cta="checkout"
      data-shipsite-moment="plan_card"
      data-shipsite-offer={plan === "pro" ? "pro_7_day_free_trial" : plan}
    >
      {plan === "pro"
        ? "Start Pro free for 7 days"
        : plan === "pro-annual"
          ? "Get Pro yearly"
          : plan === "team"
            ? "Get Team now"
            : "Get Team yearly"}
    </a>
  );
}

const billingActionStyle = {
  display: "inline-flex",
  alignItems: "center",
  minHeight: "44px",
  padding: "10px 18px",
  borderRadius: "10px",
  border: "1px solid var(--line, #b7c2c9)",
  background: "var(--surface, #fff)",
  color: "var(--text, #14242e)",
  fontWeight: 600,
  textDecoration: "none",
} as const;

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
        <CheckoutNotice />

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
              price="$9"
              period="/month"
              terms="7-day free trial — $0 today, then $9/month. Cancel anytime."
              featured
              features={[
                "Everything in Free, still on your device",
                "Save up to 20 style presets",
                "Up to 3 custom rule sets applied on every rewrite",
                "Sync presets and rules across your devices with an account",
              ]}
              action={<CheckoutLink plan="pro" />}
            />
            <PlanCard
              name="Pro yearly"
              price="$90"
              period="/year"
              terms="Billed yearly — $90/year. No free trial. Cancel anytime."
              billing="year"
              features={[
                "The same Pro entitlements",
                "20 saved presets, 3 custom rule sets",
                "Cross-device sync",
              ]}
              action={<CheckoutLink plan="pro-annual" />}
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
              action={<CheckoutLink plan="team" />}
            />
            <PlanCard
              name="Team yearly"
              price="$190"
              period="/year"
              terms="Billed yearly."
              billing="year"
              features={[
                "The same Team entitlements",
                "10 members, 10 shared rule sets",
                "Priority email support",
              ]}
              action={<CheckoutLink plan="team-annual" />}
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

        <Section id="manage-billing" title="Manage or cancel your plan">
          <p>
            Already subscribed? Use the control below to open the secure billing portal, where you can view
            invoices, update your payment method or cancel your subscription. Cancelling takes effect at the end
            of your current billing period, and you keep access until then.
          </p>
          <p style={{ marginTop: "16px" }}>
            <a href="/api/pay/portal" data-shipsite-billing-portal="true" style={billingActionStyle}>
              Manage or cancel your subscription
            </a>
          </p>
          <div style={{ marginTop: "28px", paddingTop: "20px", borderTop: "1px solid var(--line, #d6dde2)" }}>
            <h3>Already paid? Restore your purchase</h3>
            <p>
              Sign in with the email address on your Stripe receipt and your plan will be linked to that account.
              If that email is not one you can sign in with (for example, a guest checkout or a work address you
              can no longer access), send your receipt&apos;s order id through our{" "}
              <a href="/contact/">contact form</a> and we will restore or cancel the plan for you.
            </p>
            <p style={{ marginTop: "12px" }}>
              <a
                href="/api/auth/google/start?returnTo=%2Fpricing%2F"
                data-shipsite-restore-purchase="true"
                style={billingActionStyle}
              >
                Already paid? Restore your purchase
              </a>
            </p>
          </div>
        </Section>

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
