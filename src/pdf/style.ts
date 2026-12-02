/**
 * A house style for PDF export: every margin, font, size and layout choice
 * the layout engine makes comes from here, so adding a style never means
 * changing the engine. Ported from fountain2pdf's styles/base.py, with the
 * fields grouped and renamed. Lengths are in points (1/72 inch).
 */

export type Alignment = "left" | "center" | "right";
export type Face = "regular" | "bold" | "italic" | "boldItalic";
/** Red, green and blue, each from 0 to 1. */
export type Rgb = [number, number, number];

/** The 14 fonts every PDF reader has built in. */
export type StandardFont =
  | "Times-Roman"
  | "Times-Bold"
  | "Times-Italic"
  | "Times-BoldItalic"
  | "Helvetica"
  | "Helvetica-Bold"
  | "Helvetica-Oblique"
  | "Helvetica-BoldOblique"
  | "Courier"
  | "Courier-Bold"
  | "Courier-Oblique"
  | "Courier-BoldOblique"
  | "Symbol"
  | "ZapfDingbats";

export interface PlayStyle {
  /** What a script's `Style:` title-page key names, e.g. "apt". */
  id: string;
  name: string;
  description: string;
  /** For a style from the vault, the file it came from. */
  source?: string;

  page: {
    width: number;
    height: number;
    margins: { top: number; right: number; bottom: number; left: number };
  };

  fonts: {
    /**
     * Font families to look for in the vault's fonts folder, in order of
     * preference. A name also matches families it starts, so "Palatino"
     * finds "Palatino Linotype". Empty to always use the fallback.
     */
    family: string[];
    /** The standard PDF font used when none of the families is in the vault. */
    fallback: StandardFamily;
  };

  text: {
    size: number;
    /** Distance from one baseline to the next. */
    leading: number;
  };

  titlePage: {
    titleSize: number;
    bylineSize: number;
    /** Which bottom corner of the title page the draft number and date print in, or "hide" not to print them. */
    draft: "left" | "right" | "hide";
  };

  character: {
    size: number;
    bold: boolean;
    /** The name on its own line above the speech (Modern Play Format), or sharing the first line with it (APT). */
    ownLine: boolean;
    /** Alignment of a name on its own line. */
    alignment: Alignment;
    /** On its own line, a leading one-word parenthetical joins the name: "JOHN (laughing)". */
    shortParentheticalInline: boolean;
    /** Shared-line layout: width of the name column. */
    nameColumnWidth: number;
    /** Shared-line layout: gap between the name column and the dialogue. */
    gutter: number;
  };

  speech: {
    /** Extra space between two speeches. */
    gap: number;
    /** Mark a speech that breaks across a page with "(MORE)" and a repeated "NAME (CONT'D)". */
    moreContinued: boolean;
    moreText: string;
    continuedText: string;
    /** Added to both names of a dual dialogue pair, e.g. "(together)". Empty for none. */
    dualLabel: string;
  };

  parenthetical: {
    italic: boolean;
    /** Extra indent past the dialogue's margin, for names on their own line. */
    indent: number;
  };

  action: {
    size: number;
    italic: boolean;
    alignment: Alignment;
    leftIndent: number;
    rightIndent: number;
    color: Rgb;
  };

  /** Act headings: scene headings that match `pattern`, such as `.ACT ONE`. */
  act: {
    size: number;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    alignment: Alignment;
    /** A regular expression, matched against each scene heading ignoring case. */
    pattern: string;
    /** Start each act on a new page. */
    newPage: boolean;
  };

  /** Scene headings that aren't acts. Always printed in upper case. */
  scene: { size: number; bold: boolean; italic: boolean; underline: boolean; alignment: Alignment };

  sceneNumbers: {
    /** Where a forced scene number (`#2A#`) goes. */
    position: "hide" | "before" | "after";
    /** `{n}` is replaced by the number. */
    format: string;
    inHeader: boolean;
  };

  /** A running "PLAY TITLE | SCENE" header at the top of each script page. */
  header: { strap: boolean };

  pagination: {
    /** Number from the first act or scene, leaving the title and preliminary pages unnumbered. */
    fromBody: boolean;
    /** With fromBody, number the pages before it i, ii, iii (the title page stays unnumbered). */
    prefaceRoman: boolean;
    /**
     * Without fromBody: whether the (unnumbered) title page still counts, so the next page is 2.
     * Leave it out for true. False numbers the first page after the title page 1.
     */
    countTitlePage?: boolean;
    face: Face;
    size: number;
    /** `{n}` is replaced by the page number and `{total}` by the number of numbered pages. */
    format: string;
    position: "top" | "bottom";
    alignment: Alignment;
  };

  prelims: {
    headingBold: boolean;
    headingUnderline: boolean;
    /** Underline the name in a "Name   Description" line. */
    nameUnderline: boolean;
  };

  /** Notes (`[[ ]]`), when an export includes them: in square brackets, where they were written. */
  notes: { italic: boolean; color: Rgb };

  /** Synopses (`= …`), when an export includes them: a line of their own, where they were written. */
  synopses: { italic: boolean; color: Rgb };

  /** A watermark, when an export has one: across the middle of every page. */
  watermark: {
    face: Face;
    color: Rgb;
    /** From 0 (invisible) to 1 (solid). */
    opacity: number;
    /** Degrees anticlockwise from level. */
    angle: number;
    /** The largest size; shorter text is set at this size, longer text smaller to fit the page. */
    maxSize: number;
  };

  /** Dialogue (and its parentheticals and (MORE)) set in a narrower column, as in a screenplay. 0 and 0 for full width. */
  dialogue: { leftIndent: number; rightIndent: number };

  /**
   * A credit line on every numbered page, such as "© {author} · {draft}". `{author}`,
   * `{title}`, `{draft}` and `{date}` come from the title page; empty for none.
   */
  credit: {
    format: string;
    face: Face;
    size: number;
    position: "top" | "bottom";
    alignment: Alignment;
  };

  /** Revised pages of a locked rehearsal script: a header on each, and a mark beside each changed line. */
  revision: {
    /** `{n}` is replaced by the revision number and `{date}` by its date. */
    format: string;
    face: Face;
    size: number;
    position: "top" | "bottom";
    alignment: Alignment;
    /** Printed in the right margin beside each changed line. */
    mark: string;
    /** How far into the right margin the mark goes, from the edge of the text. */
    markGap: number;
  };

  /** Linked notes appended after the script, when an export includes them. */
  appendix: {
    /** Size of each note's title. Its own headings run from the body size plus 4 down to the body size. */
    titleSize: number;
    titleBold: boolean;
    titleAlignment: Alignment;
    /** Start each note on a new page. Otherwise notes follow one another. */
    pagePerNote: boolean;
  };
}

/** Notes, synopses, watermark and revised pages as the built-in styles have them. */
export const EXTRAS_DEFAULTS: Pick<PlayStyle, "notes" | "synopses" | "watermark" | "dialogue" | "credit" | "revision" | "appendix"> = {
  dialogue: { leftIndent: 0, rightIndent: 0 },
  notes: { italic: true, color: [0.45, 0.45, 0.45] },
  synopses: { italic: true, color: [0.45, 0.45, 0.45] },
  watermark: { face: "bold", color: [0.5, 0.5, 0.5], opacity: 0.2, angle: 45, maxSize: 120 },
  credit: { format: "", face: "regular", size: 9, position: "bottom", alignment: "left" },
  revision: { format: "Rev. {n} · {date}", face: "regular", size: 10, position: "top", alignment: "left", mark: "*", markGap: 12 },
  appendix: { titleSize: 16, titleBold: true, titleAlignment: "left", pagePerNote: true },
};

export const MM = 72 / 25.4;
export const INCH = 72;
export const A4 = { width: 210 * MM, height: 297 * MM };
export const LETTER = { width: 8.5 * INCH, height: 11 * INCH };

/** The standard font families every PDF reader has, which need no font files. */
export type StandardFamily = "times" | "helvetica" | "courier";

export const STANDARD_FAMILIES: Record<StandardFamily, Record<Face, StandardFont>> = {
  times: { regular: "Times-Roman", bold: "Times-Bold", italic: "Times-Italic", boldItalic: "Times-BoldItalic" },
  helvetica: { regular: "Helvetica", bold: "Helvetica-Bold", italic: "Helvetica-Oblique", boldItalic: "Helvetica-BoldOblique" },
  courier: { regular: "Courier", bold: "Courier-Bold", italic: "Courier-Oblique", boldItalic: "Courier-BoldOblique" },
};

export const TIMES = STANDARD_FAMILIES.times;

export const STANDARD_FAMILY_NAMES: Record<StandardFamily, string> = { times: "Times", helvetica: "Helvetica", courier: "Courier" };
