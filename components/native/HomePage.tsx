import type { PageContent } from "../../lib/content";
import { renderCopy } from "@/components/copy";
import type { NativeRouteProps } from "./registry";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import { Faq, Points, Section } from "../Layout";
import { RewriterTool } from "./RewriterTool";
import "./tool.css";

/** Where the tool itself sits on this page; the page's links scroll back to it. */
const TOOL_ANCHOR = "rewrite";

export type HomePageProps = NativeRouteProps;

/**
 * Home: one headline line, the working rewriter directly under it, and the
 * page's copy in the approved order (tool, examples, presets, trust, start)
 * below the first screen. Every visitor action — paste, pick audience and tone,
 * run, compare, copy, export — happens inside the tool frame; the sections
 * below answer the questions that stay once the tool has made its case.
 */
export default function HomePage({ content }: HomePageProps) {
  const sections = content.sections ?? [];
  const toolSection = sections.find((s) => s.id === "tool");
  const exampleSection = sections.find((s) => s.id === "examples");
  const presetSection = sections.find((s) => s.id === "presets");
  const trustSection = sections.find((s) => s.id === "trust");
  const startSection = sections.find((s) => s.id === "start");
  const cta = content.ctas ?? [];

  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1}>
        {/* First screen: the tool's title as one compact line, then the tool. */}
        <section className="mtsp-hero" aria-labelledby="tool-title">
          <div className="mtsp-hero__inner">
            <h1 id="tool-title" className="mtsp-h1">
              {content.h1}
            </h1>
            <div id={TOOL_ANCHOR} tabIndex={-1} className="mtsp-anchor">
              <RewriterTool ui={uiStringsFor("en")} />
            </div>
            <p className="mtsp-lede">{renderCopy(content.heroText, "hero")}</p>
          </div>
        </section>

        {toolSection && (
          <Section id="tool-notes" title={toolSection.title}>
            <p className="mtsp-prose">{renderCopy(toolSection.body, "tool")}</p>
            {toolSection.items && toolSection.items.length > 0 && (
              <Points items={toolSection.items} />
            )}
          </Section>
        )}

        {exampleSection && (
          <Section id="examples" title={exampleSection.title}>
            <p className="mtsp-prose">{renderCopy(exampleSection.body, "examples")}</p>
            {exampleSection.items && exampleSection.items.length > 0 && (
              <Points items={exampleSection.items} />
            )}
            <a className="mtsp-quiet-link" href={`#${TOOL_ANCHOR}`}>
              Try the rewriter with your message
            </a>
          </Section>
        )}

        {presetSection && (
          <Section id="presets" title={presetSection.title}>
            <p className="mtsp-prose">{renderCopy(presetSection.body, "presets")}</p>
            {presetSection.items && presetSection.items.length > 0 && (
              <Points items={presetSection.items} />
            )}
          </Section>
        )}

        {trustSection && (
          <Section id="trust" title={trustSection.title}>
            <p className="mtsp-prose">{renderCopy(trustSection.body, "trust")}</p>
            {trustSection.items && trustSection.items.length > 0 && (
              <Points items={trustSection.items} />
            )}
          </Section>
        )}

        {content.faq && content.faq.length > 0 && (
          <Section id="faq" title="Questions">
            <Faq items={content.faq} />
          </Section>
        )}

        {/* The page ends back at the tool, with the tool's own verb. */}
        {startSection && (
          <Section id="start" title={startSection.title}>
            <p className="mtsp-prose">{renderCopy(startSection.body, "start")}</p>
            <figure className="doc-figure">
              <img
                src="/images/proof-marks.png"
                alt="The marks a rewrite must keep: dates, amounts, names, links"
                width={400}
                height={80}
              />
            </figure>
            <div className="mtsp-cta-row">
              {cta.map((c) => (
                <a
                  key={c.label}
                  className={`mtsp-cta${c.primary ? " mtsp-cta--solid" : ""}`}
                  href={`#${TOOL_ANCHOR}`}
                >
                  {c.label}
                </a>
              ))}
            </div>
          </Section>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
