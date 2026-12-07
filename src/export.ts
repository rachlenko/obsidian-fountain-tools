/**
 * Exporting a script from Obsidian: the export dialog (format; for a PDF,
 * style, watermark, notes, synopses and linked notes), laying out, and saving
 * the PDF beside the script. Other formats come from ports (see ports/host.ts).
 */

import { type App, FileView, Modal, normalizePath, Notice, Setting, TFile } from "obsidian";
import { type ParsedScript, parseFountain } from "./fountain/parser";
import type { ExportChoices, Library } from "./library";
import { appendableNotes, buildAppendix, notesToAppend } from "./linkedNotes";
import type { LayoutOptions } from "./pdf/layout";
import { buildPdf } from "./pdf/render";
import type { PlayStyle } from "./pdf/style";
import { findStyle } from "./pdf/styles";
import type { ExportFormat } from "./ports/host";

const PDF = "pdf";

class ExportModal extends Modal {
  private readonly choices: ExportChoices;
  private style: PlayStyle;

  constructor(
    app: App,
    private readonly fileName: string,
    /** Formats besides PDF. */
    private readonly formats: readonly ExportFormat[],
    private readonly styles: readonly PlayStyle[],
    initial: PlayStyle,
    remembered: ExportChoices,
    /** Explains where the style comes from, or why the script's own isn't used. */
    private readonly styleNote: string | undefined,
    /** The linked notes the PDF could append: "kept" for a frozen draft's own copy, or how many the script links to. */
    private readonly appendable: number | "kept",
    private readonly onExport: (style: PlayStyle, choices: ExportChoices) => void,
  ) {
    super(app);
    this.style = initial;
    const format = formats.some((f) => f.id === remembered.format) ? remembered.format : PDF;
    this.choices = { ...remembered, format, style: initial.id };
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("fountain-stage-export");

    const formatSetting = new Setting(contentEl).setName("Format");
    // The PDF's own settings, hidden while another format is chosen.
    const pdfEl = contentEl.createDiv();
    const showFormat = () => {
      const other = this.formats.find((f) => f.id === this.choices.format);
      this.setTitle(`Export ${this.fileName} to ${other ? other.name : "PDF"}`);
      formatSetting.setDesc(other ? other.description : "A paginated PDF in a house style, saved beside the script.");
      pdfEl.toggle(!other);
    };
    if (this.formats.length > 0) {
      formatSetting.addDropdown((dropdown) => {
        dropdown.addOption(PDF, "PDF");
        for (const format of this.formats) dropdown.addOption(format.id, format.name);
        dropdown.setValue(this.choices.format);
        dropdown.onChange((value) => {
          this.choices.format = value;
          showFormat();
        });
      });
    } else formatSetting.settingEl.hide();

    const styleSetting = new Setting(pdfEl).setName("Style");
    const describe = () => {
      styleSetting.descEl.empty();
      styleSetting.descEl.createDiv({ text: this.style.description });
      if (this.styleNote) styleSetting.descEl.createDiv({ text: this.styleNote, cls: "fountain-stage-export-note" });
    };
    styleSetting.addDropdown((dropdown) => {
      for (const [i, style] of this.styles.entries()) dropdown.addOption(String(i), style.name);
      dropdown.setValue(String(this.styles.indexOf(this.style)));
      dropdown.onChange((value) => {
        this.style = this.styles[Number(value)];
        this.choices.style = this.style.id;
        describe();
      });
    });
    describe();

    new Setting(pdfEl)
      .setName("Watermark")
      .setDesc("Printed faintly across every page, such as DRAFT. Leave it blank for none.")
      .addText((text) =>
        text
          .setPlaceholder("None")
          .setValue(this.choices.watermark)
          .onChange((value) => (this.choices.watermark = value)),
      );

    new Setting(pdfEl)
      .setName("Include notes")
      .setDesc("Print [[notes]] in grey, in square brackets, where they're written.")
      .addToggle((toggle) => toggle.setValue(this.choices.notes).onChange((value) => (this.choices.notes = value)));

    new Setting(pdfEl)
      .setName("Include synopses")
      .setDesc("Print = synopsis lines in grey, where they're written.")
      .addToggle((toggle) => toggle.setValue(this.choices.synopses).onChange((value) => (this.choices.synopses = value)));

    if (this.appendable !== 0) {
      const which =
        this.appendable === "kept"
          ? "the notes this draft links to (as they were when it was frozen)"
          : this.appendable === 1
            ? "the note the script links to"
            : `the ${this.appendable} notes the script links to`;
      new Setting(pdfEl)
        .setName("Append linked notes")
        .setDesc(`Add ${which} after the script, each under its title.`)
        .addToggle((toggle) => toggle.setValue(this.choices.appendix).onChange((value) => (this.choices.appendix = value)));
    }
    showFormat();

    new Setting(contentEl)
      .addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((button) =>
        button
          .setButtonText("Export")
          .setCta()
          .onClick(() => this.export()),
      );

    this.scope.register([], "Enter", (evt) => {
      if (evt.isComposing) return;
      evt.preventDefault();
      this.export();
      return false;
    });
  }

  private export(): void {
    this.close();
    this.onExport(this.style, { ...this.choices, watermark: this.choices.watermark.trim() });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/**
 * Opens the export dialog for a script, starting in the style its `Style:`
 * title-page key names, or else the one chosen last time. `formats` are
 * offered besides PDF, starting in the one chosen last time.
 */
export async function exportScript(
  app: App,
  library: Library,
  file: TFile,
  source: string,
  formats: readonly ExportFormat[],
  remembered: ExportChoices,
  remember: (choices: ExportChoices) => void,
): Promise<void> {
  const { styles, problems } = await library.loadStyles();
  if (problems.length > 0) {
    const files = problems.length === 1 ? `${problems[0].path} has problems` : `${problems.length} style files have problems`;
    new Notice(`${files}, so ${problems.length === 1 ? "it's" : "they're"} left out. See Fountain Tools's settings for details.`);
  }

  const script = parseFountain(source);
  const key = (script.titleValues.style ?? []).join(" ").trim();
  const named = key ? findStyle(styles, key) : undefined;
  const initial = named ?? findStyle(styles, remembered.style) ?? styles[0];
  const note = named
    ? "This script's Style key names this style."
    : key
      ? `This script's Style key names "${key}", but there's no style called that.`
      : undefined;

  const appendable = appendableNotes(app, file, source);
  new ExportModal(app, file.basename, formats, styles, initial, remembered, note, appendable, (style, choices) => {
    remember(choices);
    const other = formats.find((f) => f.id === choices.format);
    if (other) {
      other.run(file, source).catch((error: unknown) => {
        console.error(`[fountain-stage] ${other.name} export failed`, error);
        new Notice(`Couldn't export ${file.name}: ${error instanceof Error ? error.message : String(error)}`);
      });
      return;
    }
    const options = { watermark: choices.watermark, notes: choices.notes, synopses: choices.synopses };
    void (async () => {
      const appendix = choices.appendix && appendable !== 0 ? await buildAppendix(app, await notesToAppend(app, file, source)) : undefined;
      await writePdf(app, library, file, script, style, { ...options, appendix });
    })().catch((error: unknown) => {
      console.error("[fountain-stage] couldn't read the linked notes", error);
      new Notice(`Couldn't read the linked notes: ${error instanceof Error ? error.message : String(error)}`);
    });
  }).open();
}

/** Saves a PDF beside a script, as `name`.pdf, replacing one there, and shows it. */
export async function savePdf(app: App, script: TFile, name: string, bytes: Uint8Array, open = true): Promise<TFile> {
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const folder = script.parent && !script.parent.isRoot() ? `${script.parent.path}/` : "";
  const path = normalizePath(`${folder}${name}.pdf`);
  const existing = app.vault.getAbstractFileByPath(path);
  let pdf: TFile;
  if (existing instanceof TFile) {
    await app.vault.modifyBinary(existing, data);
    pdf = existing;
  } else if (existing) {
    throw new Error(`${path} is a folder`);
  } else {
    pdf = await app.vault.createBinary(path, data);
  }
  if (!open) return pdf;
  // Show the PDF: where it's already open, or in a new tab.
  const shown = app.workspace.getLeavesOfType("pdf").find((leaf) => leaf.view instanceof FileView && leaf.view.file?.path === path);
  if (shown) await app.workspace.revealLeaf(shown);
  else await app.workspace.getLeaf("tab").openFile(pdf);
  return pdf;
}

async function writePdf(app: App, library: Library, file: TFile, script: ParsedScript, style: PlayStyle, options: LayoutOptions): Promise<void> {
  try {
    const { choice, notice } = await library.fontsFor(style);
    if (notice) new Notice(notice);
    const { bytes, layout } = await buildPdf(script, style, choice, options);
    const pdf = await savePdf(app, file, file.basename, bytes);
    new Notice(`Exported ${pdf.name} (${style.name}, ${layout.pages.length} pages)`);
  } catch (error) {
    console.error("[fountain-stage] PDF export failed", error);
    new Notice(`Couldn't export ${file.name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
