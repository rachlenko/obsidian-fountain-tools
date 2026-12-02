/**
 * Fountain Tools additions on top of the Fountain Stage base:
 *  - «Fountain formatting»: the agreed formatting rules (src/tools/rules.ts), for
 *    .fountain files and ```fountain blocks in Markdown notes
 *  - «fountain2pdf»: a paginated PDF with title page, author credit, draft and
 *    watermark, saved beside the source, for notes and .fountain files alike
 *  - a dependency check (fonts with Cyrillic, plugins that would conflict)
 *  - ```fountain blocks drawn as a script in Reading view and Live Preview
 *
 * These commands work on notes as well as scripts, so they're registered here
 * with addCommand rather than in main.ts's commandTable (which is for FountainView).
 */

import { type App, MarkdownView, Modal, normalizePath, Notice, Platform, type Plugin, Setting, TFile } from "obsidian";
import { FountainView } from "../editor/FountainView";
import { savePdf } from "../export";
import { parseFountain } from "../fountain/parser";
import type { FountainStageSettings, Library } from "../library";
import { buildPdf } from "../pdf/render";
import type { PlayStyle } from "../pdf/style";
import { findStyle } from "../pdf/styles";
import { systemFonts } from "../pdf/systemFonts";
import { renderFountainBlock } from "./blocks";
import { countIssues, formatText, type Issue, lint } from "./rules";
import { extractFountain, withoutNonPrinting, withTitlePage } from "./source";

export interface ToolsHost {
  app: App;
  plugin: Plugin;
  settings: () => FountainStageSettings;
  save: () => Promise<void>;
  library: Library;
  /** The plugin's folder in the vault, e.g. ".obsidian/plugins/fountain-tools". */
  pluginDir: string;
}

/** Other Fountain plugins whose features are built into this one, and which would fight it for .fountain files or blocks. */
export const CONFLICTING_PLUGINS: Record<string, string> = {
  fountain: "Fountain (bgrundmann)",
  "fountain-stage": "Fountain Stage",
  "fountain-editor": "Fountain Editor",
  "fountain-codeblock": "Fountain Codeblock",
  "fountain-reference-panel": "Fountain Reference Panel",
  "scene-notes-to-fountain": "Scene Notes to Fountain",
};

interface PluginRegistry {
  manifests: Record<string, { version: string; name: string }>;
  enabledPlugins: Set<string>;
  disablePluginAndSave(id: string): Promise<void>;
}

const isScriptFile = (file: unknown): file is TFile => file instanceof TFile && (file.extension === "md" || file.extension === "fountain");

function sanitizeFileName(s: string): string {
  return s.replace(/[\\/:*?"<>|#^[\]]/g, "-").replace(/\s+/g, " ").trim();
}

export class FountainTools {
  constructor(private readonly host: ToolsHost) {}

  private get app(): App {
    return this.host.app;
  }

  private get tools() {
    return this.host.settings().tools;
  }

  register(): void {
    const { plugin } = this.host;
    plugin.addRibbonIcon("wand-2", "Fountain formatting", () => this.withActive((f) => void this.format(f)));
    plugin.addRibbonIcon("file-down", "fountain2pdf", () => this.withActive((f) => void this.openExport(f)));

    const forActive = (fn: (file: TFile) => void) => (checking: boolean) => {
      const file = this.app.workspace.getActiveFile();
      if (!isScriptFile(file)) return false;
      if (!checking) fn(file);
      return true;
    };
    plugin.addCommand({ id: "fountain-formatting", name: "Fountain formatting — отформатировать по правилам", icon: "wand-2", checkCallback: forActive((f) => void this.format(f)) });
    plugin.addCommand({ id: "fountain2pdf", name: "fountain2pdf — PDF с водяным знаком, названием и драфтом", icon: "file-down", checkCallback: forActive((f) => void this.openExport(f)) });
    plugin.addCommand({ id: "check-formatting", name: "Проверить форматирование (без изменений)", icon: "list-checks", checkCallback: forActive((f) => void this.check(f)) });
    plugin.addCommand({ id: "check-dependencies", name: "Проверить зависимости", icon: "stethoscope", callback: () => new DepsModal(this.app, this).open() });

    const addMenuItems = (menu: import("obsidian").Menu, file: unknown) => {
      if (!isScriptFile(file)) return;
      menu.addItem((i) => i.setTitle("Fountain formatting").setIcon("wand-2").onClick(() => void this.format(file)));
      menu.addItem((i) => i.setTitle("fountain2pdf").setIcon("file-down").onClick(() => void this.openExport(file)));
    };
    plugin.registerEvent(this.app.workspace.on("file-menu", (menu, file) => addMenuItems(menu, file)));
    plugin.registerEvent(this.app.workspace.on("editor-menu", (menu, _editor, view) => addMenuItems(menu, view.file)));

    plugin.registerMarkdownCodeBlockProcessor("fountain", (source, el) => {
      const t = this.tools;
      if (!t.renderBlocks) {
        el.createEl("pre").createEl("code", { text: source });
        return;
      }
      renderFountainBlock(source, el, { showTitlePage: true, showSections: false, showSynopses: t.blockSynopses, showNotes: t.blockNotes });
    });

    this.app.workspace.onLayoutReady(() => {
      if (!this.tools.checkOnStartup) return;
      const problems = this.dependencies().filter((d) => d.required && !d.ok);
      if (problems.length === 0) return;
      const n = new Notice(`Fountain Tools: ${problems.map((d) => d.name).join("; ")}. Нажмите, чтобы открыть проверку.`, 15000);
      n.messageEl.addEventListener("click", () => new DepsModal(this.app, this).open());
    });
  }

  private withActive(fn: (file: TFile) => void): void {
    const file = this.app.workspace.getActiveFile();
    if (!isScriptFile(file)) {
      new Notice("Откройте заметку с блоком ```fountain или файл .fountain");
      return;
    }
    fn(file);
  }

  // ------------------------------------------------------------ text access

  /** The file's text as the editor has it now (unsaved edits included). */
  private async currentText(file: TFile): Promise<string> {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const v = leaf.view;
      if (v instanceof MarkdownView && v.file === file) return v.editor.getValue();
    }
    for (const leaf of this.app.workspace.getLeavesOfType("fountain")) {
      const v = leaf.view;
      if (v instanceof FountainView && v.file === file) return v.getViewData();
    }
    return this.app.vault.read(file);
  }

  /** Replaces the file's text, through an open editor when there is one, so Ctrl+Z undoes it. */
  private async replaceText(file: TFile, text: string): Promise<void> {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const v = leaf.view;
      if (v instanceof MarkdownView && v.file === file) {
        const ed = v.editor;
        const last = ed.lastLine();
        ed.transaction({ changes: [{ from: { line: 0, ch: 0 }, to: { line: last, ch: ed.getLine(last).length }, text }] });
        return;
      }
    }
    for (const leaf of this.app.workspace.getLeavesOfType("fountain")) {
      const v = leaf.view;
      if (v instanceof FountainView && v.file === file) {
        v.applyChanges([{ from: 0, to: v.getViewData().length, insert: text }]);
        return;
      }
    }
    await this.app.vault.process(file, () => text);
  }

  private async backup(file: TFile, text: string): Promise<string> {
    const dir = normalizePath(`${this.host.pluginDir}/backups`);
    const adapter = this.app.vault.adapter;
    if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const path = normalizePath(`${dir}/${file.basename}.${stamp}.${file.extension}`);
    await adapter.write(path, text);
    return path;
  }

  // ------------------------------------------------------------ actions

  async check(file: TFile): Promise<void> {
    const issues = lint(await this.currentText(file), file.extension === "fountain");
    new IssuesModal(this.app, `Проверка: ${file.name}`, issues).open();
  }

  /** Formats the file by the rules. Returns the issues left, or null if it couldn't. */
  async format(file: TFile, quiet = false): Promise<Issue[] | null> {
    const isFountain = file.extension === "fountain";
    const before = await this.currentText(file);
    let after: string;
    try {
      after = formatText(before, isFountain);
    } catch (error) {
      new Notice(`Fountain formatting: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
    let backup: string | undefined;
    if (after !== before) {
      backup = await this.backup(file, before);
      await this.replaceText(file, after);
    }
    const issues = lint(after, isFountain);
    const { errors } = countIssues(issues);
    const what = after !== before ? "отформатирован (Ctrl+Z отменяет)" : "уже соответствует правилам";
    if (!quiet || errors > 0) {
      if (issues.length === 0) new Notice(`Fountain formatting: ${file.name} ${what}.`, 6000);
      else new IssuesModal(this.app, `Fountain formatting: ${file.name} ${what}`, issues, backup ? `Копия до форматирования: ${backup}` : undefined).open();
    }
    return issues;
  }

  async openExport(file: TFile): Promise<void> {
    const text = await this.currentText(file);
    const src = extractFountain(text, file.extension === "fountain");
    if (!src) {
      new Notice(`В «${file.name}» нет блока \`\`\`fountain. Запустите Fountain formatting, чтобы создать его.`);
      return;
    }
    const script = parseFountain(src.text);
    const join = (k: string) => (script.titleValues[k] ?? []).join(" ").trim();
    const { styles } = await this.host.library.loadStyles();
    const remembered = this.host.settings().export;
    const styleKey = join("style");
    const initial = (styleKey && findStyle(styles, styleKey)) || findStyle(styles, remembered.style) || styles[0];
    const t = this.tools;
    new ExportModal(this.app, file, styles, {
      style: initial,
      title: join("title") || file.basename,
      author: join("author") || t.author,
      draft: join("draft") || t.draft,
      watermark: t.watermark,
      notes: remembered.notes,
      synopses: remembered.synopses,
      formatFirst: t.formatFirst,
    }, (v) => void this.exportPdf(file, v)).open();
  }

  async exportPdf(file: TFile, v: ExportValues): Promise<void> {
    const settings = this.host.settings();
    settings.tools.author = v.author;
    settings.tools.draft = v.draft;
    settings.tools.watermark = v.watermark;
    settings.tools.formatFirst = v.formatFirst;
    settings.export = { ...settings.export, style: v.style.id, notes: v.notes, synopses: v.synopses };
    await this.host.save();

    const isFountain = file.extension === "fountain";
    if (v.formatFirst) {
      const left = await this.format(file, true);
      if (left === null || countIssues(left).errors > 0) return;
    } else {
      const issues = lint(await this.currentText(file), isFountain);
      if (countIssues(issues).errors > 0) {
        new IssuesModal(this.app, "PDF не создан — документ не соответствует правилам", issues,
          "Запустите Fountain formatting или включите «Сначала отформатировать».").open();
        return;
      }
    }
    const src = extractFountain(await this.currentText(file), isFountain);
    if (!src) return;
    const parsed = parseFountain(src.text);
    const source = withoutNonPrinting(withTitlePage(src.text, v, parsed.titlePage));
    const mark = v.watermark.split("{author}").join(v.author).trim();
    const watermark = mark === "©" ? "" : mark;

    const notice = new Notice("fountain2pdf: создаю PDF…", 0);
    try {
      const { choice, notice: fontNotice } = await this.host.library.fontsFor(v.style);
      if (fontNotice) new Notice(fontNotice, 10000);
      const { bytes, layout } = await buildPdf(parseFountain(source), v.style, choice, { watermark, notes: v.notes, synopses: v.synopses });
      let name = file.basename;
      if (v.draft.trim() && this.tools.draftInFileName) name += ` - ${sanitizeFileName(v.draft)}`;
      const pdf = await savePdf(this.app, file, name, bytes, this.tools.openPdf);
      new Notice(`fountain2pdf: ${pdf.name} — ${layout.pages.length} стр. (${v.style.name})`, 8000);
    } catch (error) {
      console.error("[fountain-tools] fountain2pdf failed", error);
      new Notice(`fountain2pdf: не удалось создать PDF — ${error instanceof Error ? error.message : String(error)}`, 0);
    } finally {
      notice.hide();
    }
  }

  // ------------------------------------------------------------ dependencies

  dependencies(): Dependency[] {
    const deps: Dependency[] = [];
    const registry = (this.app as unknown as { plugins?: PluginRegistry }).plugins;

    const enabled = Object.keys(CONFLICTING_PLUGINS).filter((id) => registry?.enabledPlugins.has(id));
    deps.push({
      name: "Нет конфликтующих плагинов Fountain",
      required: true,
      ok: enabled.length === 0,
      detail: enabled.length === 0
        ? "их возможности встроены в Fountain Tools, сторонние плагины не нужны"
        : `включены: ${enabled.map((id) => CONFLICTING_PLUGINS[id]).join(", ")} — они перехватывают .fountain и блоки`,
      action: enabled.length === 0 || !registry ? undefined : {
        label: "Выключить",
        run: async () => {
          for (const id of enabled) await registry.disablePluginAndSave(id);
          new Notice("Выключено. Перезагрузите Obsidian (Ctrl+P → «Reload app without saving»), чтобы Fountain Tools открывал .fountain.", 10000);
        },
      },
    });

    const fontFamilies = ["Courier New", "Courier Prime", "PT Mono", "Liberation Mono", "DejaVu Sans Mono"];
    const fonts = systemFonts(fontFamilies);
    deps.push({
      name: "Шрифт с кириллицей для PDF",
      required: true,
      ok: fonts.length > 0 || !Platform.isDesktopApp,
      detail: fonts.length > 0
        ? `найден в системе: ${[...new Set(fonts.map((f) => f.family))].join(", ")}`
        : Platform.isDesktopApp
          ? `не найден Courier New — положите .ttf-файлы шрифта в папку «${this.host.settings().fontsFolder}»`
          : `на телефоне шрифты берутся из папки «${this.host.settings().fontsFolder}» — положите туда .ttf Courier New`,
    });

    deps.push({
      name: "Внешние программы",
      required: false,
      ok: true,
      detail: "не нужны: форматирование, проверка и PDF работают внутри плагина (fountainpdf и Go больше не требуются)",
    });
    return deps;
  }
}

export interface Dependency {
  name: string;
  required: boolean;
  ok: boolean;
  detail: string;
  action?: { label: string; run: () => Promise<void> };
}

class DepsModal extends Modal {
  constructor(app: App, private readonly tools: FountainTools) {
    super(app);
  }

  onOpen(): void {
    this.setTitle("Fountain Tools — зависимости");
    this.render();
  }

  private render(): void {
    const el = this.contentEl;
    el.empty();
    const deps = this.tools.dependencies();
    for (const d of deps) {
      const s = new Setting(el).setName(`${d.ok ? "✅" : d.required ? "❌" : "⚠️"} ${d.name}`).setDesc(d.detail);
      if (d.action) {
        const action = d.action;
        s.addButton((b) =>
          b.setButtonText(action.label).setCta().onClick(async () => {
            b.setDisabled(true);
            await action.run();
            this.render();
          }),
        );
      }
    }
    const ok = deps.every((d) => d.ok || !d.required);
    el.createEl("p", { text: ok ? "Всё необходимое на месте." : "Исправьте пункты с ❌.", cls: ok ? "fountain-tools-ok" : "fountain-tools-bad" });
    new Setting(el).addButton((b) => b.setButtonText("Проверить снова").onClick(() => this.render()));
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

class IssuesModal extends Modal {
  constructor(app: App, private readonly heading: string, private readonly issues: Issue[], private readonly note?: string) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(this.heading);
    const el = this.contentEl;
    const { errors, warnings } = countIssues(this.issues);
    el.createEl("p", { text: `Ошибок: ${errors}, предупреждений: ${warnings}` });
    if (this.note) el.createEl("p", { text: this.note, cls: "fountain-tools-muted" });
    const list = el.createDiv({ cls: "fountain-tools-issues" });
    for (const i of this.issues) {
      const row = list.createDiv({ cls: i.error ? "fountain-tools-bad" : "fountain-tools-warn" });
      row.createDiv({ text: `${i.error ? "❌" : "⚠️"} строка ${i.line} (${i.code}): ${i.message}` });
      if (i.text) row.createEl("code", { text: i.text });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export interface ExportValues {
  style: PlayStyle;
  title: string;
  author: string;
  draft: string;
  watermark: string;
  notes: boolean;
  synopses: boolean;
  formatFirst: boolean;
}

class ExportModal extends Modal {
  constructor(
    app: App,
    private readonly file: TFile,
    private readonly styles: readonly PlayStyle[],
    private readonly v: ExportValues,
    private readonly onSubmit: (v: ExportValues) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(`fountain2pdf — ${this.file.name}`);
    const el = this.contentEl;
    const v = this.v;
    const styleSetting = new Setting(el).setName("Стиль");
    styleSetting.setDesc(v.style.description);
    styleSetting.addDropdown((d) => {
      this.styles.forEach((s, i) => d.addOption(String(i), s.name));
      d.setValue(String(this.styles.indexOf(v.style)));
      d.onChange((x) => {
        v.style = this.styles[Number(x)];
        styleSetting.setDesc(v.style.description);
      });
    });
    new Setting(el).setName("Название документа").setDesc("Титульный лист и свойства PDF")
      .addText((t) => t.setValue(v.title).onChange((x) => (v.title = x)));
    new Setting(el).setName("Автор").setDesc("Титульный лист, «© автор» внизу страниц, водяной знак")
      .addText((t) => t.setPlaceholder("Имя автора").setValue(v.author).onChange((x) => (v.author = x)));
    new Setting(el).setName("Драфт").setDesc("Например «Черновик 2» — на титуле и внизу страниц")
      .addText((t) => t.setPlaceholder("Черновик 1").setValue(v.draft).onChange((x) => (v.draft = x)));
    new Setting(el).setName("Водяной знак").setDesc("{author} заменяется на автора; пусто — без водяного знака")
      .addText((t) => t.setValue(v.watermark).onChange((x) => (v.watermark = x)));
    new Setting(el).setName("Печатать пометки [[ ]]").addToggle((t) => t.setValue(v.notes).onChange((x) => (v.notes = x)));
    new Setting(el).setName("Печатать синопсисы =").addToggle((t) => t.setValue(v.synopses).onChange((x) => (v.synopses = x)));
    new Setting(el).setName("Сначала отформатировать").setDesc("Запустить Fountain formatting перед созданием PDF")
      .addToggle((t) => t.setValue(v.formatFirst).onChange((x) => (v.formatFirst = x)));
    el.createEl("p", { cls: "fountain-tools-muted", text: `PDF будет создан в той же папке, что и «${this.file.name}».` });
    new Setting(el)
      .addButton((b) => b.setButtonText("Отмена").onClick(() => this.close()))
      .addButton((b) => b.setButtonText("Создать PDF").setCta().onClick(() => this.submit()));
    this.scope.register([], "Enter", () => {
      this.submit();
      return false;
    });
  }

  private submit(): void {
    this.close();
    this.onSubmit(this.v);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
