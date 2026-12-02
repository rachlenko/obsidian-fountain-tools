/**
 * Index cards, after the index card view of the Fountain plugin by Bjoern
 * Grundmann (MIT, https://github.com/bgrundmann/obsidian-fountain): a card
 * per scene with its synopsis (or its first words) and to-dos, grouped under
 * the sections. Click a card to go to the scene, a to-do to go to it, and
 * drag a card (or a section) to move it. Follows the script you last worked
 * in: a .fountain file, or the ```fountain block of a note.
 */

import { ItemView, MarkdownView, type View, type WorkspaceLeaf } from "obsidian";
import { FountainView } from "../../editor/FountainView";
import { type Card, indexCards, moveLines } from "./scenes";
import { goTo, replaceText, type ScriptTarget, targetOfView } from "./target";
import { lineOffsets } from "./text";

export const VIEW_TYPE_WRITER_CARDS = "writer-index-cards";

export class IndexCardsView extends ItemView {
  private source: View | null = null;
  /** For a note: where its block starts, to find the same block again. */
  private blockOffset: number | undefined;
  private unsubscribe: (() => void) | null = null;
  private timer: number | null = null;
  private dragged: Card | null = null;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_WRITER_CARDS;
  }

  getDisplayText(): string {
    return "Карточки сцен";
  }

  getIcon(): string {
    return "layout-grid";
  }

  async onOpen(): Promise<void> {
    this.contentEl.addClass("writer-cards-view");
    this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => this.follow(leaf?.view ?? null)));
    this.registerEvent(
      this.app.workspace.on("editor-change", (_editor, info) => {
        if (info instanceof MarkdownView && info === this.source) this.refreshSoon();
      }),
    );
    this.follow(this.app.workspace.getActiveViewOfType(FountainView) ?? this.app.workspace.getActiveViewOfType(MarkdownView));
  }

  async onClose(): Promise<void> {
    this.unsubscribe?.();
    if (this.timer !== null) window.clearTimeout(this.timer);
  }

  /** Shows the cards of the script in `view`, if it shows one. */
  follow(view: View | null): void {
    if (!view || view === this.source || view === this) return;
    const target = targetOfView(view);
    if (!target) return;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.source = view;
    this.blockOffset = target.kind === "markdown" ? target.offset : undefined;
    if (view instanceof FountainView) {
      this.unsubscribe = view.subscribe((change) => {
        if (change === "text") this.refreshSoon();
      });
    }
    this.render();
  }

  private target(): ScriptTarget | undefined {
    return this.source ? targetOfView(this.source, this.blockOffset) : undefined;
  }

  private refreshSoon(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.render();
    }, 400);
  }

  private render(): void {
    const el = this.contentEl;
    el.empty();
    const target = this.target();
    if (!target) {
      el.createEl("p", { cls: "writer-muted", text: "Откройте файл .fountain или заметку с блоком ```fountain." });
      return;
    }
    if (target.kind === "markdown") this.blockOffset = target.offset;
    const header = el.createDiv({ cls: "writer-cards-header" });
    header.createSpan({ cls: "writer-cards-file", text: target.file.basename });
    const cards = indexCards(target.text);
    if (cards.length === 0) {
      el.createEl("p", { cls: "writer-muted", text: "В сценарии нет сцен и разделов." });
      return;
    }
    let grid: HTMLElement | null = null;
    for (const card of cards) {
      if (card.kind === "section") {
        const h = el.createDiv({ cls: `writer-cards-section writer-cards-depth-${Math.min(card.depth, 4)}` });
        h.createSpan({ text: card.title || "(раздел)" });
        this.makeDraggable(h, card);
        this.makeDropTarget(h, card, "after-heading");
        h.addEventListener("click", () => this.go(card.from));
        for (const todo of card.todos) this.renderTodo(el, todo);
        grid = null;
        continue;
      }
      if (!grid) grid = el.createDiv({ cls: "writer-cards-grid" });
      const c = grid.createDiv({ cls: "writer-card" });
      const title = c.createDiv({ cls: "writer-card-title" });
      if (card.sceneNumber) title.createSpan({ cls: "writer-card-number", text: card.sceneNumber });
      title.createSpan({ text: card.title });
      if (card.synopses.length) for (const s of card.synopses) c.createDiv({ cls: "writer-card-synopsis", text: s });
      else if (card.preview) c.createDiv({ cls: "writer-card-preview", text: card.preview });
      for (const todo of card.todos) this.renderTodo(c, todo);
      c.addEventListener("click", () => this.go(card.from));
      this.makeDraggable(c, card);
      this.makeDropTarget(c, card, "before");
    }
    const end = el.createDiv({ cls: "writer-cards-end", text: "Перетащите сюда, чтобы перенести в конец" });
    this.makeDropTarget(end, null, "end");
  }

  private renderTodo(parent: HTMLElement, todo: { text: string; line: number }): void {
    const t = parent.createDiv({ cls: "writer-card-todo", text: `TODO: ${todo.text}` });
    t.addEventListener("click", (evt) => {
      evt.stopPropagation();
      const target = this.target();
      if (target) this.go(lineOffsets(target.text)[todo.line] ?? 0);
    });
  }

  private go(at: number): void {
    const target = this.target();
    if (target) goTo(target, at);
  }

  private makeDraggable(el: HTMLElement, card: Card): void {
    el.draggable = true;
    el.addEventListener("dragstart", (evt) => {
      this.dragged = card;
      evt.dataTransfer?.setData("text/plain", card.title);
      el.addClass("is-dragging");
    });
    el.addEventListener("dragend", () => {
      this.dragged = null;
      el.removeClass("is-dragging");
    });
  }

  private makeDropTarget(el: HTMLElement, card: Card | null, where: "before" | "after-heading" | "end"): void {
    el.addEventListener("dragover", (evt) => {
      if (!this.dragged) return;
      evt.preventDefault();
      el.addClass("is-drop-target");
    });
    el.addEventListener("dragleave", () => el.removeClass("is-drop-target"));
    el.addEventListener("drop", (evt) => {
      el.removeClass("is-drop-target");
      const dragged = this.dragged;
      this.dragged = null;
      if (!dragged) return;
      evt.preventDefault();
      const target = this.target();
      if (!target) return;
      // Find the dragged unit again in the current text, by its heading line.
      const now = indexCards(target.text);
      const moving = now.find((c) => c.line === dragged.line && c.title === dragged.title);
      if (!moving) return;
      const lineCount = lineOffsets(target.text).length;
      const endLine = moving.kind === "section" ? sectionEnd(now, moving, lineCount) : moving.endLine;
      const at = where === "end" ? lineCount : where === "after-heading" && card ? card.endLine : (card?.line ?? lineCount);
      replaceText(target, moveLines(target.text, moving.line, endLine, at));
    });
  }
}

/** The line after everything under a section card. */
function sectionEnd(cards: Card[], section: Card, lineCount: number): number {
  for (const c of cards) if (c.line > section.line && c.kind === "section" && c.depth <= section.depth) return c.line;
  return lineCount;
}
