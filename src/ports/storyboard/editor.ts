/**
 * Storyboard tags in the editors: completion after `[[@` (tags, names, a
 * cast member's outfits), and every tag coloured by what it does, or
 * underlined with what's wrong, both shown on hover. In .fountain files and in
 * a note's ```fountain block.
 */

import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { type Extension, type Range, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { type App, type Editor, type EditorPosition, EditorSuggest, type EditorSuggestContext, type EditorSuggestTriggerInfo, type TFile } from "obsidian";
import { characterNames } from "../../fountain/characters";
import { parseFountain } from "../../fountain/parser";
import { extractFountain } from "../../tools/source";
import { type Suggestion, suggest, tagMarks } from "./assist";
import type { CastMember } from "./storyboard";

const MARK_DELAY_MS = 400;

/** Names in a script, for completion: cues and @char names. */
function namesIn(text: string): string[] {
  const names = new Set(characterNames(parseFountain(text)));
  for (const m of text.matchAll(/\[\[@(?:char|character|персонаж)\s+([^\]:|]+)/giu)) names.add(m[1].trim().toUpperCase());
  return [...names];
}

/** The script in an editor's text, and where it starts: the whole text, or a note's ```fountain block. */
function scriptIn(doc: string, whole: boolean): { text: string; offset: number } | null {
  if (whole) return { text: doc, offset: 0 };
  const source = extractFountain(doc, false);
  if (!source) return null;
  let offset = 0;
  for (let line = 0; line < source.startLine; line++) offset = doc.indexOf("\n", offset) + 1;
  return { text: source.text, offset };
}

// ------------------------------------------------------------------ marks

const setTagMarks = StateEffect.define<DecorationSet>();

const tagMarksField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    let next = marks.map(tr.changes);
    for (const effect of tr.effects) if (effect.is(setTagMarks)) next = effect.value;
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

function decorate(doc: string, whole: boolean, cast: readonly CastMember[]): DecorationSet {
  const script = scriptIn(doc, whole);
  if (!script || !script.text.includes("[[@")) return Decoration.none;
  const ranges: Range<Decoration>[] = tagMarks(script.text, cast).map((m) =>
    Decoration.mark({ class: `fountain-sb-tag fountain-sb-${m.kind}`, attributes: { title: m.message } }).range(script.offset + m.from, script.offset + m.to),
  );
  return Decoration.set(ranges, true);
}

/** Colours and checks the tags a moment after each change. `whole`: the whole text is the script (a .fountain file). */
export function tagMarksExtension(cast: () => readonly CastMember[], whole: boolean): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      private timer: number | undefined;
      constructor(private readonly view: EditorView) {
        this.schedule(0);
      }
      update(update: ViewUpdate) {
        if (update.docChanged) this.schedule(MARK_DELAY_MS);
      }
      schedule(delay: number) {
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => {
          this.view.dispatch({ effects: setTagMarks.of(decorate(this.view.state.doc.toString(), whole, cast())) });
        }, delay);
      }
      destroy() {
        window.clearTimeout(this.timer);
      }
    },
  );
  return [tagMarksField, plugin];
}

// ------------------------------------------------------------- completion

/** Completion for a .fountain file's editor, for its autocompletion. */
export function tagCompletionSource(cast: () => readonly CastMember[]) {
  return (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos);
    const before = line.text.slice(0, context.pos - line.from);
    if (!before.includes("[[@")) return null;
    const found = suggest(before, line.text.slice(context.pos - line.from), { names: namesIn(context.state.doc.toString()), cast: cast() });
    if (!found) return null;
    const from = line.from + found.from;
    return {
      from,
      filter: false,
      options: found.items.map((item) => ({
        label: item.label,
        detail: item.detail,
        info: item.info,
        apply: (view: EditorView, _c: unknown, start: number, end: number) =>
          view.dispatch({ changes: { from: start, to: end, insert: item.insert }, selection: { anchor: start + item.cursor } }),
      })),
    };
  };
}

/** The same completion in Markdown notes, inside a ```fountain block. */
export class TagSuggest extends EditorSuggest<Suggestion> {
  private from = 0;

  constructor(
    app: App,
    private readonly cast: () => readonly CastMember[],
  ) {
    super(app);
  }

  onTrigger(cursor: EditorPosition, editor: Editor, file: TFile | null): EditorSuggestTriggerInfo | null {
    if (!file || file.extension !== "md") return null;
    const line = editor.getLine(cursor.line);
    const before = line.slice(0, cursor.ch);
    if (!before.includes("[[@")) return null;
    const script = scriptIn(editor.getValue(), false);
    const found = suggest(before, line.slice(cursor.ch), { names: script ? namesIn(script.text) : [], cast: this.cast() });
    if (!found) return null;
    this.from = found.from;
    return { start: { line: cursor.line, ch: found.from }, end: cursor, query: before.slice(found.from) };
  }

  getSuggestions(context: EditorSuggestContext): Suggestion[] {
    const line = context.editor.getLine(context.start.line);
    const doc = context.editor.getValue();
    const script = scriptIn(doc, false);
    const names = script ? namesIn(script.text) : [];
    return suggest(line.slice(0, context.end.ch), line.slice(context.end.ch), { names, cast: this.cast() })?.items ?? [];
  }

  renderSuggestion(item: Suggestion, el: HTMLElement): void {
    el.createDiv({ text: item.label, cls: "fountain-sb-suggest-label" });
    if (item.detail) el.createDiv({ text: item.detail, cls: "fountain-sb-suggest-detail" });
    if (item.info) el.createDiv({ text: item.info, cls: "fountain-sb-suggest-example" });
  }

  selectSuggestion(item: Suggestion): void {
    const context = this.context;
    if (!context) return;
    const start = { line: context.start.line, ch: this.from };
    context.editor.replaceRange(item.insert, start, context.end);
    context.editor.setCursor({ line: start.line, ch: start.ch + item.cursor });
  }
}
