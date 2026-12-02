/**
 * Formatting rules for plays kept as Fountain (in a ```fountain block of a Markdown note
 * or in a .fountain file): the checker (lint) and the automatic formatter.
 *
 * Ported from the fountainpdf Go tool (lint.go / format.go) so the plugin needs no
 * external program. The formatter only changes structure, never wording; the one
 * documented rewrite is E10 (a cue with no speech becomes "Имя делает …").
 */

export interface Issue {
  /** 1-based line in the whole file. */
  line: number;
  error: boolean;
  code: string;
  message: string;
  text: string;
}

const ACT_RE = /^\.?ДЕЙСТВИЕ(\s|$)/u;
const NOTE_WORD_RE = /\bnote\s*:/i;
const NOTE_RE = /\s*\[\[.*?\]\]/g;
const BOLD_NAME_RE = /^\*\*([^*]+)\*\*$/;
const INLINE_PAREN_RE = /^(.*\S)\s*\*?\(([^()]*)\)\*?$/;
const NOTE_IN_RE = /\bnote\s*:\s*(.+?)\s*$/i;
const CYRILLIC_RE = /\p{Script=Cyrillic}/u;
const LETTER_RE = /\p{L}/u;

export function hasCyrillic(s: string): boolean {
  return CYRILLIC_RE.test(s);
}

/** At least two letters and none of them lower case. */
export function isUpperName(s: string): boolean {
  let letters = 0;
  for (const c of s) {
    if (!LETTER_RE.test(c)) continue;
    letters++;
    // a lower-case letter changes when upper-cased (caseless letters count as upper, as in Go)
    if (c !== c.toUpperCase()) return false;
  }
  return letters >= 2;
}

function runeCount(s: string): number {
  return [...s].length;
}

function splitLines(text: string): string[] {
  return text.replace(/\r\n/g, "\n").split("\n");
}

/** Where the fountain source is: whole file, or the first ``` block of a note. */
export function locateFountain(lines: string[], isFountainFile: boolean): { start: number; end: number; fence: number } | null {
  if (isFountainFile) return { start: 0, end: lines.length, fence: -1 };
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (start < 0 && t.startsWith("```")) {
      start = i + 1;
      continue;
    }
    if (start >= 0 && t.startsWith("```")) return { start, end: i, fence: start - 1 };
  }
  if (start >= 0) return { start, end: lines.length, fence: start - 1 };
  return null;
}

// ---------------------------------------------------------------- lint

export function lint(text: string, isFountainFile: boolean): Issue[] {
  const all = splitLines(text);
  const issues: Issue[] = [];
  const add = (line: number, error: boolean, code: string, message: string, t: string) =>
    issues.push({ line, error, code, message, text: t });

  const loc = locateFountain(all, isFountainFile);
  if (!loc) {
    add(1, true, "E01", "в заметке нет блока ```fountain", "");
    return issues;
  }
  if (loc.fence >= 0 && all[loc.fence].trim() !== "```fountain") {
    add(loc.fence + 1, true, "E01", "открывающая строка блока должна быть ровно ```fountain (без пробела)", all[loc.fence]);
  }
  const src = all.slice(loc.start, loc.end);
  const ln = (i: number) => loc.start + i + 1;
  const blank = (i: number) => i < 0 || i >= src.length || src[i].trim() === "";

  let firstContent = true;
  for (let i = 0; i < src.length; i++) {
    const raw = src[i];
    const t = raw.trim();
    if (t === "") continue;
    const n = ln(i);
    if (raw.startsWith("\t") || raw.startsWith("    ")) {
      add(n, true, "E02", "строка с отступом (табуляция/пробелы) — уберите отступ", raw);
    }
    if (t.includes("**")) {
      add(n, true, "E03", "Markdown-жирный ** — имена пишутся как @ИМЯ, ремарки без звёздочек", raw);
    }
    if (t.includes("*(") || t.includes(")*")) {
      add(n, true, "E04", "ремарка в *( )* — уберите звёздочки", raw);
    }
    if (t === "---") {
      add(n, true, "E05", "--- не работает в Fountain — разрыв страницы пишется ===", raw);
    }
    if (t.startsWith("#")) {
      if (ACT_RE.test(t.replace(/^#+/, "").trim())) {
        add(n, true, "E06", "заголовок действия через # не печатается — пишите .ДЕЙСТВИЕ …", raw);
      } else {
        add(n, false, "W01", "раздел # не попадает в PDF (только структура); если он должен быть виден — .ЗАГОЛОВОК", raw);
      }
    }
    if (NOTE_WORD_RE.test(t.replace(NOTE_RE, ""))) {
      add(n, false, "W02", "пометка note: вне [[ ]] попадёт в PDF — оберните в [[ ]]", raw);
    }
    if (ACT_RE.test(t) && t.startsWith(".")) {
      let p = i - 1;
      while (p >= 0 && src[p].trim() === "") p--;
      if (!firstContent && (p < 0 || src[p].trim() !== "===")) {
        add(n, false, "W03", "действие должно начинаться с новой страницы — поставьте === перед ним", raw);
      }
    }
    if (
      blank(i - 1) && !blank(i + 1) && hasCyrillic(t) && isUpperName(t) &&
      !t.startsWith("@") && !t.startsWith(".") && !t.startsWith(">") && !t.endsWith(":") && runeCount(t) <= 40
    ) {
      add(n, true, "E07", "имя персонажа кириллицей нужно писать с @ (например @" + t + ")", raw);
    }
    if (t.startsWith("@")) {
      if (blank(i + 1)) {
        add(n, true, "E08", "после имени персонажа пустая строка или ничего — реплика должна идти сразу следующей строкой; если реплики нет — превратите в ремарку", raw);
      } else {
        let hasDialogue = false;
        for (let j = i + 1; !blank(j); j++) {
          const s = src[j].trim();
          if (s.startsWith("(")) {
            if (!s.endsWith(")")) {
              add(ln(j), true, "E09", "ремарка в реплике должна быть одной строкой (…) — закройте скобку на той же строке", src[j]);
            }
            continue;
          }
          hasDialogue = true;
        }
        if (!hasDialogue) {
          add(n, true, "E10", "у персонажа только ремарка, без реплики — превратите в ремарку действия («Имя делает …»)", raw);
        }
      }
    }
    firstContent = false;
  }
  return issues;
}

// ---------------------------------------------------------------- format

interface Elem {
  kind: "action" | "dialogue" | "pagebreak" | "scene" | "centered" | "section";
  lines: string[];
}

const isBlank = (s: string) => s.trim() === "";
const isIndented = (s: string) => s.startsWith("\t") || s.startsWith("  ");

function upperFirst(s: string): string {
  const [c, ...rest] = [...s];
  return c === undefined ? s : c.toUpperCase() + rest.join("");
}

function lowerFirst(s: string): string {
  const [c, ...rest] = [...s];
  return c === undefined ? s : c.toLowerCase() + rest.join("");
}

function titleCase(s: string): string {
  return s.toLowerCase().split(/\s+/).filter(Boolean).map(upperFirst).join(" ");
}

function trimChars(s: string, chars: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && chars.includes(s[a])) a++;
  while (b > a && chars.includes(s[b - 1])) b--;
  return s.slice(a, b);
}

/** Removes Markdown emphasis wrappers and turns "note:" into [[ ]]. */
export function cleanText(t: string): string {
  t = t.trim().split("**").join("");
  t = trimChars(t, "*").trim();
  if (!t.includes("[[")) {
    const m = NOTE_IN_RE.exec(t);
    if (m) t = (t.slice(0, m.index) + " [[" + m[1] + "]]").trim();
  }
  return t;
}

function parenStart(t: string): boolean {
  return t.trim().replace(/^[* ]+/, "").startsWith("(");
}

function collectParen(src: string[], i: number): [string, number] {
  const parts: string[] = [];
  while (i < src.length && !isBlank(src[i])) {
    let c = trimChars(src[i].trim(), "* ").trim();
    c = c.split("**").join("");
    parts.push(c);
    i++;
    if (c.endsWith(")")) break;
  }
  let s = parts.join(" ");
  if (s.startsWith("(")) s = s.slice(1);
  if (s.endsWith(")")) s = s.slice(0, -1);
  return [s.trim(), i];
}

function noteOf(content: string): string | null {
  if (content.toLowerCase().startsWith("note:")) return "[[" + content.slice(5).trim() + "]]";
  return null;
}

function actionFromParen(content: string): string {
  return noteOf(content) ?? cleanText(upperFirst(content));
}

function isStructural(raw: string): boolean {
  const t = raw.trim();
  if (t === "---" || t === "===") return true;
  if (t.startsWith("#") || t.startsWith("@") || t.startsWith(">")) return true;
  if (t.startsWith(".") && !t.startsWith("..")) return true;
  const m = BOLD_NAME_RE.exec(t);
  return !!m && isUpperName(m[1]);
}

function charName(src: string[], i: number): string | null {
  const t = src[i].trim();
  if (t.startsWith("@")) return t.slice(1).trim();
  const m = BOLD_NAME_RE.exec(t);
  if (m) {
    const name = m[1].trim();
    if (isUpperName(name) && !name.endsWith(":")) return name.toUpperCase();
  }
  if (
    hasCyrillic(t) && isUpperName(t) && !t.endsWith(":") && runeCount(t) <= 40 &&
    !"([>.=#-*".includes(t[0]) && (i === 0 || isBlank(src[i - 1])) && i + 1 < src.length
  ) {
    if (!isBlank(src[i + 1])) return t;
    let n = i + 1;
    while (n < src.length && isBlank(src[n])) n++;
    if (n < src.length && isIndented(src[n])) return t;
  }
  return null;
}

interface Item {
  kind: "l" | "p" | "n";
  text: string;
  standalone?: boolean;
}

function stripParens(s: string): string {
  let r = s;
  if (r.startsWith("(")) r = r.slice(1);
  if (r.endsWith(")")) r = r.slice(0, -1);
  return r;
}

function parseDialogue(name: string, src: string[], k: number): [Elem[], number] {
  const items: Item[] = [];
  while (k < src.length) {
    const raw = src[k];
    const t = raw.trim();
    if (t === "") {
      let n = k;
      while (n < src.length && isBlank(src[n])) n++;
      if (n >= src.length) break;
      if (isIndented(src[n]) && !isStructural(src[n]) && !parenStart(src[n])) {
        k = n;
        continue;
      }
      // A cue with a blank line before its speech (E08): the speech still belongs to it.
      if (!items.some((it) => it.kind === "l") && !isStructural(src[n]) && !parenStart(src[n])) {
        k = n;
        continue;
      }
      if (parenStart(src[n])) {
        const [, after] = collectParen(src, n);
        let m = after;
        while (m < src.length && isBlank(src[m])) m++;
        if (m < src.length && isIndented(src[m]) && !isStructural(src[m]) && !parenStart(src[m])) {
          k = n;
          continue;
        }
      }
      break;
    }
    if (isStructural(raw)) break;
    if (parenStart(t)) {
      const [c, next] = collectParen(src, k);
      const note = noteOf(c);
      items.push(note ? { kind: "n", text: note } : { kind: "p", text: "(" + c + ")", standalone: true });
      k = next;
      continue;
    }
    const line = t.split("**").join("");
    const m = INLINE_PAREN_RE.exec(line);
    if (m && !line.startsWith("(")) {
      items.push({ kind: "l", text: cleanText(m[1]) });
      const note = noteOf(m[2].trim());
      items.push(note ? { kind: "n", text: note } : { kind: "p", text: "(" + m[2].trim() + ")" });
    } else {
      items.push({ kind: "l", text: cleanText(line) });
    }
    k++;
  }

  let last = -1;
  items.forEach((it, i) => {
    if (it.kind === "l") last = i;
  });
  if (last < 0) {
    const parts: string[] = [];
    const notes: string[] = [];
    for (const it of items) {
      if (it.kind === "n") notes.push(it.text);
      else parts.push(lowerFirst(stripParens(it.text)));
    }
    const lines: string[] = [];
    if (parts.length) lines.push(cleanText(titleCase(name) + " " + parts.join(" ")));
    lines.push(...notes);
    if (!lines.length) return [[], k];
    return [[{ kind: "action", lines }], k];
  }

  const d: Elem = { kind: "dialogue", lines: ["@" + name] };
  const after: string[] = [];
  items.forEach((it, i) => {
    if (it.kind === "n") {
      const n = d.lines.length;
      if (i > last) after.push(it.text);
      else if (n > 1 && !d.lines[n - 1].startsWith("(")) d.lines[n - 1] += " " + it.text;
      else after.push(it.text);
    } else if (i > last && it.standalone) {
      after.push(actionFromParen(stripParens(it.text)));
    } else {
      d.lines.push(it.text);
    }
  });
  const out: Elem[] = [d];
  if (after.length) out.push({ kind: "action", lines: after });
  return [out, k];
}

export function formatLines(src: string[]): string[] {
  const els: Elem[] = [];
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) {
      els.push({ kind: "action", lines: para });
      para = [];
    }
  };
  const addPB = () => {
    flushPara();
    if (els.length && els[els.length - 1].kind !== "pagebreak") els.push({ kind: "pagebreak", lines: [] });
  };
  let lastParenAction = false;
  for (let i = 0; i < src.length; ) {
    const t = src[i].trim();
    const wasParen = lastParenAction;
    lastParenAction = false;
    if (t === "") {
      flushPara();
      i++;
    } else if (t === "---" || t === "===") {
      addPB();
      i++;
    } else if (t.startsWith("#")) {
      const level = t.length - t.replace(/^#+/, "").length;
      const text = cleanText(t.replace(/^#+/, ""));
      const up = text.toUpperCase();
      if (ACT_RE.test(up)) {
        addPB();
        els.push({ kind: "scene", lines: ["." + up] });
      } else if (level === 1 && text.toLowerCase().startsWith("часть")) {
        flushPara();
        els.push({ kind: "centered", lines: [">" + (up.endsWith(".") ? up.slice(0, -1) : up) + "<"] });
      } else if (level >= 2) {
        para.push(up);
      } else {
        flushPara();
        els.push({ kind: "section", lines: [t] });
      }
      i++;
    } else if (t.startsWith("- ")) {
      para.push(cleanText(t.slice(2)));
      i++;
    } else if (t.startsWith(".") && !t.startsWith("..")) {
      if (ACT_RE.test(t)) addPB();
      else flushPara();
      els.push({ kind: "scene", lines: [t] });
      i++;
    } else if (t.startsWith(">")) {
      flushPara();
      els.push({ kind: "centered", lines: [t] });
      i++;
    } else {
      const name = charName(src, i);
      if (name !== null) {
        flushPara();
        const [el, next] = parseDialogue(name, src, i + 1);
        els.push(...el);
        i = next;
        continue;
      }
      if (parenStart(t) && (i === 0 || isBlank(src[i - 1]) || wasParen || t.startsWith("*"))) {
        const [c, next] = collectParen(src, i);
        para.push(actionFromParen(c));
        lastParenAction = true;
        i = next;
        continue;
      }
      para.push(cleanText(t));
      i++;
    }
  }
  flushPara();

  const out: string[] = [];
  els.forEach((e, idx) => {
    if (idx > 0 && !(e.kind === "section" && els[idx - 1].kind === "section")) out.push("");
    if (e.kind === "pagebreak") out.push("===");
    else out.push(...e.lines);
  });
  return out;
}

/** Formats a whole file's text. Returns the new text (identical if nothing changed). */
export function formatText(text: string, isFountainFile: boolean): string {
  const norm = text.replace(/\r\n/g, "\n");
  const all = norm.replace(/\n+$/, "").split("\n");
  let result: string[];
  if (isFountainFile) {
    result = formatLines(all);
  } else {
    let start = -1;
    let end = -1;
    for (let i = 0; i < all.length; i++) {
      if (all[i].trim().startsWith("```")) {
        if (start < 0) start = i;
        else {
          end = i;
          break;
        }
      }
    }
    if (start >= 0 && end > start) {
      result = [...all.slice(0, start), "```fountain", ...formatLines(all.slice(start + 1, end)), "```", ...all.slice(end + 1)];
    } else if (start < 0) {
      let body = 0;
      if (all.length && all[0].trim() === "---") {
        for (let i = 1; i < all.length; i++) {
          if (all[i].trim() === "---") {
            body = i + 1;
            break;
          }
        }
      }
      result = [...all.slice(0, body), "```fountain", ...formatLines(all.slice(body)), "```"];
    } else {
      throw new Error("незакрытый блок ``` в заметке");
    }
  }
  const out = result.join("\n") + "\n";
  return out === norm ? text : out;
}

export function countIssues(issues: Issue[]): { errors: number; warnings: number } {
  const errors = issues.filter((i) => i.error).length;
  return { errors, warnings: issues.length - errors };
}
