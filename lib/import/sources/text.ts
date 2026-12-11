/**
 * Rich text → plain text for imports: Atlassian Document Format (Jira Cloud
 * v3), HTML (Tuleap, Jira rendered fields) and Jira wiki markup (Jira v2 /
 * CSV exports). Pure functions, no dependencies.
 */

// ---------------------------------------------------------------------------
// Shared helpers

/** Trim trailing spaces per line, collapse 3+ newlines, trim the ends. */
function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t ]+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+|\s+$/g, "");
}

function linkText(text: string, href: string | undefined): string {
  if (!href) return text;
  const t = text.trim();
  if (!t) return href;
  const bare = href.replace(/^mailto:/i, "");
  if (t === href || t === bare || t.replace(/\/$/, "") === href.replace(/\/$/, "")) return text;
  return `${text} (${bare})`;
}

// ---------------------------------------------------------------------------
// Atlassian Document Format

export type AdfNode = {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: AdfNode[];
};

function attr(node: AdfNode, name: string): string | undefined {
  const v = node.attrs?.[name];
  return v === undefined || v === null || v === "" ? undefined : String(v);
}

/** Inline content of a node → one string (may contain "\n" from hardBreak). */
function adfInline(nodes: AdfNode[] | undefined): string {
  if (!nodes) return "";
  let out = "";
  for (const n of nodes) out += adfInlineNode(n);
  return out;
}

function adfInlineNode(n: AdfNode): string {
  switch (n.type) {
    case "text": {
      const text = n.text ?? "";
      const link = n.marks?.find((m) => m.type === "link");
      const href = link?.attrs?.href;
      return typeof href === "string" ? linkText(text, href) : text;
    }
    case "hardBreak":
      return "\n";
    case "mention": {
      const t = attr(n, "text") ?? attr(n, "displayName") ?? "someone";
      return t.startsWith("@") ? t : `@${t}`;
    }
    case "emoji":
      return attr(n, "text") ?? attr(n, "shortName") ?? "";
    case "inlineCard":
    case "blockCard":
    case "embedCard": {
      const url = attr(n, "url");
      if (url) return url;
      const data = n.attrs?.data as { url?: string; name?: string } | undefined;
      return data?.url ?? data?.name ?? "";
    }
    case "status":
      return attr(n, "text") ? `[${attr(n, "text")}]` : "";
    case "date": {
      const ts = Number(attr(n, "timestamp"));
      return Number.isFinite(ts) ? new Date(ts).toISOString().slice(0, 10) : "";
    }
    case "placeholder":
      return "";
    case "mediaInline":
    case "media":
      return attr(n, "alt") ? `[${attr(n, "alt")}]` : "[attachment]";
    default:
      // Unknown inline (or a block inside inline position): render its children.
      return n.content ? adfInline(n.content) : (n.text ?? "");
  }
}

const ADF_BLOCKS = new Set([
  "paragraph",
  "heading",
  "bulletList",
  "orderedList",
  "listItem",
  "codeBlock",
  "blockquote",
  "rule",
  "table",
  "tableRow",
  "tableHeader",
  "tableCell",
  "panel",
  "expand",
  "nestedExpand",
  "mediaSingle",
  "mediaGroup",
  "taskList",
  "taskItem",
  "decisionList",
  "decisionItem",
  "blockCard",
  "embedCard",
  "layoutSection",
  "layoutColumn",
  "multiBodiedExtension",
  "extensionFrame",
  "bodiedExtension",
  "extension",
  "doc",
]);

/** Renders a sequence of blocks; returns lines. `compact` = no blank lines between blocks (inside list items / cells). */
function adfBlocks(nodes: AdfNode[] | undefined, compact = false): string[] {
  if (!nodes) return [];
  const out: string[] = [];
  let inlineRun: AdfNode[] = [];
  const flushInline = () => {
    if (!inlineRun.length) return;
    const lines = adfInline(inlineRun).split("\n");
    pushBlock(lines);
    inlineRun = [];
  };
  const pushBlock = (lines: string[]) => {
    if (!lines.length) return;
    if (out.length && !compact) out.push("");
    out.push(...lines);
  };
  for (const n of nodes) {
    if (!ADF_BLOCKS.has(n.type)) {
      inlineRun.push(n);
      continue;
    }
    flushInline();
    pushBlock(adfBlock(n));
  }
  flushInline();
  return out;
}

function prefixLines(lines: string[], first: string, rest: string): string[] {
  return lines.map((l, i) => (i === 0 ? first : rest) + l);
}

function adfBlock(n: AdfNode): string[] {
  switch (n.type) {
    case "doc":
      return adfBlocks(n.content);
    case "paragraph": {
      const text = adfInline(n.content);
      return text.trim() ? text.split("\n") : [];
    }
    case "heading": {
      const text = adfInline(n.content).replace(/\n/g, " ").trim();
      return text ? [text] : [];
    }
    case "bulletList":
    case "orderedList": {
      const ordered = n.type === "orderedList";
      let num = Number(n.attrs?.order ?? 1);
      if (!Number.isFinite(num)) num = 1;
      const lines: string[] = [];
      for (const item of n.content ?? []) {
        const itemLines = item.type === "listItem" ? adfBlocks(item.content, true) : adfBlock(item);
        const marker = ordered ? `${num++}. ` : "- ";
        if (!itemLines.length) {
          lines.push(marker.trimEnd());
          continue;
        }
        lines.push(...prefixLines(itemLines, marker, " ".repeat(marker.length)));
      }
      return lines;
    }
    case "listItem":
      return adfBlocks(n.content, true);
    case "taskList":
    case "decisionList": {
      const lines: string[] = [];
      for (const item of n.content ?? []) {
        if (item.type === "taskList" || item.type === "decisionList") {
          lines.push(...adfBlock(item).map((l) => "  " + l));
          continue;
        }
        const text = adfInline(item.content).split("\n");
        const marker = item.type === "taskItem" ? (attr(item, "state") === "DONE" ? "[x] " : "[ ] ") : "- ";
        lines.push(...prefixLines(text, marker, " ".repeat(marker.length)));
      }
      return lines;
    }
    case "taskItem":
    case "decisionItem":
      return adfInline(n.content).split("\n");
    case "codeBlock": {
      const code = (n.content ?? []).map((c) => c.text ?? "").join("").replace(/\n+$/, "");
      const lang = attr(n, "language") ?? "";
      return ["```" + lang, ...code.split("\n"), "```"];
    }
    case "blockquote":
      return adfBlocks(n.content).map((l) => (l ? "> " + l : ">"));
    case "rule":
      return ["---"];
    case "panel":
    case "layoutSection":
    case "layoutColumn":
    case "bodiedExtension":
    case "multiBodiedExtension":
    case "extensionFrame":
      return adfBlocks(n.content);
    case "expand":
    case "nestedExpand": {
      const title = attr(n, "title");
      const body = adfBlocks(n.content);
      return title ? [title, ...body] : body;
    }
    case "table": {
      const lines: string[] = [];
      for (const row of n.content ?? []) {
        if (row.type !== "tableRow") continue;
        const cells = (row.content ?? []).map((cell) => adfBlocks(cell.content, true).join(" ").replace(/\s+/g, " ").trim());
        lines.push(cells.join(" | "));
      }
      return lines;
    }
    case "tableRow":
      return [(n.content ?? []).map((c) => adfBlocks(c.content, true).join(" ").trim()).join(" | ")];
    case "tableHeader":
    case "tableCell":
      return adfBlocks(n.content, true);
    case "mediaSingle":
    case "mediaGroup": {
      const media = (n.content ?? []).filter((c) => c.type === "media");
      return media.length ? [media.map((m) => adfInlineNode(m)).join(" ")] : [];
    }
    case "blockCard":
    case "embedCard": {
      const t = adfInlineNode(n);
      return t ? [t] : [];
    }
    case "extension":
      return [];
    default:
      return adfBlocks(n.content);
  }
}

/** ADF document (or any ADF node, or a plain string) → plain text. */
export function adfToText(doc: unknown): string {
  if (doc === null || doc === undefined) return "";
  if (typeof doc === "string") return tidy(doc).trim();
  if (typeof doc !== "object") return "";
  const node = doc as AdfNode;
  if (typeof node.type !== "string") return "";
  const lines = ADF_BLOCKS.has(node.type) ? adfBlock(node) : adfInline([node]).split("\n");
  return tidy(lines.join("\n"));
}

// ---------------------------------------------------------------------------
// HTML

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  bull: "•",
  middot: "·",
  copy: "©",
  reg: "®",
  trade: "™",
  euro: "€",
  pound: "£",
  yen: "¥",
  cent: "¢",
  deg: "°",
  times: "×",
  divide: "÷",
  laquo: "«",
  raquo: "»",
  rarr: "→",
  larr: "←",
  uarr: "↑",
  darr: "↓",
  harr: "↔",
  shy: "",
  zwj: "",
  zwnj: "",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return m;
      if (code === 0) return "";
      return String.fromCodePoint(code);
    }
    const named = NAMED_ENTITIES[e.toLowerCase()];
    return named ?? m;
  });
}

const HTML_BLOCK = new Set([
  "p",
  "div",
  "section",
  "article",
  "header",
  "footer",
  "main",
  "aside",
  "nav",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "dl",
  "dt",
  "dd",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "figure",
  "figcaption",
  "form",
  "fieldset",
  "address",
  "details",
  "summary",
]);
const HTML_SKIP = new Set(["script", "style", "head", "title", "template", "noscript", "svg", "object", "iframe"]);

function getAttr(attrs: string, name: string): string | undefined {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i");
  const m = re.exec(attrs);
  if (!m) return undefined;
  return decodeEntities(m[1] ?? m[2] ?? m[3] ?? "");
}

/** HTML fragment → plain text with paragraphs, "- " lists, "a | b" table rows and "text (url)" links. */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return "";
  const src = String(html);
  let out = "";
  const lists: { ordered: boolean; n: number }[] = [];
  const links: { href?: string; start: number }[] = [];
  let pre = 0;
  let quote = 0;
  let skip: string | null = null;
  let cellIndex = 0;
  let lineStart = true;

  const indent = () => "  ".repeat(Math.max(0, lists.length - 1));
  const quotePrefix = () => (quote ? "> ".repeat(quote) : "");
  const write = (s: string) => {
    if (!s) return;
    if (lineStart) {
      out += quotePrefix();
      if (lists.length) out += indent() + "  ";
    }
    out += s;
    lineStart = s.endsWith("\n");
  };
  const newline = () => {
    if (!lineStart) {
      out += "\n";
      lineStart = true;
    }
  };
  const blankLine = () => {
    newline();
    if (lists.length) return; // keep lists compact
    if (out && !out.endsWith("\n\n")) out += "\n";
  };

  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<!(?:[^>]*)>|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)|(<)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const [, cdata, closing, rawTag, attrs, text, lt] = m;
    if (skip) {
      if (closing && rawTag?.toLowerCase() === skip) skip = null;
      continue;
    }
    if (cdata !== undefined) {
      write(cdata);
      continue;
    }
    if (text !== undefined || lt !== undefined) {
      let t = decodeEntities(text ?? "<");
      if (!pre) {
        t = t.replace(/[\s ]+/g, " ");
        if (lineStart) t = t.replace(/^ +/, "");
        if (!t) continue;
        write(t);
      } else {
        const parts = t.split("\n");
        parts.forEach((p, i) => {
          if (i > 0) {
            out += "\n";
            lineStart = true;
          }
          if (p) write(p);
        });
      }
      continue;
    }
    if (!rawTag) continue;
    const tag = rawTag.toLowerCase();
    const selfClosing = /\/\s*$/.test(attrs ?? "");
    if (HTML_SKIP.has(tag)) {
      if (!closing && !selfClosing) skip = tag;
      continue;
    }
    if (!closing) {
      switch (tag) {
        case "br":
          if (lineStart && !pre) {
            out += "\n";
          } else {
            out += "\n";
            lineStart = true;
          }
          break;
        case "hr":
          blankLine();
          write("---");
          blankLine();
          break;
        case "ul":
        case "ol": {
          if (!lists.length) blankLine();
          else newline();
          const start = Number(getAttr(attrs ?? "", "start") ?? 1);
          lists.push({ ordered: tag === "ol", n: Number.isFinite(start) ? start : 1 });
          break;
        }
        case "li": {
          newline();
          const list = lists[lists.length - 1];
          const marker = list?.ordered ? `${list.n++}. ` : "- ";
          out += quotePrefix() + indent() + marker;
          lineStart = false;
          break;
        }
        case "pre":
          blankLine();
          pre++;
          break;
        case "blockquote":
          blankLine();
          quote++;
          break;
        case "tr":
          newline();
          cellIndex = 0;
          break;
        case "td":
        case "th":
          if (cellIndex++ > 0) write(" | ");
          break;
        case "a":
          links.push({ href: getAttr(attrs ?? "", "href"), start: out.length });
          break;
        case "img": {
          const alt = getAttr(attrs ?? "", "alt");
          if (alt) write(`[${alt}]`);
          break;
        }
        default:
          if (HTML_BLOCK.has(tag)) blankLine();
      }
    } else {
      switch (tag) {
        case "ul":
        case "ol":
          lists.pop();
          newline();
          if (!lists.length) blankLine();
          break;
        case "li":
          newline();
          break;
        case "pre":
          pre = Math.max(0, pre - 1);
          blankLine();
          break;
        case "blockquote":
          newline();
          quote = Math.max(0, quote - 1);
          blankLine();
          break;
        case "tr":
          newline();
          break;
        case "table":
          blankLine();
          break;
        case "a": {
          const link = links.pop();
          if (link?.href && !/^javascript:/i.test(link.href) && !link.href.startsWith("#")) {
            const inner = out.slice(link.start);
            const replaced = linkText(inner, link.href);
            if (replaced !== inner) {
              out = out.slice(0, link.start) + replaced;
              lineStart = false;
            }
          }
          break;
        }
        default:
          if (HTML_BLOCK.has(tag)) blankLine();
      }
    }
  }
  return tidy(out);
}

// ---------------------------------------------------------------------------
// Jira wiki markup (light cleanup)

/** Jira wiki markup (v2 API / CSV export) → readable plain text. */
export function jiraWikiToText(wiki: string | null | undefined): string {
  if (!wiki) return "";
  let s = String(wiki).replace(/\r\n?/g, "\n");
  // Code / noformat blocks: keep content verbatim, protect from other rules.
  const blocks: string[] = [];
  s = s.replace(/\{(code|noformat)(?::[^}]*)?\}([\s\S]*?)\{\1\}/g, (_m, _t, body: string) => {
    blocks.push(body.replace(/^\n|\n$/g, ""));
    return `\u0000${blocks.length - 1}\u0000`;
  });
  s = s
    .replace(/\{quote\}([\s\S]*?)\{quote\}/g, (_m, body: string) =>
      body
        .replace(/^\n|\n$/g, "")
        .split("\n")
        .map((l) => "> " + l)
        .join("\n"),
    )
    .replace(/\{color(?::[^}]*)?\}/g, "")
    .replace(/\{panel(?::[^}]*)?\}/g, "")
    .replace(/\{anchor:[^}]*\}/g, "")
    .replace(/^h[1-6]\.\s*/gm, "")
    .replace(/^bq\.\s*/gm, "> ")
    .replace(/^(\*+|#+|-)\s+/gm, (_m, marks: string) => {
      const depth = marks === "-" ? 1 : marks.length;
      const ordered = marks[0] === "#";
      return "  ".repeat(depth - 1) + (ordered ? "1. " : "- ");
    })
    // Tables: ||h||h|| and |c|c|
    .replace(/^\|\|(.*?)\|\|\s*$/gm, (_m, row: string) => row.split("||").map((c) => c.trim()).join(" | "))
    .replace(/^\|(.*?)\|\s*$/gm, (_m, row: string) => row.split("|").map((c) => c.trim()).join(" | "))
    // Mentions
    .replace(/\[~accountid:([^\]]+)\]/g, "@user")
    .replace(/\[~([^\]]+)\]/g, "@$1")
    // Links: [text|url], [url]
    .replace(/\[([^\]|]+)\|([^\]]+)\]/g, (_m, text: string, url: string) => linkText(text, url.trim()))
    .replace(/\[((?:https?:\/\/|mailto:)[^\]]+)\]/g, "$1")
    // Images / attachments: !image.png|thumbnail!
    .replace(/!([^!\s][^!\n]*?)(?:\|[^!\n]*)?!/g, (_m, name: string) => `[${name}]`)
    // Inline formatting
    .replace(/\{\{([^}]+)\}\}/g, "$1")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,:;!?]|$)/gm, "$1$2")
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,:;!?]|$)/gm, "$1$2")
    .replace(/(^|[\s(])\+([^+\n]+)\+(?=[\s).,:;!?]|$)/gm, "$1$2")
    .replace(/(^|[\s(])\^([^^\n]+)\^(?=[\s).,:;!?]|$)/gm, "$1$2")
    .replace(/(^|[\s(])~([^~\n]+)~(?=[\s).,:;!?]|$)/gm, "$1$2")
    .replace(/(^|[\s(])\?\?([^?\n]+)\?\?(?=[\s).,:;!?]|$)/gm, "$1$2")
    .replace(/^----\s*$/gm, "---")
    .replace(/\\\\/g, "\n");
  s = s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => "```\n" + blocks[Number(i)] + "\n```");
  return tidy(s);
}
