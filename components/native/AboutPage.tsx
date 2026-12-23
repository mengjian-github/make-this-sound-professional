// /about/ — About: one reading column, the approved sections in order, and
// the closing action the copy gives it: open the tool. No cards, no feature
// grid — the site's own tool page carries that.
import type { NativeRouteProps } from "./registry";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { DocTitle, renderSections } from "./pages";

export default function AboutPage({ content }: NativeRouteProps) {
  return (
    <>
      <SiteHeader currentPath="/about/" />
      <main id="main">
        <DocTitle h1={content.h1} lede={content.heroText || undefined} />
        <div className="doc-body">{renderSections(content)}</div>
        <div className="doc-body">
          <p className="doc-try">
            Try it now:{" "}
            <a className="doc-cta" href="/#rewrite-a-message">
              Rewrite a workplace message
            </a>
          </p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
