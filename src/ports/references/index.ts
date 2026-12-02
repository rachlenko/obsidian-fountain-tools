/*
 * Ported from Fountain Reference Panel by Michael Lip
 * (https://github.com/theluckystrike/fountain-reference-panel), MIT License.
 * Copyright (c) Michael Lip. Adapted for Fountain Tools: scripts are .fountain
 * files and Markdown notes with a ```fountain block; the original's Pro
 * features (project folders, the reference report) are free here, with no
 * licence, payment or network code.
 */

import { normalizePath, Notice, type TAbstractFile, TFile, type WorkspaceLeaf } from "obsidian";
import { FOUNTAIN_EXTENSION, isInFolder } from "../../files";
import { extractFountain } from "../../tools/source";
import type { PortHost } from "../host";
import { ReportModal } from "./report";
import { fileStamp, inFolders, parseFolders, referencedNotes, reportMarkdown, scanScripts, type ScanResult, type ScriptInput } from "./scan";
import { type ReferencesController, ReferencesView, VIEW_TYPE_REFERENCES } from "./view";

const NAME = "references";

interface ReferencesSettings {
  /** Project folders to scan, one per line. Empty: the whole vault. */
  folders: string;
  /** Leave out frozen drafts, which repeat the working script's references. */
  skipDrafts: boolean;
  /** Scan again soon after a script or note changes, while the panel is open. */
  autoRefresh: boolean;
}

const DEFAULTS: ReferencesSettings = { folders: "", skipDrafts: true, autoRefresh: true };

/** How long after the last change in the vault the panel scans again. */
const AUTO_REFRESH_DELAY_MS = 2000;

class References implements ReferencesController {
  scan: ScanResult | null = null;
  scannedAt = "";
  scanning = false;
  scanFiltered = false;
  private scripts = new Set<string>();
  private pending: Promise<ScanResult> | null = null;
  private timer: number | null = null;

  constructor(
    private readonly host: PortHost,
    private readonly settings: ReferencesSettings,
  ) {}

  private get app() {
    return this.host.app;
  }

  isScript(file: TFile): boolean {
    return file.extension === FOUNTAIN_EXTENSION || this.scripts.has(file.path);
  }

  views(): ReferencesView[] {
    return this.app.workspace
      .getLeavesOfType(VIEW_TYPE_REFERENCES)
      .map((l) => l.view)
      .filter((v): v is ReferencesView => v instanceof ReferencesView);
  }

  renderViews(): void {
    for (const v of this.views()) v.render();
  }

  /** Opens the panel in the right sidebar, or shows it. The first open scans. */
  async openPanel(): Promise<void> {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(VIEW_TYPE_REFERENCES)[0] ?? null;
    if (!leaf) {
      leaf = workspace.getRightLeaf(false);
      if (!leaf) return;
      await leaf.setViewState({ type: VIEW_TYPE_REFERENCES, active: true });
    }
    await workspace.revealLeaf(leaf);
    if (this.scan === null) await this.refresh();
  }

  /** Reads the scripts again and rebuilds the lists. A refresh during a scan waits for that scan. */
  refresh(): Promise<ScanResult> {
    this.pending ??= this.runScan().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  /** Scans again soon, if the panel is open and has scanned before. */
  refreshSoon(): void {
    if (!this.settings.autoRefresh || this.scan === null || this.views().length === 0) return;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      void this.refresh();
    }, AUTO_REFRESH_DELAY_MS);
  }

  cancel(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }

  /** Whether a file could hold a script for the scan: in the project folders, and not a frozen draft. */
  private inScope(file: TFile, folders: string[]): boolean {
    if (!inFolders(file.path, folders)) return false;
    return !(this.settings.skipDrafts && isInFolder(file.path, this.host.settings().draftsFolder));
  }

  /** Whether a Markdown note may have a code block, by Obsidian's cache (read anyway if it isn't cached). */
  private mayHaveCode(file: TFile): boolean {
    const sections = this.app.metadataCache.getFileCache(file)?.sections;
    return sections === undefined || sections.some((s) => s.type === "code");
  }

  private async runScan(): Promise<ScanResult> {
    this.scanning = true;
    this.renderViews();
    try {
      const { vault, metadataCache } = this.app;
      const folders = parseFolders(this.settings.folders);
      const inputs: ScriptInput[] = [];
      const scripts = new Set<string>();
      for (const file of vault.getFiles()) {
        const isFountain = file.extension === FOUNTAIN_EXTENSION;
        if (!(isFountain || file.extension === "md") || !this.inScope(file, folders)) continue;
        if (!isFountain && !this.mayHaveCode(file)) continue;
        try {
          const text = await vault.cachedRead(file);
          if (!isFountain && extractFountain(text, false) === null) continue;
          inputs.push({ path: file.path, text });
        } catch (e) {
          inputs.push({ path: file.path, error: e instanceof Error ? e.message : String(e) });
        }
        scripts.add(file.path);
      }
      this.scan = scanScripts(inputs, (linkpath, sourcePath) => metadataCache.getFirstLinkpathDest(linkpath, sourcePath)?.path ?? null);
      this.scripts = scripts;
      this.scannedAt = fileStamp(new Date());
      this.scanFiltered = folders.length > 0;
      return this.scan;
    } finally {
      this.scanning = false;
      this.renderViews();
    }
  }

  async openReport(): Promise<void> {
    if (this.scan === null) await this.refresh();
    new ReportModal(this.app, referencedNotes(this.scan!), async (paths) => {
      await this.exportReport(paths);
    }).open();
  }

  /** Writes the report for the notes as a new note in the folder for new notes, and opens it. */
  async exportReport(paths: string[]): Promise<TFile | null> {
    const scan = this.scan ?? (await this.refresh());
    const { vault, fileManager, workspace } = this.app;
    const stamp = fileStamp(new Date());
    const folder = fileManager.getNewFileParent(workspace.getActiveFile()?.path ?? "");
    const base = normalizePath(`${folder.isRoot() ? "" : `${folder.path}/`}Fountain reference report ${stamp}`);
    let path = `${base}.md`;
    for (let n = 2; vault.getAbstractFileByPath(path) && n < 1000; n++) path = `${base} ${n}.md`;
    try {
      const file = await vault.create(path, reportMarkdown(paths, scan, this.scannedAt || stamp));
      new Notice(`Exported the references to ${paths.length === 1 ? "1 note" : `${paths.length} notes`} to ${file.path}.`);
      await workspace.getLeaf(true).openFile(file);
      return file;
    } catch (e) {
      new Notice(`Couldn't export the report: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  }
}

export function register(host: PortHost): void {
  const { plugin, app } = host;
  const settings = host.portSettings<ReferencesSettings>(NAME, DEFAULTS);
  const refs = new References(host, settings);

  plugin.registerView(VIEW_TYPE_REFERENCES, (leaf) => new ReferencesView(leaf, refs));
  plugin.addRibbonIcon("clapperboard", "Open references panel", () => void refs.openPanel());
  plugin.addCommand({ id: `${NAME}-open-panel`, name: "Open references panel", icon: "clapperboard", callback: () => void refs.openPanel() });
  plugin.addCommand({ id: `${NAME}-refresh`, name: "Refresh references", icon: "refresh-cw", callback: () => void refs.refresh() });
  plugin.addCommand({ id: `${NAME}-export-report`, name: "Export reference report", icon: "file-output", callback: () => void refs.openReport() });

  // Scan again after scripts and notes change; a renamed or new note changes where links go.
  const changed = (file: TAbstractFile) => {
    if (file instanceof TFile && (file.extension === FOUNTAIN_EXTENSION || file.extension === "md")) refs.refreshSoon();
  };
  app.workspace.onLayoutReady(() => {
    plugin.registerEvent(app.vault.on("modify", changed));
    plugin.registerEvent(app.vault.on("create", changed));
    plugin.registerEvent(app.vault.on("delete", changed));
    plugin.registerEvent(app.vault.on("rename", changed));
  });
  plugin.register(() => refs.cancel());

  host.addSettingsSection({
    type: "group",
    heading: "Script references",
    items: [
      {
        name: "Project folders",
        desc: "Scan only the scripts in these folders and their subfolders, one folder per line. Leave empty to scan the whole vault.",
        render: (setting) => {
          setting.addTextArea((text) => {
            text.setPlaceholder("Plays/Avalanche").setValue(settings.folders);
            text.inputEl.rows = 3;
            text.onChange(async (value) => {
              settings.folders = value;
              await host.save();
            });
          });
        },
      },
      {
        name: "Skip frozen drafts",
        desc: "Leave out the scripts in the drafts folder, which repeat the working script's references.",
        render: (setting) => {
          setting.addToggle((t) =>
            t.setValue(settings.skipDrafts).onChange(async (value) => {
              settings.skipDrafts = value;
              await host.save();
            }),
          );
        },
      },
      {
        name: "Refresh automatically",
        desc: "Scan again a moment after a script or note changes, while the references panel is open. Off: scan only with Refresh.",
        render: (setting) => {
          setting.addToggle((t) =>
            t.setValue(settings.autoRefresh).onChange(async (value) => {
              settings.autoRefresh = value;
              await host.save();
            }),
          );
        },
      },
    ],
  });
}
