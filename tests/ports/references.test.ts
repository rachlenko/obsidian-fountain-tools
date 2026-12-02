import { describe, expect, it } from "vitest";
import {
  cleanLine,
  fileRefs,
  incoming,
  inFolders,
  outgoing,
  panelStatus,
  parseFolders,
  referencedNotes,
  reportMarkdown,
  scanScripts,
  scriptRefs,
} from "../../src/ports/references/scan";

const PILOT = `Title: Pilot

INT. LIGHTHOUSE - NIGHT

The lamp turns.
[[>Ada]] climbs the stairs. [[a plain note]]

EXT. HARBOR - DAY #12#

BEN
Stay in the [[>Lighthouse|tower]].

/* [[>Ada]] cut line
over two lines */
[[>Harbor master]] waves.
`;

const resolver = (links: Record<string, string>) => (linkpath: string) => links[linkpath] ?? null;

describe("references: finding references", () => {
  it("finds references with scene, line and nearby text, skipping boneyard and plain notes", () => {
    const refs = scriptRefs(PILOT);
    expect(refs.map((r) => [r.linkpath, r.display, r.line, r.scene, r.context, r.before])).toEqual([
      ["Ada", "Ada", 5, "INT. LIGHTHOUSE - NIGHT", "Ada climbs the stairs.", "The lamp turns."],
      ["Lighthouse", "tower", 10, "EXT. HARBOR - DAY", "Stay in the tower.", "BEN"],
      ["Harbor master", "Harbor master", 14, "EXT. HARBOR - DAY", "Harbor master waves.", "Stay in the tower."],
    ]);
  });

  it("drops a heading from the link path and handles Russian scene headings", () => {
    const refs = scriptRefs("ИНТ. КУХНЯ - ДЕНЬ\n\nАННА читает [[>Персонажи/Анна#Биография|письмо]].\n");
    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatchObject({ target: "Персонажи/Анна#Биография", linkpath: "Персонажи/Анна", display: "письмо", scene: "ИНТ. КУХНЯ - ДЕНЬ", before: "" });
    expect(refs[0].context).toBe("АННА читает письмо.");
  });

  it("uses sections for a play without scene headings", () => {
    const refs = scriptRefs("# Действие первое\n\n## Сцена 1\n\nВходит [[>Аня]].\n");
    expect(refs[0].scene).toBe("Сцена 1");
    expect(refs[0].before).toBe("");
  });

  it("gives Markdown lines for a ```fountain block", () => {
    const note = "# Пьеса\n\nЗаметки.\n\n```fountain\nINT. ДОМ - НОЧЬ\n\n[[>Аня]] спит.\n```\n";
    const refs = fileRefs(note, false);
    expect(refs).toHaveLength(1);
    expect(refs[0].line).toBe(7);
    expect(fileRefs("[[>Аня]] outside a block", false)).toEqual([]);
  });

  it("cleans lines", () => {
    expect(cleanLine("  a [[>X|y]]  b [[note]] c ")).toBe("a y b c");
    expect(cleanLine("[[>Folder/Name.md]]")).toBe("Name");
    expect(cleanLine("x".repeat(300))).toHaveLength(200);
  });
});

describe("references: scanning", () => {
  const scan = scanScripts(
    [
      { path: "Scripts/Pilot.fountain", text: PILOT },
      { path: "Plays/Лавина.md", text: "```fountain\nINT. ДОМ\n\n[[>Ada]] again.\n```\n" },
      { path: "Scripts/Broken.fountain", error: "boom" },
    ],
    resolver({ Ada: "Characters/Ada.md", Lighthouse: "Locations/Lighthouse.md" }),
  );

  it("counts scripts, unresolved targets and failures", () => {
    expect(scan.scripts).toBe(3);
    expect(scan.refs).toHaveLength(4);
    expect(scan.unresolved).toBe(1);
    expect(scan.failures).toEqual([{ path: "Scripts/Broken.fountain", error: "boom" }]);
  });

  it("lists incoming references by script then line", () => {
    const rows = incoming(scan, "Characters/Ada.md");
    expect(rows.map((r) => [r.source, r.line])).toEqual([
      ["Plays/Лавина.md", 3],
      ["Scripts/Pilot.fountain", 5],
    ]);
    expect(panelStatus(scan, "Characters/Ada.md", rows)).toBe("2 references from 2 scripts. 3 scripts scanned, 1 unresolved target. 1 script couldn't be read.");
  });

  it("lists outgoing targets once each", () => {
    expect(outgoing(scan, "Scripts/Pilot.fountain")).toEqual([
      { dest: "Characters/Ada.md", target: "Ada", count: 1, line: 5 },
      { dest: "Locations/Lighthouse.md", target: "Lighthouse", count: 1, line: 10 },
      { dest: null, target: "Harbor master", count: 1, line: 14 },
    ]);
    expect(referencedNotes(scan)).toEqual([
      { path: "Characters/Ada.md", count: 2 },
      { path: "Locations/Lighthouse.md", count: 1 },
    ]);
  });

  it("explains an empty list", () => {
    expect(panelStatus(null, null, [])).toMatch(/Open a note/);
    expect(panelStatus(null, "a.md", [])).toMatch(/Not scanned yet/);
    expect(panelStatus(scanScripts([], () => null), "a.md", [], true)).toBe("No scripts were found in the project folders. Nothing was scanned.");
  });

  it("writes the report", () => {
    const md = reportMarkdown(["Characters/Ada.md", "Nobody.md"], scan, "2026-12-02 1200");
    expect(md).toContain("Scanned 2026-12-02 1200: 3 scripts, 1 unresolved target, 1 read failure.");
    expect(md).toContain("- Could not read Scripts/Broken.fountain: boom");
    expect(md).toContain("| Scripts/Pilot.fountain | 6 | INT. LIGHTHOUSE - NIGHT | Ada climbs the stairs. |");
    expect(md).toContain("## Nobody.md\n\nNo references.");
  });
});

describe("references: project folders", () => {
  it("parses and matches folders", () => {
    const folders = parseFolders("/Scripts/, Plays\n\nScripts");
    expect(folders).toEqual(["Scripts", "Plays"]);
    expect(inFolders("Scripts/a/b.fountain", folders)).toBe(true);
    expect(inFolders("Other/b.fountain", folders)).toBe(false);
    expect(inFolders("anything", [])).toBe(true);
  });
});
