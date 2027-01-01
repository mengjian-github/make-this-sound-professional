// /make-this-sound-more-professional-examples/ — a guide page in the same
// family as /how-to-decline-extra-work/ and /firm-but-polite/: the site's
// header, footer, title band, section components and FAQ, with the copy's
// before/after examples as equal-width card galleries. No new tool: the
// copy's actions point at the homepage rewriter.
"use client";

import type { CSSProperties } from "react";
import type { PageSection } from "../../lib/content";
import type { NativeRouteProps } from "./registry";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { DocTitle } from "./pages";
import { Faq } from "@/components/Layout";
import { renderCopy } from "@/components/copy";

/** The copy's prose may carry blank-line breaks and "> blockquote" lines. */
function Prose({ text }: { text: string }) {
  const paragraphs = text.split(/\n\n+/);
  return (
    <>
      {paragraphs.map((paragraph, index) =>
        paragraph.startsWith("> ") ? (
          <blockquote key={index}>
            {renderCopy(paragraph.replace(/^> /gm, ""), `q${index}`)}
          </blockquote>
        ) : (
          <p key={index}>{renderCopy(paragraph, `p${index}`)}</p>
        ),
      )}
    </>
  );
}

/** Before/after sections render as equal-width cards, like /firm-but-polite/. */
const GALLERY_IDS = new Set([
  "editable-worked-example",
  "before-and-after-pairs",
  "new-before-and-after-examples",
  "saying-no-to-extra-work",
]);

function Gallery({ section }: { section: PageSection }) {
  return (
    <section className="doc-section" id={section.id} aria-labelledby={`${section.id}-h`}>
      <h2 id={`${section.id}-h`}>{section.title}</h2>
      {section.body ? <Prose text={section.body} /> : null}
      <div className="ss-grid" style={{ "--min": "18rem" } as CSSProperties}>
        {(section.items ?? []).map((item) => (
          <article className="ex-card" key={item.title}>
            <h3>{item.title}</h3>
            {item.body ? <Prose text={item.body} /> : null}
          </article>
        ))}
      </div>
    </section>
  );
}

export default function MakeThisSoundMoreProfessionalExamplesPage({
  content,
}: NativeRouteProps) {
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1}>
        <DocTitle h1={content.h1} lede={content.heroText || undefined} />
        <div className="doc-body">
          {content.sections.map((section) =>
            GALLERY_IDS.has(section.id) ? (
              <Gallery key={section.id} section={section} />
            ) : (
              <section className="doc-section" key={section.id} id={section.id}>
                <h2>{section.title}</h2>
                {section.body ? <Prose text={section.body} /> : null}
                {section.items?.length ? (
                  <ul className="doc-list">
                    {section.items.map((item) => (
                      <li key={item.title}>
                        <strong>{item.title}</strong>
                        {item.body ? <Prose text={item.body} /> : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ),
          )}
          <Faq items={content.faq ?? []} />
          <p className="doc-try">
            Not sure which reader and tone to pick before you edit? Read{" "}
            <a className="doc-cta" href="/help-me-sound-professional/">
              Help Me Sound Professional: Pick Your Reader and Tone First
            </a>
            .
          </p>
          <p className="doc-try">
            {content.ctas?.[0]?.label ?? "Rewrite my message"}?{" "}
            <a className="doc-cta" href={content.ctas?.[0]?.href ?? "/"}>
              Open the rewriter
            </a>
          </p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
