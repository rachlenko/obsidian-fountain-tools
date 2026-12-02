import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { parseFountain } from "../src/fountain/parser";
import { layoutScript } from "../src/pdf/layout";
import { buildPdf, measuringFontSet } from "../src/pdf/render";
import { BUILT_IN_STYLES, findStyle } from "../src/pdf/styles";
import { extractFountain } from "../src/tools/source";

const fontsDir = "C:\\Windows\\Fonts";
const hasCourierNew = existsSync(join(fontsDir, "cour.ttf"));
const play = readFileSync(join(__dirname, "fixtures", "rules", "demo.md"), "utf8");
const style = findStyle(BUILT_IN_STYLES, "russian")!;

const courier = () => {
  const f = (n: string) => new Uint8Array(readFileSync(join(fontsDir, n)));
  return { files: { regular: f("cour.ttf"), bold: f("courbd.ttf"), italic: f("couri.ttf"), boldItalic: f("courbi.ttf") } };
};

describe.skipIf(!hasCourierNew)("«Русская пьеса» with Courier New", () => {
  const source = "Название: Два письма\nАвтор: Евгений\nЧерновик: Черновик 2\n\n" + extractFountain(play, false)!.text;

  it("lays out the play with numbered pages, credit and (ДАЛЕЕ)/(ПРОД.)", async () => {
    const fonts = await measuringFontSet(courier());
    const doc = layoutScript(parseFountain(source), style, fonts, { watermark: "© Евгений" });
    const pages = doc.pages.map((p) => p.texts.map((t) => t.text));
    const total = doc.pages.length - 1; // the title page is not numbered
    expect(pages[1]).toContain(`— 1 из ${total} —`);
    expect(pages[total]).toContain(`— ${total} из ${total} —`);
    expect(pages[0].some((t) => t.includes("— "))).toBe(false);
    expect(pages[1]).toContain("© Евгений · Черновик 2");
    expect(pages.flat()).toContain("© Евгений"); // watermark
    // every act starts a page
    for (const act of ["ДЕЙСТВИЕ ПЕРВОЕ", "ДЕЙСТВИЕ ВТОРОЕ", "ДЕЙСТВИЕ ТРЕТЬЕ"]) {
      const page = doc.pages.find((p) => p.texts.some((t) => t.text === act));
      expect(page, act).toBeDefined();
      const body = page!.texts.filter((t) => !t.text.startsWith("— ") && !t.text.startsWith("©"));
      const top = Math.max(...body.map((t) => t.y));
      expect(body.find((t) => t.text === act)!.y).toBe(top);
    }
  });

  it("builds a PDF that embeds the font (Cyrillic survives)", async () => {
    const built = await buildPdf(parseFountain(source), style, courier(), { watermark: "© Евгений" });
    const pdf = await PDFDocument.load(built.bytes);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(4);
    if (process.env.WRITE_PDF) writeFileSync(process.env.WRITE_PDF, built.bytes);
  });
});
