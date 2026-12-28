"use client";

import { useEffect, useRef, useState } from "react";
import { EmptyMessageError, rewriteMessage } from "@/lib/rewriter";
import type { UiStrings } from "@/lib/ui-strings";
import "./tool.css";

type State = "empty" | "ready" | "processing" | "success" | "error";

const SAMPLE = "Sarah, the invoice for $1,250 is wrong and I am not paying it until you fix it.";

interface Word {
  text: string;
  added: boolean;
}

/** Word-level diff of the result against the original, for the compare view. */
function diffWords(source: string, result: string): Word[] | null {
  const a = source.split(/(\s+)/).filter((w) => w.length > 0);
  const b = result.split(/(\s+)/).filter((w) => w.length > 0);
  if (a.length > 1600 || b.length > 1600) return null; // keep the diff cheap
  const n = a.length;
  const m = b.length;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: Word[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ text: b[j], added: false });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      out.push({ text: b[j], added: true });
      j++;
    }
  }
  while (j < m) {
    out.push({ text: b[j], added: true });
    j++;
  }
  return out;
}

export function RewriterTool({ ui }: { ui: UiStrings }) {
  const [source, setSource] = useState("");
  const [audience, setAudience] = useState("manager");
  const [tone, setTone] = useState("polite");
  const [state, setState] = useState<State>("empty");
  const [original, setOriginal] = useState("");
  const [result, setResult] = useState("");
  const [status, setStatus] = useState<{ kind: "ok" | "guard" | "error"; text: string } | null>(null);
  const [showDiff, setShowDiff] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<{ source: string; result: string } | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);

  function cancelPending() {
    if (pending.current !== null) clearTimeout(pending.current);
    pending.current = null;
  }

  useEffect(() => () => {
    cancelPending();
    if (timer.current !== null) clearTimeout(timer.current);
  }, []);

  // Every result and export belongs to exactly one text and audience/tone pair.
  function invalidate(nextSource: string) {
    cancelPending();
    setSource(nextSource);
    setState(nextSource.trim() ? "ready" : "empty");
    setResult("");
    setOriginal("");
    setStatus(null);
    setUndoStack(null);
    setToast(null);
  }

  const words = source.trim() ? source.trim().split(/\s+/).length : 0;
  const canRun = words > 0;

  function showToast(text: string) {
    setToast(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 2600);
  }

  function run() {
    invalidate(source);
    if (!canRun) {
      setState("error");
      setStatus({ kind: "error", text: ui.emptyError });
      inputRef.current?.focus();
      return;
    }
    setState("processing");
    setStatus({ kind: "ok", text: ui.rewriting });
    // Give the working state one painted frame, then answer.
    pending.current = setTimeout(() => {
      pending.current = null;
      try {
        const outcome = rewriteMessage({ source, audience: audience as never, tone: tone as never });
        setUndoStack({ source, result: "" });
        setOriginal(source);
        setResult(outcome.result);
        setState("success");
        setStatus(
          outcome.guard === "boundary"
            ? { kind: "guard", text: ui.statusGuardBoundary }
            : outcome.guard === "conservative"
              ? { kind: "guard", text: ui.statusGuardConservative }
              : {
                  kind: "ok",
                  text:
                    outcome.changes.length > 0
                      ? ui.statusRewritten.replace("{n}", String(outcome.changes.length))
                      : ui.statusAlreadyProfessional,
                },
        );
        resultRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      } catch (err) {
        if (err instanceof EmptyMessageError) {
          setState("error");
          setStatus({ kind: "error", text: ui.emptyError });
          inputRef.current?.focus();
        } else {
          setState("error");
          setStatus({ kind: "error", text: ui.emptyError });
        }
      }
    }, 350);
  }

  function undo() {
    if (!undoStack) return;
    invalidate(undoStack.source);
    inputRef.current?.focus();
  }

  function clear() {
    invalidate("");
    inputRef.current?.focus();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(result);
      showToast(ui.copied);
    } catch {
      showToast(ui.copyFailed);
    }
  }

  function exportTxt() {
    const blob = new Blob([result], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = ui.exportName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function loadSample() {
    invalidate(SAMPLE);
    inputRef.current?.focus();
  }

  const diff = result && showDiff ? diffWords(original, result) : null;
  const dataState = state;

  return (
    <section
      className="ss-tool mtsp-root"
      data-capability="workplace-rewriter"
      data-operation="tool-spec"
      data-state={dataState}
    >
      <div className="mtsp-grid">
        <div className="mtsp-input-col">
          <label className="ss-field-label" htmlFor="mtsp-input">
            {ui.messageLabel}
          </label>
          <textarea
            id="mtsp-input"
            data-tool-input="source"
            data-tool-input-value={source}
            ref={inputRef}
            className="mtsp-textarea"
            value={source}
            placeholder={ui.messagePlaceholder}
            rows={7}
            onChange={(e) => invalidate(e.target.value)}
          />
          <div className="mtsp-meta">
            <span className="mtsp-count" id="mtsp-count">
              {ui.wordCount.replace("{n}", words.toLocaleString())}
            </span>
            {words === 0 ? (
              <button type="button" className="ss-quiet-link" onClick={loadSample}>
                {ui.trySample}
              </button>
            ) : null}
          </div>
          <div className="mtsp-select-row">
            <div className="mtsp-field">
              <label className="ss-field-label" htmlFor="mtsp-aud">
                {ui.audienceLabel}
              </label>
              <span className="mtsp-select-wrap">
                <select id="mtsp-aud" data-tool-input="audience" data-tool-input-value={audience} value={audience} onChange={(e) => { invalidate(source); setAudience(e.target.value); }}>
                  <option value="manager">Manager</option>
                  <option value="client">Client</option>
                  <option value="colleague">Colleague</option>
                  <option value="HR">HR</option>
                </select>
              </span>
            </div>
            <div className="mtsp-field">
              <label className="ss-field-label" htmlFor="mtsp-tone">
                {ui.toneLabel}
              </label>
              <span className="mtsp-select-wrap">
                <select id="mtsp-tone" data-tool-input="tone" data-tool-input-value={tone} value={tone} onChange={(e) => { invalidate(source); setTone(e.target.value); }}>
                  <option value="polite">Polite</option>
                  <option value="direct">Direct</option>
                  <option value="firm">Firm</option>
                  <option value="warm">Warm</option>
                </select>
              </span>
            </div>
          </div>
          <button
            type="button"
            data-jtbd-action="rewrite"
            className={`mtsp-primary${canRun ? "" : " mtsp-primary--notready"}`}
            aria-busy={state === "processing"}
            onClick={run}
          >
            {state === "processing" ? ui.rewriting : canRun ? ui.rewriteLabel : ui.rewriteNotReady}
          </button>
          {state === "processing" ? (
            <div
              className="mtsp-progress"
              role="progressbar"
              aria-label={ui.rewriting}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={70}
            >
              <span />
            </div>
          ) : null}
        </div>

        <div className="mtsp-result-col" ref={resultRef} aria-live="polite">
          {result ? (
            <div className="mtsp-result">
              <div className="mtsp-panes">
                <div className="mtsp-pane">
                  <h3>{ui.originalPane}</h3>
                  <p>{original}</p>
                </div>
                <div className="mtsp-pane mtsp-pane--result" data-tool-output="true" data-tool-output-value={result}>
                  <h3>{ui.resultPane}</h3>
                  <p>
                    {diff
                      ? diff.map((w, i) =>
                          w.added ? (
                            <mark key={i}>{w.text}</mark>
                          ) : (
                            <span key={i}>{w.text}</span>
                          ),
                        )
                      : result}
                  </p>
                </div>
              </div>
              <div className="mtsp-result-actions">
                <button
                  type="button"
                  className="mtsp-secondary"
                  onClick={() => setShowDiff((v) => !v)}
                  aria-pressed={showDiff}
                >
                  {ui.compareLabel}
                </button>
                <button type="button" className="mtsp-secondary" onClick={undo}>
                  {ui.undoLabel}
                </button>
                <button type="button" className="mtsp-secondary" onClick={copy}>
                  {ui.copyLabel}
                </button>
                <button type="button" className="mtsp-secondary" onClick={exportTxt}>
                  {ui.exportLabel}
                </button>
                <button type="button" className="mtsp-secondary mtsp-secondary--quiet" onClick={clear}>
                  {ui.clearLabel}
                </button>
              </div>
              <p className="mtsp-feedback">
                Was this rewrite useful? <a href="/contact/">Tell us</a> what worked and what did not.
              </p>
            </div>
          ) : null}
          {status ? (
            <p
              className={`mtsp-status mtsp-status--${status.kind}`}
              id="mtsp-status"
              role="status"
              aria-live="polite"
              data-tool-output={status.kind === "error" ? "true" : undefined}
              data-tool-output-value={status.kind === "error" ? status.text : undefined}
            >
              {status.text}
            </p>
          ) : null}
        </div>
      </div>
      {toast ? (
        <div className="mtsp-toast" role="status">
          {toast}
        </div>
      ) : null}
    </section>
  );
}
