/**
 * The script a "writer" command works on (features ported from the Fountain
 * plugin by Bjoern Grundmann, MIT): a .fountain file open in Fountain
 * Stage's editor, or the ```fountain block of a Markdown note (the one the
 * cursor is in, else the first). Offsets are into the Fountain text.
 */

import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { type App, MarkdownView, type TFile, type View } from "obsidian";
import { FountainView } from "../../editor/FountainView";
import { blockAt, fountainBlocks, minimalChange, type TextChange } from "./text";

export interface ScriptTarget {
  kind: "fountain" | "markdown";
  file: TFile;
  view: View;
  /** The Fountain text. */
  text: string;
  /** Where the Fountain text starts in the file's text. */
  offset: number;
  /** The cursor, as an offset into the Fountain text, if it's inside it. */
  cursor(): number | undefined;
  /** Changes the Fountain text (changes given against `text`), as one step to undo. */
  apply(changes: TextChange[]): void;
  /** Selects a range of the Fountain text and brings it into view. */
  select(from: number, to: number): void;
  /** Inserts text at the cursor, replacing any selection. */
  insertAtCursor(insert: string): void;
  /** The selected text, if any. */
  selection(): { from: number; to: number; text: string } | undefined;
}

/** Fountain Stage's CodeMirror editor in a script view, found through the DOM (it's private to the view). */
export function cmOf(view: FountainView): EditorView | null {
  const el = view.contentEl.querySelector(".cm-editor");
  return el instanceof HTMLElement ? EditorView.findFromDOM(el) : null;
}

function fountainTarget(view: FountainView): ScriptTarget | undefined {
  if (!view.file) return undefined;
  const text = view.getViewData();
  return {
    kind: "fountain",
    file: view.file,
    view,
    text,
    offset: 0,
    cursor: () => cmOf(view)?.state.selection.main.head,
    apply: (changes) => {
      if (view.refuseIfFrozen()) return;
      view.applyChanges(changes.map((c) => ({ from: c.from, to: c.to, insert: c.insert })));
    },
    select: (from, to) => {
      const cm = cmOf(view);
      if (!cm) return;
      cm.dispatch({ selection: EditorSelection.range(from, to), effects: EditorView.scrollIntoView(from, { y: "start", yMargin: 40 }) });
      cm.focus();
    },
    insertAtCursor: (insert) => {
      const cm = cmOf(view);
      if (!cm) return;
      const { from, to } = cm.state.selection.main;
      view.applyEdit([{ from, to, insert }], from + insert.length);
    },
    selection: () => {
      const cm = cmOf(view);
      if (!cm) return undefined;
      const { from, to } = cm.state.selection.main;
      return from === to ? undefined : { from, to, text: cm.state.sliceDoc(from, to) };
    },
  };
}

function markdownTarget(view: MarkdownView, preferOffset?: number): ScriptTarget | undefined {
  if (!view.file) return undefined;
  const editor = view.editor;
  const content = editor.getValue();
  const blocks = fountainBlocks(content);
  const head = editor.posToOffset(editor.getCursor());
  const block = blockAt(blocks, preferOffset ?? head);
  if (!block) return undefined;
  const offset = block.from;
  const toPos = (o: number) => editor.offsetToPos(offset + o);
  return {
    kind: "markdown",
    file: view.file,
    view,
    text: block.text,
    offset,
    cursor: () => {
      const c = editor.posToOffset(editor.getCursor()) - offset;
      return c >= 0 && c <= block.text.length ? c : undefined;
    },
    apply: (changes) => {
      if (changes.length === 0) return;
      editor.transaction({ changes: changes.map((c) => ({ from: toPos(c.from), to: toPos(c.to), text: c.insert })) });
    },
    select: (from, to) => {
      editor.setSelection(toPos(from), toPos(to));
      editor.scrollIntoView({ from: toPos(from), to: toPos(from) }, true);
      editor.focus();
    },
    insertAtCursor: (insert) => editor.replaceSelection(insert),
    selection: () => {
      const text = editor.getSelection();
      if (!text) return undefined;
      return { from: editor.posToOffset(editor.getCursor("from")) - offset, to: editor.posToOffset(editor.getCursor("to")) - offset, text };
    },
  };
}

/** The script in a view, if it shows one. */
export function targetOfView(view: View | null | undefined, preferOffset?: number): ScriptTarget | undefined {
  if (view instanceof FountainView) return fountainTarget(view);
  if (view instanceof MarkdownView) return markdownTarget(view, preferOffset);
  return undefined;
}

/** The script in the active view. */
export function activeTarget(app: App): ScriptTarget | undefined {
  return targetOfView(app.workspace.getActiveViewOfType(FountainView) ?? app.workspace.getActiveViewOfType(MarkdownView));
}

/** The open view (script or note) showing a file, if any. */
export function viewOfFile(app: App, file: TFile): View | undefined {
  let found: View | undefined;
  app.workspace.iterateAllLeaves((leaf) => {
    const v = leaf.view;
    if (!found && (v instanceof FountainView || v instanceof MarkdownView) && v.file === file) found = v;
  });
  return found;
}

/** Goes to a place in the script: the cursor there, or (in a note's reading view) scrolled to its line. */
export function goTo(target: ScriptTarget, at: number): void {
  const leaf = target.view.leaf;
  target.view.app.workspace.setActiveLeaf(leaf, { focus: true });
  if (target.view instanceof MarkdownView && target.view.getMode() === "preview") {
    const line = target.view.editor.offsetToPos(target.offset + at).line;
    target.view.setEphemeralState({ line });
    return;
  }
  target.select(at, at);
}

/** Replaces the whole Fountain text with a new one, as the smallest change. */
export function replaceText(target: ScriptTarget, next: string): void {
  const change = minimalChange(target.text, next);
  if (change) target.apply([change]);
}
