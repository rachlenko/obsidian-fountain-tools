/**
 * Kinds of notes, after the Fountain plugin by Bjoern Grundmann (MIT,
 * https://github.com/bgrundmann/obsidian-fountain):
 *
 * - `[[todo: …]]` a to-do, listed in the to-do list and on index cards;
 * - `[[+ …]]` text to add, `[[- …]]` text to take out;
 * - `[[@word]]` a margin mark, shown as a word in the margin in reading view;
 * - `[[>target]]` a link to a note (Fountain Stage handles those);
 * - anything else is a plain note.
 *
 * Margin-mark words may be Cyrillic here (`[[@смех]]`), and `todo` takes any
 * case. Pure logic, no Obsidian.
 */

import { parseFountain, type ParsedScript } from "../../fountain/parser";
import { lineOffsets, lineOfOffset } from "./text";

export type NoteKind = "todo" | "plus" | "minus" | "margin" | "link" | "plain";

export interface NoteInfo {
  kind: NoteKind;
  /** The note's text after its kind marker, trimmed: the to-do, the margin word, and so on. */
  text: string;
}

const TODO_RE = /^\s*todo\s*:\s*/i;
const MARGIN_RE = /^@([\p{L}\p{N}_]+)/u;

/** What kind of note `[[inner]]` is. */
export function classifyNote(inner: string): NoteInfo {
  if (inner.startsWith("+")) return { kind: "plus", text: inner.slice(1).trim() };
  if (inner.startsWith("-")) return { kind: "minus", text: inner.slice(1).trim() };
  if (inner.startsWith(">")) return { kind: "link", text: inner.slice(1).trim() };
  const margin = MARGIN_RE.exec(inner);
  if (margin) return { kind: "margin", text: margin[1] };
  if (TODO_RE.test(inner)) return { kind: "todo", text: inner.replace(TODO_RE, "").trim() };
  return { kind: "plain", text: inner.trim() };
}

export interface FoundNote extends NoteInfo {
  /** Offsets of the whole `[[…]]` in the text. */
  from: number;
  to: number;
  /** The line (from 0) it starts on. */
  line: number;
}

/** Every note in a Fountain text, with its kind, in order. */
export function findNotes(source: string, script: ParsedScript = parseFountain(source)): FoundNote[] {
  const starts = lineOffsets(source);
  const notes: FoundNote[] = [];
  for (const span of script.spans) {
    if (span.kind !== "note") continue;
    const raw = source.slice(span.from, span.to);
    const inner = raw.replace(/^\[\[/, "").replace(/\]\]$/, "");
    notes.push({ ...classifyNote(inner), from: span.from, to: span.to, line: lineOfOffset(starts, span.from) });
  }
  return notes;
}

export interface Todo {
  text: string;
  line: number;
  from: number;
  /** The scene heading or section the to-do is in, if any. */
  scene?: string;
  sceneLine?: number;
}

/** The script's to-dos, each with the scene or section it's in. */
export function findTodos(source: string, script: ParsedScript = parseFountain(source)): Todo[] {
  const heads = script.elements
    .filter((el) => el.type === "scene_heading" || el.type === "section")
    .map((el) => ({ line: el.line, text: el.type === "section" ? `${"#".repeat(el.depth ?? 1)} ${el.text}` : el.text }));
  return findNotes(source, script)
    .filter((n) => n.kind === "todo")
    .map((n) => {
      let head: { line: number; text: string } | undefined;
      for (const h of heads) if (h.line <= n.line) head = h;
      return { text: n.text, line: n.line, from: n.from, scene: head?.text, sceneLine: head?.line };
    });
}

/** Margin marks by line (from 0): the words to show in the margin beside that line. */
export function marginMarksByLine(notes: FoundNote[]): Map<number, string[]> {
  const byLine = new Map<number, string[]>();
  for (const n of notes) {
    if (n.kind !== "margin") continue;
    const words = byLine.get(n.line) ?? [];
    words.push(n.text);
    byLine.set(n.line, words);
  }
  return byLine;
}
