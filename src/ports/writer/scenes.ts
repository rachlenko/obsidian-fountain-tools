/**
 * Scene-level tools for the "writer" port, after the Fountain plugin by
 * Bjoern Grundmann (MIT, https://github.com/bgrundmann/obsidian-fountain):
 * the script's structure (sections and scenes), the scene at the cursor,
 * adding and removing scene numbers (`#1#`), index cards, moving scenes,
 * the `# boneyard` section and the lines a character speaks (for rehearsal
 * blackout). Pure logic, no Obsidian.
 */

import { cueName } from "../../fountain/characters";
import { parseFountain, type ParsedScript, type ScriptElement } from "../../fountain/parser";
import { findNotes } from "./notes";
import { lineOffsets } from "./text";

/** Act headings (not numbered as scenes): the Russian style's pattern and the default one. */
export const ACT_RE = /^(ДЕЙСТВИЕ|АКТ|ACT)(\s|$)/iu;

export interface Unit {
  kind: "scene" | "section";
  /** A section's depth (number of `#`). */
  depth: number;
  /** Heading text: the scene heading, or the section title without `#`. */
  title: string;
  /** First line (from 0) and the line after its own content (before the next scene or section). */
  line: number;
  endLine: number;
  /** For a section: the line after everything under it (until a section as deep or shallower). */
  treeEndLine: number;
  sceneNumber?: string;
}

/** The script's scenes and sections, in order. */
export function scriptUnits(script: ParsedScript, lineCount: number): Unit[] {
  const heads = script.elements.filter((el) => el.type === "scene_heading" || el.type === "section");
  const units: Unit[] = heads.map((el, i) => ({
    kind: el.type === "section" ? ("section" as const) : ("scene" as const),
    depth: el.type === "section" ? (el.depth ?? 1) : 0,
    title: el.text,
    line: el.line,
    endLine: i + 1 < heads.length ? heads[i + 1].line : lineCount,
    treeEndLine: lineCount,
    sceneNumber: el.sceneNumber,
  }));
  units.forEach((u, i) => {
    if (u.kind !== "section") {
      u.treeEndLine = u.endLine;
      return;
    }
    for (let j = i + 1; j < units.length; j++) {
      if (units[j].kind === "section" && units[j].depth <= u.depth) {
        u.treeEndLine = units[j].line;
        return;
      }
    }
  });
  return units;
}

function lineCountOf(source: string): number {
  return lineOffsets(source).length;
}

/** The scene the line is in: from its heading to the next scene heading or section (its text offsets), or undefined before the first. */
export function sceneRangeAt(source: string, line: number, script: ParsedScript = parseFountain(source)): { from: number; to: number } | undefined {
  const starts = lineOffsets(source);
  const units = scriptUnits(script, starts.length);
  let found: Unit | undefined;
  for (const u of units) if (u.line <= line) found = u;
  if (!found) return undefined;
  return { from: starts[found.line], to: found.endLine < starts.length ? starts[found.endLine] : source.length };
}

const NUMBER_AT_END_RE = /\s*#[^#\s][^#]*#\s*$/;

/**
 * Changes that add `#n#` to every scene heading without a number. Numbering
 * goes on from the last purely numeric number; numbers such as `5A` leave
 * the count alone. Act headings aren't numbered.
 */
export function addSceneNumberChanges(source: string, script: ParsedScript = parseFountain(source), isAct: (heading: string) => boolean = (h) => ACT_RE.test(h)): { from: number; to: number; insert: string }[] {
  const starts = lineOffsets(source);
  const lines = source.split("\n");
  const changes: { from: number; to: number; insert: string }[] = [];
  let next = 1;
  for (const el of script.elements) {
    if (el.type !== "scene_heading" || isAct(el.text)) continue;
    if (el.sceneNumber !== undefined) {
      const n = el.sceneNumber.trim();
      if (/^\d+$/.test(n)) next = parseInt(n, 10) + 1;
      continue;
    }
    const text = lines[el.line].replace(/\r$/, "");
    const end = starts[el.line] + text.trimEnd().length;
    changes.push({ from: end, to: end, insert: ` #${next}#` });
    next++;
  }
  return changes;
}

/** Changes that take every `#n#` scene number (and the spaces before it) off the scene headings. */
export function removeSceneNumberChanges(source: string, script: ParsedScript = parseFountain(source)): { from: number; to: number; insert: string }[] {
  const starts = lineOffsets(source);
  const lines = source.split("\n");
  const changes: { from: number; to: number; insert: string }[] = [];
  for (const el of script.elements) {
    if (el.type !== "scene_heading" || el.sceneNumber === undefined) continue;
    const text = lines[el.line].replace(/\r$/, "");
    const m = NUMBER_AT_END_RE.exec(text);
    if (!m) continue;
    changes.push({ from: starts[el.line] + m.index, to: starts[el.line] + text.length, insert: "" });
  }
  return changes;
}

export interface Card {
  kind: "scene" | "section";
  depth: number;
  title: string;
  sceneNumber?: string;
  line: number;
  endLine: number;
  /** Offsets of the unit's own text (heading to next heading). */
  from: number;
  to: number;
  synopses: string[];
  todos: { text: string; line: number }[];
  /** The first words of the scene, when it has no synopsis. */
  preview: string;
}

const PREVIEW_LENGTH = 160;

/** Index cards: one per section and scene, with synopses, to-dos and a preview. */
export function indexCards(source: string, script: ParsedScript = parseFountain(source)): Card[] {
  const starts = lineOffsets(source);
  const units = scriptUnits(script, starts.length);
  const todos = findNotes(source, script).filter((n) => n.kind === "todo");
  return units.map((u) => {
    const inUnit = (line: number) => line >= u.line && line < u.endLine;
    let preview = "";
    if (u.kind === "scene") {
      const words: string[] = [];
      for (const el of script.elements) {
        if (!inUnit(el.line) || el.line === u.line) continue;
        if (el.type === "action" || el.type === "dialogue" || el.type === "character") {
          words.push(el.type === "character" ? `${cueName(el.text)}:` : el.text.replace(/\s+/g, " "));
        }
        if (words.join(" ").length > PREVIEW_LENGTH) break;
      }
      preview = words.join(" ");
      if (preview.length > PREVIEW_LENGTH) preview = `${preview.slice(0, PREVIEW_LENGTH).trimEnd()}…`;
    }
    return {
      kind: u.kind,
      depth: u.depth,
      title: u.title,
      sceneNumber: u.sceneNumber,
      line: u.line,
      endLine: u.endLine,
      from: starts[u.line],
      to: u.endLine < starts.length ? starts[u.endLine] : source.length,
      synopses: script.synopses.filter((s) => inUnit(s.line)).map((s) => s.text),
      todos: todos.filter((t) => inUnit(t.line)).map((t) => ({ text: t.text, line: t.line })),
      preview,
    };
  });
}

/**
 * The text with lines `[line, endLine)` moved to before line `at` (a line
 * outside the range; the line count puts it at the end). The moved lines are
 * made to end with a blank line, so they don't run into what follows.
 */
export function moveLines(source: string, line: number, endLine: number, at: number): string {
  if (at >= line && at <= endLine) return source;
  const lines = source.split("\n");
  const trailingBreak = lines.length > 1 && lines[lines.length - 1] === "";
  if (trailingBreak) lines.pop();
  const block = lines.slice(line, endLine);
  if (block.length === 0) return source;
  if (block[block.length - 1].trim() !== "") block.push("");
  const rest = [...lines.slice(0, line), ...lines.slice(endLine)];
  let target = Math.min(at > endLine ? at - (endLine - line) : at, rest.length);
  // Moving to the end: keep a blank line between the last scene and the moved one.
  if (target === rest.length && rest.length > 0 && rest[rest.length - 1].trim() !== "") {
    rest.push("");
    target++;
  }
  rest.splice(target, 0, ...block);
  while (rest.length > 1 && rest[rest.length - 1].trim() === "") rest.pop();
  return rest.join("\n") + (trailingBreak ? "\n" : "");
}

/** Whether a section title marks the boneyard: `# boneyard` (any case), or its Russian names. */
export function isBoneyardTitle(title: string): boolean {
  return /^(boneyard|корзина|свалка|черновики)$/iu.test(title.trim());
}

/** The line of the `# boneyard` section heading, or undefined. Everything from it on is the boneyard. */
export function boneyardLine(script: ParsedScript): number | undefined {
  return script.elements.find((el) => el.type === "section" && isBoneyardTitle(el.text))?.line;
}

/** The characters who speak, upper case, in order of first cue. */
export function speakers(script: ParsedScript): string[] {
  const names: string[] = [];
  for (const el of script.elements) {
    if (el.type !== "character") continue;
    const name = cueName(el.text).toUpperCase();
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

export interface Speech {
  name: string;
  cue: ScriptElement;
  lines: ScriptElement[];
}

/** Every speech: a cue with its dialogue and parentheticals. */
export function speeches(script: ParsedScript): Speech[] {
  const out: Speech[] = [];
  const els = script.elements;
  for (let i = 0; i < els.length; i++) {
    if (els[i].type !== "character") continue;
    const cue = els[i];
    const lines: ScriptElement[] = [];
    while (i + 1 < els.length && (els[i + 1].type === "dialogue" || els[i + 1].type === "parenthetical")) lines.push(els[++i]);
    out.push({ name: cueName(cue.text).toUpperCase(), cue, lines });
  }
  return out;
}

/** The dialogue lines (not cues or parentheticals) a character speaks, for blacking out: line numbers from 0. */
export function dialogueLinesOf(script: ParsedScript, character: string): number[] {
  const name = character.toUpperCase();
  const lines: number[] = [];
  for (const s of speeches(script)) {
    if (s.name !== name) continue;
    for (const el of s.lines) if (el.type === "dialogue") for (let l = el.line; l <= el.endLine; l++) lines.push(l);
  }
  return lines;
}
