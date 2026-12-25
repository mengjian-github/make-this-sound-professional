// /examples/ — before-and-after examples for workplace messages: the same
// design system as /pricing/ and /firm-but-polite/ (title band, sections,
// equal-width cards), with an editor that opens beside its card, keeps a quiet
// template switch beside the preset, protects unsaved edits and returns the
// visitor to the card it came from once fonts have settled.
"use client";

import { useEffect, useRef, useState } from "react";
import type { PageSection } from "../../lib/content";
import type { NativeRouteProps } from "./registry";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { DocTitle } from "./pages";
import { Faq } from "@/components/Layout";
import { renderCopy } from "@/components/copy";
import { rewriteMessage } from "../../lib/rewriter";

type Example = {
  topic: string;
  audience: string;
  tone: string;
  title: string;
  before: string;
  paragraphs: string[];
};

type CtaLink = { label: string; href: string; primary?: boolean };

const AUDIENCES = ["colleague", "manager", "client", "hr"];
const TONES = ["polite", "direct", "firm", "warm"];

/** "Chasing a report — Audience: colleague · Tone: polite" → its parts. */
function parseExample(title: string, paragraphs: string[]): Example {
  const [topicPart, presetPart = ""] = title.split(" — ");
  const audienceMatch = presetPart.match(/Audience:\s*([^·]+?)(?:\s*·|$)/i);
  const toneMatch = presetPart.match(/Tone:\s*([^·]+?)\s*$/i);
  const rawBefore = paragraphs.find((p) => /^Before:/i.test(p)) ?? paragraphs[0] ?? "";
  const quote = rawBefore.match(/[“"]([\s\S]*)[”"]/);
  const before = (quote ? quote[1] : rawBefore.replace(/^Before:\s*/i, "")).trim();
  return {
    topic: topicPart.trim(),
    audience: (audienceMatch?.[1] ?? "colleague").trim().toLowerCase(),
    tone: (toneMatch?.[1] ?? "polite").trim().toLowerCase(),
    title: title.trim(),
    before,
    paragraphs,
  };
}

function examplesFromSection(section: PageSection | undefined): Example[] {
  if (!section) return [];
  return (section.items ?? []).map((item) =>
    parseExample(
      item.title,
      (item.body ?? "").split("\n\n").filter(Boolean),
    ),
  );
}

function presetLabel(value: string): string {
  if (value === "hr") return "HR";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export default function ExamplesPage({ content }: NativeRouteProps) {
  const gallerySection = content.sections.find((s) => s.id === "six-workplace-situations");
  const walkthrough = content.sections.find((s) => s.id === "worked-example");
  const examples = examplesFromSection(gallerySection);

  const [openIdx, setOpenIdx] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [edited, setEdited] = useState(false);
  const [audience, setAudience] = useState("colleague");
  const [tone, setTone] = useState("polite");
  const [templateIdx, setTemplateIdx] = useState<number | null>(null);
  const [pendingIdx, setPendingIdx] = useState<number | null>(null);
  const [output, setOutput] = useState("");
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);

  const cardButtons = useRef<Array<HTMLButtonElement | null>>([]);
  const returnIdx = useRef<number | null>(null);

  // Return to the card the editor was opened from, after fonts have settled.
  useEffect(() => {
    if (openIdx !== null || typeof window === "undefined") return;
    const idx = returnIdx.current;
    if (idx === null) return;
    const target = cardButtons.current[idx];
    if (!target) return;
    const settle = () =>
      window.requestAnimationFrame(() => {
        target.scrollIntoView({ block: "center" });
        target.focus({ preventScroll: true });
      });
    if (document.fonts?.ready) document.fonts.ready.then(settle).catch(settle);
    else settle();
  }, [openIdx]);

  const loadExample = (idx: number) => {
    const example = examples[idx];
    if (!example) return;
    setText(example.before);
    setEdited(false);
    setPendingIdx(null);
    setAudience(example.audience);
    setTone(example.tone);
    setTemplateIdx(idx);
    setOutput("");
    setNote("");
    setCopied(false);
  };

  const openExample = (idx: number, button: HTMLButtonElement | null) => {
    returnIdx.current = idx;
    cardButtons.current[idx] = button;
    setOpenIdx(idx);
    setOutput("");
    setCopied(false);
    setNote("");
    if (edited && text.trim().length > 0) {
      // Protect what the visitor typed: apply the preset, keep their words.
      const example = examples[idx];
      if (example) {
        setAudience(example.audience);
        setTone(example.tone);
        setTemplateIdx(idx);
      }
      setPendingIdx(idx);
    } else {
      loadExample(idx);
    }
  };

  const applyTemplate = (idx: number) => {
    const example = examples[idx];
    if (!example) return;
    setAudience(example.audience);
    setTone(example.tone);
    setTemplateIdx(idx);
    setOutput("");
    setNote("");
    if (edited && text.trim().length > 0) {
      setPendingIdx(idx);
    } else {
      setText(example.before);
      setEdited(false);
      setPendingIdx(null);
    }
  };

  const closeEditor = () => {
    setOpenIdx(null);
  };

  const run = () => {
    if (!text.trim()) {
      setOutput("");
      setNote("Paste or write the message you need to send first.");
      return;
    }
    const outcome = rewriteMessage({
      source: text,
      audience: audience as never,
      tone: tone as never,
    });
    setOutput(outcome.result);
    setCopied(false);
    if (outcome.guard === "conservative") {
      setNote("The message already read professionally, so only the clear fixes were applied.");
    } else if (outcome.changes.length > 0) {
      setNote(`${outcome.changes.length} change${outcome.changes.length === 1 ? "" : "s"} applied.`);
    } else {
      setNote("Nothing needed changing: the facts and the tone already hold.");
    }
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

  const openedExample = openIdx !== null ? examples[openIdx] : null;
  const pendingExample = pendingIdx !== null ? examples[pendingIdx] : null;

  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1}>
        <DocTitle h1={content.h1} lede={content.heroText || undefined} />

        {Array.isArray(content.ctas) && content.ctas.length ? (
          <section className="doc-section">
            <div className="container">
              <div className="ss-cluster ex-ctas">
                {(content.ctas as CtaLink[]).map((cta) => (
                  <a
                    key={cta.href}
                    className={cta.primary ? "ss-primary" : "ss-secondary"}
                    href={cta.href}
                  >
                    {cta.label}
                  </a>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {gallerySection ? (
          <section
            className="doc-section"
            id={gallerySection.id}
            aria-labelledby={`${gallerySection.id}-h`}
          >
            <div className="container">
              <h2 id={`${gallerySection.id}-h`}>{gallerySection.title}</h2>
              {gallerySection.body ? <p>{renderCopy(gallerySection.body)}</p> : null}
              <div className="ss-cards ex-cards" data-columns="3">
                {examples.map((example, idx) => (
                  <article className="ex-card" key={example.title}>
                    <h3>{example.topic}</h3>
                    <p className="ex-preset">
                      {presetLabel(example.audience)} · {presetLabel(example.tone)}
                    </p>
                    {example.paragraphs.map((paragraph, i) => (
                      <p key={i}>{renderCopy(paragraph)}</p>
                    ))}
                    <button
                      type="button"
                      className="ss-secondary ex-edit"
                      ref={(el) => {
                        cardButtons.current[idx] = el;
                      }}
                      onClick={(event) => openExample(idx, event.currentTarget)}
                    >
                      Open this in the editor
                    </button>
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {openedExample ? (
          <section className="doc-section" id="rewrite-a-message" aria-labelledby="editor-h">
            <div className="container">
              <div className="ss-tool ex-editor">
                <div className="ex-editor-head">
                  <h2 id="editor-h">Rewrite this example</h2>
                  <button type="button" className="ss-secondary" onClick={closeEditor}>
                    Back to the examples
                  </button>
                </div>
                <p className="ss-hint">
                  Opened from “{openedExample.topic}”. Your text stays in this browser.
                </p>

                <div className="ex-preset-row">
                  <div className="ss-field">
                    <label className="ss-field-label" htmlFor="ex-audience">
                      Audience
                    </label>
                    <div className="ss-field-control">
                      <select
                        id="ex-audience"
                        value={audience}
                        onChange={(event) => {
                          setAudience(event.target.value);
                          setTemplateIdx(null);
                          setOutput("");
                        }}
                      >
                        {AUDIENCES.map((value) => (
                          <option key={value} value={value}>
                            {presetLabel(value)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="ss-field">
                    <label className="ss-field-label" htmlFor="ex-tone">
                      Tone
                    </label>
                    <div className="ss-field-control">
                      <select
                        id="ex-tone"
                        value={tone}
                        onChange={(event) => {
                          setTone(event.target.value);
                          setTemplateIdx(null);
                          setOutput("");
                        }}
                      >
                        {TONES.map((value) => (
                          <option key={value} value={value}>
                            {presetLabel(value)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="ex-templates" role="group" aria-label="Template">
                    <span className="ex-templates-label">Template</span>
                    {examples.map((example, idx) => (
                      <button
                        key={example.topic}
                        type="button"
                        className="ex-template"
                        aria-pressed={templateIdx === idx}
                        onClick={() => applyTemplate(idx)}
                      >
                        {example.topic}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="ss-field">
                  <label className="ss-field-label" htmlFor="ex-input">
                    Your message
                  </label>
                  <div className="ss-field-control">
                    <textarea
                      id="ex-input"
                      rows={5}
                      value={text}
                      placeholder="Paste the message you need to send"
                      onChange={(event) => {
                        setText(event.target.value);
                        setEdited(true);
                        setCopied(false);
                      }}
                    />
                  </div>
                </div>

                {pendingExample ? (
                  <p className="ss-hint ex-pending">
                    Your edit is kept, so the “{pendingExample.topic}” example was not loaded
                    over it.{" "}
                    <button type="button" className="ss-quiet-link" onClick={() => loadExample(pendingIdx as number)}>
                      Load the “{pendingExample.topic}” text instead
                    </button>
                  </p>
                ) : null}

                <div className="ss-action">
                  <button type="button" className="ss-primary" onClick={run}>
                    Make it sound professional
                  </button>
                  {note && !output ? <p className="ss-hint">{note}</p> : null}
                </div>

                {output ? (
                  <div className="ex-result" data-demo-result>
                    <p className="ex-result-label">Professional · {presetLabel(tone)} to {presetLabel(audience)}</p>
                    <p className="ex-result-text">{output}</p>
                    {note ? <p className="ss-hint">{note}</p> : null}
                    <div className="ss-action">
                      <button type="button" className="ss-secondary" onClick={copy}>
                        {copied ? "Copied" : "Copy the result"}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        ) : null}

        {walkthrough ? (
          <section
            className="doc-section"
            id={walkthrough.id}
            aria-labelledby={`${walkthrough.id}-h`}
          >
            <div className="container">
              <h2 id={`${walkthrough.id}-h`}>{walkthrough.title}</h2>
              {walkthrough.body
                ? walkthrough.body
                    .split("\n\n")
                    .map((paragraph, index) => <p key={index}>{renderCopy(paragraph)}</p>)
                : null}
              <div className="ss-cards ex-cards" data-columns="3">
                {(walkthrough.items ?? []).map((item) => (
                  <article className="ex-card" key={item.title}>
                    <h3>{item.title}</h3>
                    {item.body
                      ? item.body
                          .split("\n\n")
                          .map((paragraph, index) => (
                            <p key={index}>{renderCopy(paragraph)}</p>
                          ))
                      : null}
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        <div className="doc-body">
          {content.sections
            .filter((section) => section.id !== gallerySection?.id && section.id !== walkthrough?.id)
            .map((section) => (
              <section className="doc-section" key={section.id} id={section.id}>
                <h2>{section.title}</h2>
                {section.body
                  ? section.body
                      .split("\n\n")
                      .map((paragraph, index) => <p key={index}>{renderCopy(paragraph)}</p>)
                  : null}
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
          <Faq items={content.faq ?? []} />
          <p className="doc-try">
            Ready to rewrite one of your own?{" "}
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
