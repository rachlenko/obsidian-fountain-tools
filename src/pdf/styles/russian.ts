import { A4, INCH, EXTRAS_DEFAULTS, type PlayStyle } from "../style";

/**
 * «Русская пьеса» — the layout agreed for the user's plays (the fountainpdf rules):
 *
 * - A4, Courier New 12pt on 12pt (about 54 lines a page); 1.5" left margin, 1" others
 * - Names centred over a 3.5" dialogue column indented 1" (screenplay-like)
 * - Parentheticals 0.6" further in; stage directions full width
 * - Acts (`.ДЕЙСТВИЕ …`, `.АКТ …`, `.ACT …`) bold, each on a new page; scenes bold
 * - A speech breaking across a page: «(ДАЛЕЕ)» and «ИМЯ (ПРОД.)»
 * - Every page after the title page numbered «— N из M —» at the bottom,
 *   with «© автор · драфт» in the bottom-left corner
 * - Cyrillic needs a real font: Courier New from the system (desktop) or the fonts folder
 */
export const russian: PlayStyle = {
  id: "russian",
  name: "Русская пьеса",
  description: "A4, Courier New 12pt, диалог колонкой, (ДАЛЕЕ)/(ПРОД.), каждое действие с новой страницы, «— N из M —» и «© автор» внизу.",
  page: { ...A4, margins: { top: INCH, right: INCH, bottom: INCH, left: 1.5 * INCH } },
  fonts: { family: ["Courier New", "Courier Prime", "PT Mono", "Liberation Mono", "DejaVu Sans Mono"], fallback: "courier" },
  text: { size: 12, leading: 12 },
  titlePage: { titleSize: 20, bylineSize: 12, draft: "right" },
  character: {
    size: 12,
    bold: false,
    ownLine: true,
    alignment: "center",
    shortParentheticalInline: false,
    nameColumnWidth: 0,
    gutter: 0,
  },
  speech: { gap: 12, moreContinued: true, moreText: "(ДАЛЕЕ)", continuedText: "(ПРОД.)", dualLabel: "" },
  parenthetical: { italic: false, indent: 0.6 * INCH },
  action: { size: 12, italic: false, alignment: "left", leftIndent: 0, rightIndent: 0, color: [0, 0, 0] },
  act: { size: 12, bold: true, italic: false, underline: false, alignment: "left", pattern: "^(ДЕЙСТВИЕ|АКТ|ACT)(\\s|$)", newPage: true },
  scene: { size: 12, bold: true, italic: false, underline: false, alignment: "left" },
  sceneNumbers: { position: "hide", format: "{n}.", inHeader: false },
  header: { strap: false },
  pagination: { fromBody: false, prefaceRoman: false, countTitlePage: false, face: "regular", size: 10, format: "— {n} из {total} —", position: "bottom", alignment: "center" },
  prelims: { headingBold: true, headingUnderline: false, nameUnderline: false },
  ...EXTRAS_DEFAULTS,
  // A4 is 8.27" wide: 5.77" of text, so the 3.5" column leaves 1.27" on the right.
  dialogue: { leftIndent: 1 * INCH, rightIndent: 1.27 * INCH },
  credit: { format: "© {author} · {draft}", face: "regular", size: 9, position: "bottom", alignment: "left" },
};
