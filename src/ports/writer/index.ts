/**
 * "writer": features of the Fountain plugin by Bjoern Grundmann (MIT,
 * https://github.com/bgrundmann/obsidian-fountain) that Fountain Stage
 * didn't have, for .fountain files in Fountain Stage's editor and for
 * ```fountain blocks in Markdown notes:
 *
 * filtered copies (a character's dialogue, scenes and sections, kinds of
 * elements); note kinds `[[todo:]]`, `[[+]]`, `[[-]]`, `[[@mark]]` with
 * margin marks in reading view and a to-do list; index cards; select the
 * current scene; add and remove scene numbers; snippets; rehearsal
 * blackout; hiding the `# boneyard` section; folding scenes; switching spell
 * check; and renaming empty `X.fountain.md` notes made from links to `X.fountain`.
 */

import { foldAll, unfoldAll } from "@codemirror/language";
import { type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { MarkdownView, Notice, TFile, type WorkspaceLeaf } from "obsidian";
import { FountainView, VIEW_TYPE_FOUNTAIN } from "../../editor/FountainView";
import { parseFountain } from "../../fountain/parser";
import type { PortHost } from "../host";
import { IndexCardsView, VIEW_TYPE_WRITER_CARDS } from "./cardsView";
import {
  foldCompartment,
  foldExtension,
  install,
  isInstalled,
  markdownNoteKinds,
  setCurrentConfig,
  setViewConfig,
  spellCompartment,
  spellExtension,
  type ViewConfig,
} from "./editorExt";
import { NameModal, RemoveCharactersModal, RemoveKindsModal, RemoveStructureModal, SnippetModal, TodoModal } from "./modals";
import { applyBlackout, type BlockShow, enhanceBlock } from "./reading";
import { addSceneNumberChanges, removeSceneNumberChanges, sceneRangeAt, speakers } from "./scenes";
import { addSnippetChange, findSnippets } from "./snippets";
import { activeTarget, cmOf, type ScriptTarget } from "./target";
import { fountainBlocks, lineOffsets, lineOfOffset } from "./text";

const NAME = "writer";

interface WriterSettings {
  /** Spell check in the script editor. */
  spellcheck: boolean;
  /** Fold scenes and sections in the script editor. */
  folding: boolean;
  /** Hide everything from a `# boneyard` section on, in reading view. */
  hideBoneyard: boolean;
  /** Rename empty `X.fountain.md` notes (made by following a link to `X.fountain`) to `X.fountain`. */
  fixFountainMd: boolean;
}

const DEFAULTS: WriterSettings = { spellcheck: true, folding: true, hideBoneyard: true, fixFountainMd: true };

export function register(host: PortHost): void {
  const { app, plugin } = host;
  const settings = host.portSettings<WriterSettings>(NAME, DEFAULTS);
  let blackout: string | null = null;

  const config = (): ViewConfig => ({ blackout, hideBoneyard: settings.hideBoneyard });
  setCurrentConfig(config());

  // ---------------------------------------------------------- script editors

  const fountainViews = (): FountainView[] =>
    app.workspace.getLeavesOfType(VIEW_TYPE_FOUNTAIN).map((l) => l.view).filter((v): v is FountainView => v instanceof FountainView);
  const editors = (): EditorView[] => fountainViews().map(cmOf).filter((cm): cm is EditorView => cm !== null && isInstalled(cm));

  const followed = new WeakSet<FountainView>();
  const ensure = (view: FountainView) => {
    const cm = cmOf(view);
    if (cm && !isInstalled(cm)) install(cm, settings);
  };
  const ensureAll = () => {
    for (const view of fountainViews()) {
      ensure(view);
      if (followed.has(view)) continue;
      followed.add(view);
      // A newly loaded file gets a fresh editor state, without our extensions.
      const stop = view.subscribe((change) => {
        if (change === "text") window.setTimeout(() => ensure(view), 0);
      });
      plugin.register(stop);
    }
  };
  app.workspace.onLayoutReady(ensureAll);
  plugin.registerEvent(app.workspace.on("layout-change", ensureAll));
  plugin.registerEvent(app.workspace.on("active-leaf-change", ensureAll));
  plugin.registerEvent(app.workspace.on("file-open", () => window.setTimeout(ensureAll, 0)));

  const broadcast = () => {
    setCurrentConfig(config());
    for (const cm of editors()) cm.dispatch({ effects: setViewConfig.of(config()) });
    applyBlackout(document, blackout);
    document.body.toggleClass("writer-hide-boneyard", settings.hideBoneyard);
  };
  document.body.toggleClass("writer-hide-boneyard", settings.hideBoneyard);
  plugin.register(() => document.body.removeClass("writer-hide-boneyard"));

  // ---------------------------------------------------------- ```fountain blocks

  const show = (): BlockShow => ({ showSynopses: host.settings().tools.blockSynopses, showNotes: host.settings().tools.blockNotes });

  plugin.registerMarkdownPostProcessor((el, ctx) => {
    const run = () => {
      const blocks = el.querySelectorAll<HTMLElement>(".fountain-block");
      if (blocks.length === 0) return false;
      const info = ctx.getSectionInfo(el);
      let source: string | null = null;
      if (info) {
        const section = info.text.split("\n").slice(info.lineStart, info.lineEnd + 1).join("\n");
        source = fountainBlocks(section)[0]?.text ?? null;
      }
      blocks.forEach((b) => enhanceBlock(b, blocks.length === 1 ? source : null, show(), blackout));
      return true;
    };
    if (!run()) window.setTimeout(run, 50);
  }, 100);

  // Live Preview draws blocks as widgets; find them after each update.
  const livePreviewBlocks = ViewPlugin.fromClass(
    class {
      private timer: number | null = null;
      constructor(private view: EditorView) {
        this.schedule();
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.viewportChanged || u.geometryChanged) this.schedule();
      }
      schedule() {
        if (this.timer !== null) window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => {
          this.timer = null;
          this.scan();
        }, 50);
      }
      scan() {
        const els = this.view.dom.querySelectorAll<HTMLElement>(".fountain-block");
        if (els.length === 0) return;
        const doc = this.view.state.doc.toString();
        const blocks = fountainBlocks(doc);
        els.forEach((b) => {
          let pos: number;
          try {
            pos = this.view.posAtDOM(b);
          } catch {
            return;
          }
          const block = blocks.find((x) => x.to >= pos);
          enhanceBlock(b, block?.text ?? null, show(), blackout);
        });
      }
      destroy() {
        if (this.timer !== null) window.clearTimeout(this.timer);
      }
    },
  );
  plugin.registerEditorExtension([markdownNoteKinds, livePreviewBlocks]);

  const rerenderNotes = () => {
    app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView && leaf.view.getMode() === "preview") leaf.view.previewMode.rerender(true);
    });
  };

  // ---------------------------------------------------------- commands

  const withTarget = (run: (t: ScriptTarget) => void) => (checking: boolean) => {
    const t = activeTarget(app);
    if (!t) return false;
    if (!checking) run(t);
    return true;
  };
  const withFountainView = (run: (v: FountainView, cm: EditorView) => void) => (checking: boolean) => {
    const v = app.workspace.getActiveViewOfType(FountainView);
    const cm = v ? cmOf(v) : null;
    if (!v || !cm) return false;
    if (!checking) {
      ensure(v);
      run(v, cm);
    }
    return true;
  };

  plugin.addCommand({ id: `${NAME}-remove-character-dialogue`, name: "Отфильтровать: убрать реплики персонажей", icon: "user-x", checkCallback: withTarget((t) => new RemoveCharactersModal(app, t).open()) });
  plugin.addCommand({ id: `${NAME}-remove-scenes-sections`, name: "Отфильтровать: убрать сцены и разделы", icon: "list-x", checkCallback: withTarget((t) => new RemoveStructureModal(app, t).open()) });
  plugin.addCommand({ id: `${NAME}-remove-element-types`, name: "Отфильтровать: убрать типы элементов", icon: "filter", checkCallback: withTarget((t) => new RemoveKindsModal(app, t).open()) });

  plugin.addCommand({
    id: `${NAME}-add-scene-numbers`,
    name: "Добавить номера сцен (#1#)",
    icon: "list-ordered",
    checkCallback: withTarget((t) => {
      const changes = addSceneNumberChanges(t.text);
      if (changes.length === 0) new Notice("У всех сцен уже есть номера.");
      else {
        t.apply(changes);
        new Notice(`Пронумеровано сцен: ${changes.length}`);
      }
    }),
  });
  plugin.addCommand({
    id: `${NAME}-remove-scene-numbers`,
    name: "Убрать номера сцен (#1#)",
    icon: "eraser",
    checkCallback: withTarget((t) => {
      const changes = removeSceneNumberChanges(t.text);
      if (changes.length === 0) new Notice("Номеров сцен нет.");
      else {
        t.apply(changes);
        new Notice(`Убрано номеров: ${changes.length}`);
      }
    }),
  });

  plugin.addCommand({
    id: `${NAME}-select-current-scene`,
    name: "Выделить текущую сцену",
    icon: "text-select",
    hotkeys: [{ modifiers: ["Mod", "Shift"], key: "l" }],
    checkCallback: withTarget((t) => {
      const cursor = t.cursor();
      if (cursor === undefined) {
        new Notice("Поставьте курсор в сцену внутри блока ```fountain.");
        return;
      }
      const range = sceneRangeAt(t.text, lineOfOffset(lineOffsets(t.text), cursor));
      if (!range) new Notice("Курсор не в сцене.");
      else t.select(range.from, range.to);
    }),
  });

  plugin.addCommand({ id: `${NAME}-show-todos`, name: "Показать список todo", icon: "list-todo", checkCallback: withTarget((t) => new TodoModal(app, t).open()) });

  plugin.registerView(VIEW_TYPE_WRITER_CARDS, (leaf: WorkspaceLeaf) => new IndexCardsView(leaf));
  const openCards = async () => {
    const existing = app.workspace.getLeavesOfType(VIEW_TYPE_WRITER_CARDS)[0];
    const source = app.workspace.getActiveViewOfType(FountainView) ?? app.workspace.getActiveViewOfType(MarkdownView);
    const leaf = existing ?? app.workspace.getLeaf("split", "vertical");
    if (!existing) await leaf.setViewState({ type: VIEW_TYPE_WRITER_CARDS, active: true });
    if (leaf.view instanceof IndexCardsView) leaf.view.follow(source);
    void app.workspace.revealLeaf(leaf);
  };
  plugin.addCommand({ id: `${NAME}-open-index-cards`, name: "Открыть карточки сцен", icon: "layout-grid", callback: () => void openCards() });

  plugin.addCommand({
    id: `${NAME}-insert-snippet`,
    name: "Вставить сниппет",
    icon: "clipboard-paste",
    checkCallback: withTarget((t) => {
      const section = findSnippets(t.text);
      if (!section || section.snippets.length === 0) {
        new Notice("Сниппетов нет: добавьте их под разделом «# Snippets», разделяя ===.");
        return;
      }
      new SnippetModal(app, section.snippets, (s) => t.insertAtCursor(s.text)).open();
    }),
  });
  const toSnippets = (move: boolean) =>
    withTarget((t) => {
      const sel = t.selection();
      if (!sel || sel.from < 0 || sel.to > t.text.length) {
        new Notice("Выделите текст сценария.");
        return;
      }
      const add = addSnippetChange(t.text, sel.text);
      if (move && add.from > sel.from && add.from < sel.to) {
        new Notice("Выделение заходит в раздел сниппетов.");
        return;
      }
      t.apply(move ? [{ from: sel.from, to: sel.to, insert: "" }, add] : [add]);
      new Notice(move ? "Перенесено в сниппеты." : "Скопировано в сниппеты.");
    });
  plugin.addCommand({ id: `${NAME}-copy-to-snippets`, name: "Копировать выделенное в сниппеты", icon: "copy-plus", checkCallback: toSnippets(false) });
  plugin.addCommand({ id: `${NAME}-move-to-snippets`, name: "Перенести выделенное в сниппеты", icon: "scissors", checkCallback: toSnippets(true) });

  plugin.addCommand({
    id: `${NAME}-rehearsal-blackout`,
    name: "Репетиция: затемнить реплики персонажа",
    icon: "eye-off",
    checkCallback: withTarget((t) => {
      const names = speakers(parseFountain(t.text));
      if (names.length === 0) {
        new Notice("В сценарии нет реплик.");
        return;
      }
      new NameModal(app, names, "Чьи реплики затемнить?", (name) => {
        blackout = name;
        broadcast();
        rerenderNotes();
        new Notice(`Репетиция: реплики ${name} затемнены в режиме чтения. Зажмите кнопку мыши на строке, чтобы подсмотреть.`);
      }).open();
    }),
  });
  plugin.addCommand({
    id: `${NAME}-stop-blackout`,
    name: "Репетиция: снять затемнение",
    icon: "eye",
    checkCallback: (checking) => {
      if (blackout === null) return false;
      if (!checking) {
        blackout = null;
        broadcast();
      }
      return true;
    },
  });

  plugin.addCommand({
    id: `${NAME}-toggle-boneyard`,
    name: "Переключить скрытие раздела # boneyard",
    icon: "archive",
    callback: () => {
      settings.hideBoneyard = !settings.hideBoneyard;
      void host.save();
      broadcast();
      new Notice(settings.hideBoneyard ? "Раздел # boneyard скрыт в режиме чтения." : "Раздел # boneyard показан.");
    },
  });

  const setSpellcheck = (on: boolean) => {
    settings.spellcheck = on;
    void host.save();
    for (const cm of editors()) cm.dispatch({ effects: spellCompartment.reconfigure(spellExtension(on)) });
  };
  plugin.addCommand({
    id: `${NAME}-toggle-spellcheck`,
    name: "Переключить проверку орфографии в сценарии",
    icon: "spell-check",
    checkCallback: withFountainView(() => {
      setSpellcheck(!settings.spellcheck);
      new Notice(settings.spellcheck ? "Проверка орфографии включена." : "Проверка орфографии выключена.");
    }),
  });

  const setFolding = (on: boolean) => {
    settings.folding = on;
    void host.save();
    for (const cm of editors()) cm.dispatch({ effects: foldCompartment.reconfigure(foldExtension(on)) });
  };
  plugin.addCommand({ id: `${NAME}-fold-all`, name: "Свернуть все сцены", icon: "fold-vertical", checkCallback: withFountainView((_v, cm) => settings.folding && foldAll(cm)) });
  plugin.addCommand({ id: `${NAME}-unfold-all`, name: "Развернуть все сцены", icon: "unfold-vertical", checkCallback: withFountainView((_v, cm) => unfoldAll(cm)) });

  // ---------------------------------------------------------- X.fountain.md

  // Following a link to a missing `X.fountain` makes `X.fountain.md`; an empty one becomes `X.fountain`.
  app.workspace.onLayoutReady(() => {
    plugin.registerEvent(
      app.vault.on("create", (file) => {
        if (!settings.fixFountainMd || !(file instanceof TFile)) return;
        if (!file.name.toLowerCase().endsWith(".fountain.md") || file.stat.size > 0) return;
        const path = file.path.slice(0, -".md".length);
        if (app.vault.getAbstractFileByPath(path)) return;
        app.fileManager.renameFile(file, path).catch((e) => console.error("writer: rename .fountain.md failed", e));
      }),
    );
  });

  // ---------------------------------------------------------- settings

  host.addSettingsSection({
    type: "group",
    heading: "Писатель (из плагина Fountain)",
    items: [
      {
        name: "Проверка орфографии в сценарии",
        desc: "В редакторе файлов .fountain. Команда «Переключить проверку орфографии в сценарии» делает то же.",
        render: (setting) => void setting.addToggle((t) => t.setValue(settings.spellcheck).onChange(setSpellcheck)),
      },
      {
        name: "Сворачивание сцен",
        desc: "Стрелки у заголовков сцен и разделов в редакторе файлов .fountain.",
        render: (setting) => void setting.addToggle((t) => t.setValue(settings.folding).onChange(setFolding)),
      },
      {
        name: "Скрывать раздел # boneyard",
        desc: "В режиме чтения всё, начиная с раздела «# boneyard» (или «# корзина»), не показывается.",
        render: (setting) => void
          setting.addToggle((t) =>
            t.setValue(settings.hideBoneyard).onChange((v) => {
              settings.hideBoneyard = v;
              void host.save();
              broadcast();
            }),
          ),
      },
      {
        name: "Переименовывать пустые X.fountain.md в X.fountain",
        desc: "Obsidian создаёт X.fountain.md, когда вы переходите по ссылке на ещё не созданный X.fountain.",
        render: (setting) => void
          setting.addToggle((t) =>
            t.setValue(settings.fixFountainMd).onChange((v) => {
              settings.fixFountainMd = v;
              void host.save();
            }),
          ),
      },
    ],
  });
}
