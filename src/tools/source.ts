/**
 * Where a script's Fountain text is: a whole .fountain file, or the first
 * ```fountain block of a Markdown note (the way the user keeps plays).
 */

export interface FountainSource {
  /** The Fountain text itself. */
  text: string;
  /** The file line (from 0) the text starts on. */
  startLine: number;
}

const FENCE_RE = /^\s*(```+|~~~+)\s*fountain\s*$/i;

/** The Fountain text of a file, or null if a Markdown note has no ```fountain block. */
export function extractFountain(content: string, isFountainFile: boolean): FountainSource | null {
  if (isFountainFile) return { text: content, startLine: 0 };
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = FENCE_RE.exec(lines[i]);
    if (!m) continue;
    const fence = m[1];
    let end = i + 1;
    while (end < lines.length && !lines[end].trim().startsWith(fence[0].repeat(fence.length))) end++;
    return { text: lines.slice(i + 1, end).join("\n") + "\n", startLine: i + 1 };
  }
  return null;
}

export interface TitleFields {
  title: string;
  author: string;
  draft: string;
}

/**
 * The script with a title page carrying these fields. An existing title page is
 * replaced: its other keys (contact, date, …) are kept, and title, author and
 * draft are taken from `fields` where they're filled in.
 */
export function withTitlePage(text: string, fields: TitleFields, titlePage: { key: string; values: string[]; endLine: number }[]): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let body = lines;
  const kept = new Map<string, string[]>();
  if (titlePage.length > 0) {
    for (const e of titlePage) kept.set(e.key, e.values);
    let start = Math.max(...titlePage.map((e) => e.endLine)) + 1;
    while (start < lines.length && lines[start].trim() === "") start++;
    body = lines.slice(start);
  }
  if (fields.title.trim()) kept.set("title", [fields.title.trim()]);
  if (fields.author.trim()) kept.set("author", [fields.author.trim()]);
  if (fields.draft.trim()) kept.set("draft", [fields.draft.trim()]);
  if (kept.size === 0) return body.join("\n");
  const order = ["title", "credit", "author", "authors", "source", "draft", "draft date", "contact"];
  const keys = [...kept.keys()].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  const head: string[] = [];
  for (const key of keys) {
    const [first = "", ...rest] = kept.get(key)!;
    const name = key.replace(/(^|\s)\w/g, (c) => c.toUpperCase());
    head.push(`${name}: ${first}`, ...rest.map((v) => `    ${v}`));
  }
  return [...head, "", ...body].join("\n");
}

/** Whether a note is a script: a .fountain file, or a note with a ```fountain block. */
export function isScriptText(content: string, isFountainFile: boolean): boolean {
  return extractFountain(content, isFountainFile) !== null;
}

const NON_PRINTING_SECTION_RE = /^\s*#\s*(boneyard|snippets|корзина|заготовки|сниппеты)\s*$/iu;

/** The script without a `# boneyard` / `# Snippets` section and everything after it (they don't print). */
export function withoutNonPrinting(text: string): string {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => NON_PRINTING_SECTION_RE.test(l));
  return at < 0 ? text : lines.slice(0, at).join("\n").replace(/\s+$/, "") + "\n";
}
