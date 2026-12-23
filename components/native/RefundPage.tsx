// /refund/ — refunds and cancellation as a document: title band, sections in
// the copy's order, the FAQ where the copy has one.
import type { NativeRouteProps } from "./registry";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { DocFaq, DocTitle, renderSections } from "./pages";

export default function RefundPage({ content }: NativeRouteProps) {
  return (
    <>
      <SiteHeader currentPath="/refund/" />
      <main id="main">
        <DocTitle h1={content.h1} lede={content.heroText || undefined} />
        <div className="doc-body">{renderSections(content)}</div>
        <DocFaq content={content} />
      </main>
      <SiteFooter />
    </>
  );
}
