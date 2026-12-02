import { describe, expect, it } from "vitest";
import { parseFountain } from "../../src/fountain/parser";
import { applyRemoval, countKinds, removeCharacters, removeKinds, removeUnits } from "../../src/ports/writer/filter";
import { classifyNote, findNotes, findTodos, marginMarksByLine } from "../../src/ports/writer/notes";
import {
  addSceneNumberChanges,
  boneyardLine,
  dialogueLinesOf,
  indexCards,
  moveLines,
  removeSceneNumberChanges,
  sceneRangeAt,
  speakers,
} from "../../src/ports/writer/scenes";
import { addSnippetChange, findSnippets } from "../../src/ports/writer/snippets";
import { applyChanges, blockAt, fountainBlocks, minimalChange } from "../../src/ports/writer/text";

const PLAY = [
  "# Действие первое",
  "",
  ".СЦЕНА 1",
  "",
  "= Знакомство",
  "",
  "Кухня. [[@свет]]",
  "",
  "@АННА",
  "Привет. [[todo: переписать]]",
  "",
  "@БОРИС",
  "(тихо)",
  "Здравствуй.",
  "",
  ".СЦЕНА 2 #5A#",
  "",
  "@АННА",
  "Пока.",
  "",
  "@БОРИС ^",
  "Пока.",
  "",
].join("\n");

describe("notes", () => {
  it("classifies note kinds", () => {
    expect(classifyNote("todo: fix")).toEqual({ kind: "todo", text: "fix" });
    expect(classifyNote("TODO:fix")).toEqual({ kind: "todo", text: "fix" });
    expect(classifyNote("+ add")).toEqual({ kind: "plus", text: "add" });
    expect(classifyNote("- cut")).toEqual({ kind: "minus", text: "cut" });
    expect(classifyNote("@смех")).toEqual({ kind: "margin", text: "смех" });
    expect(classifyNote(">note|x").kind).toBe("link");
    expect(classifyNote("just a note").kind).toBe("plain");
  });

  it("finds todos with their scene, and margin marks by line", () => {
    const todos = findTodos(PLAY);
    expect(todos).toHaveLength(1);
    expect(todos[0]).toMatchObject({ text: "переписать", line: 9, scene: "СЦЕНА 1", sceneLine: 2 });
    const marks = marginMarksByLine(findNotes(PLAY));
    expect(marks.get(6)).toEqual(["свет"]);
  });
});

describe("scenes", () => {
  it("finds the scene around a line", () => {
    const r = sceneRangeAt(PLAY, 10)!;
    expect(PLAY.slice(r.from, r.to).startsWith(".СЦЕНА 1")).toBe(true);
    expect(PLAY.slice(r.from, r.to).endsWith("Здравствуй.\n\n")).toBe(true);
    expect(sceneRangeAt("Просто текст.\n", 0)).toBeUndefined();
  });

  it("adds and removes scene numbers, skipping acts", () => {
    const src = ".ДЕЙСТВИЕ ПЕРВОЕ\n\n.СЦЕНА А\n\nТекст.\n\n.СЦЕНА Б #4#\n\n.СЦЕНА В\n";
    const added = applyChanges(src, addSceneNumberChanges(src));
    expect(added).toBe(".ДЕЙСТВИЕ ПЕРВОЕ\n\n.СЦЕНА А #1#\n\nТекст.\n\n.СЦЕНА Б #4#\n\n.СЦЕНА В #5#\n");
    expect(applyChanges(added, removeSceneNumberChanges(added))).toBe(".ДЕЙСТВИЕ ПЕРВОЕ\n\n.СЦЕНА А\n\nТекст.\n\n.СЦЕНА Б\n\n.СЦЕНА В\n");
  });

  it("makes index cards with synopses, todos and previews", () => {
    const cards = indexCards(PLAY);
    expect(cards.map((c) => c.kind)).toEqual(["section", "scene", "scene"]);
    expect(cards[1]).toMatchObject({ title: "СЦЕНА 1", synopses: ["Знакомство"], todos: [{ text: "переписать", line: 9 }] });
    expect(cards[2].sceneNumber).toBe("5A");
    expect(cards[2].preview).toContain("АННА:");
  });

  it("moves scenes by lines", () => {
    const src = ".А\n\nа\n\n.Б\n\nб\n";
    expect(moveLines(src, 4, 7, 0)).toBe(".Б\n\nб\n\n.А\n\nа\n");
    expect(moveLines(src, 0, 4, 7)).toBe(".Б\n\nб\n\n.А\n\nа\n");
  });

  it("knows the boneyard, speakers and a character's dialogue lines", () => {
    expect(boneyardLine(parseFountain(".А\n\nа\n\n# Boneyard\n\nстарое\n"))).toBe(4);
    const script = parseFountain(PLAY);
    expect(speakers(script)).toEqual(["АННА", "БОРИС"]);
    expect(dialogueLinesOf(script, "Борис")).toEqual([13, 21]);
  });
});

describe("filtered copies", () => {
  const script = parseFountain(PLAY);
  it("removes a character's dialogue and the orphaned dual mark", () => {
    const out = applyRemoval(PLAY, removeCharacters(PLAY, script, ["АННА"]));
    expect(out).not.toContain("АННА");
    expect(out).toContain("@БОРИС\nПока.");
    expect(out).not.toMatch(/\n\n\n/);
  });

  it("removes scenes and sections with what's under them", () => {
    const out = applyRemoval(PLAY, removeUnits(PLAY, script, [2]));
    expect(out).not.toContain("СЦЕНА 1");
    expect(out).toContain("СЦЕНА 2");
    expect(applyRemoval(PLAY, removeUnits(PLAY, script, [0])).trim()).toBe("");
  });

  it("removes element kinds, notes and synopses", () => {
    const counts = countKinds(script);
    expect(counts.get("speech")).toBe(4);
    expect(counts.get("note")).toBe(2);
    const out = applyRemoval(PLAY, removeKinds(PLAY, script, ["note", "synopsis", "parenthetical"]));
    expect(out).not.toContain("[[");
    expect(out).not.toContain("= Знакомство");
    expect(out).not.toContain("(тихо)");
    expect(out).toContain("Привет.\n");
  });
});

describe("snippets", () => {
  it("reads snippets split by page breaks", () => {
    const src = ".А\n\nа\n\n# Snippets\n\nодин\n\n===\n\nдва\nтри\n";
    const s = findSnippets(src)!;
    expect(s.snippets.map((x) => x.text)).toEqual(["один", "два\nтри"]);
    expect(s.snippets[1].line).toBe(10);
  });

  it("adds a snippet, making the section if needed", () => {
    const src = ".А\n\nа\n";
    const once = applyChanges(src, [addSnippetChange(src, "новый")]);
    expect(once).toBe(".А\n\nа\n\n# Snippets\n\nновый\n\n===\n");
    const twice = applyChanges(once, [addSnippetChange(once, "ещё")]);
    expect(findSnippets(twice)!.snippets.map((x) => x.text)).toEqual(["ещё", "новый"]);
  });
});

describe("markdown blocks", () => {
  it("finds fountain blocks and the one at an offset", () => {
    const md = "# Note\n\n```fountain\n.А\n\nа\n```\n\ntext\n\n~~~fountain\nб\n~~~\n";
    const blocks = fountainBlocks(md);
    expect(blocks.map((b) => b.text)).toEqual([".А\n\nа\n", "б\n"]);
    expect(blocks[0].startLine).toBe(3);
    expect(blockAt(blocks, md.indexOf("text"))).toBe(blocks[0]);
    expect(blockAt(blocks, md.indexOf("б"))).toBe(blocks[1]);
  });

  it("makes minimal changes", () => {
    expect(minimalChange("abcdef", "abXdef")).toEqual({ from: 2, to: 3, insert: "X" });
    expect(minimalChange("same", "same")).toBeNull();
  });
});
