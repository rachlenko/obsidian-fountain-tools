/**
 * The CodeMirror side of Fountain styling in Markdown notes: line and mark
 * decorations for the lines analyze.ts finds, in Live Preview and Source mode.
 *
 * Ported from Fountain Editor by Caleb Chuang (chuangcaleb), MIT
 * (https://github.com/chuangcaleb/obsidian-fountain-editor), src/editor/plugin.ts
 * and decorations.ts.
 */

import { type Extension, type Range, StateEffect } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { editorInfoField } from "obsidian";
import { analyzeNote, inlineMarks, type NoteAnalysis } from "./analyze";

export interface EditorMdSettings {
  /** Style ```fountain blocks (and marked notes) while editing. */
  enabled: boolean;
  /** Also style whole notes marked as Fountain: `tags`/`cssclasses: fountain`, or a `.fountain.md` name. */
  wholeNotes: boolean;
  /** Indent cues, dialogue and parentheticals and align transitions, as on a script page. */
  layout: boolean;
  /** Set Fountain lines in the screenplay font (`--fountain-font-family`). */
  screenplayFont: boolean;
  /** In Live Preview, hide forcing marks (`@`, `.`, `!`, `~`, `>`…) on lines the cursor isn't on. */
  hideMarkup: boolean;
  /** In whole notes, leave `>` lines as Markdown blockquotes rather than forced transitions. */
  preferBlockquote: boolean;
}

export const DEFAULT_SETTINGS: EditorMdSettings = {
  enabled: true,
  wholeNotes: true,
  layout: true,
  screenplayFont: true,
  hideMarkup: true,
  preferBlockquote: false,
};

/** Sent to editors when the settings change, so they restyle. */
export const refreshEffect = StateEffect.define<null>();

const lineDecos = new Map<string, Decoration>();
const markDecos = new Map<string, Decoration>();
function cached(map: Map<string, Decoration>, cls: string, make: (cls: string) => Decoration): Decoration {
  let deco = map.get(cls);
  if (!deco) map.set(cls, (deco = make(cls)));
  return deco;
}
const lineDeco = (cls: string) => cached(lineDecos, cls, (c) => Decoration.line({ class: c }));
const markDeco = (cls: string) => cached(markDecos, cls, (c) => Decoration.mark({ class: c }));

function filePath(view: EditorView): string | undefined {
  return view.state.field(editorInfoField, false)?.file?.path;
}

export function editorMdExtension(settings: () => EditorMdSettings): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      analysis: NoteAnalysis | null = null;
      decorations: DecorationSet = Decoration.none;
      private path: string | undefined;

      constructor(view: EditorView) {
        this.path = filePath(view);
        this.analyze(view);
        this.build(view);
      }

      update(update: ViewUpdate) {
        const refresh = update.transactions.some((tr) => tr.effects.some((e) => e.is(refreshEffect)));
        const path = filePath(update.view);
        if (update.docChanged || refresh || path !== this.path) {
          this.path = path;
          this.analyze(update.view);
          this.build(update.view);
        } else if (update.viewportChanged) {
          this.build(update.view);
        }
      }

      private analyze(view: EditorView) {
        const s = settings();
        // The plugin's own .fountain files have the Fountain Stage editor.
        if (!s.enabled || this.path?.toLowerCase().endsWith(".fountain")) {
          this.analysis = null;
          return;
        }
        const a = analyzeNote(view.state.doc.toString(), { path: this.path, wholeNotes: s.wholeNotes, preferBlockquote: s.preferBlockquote });
        this.analysis = a.regions.length > 0 ? a : null;
      }

      private build(view: EditorView) {
        const a = this.analysis;
        if (!a) {
          this.decorations = Decoration.none;
          return;
        }
        const doc = view.state.doc;
        const ranges: Range<Decoration>[] = [];
        for (const { from, to } of view.visibleRanges) {
          for (let pos = from; pos <= to; ) {
            const line = doc.lineAt(pos);
            const cls = a.lineClasses.get(line.number - 1);
            if (cls) {
              ranges.push(lineDeco(cls).range(line.from));
              if (line.length > 0 && !cls.includes("ftmd-page-break")) {
                for (const m of inlineMarks(line.text, line.from, a.hidden)) ranges.push(markDeco(m.cls).range(m.from, m.to));
              }
            }
            pos = line.to + 1;
          }
          for (const m of a.marks) {
            if (m.to > from && m.from < to) ranges.push(markDeco(m.cls).range(Math.max(m.from, from), Math.min(m.to, to)));
          }
        }
        this.decorations = Decoration.set(ranges, true);
      }
    },
    {
      decorations: (v) => v.decorations,
      provide: (p) =>
        EditorView.editorAttributes.of((view) => {
          const a = view.plugin(p)?.analysis;
          if (!a) return null;
          const s = settings();
          const cls = ["ftmd-editor", a.whole && "ftmd-note", s.layout && "ftmd-layout", s.screenplayFont && "ftmd-font", s.hideMarkup && "ftmd-hide-markup"];
          return { class: cls.filter(Boolean).join(" ") };
        }),
    },
  );
  return plugin;
}
