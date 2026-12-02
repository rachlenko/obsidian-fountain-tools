/**
 * Filtered copies for the "writer" port, after the removal commands of the
 * Fountain plugin by Bjoern Grundmann (MIT,
 * https://github.com/bgrundmann/obsidian-fountain): take out a character's
 * dialogue, scenes and sections, or whole kinds of elements. Pure logic,
 * no Obsidian.
 */

import type { ParsedScript } from "../../fountain/parser";
import { scriptUnits, speeches } from "./scenes";
import { lineOffsets } from "./text";

/** What to take out: whole lines, and runs of text (notes, boneyard, a `^`). */
export interface Removal {
  lines: Set<number>;
  spans: { from: number; to: number }[];
}

export const emptyRemoval = (): Removal => ({ lines: new Set(), spans: [] });

function addLines(r: Removal, from: number, toInclusive: number): void {
  for (let l = from; l <= toInclusive; l++) r.lines.add(l);
}

/** Takes out every speech (cue, parentheticals, dialogue) of the named characters (upper case). */
export function removeCharacters(source: string, script: ParsedScript, names: string[], r: Removal = emptyRemoval()): Removal {
  const wanted = new Set(names.map((n) => n.toUpperCase()));
  const all = speeches(script);
  const starts = lineOffsets(source);
  all.forEach((s, i) => {
    if (!wanted.has(s.name)) return;
    const last = s.lines[s.lines.length - 1] ?? s.cue;
    addLines(r, s.cue.line, last.endLine);
    // The other half of a dual dialogue pair loses its `^`.
    const next = all[i + 1];
    if (next && next.cue.dual && !wanted.has(next.name)) {
      const lineText = source.slice(starts[next.cue.line], next.cue.line + 1 < starts.length ? starts[next.cue.line + 1] : source.length);
      const caret = lineText.lastIndexOf("^");
      if (caret >= 0) {
        let from = caret;
        while (from > 0 && /[ \t]/.test(lineText[from - 1])) from--;
        r.spans.push({ from: starts[next.cue.line] + from, to: starts[next.cue.line] + caret + 1 });
      }
    }
  });
  return r;
}

/** Takes out scenes and sections, by their heading lines. A section goes with everything under it. */
export function removeUnits(source: string, script: ParsedScript, headingLines: number[], r: Removal = emptyRemoval()): Removal {
  const units = scriptUnits(script, lineOffsets(source).length);
  const wanted = new Set(headingLines);
  for (const u of units) if (wanted.has(u.line)) addLines(r, u.line, u.treeEndLine - 1);
  return r;
}

export type ElementKind =
  | "action"
  | "speech"
  | "parenthetical"
  | "scene_heading"
  | "section"
  | "transition"
  | "centered"
  | "lyrics"
  | "page_break"
  | "synopsis"
  | "note"
  | "boneyard";

export const ELEMENT_KINDS: { id: ElementKind; label: string }[] = [
  { id: "action", label: "Ремарки и описания (action)" },
  { id: "speech", label: "Реплики целиком (имя и текст)" },
  { id: "parenthetical", label: "Ремарки в скобках внутри реплик" },
  { id: "scene_heading", label: "Заголовки сцен" },
  { id: "section", label: "Заголовки разделов (#)" },
  { id: "transition", label: "Переходы (>)" },
  { id: "centered", label: "Текст по центру (> <)" },
  { id: "lyrics", label: "Стихи и песни (~)" },
  { id: "page_break", label: "Разрывы страниц (===)" },
  { id: "synopsis", label: "Синопсисы (=)" },
  { id: "note", label: "Заметки [[ ]]" },
  { id: "boneyard", label: "Boneyard /* */" },
];

/** How many of each kind the script has. */
export function countKinds(script: ParsedScript): Map<ElementKind, number> {
  const counts = new Map<ElementKind, number>();
  const add = (k: ElementKind) => counts.set(k, (counts.get(k) ?? 0) + 1);
  for (const el of script.elements) {
    if (el.type === "action") add(el.italic ? "lyrics" : "action");
    else if (el.type === "character") add("speech");
    else if (el.type === "parenthetical" || el.type === "scene_heading" || el.type === "section" || el.type === "transition" || el.type === "centered" || el.type === "page_break") add(el.type);
  }
  for (let i = 0; i < script.synopses.length; i++) add("synopsis");
  for (const s of script.spans) if (s.kind === "note" || s.kind === "boneyard") add(s.kind);
  return counts;
}

/** Takes out every element of the given kinds. */
export function removeKinds(source: string, script: ParsedScript, kinds: ElementKind[], r: Removal = emptyRemoval()): Removal {
  const k = new Set(kinds);
  for (const el of script.elements) {
    const kind: ElementKind | undefined =
      el.type === "action" ? (el.italic ? "lyrics" : "action") : el.type === "character" || el.type === "dialogue" ? undefined : (el.type as ElementKind);
    if (kind && k.has(kind)) addLines(r, el.line, el.endLine);
  }
  if (k.has("speech")) for (const s of speeches(script)) addLines(r, s.cue.line, (s.lines[s.lines.length - 1] ?? s.cue).endLine);
  if (k.has("synopsis")) for (const [line, role] of script.lineRoles) if (role === "synopsis") r.lines.add(line);
  for (const s of script.spans) if ((s.kind === "note" && k.has("note")) || (s.kind === "boneyard" && k.has("boneyard"))) r.spans.push({ from: s.from, to: s.to });
  return r;
}

/**
 * The text with the removal made. A line left with nothing but spaces once
 * runs are cut goes too, and a blank line is dropped where taking lines out
 * would leave two in a row.
 */
export function applyRemoval(source: string, r: Removal): string {
  if (r.lines.size === 0 && r.spans.length === 0) return source;
  const starts = lineOffsets(source);
  const lines = source.split("\n");
  const spans = [...r.spans].sort((a, b) => a.from - b.from);
  const kept: string[] = [];
  let removedSince = false;
  for (let i = 0; i < lines.length; i++) {
    const original = lines[i];
    if (r.lines.has(i)) {
      removedSince = true;
      continue;
    }
    const from = starts[i];
    const to = from + original.length;
    let text = original;
    let cut = false;
    for (let s = spans.length - 1; s >= 0; s--) {
      const a = Math.max(spans[s].from, from);
      const b = Math.min(spans[s].to, to);
      if (a >= b) continue;
      text = text.slice(0, a - from) + text.slice(b - from);
      cut = true;
    }
    const blank = text.trim() === "";
    if (cut && blank && original.trim() !== "") {
      removedSince = true;
      continue;
    }
    if (blank && removedSince && (kept.length === 0 || kept[kept.length - 1].trim() === "")) continue;
    if (!blank) removedSince = false;
    kept.push(cut ? text.replace(/[ \t]+$/, "") : text);
  }
  // No pile of blank lines at the end.
  while (kept.length > 1 && kept[kept.length - 1].trim() === "" && kept[kept.length - 2].trim() === "") kept.pop();
  return kept.join("\n");
}
