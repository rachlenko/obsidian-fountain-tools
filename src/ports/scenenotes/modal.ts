/*
 * Ported from "Scene Notes to Fountain" by Michael Lip
 * (https://github.com/theluckystrike/scene-notes-to-fountain), MIT License,
 * Copyright (c) 2026 Michael Lip. Adapted for Fountain Tools: Russian UI,
 * note groups free, a choice of .fountain file or Markdown note.
 *
 * The export window: choose a folder, select and order notes, preview, then save a new file.
 */

import { type App, type EventRef, Modal, Notice, Setting, type TAbstractFile } from "obsidian";
import type { SavePlan, SaveResult, SceneNotesExporter } from "./exporter";
import { errorText, move, type OutputFormat } from "./outline";

export const FORMAT_LABELS: Record<OutputFormat, string> = {
  fountain: "Файл .fountain",
  markdown: "Заметка .md с блоком ```fountain",
};

/** "сцена/сцены/сцен" for a count. */
function scenesWord(n: number): string {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return "сцена";
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return "сцены";
  return "сцен";
}

export class SceneNotesExportModal extends Modal {
  folder: string;
  /** Paths of the notes in the folder, in the export order. */
  order: string[] = [];
  selected = new Set<string>();
  fileName: string;
  format: OutputFormat;
  /** The current save plan. Null before a preview and after the selection or a selected note changes. */
  current: SavePlan | null = null;
  status = "";
  private modifyRef: EventRef | null = null;
  private previewVersion = 0;
  private previewPending = false;
  private saving = false;

  constructor(
    app: App,
    readonly exporter: SceneNotesExporter,
    folder: string,
  ) {
    super(app);
    this.folder = folder;
    this.fileName = exporter.defaultFileName();
    this.format = exporter.settings().outputFormat;
    this.setFolder(folder);
  }

  selectedPaths(): string[] {
    return this.order.filter((p) => this.selected.has(p));
  }

  setFolder(folder: string): void {
    this.folder = folder;
    this.order = this.exporter.notesIn(folder).map((f) => f.path);
    this.selected = new Set(this.order);
    this.invalidate("");
  }

  moveNote(i: number, dir: -1 | 1): void {
    this.order = move(this.order, i, dir);
    this.invalidate("Порядок изменился. Нажмите «Предпросмотр» ещё раз.");
    this.render();
  }

  toggle(path: string, on: boolean): void {
    if (on) this.selected.add(path);
    else this.selected.delete(path);
    this.invalidate("Выбор изменился. Нажмите «Предпросмотр» ещё раз.");
    this.render();
  }

  private invalidate(status: string): void {
    this.previewVersion++;
    this.previewPending = false;
    this.current = null;
    this.status = status;
  }

  /** Builds the preview from the current selection and order. Reads notes, writes nothing. */
  async preview(): Promise<void> {
    this.invalidate("Строится предпросмотр…");
    const version = this.previewVersion;
    this.previewPending = true;
    this.render();
    try {
      const current = await this.exporter.makePlan(this.selectedPaths());
      if (version !== this.previewVersion) return;
      this.current = current;
      const p = current.plan;
      this.status =
        p.text === null
          ? `Исправьте ${p.errors.length === 1 ? "эту ошибку" : `ошибки (${p.errors.length})`} перед сохранением.`
          : `Предпросмотр: ${p.scenes.length} ${scenesWord(p.scenes.length)}. Исходные заметки не меняются.`;
    } catch {
      if (version !== this.previewVersion) return;
      this.status = "Не удалось прочитать выбранные заметки. Нажмите «Предпросмотр», чтобы попробовать ещё раз.";
    } finally {
      if (version === this.previewVersion) {
        this.previewPending = false;
        this.render();
      }
    }
  }

  /** Saves the current plan. If a note changed after the preview, it builds the preview again and saves nothing. */
  async save(): Promise<string | null> {
    if (!this.current || this.current.plan.text === null || this.saving) return null;
    this.saving = true;
    let r: SaveResult;
    try {
      r = await this.exporter.savePlan(this.current, this.folder, this.fileName, this.format);
    } catch (e) {
      this.status = `Не удалось сохранить файл: ${errorText(e)}`;
      this.render();
      return null;
    } finally {
      this.saving = false;
    }
    if (r.status === "saved") {
      new Notice(`Сохранено: ${r.path}`);
      this.close();
      return r.path;
    }
    if (r.status === "stale") {
      await this.preview();
      this.status = "Выбранная заметка изменилась после предпросмотра. Проверьте новый предпросмотр и сохраните ещё раз.";
      this.render();
    }
    return null;
  }

  async saveGroup(): Promise<void> {
    const paths = this.selectedPaths();
    if (!paths.length) {
      new Notice("Сначала выберите хотя бы одну заметку.");
      return;
    }
    await this.exporter.saveGroup(this.fileName, this.folder, paths);
    new Notice(`Группа заметок сохранена (${paths.length}).`);
  }

  onOpen(): void {
    this.setTitle("Экспорт заметок сцен в план Fountain");
    this.modalEl.addClass("scenenotes-modal");
    this.modifyRef = this.app.vault.on("modify", (file: TAbstractFile) => this.onModify(file));
    this.render();
  }

  onClose(): void {
    this.invalidate("");
    if (this.modifyRef) this.app.vault.offref(this.modifyRef);
    this.modifyRef = null;
    this.contentEl.empty();
  }

  /** A selected note changed: the old plan is no longer valid, so build the preview again. */
  private onModify(file: TAbstractFile): void {
    if ((!this.current && !this.previewPending) || !this.selected.has(file.path)) return;
    void this.preview();
  }

  render(): void {
    const el = this.contentEl;
    el.empty();
    const folders = this.exporter.folders();
    new Setting(el)
      .setName("Папка")
      .setDesc("Заметки прямо в этой папке (без подпапок).")
      .addDropdown((d) => {
        for (const f of folders) d.addOption(f, f === "/" ? "Корень хранилища" : f);
        if (!folders.includes(this.folder)) d.addOption(this.folder, this.folder === "/" ? "Корень хранилища" : this.folder);
        d.setValue(this.folder).onChange((v) => {
          this.setFolder(v);
          this.render();
        });
      });

    const list = el.createDiv({ cls: "scenenotes-notes" });
    if (!this.order.length) list.createEl("p", { text: "В этой папке нет заметок Markdown.", cls: "scenenotes-empty" });
    this.order.forEach((path, i) => {
      const name = path.split("/").pop()!.replace(/\.md$/i, "");
      new Setting(list)
        .setName(name)
        .setClass("scenenotes-note")
        .addToggle((t) => t.setValue(this.selected.has(path)).setTooltip("Включить эту заметку").onChange((v) => this.toggle(path, v)))
        .addExtraButton((b) =>
          b
            .setIcon("arrow-up")
            .setTooltip("Выше")
            .setDisabled(i === 0)
            .onClick(() => this.moveNote(i, -1)),
        )
        .addExtraButton((b) =>
          b
            .setIcon("arrow-down")
            .setTooltip("Ниже")
            .setDisabled(i === this.order.length - 1)
            .onClick(() => this.moveNote(i, 1)),
        );
    });

    new Setting(el)
      .setName("Имя файла")
      .setDesc("Создаётся новый файл. Если имя занято, добавляется номер; существующие файлы не перезаписываются.")
      .addText((t) =>
        t.setValue(this.fileName).onChange((v) => {
          this.fileName = v;
        }),
      );

    new Setting(el).setName("Формат").addDropdown((d) => {
      for (const [k, label] of Object.entries(FORMAT_LABELS)) d.addOption(k, label);
      d.setValue(this.format).onChange((v) => {
        this.format = v === "markdown" ? "markdown" : "fountain";
      });
    });

    const out = el.createDiv({ cls: "scenenotes-preview" });
    if (this.status) out.createEl("p", { text: this.status, cls: "scenenotes-status" });
    const plan = this.current?.plan;
    if (plan && plan.errors.length) {
      const ul = out.createEl("ul", { cls: "scenenotes-errors" });
      for (const e of plan.errors) ul.createEl("li", { text: e.path ? `${e.path}: ${e.message}` : e.message });
    }
    if (plan && plan.text !== null) out.createEl("pre", { text: plan.text, cls: "scenenotes-text" });

    new Setting(el)
      .addButton((b) => b.setButtonText("Сохранить как группу").setTooltip("Запомнить выбор и порядок под именем файла").onClick(() => void this.saveGroup()))
      .addButton((b) => b.setButtonText("Отмена").onClick(() => this.close()))
      .addButton((b) => b.setButtonText("Предпросмотр").onClick(() => void this.preview()))
      .addButton((b) =>
        b
          .setButtonText("Сохранить")
          .setCta()
          .setDisabled(!this.current || this.current.plan.text === null)
          .onClick(() => void this.save()),
      );
  }
}
