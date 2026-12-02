/*
 * Tests for the port of "Scene Notes to Fountain" by Michael Lip (MIT).
 * The original's golden vectors, plugin and window tests, re-expressed for the
 * pure modules (messages are Russian here; the default file name is «План»).
 */

import { describe, expect, it, vi } from "vitest";
import { parseFountain } from "../../src/fountain/parser";
import { type NoteStore, SceneNotesExporter, type StoredNote } from "../../src/ports/scenenotes/exporter";
import {
  buildPlan,
  cleanFileName,
  DEFAULT_SETTINGS,
  firstPlainParagraph,
  freePath,
  type Mapping,
  move,
  MSG,
  type NoteInput,
  normalizeSettings,
  outputContent,
  type SceneNotesSettings,
  sourcesUnchanged,
} from "../../src/ports/scenenotes/outline";

const note = (path: string, title: string, frontmatter: Record<string, unknown> | null, body: string): NoteInput => ({ path, title, frontmatter, body });
const plan = (notes: NoteInput[], mapping?: Mapping) => {
  const p = buildPlan(notes, mapping);
  return { text: p.text, errors: p.errors };
};
const bad = (path: string, message: string) => ({ text: null, errors: [{ path, message }] });

describe("golden vectors: buildPlan", () => {
  it("slugline and synopsis properties give a forced heading and a synopsis", () => {
    expect(plan([note("A.md", "A", { slugline: "INT. LAB - DAY", synopsis: "Ada finds a key." }, "")])).toEqual({ text: ".INT. LAB - DAY\n\n= Ada finds a key.\n", errors: [] });
  });
  it("no properties use the file title and the first plain paragraph", () => {
    expect(plan([note("Rooftop.md", "Rooftop", null, "Ada waits.\n")])).toEqual({ text: ".Rooftop\n\n= Ada waits.\n", errors: [] });
  });
  it("notes keep the selected order A, C, B", () => {
    expect(plan([note("A.md", "A", null, "One."), note("C.md", "C", null, "Three."), note("B.md", "B", null, "Two.")]).text).toBe(".A\n\n= One.\n\n.C\n\n= Three.\n\n.B\n\n= Two.\n");
  });
  it("property-type errors", () => {
    expect(plan([note("A.md", "A", { synopsis: ["Ada", "Bo"] }, "")])).toEqual(bad("A.md", "Свойство «synopsis» — список, а должно быть текстом."));
    expect(plan([note("A.md", "A", { slugline: 42 }, "")])).toEqual(bad("A.md", "Свойство «slugline» — число, а должно быть текстом."));
  });
  it("a two-line synopsis gives two synopsis lines, blank lines dropped", () => {
    expect(plan([note("A.md", "A", { synopsis: "Ada runs.\nBo hides." }, "")]).text).toBe(".A\n\n= Ada runs.\n= Bo hides.\n");
    expect(plan([note("A.md", "A", { synopsis: "Ada runs.\n\n  \nBo hides.\n" }, "")]).text).toBe(".A\n\n= Ada runs.\n= Bo hides.\n");
  });
  it.each([
    ["title with a line break", note("A.md", "Two\nlines", null, "x"), MSG.unsupported(MSG.headingLineBreak, MSG.fromFileName)],
    ["slugline with a line break", note("A.md", "A", { slugline: "INT. LAB\nDAY" }, ""), MSG.unsupported(MSG.headingLineBreak, MSG.fromProperty("slugline"))],
    ["synopsis with [[", note("A.md", "A", { synopsis: "Ada reads [[Notes" }, ""), MSG.unsupported(MSG.synopsisDelimiter("[["), MSG.fromProperty("synopsis"))],
    ["paragraph with ]]", note("A.md", "A", null, "Ada reads Notes]] now."), MSG.unsupported(MSG.synopsisDelimiter("]]"), MSG.fromParagraph)],
    ["slugline with /*", note("A.md", "A", { slugline: "INT. LAB /* old" }, ""), MSG.unsupported(MSG.headingDelimiter("/*"), MSG.fromProperty("slugline"))],
    ["synopsis with */", note("A.md", "A", { synopsis: "End */ here" }, ""), MSG.unsupported(MSG.synopsisDelimiter("*/"), MSG.fromProperty("synopsis"))],
    ["heading starting with a period", note("A.md", "A", { slugline: ".INT. LAB" }, ""), MSG.unsupported(MSG.headingStart, MSG.fromProperty("slugline"))],
    ["heading ending with a scene number", note("A.md", "A", { slugline: "INT. LAB - DAY #1A#" }, ""), MSG.unsupported(MSG.headingNumber, MSG.fromProperty("slugline"))],
  ])("unsupported text: %s", (_name, n, message) => {
    expect(plan([n])).toEqual(bad("A.md", message));
  });
  it("the Russian messages read as expected", () => {
    expect(plan([note("A.md", "A", null, "Ада читает [[Заметки")]).errors[0].message).toBe("Недопустимый текст: в синопсисе есть разделитель Fountain [[ (первый абзац).");
  });
  it("zero selected notes give no text", () => {
    expect(plan([])).toEqual(bad("", "Выберите хотя бы одну заметку."));
  });
  it("a note with no synopsis gives a heading only; an empty slugline falls back to the title", () => {
    expect(plan([note("A.md", "A", null, "# Heading\n")]).text).toBe(".A\n");
    expect(plan([note("Dock.md", "Dock", { slugline: "", synopsis: "Bo waits." }, "")]).text).toBe(".Dock\n\n= Bo waits.\n");
  });
  it("a custom mapping reads other property names", () => {
    expect(plan([note("A.md", "A", { scene: "EXT. PIER - NIGHT", summary: "Fog.", slugline: "IGNORED" }, "")], { slugline: "scene", synopsis: "summary" }).text).toBe(".EXT. PIER - NIGHT\n\n= Fog.\n");
  });
  it("one bad note blocks the whole plan", () => {
    expect(plan([note("A.md", "A", null, "Ok."), note("B.md", "B", { synopsis: ["x"] }, "")])).toEqual(bad("B.md", "Свойство «synopsis» — список, а должно быть текстом."));
  });
});

describe("golden vectors: helpers", () => {
  it("move", () => {
    expect(move(["A", "B", "C"], 2, -1)).toEqual(["A", "C", "B"]);
    expect(move(["A", "B", "C"], 2, 1)).toEqual(["A", "B", "C"]);
  });
  it("freePath numbers taken names and keeps a free root path", () => {
    expect(freePath("Scenes", "Outline", (p) => p === "Scenes/Outline.fountain")).toBe("Scenes/Outline 2.fountain");
    const taken = new Set(["Scenes/Outline.fountain", "Scenes/Outline 2.fountain"]);
    expect(freePath("Scenes", "Outline", (p) => taken.has(p))).toBe("Scenes/Outline 3.fountain");
    expect(freePath("/", "Draft", () => false)).toBe("Draft.fountain");
    expect(freePath("Пьеса", "План", (p) => p === "Пьеса/План.md", "md")).toBe("Пьеса/План 2.md");
  });
  it("sourcesUnchanged", () => {
    expect(sourcesUnchanged({ "A.md": "one" }, { "A.md": "two" })).toBe(false);
    expect(sourcesUnchanged({ "A.md": "one", "B.md": "two" }, { "A.md": "one", "B.md": "two" })).toBe(true);
  });
  it("firstPlainParagraph", () => {
    expect(firstPlainParagraph("---\na: 1\n---\n# Title\n- item\n1. step\n```\ncode\n```\n> quote\n\nAda waits.\n")).toBe("Ada waits.");
    expect(firstPlainParagraph("Ada waits\nin the rain.\n\nLater.")).toBe("Ada waits in the rain.");
    expect(firstPlainParagraph("~~~\nx\n~~~\n| a | b |\n|---|---|\n%% hidden %%\nBo runs.")).toBe("Bo runs.");
    expect(firstPlainParagraph("# Only a heading\n")).toBe("");
  });
  it("cleanFileName drops refused characters, keeps Cyrillic, falls back to «План»", () => {
    expect(cleanFileName("Act 1: draft?.fountain")).toBe("Act 1 draft");
    expect(cleanFileName("  ")).toBe("План");
    expect(cleanFileName("Акт 1: «Лавина»/черновик?.md")).toBe("Акт 1 «Лавина» черновик");
    expect(cleanFileName("...Сцены #2 [old]")).toBe("Сцены 2 old");
  });
});

describe("fallback blocks", () => {
  it.each([
    ["HTML comment", "<!--\nHidden text.\n-->\n"],
    ["Obsidian comment", "%%\nHidden text.\n%%\n"],
    ["math", "$$\nHidden text.\n$$\n"],
    ["HTML", "<div>\nHidden text.\n</div>\n"],
    ["table without outer pipes", "Name | Place\n--- | ---\nAda | Lab\n"],
    ["setext heading", "Scene notes\n===\n"],
    ["indented code", "    Hidden text.\n"],
    ["quote", "> Hidden text.\n"],
    ["thematic break", "* * *\n"],
    ["fountain block", "```fountain\nАННА\nПривет.\n```\n"],
  ])("skips a %s block", (_name, block) => {
    expect(firstPlainParagraph(`${block}\nAda finds a key.\n`)).toBe("Ada finds a key.");
  });
  it.each(["<!-- hidden -->", "%% hidden %%", "$$ x = 1 $$"])("skips a closed block on one line %s", (block) => {
    expect(firstPlainParagraph(`${block}\nAda finds a key.\n`)).toBe("Ada finds a key.");
  });
  it("does not use the contents of an unclosed comment", () => {
    expect(firstPlainParagraph("%%\nHidden text.\n")).toBe("");
  });
  it("uses a paragraph that starts with inline HTML", () => {
    expect(firstPlainParagraph("<b>Ada</b> finds a key.\n\nLater text.\n")).toBe("<b>Ada</b> finds a key.");
    expect(firstPlainParagraph('<span class="x">\nHidden.\n\nAda finds a key.\n')).toBe("Ada finds a key.");
  });
});

describe("Russian scenes and our parser", () => {
  it("Cyrillic headings and synopses parse as scene headings and synopses", () => {
    const text = plan([
      note("Пьеса/01 Кухня.md", "01 Кухня", { slugline: "ИНТ. КУХНЯ - ДЕНЬ", synopsis: "Анна находит письмо." }, ""),
      note("Пьеса/02 Вокзал.md", "02 Вокзал", null, "# Заметки\n\nПетя опаздывает\nна поезд.\n"),
      note("Пьеса/Финал.md", "Финал", null, ""),
    ]).text!;
    expect(text).toBe(".ИНТ. КУХНЯ - ДЕНЬ\n\n= Анна находит письмо.\n\n.02 Вокзал\n\n= Петя опаздывает на поезд.\n\n.Финал\n");
    const parsed = parseFountain(text);
    expect(parsed.elements.filter((e) => e.type === "scene_heading").map((e) => e.text)).toEqual(["ИНТ. КУХНЯ - ДЕНЬ", "02 Вокзал", "Финал"]);
    expect(parsed.synopses.map((s) => s.text.trim())).toEqual(["Анна находит письмо.", "Петя опаздывает на поезд."]);
  });
  it("a Cyrillic heading must still start with a letter or digit", () => {
    expect(plan([note("A.md", "«Кухня»", null, "")]).errors[0].message).toBe(MSG.unsupported(MSG.headingStart, MSG.fromFileName));
  });
  it("Markdown output wraps the outline in a ```fountain block", () => {
    expect(outputContent(".A\n\n= One.\n", "markdown")).toBe("```fountain\n.A\n\n= One.\n```\n");
    expect(outputContent(".A\n", "fountain")).toBe(".A\n");
  });
});

describe("settings", () => {
  it("repairs bad saved settings", () => {
    expect(normalizeSettings({ sluglineProperty: 5 as never, groups: "x" as never })).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ outputFormat: "pdf" as never }).outputFormat).toBe("fountain");
    expect(normalizeSettings({ outputFolder: "/Out/", groups: [{ name: "Act 1", folder: "Script", paths: ["a.md", 3] } as never, { name: "" } as never] })).toMatchObject({
      outputFolder: "Out",
      groups: [{ name: "Act 1", folder: "Script", paths: ["a.md"] }],
    });
  });
});

// --- In-memory vault -------------------------------------------------------------

/** A tiny YAML subset: `key: value`, `key: 42`, `key:` followed by `- item` lines. */
function splitFrontmatter(text: string) {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!m) return { frontmatter: null, body: text };
  const fm: Record<string, unknown> = {};
  let listKey: string | null = null;
  for (const line of m[1].split("\n")) {
    const item = /^\s+- (.*)$/.exec(line);
    if (item && listKey) {
      (fm[listKey] as string[]).push(item[1]);
      continue;
    }
    const kv = /^([^:\s]+):\s*(.*)$/.exec(line);
    if (!kv) throw new Error("bad yaml");
    if (kv[2] === "") {
      fm[kv[1]] = [];
      listKey = kv[1];
    } else {
      fm[kv[1]] = /^\d+$/.test(kv[2]) ? Number(kv[2]) : kv[2];
      listKey = null;
    }
  }
  for (const [k, v] of Object.entries(fm)) if (Array.isArray(v) && v.length === 0) fm[k] = null;
  return { frontmatter: fm, body: text.slice(m[0].length) };
}

class MemoryStore implements NoteStore {
  files = new Map<string, string>();
  folders = new Set<string>();
  constructor(files: Record<string, string>) {
    for (const [p, t] of Object.entries(files)) this.files.set(p, t);
  }
  markdownNotes(): StoredNote[] {
    return [...this.files.keys()]
      .filter((p) => p.endsWith(".md"))
      .map((p) => {
        const i = p.lastIndexOf("/");
        return { path: p, basename: p.slice(i + 1).replace(/\.md$/, ""), folder: i < 0 ? "/" : p.slice(0, i) };
      });
  }
  async read(path: string) {
    return this.files.get(path) ?? null;
  }
  exists(path: string) {
    return this.files.has(path) || this.folders.has(path);
  }
  async createFolder(path: string) {
    this.folders.add(path);
  }
  async create(path: string, text: string) {
    if (this.files.has(path)) throw new Error("File already exists.");
    this.files.set(path, text);
    return path;
  }
  splitFrontmatter = splitFrontmatter;
}

const FILES: Record<string, string> = {
  "Script/A lab.md": "---\nslugline: INT. LAB - DAY\nsynopsis: Ada finds a key.\n---\nBody text.\n",
  "Script/B street.md": "---\nslugline: EXT. STREET - NIGHT\n---\n# Notes\n- a list\n\nBo runs home.\n",
  "Script/C rooftop.md": "Ada waits.\n",
  "Script/D bad.md": "---\nsynopsis:\n  - one\n  - two\n---\n",
  "Script/Sub/E deep.md": "Not in the folder.\n",
  "Other/F.md": "Other folder.\n",
};

function setup(files: Record<string, string> = FILES, overrides: Partial<SceneNotesSettings> = {}) {
  const store = new MemoryStore(files);
  const settings: SceneNotesSettings = { ...DEFAULT_SETTINGS, groups: [], ...overrides };
  const save = vi.fn(async () => {});
  const exporter = new SceneNotesExporter(store, () => settings, save);
  return { store, settings, save, exporter };
}

const outputs = (store: MemoryStore) => [...store.files.keys()].filter((p) => p.endsWith(".fountain"));

describe("notes and folders", () => {
  it("sorts file names in numeric order, Cyrillic included", () => {
    const { exporter } = setup({ "S/10.md": "Ten.", "S/2.md": "Two.", "S/1.md": "One.", "П/Сцена 10.md": "", "П/Сцена 9.md": "" });
    expect(exporter.notesIn("S").map((f) => f.basename)).toEqual(["1", "2", "10"]);
    expect(exporter.notesIn("П").map((f) => f.basename)).toEqual(["Сцена 9", "Сцена 10"]);
  });
  it("lists notes directly in one folder in file-name order", () => {
    const { exporter } = setup();
    expect(exporter.notesIn("Script").map((f) => f.path)).toEqual(["Script/A lab.md", "Script/B street.md", "Script/C rooftop.md", "Script/D bad.md"]);
    expect(exporter.folders()).toEqual(["Other", "Script", "Script/Sub"]);
  });
});

describe("plan and save", () => {
  it("builds the outline in the given order from properties and fallbacks", async () => {
    const { exporter } = setup();
    const sp = await exporter.makePlan(["Script/A lab.md", "Script/C rooftop.md", "Script/B street.md"]);
    expect(sp.plan.errors).toEqual([]);
    expect(sp.plan.text).toBe(".INT. LAB - DAY\n\n= Ada finds a key.\n\n.C rooftop\n\n= Ada waits.\n\n.EXT. STREET - NIGHT\n\n= Bo runs home.\n");
  });

  it("reports a property-type error and gives no text or file", async () => {
    const { exporter, store } = setup();
    const sp = await exporter.makePlan(["Script/A lab.md", "Script/D bad.md"]);
    expect(sp.plan.text).toBeNull();
    expect(sp.plan.errors).toEqual([{ path: "Script/D bad.md", message: "Свойство «synopsis» — список, а должно быть текстом." }]);
    expect((await exporter.savePlan(sp, "Script", "План")).status).toBe("invalid");
    expect(outputs(store)).toEqual([]);
  });

  it("reports missing notes and bad YAML in the selected order", async () => {
    const { exporter } = setup({ "S/A.md": "---\n:::\n---\n", "S/B.md": "Ok.\n" });
    const sp = await exporter.makePlan(["S/Gone.md", "S/B.md", "S/A.md"]);
    expect(sp.plan.text).toBeNull();
    expect(sp.plan.errors).toEqual([
      { path: "S/Gone.md", message: MSG.missing },
      { path: "S/A.md", message: MSG.badYaml },
    ]);
  });

  it("saves a new file and keeps the source notes byte for byte", async () => {
    const { exporter, store } = setup();
    const sp = await exporter.makePlan(["Script/A lab.md"]);
    expect(await exporter.savePlan(sp, "Script", "Outline")).toEqual({ status: "saved", path: "Script/Outline.fountain" });
    expect(store.files.get("Script/Outline.fountain")).toBe(".INT. LAB - DAY\n\n= Ada finds a key.\n");
    for (const [p, t] of Object.entries(FILES)) expect(store.files.get(p)).toBe(t);
  });

  it("picks a numbered name and does not change an existing file", async () => {
    const { exporter, store } = setup({ ...FILES, "Script/Outline.fountain": "OLD BYTES" });
    const r = await exporter.savePlan(await exporter.makePlan(["Script/C rooftop.md"]), "Script", "Outline");
    expect(r).toEqual({ status: "saved", path: "Script/Outline 2.fountain" });
    expect(store.files.get("Script/Outline.fountain")).toBe("OLD BYTES");
  });

  it("refuses a plan when a selected note changed after the preview", async () => {
    const { exporter, store } = setup();
    const sp = await exporter.makePlan(["Script/C rooftop.md"]);
    store.files.set("Script/C rooftop.md", "Ada leaves.\n");
    expect((await exporter.savePlan(sp, "Script", "Outline")).status).toBe("stale");
    expect(store.files.has("Script/Outline.fountain")).toBe(false);
    expect((await exporter.makePlan(["Script/C rooftop.md"])).plan.text).toBe(".C rooftop\n\n= Ada leaves.\n");
  });

  it("zero notes give an error and no file", async () => {
    const { exporter, store } = setup();
    const sp = await exporter.makePlan([]);
    expect(sp.plan.errors[0]?.message).toBe(MSG.noNotes);
    expect((await exporter.savePlan(sp, "Script", "Outline")).status).toBe("invalid");
    expect(outputs(store)).toEqual([]);
  });

  it("writes a Markdown note with a ```fountain block when asked", async () => {
    const { exporter, store } = setup({ "Пьеса/Кухня.md": "Анна ждёт.\n", "Пьеса/План.md": "existing" }, { outputFormat: "markdown" });
    const sp = await exporter.makePlan(["Пьеса/Кухня.md"]);
    expect(await exporter.savePlan(sp, "Пьеса", "План")).toEqual({ status: "saved", path: "Пьеса/План 2.md" });
    expect(store.files.get("Пьеса/План 2.md")).toBe("```fountain\n.Кухня\n\n= Анна ждёт.\n```\n");
    expect(store.files.get("Пьеса/План.md")).toBe("existing");
    // The per-window format overrides the setting.
    expect(await exporter.savePlan(sp, "Пьеса", "План", "fountain")).toEqual({ status: "saved", path: "Пьеса/План.fountain" });
  });
});

describe("formerly Pro features (free here)", () => {
  it("uses the property names, output folder and default file name from settings", async () => {
    const { exporter, store } = setup({ ...FILES, "Script/G.md": "---\nscene: EXT. PIER - NIGHT\nsummary: Fog.\n---\n" }, {
      sluglineProperty: "scene",
      synopsisProperty: "summary",
      outputFolder: "Out",
      fileName: "Черновик",
    });
    expect(exporter.mapping()).toEqual({ slugline: "scene", synopsis: "summary" });
    expect(exporter.defaultFileName()).toBe("Черновик");
    const r = await exporter.savePlan(await exporter.makePlan(["Script/G.md"]), "Script", exporter.defaultFileName());
    expect(r).toEqual({ status: "saved", path: "Out/Черновик.fountain" });
    expect(store.folders.has("Out")).toBe(true);
    expect(store.files.get("Out/Черновик.fountain")).toBe(".EXT. PIER - NIGHT\n\n= Fog.\n");
  });

  it("saves, replaces, deletes and exports note groups", async () => {
    const { exporter, store, settings, save } = setup({ ...FILES, "Script/G.md": "---\nscene: EXT. PIER - NIGHT\nsummary: Fog.\n---\n" }, {
      sluglineProperty: "scene",
      synopsisProperty: "summary",
      outputFolder: "Out",
    });
    await exporter.saveGroup("Pier", "Script", ["Script/G.md"]);
    await exporter.saveGroup("Rooftop", "Script", ["Script/A lab.md"]);
    await exporter.saveGroup("Rooftop", "Script", ["Script/C rooftop.md"]);
    await exporter.saveGroup("Лишняя: группа?", "Script", ["Script/C rooftop.md"]);
    expect(settings.groups.map((g) => g.name)).toEqual(["Pier", "Rooftop", "Лишняя группа"]);
    await exporter.deleteGroup(2);
    expect(save).toHaveBeenCalledTimes(5);
    const r = await exporter.exportGroups();
    expect(r).toEqual({ saved: ["Out/Pier.fountain", "Out/Rooftop.fountain"], failed: [], total: 2 });
    expect(store.files.get("Out/Pier.fountain")).toBe(".EXT. PIER - NIGHT\n\n= Fog.\n");
    expect(store.files.get("Out/Rooftop.fountain")).toBe(".C rooftop\n\n= Ada waits.\n");
  });

  it("a failed group does not stop the next group", async () => {
    const { exporter, store } = setup();
    await exporter.saveGroup("One", "Script", ["Script/A lab.md"]);
    await exporter.saveGroup("Bad", "Script", ["Script/D bad.md"]);
    await exporter.saveGroup("Two", "Script", ["Script/C rooftop.md"]);
    vi.spyOn(store, "create").mockRejectedValueOnce(new Error("disk full"));
    const r = await exporter.exportGroups();
    expect(r.saved).toEqual(["Script/Two.fountain"]);
    expect(r.failed).toEqual(["One: disk full", "Bad: Свойство «synopsis» — список, а должно быть текстом."]);
  });
});
