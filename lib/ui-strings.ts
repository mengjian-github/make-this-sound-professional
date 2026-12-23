// Every word the site's own code writes for a visitor lives here, keyed.
// Pages pass uiStringsFor(language) to client tools as props; a client
// component never imports lib/site-config or hard-codes visitor-facing text.

export const UI_STRINGS = {
  en: {
    // Chrome
    skipToContent: "Skip to content",
    menuOpen: "Open menu",
    menuClose: "Close menu",
    plansCta: "See the plans",

    // Tool
    toolTitle: "Rewrite your message",
    messageLabel: "Your message",
    messagePlaceholder: "Paste a Slack, Teams or email message you already wrote…",
    audienceLabel: "Audience",
    toneLabel: "Tone",
    trySample: "Try a sample",
    rewriteLabel: "Rewrite it",
    rewriteNotReady: "Add a message to rewrite",
    rewriting: "Rewriting…",
    resultTitle: "Professional version",
    originalPane: "Original",
    resultPane: "Professional version",
    compareLabel: "Compare changes",
    undoLabel: "Undo rewrite",
    copyLabel: "Copy result",
    copied: "Copied to your clipboard",
    copyFailed: "Copy failed — select the text and copy it by hand",
    exportLabel: "Export TXT",
    exportName: "professional-version.txt",
    clearLabel: "Clear",
    wordCount: "{n} words",
    statusRewritten: "{n} changes suggested, with every deadline, name and number kept.",
    statusAlreadyProfessional:
      "Rewritten — your message was already professional, so framing was added around it.",
    statusGuardBoundary:
      "Kept as written — this message states a boundary, and softening it would change what you mean.",
    statusGuardConservative:
      "Kept as written — the rewriter was not confident it could improve this without touching a fact, so your original text stands.",
    emptyError: "Add a message first — paste or type the text you want rewritten.",
    toolHint: "Nothing leaves your browser: the rewrite runs on this page.",
    toolError:
      "Something went wrong while rewriting. Your message is still here — press Rewrite again.",
    toolKey:
      "Kept as written — this message states a boundary, and softening it would change what you mean.",
  },
} as const;

export type UiLanguage = keyof typeof UI_STRINGS;
export type UiStrings = (typeof UI_STRINGS)["en"];

export function uiStringsFor(language?: string): UiStrings {
  return UI_STRINGS[(language ?? "en") as UiLanguage] ?? UI_STRINGS.en;
}

export function formatCurrency(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
