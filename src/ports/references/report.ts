/*
 * Ported from Fountain Reference Panel by Michael Lip
 * (https://github.com/theluckystrike/fountain-reference-panel), MIT License.
 * Copyright (c) Michael Lip. Adapted for Fountain Tools, free of any licence check.
 *
 * Picks the notes for the reference report.
 */

import { type App, Modal, Setting, type ToggleComponent } from "obsidian";

export class ReportModal extends Modal {
  private readonly picked = new Set<string>();

  constructor(
    app: App,
    private readonly notes: { path: string; count: number }[],
    private readonly onExport: (paths: string[]) => Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle("Export reference report");
    const { contentEl } = this;
    contentEl.addClass("fountain-tools-references-report");
    if (this.notes.length === 0) {
      contentEl.createEl("p", { text: "The last scan found no references to notes. Refresh the references panel, then try again." });
      return;
    }
    contentEl.createEl("p", { text: "Select the notes for the report. It's written as a new note in the folder for new notes." });
    const toggles: ToggleComponent[] = [];
    new Setting(contentEl).setName("All notes").addToggle((t) =>
      t.setValue(false).onChange((v) => {
        for (const other of toggles) other.setValue(v);
      }),
    );
    for (const n of this.notes) {
      new Setting(contentEl)
        .setName(n.path)
        .setDesc(n.count === 1 ? "1 reference" : `${n.count} references`)
        .addToggle((t) => {
          toggles.push(t);
          t.setValue(false).onChange((v) => {
            if (v) this.picked.add(n.path);
            else this.picked.delete(n.path);
          });
        });
    }
    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Export")
        .setCta()
        .onClick(async () => {
          if (this.picked.size === 0) return;
          await this.onExport(this.notes.map((n) => n.path).filter((p) => this.picked.has(p)));
          this.close();
        }),
    );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
