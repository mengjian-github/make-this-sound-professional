// /contact/ — Contact and support: the form a visitor needs is the page's
// subject, so it sits high in a narrow reading column, with the copy's own
// guidance sections under it and the way back to the tool at the end.
import type { NativeRouteProps } from "./registry";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { Section } from "@/components/Layout";
import { ContactForm } from "./ContactForm";
import { DocFaq, DocTitle, renderSections } from "./pages";

export default function ContactPage({ content }: NativeRouteProps) {
  return (
    <>
      <SiteHeader currentPath="/contact/" />
      <main id="main">
        <DocTitle h1={content.h1} lede={content.heroText || undefined} />
        <div className="doc-body">
          <Section id="send-a-message" title="Send a message">
            <ContactForm />
          </Section>
          {renderSections(content)}
          <Section id="back-to-the-tool" title="Back to the tool">
            <p className="doc-try">
              The form is for questions and problems. To fix a message right
              now, <a className="doc-cta" href="/#rewrite-a-message">rewrite it in the tool</a>.
            </p>
          </Section>
          <DocFaq content={content} />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
