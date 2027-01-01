// /make-this-sound-polite/ — the Polite-preset variant of the rewriter.
// Same design system as /firm-but-polite/ (title band, sections, cards), with
// the real rewrite engine wired in: the editor opens on the page with Polite
// preselected, the copy's own example already in the input and its polite
// rewrite already in the result, and the before/after examples below are
// verified outputs of the same polite preset.
"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { PageContent, PageSection } from "../../lib/content";
import type { NativeRouteProps } from "./registry";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { DocTitle } from "./pages";
import { Faq } from "@/components/Layout";
import { renderCopy } from "@/components/copy";
import { EmptyMessageError, rewriteMessage, type Audience, type Tone } from "@/lib/rewriter";

/** One gallery card: the situation, the original message and the polite rewrite. */
type ExampleCard = {
  title: string;
  situation: string | null;
  original: string | null;
  result: string | null;
};

type ExampleItem = {
  title: string;
  body?: string;
  before?: { text: string }[];
  after?: { text: string }[];
};

const TONES: { label: string; tone: Tone }[] = [
  { label: "Polite", tone: "polite" },
  { label: "Direct", tone: "direct" },
  { label: "Firm", tone: "firm" },
  { label: "Warm", tone: "warm" },
];

const AUDIENCES: Audience[] = ["manager", "client", "colleague", "HR"];

const AUDIENCE_LABELS: Record<Audience, string> = {
  manager: "Manager",
  client: "Client",
  colleague: "Colleague",
  HR: "HR",
};

function exampleCards(section: PageSection): ExampleCard[] {
  return ((section.items ?? []) as unknown as ExampleItem[]).map((item) => ({
    title: item.title,
    situation: item.body ?? null,
    original: item.before?.[0]?.text ?? null,
    result: item.after?.[0]?.text ?? null,
  }));
}

/** The copy's own opening example, from the "tool-example" section. */
function toolExample(section: PageSection | undefined): { original: string; result: string } {
  const items = (section?.items ?? []) as unknown as ExampleItem[];
  return {
    original: items[0]?.body ?? "",
    result: items[1]?.body ?? "",
  };
}

export default function MakeThisSoundPolitePage({ content }: NativeRouteProps) {
  const toolSection = content.sections.find((s) => s.id === "tool-example");
  const gallery = content.sections.find((s) => s.id === "before-after-examples");
  const example = useMemo(() => toolExample(toolSection), [toolSection]);

  const [text, setText] = useState(example.original);
  const [audience, setAudience] = useState<Audience>("manager");
  const [tone, setTone] = useState<Tone>("polite");
  const [output, setOutput] = useState(example.result);
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // The copy arrives on the client with the page: show its own example in the
  // input and its polite rewrite in the result as soon as it is available.
  useEffect(() => {
    setText((current) => (current ? current : example.original));
    setOutput((current) => (current ? current : example.result));
  }, [example.original, example.result]);

  const run = (source: string = text, whichAudience: Audience = audience, whichTone: Tone = tone) => {
    if (!source.trim()) {
      setOutput("");
      setNote("Paste a message first — then choose Rewrite.");
      inputRef.current?.focus();
      return;
    }
    try {
      const outcome = rewriteMessage({ source, audience: whichAudience, tone: whichTone });
      setOutput(outcome.result);
      setCopied(false);
      if (outcome.guard === "boundary") {
        setNote(
          "This message states a boundary, so softening it would change what you mean — it comes back unchanged.",
        );
      } else if (outcome.guard === "conservative") {
        setNote(
          "The tool could not vouch for a rewrite of this message, so it returns your text unchanged rather than force an edit.",
        );
      } else if (outcome.result.trim() === source.trim()) {
        setNote("Your wording is already clear as written, so it comes back unchanged.");
      } else {
        setNote(null);
      }
    } catch (err) {
      if (err instanceof EmptyMessageError) {
        setOutput("");
        setNote("Paste a message first — then choose Rewrite.");
      } else {
        setOutput(source);
        setNote("The rewrite could not run, so your text is shown unchanged.");
      }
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

  const tryCard = (card: ExampleCard) => {
    if (!card.original) return;
    setText(card.original);
    setTone("polite");
    setOutput("");
    setNote("Your example is in the editor — choose Make it sound polite to rewrite it.");
    window.requestAnimationFrame(() => {
      inputRef.current?.scrollIntoView({ block: "center" });
      inputRef.current?.focus({ preventScroll: true });
    });
  };

  const otherSections = content.sections.filter(
    (section) => section.id !== toolSection?.id && section.id !== gallery?.id,
  );

  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1}>
        <DocTitle h1={content.h1} lede={content.heroText || undefined} />

        <section
          className="doc-section"
          id={toolSection?.id ?? "tool-example"}
          aria-labelledby={`${toolSection?.id ?? "tool-example"}-h`}
        >
          <div className="container">
            <h2 id={`${toolSection?.id ?? "tool-example"}-h`}>
              {toolSection?.title ?? "What a polite rewrite looks like"}
            </h2>
            {toolSection?.body ? <p>{renderCopy(toolSection.body)}</p> : null}
            <div className="ss-editor">
              <label className="ss-label" htmlFor="mts-polite-input">
                Your message
              </label>
              <textarea
                id="mts-polite-input"
                ref={inputRef}
                className="ss-textarea"
                rows={6}
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder="Paste the message you want to sound polite"
                data-primary-input
              />
              <fieldset className="ss-fieldset">
                <legend>Preset</legend>
                <div className="ss-segmented" role="group" aria-label="Preset">
                  {TONES.map((item) => (
                    <button
                      key={item.tone}
                      type="button"
                      className={item.tone === tone ? "is-on" : undefined}
                      aria-pressed={item.tone === tone}
                      onClick={() => {
                        setTone(item.tone);
                        setNote(null);
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset className="ss-fieldset">
                <legend>Audience</legend>
                <div className="ss-segmented" role="group" aria-label="Audience">
                  {AUDIENCES.map((item) => (
                    <button
                      key={item}
                      type="button"
                      className={item === audience ? "is-on" : undefined}
                      aria-pressed={item === audience}
                      onClick={() => {
                        setAudience(item);
                        setNote(null);
                      }}
                    >
                      {AUDIENCE_LABELS[item]}
                    </button>
                  ))}
                </div>
              </fieldset>
              <div className="ss-actions">
                <button type="button" className="btn btn-primary" onClick={() => run()}>
                  Make it sound polite
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setText(example.original);
                    setAudience("manager");
                    setTone("polite");
                    setOutput(example.result);
                    setNote(null);
                    setCopied(false);
                  }}
                >
                  Reset to the example
                </button>
              </div>
              {note ? <p className="ss-status">{note}</p> : null}
              {output ? (
                <div className="ss-result" data-demo-result>
                  <p className="ss-result-label">
                    {tone === "polite" ? "Polite rewrite" : "Rewrite"}
                  </p>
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

        {gallery ? (
          <section className="doc-section" id={gallery.id} aria-labelledby={`${gallery.id}-h`}>
            <div className="container">
              <h2 id={`${gallery.id}-h`}>{gallery.title}</h2>
              {gallery.body ? <p>{renderCopy(gallery.body)}</p> : null}
              <div className="ss-grid" style={{ "--min": "18rem" } as CSSProperties}>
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
                        <span className="ex-tag">Polite rewrite</span>
                        {card.result}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-secondary ex-edit"
                      onClick={() => tryCard(card)}
                    >
                      Open this in the editor
                    </button>
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        <div className="doc-body">
          {otherSections.map((section) => (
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
            For a message that needs a clearer boundary, read{" "}
            <a className="doc-cta" href="/firm-but-polite/">
              Make this sound firm but polite
            </a>
            . Follow Rewrite a message to the home editor, paste your text and choose Firm in
            the Tone menu. Before sending, compare the deadline, amount and refusal with your original.
          </p>
          <Faq items={content.faq ?? []} />
          <p className="doc-try">
            More before-and-after pairs — manager updates, client requests and Slack replies — are
            in{" "}
            <a className="doc-cta" href="/make-this-sound-more-professional-examples/">
              Make This Sound More Professional: Before and After Examples
            </a>
            .
          </p>
          <p className="doc-try">
            Not sure which reader and tone to pick before you edit? Read{" "}
            <a className="doc-cta" href="/help-me-sound-professional/">
              Help Me Sound Professional: Pick Your Reader and Tone First
            </a>
            .
          </p>
          <p className="doc-try">
            Ready to make your message sound polite?{" "}
            <a className="doc-cta" href="/#rewrite">
              Rewrite a message
            </a>
          </p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
