/*
 * Ported from "Scene Notes to Fountain" by Michael Lip
 * (https://github.com/theluckystrike/scene-notes-to-fountain), MIT License,
 * Copyright (c) 2026 Michael Lip. Adapted for Fountain Tools: Russian messages,
 * no Pro licensing (all features free), optional Markdown-note output.
 *
 * Pure outline logic: notes in, Fountain outline out. No Obsidian import, so
 * vitest runs it directly.
 */

/** Property names that hold the scene heading and the synopsis. */
export interface Mapping {
  slugline: string;
  synopsis: string;
}

export const DEFAULT_MAPPING: Mapping = { slugline: "slugline", synopsis: "synopsis" };

/** One selected note, as read from the vault. */
export interface NoteInput {
  path: string;
  /** File name without the extension. */
  title: string;
  /** Parsed frontmatter, or null when the note has none. */
  frontmatter: Record<string, unknown> | null;
  /** Note text after the frontmatter block. */
  body: string;
}

export interface Scene {
  path: string;
  heading: string;
  synopsis: string[];
  headingFrom: "property" | "title";
  synopsisFrom: "property" | "paragraph" | "none";
}

export interface NoteError {
  path: string;
  message: string;
}

export interface Plan {
  /** Fountain text, or null when a note has an error. */
  text: string | null;
  scenes: Scene[];
  errors: NoteError[];
}

/** Where the outline goes: a `.fountain` file, or a Markdown note holding a ```fountain block. */
export type OutputFormat = "fountain" | "markdown";

/** User-visible messages (Russian). Kept in one place so tests and UI agree. */
export const MSG = {
  noNotes: "Выберите хотя бы одну заметку.",
  missing: "Заметки больше нет в хранилище.",
  badYaml: "Свойства заметки — некорректный YAML.",
  notText: (prop: string, kind: string) => `Свойство «${prop}» — ${kind}, а должно быть текстом.`,
  unsupported: (problem: string, where: string) => `Недопустимый текст: ${problem} (${where}).`,
  fromProperty: (prop: string) => `свойство «${prop}»`,
  fromFileName: "имя файла",
  fromParagraph: "первый абзац",
  headingLineBreak: "в заголовке сцены есть перенос строки",
  headingDelimiter: (d: string) => `в заголовке сцены есть разделитель Fountain ${d}`,
  headingStart: "заголовок сцены должен начинаться с буквы или цифры",
  headingNumber: "заголовок сцены заканчивается на #...#, а Fountain читает это как номер сцены",
  synopsisDelimiter: (d: string) => `в синопсисе есть разделитель Fountain ${d}`,
};

/** Text that Fountain reads as a note ([[ ]]) or as boneyard (/* *\/). Such text would be hidden in the output. */
const HIDDEN_SYNTAX = ["[[", "]]", "/*", "*/"];

/** The first hidden-syntax delimiter in text, or null. */
export function hiddenSyntax(text: string): string | null {
  for (const d of HIDDEN_SYNTAX) if (text.includes(d)) return d;
  return null;
}

/** Problem with a scene heading text, or null when Fountain keeps it as written. */
export function headingProblem(text: string): string | null {
  if (/[\r\n]/.test(text)) return MSG.headingLineBreak;
  const d = hiddenSyntax(text);
  if (d) return MSG.headingDelimiter(d);
  // A forced heading is "." and then a letter or a digit (any script, Cyrillic included).
  if (!/^[\p{L}\p{N}]/u.test(text)) return MSG.headingStart;
  // "#1A#" at the end of a heading is a scene number in Fountain, not heading text.
  if (/#[^#\s]*#\s*$/.test(text)) return MSG.headingNumber;
  return null;
}

/** Problem with one synopsis line, or null. */
export function synopsisProblem(line: string): string | null {
  const d = hiddenSyntax(line);
  return d ? MSG.synopsisDelimiter(d) : null;
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const BLOCK_START = /^\s{0,3}(#{1,6}(\s|$)|[-*+]\s|\d{1,9}[.)]\s|>|\||<!--|%%|[-*_](\s*[-*_]){2,}\s*$|\$\$)/;
const SETEXT = /^\s{0,3}(=+|-+)\s*$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/;
// CommonMark HTML blocks: block-level tag names, <script>, <!...> and <?...> start a block anywhere.
const HTML_BLOCK =
  /^\s{0,3}<(?:\/?(?:address|article|aside|blockquote|body|center|details|dialog|dd|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|head|header|hr|html|iframe|li|main|nav|ol|p|pre|script|section|style|summary|table|tbody|td|textarea|tfoot|th|thead|tr|ul)(?:[\s/>]|$)|!|\?)/i;
// Any other tag starts a block only when it is alone on the line. Inline HTML such as <b>text</b> stays in the paragraph.
const HTML_TAG_LINE = /^\s{0,3}(?:<[A-Za-z][\w-]*(?:\s[^<>]*)?\/?>|<\/[A-Za-z][\w-]*\s*>)\s*$/;

/**
 * The first plain paragraph of a note body, as one line. Skips frontmatter, headings, list items, fenced code,
 * block quotes, tables, HTML and Obsidian comments, math blocks and thematic breaks. Returns "" when there is none.
 */
export function firstPlainParagraph(body: string): string {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  let i = 0;
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) i = end + 1;
  }
  let fence: string | null = null;
  let blockEnd: string | null = null;
  let html = false;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (blockEnd) {
      if (line.includes(blockEnd)) blockEnd = null;
      continue;
    }
    if (html) {
      if (!line.trim()) html = false;
      continue;
    }
    const f = FENCE.exec(line);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && line.trim() === f[1]) fence = null;
      continue;
    }
    if (f) {
      fence = f[1];
      continue;
    }
    const trimmed = line.trimStart();
    const delimiter = trimmed.startsWith("<!--") ? ["<!--", "-->"] : trimmed.startsWith("%%") ? ["%%", "%%"] : trimmed.startsWith("$$") ? ["$$", "$$"] : null;
    if (delimiter) {
      if (!trimmed.slice(delimiter[0].length).includes(delimiter[1])) blockEnd = delimiter[1];
      continue;
    }
    if (HTML_BLOCK.test(line) || HTML_TAG_LINE.test(line)) {
      html = true;
      continue;
    }
    if (line.includes("|") && TABLE_SEPARATOR.test(lines[i + 1] ?? "")) {
      i++;
      while (i + 1 < lines.length && lines[i + 1].includes("|") && lines[i + 1].trim()) i++;
      continue;
    }
    if (line.trim() && SETEXT.test(lines[i + 1] ?? "")) {
      i++;
      continue;
    }
    if (!line.trim() || BLOCK_START.test(line) || /^(\t| {4})/.test(line)) continue;
    const parts: string[] = [];
    for (; i < lines.length; i++) {
      const l = lines[i];
      if (!l.trim() || BLOCK_START.test(l) || FENCE.test(l) || HTML_BLOCK.test(l)) break;
      parts.push(l.trim());
    }
    return parts.join(" ");
  }
  return "";
}

function typeName(v: unknown): string {
  if (Array.isArray(v)) return "список";
  if (v === null) return "пусто";
  if (typeof v === "object") return "объект";
  if (typeof v === "number" || typeof v === "bigint") return "число";
  if (typeof v === "boolean") return "логическое значение";
  return typeof v;
}

/** Reads one note into a scene, or gives the reason why it cannot be a scene. */
export function noteToScene(note: NoteInput, mapping: Mapping = DEFAULT_MAPPING): Scene | NoteError {
  const fm = note.frontmatter ?? {};
  const err = (message: string): NoteError => ({ path: note.path, message });
  const own = (k: string) => (Object.prototype.hasOwnProperty.call(fm, k) ? fm[k] : undefined);
  const rawHeading = own(mapping.slugline);
  const rawSynopsis = own(mapping.synopsis);
  if (rawHeading !== undefined && rawHeading !== null && typeof rawHeading !== "string") return err(MSG.notText(mapping.slugline, typeName(rawHeading)));
  if (rawSynopsis !== undefined && rawSynopsis !== null && typeof rawSynopsis !== "string") return err(MSG.notText(mapping.synopsis, typeName(rawSynopsis)));

  const fromProp = typeof rawHeading === "string" && rawHeading.trim() !== "";
  const heading = fromProp ? (rawHeading as string).trim() : note.title;
  const hp = headingProblem(heading);
  if (hp) return err(MSG.unsupported(hp, fromProp ? MSG.fromProperty(mapping.slugline) : MSG.fromFileName));

  let synopsis: string[];
  let synopsisFrom: Scene["synopsisFrom"];
  if (typeof rawSynopsis === "string" && rawSynopsis.trim() !== "") {
    synopsis = rawSynopsis
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l !== "");
    synopsisFrom = "property";
  } else {
    const p = firstPlainParagraph(note.body);
    synopsis = p ? [p] : [];
    synopsisFrom = p ? "paragraph" : "none";
  }
  for (const line of synopsis) {
    const sp = synopsisProblem(line);
    if (sp) return err(MSG.unsupported(sp, synopsisFrom === "property" ? MSG.fromProperty(mapping.synopsis) : MSG.fromParagraph));
  }
  return { path: note.path, heading, synopsis, headingFrom: fromProp ? "property" : "title", synopsisFrom };
}

/** Fountain text for scenes in their order: a forced heading, a blank line, and one "= " line for each synopsis line. */
export function toFountain(scenes: Pick<Scene, "heading" | "synopsis">[]): string {
  return scenes.map((s) => [`.${s.heading}`, ...(s.synopsis.length ? ["", ...s.synopsis.map((l) => `= ${l}`)] : [])].join("\n")).join("\n\n") + "\n";
}

/** Builds the export plan for notes in their selected order. Any error gives a plan with no text. */
export function buildPlan(notes: NoteInput[], mapping: Mapping = DEFAULT_MAPPING): Plan {
  const scenes: Scene[] = [];
  const errors: NoteError[] = [];
  if (notes.length === 0) return { text: null, scenes, errors: [{ path: "", message: MSG.noNotes }] };
  for (const n of notes) {
    const r = noteToScene(n, mapping);
    if ("message" in r) errors.push(r);
    else scenes.push(r);
  }
  return { text: errors.length ? null : toFountain(scenes), scenes, errors };
}

/** Moves item i one place up (-1) or down (+1). Returns a new array; an out-of-range move returns a copy. */
export function move<T>(items: readonly T[], i: number, dir: -1 | 1): T[] {
  const out = [...items];
  const j = i + dir;
  if (i < 0 || i >= out.length || j < 0 || j >= out.length) return out;
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

export const DEFAULT_FILE_NAME = "План";

/**
 * A file name without characters that Obsidian or the file system refuse, and without a `.fountain`/`.md`
 * extension. Letters of any script (Cyrillic included) are kept. Empty input gives the fallback.
 */
export function cleanFileName(name: string, fallback = DEFAULT_FILE_NAME): string {
  const s = name
    .replace(/\.(fountain|md)$/i, "")
    .replace(/[\\/:*?"<>|#^[\]\r\n]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .trim();
  return s || fallback;
}

/** The file extension for an output format. */
export function extensionFor(format: OutputFormat): string {
  return format === "markdown" ? "md" : "fountain";
}

/** "<folder>/<name>.<ext>", or "<name> 2.<ext>" and up when that path exists. */
export function freePath(folder: string, name: string, exists: (path: string) => boolean, ext = "fountain"): string {
  const dir = folder && folder !== "/" ? `${folder.replace(/\/+$/, "")}/` : "";
  const base = `${dir}${cleanFileName(name)}`;
  let path = `${base}.${ext}`;
  for (let n = 2; exists(path); n++) path = `${base} ${n}.${ext}`;
  return path;
}

/** The file content for an outline: the Fountain text as is, or a Markdown note with a ```fountain block. */
export function outputContent(fountain: string, format: OutputFormat): string {
  if (format !== "markdown") return fountain;
  const body = fountain.endsWith("\n") ? fountain : `${fountain}\n`;
  return "```fountain\n" + body + "```\n";
}

/** True when each source text is the same as when the plan was built. */
export function sourcesUnchanged(planned: Record<string, string>, now: Record<string, string>): boolean {
  const keys = Object.keys(planned);
  return keys.length === Object.keys(now).length && keys.every((k) => now[k] === planned[k]);
}

/** The message of an error from the vault, for the window or a notice. */
export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Natural, locale-aware order ("2" before "10"; Cyrillic sorts as Cyrillic). */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true });
}

/** An output-folder value as a vault path: no leading/trailing or doubled slashes, "" for the root. */
export function cleanFolder(folder: string): string {
  return folder.trim().replace(/\\/g, "/").replace(/\/{2,}/g, "/").replace(/^\/+|\/+$/g, "");
}

// --- Settings ------------------------------------------------------------------

/** A saved selection: notes of one folder in a set order. */
export interface NoteGroup {
  name: string;
  folder: string;
  paths: string[];
}

export interface SceneNotesSettings {
  /** Property for the scene heading. */
  sluglineProperty: string;
  /** Property for the synopsis. */
  synopsisProperty: string;
  /** Output folder; empty = the folder of the notes. */
  outputFolder: string;
  /** Default output file name, without extension. */
  fileName: string;
  /** `.fountain` file (as the original plugin) or a Markdown note with a ```fountain block. */
  outputFormat: OutputFormat;
  groups: NoteGroup[];
}

export const DEFAULT_SETTINGS: SceneNotesSettings = {
  sluglineProperty: DEFAULT_MAPPING.slugline,
  synopsisProperty: DEFAULT_MAPPING.synopsis,
  outputFolder: "",
  fileName: DEFAULT_FILE_NAME,
  outputFormat: "fountain",
  groups: [],
};

function text(v: unknown, fallback: string): string {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : fallback;
}

function normalizeGroup(g: unknown): NoteGroup | null {
  if (!g || typeof g !== "object") return null;
  const o = g as Partial<NoteGroup>;
  if (typeof o.name !== "string" || !o.name.trim() || typeof o.folder !== "string" || !Array.isArray(o.paths)) return null;
  return { name: o.name.trim(), folder: o.folder, paths: o.paths.filter((p): p is string => typeof p === "string") };
}

/** Fills gaps and drops bad values from saved data, so old or hand-edited data.json never breaks the port. */
export function normalizeSettings(saved: Partial<SceneNotesSettings> | null | undefined): SceneNotesSettings {
  const s = saved ?? {};
  return {
    sluglineProperty: text(s.sluglineProperty, DEFAULT_SETTINGS.sluglineProperty),
    synopsisProperty: text(s.synopsisProperty, DEFAULT_SETTINGS.synopsisProperty),
    outputFolder: typeof s.outputFolder === "string" ? cleanFolder(s.outputFolder) : "",
    fileName: text(s.fileName, DEFAULT_SETTINGS.fileName),
    outputFormat: s.outputFormat === "markdown" ? "markdown" : "fountain",
    groups: Array.isArray(s.groups) ? s.groups.map(normalizeGroup).filter((g): g is NoteGroup => g !== null) : [],
  };
}
