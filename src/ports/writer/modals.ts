/**
 * Dialogs for the "writer" port, after the Fountain plugin by Bjoern
 * Grundmann (MIT, https://github.com/bgrundmann/obsidian-fountain): the
 * three filtered-copy dialogs (characters' dialogue, scenes and sections,
 * kinds of elements), the to-do list, snippets and choosing a character.
 */

import { type App, MarkdownView, Modal, normalizePath, Notice, Setting, SuggestModal, type TFile } from "obsidian";
import { parseFountain, type ParsedScript } from "../../fountain/parser";
import { applyRemoval, countKinds, ELEMENT_KINDS, type ElementKind, type Removal, removeCharacters, removeKinds, removeUnits } from "./filter";
import { findTodos, type Todo } from "./notes";
import { scriptUnits, speakers } from "./scenes";
import type { Snippet } from "./snippets";
import { goTo, replaceText, type ScriptTarget } from "./target";
import { lineOffsets } from "./text";

// ------------------------------------------------------------ filtered copies

/** A free path beside `file` for its filtered copy: "Name (без АННЫ).md", then "… 2", and so on. */
function freeCopyPath(app: App, file: TFile, suffix: string): string {
  const folder = file.parent && !file.parent.isRoot() ? `${file.parent.path}/` : "";
  for (let n = 1; ; n++) {
    const name = `${file.basename} (${suffix}${n > 1 ? ` ${n}` : ""})`;
    const path = normalizePath(`${folder}${name}.${file.extension}`);
    if (!app.vault.getAbstractFileByPath(path)) return path;
  }
}

/** Makes the removal: in a new copy beside the file (the note around a block kept), or in the script itself. */
async function applyFilter(app: App, target: ScriptTarget, removal: Removal, copy: boolean): Promise<void> {
  const filtered = applyRemoval(target.text, removal);
  if (filtered === target.text) {
    new Notice("Нечего убирать.");
    return;
  }
  if (!copy) {
    replaceText(target, filtered);
    new Notice("Убрано из сценария (Ctrl+Z вернёт).");
    return;
  }
  let content = filtered;
  if (target.kind === "markdown") {
    const live = target.view instanceof MarkdownView ? target.view.editor.getValue() : await app.vault.cachedRead(target.file);
    const body = filtered.endsWith("\n") || filtered === "" ? filtered : `${filtered}\n`;
    content = live.slice(0, target.offset) + body + live.slice(target.offset + target.text.length);
  }
  const path = freeCopyPath(app, target.file, "отфильтровано");
  const file = await app.vault.create(path, content);
  await app.workspace.getLeaf("tab").openFile(file);
  new Notice(`Создана отфильтрованная копия: ${file.name}`);
}

abstract class FilterModal extends Modal {
  protected copy = true;
  protected script: ParsedScript;

  constructor(
    app: App,
    protected target: ScriptTarget,
    title: string,
  ) {
    super(app);
    this.script = parseFountain(target.text);
    this.setTitle(title);
  }

  protected abstract body(el: HTMLElement): void;
  protected abstract removal(): Removal;

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("writer-filter-modal");
    new Setting(contentEl)
      .setName("Создать отфильтрованную копию")
      .setDesc("Новый файл рядом с исходным; сам сценарий не меняется. Выключите, чтобы убрать прямо из сценария (отменяется Ctrl+Z).")
      .addToggle((t) => t.setValue(this.copy).onChange((v) => (this.copy = v)));
    contentEl.createEl("hr");
    this.body(contentEl.createDiv({ cls: "writer-filter-body" }));
    new Setting(contentEl)
      .addButton((b) => b.setButtonText("Отмена").onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText("Убрать выбранное")
          .setCta()
          .onClick(() => {
            const removal = this.removal();
            this.close();
            void applyFilter(this.app, this.target, removal, this.copy);
          }),
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** Takes out the dialogue of the characters you pick. */
export class RemoveCharactersModal extends FilterModal {
  private picked = new Set<string>();

  constructor(app: App, target: ScriptTarget) {
    super(app, target, "Убрать реплики персонажей");
  }

  protected body(el: HTMLElement): void {
    const names = speakers(this.script);
    if (names.length === 0) {
      el.createEl("p", { cls: "writer-muted", text: "В сценарии нет реплик." });
      return;
    }
    el.createEl("p", { cls: "writer-muted", text: "Чьи реплики убрать (имя, ремарки в скобках и текст):" });
    for (const name of names) {
      new Setting(el).setName(name).addToggle((t) => t.setValue(false).onChange((v) => (v ? this.picked.add(name) : this.picked.delete(name))));
    }
  }

  protected removal(): Removal {
    return removeCharacters(this.target.text, this.script, [...this.picked]);
  }
}

/** Takes out the scenes and sections you pick; a section goes with everything under it. */
export class RemoveStructureModal extends FilterModal {
  private picked = new Set<number>();

  constructor(app: App, target: ScriptTarget) {
    super(app, target, "Убрать сцены и разделы");
  }

  protected body(el: HTMLElement): void {
    const units = scriptUnits(this.script, lineOffsets(this.target.text).length);
    if (units.length === 0) {
      el.createEl("p", { cls: "writer-muted", text: "В сценарии нет сцен и разделов." });
      return;
    }
    el.createEl("p", { cls: "writer-muted", text: "Раздел убирается вместе со всем, что в нём." });
    const list = el.createDiv({ cls: "writer-tree" });
    let depth = 0;
    const boxes = new Map<number, HTMLInputElement>();
    for (const u of units) {
      if (u.kind === "section") depth = u.depth;
      const indent = u.kind === "section" ? u.depth - 1 : depth;
      const row = list.createEl("label", { cls: `writer-tree-row writer-tree-${u.kind}` });
      row.style.setProperty("--writer-indent", String(indent));
      const box = row.createEl("input", { type: "checkbox" });
      boxes.set(u.line, box);
      row.createSpan({ text: u.kind === "section" ? `${"#".repeat(u.depth)} ${u.title}` : u.title });
      box.addEventListener("change", () => {
        if (box.checked) this.picked.add(u.line);
        else this.picked.delete(u.line);
        // Ticking a section ticks what's under it.
        if (u.kind === "section") {
          for (const other of units) {
            if (other.line > u.line && other.line < u.treeEndLine) {
              const b = boxes.get(other.line);
              if (b) b.checked = box.checked;
              if (box.checked) this.picked.add(other.line);
              else this.picked.delete(other.line);
            }
          }
        }
      });
    }
  }

  protected removal(): Removal {
    return removeUnits(this.target.text, this.script, [...this.picked]);
  }
}

/** Takes out every element of the kinds you pick. */
export class RemoveKindsModal extends FilterModal {
  private picked = new Set<ElementKind>();

  constructor(app: App, target: ScriptTarget) {
    super(app, target, "Убрать типы элементов");
  }

  protected body(el: HTMLElement): void {
    const counts = countKinds(this.script);
    const present = ELEMENT_KINDS.filter((k) => (counts.get(k.id) ?? 0) > 0);
    if (present.length === 0) {
      el.createEl("p", { cls: "writer-muted", text: "В сценарии нет элементов." });
      return;
    }
    el.createEl("p", { cls: "writer-muted", text: "Что убрать из сценария:" });
    for (const k of present) {
      new Setting(el).setName(`${k.label} — ${counts.get(k.id)}`).addToggle((t) => t.setValue(false).onChange((v) => (v ? this.picked.add(k.id) : this.picked.delete(k.id))));
    }
  }

  protected removal(): Removal {
    return removeKinds(this.target.text, this.script, [...this.picked]);
  }
}

// ------------------------------------------------------------ pickers

/** The script's to-dos; picking one goes to it. */
export class TodoModal extends SuggestModal<Todo> {
  private todos: Todo[];

  constructor(
    app: App,
    private target: ScriptTarget,
  ) {
    super(app);
    this.todos = findTodos(target.text);
    this.setPlaceholder(this.todos.length ? `To-do в сценарии: ${this.todos.length}` : "В сценарии нет [[todo: …]]");
  }

  getSuggestions(query: string): Todo[] {
    const q = query.toLowerCase();
    return this.todos.filter((t) => t.text.toLowerCase().includes(q) || (t.scene ?? "").toLowerCase().includes(q));
  }

  renderSuggestion(todo: Todo, el: HTMLElement): void {
    el.createDiv({ cls: "writer-todo-text", text: todo.text || "(пусто)" });
    el.createDiv({ cls: "writer-todo-scene", text: `${todo.scene ?? "Начало"} · строка ${todo.line + 1}` });
  }

  onChooseSuggestion(todo: Todo): void {
    goTo(this.target, todo.from);
  }
}

/** The script's snippets; picking one inserts it at the cursor. */
export class SnippetModal extends SuggestModal<Snippet> {
  constructor(
    app: App,
    private snippets: Snippet[],
    private choose: (snippet: Snippet) => void,
  ) {
    super(app);
    this.setPlaceholder("Вставить сниппет");
  }

  getSuggestions(query: string): Snippet[] {
    const q = query.toLowerCase();
    return this.snippets.filter((s) => s.text.toLowerCase().includes(q));
  }

  renderSuggestion(snippet: Snippet, el: HTMLElement): void {
    el.createEl("pre", { cls: "writer-snippet-preview", text: snippet.text.split("\n").slice(0, 6).join("\n") });
  }

  onChooseSuggestion(snippet: Snippet): void {
    this.choose(snippet);
  }
}

/** Picks one of a list of names. */
export class NameModal extends SuggestModal<string> {
  constructor(
    app: App,
    private names: string[],
    placeholder: string,
    private choose: (name: string) => void,
  ) {
    super(app);
    this.setPlaceholder(placeholder);
  }

  getSuggestions(query: string): string[] {
    const q = query.toUpperCase();
    return this.names.filter((n) => n.includes(q));
  }

  renderSuggestion(name: string, el: HTMLElement): void {
    el.setText(name);
  }

  onChooseSuggestion(name: string): void {
    this.choose(name);
  }
}

