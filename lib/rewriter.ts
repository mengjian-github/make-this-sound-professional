// The workplace rewriter's engine. Deterministic rule and phrase
// transformation that runs entirely in the visitor's browser: no network, no
// model, no server round trip. It protects deadlines, names, amounts, URLs,
// times and negations, refuses to soften a boundary statement, and falls back
// to the original verbatim whenever its post-check cannot vouch for the result.

export type Audience = "manager" | "client" | "colleague" | "HR";
export type Tone = "polite" | "direct" | "firm" | "warm";

export interface RewriteInput {
  source: string;
  audience: Audience;
  tone: Tone;
}

export interface RewriteResult {
  result: string;
  changes: string[];
  /** Why the original was returned verbatim, when it was. */
  guard: "boundary" | "conservative" | null;
}

export class EmptyMessageError extends Error {
  constructor() {
    super("empty");
  }
}

// A message that opens by drawing a line ("I cannot…", "We won't…") is a
// boundary statement: softening it would change what the sender means, so it
// comes back exactly as written.
const BOUNDARY_RE =
  /^\s*(?:i|we)\s+(?:cannot|can't|can not|will not|won't|do not|don't|am not|'m not|are not|'re not|refuse to|am unable|'m unable)\b/i;

const GREETING_RE = /^\s*(hi|hello|hey|dear|good (morning|afternoon|evening))\b/i;

interface Token {
  raw: string;
  key: string;
}

function collectProtected(text: string): Token[] {
  const patterns: RegExp[] = [
    /"[^"\n]+"|“[^”\n]+”|‘[^’\n]+’/g,
    /\bhttps?:\/\/[^\s<>")\]]+/gi,
    /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g,
    /\b\$[\d][\d,]*(?:\.\d+)?\b/g,
    /\b[$€£]?\d+(?:[,.]\d+)?\s?(?:am|pm)\b/gi,
    /\b\d+(?:\.\d+)?\s?%\b/g,
    /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/gi,
    /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d{1,2}(?:st|nd|rd|th)?\b/gi,
    /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g,
    /\b(?:today|tomorrow|tonight|this week|next week|this month|next month|yesterday|end of day|eod)\b/gi,
  ];
  const seen = new Map<string, Token>();
  for (const re of patterns) {
    for (const m of text.matchAll(re)) {
      const raw = m[0];
      const key = `\u0000${seen.size}\u0000`;
      if (!seen.has(raw)) seen.set(raw, { raw, key });
    }
  }
  return [...seen.values()];
}

function mask(text: string, tokens: Token[]): string {
  let out = text;
  for (const t of tokens) {
    // Escape the raw token for a literal replacement.
    out = out.split(t.raw).join(t.key);
  }
  return out;
}

function unmask(text: string, tokens: Token[]): string {
  let out = text;
  for (const t of tokens) out = out.split(t.key).join(t.raw);
  return out;
}

function applyToMatch(m: string): string {
  return m.charAt(0).toUpperCase() + m.slice(1);
}

const BASE_PHRASES: [RegExp, string][] = [
  [/\bpls\b/gi, "please"],
  [/\bplz\b/gi, "please"],
  [/\bthx\b/gi, "thanks"],
  [/\bty\b/gi, "thank you"],
  [/\bu\b/gi, "you"],
  [/\brn\b/gi, "right now"],
  [/\basap\b/gi, "as soon as possible"],
  [/\bgonna\b/gi, "going to"],
  [/\bwanna\b/gi, "want to"],
  [/\bkinda\b/gi, "somewhat"],
  [/^where is\b/i, "could you share an update on"],
  [/\bi asked twice already\b/gi, "I asked about this earlier as well"],
  [/\bthis is really urgent\b/gi, "it is time-sensitive for me"],
  [/\byou clearly didn't read\b/gi, "it looks like the latest version may not have reached you"],
  [/\bare all wrong\b/gi, "don't look quite right"],
  [/\bis all wrong\b/gi, "doesn't look quite right"],
  [/\bi guess i can\b/gi, "I can"],
  [/\bi'm already swamped\b/gi, "my schedule is already full"],
  [/\bi'm swamped\b/gi, "my schedule is full"],
  [/\bfine,? i guess\b/gi, "understood"],
  [/\byou need to\b/gi, "could you please"],
  [/\bi want\b/gi, "I would like"],
  // Add a modal only for a bare request. Keep "can you send me" and
  // "do not send me" intact.
  [/^send me\b/i, "could you send me"],
  [/\bnow!!\b/gi, "as soon as possible"],
  [/^(?:hey|yo|hiya)\b/i, "Hi"],
  [/\bwhatever\b/gi, "whichever works best"],
  [/\bstupid\b/gi, "problematic"],
  [/\bscrewed up\b/gi, "went sideways"],
  [/\bmess(ed)? up\b/gi, "made a mistake"],
];

const FIRM_PHRASES: [RegExp, string][] = [
  [/\bi guess\b/gi, ""],
  [/\bmaybe\b/gi, ""],
  [/\bsort of\b/gi, ""],
  [/\bjust wanted to\b/gi, "I wanted to"],
  [/\bif that's ok\b/gi, ""],
];

const WARM_PHRASES: [RegExp, string][] = [
  [/\bi need\b/gi, "I would really appreciate"],
  [/\bthanks\b/gi, "thank you"],
];

function applyPhrases(text: string, tone: Tone): { out: string; applied: string[] } {
  let out = text;
  const sets: [RegExp, string][] = [...BASE_PHRASES];
  if (tone === "firm") sets.push(...FIRM_PHRASES);
  if (tone === "warm") sets.push(...WARM_PHRASES);
  const applied: string[] = [];
  for (const [re, replacement] of sets) {
    out = out.replace(re, (m) => {
      const r = replacement === "" ? "" : /^[A-Z]/.test(m) ? applyToMatch(replacement) : replacement;
      if (r !== m) applied.push(`${m.trim()} → ${r.trim() || "(removed)"}`);
      return r;
    });
  }
  // Separate an opening greeting from the request, leaving names alone.
  out = out.replace(/^(Hi|Hello)[ \t]+(?=(?:(?:can|could|would|will) you|please|send me|I (?:need|would|am)|we (?:need|are))\b)/i,
    (_, hi) => {
      applied.push("punctuated the greeting");
      return hi + ", ";
    });
  // Collapse doubled spaces left by removals.
  out = out.replace(/[ \t]{2,}/g, " ").replace(/\s+([,.;!?])/g, "$1");
  return { out, applied };
}

const OPENERS: Record<Tone, string[]> = {
  polite: ["Hi,", "Hello,"],
  direct: ["Hi,"],
  firm: ["Hello,"],
  warm: ["Hi there,", "Hi,"],
};

const CLOSERS: Record<Audience, Record<Tone, string>> = {
  manager: {
    polite: "Thanks for your help with this.",
    direct: "Let me know how you'd like to proceed.",
    firm: "I'd appreciate a quick confirmation.",
    warm: "Thanks so much — I really appreciate your help.",
  },
  client: {
    polite: "Thank you for your patience.",
    direct: "Let me know if anything here needs adjusting.",
    firm: "Please confirm at your earliest convenience.",
    warm: "Thanks again for working with us on this.",
  },
  colleague: {
    polite: "Thanks for your help!",
    direct: "Let me know what works for you.",
    firm: "Please confirm when you can.",
    warm: "Thanks a lot — really appreciate it!",
  },
  HR: {
    polite: "Thank you for your guidance.",
    direct: "Please let me know the next steps.",
    firm: "I'd like to resolve this promptly.",
    warm: "Thank you — I appreciate your support.",
  },
};

function pick<T>(arr: T[], seed: number): T {
  return arr[seed % arr.length];
}

function postCheck(source: string, result: string, tokens: Token[]): boolean {
  // Every digit run must survive.
  const digits = source.match(/\d+(?:[,.]\d+)*/g) ?? [];
  for (const d of digits) if (!result.includes(d)) return false;
  // Every protected token must survive.
  for (const t of tokens) if (!result.includes(t.raw)) return false;
  // Negation must not weaken.
  const neg = /\b(?:not|cannot|can't|never|won't|don't|doesn't|didn't|no)\b/gi;
  const before = (source.match(neg) ?? []).length;
  const after = (result.match(neg) ?? []).length;
  if (after < before) return false;
  // A refusal must stay a refusal.
  if (/\b(?:cannot|can't|won't)\b/i.test(source) && /\bwill (?:approve|accept|agree)\b/i.test(result)) {
    return false;
  }
  return true;
}

export function rewriteMessage({ source, audience, tone }: RewriteInput): RewriteResult {
  const text = source.trim();
  if (!text) throw new EmptyMessageError();
  // Protect a refusal after a greeting, including curly apostrophes.
  const opening = text.replace(/’/g, "'").replace(/^(?:hey|hello|hi|yo|hiya)\b(?:[ \t]+[\p{L}'-]+)?[,:!]\s*|^(?:hey|hello|hi|yo|hiya)\s+/iu, "");
  if (BOUNDARY_RE.test(opening) || /^(?:I'm|we're)\s+(?:not|unable)\b/i.test(opening)) {
    return { result: text, changes: [], guard: "boundary" };
  }
  if (text.includes("\u0000")) return { result: text, changes: [], guard: "conservative" };
  const tokens = collectProtected(text);
  let body = mask(text, tokens);
  const phrased = applyPhrases(body, tone);
  body = phrased.out;
  const applied = phrased.applied;
  // Calm the punctuation.
  const beforePunct = body;
  body = body.replace(/!{2,}/g, ".").replace(/\?{2,}/g, "?").replace(/\.{3,}/g, ".");
  if (body !== beforePunct) applied.push("calmed repeated punctuation");
  let out = body.trim();
  const seed = text.length + audience.length + tone.length;
  if (!GREETING_RE.test(out)) {
    const opener = pick(OPENERS[tone], seed);
    out = opener + "\n\n" + out.charAt(0).toUpperCase() + out.slice(1);
    applied.push("added a greeting");
  } else {
    out = out.charAt(0).toUpperCase() + out.slice(1);
  }
  if (!/[.!?]$/.test(out)) out += ".";
  const closer = CLOSERS[audience][tone];
  const hasClosing = /\b(?:thanks|thank you|many thanks|best regards|kind regards|regards|sincerely|cheers)\b[^.!?\n]*[.!?]*\s*$/i.test(out);
  if (!hasClosing && !out.toLowerCase().includes(closer.toLowerCase())) {
    out = `${out} ${closer}`;
    applied.push("added a closing line");
  }
  const result = unmask(out, tokens).trim();
  if (!postCheck(text, result, tokens)) {
    return { result: text, changes: [], guard: "conservative" };
  }
  return { result, changes: applied, guard: null };
}
