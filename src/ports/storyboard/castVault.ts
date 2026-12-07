/**
 * The cast in the vault: reads cast notes from the cast folder (cast.ts),
 * keeps them until one changes, makes new ones, and writes the JSON that
 * studio.py's `cast` draws character sheets from.
 */

import { type App, FileSystemAdapter, Modal, normalizePath, Notice, Setting, TFile } from "obsidian";
import { newCastNote, readCastNote } from "./cast";
import { type BoardCharacter, boardCharacter, castVariants, type CastMember } from "./storyboard";

export class CastLibrary {
  private cached: { members: CastMember[]; problems: string[] } | null = null;

  constructor(
    private readonly app: App,
    private readonly folder: () => string,
  ) {}

  /** Forgets what was read, after a change in the vault. */
  invalidate(): void {
    this.cached = null;
  }

  /** Whether a file is a note in the cast folder. */
  isCastNote(file: TFile): boolean {
    const folder = this.folder();
    return file.extension === "md" && !!folder && file.path.startsWith(`${folder}/`);
  }

  /** Where a vault file is on disk, or its vault path where there's no disk (mobile). */
  private fullPath(path: string): string {
    const adapter = this.app.vault.adapter;
    return adapter instanceof FileSystemAdapter ? adapter.getFullPath(path) : path;
  }

  private read(): { members: CastMember[]; problems: string[] } {
    if (this.cached) return this.cached;
    const members: CastMember[] = [];
    const problems: string[] = [];
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (!this.isCastNote(file)) continue;
      const properties = this.app.metadataCache.getFileCache(file)?.frontmatter;
      const sheet = this.fullPath(normalizePath(`${file.parent?.path ?? ""}/${file.basename}.png`));
      const { member, problem } = readCastNote(properties, file.basename, sheet);
      if (member) members.push(member);
      else if (problem) problems.push(problem);
    }
    this.cached = { members, problems };
    return this.cached;
  }

  members(): CastMember[] {
    return this.read().members;
  }

  /** The cast member a cast note describes. */
  memberOf(file: TFile): CastMember | undefined {
    const sheet = this.fullPath(normalizePath(`${file.parent?.path ?? ""}/${file.basename}.png`));
    return this.members().find((m) => m.sheet === sheet);
  }

  /** Asks for a name, then makes and opens a cast note for them. */
  newCharacter(): void {
    new NameModal(this.app, async (name) => {
      const folder = this.folder() || "Cast";
      const path = normalizePath(`${folder}/${name.replace(/[\\/:*?"<>|#^[\]]+/g, " ").trim()}.md`);
      try {
        if (!this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
        const existing = this.app.vault.getAbstractFileByPath(path);
        const file = existing instanceof TFile ? existing : await this.app.vault.create(path, newCastNote(name));
        await this.app.workspace.getLeaf(true).openFile(file);
        if (existing) new Notice(`${name} already has a cast note.`);
      } catch (error) {
        new Notice(`Couldn't create the cast note: ${error instanceof Error ? error.message : String(error)}`, 10000);
      }
    }).open();
  }
}

/** What studio.py cast draws for one cast member: their sheet and one for each other outfit, hairstyle and makeup. */
export function sheetsBoard(member: CastMember): { title: string; characters: Record<string, BoardCharacter>; shots: [] } {
  const variants = castVariants(member);
  return { title: member.name, characters: { [member.name]: { ...boardCharacter(member), ...(variants.length ? { variants } : {}) } }, shots: [] };
}

class NameModal extends Modal {
  private name = "";

  constructor(
    app: App,
    private readonly done: (name: string) => Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle("New cast character");
    this.contentEl.createEl("p", { text: "A cast note keeps a character's look, outfits, hairstyles and makeup, and their character sheet, for every storyboard." });
    new Setting(this.contentEl).setName("Name, as in the script").addText((text) => {
      text.setPlaceholder("ANNA").onChange((value) => (this.name = value));
      text.inputEl.addEventListener("keydown", (evt) => {
        if (evt.key === "Enter") {
          evt.preventDefault();
          this.submit();
        }
      });
      window.setTimeout(() => text.inputEl.focus(), 0);
    });
    new Setting(this.contentEl).addButton((button) => button.setButtonText("Create").setCta().onClick(() => this.submit()));
  }

  private submit(): void {
    const name = this.name.replace(/\s+/g, " ").trim();
    if (!name) {
      new Notice("Give the character a name.");
      return;
    }
    this.close();
    void this.done(name);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
