// The document pages of this site (about, privacy, terms, cookies, refund)
// share one reading system: a plain title band, one measure-limited column,
// the approved sections in order and the FAQ where the copy has one. The
// tool page and the pricing page are composed separately.
import type { PageContent, PageSection, PageTable } from "../../lib/content";
import { renderCopy } from "@/components/copy";
import { Faq } from "@/components/Layout";

/** The plain page title on the soft peach field: one step of colour between
 *  the header and the reading column, no ornament — the document is the page. */
export function DocTitle({
  h1,
  lede,
  action,
}: {
  h1: string;
  lede?: string;
  action?: React.ReactNode;
}) {
  return (
    <section className="doc-title-band">
      <div className="container">
        <h1 className="doc-h1">{h1}</h1>
        {lede ? (
          <p className="doc-lede">{renderCopy(lede, "lede")}</p>
        ) : null}
        {action ? <div className="doc-title-action">{action}</div> : null}
      </div>
    </section>
  );
}

/** A page's sections, in the order the copy lists them. */
export function renderSections(content: PageContent) {
  return content.sections.map((section) => (
    <DocSection key={section.id} section={section} />
  ));
}

export function DocSection({ section }: { section: PageSection }) {
  return (
    <section className="doc-section" id={section.id}>
      <h2>{section.title}</h2>
      {section.body ? <p>{renderCopy(section.body)}</p> : null}
      {section.items?.length ? (
        <ul className="doc-list">
          {section.items.map((item) => (
            <li key={item.title}>
              <strong>{item.title}</strong>
              {item.body ? <p>{renderCopy(item.body)}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {section.steps?.length ? (
        <ol className="doc-steps">
          {section.steps.map((step) => (
            <li key={step.title}>
              <strong>{step.title}</strong>
              {step.body ? <p>{renderCopy(step.body)}</p> : null}
            </li>
          ))}
        </ol>
      ) : null}
      {section.table ? <DocTable table={section.table} /> : null}
      {section.image ? (
        <figure className="doc-figure">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={section.image.src} alt={section.image.alt} />
          {section.image.caption ? <figcaption>{section.image.caption}</figcaption> : null}
        </figure>
      ) : null}
    </section>
  );
}

/** A table of copy's own facts: restacked as labelled rows on a phone, kept
 *  inside its own scroll box, with the copy's check date stated once beside it. */
export function DocTable({ table }: { table: PageTable }) {
  return (
    <div className="doc-table-wrap">
      {table.caption ? <p className="doc-table-caption">{table.caption}</p> : null}
      {table.lastCheckedAt ? (
        <p className="doc-table-checked">
          Last checked <time dateTime={table.lastCheckedAt}>{table.lastCheckedAt}</time>
        </p>
      ) : null}
      <div className="ss-scroll">
        <table>
          <thead>
            <tr>
              {table.columns.map((column) => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, index) => (
              <tr key={row.recordKey ?? index}>
                {row.cells.map((cell, cellIndex) => (
                  <th key={cellIndex} scope="row">
                    {cell}
                  </th>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The FAQ where a page's copy has one. */
export function DocFaq({ content }: { content: PageContent }) {
  if (!content.faq?.length) return null;
  return (
    <section className="doc-section doc-faq" id="questions">
      <h2>Questions</h2>
      <Faq items={content.faq} />
    </section>
  );
}

/** The shared document shell: header, main, footer — one content edge. */
export function DocShell({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main id="main" tabIndex={-1}>
      {children}
    </main>
  );
}
