/**
 * ```fountain code blocks in Markdown notes, drawn as a script page in Reading
 * view and Live Preview. Adapted from Fountain Codeblock by Thomas Volden (MIT),
 * using this plugin's parser instead of fountain-js, so Cyrillic cues, forced
 * elements and notes behave exactly as in the editor and the PDF.
 */

import { parseInline } from "../fountain/inline";
import { type ParsedScript, parseFountain, type ScriptElement } from "../fountain/parser";

export interface BlockOptions {
  showTitlePage: boolean;
  showSections: boolean;
  showSynopses: boolean;
  showNotes: boolean;
}

const TITLE_CENTER = ["title", "credit", "author", "authors", "source"];
const TITLE_LEFT = ["contact", "copyright"];

/** One thing to draw, in source order: an element, or a note/synopsis on a line of its own. */
export type BlockItem =
  | { kind: "element"; el: ScriptElement }
  | { kind: "speech"; cue: ScriptElement; lines: ScriptElement[] }
  | { kind: "dual"; left: BlockItem & { kind: "speech" }; right: BlockItem & { kind: "speech" } }
  | { kind: "synopsis"; text: string }
  | { kind: "note"; text: string };

/** The script's elements grouped for drawing: speeches gathered, dual pairs joined, notes and synopses in place. */
export function blockItems(script: ParsedScript, options: Pick<BlockOptions, "showSynopses" | "showNotes">): BlockItem[] {
  const extras: { line: number; item: BlockItem }[] = [
    ...(options.showSynopses ? script.synopses.map((s) => ({ line: s.line, item: { kind: "synopsis", text: s.text } as BlockItem })) : []),
    ...(options.showNotes ? script.lineNotes.map((n) => ({ line: n.line, item: { kind: "note", text: n.text } as BlockItem })) : []),
  ].sort((a, b) => a.line - b.line);

  const out: BlockItem[] = [];
  let x = 0;
  const flushExtras = (beforeLine: number) => {
    while (x < extras.length && extras[x].line < beforeLine) out.push(extras[x++].item);
  };
  const els = script.elements;
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    flushExtras(el.line);
    if (el.type === "character") {
      const lines: ScriptElement[] = [];
      while (i + 1 < els.length && (els[i + 1].type === "dialogue" || els[i + 1].type === "parenthetical")) lines.push(els[++i]);
      const speech = { kind: "speech" as const, cue: el, lines };
      const prev = out[out.length - 1];
      if (el.dual && prev?.kind === "speech") out[out.length - 1] = { kind: "dual", left: prev, right: speech };
      else out.push(speech);
    } else {
      out.push({ kind: "element", el });
    }
  }
  flushExtras(Number.POSITIVE_INFINITY);
  return out;
}

/** Inline emphasis, and notes written inside the element when they're shown. */
function appendInline(parent: HTMLElement, el: ScriptElement | string, showNotes: boolean): void {
  const text = typeof el === "string" ? el : el.text;
  const notes = typeof el === "string" || !showNotes ? [] : (el.notes ?? []);
  const { runs } = parseInline(text);
  let noteIdx = 0;
  const addNotesUpTo = (at: number) => {
    while (noteIdx < notes.length && notes[noteIdx].at <= at) {
      parent.createSpan({ cls: "fountain-note", text: `[[${notes[noteIdx++].text}]]` });
    }
  };
  for (const run of runs) {
    addNotesUpTo(run.from);
    const part = text.slice(run.from, run.to);
    const cls = [run.bold && "bold", run.italic && "italic", run.underline && "underline"].filter(Boolean) as string[];
    if (run.link) parent.createEl("a", { text: part, href: run.link, cls });
    else if (cls.length > 0) parent.createSpan({ text: part, cls });
    else parent.appendText(part);
  }
  addNotesUpTo(Number.POSITIVE_INFINITY);
}

function renderTitlePage(script: ParsedScript, root: HTMLElement, showNotes: boolean): void {
  if (script.titlePage.length === 0) return;
  const page = root.createDiv({ cls: "fountain-title-page" });
  const center = page.createDiv({ cls: "fountain-title-center" });
  const left = page.createDiv({ cls: "fountain-title-left" });
  const right = page.createDiv({ cls: "fountain-title-right" });
  for (const entry of script.titlePage) {
    if (entry.key === "style" || entry.key === "draft notes") continue;
    const text = entry.values.filter(Boolean).join("\n");
    const cls = `fountain-${entry.key.replace(/\s+/g, "-")}`;
    if (entry.key === "title") appendInline(center.createEl("h1", { cls: "fountain-title" }), text, showNotes);
    else if (TITLE_CENTER.includes(entry.key)) appendInline(center.createEl("p", { cls }), text, showNotes);
    else if (TITLE_LEFT.includes(entry.key)) appendInline(left.createEl("p", { cls }), text, showNotes);
    else appendInline(right.createEl("p", { cls }), text, showNotes);
  }
}

function renderSpeech(parent: HTMLElement, speech: BlockItem & { kind: "speech" }, options: BlockOptions, side?: "left" | "right"): void {
  const box = parent.createDiv({ cls: ["fountain-dialogue", ...(side ? [`fountain-dialogue-${side}`] : [])] });
  appendInline(box.createEl("p", { cls: "fountain-character" }), speech.cue, options.showNotes);
  for (const line of speech.lines) {
    const cls = line.type === "parenthetical" ? "fountain-parenthetical" : "fountain-dialogue-text";
    appendInline(box.createEl("p", { cls }), line, options.showNotes);
  }
}

function renderItems(root: HTMLElement, items: BlockItem[], options: BlockOptions): void {
  for (const item of items) {
    switch (item.kind) {
      case "speech":
        renderSpeech(root, item, options);
        break;
      case "dual": {
        const pair = root.createDiv({ cls: "fountain-dual-dialogue" });
        renderSpeech(pair, item.left, options, "left");
        renderSpeech(pair, item.right, options, "right");
        break;
      }
      case "synopsis":
        root.createEl("p", { cls: "fountain-synopsis", text: item.text });
        break;
      case "note":
        root.createEl("p", { cls: "fountain-note", text: `[[${item.text}]]` });
        break;
      case "element": {
        const el = item.el;
        switch (el.type) {
          case "scene_heading": {
            const h = root.createEl("h3", { cls: "fountain-scene-heading" });
            if (el.sceneNumber) h.createSpan({ cls: "fountain-scene-number fountain-scene-number-left", text: el.sceneNumber });
            appendInline(h.createSpan({ cls: "fountain-scene-text" }), el, options.showNotes);
            if (el.sceneNumber) h.createSpan({ cls: "fountain-scene-number fountain-scene-number-right", text: el.sceneNumber });
            break;
          }
          case "action":
          case "preface":
            appendInline(root.createEl("p", { cls: el.italic ? "fountain-lyrics" : "fountain-action" }), el, options.showNotes);
            break;
          case "preface_list_item":
            appendInline(root.createEl("p", { cls: "fountain-action fountain-list-item" }), el.marker ? `${el.marker} ${el.text}` : el.text, options.showNotes);
            break;
          case "centered":
            appendInline(root.createEl("p", { cls: "fountain-centered" }), el, options.showNotes);
            break;
          case "transition":
            appendInline(root.createEl("p", { cls: "fountain-transition" }), el, options.showNotes);
            break;
          case "page_break":
            root.createEl("hr", { cls: "fountain-page-break" });
            break;
          case "section":
            if (options.showSections) {
              const depth = Math.min(Math.max(el.depth ?? 1, 1), 6);
              appendInline(root.createDiv({ cls: `fountain-section fountain-section-${depth}` }), el, options.showNotes);
            }
            break;
          default:
            appendInline(root.createEl("p", { cls: "fountain-action" }), el, options.showNotes);
        }
      }
    }
  }
}

/** Draws Fountain source into `el`; on a parser error, shows the source and the error. */
export function renderFountainBlock(source: string, el: HTMLElement, options: BlockOptions): void {
  const root = el.createDiv({ cls: "fountain-block" });
  let script: ParsedScript;
  try {
    script = parseFountain(source);
  } catch (error) {
    root.addClass("fountain-error");
    root.createEl("p", { cls: "fountain-error-message", text: `Не удалось разобрать Fountain: ${error instanceof Error ? error.message : String(error)}` });
    root.createEl("pre", { text: source });
    return;
  }
  if (script.elements.length === 0 && script.titlePage.length === 0) {
    root.createEl("p", { cls: "fountain-empty", text: "Пустой блок fountain." });
    return;
  }
  if (options.showTitlePage) renderTitlePage(script, root, options.showNotes);
  renderItems(root.createDiv({ cls: "fountain-script" }), blockItems(script, options), options);
}
