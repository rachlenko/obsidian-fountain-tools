/**
 * Fountain styling while editing Markdown notes: which lines of a note are
 * Fountain, and what each of them is.
 *
 * Ported from Fountain Editor by Caleb Chuang (chuangcaleb), MIT
 * (https://github.com/chuangcaleb/obsidian-fountain-editor). The original
 * styled a whole note marked by `tags: fountain`, `cssclasses: fountain` or a
 * `.fountain.md` name, with its own line-by-line regex tokenizer. Here the
 * inside of every ```fountain block is styled too, and lines are classified
 * by this plugin's parser (parseFountain), so Russian headings, `@` cues,
 * title pages and notes look the same as in the reading view and the PDF.
 *
 * Pure logic: no "obsidian" or CodeMirror imports, so it can be tested.
 */

import { parseInline } from "../../fountain/inline";
import { parseFountain } from "../../fountain/parser";

export interface AnalyzeOptions {
  /** The note's vault path, for `.fountain.md` names. */
  path?: string;
  /** Style whole notes marked as Fountain (tag, cssclass, `.fountain.md`). */
  wholeNotes: boolean;
  /** In whole notes, leave `>` lines as Markdown blockquotes, not forced transitions. */
  preferBlockquote: boolean;
}

/** A run of Fountain lines in the note: [startLine, endLine), lines counted from 0. */
export interface Region {
  startLine: number;
  endLine: number;
}

/** A styled stretch of the note, in note offsets. */
export interface Mark {
  from: number;
  to: number;
  cls: string;
}

export interface NoteAnalysis {
  /** Whether the whole note is Fountain (not just its ```fountain blocks). */
  whole: boolean;
  regions: Region[];
  /** CSS classes by note line (from 0); lines with nothing to show are absent. */
  lineClasses: Map<number, string>;
  /** Forcing marks, scene numbers, title-page keys, character extensions, notes, boneyard. */
  marks: Mark[];
  /** Notes and boneyard, which inline emphasis inside them should ignore. */
  hidden: Mark[];
}

const EMPTY: NoteAnalysis = { whole: false, regions: [], lineClasses: new Map(), marks: [], hidden: [] };

const FENCE_OPEN_RE = /^\s*(`{3,}|~{3,})\s*([^`\s]*)/;
const CHARACTER_EXTENSION_RE = /(\([^)]*\))\s*\^?\s*$/;

interface Fence {
  /** The opening fence line. */
  open: number;
  /** The closing fence line, or the line count if the block is never closed. */
  close: number;
  fountain: boolean;
}

/** Fenced code blocks, as Markdown reads them: a closing fence is at least as long as the opening one. */
export function findFences(lines: string[]): Fence[] {
  const fences: Fence[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = FENCE_OPEN_RE.exec(lines[i]);
    if (!m) continue;
    const fence = m[1];
    const closeRe = new RegExp(`^\\s*${fence[0] === "`" ? "`" : "~"}{${fence.length},}\\s*$`);
    let close = i + 1;
    while (close < lines.length && !closeRe.test(lines[close])) close++;
    fences.push({ open: i, close, fountain: m[2].toLowerCase() === "fountain" });
    i = close;
  }
  return fences;
}

/** Where the YAML frontmatter ends: the line after its closing `---`, or 0 if there's none. */
export function frontmatterEnd(lines: string[]): number {
  if (lines[0]?.trim() !== "---") return 0;
  for (let i = 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t === "---" || t === "...") return i + 1;
  }
  return 0;
}

/** Values of a frontmatter list key, written inline (`tags: [a, b]`, `tags: a b`) or as a `- item` list. */
function frontmatterValues(lines: string[], end: number, keys: string[]): string[] {
  const out: string[] = [];
  const clean = (v: string) => v.trim().replace(/^["']|["']$/g, "").replace(/^#/, "").trim().toLowerCase();
  for (let i = 1; i < end - 1; i++) {
    const m = /^([A-Za-z_-]+)\s*:\s*(.*)$/.exec(lines[i]);
    if (!m || !keys.includes(m[1].toLowerCase())) continue;
    const inline = m[2].trim();
    if (inline) {
      for (const v of inline.replace(/^\[|\]$/g, "").split(/[,\s]+/)) if (clean(v)) out.push(clean(v));
      continue;
    }
    for (let j = i + 1; j < end - 1; j++) {
      const item = /^\s*-\s*(.*)$/.exec(lines[j]);
      if (!item) break;
      if (clean(item[1])) out.push(clean(item[1]));
    }
  }
  return out;
}

/**
 * Whether a note is marked as Fountain the way Fountain Editor marks it: a
 * `.fountain.md` name, or `fountain` in its `tags` or `cssclasses`.
 */
export function isFountainNote(text: string, path?: string): boolean {
  if (path && /\.fountain(\.md)?$/i.test(path)) return true;
  const lines = text.slice(0, 4000).split("\n");
  const end = frontmatterEnd(lines);
  if (end === 0) return false;
  return frontmatterValues(lines, end, ["tags", "tag", "cssclasses", "cssclass"]).includes("fountain");
}

/** Replaces every character but line breaks with spaces, so a parser sees blank lines and offsets stay put. */
function blank(s: string): string {
  return s.replace(/[^\n]/g, " ");
}

/** Lines in a region shown with the screenplay layout, by element type. */
function elementClass(type: string, extra: { dual?: boolean; italic?: boolean }): string {
  let cls = `ftmd-line ftmd-${type.replace(/_/g, "-")}`;
  if (extra.dual) cls += " ftmd-dual";
  if (extra.italic) cls += " ftmd-lyric";
  return cls;
}

/** Styles one region (text already masked where it isn't Fountain) into the analysis. */
function analyzeRegion(text: string, startLine: number, base: number, out: NoteAnalysis, preferBlockquote: boolean): void {
  const script = parseFountain(text);
  const regionLines = text.split("\n");
  for (const [line, role] of script.lineRoles) {
    if (regionLines[line]?.trim()) out.lineClasses.set(startLine + line, `ftmd-line ftmd-${role}`);
  }
  for (const el of script.elements) {
    if (preferBlockquote && el.type === "transition" && regionLines[el.line].trimStart().startsWith(">")) continue;
    const cls = elementClass(el.type, el);
    for (let line = el.line; line <= el.endLine; line++) out.lineClasses.set(startLine + line, cls);
    if (el.type === "character") {
      const m = CHARACTER_EXTENSION_RE.exec(text.slice(el.from, el.to));
      if (m && m.index > 0) out.marks.push({ from: base + el.from + m.index, to: base + el.from + m.index + m[1].length, cls: "ftmd-extension" });
    }
  }
  for (const span of script.spans) {
    if (span.to <= span.from) continue;
    const mark = { from: base + span.from, to: base + span.to, cls: `ftmd-${span.kind}` };
    out.marks.push(mark);
    if (span.kind === "boneyard" || span.kind === "note") out.hidden.push(mark);
  }
}

/** Finds the note's Fountain text and classifies each of its lines with parseFountain. */
export function analyzeNote(text: string, options: AnalyzeOptions): NoteAnalysis {
  const whole = options.wholeNotes && isFountainNote(text, options.path);
  if (!whole && !/fountain/i.test(text)) return EMPTY;

  const lines = text.split("\n");
  const starts: number[] = [];
  let at = 0;
  for (const l of lines) {
    starts.push(at);
    at += l.length + 1;
  }
  const lineText = (from: number, to: number) => (to > from ? text.slice(starts[from], starts[to - 1] + lines[to - 1].length) : "");

  const fences = findFences(lines);
  const out: NoteAnalysis = { whole, regions: [], lineClasses: new Map(), marks: [], hidden: [] };

  for (const f of fences) {
    if (!f.fountain || f.close <= f.open + 1) continue;
    const region = { startLine: f.open + 1, endLine: f.close };
    out.regions.push(region);
    analyzeRegion(lineText(region.startLine, region.endLine), region.startLine, starts[region.startLine], out, false);
  }

  if (whole) {
    const startLine = frontmatterEnd(lines);
    if (startLine < lines.length) {
      // The note body, with code blocks (Fountain ones are styled on their own),
      // Obsidian %% comments %%, HTML comments and, if asked, blockquotes blanked out.
      const body = lines.slice(startLine);
      for (const f of fences) {
        for (let i = Math.max(f.open, startLine); i <= Math.min(f.close, lines.length - 1); i++) body[i - startLine] = blank(body[i - startLine]);
      }
      if (options.preferBlockquote) {
        for (let i = 0; i < body.length; i++) {
          const t = body[i].trim();
          if (t.startsWith(">") && !t.endsWith("<")) body[i] = blank(body[i]);
        }
      }
      const masked = body.join("\n").replace(/%%[\s\S]*?(%%|$)|<!--[\s\S]*?(-->|$)/g, blank);
      out.regions.push({ startLine, endLine: lines.length });
      analyzeRegion(masked, startLine, starts[startLine], out, options.preferBlockquote);
    }
  }

  out.marks.sort((a, b) => a.from - b.from);
  out.hidden.sort((a, b) => a.from - b.from);
  return out;
}

/** The line's text with notes and boneyard blanked, so emphasis inside them is ignored. */
function visibleText(text: string, lineFrom: number, hidden: Mark[]): string {
  const lineTo = lineFrom + text.length;
  let out = text;
  for (const span of hidden) {
    if (span.to <= lineFrom || span.from >= lineTo) continue;
    const a = Math.max(span.from, lineFrom) - lineFrom;
    const b = Math.min(span.to, lineTo) - lineFrom;
    out = out.slice(0, a) + "\0".repeat(b - a) + out.slice(b);
  }
  return out;
}

/** Inline emphasis on one Fountain line (`*italic*`, `**bold**`, `_underline_`), in note offsets. */
export function inlineMarks(text: string, lineFrom: number, hidden: Mark[]): Mark[] {
  if (!/[*_\\[]/.test(text)) return [];
  const { runs, markers } = parseInline(visibleText(text, lineFrom, hidden));
  const out: Mark[] = markers.map((m) => ({ from: lineFrom + m.from, to: lineFrom + m.to, cls: "ftmd-inline-marker" }));
  for (const r of runs) {
    const cls = [r.bold && "ftmd-bold", r.italic && "ftmd-italic", r.underline && "ftmd-underline", r.link && "ftmd-link"].filter(Boolean).join(" ");
    if (cls && r.to > r.from) out.push({ from: lineFrom + r.from, to: lineFrom + r.to, cls });
  }
  return out;
}
