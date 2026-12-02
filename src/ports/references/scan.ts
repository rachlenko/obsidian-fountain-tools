/*
 * Ported from Fountain Reference Panel by Michael Lip
 * (https://github.com/theluckystrike/fountain-reference-panel), MIT License.
 * Copyright (c) Michael Lip. Adapted for Fountain Tools: links are found by
 * Fountain Stage's parser (src/fountain/links.ts), scripts can be ```fountain
 * blocks in Markdown notes, and the Pro features need no licence.
 *
 * Pure reference logic, with no Obsidian imports, so tests can call it.
 */

import { findLinks, linkPath, linkNoteLabel } from "../../fountain/links";
import { lineAt, lineStarts } from "../../fountain/lines";
import { parseFountain } from "../../fountain/parser";
import { extractFountain } from "../../tools/source";

/** One `[[>target]]` reference in the live (not boneyard) text of a script. */
export interface ScriptRef {
  /** The target as written, with any `#heading`. */
  target: string;
  /** The target without the `#heading`: what Obsidian resolves. */
  linkpath: string;
  /** The display text after `|`, or else the target. */
  display: string;
  /** Line in the file, counting from 0 (for a Markdown note, the note's line, not the block's). */
  line: number;
  /** The scene heading above the reference (or, in a script without them, the section), or "". */
  scene: string;
  /** The reference's line, with links shown as their labels and other notes taken out. */
  context: string;
  /** The line before it in the same scene, cleaned the same way, or "". */
  before: string;
}

/** A reference with its script and the file its target resolves to (null when none does). */
export interface ResolvedRef extends ScriptRef {
  source: string;
  dest: string | null;
}

/** One script for a scan: its file's text, or why it couldn't be read. */
export interface ScriptInput {
  path: string;
  text?: string;
  error?: string;
}

export interface ScanResult {
  /** Scripts scanned, counting those that couldn't be read. */
  scripts: number;
  refs: ResolvedRef[];
  /** References whose target matched no file. */
  unresolved: number;
  failures: { path: string; error: string }[];
}

const MAX_CONTEXT = 200;
const NOTE_RE = /\[\[([^\]\n]*)\]\]/g;

function clip(s: string): string {
  return s.length > MAX_CONTEXT ? `${s.slice(0, MAX_CONTEXT - 3)}...` : s;
}

/** A line as the panel shows it: links as their labels, other notes taken out, white space collapsed. */
export function cleanLine(line: string): string {
  const out = line.replace(NOTE_RE, (_m: string, inner: string) => linkNoteLabel(inner) ?? " ");
  return clip(out.replace(/\s+/g, " ").trim());
}

/** The references in a script's Fountain text. `startLine` is the file line the text starts on. */
export function scriptRefs(fountain: string, startLine = 0): ScriptRef[] {
  const src = fountain.replace(/\r\n?/g, "\n");
  const parsed = parseFountain(src);
  const links = findLinks(src, parsed);
  if (links.length === 0) return [];

  // Boneyard blanked, line breaks kept, so cut text shows nowhere.
  let visible = src;
  for (const span of parsed.spans) {
    if (span.kind !== "boneyard") continue;
    visible = visible.slice(0, span.from) + src.slice(span.from, span.to).replace(/[^\n]/g, " ") + visible.slice(span.to);
  }
  const lines = visible.split("\n");
  const starts = lineStarts(src);

  const headings = parsed.elements.filter((e) => e.type === "scene_heading").sort((a, b) => a.line - b.line);
  const sections = parsed.elements.filter((e) => e.type === "section").sort((a, b) => a.line - b.line);
  const lastBefore = <T extends { line: number }>(list: T[], line: number): T | undefined => {
    let found: T | undefined;
    for (const e of list) {
      if (e.line > line) break;
      found = e;
    }
    return found;
  };

  const refs: ScriptRef[] = [];
  for (const link of links) {
    const line = lineAt(starts, link.from);
    const heading = lastBefore(headings, line) ?? (headings.length === 0 ? lastBefore(sections, line) : undefined);
    let before = "";
    if (!heading || heading.line < line) {
      for (let i = line - 1; i > (heading ? heading.line : -1); i--) {
        const text = cleanLine(lines[i]);
        if (text) {
          before = text;
          break;
        }
      }
    }
    refs.push({
      target: link.target,
      linkpath: linkPath(link.target),
      display: link.display ?? link.target,
      line: startLine + line,
      scene: heading ? cleanLine(heading.text) : "",
      context: cleanLine(lines[line]),
      before,
    });
  }
  return refs;
}

/** The references in a file: a whole .fountain file, or the ```fountain block of a Markdown note. */
export function fileRefs(content: string, isFountainFile: boolean): ScriptRef[] {
  const source = extractFountain(content, isFountainFile);
  return source ? scriptRefs(source.text, source.startLine) : [];
}

/** Scans the scripts. `resolve(linkpath, sourcePath)` gives the target file's path, or null. */
export function scanScripts(scripts: ScriptInput[], resolve: (linkpath: string, sourcePath: string) => string | null): ScanResult {
  const result: ScanResult = { scripts: scripts.length, refs: [], unresolved: 0, failures: [] };
  for (const s of [...scripts].sort((a, b) => a.path.localeCompare(b.path))) {
    if (typeof s.text !== "string") {
      result.failures.push({ path: s.path, error: s.error ?? "The file couldn't be read." });
      continue;
    }
    for (const ref of fileRefs(s.text, !/\.md$/i.test(s.path))) {
      const dest = resolve(ref.linkpath, s.path);
      if (dest === null) result.unresolved++;
      result.refs.push({ ...ref, source: s.path, dest });
    }
  }
  return result;
}

/** The references to the file at `path`, by script and then line. */
export function incoming(scan: ScanResult, path: string): ResolvedRef[] {
  return scan.refs.filter((r) => r.dest === path).sort((a, b) => a.source.localeCompare(b.source) || a.line - b.line);
}

/** One note a script links to: its file (or null if no file matches), how it's written, and how often. */
export interface OutgoingTarget {
  dest: string | null;
  target: string;
  count: number;
  /** The first reference's line in the script, from 0. */
  line: number;
}

/** The notes a script links to, once each, in order of first reference. Unresolved targets count by their link path. */
export function outgoing(scan: ScanResult, sourcePath: string): OutgoingTarget[] {
  const byKey = new Map<string, OutgoingTarget>();
  for (const r of scan.refs) {
    if (r.source !== sourcePath) continue;
    const key = r.dest ?? `?${r.linkpath.toLowerCase()}`;
    const found = byKey.get(key);
    if (found) {
      found.count++;
      found.line = Math.min(found.line, r.line);
    } else byKey.set(key, { dest: r.dest, target: r.linkpath, count: 1, line: r.line });
  }
  return [...byKey.values()].sort((a, b) => a.line - b.line);
}

/** The files with references in the scan, with their counts, by path. */
export function referencedNotes(scan: ScanResult): { path: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of scan.refs) if (r.dest !== null) counts.set(r.dest, (counts.get(r.dest) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([path, count]) => ({ path, count }));
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * The status line above the list. An empty list never shows alone: the
 * status says if no note is open, if no scan ran, if no script was found,
 * or if some scripts couldn't be read.
 */
export function panelStatus(scan: ScanResult | null, notePath: string | null, rows: readonly ResolvedRef[], filtered = false): string {
  if (notePath === null) return "Open a note to see the references to it from scripts.";
  if (scan === null) return "Not scanned yet. Select Refresh to scan the scripts.";
  const where = filtered ? " in the project folders" : "";
  if (scan.scripts === 0) return `No scripts were found${where}. Nothing was scanned.`;
  const read = scan.scripts - scan.failures.length;
  const parts: string[] = [];
  if (rows.length > 0) {
    const sources = new Set(rows.map((r) => r.source)).size;
    parts.push(`${plural(rows.length, "reference", "references")} from ${plural(sources, "script", "scripts")}.`);
  } else if (scan.failures.length > 0) {
    parts.push(read > 0 ? `No references found in ${plural(read, "readable script", "readable scripts")}. The list may be incomplete.` : "No script could be read, so references may be missing.");
  } else {
    parts.push("No references to this note.");
  }
  parts.push(`${plural(scan.scripts, "script", "scripts")} scanned${where}, ${plural(scan.unresolved, "unresolved target", "unresolved targets")}.`);
  if (scan.failures.length > 0) parts.push(`${plural(scan.failures.length, "script", "scripts")} couldn't be read.`);
  return parts.join(" ");
}

/** Folders from the settings text: one per line or comma, without leading or trailing "/". */
export function parseFolders(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/[\n,]/)) {
    const f = part.trim().replace(/^\/+|\/+$/g, "");
    if (f !== "" && !out.includes(f)) out.push(f);
  }
  return out;
}

/** Whether a path is in one of the folders, at any depth. An empty list holds every path. */
export function inFolders(path: string, folders: readonly string[]): boolean {
  return folders.length === 0 || folders.some((f) => path.startsWith(`${f}/`));
}

/** "2026-10-10 1857" in local time, for report names and the scan time. */
export function fileStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}`;
}

function cell(s: string): string {
  return s.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}

/** The reference report: a table of the references to each selected note, in the original plugin's format. */
export function reportMarkdown(notes: readonly string[], scan: ScanResult, stamp: string): string {
  const out: string[] = [
    "# Fountain reference report",
    "",
    `Scanned ${stamp}: ${plural(scan.scripts, "script", "scripts")}, ${plural(scan.unresolved, "unresolved target", "unresolved targets")}, ${plural(scan.failures.length, "read failure", "read failures")}.`,
  ];
  for (const f of scan.failures) out.push(`- Could not read ${f.path}: ${cell(f.error)}`);
  for (const note of notes) {
    out.push("", `## ${note}`, "");
    const rows = incoming(scan, note);
    if (rows.length === 0) {
      out.push("No references.");
      continue;
    }
    out.push("| Script | Line | Scene | Text |", "| --- | --- | --- | --- |");
    for (const r of rows) out.push(`| ${cell(r.source)} | ${r.line + 1} | ${cell(r.scene)} | ${cell(r.context)} |`);
  }
  return `${out.join("\n")}\n`;
}
