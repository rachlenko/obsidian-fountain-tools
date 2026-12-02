/**
 * Snippets for the "writer" port, after the Fountain plugin by Bjoern
 * Grundmann (MIT, https://github.com/bgrundmann/obsidian-fountain): pieces
 * of script kept in the script itself, under a `# Snippets` section (up to
 * `###`), one after another, separated by page breaks (`===`). Pure logic,
 * no Obsidian.
 */

import { lineOffsets } from "./text";

const SNIPPETS_HEADING_RE = /^[ \t]*#{1,3}(?!#)[ \t]*.*(snippets|сниппеты|заготовки)/iu;
const SECTION_RE = /^[ \t]*#{1,3}(?!#)/;
const PAGE_BREAK_RE = /^[ \t]*={3,}[ \t]*$/;

export interface Snippet {
  text: string;
  /** Line (from 0) of its first line. */
  line: number;
}

export interface SnippetsSection {
  /** The heading's line, and the line after the section (the next section as deep, or the end). */
  line: number;
  endLine: number;
  snippets: Snippet[];
}

/** The script's snippets section, or undefined if it has none. */
export function findSnippets(source: string): SnippetsSection | undefined {
  const lines = source.split("\n").map((l) => l.replace(/\r$/, ""));
  const head = lines.findIndex((l) => SNIPPETS_HEADING_RE.test(l));
  if (head < 0) return undefined;
  const depth = /#+/.exec(lines[head])![0].length;
  let end = head + 1;
  while (end < lines.length) {
    const m = SECTION_RE.exec(lines[end]);
    if (m && /#+/.exec(lines[end])![0].length <= depth) break;
    end++;
  }
  const snippets: Snippet[] = [];
  let current: string[] = [];
  let currentLine = head + 1;
  const flush = () => {
    const text = current.join("\n").trim();
    if (text) snippets.push({ text, line: currentLine + current.findIndex((l) => l.trim() !== "") });
  };
  for (let i = head + 1; i < end; i++) {
    if (PAGE_BREAK_RE.test(lines[i])) {
      flush();
      current = [];
      currentLine = i + 1;
    } else current.push(lines[i]);
  }
  flush();
  return { line: head, endLine: end, snippets };
}

/**
 * The change that adds a snippet at the top of the snippets section, making
 * a `# Snippets` section at the end of the script if there isn't one.
 */
export function addSnippetChange(source: string, snippet: string): { from: number; to: number; insert: string } {
  const text = snippet.replace(/\r\n/g, "\n").trim();
  const section = findSnippets(source);
  if (!section) {
    const ending = source.length === 0 || source.endsWith("\n\n") ? "" : source.endsWith("\n") ? "\n" : "\n\n";
    return { from: source.length, to: source.length, insert: `${ending}# Snippets\n\n${text}\n\n===\n` };
  }
  const starts = lineOffsets(source);
  const at = section.line + 1 < starts.length ? starts[section.line + 1] : source.length;
  const lead = at === source.length && !source.endsWith("\n") ? "\n" : "";
  return { from: at, to: at, insert: `${lead}\n${text}\n\n===\n` };
}
