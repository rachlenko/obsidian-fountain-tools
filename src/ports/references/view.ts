/*
 * Ported from Fountain Reference Panel by Michael Lip
 * (https://github.com/theluckystrike/fountain-reference-panel), MIT License.
 * Copyright (c) Michael Lip. Adapted for Fountain Tools.
 *
 * The side panel: the references from scripts to the note you have open,
 * and, when you're in a script, the notes it links to.
 */

import { ItemView, Keymap, type PaneType, type TFile, type WorkspaceLeaf } from "obsidian";
import { incoming, outgoing, panelStatus, type ResolvedRef, type ScanResult } from "./scan";

export const VIEW_TYPE_REFERENCES = "fountain-tools-references";

/** What the panel needs from the port. */
export interface ReferencesController {
  scan: ScanResult | null;
  scannedAt: string;
  scanning: boolean;
  /** Whether the last scan used project folders. */
  scanFiltered: boolean;
  /** The scripts the last scan read. */
  isScript(file: TFile): boolean;
  refresh(): Promise<unknown>;
}

export class ReferencesView extends ItemView {
  /** The note whose references show. It stays while you're in a script, so opening a reference doesn't clear the list. */
  private note: string | null = null;
  private script: string | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly ctl: ReferencesController,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_REFERENCES;
  }

  getDisplayText(): string {
    return "Script references";
  }

  getIcon(): string {
    return "clapperboard";
  }

  async onOpen(): Promise<void> {
    this.registerEvent(this.app.workspace.on("file-open", () => this.render()));
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.render()));
    this.render();
  }

  async onClose(): Promise<void> {
    this.contentEl.empty();
  }

  /** Works out which note and script to show from the file you're in. */
  private follow(): void {
    const file = this.app.workspace.getActiveFile();
    const scan = this.ctl.scan;
    if (!file) {
      this.note = null;
      this.script = null;
      return;
    }
    const isScript = this.ctl.isScript(file);
    this.script = isScript ? file.path : null;
    if (file.extension === "md") {
      // A note that's a script, with nothing linking to it, keeps the note you came from.
      const keep = isScript && this.note !== null && scan !== null && incoming(scan, file.path).length === 0;
      if (!keep) this.note = file.path;
    } else if (!isScript) {
      this.note = file.path;
    }
    if (this.note !== null && !this.app.vault.getFileByPath(this.note)) this.note = null;
  }

  render(): void {
    this.follow();
    const el = this.contentEl;
    el.empty();
    el.addClass("fountain-tools-references");
    const scan = this.ctl.scan;
    const rows = scan && this.note !== null ? incoming(scan, this.note) : [];

    const bar = el.createDiv({ cls: "fountain-tools-references-bar" });
    bar.createDiv({ cls: "fountain-tools-references-note", text: this.note ? baseName(this.note) : "No note is open" });
    if (this.note) bar.setAttr("title", this.note);
    const refresh = bar.createEl("button", { text: this.ctl.scanning ? "Scanning…" : "Refresh", cls: "fountain-tools-references-refresh" });
    refresh.disabled = this.ctl.scanning;
    refresh.addEventListener("click", () => void this.ctl.refresh());

    el.createDiv({ cls: "fountain-tools-references-status", text: panelStatus(scan, this.note, rows, this.ctl.scanFiltered) });
    if (scan && this.ctl.scannedAt) el.createDiv({ cls: "fountain-tools-references-time", text: `Scripts scanned at ${this.ctl.scannedAt}.` });

    if (scan && scan.failures.length > 0) {
      const box = el.createDiv({ cls: "fountain-tools-references-failures" });
      box.createDiv({ text: "These scripts couldn't be read:" });
      const ul = box.createEl("ul");
      for (const f of scan.failures) ul.createEl("li", { text: `${f.path}: ${f.error}` });
    }

    const list = el.createDiv({ cls: "fountain-tools-references-list" });
    for (const r of rows) this.renderRow(list, r);

    if (scan && this.script !== null) this.renderOutgoing(el, scan, this.script);
  }

  private renderRow(list: HTMLElement, r: ResolvedRef): void {
    const row = list.createDiv({ cls: "fountain-tools-references-row" });
    const head = row.createDiv({ cls: "fountain-tools-references-row-head" });
    const link = head.createEl("a", { text: r.source, cls: "fountain-tools-references-source", href: "#" });
    link.addEventListener("click", (evt) => {
      evt.preventDefault();
      void this.openSource(r, Keymap.isModEvent(evt));
    });
    head.createSpan({ cls: "fountain-tools-references-line", text: `Line ${r.line + 1}` });
    row.createDiv({ cls: "fountain-tools-references-scene", text: r.scene !== "" ? r.scene : "Before the first scene heading" });
    if (r.before !== "") row.createDiv({ cls: "fountain-tools-references-before", text: r.before });
    row.createDiv({ cls: "fountain-tools-references-context", text: r.context });
  }

  private renderOutgoing(el: HTMLElement, scan: ScanResult, script: string): void {
    const targets = outgoing(scan, script);
    const box = el.createDiv({ cls: "fountain-tools-references-outgoing" });
    box.createDiv({ cls: "fountain-tools-references-heading", text: `Notes ${baseName(script)} links to` });
    if (targets.length === 0) {
      box.createDiv({ cls: "fountain-tools-references-status", text: "This script links to no notes. Write [[>Note]] in it to link one." });
      return;
    }
    for (const t of targets) {
      const row = box.createDiv({ cls: "fountain-tools-references-target" });
      const link = row.createEl("a", {
        text: t.dest ? baseName(t.dest) : t.target,
        cls: t.dest ? "fountain-tools-references-source" : "fountain-tools-references-source is-unresolved",
        href: "#",
      });
      link.setAttr("title", t.dest ?? "No note yet. Select to make it.");
      link.addEventListener("click", (evt) => {
        evt.preventDefault();
        void this.app.workspace.openLinkText(t.dest ?? t.target, script, Keymap.isModEvent(evt));
      });
      row.createSpan({ cls: "fountain-tools-references-line", text: t.count === 1 ? "1 reference" : `${t.count} references` });
    }
  }

  /** Opens the script at the reference's line. */
  private async openSource(r: ResolvedRef, pane: PaneType | boolean): Promise<void> {
    const file = this.app.vault.getFileByPath(r.source);
    if (!file) {
      await this.ctl.refresh();
      return;
    }
    await this.app.workspace.getLeaf(pane).openFile(file, { eState: { line: r.line } });
  }
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
}
