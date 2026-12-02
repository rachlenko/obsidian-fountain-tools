/*
 * Ported from "Scene Notes to Fountain" by Michael Lip
 * (https://github.com/theluckystrike/scene-notes-to-fountain), MIT License,
 * Copyright (c) 2026 Michael Lip.
 *
 * The NoteStore over Obsidian's vault API (no Node or system filesystem, so it works on mobile).
 */

import { type App, getFrontMatterInfo, normalizePath, parseYaml, TFile } from "obsidian";
import type { NoteStore, StoredNote } from "./exporter";

export function obsidianStore(app: App): NoteStore {
  return {
    markdownNotes(): StoredNote[] {
      return app.vault.getMarkdownFiles().map((f) => ({ path: f.path, basename: f.basename, folder: f.parent?.path ?? "/" }));
    },
    async read(path: string): Promise<string | null> {
      const file = app.vault.getAbstractFileByPath(path);
      return file instanceof TFile ? app.vault.read(file) : null;
    },
    exists(path: string): boolean {
      return app.vault.getAbstractFileByPath(normalizePath(path)) !== null;
    },
    async createFolder(path: string): Promise<void> {
      await app.vault.createFolder(normalizePath(path));
    },
    async create(path: string, text: string): Promise<string> {
      const file = await app.vault.create(normalizePath(path), text);
      return file.path;
    },
    splitFrontmatter(text: string) {
      const info = getFrontMatterInfo(text);
      let frontmatter: Record<string, unknown> | null = null;
      if (info.exists) {
        const parsed: unknown = parseYaml(info.frontmatter);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) frontmatter = parsed as Record<string, unknown>;
      }
      return { frontmatter, body: text.slice(info.contentStart) };
    },
  };
}
