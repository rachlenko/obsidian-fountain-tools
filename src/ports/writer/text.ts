/**
 * Text helpers for the "writer" port (features from the Fountain plugin by
 * Bjoern Grundmann, MIT, https://github.com/bgrundmann/obsidian-fountain):
 * where ```fountain blocks are in a Markdown note, and the smallest edit
 * that turns one text into another. Pure logic, no Obsidian.
 */

/** A ```fountain block's body in a Markdown note: offsets into the note and its first line. */
export interface FountainBlock {
  /** Offset of the body's first character, and just past its last line's line break (or the note's end). */
  from: number;
  to: number;
  /** The note line (from 0) the body starts on. */
  startLine: number;
  /** The body text. */
  text: string;
}

const FENCE_OPEN_RE = /^[ \t]*(`{3,}|~{3,})[ \t]*fountain[ \t]*$/i;

/** Every ```fountain block in a Markdown note, in order. An unclosed block runs to the end of the note. */
export function fountainBlocks(content: string): FountainBlock[] {
  const blocks: FountainBlock[] = [];
  const lines = content.split("\n");
  const starts: number[] = [];
  let pos = 0;
  for (const line of lines) {
    starts.push(pos);
    pos += line.length + 1;
  }
  const startOf = (i: number) => (i < lines.length ? starts[i] : content.length);
  for (let i = 0; i < lines.length; i++) {
    const m = FENCE_OPEN_RE.exec(lines[i].replace(/\r$/, ""));
    if (!m) continue;
    const fence = m[1];
    const closeRe = new RegExp(`^[ \\t]*${fence[0] === "`" ? "`" : "~"}{${fence.length},}[ \\t]*$`);
    let end = i + 1;
    while (end < lines.length && !closeRe.test(lines[end].replace(/\r$/, ""))) end++;
    const from = startOf(i + 1);
    const to = Math.max(from, startOf(end));
    blocks.push({ from, to, startLine: i + 1, text: content.slice(from, to) });
    i = end;
  }
  return blocks;
}

/** The block the offset is in (or the nearest one before it, else the first), or undefined if there's none. */
export function blockAt(blocks: FountainBlock[], offset: number): FountainBlock | undefined {
  if (blocks.length === 0) return undefined;
  const inside = blocks.find((b) => offset >= b.from && offset <= b.to);
  if (inside) return inside;
  const before = blocks.filter((b) => b.to <= offset);
  return before[before.length - 1] ?? blocks[0];
}

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

/** The one change (common prefix and suffix left alone) that turns `before` into `after`, or null if they're equal. */
export function minimalChange(before: string, after: string): TextChange | null {
  if (before === after) return null;
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  let endB = before.length;
  let endA = after.length;
  while (endB > start && endA > start && before.charCodeAt(endB - 1) === after.charCodeAt(endA - 1)) {
    endB--;
    endA--;
  }
  return { from: start, to: endB, insert: after.slice(start, endA) };
}

/** Applies non-overlapping changes, given against the original text. */
export function applyChanges(text: string, changes: TextChange[]): string {
  const sorted = [...changes].sort((a, b) => b.from - a.from);
  let out = text;
  for (const c of sorted) out = out.slice(0, c.from) + c.insert + out.slice(c.to);
  return out;
}

/** The text's lines, without line breaks. */
export function splitLines(text: string): string[] {
  return text.split("\n");
}

/** Offsets where each line starts. */
export function lineOffsets(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
}

/** The line (from 0) an offset is on. */
export function lineOfOffset(starts: number[], offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
