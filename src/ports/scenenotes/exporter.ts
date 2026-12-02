/*
 * Ported from "Scene Notes to Fountain" by Michael Lip
 * (https://github.com/theluckystrike/scene-notes-to-fountain), MIT License,
 * Copyright (c) 2026 Michael Lip. Adapted for Fountain Tools: the original's
 * Pro features (property names, output folder, default file name, saved note
 * groups) are free here, with no licensing code.
 *
 * Reading notes, building the plan and saving it, over a small store interface
 * so it can be tested without Obsidian (obsidianStore.ts implements it).
 */

import {
  buildPlan,
  cleanFileName,
  errorText,
  extensionFor,
  freePath,
  MSG,
  naturalCompare,
  type Mapping,
  type NoteError,
  type NoteInput,
  type OutputFormat,
  outputContent,
  type Plan,
  type SceneNotesSettings,
  sourcesUnchanged,
  cleanFolder,
} from "./outline";

/** A Markdown note in the vault. */
export interface StoredNote {
  path: string;
  /** File name without extension. */
  basename: string;
  /** Folder path; "/" for the vault root. */
  folder: string;
}

/** The vault operations the exporter needs. */
export interface NoteStore {
  markdownNotes(): StoredNote[];
  /** The note text, or null when there is no note at the path. */
  read(path: string): Promise<string | null>;
  exists(path: string): boolean;
  createFolder(path: string): Promise<void>;
  /** Creates a new file; must never overwrite. Returns the created path. */
  create(path: string, text: string): Promise<string>;
  /** Splits a note into frontmatter and body; throws on invalid YAML. */
  splitFrontmatter(text: string): { frontmatter: Record<string, unknown> | null; body: string };
}

/** A plan and the exact note texts that it was built from. */
export interface SavePlan {
  plan: Plan;
  texts: Record<string, string>;
}

export type SaveResult = { status: "saved"; path: string } | { status: "stale" } | { status: "invalid"; errors: NoteError[] };

export interface GroupExportResult {
  saved: string[];
  failed: string[];
  total: number;
}

export class SceneNotesExporter {
  constructor(
    private readonly store: NoteStore,
    readonly settings: () => SceneNotesSettings,
    private readonly save: () => Promise<void>,
  ) {}

  mapping(): Mapping {
    const s = this.settings();
    return { slugline: s.sluglineProperty, synopsis: s.synopsisProperty };
  }

  defaultFileName(): string {
    return this.settings().fileName;
  }

  /** Folders that hold Markdown notes, in natural order. The vault root is "/". */
  folders(): string[] {
    const set = new Set<string>();
    for (const n of this.store.markdownNotes()) set.add(n.folder);
    return [...set].sort(naturalCompare);
  }

  /** Markdown notes directly in a folder (not in subfolders), in natural file-name order. */
  notesIn(folder: string): StoredNote[] {
    return this.store
      .markdownNotes()
      .filter((n) => n.folder === folder)
      .sort((a, b) => naturalCompare(a.basename, b.basename));
  }

  /** Reads the notes at paths. A missing note or bad frontmatter becomes an error. Nothing is written. */
  async readNotes(paths: string[]): Promise<{ inputs: NoteInput[]; texts: Record<string, string>; errors: NoteError[] }> {
    const inputs: NoteInput[] = [];
    const texts: Record<string, string> = {};
    const errors: NoteError[] = [];
    for (const path of paths) {
      const text = await this.store.read(path);
      if (text === null) {
        errors.push({ path, message: MSG.missing });
        continue;
      }
      texts[path] = text;
      let parts: { frontmatter: Record<string, unknown> | null; body: string };
      try {
        parts = this.store.splitFrontmatter(text);
      } catch {
        errors.push({ path, message: MSG.badYaml });
        continue;
      }
      const title = path.split("/").pop()!.replace(/\.md$/i, "");
      inputs.push({ path, title, frontmatter: parts.frontmatter, body: parts.body });
    }
    return { inputs, texts, errors };
  }

  /** Builds the preview plan for notes in this order. */
  async makePlan(paths: string[]): Promise<SavePlan> {
    const { inputs, texts, errors } = await this.readNotes(paths);
    const plan = buildPlan(inputs, this.mapping());
    if (errors.length) {
      const order = new Map(paths.map((p, i) => [p, i]));
      plan.errors = [...plan.errors, ...errors].sort((a, b) => (order.get(a.path) ?? -1) - (order.get(b.path) ?? -1));
      plan.text = null;
    }
    return { plan, texts };
  }

  /** Output folder: the one in settings, else the folder of the notes. "" is the vault root. */
  outputFolder(notesFolder: string): string {
    const f = this.settings().outputFolder || notesFolder;
    return f === "/" ? "" : cleanFolder(f);
  }

  /**
   * Writes the plan to a new file. Reads each source note again first; if one changed, it writes nothing
   * and returns "stale". It never writes to a source note or to an existing file.
   */
  async savePlan(sp: SavePlan, notesFolder: string, fileName: string, format: OutputFormat = this.settings().outputFormat): Promise<SaveResult> {
    if (sp.plan.text === null) return { status: "invalid", errors: sp.plan.errors };
    const now = await this.readNotes(Object.keys(sp.texts));
    if (now.errors.length || !sourcesUnchanged(sp.texts, now.texts)) return { status: "stale" };
    const folder = this.outputFolder(notesFolder);
    if (folder && !this.store.exists(folder)) await this.store.createFolder(folder);
    const path = freePath(folder, cleanFileName(fileName), (p) => this.store.exists(p), extensionFor(format));
    const created = await this.store.create(path, outputContent(sp.plan.text, format));
    return { status: "saved", path: created };
  }

  /** Saves the selection and its order as a named group. A group with the same name is replaced. */
  async saveGroup(name: string, folder: string, paths: string[]): Promise<void> {
    const s = this.settings();
    const clean = cleanFileName(name);
    s.groups = [...s.groups.filter((g) => g.name !== clean), { name: clean, folder, paths: [...paths] }];
    await this.save();
  }

  async deleteGroup(i: number): Promise<void> {
    const s = this.settings();
    s.groups = s.groups.filter((_, j) => j !== i);
    await this.save();
  }

  /** Exports each saved group to its own new file, named after the group. A failure doesn't stop the next group. */
  async exportGroups(): Promise<GroupExportResult> {
    const groups = this.settings().groups;
    const saved: string[] = [];
    const failed: string[] = [];
    for (const g of groups) {
      try {
        const sp = await this.makePlan(g.paths);
        const r = await this.savePlan(sp, g.folder, g.name);
        if (r.status === "saved") saved.push(r.path);
        else failed.push(`${g.name}: ${r.status === "invalid" ? (r.errors[0]?.message ?? "ошибка") : "заметка изменилась"}`);
      } catch (e) {
        failed.push(`${g.name}: ${errorText(e)}`);
      }
    }
    return { saved, failed, total: groups.length };
  }
}
