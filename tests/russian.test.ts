import { describe, expect, it } from "vitest";
import { parseFountain } from "../src/fountain/parser";
import { fillCredit } from "../src/pdf/layout";

describe("Russian scripts", () => {
  it("reads Russian title-page keys as the English ones", () => {
    const s = parseFountain("Название: Лавина\nАвтор: Евгений\nЧерновик: 2\n\n.ДЕЙСТВИЕ ПЕРВОЕ\n\nТекст.\n");
    expect(s.titleValues.title).toEqual(["Лавина"]);
    expect(s.titleValues.author).toEqual(["Евгений"]);
    expect(s.titleValues.draft).toEqual(["2"]);
  });

  it("doesn't take an ordinary «Слово:» line for a title page", () => {
    const s = parseFountain("Место действия: кухня\n\n@АННА\nПривет.\n");
    expect(s.titleValues).toEqual({});
  });

  it("knows Russian scene headings and Cyrillic cues", () => {
    const s = parseFountain("ИНТ. КУХНЯ - НОЧЬ\n\nАННА\nПривет.\n");
    const kinds = s.elements.map((e) => e.type);
    expect(kinds).toContain("scene_heading");
    expect(kinds).toContain("character");
  });
});

describe("credit line", () => {
  const v = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, [x]]));
  it("fills the fields", () => {
    expect(fillCredit("© {author} · {draft}", v({ author: "Евгений", draft: "Черновик 2" }))).toBe("© Евгений · Черновик 2");
  });
  it("drops parts whose field is empty", () => {
    expect(fillCredit("© {author} · {draft}", v({ draft: "Черновик 2" }))).toBe("Черновик 2");
    expect(fillCredit("© {author} · {draft}", {})).toBeUndefined();
  });
});
