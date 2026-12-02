/**
 * CodeMirror extensions for the "writer" port, after the Fountain plugin by
 * Bjoern Grundmann (MIT, https://github.com/bgrundmann/obsidian-fountain):
 *
 * - note kinds (`[[todo:]]`, `[[+]]`, `[[-]]`, `[[@mark]]`) coloured, in
 *   Fountain Stage's script editor and in ```fountain blocks of notes;
 * - in a script's reading view: margin marks beside their lines, the
 *   `# boneyard` section hidden, and rehearsal blackout of a character's lines;
 * - folding scenes and sections, and switching spell check, in the script editor.
 *
 * Fountain Stage's editor is its own; these are added to it from outside
 * (StateEffect.appendConfig) each time it loads a file. See install().
 */

import { codeFolding, foldGutter, foldKeymap, foldService } from "@codemirror/language";
import { Compartment, type EditorState, type Extension, Prec, type Range, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap } from "@codemirror/view";
import { scriptOf } from "../../editor/formatting";
import { parseFountain } from "../../fountain/parser";
import { findNotes, type FoundNote, marginMarksByLine } from "./notes";
import { boneyardLine, dialogueLinesOf, scriptUnits } from "./scenes";
import { fountainBlocks } from "./text";

export interface ViewConfig {
  /** The character whose dialogue is blacked out, or null. */
  blackout: string | null;
  hideBoneyard: boolean;
}

export const setViewConfig = StateEffect.define<ViewConfig>();

let currentConfig: ViewConfig = { blackout: null, hideBoneyard: true };

/** The config new editors start with; existing ones are sent setViewConfig. */
export function setCurrentConfig(config: ViewConfig): void {
  currentConfig = config;
}

const configField = StateField.define<ViewConfig>({
  create: () => currentConfig,
  update: (value, tr) => {
    for (const e of tr.effects) if (e.is(setViewConfig)) value = e.value;
    return value;
  },
});

const noteMarks: Record<FoundNote["kind"], Decoration | null> = {
  todo: Decoration.mark({ class: "writer-note-todo" }),
  plus: Decoration.mark({ class: "writer-note-plus" }),
  minus: Decoration.mark({ class: "writer-note-minus" }),
  margin: Decoration.mark({ class: "writer-note-margin" }),
  link: null,
  plain: null,
};

const blackoutLine = Decoration.line({ class: "writer-blackout" });
const boneyardHidden = Decoration.line({ class: "writer-boneyard-hidden" });

function scriptDecorations(state: EditorState): DecorationSet {
  const script = scriptOf(state);
  const doc = state.doc;
  const source = doc.toString();
  const config = state.field(configField);
  const ranges: Range<Decoration>[] = [];
  const notes = findNotes(source, script);
  for (const n of notes) {
    const mark = noteMarks[n.kind];
    if (mark && n.to > n.from) ranges.push(mark.range(n.from, n.to));
  }
  if (state.readOnly) {
    // Reading view: margin marks, the boneyard section, blackout.
    for (const [line, words] of marginMarksByLine(notes)) {
      if (line < doc.lines) ranges.push(Decoration.line({ class: "writer-margin-line", attributes: { "data-writer-margin": words.join(" ") } }).range(doc.line(line + 1).from));
    }
    const bone = config.hideBoneyard ? boneyardLine(script) : undefined;
    if (bone !== undefined) for (let l = bone; l < doc.lines; l++) ranges.push(boneyardHidden.range(doc.line(l + 1).from));
    if (config.blackout) for (const l of dialogueLinesOf(script, config.blackout)) if (l < doc.lines) ranges.push(blackoutLine.range(doc.line(l + 1).from));
  }
  return Decoration.set(ranges, true);
}

const scriptDecorationField = StateField.define<DecorationSet>({
  create: (state) => scriptDecorations(state),
  update: (value, tr) => {
    if (tr.docChanged || tr.reconfigured || tr.effects.some((e) => e.is(setViewConfig))) return scriptDecorations(tr.state);
    return value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** Folds a scene or section from the end of its heading line to its last non-blank line. */
const sceneFolding = foldService.of((state, lineStart) => {
  const line = state.doc.lineAt(lineStart);
  const script = scriptOf(state);
  const unit = scriptUnits(script, state.doc.lines).find((u) => u.line === line.number - 1);
  if (!unit) return null;
  let last = (unit.kind === "section" ? unit.treeEndLine : unit.endLine) - 1;
  while (last > unit.line && state.doc.line(last + 1).text.trim() === "") last--;
  if (last <= unit.line) return null;
  return { from: line.to, to: state.doc.line(last + 1).to };
});

export const spellCompartment = new Compartment();
export const foldCompartment = new Compartment();

export function spellExtension(on: boolean): Extension {
  return Prec.highest(EditorView.contentAttributes.of({ spellcheck: on ? "true" : "false" }));
}

export function foldExtension(on: boolean): Extension {
  return on ? [sceneFolding, codeFolding(), foldGutter(), keymap.of(foldKeymap)] : [];
}

/** Marks an editor that has the port's extensions. */
const installedField = StateField.define<boolean>({ create: () => true, update: (v) => v });

/** Adds the port's extensions to a Fountain Stage script editor, unless it has them. */
export function install(cm: EditorView, settings: { spellcheck: boolean; folding: boolean }): void {
  if (cm.state.field(installedField, false)) return;
  cm.dispatch({
    effects: StateEffect.appendConfig.of([
      installedField,
      configField,
      scriptDecorationField,
      spellCompartment.of(spellExtension(settings.spellcheck)),
      foldCompartment.of(foldExtension(settings.folding)),
    ]),
  });
}

/** Whether an editor has the port's extensions. */
export function isInstalled(cm: EditorView): boolean {
  return cm.state.field(installedField, false) === true;
}

// ------------------------------------------------------------ Markdown notes

function blockNoteDecorations(state: EditorState): DecorationSet {
  const doc = state.doc.toString();
  const ranges: Range<Decoration>[] = [];
  for (const block of fountainBlocks(doc)) {
    if (!block.text.includes("[[")) continue;
    for (const n of findNotes(block.text, parseFountain(block.text))) {
      const mark = noteMarks[n.kind];
      if (mark && n.to > n.from) ranges.push(mark.range(block.from + n.from, block.from + n.to));
    }
  }
  return Decoration.set(ranges, true);
}

/** Note kinds coloured inside ```fountain blocks of Markdown notes, while editing. */
export const markdownNoteKinds: Extension = StateField.define<DecorationSet>({
  create: (state) => blockNoteDecorations(state),
  update: (value, tr) => (tr.docChanged ? blockNoteDecorations(tr.state) : value),
  provide: (f) => EditorView.decorations.from(f),
});
