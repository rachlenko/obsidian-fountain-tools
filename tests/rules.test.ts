import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { countIssues, formatText, lint } from "../src/tools/rules";

const dir = join(__dirname, "fixtures", "rules");
const read = (name: string) => readFileSync(join(dir, name), "utf8");

describe("rules: lint", () => {
  it("finds the same issues as the Go tool on the raw play", () => {
    const got = lint(read("demo-raw.md"), false).map((i) => `${i.code} ${i.line}`);
    const want = read("demo-raw.go-lint.txt").trim().split(/\r?\n/);
    expect(got).toEqual(want);
  });

  it.each(["demo.md", "demo2.md"])("%s has no errors", (name) => {
    expect(countIssues(lint(read(name), false)).errors).toBe(0);
  });

  it("checks a .fountain file as a whole", () => {
    expect(countIssues(lint(read("test.fountain"), true)).errors).toBe(0);
  });

  it("reports each rule", () => {
    const text = [
      "``` fountain", ".ДЕЙСТВИЕ ПЕРВОЕ", "", "АННА", "Привет.", "", "@БОРИС", "", "Пока.", "",
      "@ВЕРА", "(уходит)", "", "@ГЛЕБ", "(начинает", "говорить)", "Да.", "", "note: свет", "", "---", "",
      ".ДЕЙСТВИЕ ВТОРОЕ", "", "# ДЕЙСТВИЕ ТРЕТЬЕ", "```",
    ].join("\n");
    const codes = lint(text, false).map((i) => i.code);
    expect(codes).toEqual(["E01", "E07", "E08", "E10", "E09", "W02", "E05", "W03", "E06"]);
  });
});

describe("rules: format", () => {
  it("formats the raw play exactly like the Go tool", () => {
    expect(formatText(read("demo-raw.md"), false)).toBe(read("demo-raw.go-formatted.md"));
  });

  it("leaves the result with no errors", () => {
    expect(countIssues(lint(formatText(read("demo-raw.md"), false), false)).errors).toBe(0);
  });

  it.each([
    ["demo.md", false],
    ["demo2.md", false],
    ["test.fountain", true],
  ] as const)("is idempotent on %s", (name, isFountain) => {
    const text = read(name);
    expect(formatText(text, isFountain)).toBe(text);
  });

  it("wraps a note with no block, keeping front matter", () => {
    const out = formatText("---\ntags: x\n---\n**АННА**\n\t\tПривет.\n", false);
    expect(out).toBe("---\ntags: x\n---\n```fountain\n@АННА\nПривет.\n```\n");
  });
});

describe("rules: format keeps the speaker (E08)", () => {
  it("keeps @NAME when a blank line comes before the speech", () => {
    const out = formatText("```fountain\n@ИВАН\n\nПоложи на стол.\n```\n", false);
    expect(out).toBe("```fountain\n@ИВАН\nПоложи на стол.\n```\n");
  });
});
