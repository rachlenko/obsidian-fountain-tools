import { describe, expect, it } from "vitest";
import { analyzeNote, findFences, inlineMarks, isFountainNote } from "../../src/ports/editor-md/analyze";

const opts = { wholeNotes: true, preferBlockquote: false };
const classOf = (a: ReturnType<typeof analyzeNote>, line: number) => a.lineClasses.get(line) ?? "";

describe("editor-md: finding Fountain in a note", () => {
  it("styles only the inside of ```fountain blocks", () => {
    const note = ["# Пьеса", "", "ИВАН", "текст", "```fountain", "ИНТ. КУХНЯ — ДЕНЬ", "", "@АННА", "Привет.", "```", "", "ПЕТР", "после"].join("\n");
    const a = analyzeNote(note, opts);
    expect(a.whole).toBe(false);
    expect(a.regions).toEqual([{ startLine: 5, endLine: 9 }]);
    expect(classOf(a, 5)).toContain("ftmd-scene-heading");
    expect(classOf(a, 7)).toContain("ftmd-character");
    expect(classOf(a, 8)).toContain("ftmd-dialogue");
    // Outside the block nothing is styled, fences included.
    for (const line of [0, 2, 3, 4, 9, 11, 12]) expect(a.lineClasses.has(line)).toBe(false);
  });

  it("styles every fountain block, and none of the others", () => {
    const note = "```js\nINT. X\n```\n```fountain\nINT. ROOM\n```\n~~~ fountain\nEXT. YARD\n~~~\n";
    const a = analyzeNote(note, opts);
    expect(a.regions).toEqual([
      { startLine: 4, endLine: 5 },
      { startLine: 7, endLine: 8 },
    ]);
    expect(a.lineClasses.has(1)).toBe(false);
  });

  it("styles an unclosed block to the end of the note", () => {
    const a = analyzeNote("```fountain\nINT. ROOM\n\nAction.", opts);
    expect(a.regions).toEqual([{ startLine: 1, endLine: 4 }]);
    expect(classOf(a, 3)).toContain("ftmd-action");
  });

  it("finds nothing in an ordinary note", () => {
    expect(analyzeNote("# Заметка\n\nИВАН\nПривет.\n", opts).regions).toEqual([]);
  });

  it("finds fences as Markdown does", () => {
    expect(findFences(["````fountain", "```", "x", "````"])).toEqual([{ open: 0, close: 3, fountain: true }]);
  });
});

describe("editor-md: Fountain's rules come from the parser", () => {
  it("maps cues, parentheticals, transitions and centered text to note lines", () => {
    const body = ["Название: Лавина", "", ".СЦЕНА 1", "", "@ИВАН (за дверью)", "(тихо)", "Кто там?", "", "> ЗАТЕМНЕНИЕ", "", "> КОНЕЦ <"];
    const note = ["Текст до", "```fountain", ...body, "```"].join("\n");
    const a = analyzeNote(note, opts);
    const at = (i: number) => classOf(a, i + 2);
    expect(at(0)).toContain("ftmd-title-page");
    expect(at(2)).toContain("ftmd-scene-heading");
    expect(at(4)).toContain("ftmd-character");
    expect(at(5)).toContain("ftmd-parenthetical");
    expect(at(6)).toContain("ftmd-dialogue");
    expect(at(8)).toContain("ftmd-transition");
    expect(at(10)).toContain("ftmd-centered");

    // The `@` and the character extension are marked, in note offsets.
    const cueFrom = note.indexOf("@ИВАН");
    expect(a.marks).toContainEqual({ from: cueFrom, to: cueFrom + 1, cls: "ftmd-marker" });
    const ext = note.indexOf("(за дверью)");
    expect(a.marks).toContainEqual({ from: ext, to: ext + "(за дверью)".length, cls: "ftmd-extension" });
  });

  it("treats a cue the way parseFountain does", () => {
    const a = analyzeNote("```fountain\nИНТ. ДОМ\n\n@АННА\nДа.\n\nПросто действие.\n```", opts);
    expect(classOf(a, 3)).toContain("ftmd-character");
    expect(classOf(a, 4)).toContain("ftmd-dialogue");
    expect(classOf(a, 6)).toContain("ftmd-action");
  });

  it("marks notes and boneyard as hidden from inline emphasis", () => {
    const note = "```fountain\nINT. ROOM\n\nAction [[a *note*]] here.\n```";
    const a = analyzeNote(note, opts);
    const from = note.indexOf("[[");
    expect(a.hidden).toEqual([{ from, to: from + "[[a *note*]]".length, cls: "ftmd-note" }]);
    const lineFrom = note.indexOf("Action");
    const marks = inlineMarks("Action [[a *note*]] here.", lineFrom, a.hidden);
    expect(marks.some((m) => m.cls.includes("ftmd-italic"))).toBe(false);
  });

  it("styles inline emphasis in note offsets", () => {
    const marks = inlineMarks("Он *очень* рад.", 100, []);
    expect(marks).toContainEqual({ from: 104, to: 109, cls: "ftmd-italic" });
    expect(marks.filter((m) => m.cls === "ftmd-inline-marker").map((m) => m.from)).toEqual([103, 109]);
  });
});

describe("editor-md: whole notes marked as Fountain", () => {
  it("recognises the original plugin's three markings", () => {
    expect(isFountainNote("---\ntags:\n  - fountain\n---\nX", undefined)).toBe(true);
    expect(isFountainNote("---\ntags: [play, fountain]\n---\nX", undefined)).toBe(true);
    expect(isFountainNote("---\ncssclasses:\n  - wide\n  - fountain\n---\nX", undefined)).toBe(true);
    expect(isFountainNote("---\ntags: '#fountain'\n---\n", undefined)).toBe(true);
    expect(isFountainNote("plain", "Plays/Act one.fountain.md")).toBe(true);
    expect(isFountainNote("---\ntags: [play]\n---\nfountain", "Note.md")).toBe(false);
  });

  it("styles the body after the frontmatter, skipping code and comments", () => {
    const note = ["---", "cssclasses: fountain", "---", "INT. ROOM - DAY", "", "%%", "ANNA", "comment", "%%", "", "```js", "BOB", "x", "```", "", "Action here."].join("\n");
    const a = analyzeNote(note, opts);
    expect(a.whole).toBe(true);
    expect(a.lineClasses.has(0)).toBe(false);
    expect(classOf(a, 3)).toContain("ftmd-scene-heading");
    for (const line of [5, 6, 7, 8, 10, 11, 12, 13]) expect(a.lineClasses.has(line)).toBe(false);
    expect(classOf(a, 15)).toContain("ftmd-action");
  });

  it("leaves whole notes alone when that setting is off", () => {
    const a = analyzeNote("---\ntags: fountain\n---\nINT. ROOM\n", { ...opts, wholeNotes: false });
    expect(a.regions).toEqual([]);
  });

  it("can keep > lines as blockquotes", () => {
    const note = "---\ntags: fountain\n---\nINT. ROOM\n\n> FADE OUT\n\n> THE END <\n";
    expect(classOf(analyzeNote(note, opts), 5)).toContain("ftmd-transition");
    const quoted = analyzeNote(note, { ...opts, preferBlockquote: true });
    expect(quoted.lineClasses.has(5)).toBe(false);
    expect(classOf(quoted, 7)).toContain("ftmd-centered");
  });
});
