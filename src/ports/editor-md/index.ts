/**
 * «Fountain в заметках»: Fountain syntax styling while editing Markdown notes,
 * inside ```fountain blocks and in whole notes marked as Fountain.
 *
 * Ported from Fountain Editor by Caleb Chuang (chuangcaleb), MIT
 * (https://github.com/chuangcaleb/obsidian-fountain-editor): main.ts,
 * settings.ts and tracker.ts. The original tracked the marked note with
 * workspace events and a state effect; here the marking is read from the note's
 * own frontmatter and name each time it changes (analyze.ts), so there's
 * nothing to track. Its "fix Minimal theme" setting isn't needed: the layout
 * here uses padding rather than positioned lines, which Minimal doesn't break.
 */

import type { EditorView } from "@codemirror/view";
import { MarkdownView, type Setting } from "obsidian";
import type { PortHost } from "../host";
import { DEFAULT_SETTINGS, editorMdExtension, type EditorMdSettings, refreshEffect } from "./extension";

const NAME = "editor-md";

export function register(host: PortHost): void {
  const settings = host.portSettings<EditorMdSettings>(NAME, { ...DEFAULT_SETTINGS });
  const { app, plugin } = host;

  plugin.registerEditorExtension(editorMdExtension(() => settings));

  /** Restyles every open Markdown editor. */
  const refresh = () => {
    app.workspace.iterateAllLeaves((leaf) => {
      if (!(leaf.view instanceof MarkdownView)) return;
      const cm = (leaf.view.editor as unknown as { cm?: EditorView }).cm;
      cm?.dispatch({ effects: refreshEffect.of(null) });
    });
  };
  // A renamed note may gain or lose its `.fountain.md` name.
  plugin.registerEvent(app.vault.on("rename", () => refresh()));

  const change = async <K extends keyof EditorMdSettings>(key: K, value: EditorMdSettings[K]) => {
    settings[key] = value;
    await host.save();
    refresh();
  };

  plugin.addCommand({
    id: `${NAME}-toggle`,
    name: "Подсветка Fountain в заметках: вкл/выкл",
    callback: () => void change("enabled", !settings.enabled),
  });

  const toggle = (key: keyof EditorMdSettings) => (setting: Setting) => {
    setting.addToggle((c) => c.setValue(settings[key]).onChange((v) => void change(key, v)));
  };

  host.addSettingsSection({
    type: "group",
    heading: "Fountain в заметках (редактирование)",
    items: [
      {
        name: "Подсветка Fountain при редактировании",
        desc: "Размечать сцены, реплики, ремарки и переходы внутри блоков ```fountain в режиме Live Preview и в исходном коде.",
        render: toggle("enabled"),
      },
      {
        name: "Целые заметки как Fountain",
        desc: "Размечать всю заметку, если в свойствах tags или cssclasses есть fountain или имя файла кончается на .fountain.md.",
        render: toggle("wholeNotes"),
      },
      {
        name: "Отступы как на странице сценария",
        desc: "Имена персонажей, реплики и ремарки с отступами, переходы — справа. Ширины задаются CSS-переменными --fountain-*-line-width.",
        render: toggle("layout"),
      },
      {
        name: "Шрифт сценария",
        desc: "Набирать Fountain шрифтом из --fountain-font-family (по умолчанию Courier Prime / Courier New).",
        render: toggle("screenplayFont"),
      },
      {
        name: "Скрывать служебные знаки",
        desc: "В Live Preview прятать @, ., !, ~, > и = в начале строк, кроме строки с курсором.",
        render: toggle("hideMarkup"),
      },
      {
        name: "Цитаты Markdown вместо переходов",
        desc: "В целых заметках строки с > остаются цитатами Markdown, а не принудительными переходами Fountain.",
        render: toggle("preferBlockquote"),
      },
    ],
  });
}
