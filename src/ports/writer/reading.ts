/**
 * ```fountain blocks drawn by Fountain Tools (src/tools/blocks.ts), made
 * richer after the Fountain plugin by Bjoern Grundmann (MIT,
 * https://github.com/bgrundmann/obsidian-fountain): margin marks
 * (`[[@word]]`) beside their lines, note kinds coloured, rehearsal blackout
 * of a character's lines, and the `# boneyard` section hidden.
 *
 * The block's DOM follows `blockItems` one item to one child (sections are
 * left out), so the items say which source lines each child shows.
 */

import { blockItems, type BlockItem } from "../../tools/blocks";
import { cueName } from "../../fountain/characters";
import { parseFountain, type ScriptElement } from "../../fountain/parser";
import { classifyNote, findNotes, marginMarksByLine } from "./notes";
import { boneyardLine } from "./scenes";

export interface BlockShow {
  showSynopses: boolean;
  showNotes: boolean;
}

const DONE = "writerDone";

/** Adds margin marks, note kinds, cue names (for blackout) and boneyard marks to a drawn block. */
export function enhanceBlock(blockEl: HTMLElement, source: string | null, show: BlockShow, blackout: string | null): void {
  if (source !== null && blockEl.dataset[DONE] === source) return;
  if (source !== null) blockEl.dataset[DONE] = source;
  const root = blockEl.querySelector<HTMLElement>(":scope > .fountain-script");
  // Note kinds, where notes are shown.
  blockEl.querySelectorAll<HTMLElement>(".fountain-note").forEach((span) => {
    const inner = (span.textContent ?? "").replace(/^\[\[/, "").replace(/\]\]$/, "");
    const kind = classifyNote(inner).kind;
    if (kind !== "plain" && kind !== "link") span.addClass(`writer-note-${kind}`);
  });
  if (!root || source === null) return;
  let script;
  try {
    script = parseFountain(source);
  } catch {
    return;
  }
  const items = blockItems(script, show);
  // The lines each child shows: items in order, sections drawn as nothing.
  const extras = [
    ...(show.showSynopses ? script.synopses.map((s) => ({ line: s.line, kind: "synopsis" })) : []),
    ...(show.showNotes ? script.lineNotes.map((n) => ({ line: n.line, kind: "note" })) : []),
  ].sort((a, b) => a.line - b.line);
  let extra = 0;
  const drawn: { item: BlockItem; line: number; endLine: number }[] = [];
  for (const item of items) {
    if (item.kind === "element" && item.el.type === "section") continue;
    if (item.kind === "note" || item.kind === "synopsis") {
      const line = extras[extra++]?.line ?? -1;
      drawn.push({ item, line, endLine: line });
    } else if (item.kind === "element") drawn.push({ item, line: item.el.line, endLine: item.el.endLine });
    else if (item.kind === "speech") drawn.push({ item, line: item.cue.line, endLine: (item.lines[item.lines.length - 1] ?? item.cue).endLine });
    else drawn.push({ item, line: item.left.cue.line, endLine: (item.right.lines[item.right.lines.length - 1] ?? item.right.cue).endLine });
  }
  const children = Array.from(root.children) as HTMLElement[];
  if (children.length !== drawn.length) return;

  const marks = marginMarksByLine(findNotes(source, script));
  const bone = boneyardLine(script);
  const addMarks = (el: HTMLElement, from: number, to: number) => {
    const words: string[] = [];
    for (let l = from; l <= to; l++) words.push(...(marks.get(l) ?? []));
    if (words.length) el.prepend(createSpan({ cls: "writer-margin-mark", text: words.join(" ") }));
  };
  const speech = (box: Element | null, s: { cue: ScriptElement; lines: ScriptElement[] }) => {
    if (!(box instanceof HTMLElement)) return;
    box.dataset.writerCue = cueName(s.cue.text).toUpperCase();
    const ps = Array.from(box.children) as HTMLElement[];
    addMarks(ps[0], s.cue.line, s.cue.endLine);
    s.lines.forEach((l, i) => ps[i + 1] && addMarks(ps[i + 1], l.line, l.endLine));
  };
  drawn.forEach((d, i) => {
    const el = children[i];
    if (bone !== undefined && d.line >= bone) el.addClass("writer-boneyard");
    if (d.item.kind === "speech") speech(el, d.item);
    else if (d.item.kind === "dual") {
      speech(el.children[0] ?? null, d.item.left);
      speech(el.children[1] ?? null, d.item.right);
    } else if (d.item.kind === "element") addMarks(el, d.line, d.endLine);
  });
  applyBlackout(blockEl, blackout);
}

/** Blacks out the dialogue of `name` (or nobody) in the blocks under `root`. */
export function applyBlackout(root: HTMLElement | Document, name: string | null): void {
  root.querySelectorAll<HTMLElement>(".fountain-dialogue[data-writer-cue]").forEach((box) => {
    const on = name !== null && box.dataset.writerCue === name;
    box.querySelectorAll<HTMLElement>(".fountain-dialogue-text").forEach((p) => p.toggleClass("writer-blackout", on));
  });
}
