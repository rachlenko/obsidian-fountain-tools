import { describe, expect, it } from "vitest";
import { parseFountain } from "../src/fountain/parser";
import { fileMayBeFamily, systemFontDirs } from "../src/pdf/systemFonts";
import { blockItems } from "../src/tools/blocks";
import { extractFountain, withTitlePage } from "../src/tools/source";

describe("extractFountain", () => {
  it("takes the first ```fountain block of a note", () => {
    const note = "# Пьеса\n\nтекст\n\n```fountain\n.СЦЕНА 1\n\n@АННА\nПривет.\n```\n\nпосле\n";
    const src = extractFountain(note, false)!;
    expect(src.text).toBe(".СЦЕНА 1\n\n@АННА\nПривет.\n");
    expect(src.startLine).toBe(5);
  });
  it("is null for a note with no block, and the whole text for .fountain", () => {
    expect(extractFountain("# просто заметка\n```js\nx\n```\n", false)).toBeNull();
    expect(extractFountain("INT. ROOM\n", true)!.text).toBe("INT. ROOM\n");
  });
});

describe("withTitlePage", () => {
  const fields = { title: "Лавина", author: "Евгений", draft: "Черновик 2" };
  it("adds a title page when there's none", () => {
    const out = withTitlePage(".СЦЕНА 1\n", fields, []);
    expect(out).toBe("Title: Лавина\nAuthor: Евгений\nDraft: Черновик 2\n\n.СЦЕНА 1\n");
    const s = parseFountain(out);
    expect(s.titleValues.title).toEqual(["Лавина"]);
    expect(s.elements[0].type).toBe("scene_heading");
  });
  it("replaces fields of an existing title page and keeps the others", () => {
    const src = "Название: Старое\nКонтакты: почта\n\n.СЦЕНА 1\n";
    const out = withTitlePage(src, fields, parseFountain(src).titlePage);
    const s = parseFountain(out);
    expect(s.titleValues.title).toEqual(["Лавина"]);
    expect(s.titleValues.contact).toEqual(["почта"]);
    expect(s.titleValues.draft).toEqual(["Черновик 2"]);
    expect(out.endsWith(".СЦЕНА 1\n")).toBe(true);
  });
  it("leaves blank fields alone", () => {
    const src = "Название: Старое\n\n.СЦЕНА 1\n";
    const out = withTitlePage(src, { title: "", author: "", draft: "" }, parseFountain(src).titlePage);
    expect(parseFountain(out).titleValues.title).toEqual(["Старое"]);
  });
});

describe("blockItems", () => {
  it("groups speeches, pairs dual dialogue and places synopses", () => {
    const s = parseFountain(".СЦЕНА 1\n= завязка\n\n@АННА\n(тихо)\nПривет.\n\n@БОРИС ^\nЗдравствуй.\n\nОни молчат.\n");
    const items = blockItems(s, { showSynopses: true, showNotes: false });
    expect(items.map((i) => i.kind)).toEqual(["element", "synopsis", "dual", "element"]);
    const dual = items[2] as Extract<(typeof items)[number], { kind: "dual" }>;
    expect(dual.left.cue.text).toBe("АННА");
    expect(dual.left.lines.map((l) => l.type)).toEqual(["parenthetical", "dialogue"]);
    expect(dual.right.cue.text).toBe("БОРИС");
  });
});

describe("system fonts", () => {
  it("knows where fonts live", () => {
    expect(systemFontDirs("win32", { WINDIR: "C:\\Windows", LOCALAPPDATA: "C:\\U\\AppData\\Local" })).toEqual([
      "C:\\Windows\\Fonts",
      "C:\\U\\AppData\\Local\\Microsoft\\Windows\\Fonts",
    ]);
    expect(systemFontDirs("darwin", { HOME: "/Users/a" })).toContain("/Users/a/Library/Fonts");
  });
  it("matches file names to families cheaply", () => {
    expect(fileMayBeFamily("cour.ttf", "Courier New")).toBe(true);
    expect(fileMayBeFamily("courbd.ttf", "Courier New")).toBe(true);
    expect(fileMayBeFamily("CourierPrime-Bold.ttf", "Courier Prime")).toBe(true);
    expect(fileMayBeFamily("arial.ttf", "Courier New")).toBe(false);
  });
});

describe.skipIf(!require("node:fs").existsSync("C:/Windows/Fonts/cour.ttf"))("system fonts on this machine", () => {
  it("finds Courier New with all four faces", async () => {
    const { systemFonts } = await import("../src/pdf/systemFonts");
    const { chooseFamily } = await import("../src/pdf/vaultFonts");
    const chosen = chooseFamily(systemFonts(["Courier New"]), ["Courier New"]);
    expect(chosen?.family).toBe("Courier New");
    expect(chosen?.missing).toEqual([]);
  });
});

describe("withoutNonPrinting", () => {
  it("drops # boneyard / # Snippets and what follows", async () => {
    const { withoutNonPrinting } = await import("../src/tools/source");
    expect(withoutNonPrinting(".СЦЕНА 1\n\nТекст.\n\n# boneyard\n\nстарое\n")).toBe(".СЦЕНА 1\n\nТекст.\n");
    expect(withoutNonPrinting("А\n\n# Snippets\n\nx\n")).toBe("А\n");
    expect(withoutNonPrinting("А\n\n# ДЕЙСТВИЕ\n")).toBe("А\n\n# ДЕЙСТВИЕ\n");
  });
});
