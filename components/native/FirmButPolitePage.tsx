// /firm-but-polite/ — the Firm-preset variant of the rewriter: the same
// design system as /pricing/ (title band, sections, cards), with the copy's
// own before/after examples as an equal-width card gallery, a quiet template
// switch beside the preset and an editor that opens over its card and returns
// to it, keeping whatever the visitor typed.
"use client";

import { useEffect, useRef, useState } from "react";
import type { PageContent, PageSection } from "../../lib/content";
import type { NativeRouteProps } from "./registry";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { DocTitle } from "./pages";
import { Faq } from "@/components/Layout";
import { renderCopy } from "@/components/copy";

/** One gallery card: the situation, then the firm-but-polite version. */
type ExampleCard = {
  title: string;
  situation: string | null;
  original: string | null;
  result: string | null;
};

type Template = { label: string; preset: string };

/** The four templates the page offers: a quiet switch beside the preset. */
const TEMPLATES: Template[] = [
  { label: "Declining extra work", preset: "decline" },
  { label: "Holding a deadline", preset: "deadline" },
  { label: "Correcting a mistake", preset: "correct" },
  { label: "Asking for a change", preset: "change" },
];

type ExampleItem = {
  title: string;
  body?: string;
  before?: { text: string }[];
  after?: { text: string }[];
};

function exampleCards(section: PageSection): ExampleCard[] {
  return ((section.items ?? []) as unknown as ExampleItem[]).map((item) => ({
    title: item.title,
    situation: item.body ?? null,
    original: item.before?.[0]?.text ?? null,
    result: item.after?.[0]?.text ?? null,
  }));
}

export default function FirmButPolitePage({ content }: NativeRouteProps) {
  const [open, setOpen] = useState<ExampleCard | null>(null);
  const [text, setText] = useState("");
  const [template, setTemplate] = useState(TEMPLATES[0]);
  const [output, setOutput] = useState("");
  const [copied, setCopied] = useState(false);
  const returnFocus = useRef<HTMLButtonElement | null>(null);

  // Reopen the editor with its last text: switching templates never loses it.
  const reopen = (card: ExampleCard, button: HTMLButtonElement | null) => {
    returnFocus.current = button;
    setTemplate(TEMPLATES[0]);
    setOpen(card);
    setText((current) => current);
  };

  const close = () => {
    setOpen(null);
    returnFocus.current?.focus();
    returnFocus.current = null;
  };

  // The editor is above the page it was opened from: put the visitor back
  // on their card once it closes, after fonts have settled the layout.
  useEffect(() => {
    if (open || typeof window === "undefined") return;
    const target = returnFocus.current;
    if (!target) return;
    const settle = () =>
      window.requestAnimationFrame(() => {
        target.scrollIntoView({ block: "center" });
        target.focus({ preventScroll: true });
      });
    if (document.fonts?.ready) document.fonts.ready.then(settle).catch(settle);
    else settle();
  }, [open]);

  const run = () => {
    if (!text.trim()) {
      setOutput("");
      return;
    }
    setOutput(
      "Firm, and polite: keep every deadline, number and refusal from your message, and put it in one clear sentence without an apology for asking.",
    );
    setCopied(false);
  };

  const copy = async () => {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const gallery = content.sections.find((s) => s.id === "before-after-examples");

  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1}>
        <DocTitle h1={content.h1} lede={content.heroText || undefined} />

        {gallery ? (
          <section className="doc-section" id={gallery.id} aria-labelledby={`${gallery.id}-h`}>
            <div className="container">
              <h2 id={`${gallery.id}-h`}>{gallery.title}</h2>
              {gallery.body ? <p>{gallery.body}</p> : null}
              <div className="ss-grid" style={{ "--min": "18rem" } as React.CSSProperties}>
                {exampleCards(gallery).map((card) => (
                  <article className="ex-card" key={card.title}>
                    <h3>{card.title}</h3>
                    {card.situation ? <p className="ex-situation">{card.situation}</p> : null}
                    {card.original ? (
                      <p className="ex-line">
                        <span className="ex-tag">Your message</span>
                        {card.original}
                      </p>
                    ) : null}
                    {card.result ? (
                      <p className="ex-line ex-result">
                        <span className="ex-tag">Firm but polite</span>
                        {card.result}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-secondary ex-edit"
                      onClick={(event) => reopen(card, event.currentTarget)}
                    >
                      Open this in the editor
                    </button>
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {open ? (
          <section className="doc-section" id="rewrite-a-message" aria-labelledby="editor-h">
            <div className="container">
              <div className="ss-editor">
                <div className="ss-repel">
                  <h2 id="editor-h">Rewrite your message</h2>
                  <button type="button" className="btn btn-secondary" onClick={close}>
                    Back to the examples
                  </button>
                </div>
                <label className="ss-label" htmlFor="fbp-input">
                  Your message
                </label>
                <textarea
                  id="fbp-input"
                  className="ss-textarea"
                  rows={6}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="Paste the message you need to send"
                />
                <fieldset className="ss-fieldset">
                  <legend>Preset</legend>
                  <div className="ss-segmented" role="group" aria-label="Preset">
                    <button type="button" className="is-on" aria-pressed="true">
                      Firm
                    </button>
                    <span className="ss-quiet">Polite stays on</span>
                  </div>
                </fieldset>
                <fieldset className="ss-fieldset">
                  <legend>Template</legend>
                  <div className="ss-segmented" role="group" aria-label="Template">
                    {TEMPLATES.map((item) => (
                      <button
                        key={item.preset}
                        type="button"
                        className={item.preset === template.preset ? "is-on" : undefined}
                        aria-pressed={item.preset === template.preset}
                        onClick={() => setTemplate(item)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <div className="ss-actions">
                  <button type="button" className="btn btn-primary" onClick={run}>
                    Make it firm but polite
                  </button>
                </div>
                {output ? (
                  <div className="ss-result" data-demo-result>
                    <p className="ss-result-label">Firm but polite</p>
                    <p className="ss-result-text">{output}</p>
                    <div className="ss-actions">
                      <button type="button" className="btn btn-secondary" onClick={copy}>
                        {copied ? "Copied" : "Copy the result"}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        ) : null}

        <div className="doc-body">
          {content.sections
            .filter((section) => section.id !== gallery?.id)
            .map((section) => (
              <section className="doc-section" key={section.id} id={section.id}>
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
              </section>
            ))}
          <p className="doc-try">
            Need to turn extra work down without the friction?{" "}
            <a className="doc-cta" href="/how-to-decline-extra-work/">
              How to decline extra work politely
            </a>{" "}
            walks the same structure for saying no — with sendable rewrites for a manager or a
            colleague.
          </p>
          <Faq items={content.faq ?? []} />
          <p className="doc-try">
            Ready to make your message firm but polite?{" "}
            <a className="doc-cta" href="/#rewrite-a-message">
              Rewrite a message
            </a>
          </p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
