/*
 * Ported from "Scene Notes to Fountain" by Michael Lip
 * (https://github.com/theluckystrike/scene-notes-to-fountain), MIT License,
 * Copyright (c) 2026 Michael Lip. Adapted for Fountain Tools: the original's
 * Pro features are free, with no payment, license or network code.
 *
 * Commands and settings for turning a folder of scene notes into a Fountain outline.
 */

import { ExtraButtonComponent, Notice, type Setting } from "obsidian";
import type { PortHost } from "../host";
import { SceneNotesExporter } from "./exporter";
import { FORMAT_LABELS, SceneNotesExportModal } from "./modal";
import { obsidianStore } from "./obsidianStore";
import { cleanFolder, DEFAULT_SETTINGS, normalizeSettings, type SceneNotesSettings } from "./outline";

export const NAME = "scenenotes";

export function register(host: PortHost): void {
  const { app, plugin } = host;
  const settings = host.portSettings<SceneNotesSettings>(NAME, { ...DEFAULT_SETTINGS, groups: [] });
  Object.assign(settings, normalizeSettings(settings));
  const exporter = new SceneNotesExporter(obsidianStore(app), () => settings, host.save);

  const openExport = () => {
    const folder = app.workspace.getActiveFile()?.parent?.path ?? "/";
    new SceneNotesExportModal(app, exporter, folder).open();
  };

  plugin.addCommand({ id: `${NAME}-export-outline`, name: "Экспорт заметок сцен в план Fountain", icon: "list-ordered", callback: openExport });
  plugin.addCommand({
    id: `${NAME}-export-groups`,
    name: "Экспорт сохранённых групп заметок в планы Fountain",
    icon: "files",
    callback: () => {
      if (!settings.groups.length) {
        new Notice("Нет сохранённых групп заметок. Сохраните группу в окне экспорта.");
        return;
      }
      void exporter.exportGroups().then((r) => {
        const tail = r.failed.length ? ` Не сохранены: ${r.failed.join("; ")}` : "";
        new Notice(`Сохранено групп: ${r.saved.length} из ${r.total}.${tail}`, r.failed.length ? 10000 : 5000);
      });
    },
  });

  const text =
    (key: "sluglineProperty" | "synopsisProperty" | "outputFolder" | "fileName", placeholder: string) =>
    (setting: Setting) => {
      setting.addText((c) =>
        c
          .setPlaceholder(placeholder)
          .setValue(settings[key])
          .onChange((v) => {
            const value = key === "outputFolder" ? cleanFolder(v) : v.trim() || DEFAULT_SETTINGS[key];
            settings[key] = value;
            void host.save();
          }),
      );
    };

  const renderGroups = (setting: Setting) => {
    const draw = () => {
      setting.descEl.empty();
      if (!settings.groups.length) {
        setting.descEl.setText("Пока нет. В окне экспорта нажмите «Сохранить как группу».");
        return;
      }
      setting.descEl.createSpan({ text: "Команда «Экспорт сохранённых групп…» сохраняет каждую группу в свой новый файл." });
      const list = setting.descEl.createDiv({ cls: "scenenotes-groups" });
      settings.groups.forEach((g, i) => {
        const row = list.createDiv({ cls: "scenenotes-group" });
        row.createSpan({ text: `${g.name} — ${g.paths.length} заметок из «${g.folder === "/" || !g.folder ? "корня хранилища" : g.folder}»` });
        new ExtraButtonComponent(row)
          .setIcon("trash")
          .setTooltip("Удалить группу")
          .onClick(() => void exporter.deleteGroup(i).then(draw));
      });
    };
    draw();
  };

  host.addSettingsSection({
    type: "group",
    heading: "Заметки сцен → план Fountain",
    items: [
      { name: "Свойство заголовка сцены", desc: `Текстовое свойство с заголовком сцены. По умолчанию «${DEFAULT_SETTINGS.sluglineProperty}»; без него — имя файла.`, render: text("sluglineProperty", DEFAULT_SETTINGS.sluglineProperty) },
      { name: "Свойство синопсиса", desc: `Текстовое свойство с синопсисом. По умолчанию «${DEFAULT_SETTINGS.synopsisProperty}»; без него — первый обычный абзац заметки.`, render: text("synopsisProperty", DEFAULT_SETTINGS.synopsisProperty) },
      { name: "Папка для результата", desc: "Пусто — рядом с заметками. Папка создаётся, если её нет.", render: text("outputFolder", "") },
      { name: "Имя файла по умолчанию", desc: `Без расширения. По умолчанию «${DEFAULT_SETTINGS.fileName}».`, render: text("fileName", DEFAULT_SETTINGS.fileName) },
      {
        name: "Формат результата",
        desc: "Файл .fountain, как в исходном плагине, или заметка Markdown с блоком ```fountain.",
        render: (setting: Setting) => {
          setting.addDropdown((d) => {
            for (const [k, label] of Object.entries(FORMAT_LABELS)) d.addOption(k, label);
            d.setValue(settings.outputFormat).onChange((v) => {
              settings.outputFormat = v === "markdown" ? "markdown" : "fountain";
              void host.save();
            });
          });
        },
      },
      { name: "Сохранённые группы заметок", render: renderGroups },
    ],
  });
}
