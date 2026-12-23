// The site's own copy renderer. Frozen copy in content/*.json is prose with
// two markdown touches: [label](/href/) links and **bold**. Printing a prose
// field as a bare expression shows those brackets to the visitor, so every
// body/lede/answer goes through renderCopy, which returns real elements.
import Link from "next/link";

type Token = React.ReactNode;

const MARKDOWN_LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;

function inline(text: string, keyPrefix: string): Token[] {
  const out: Token[] = [];
  let last = 0;
  let i = 0;
  MARKDOWN_LINK.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MARKDOWN_LINK.exec(text)) !== null) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const label = match[1];
    const href = match[2];
    const key = `${keyPrefix}-l${i++}`;
    out.push(
      href.startsWith("#") || href.startsWith("/") ? (
        <Link key={key} href={href}>
          {label}
        </Link>
      ) : (
        <a key={key} href={href} rel="nofollow noopener">
          {label}
        </a>
      ),
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** One line of copy: links linked, **bold** bold, everything else as written. */
export function renderCopy(text: string, key = "c"): React.ReactNode {
  if (!text) return null;
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  const out: Token[] = [];
  parts.forEach((part, index) => {
    if (!part) return;
    const key2 = `${key}-${index}`;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      out.push(<strong key={key2}>{inline(part.slice(2, -2), key2)}</strong>);
    } else {
      out.push(<span key={key2}>{inline(part, key2)}</span>);
    }
  });
  return out;
}
