import { describe, expect, it } from "vitest";
import { suggest, tagMarks } from "../../src/ports/storyboard/assist";
import { nameSeed, newCastNote, readCastNote } from "../../src/ports/storyboard/cast";
import { buildStoryboard, type CastMember, castVariants, variantSheet } from "../../src/ports/storyboard/storyboard";

const ANNA = readCastNote(
  {
    character: "ANNA",
    look: "a slim woman with an oval face and freckles",
    short: "the dark-haired woman",
    outfit: "a red t-shirt and a teal apron",
    hair: "a dark high ponytail",
    outfits: { rain: "a yellow raincoat and red rubber boots" },
    hairstyles: { down: "dark hair loose on her shoulders" },
    makeups: { stage: "bright red lipstick" },
    seed: 4242,
  },
  "Anna",
  "C:/Vault/Cast/Anna.png",
).member as CastMember;

const SCRIPT = `INT. KITCHEN - NIGHT

[[@set: a small kitchen]]

[[@shot: a medium shot]]

ANNA pours coffee.

[[@motion: she sighs]]

EXT. STREET - NIGHT

[[@wear ANNA: rain]]

[[@shot: a wide shot]]

ANNA runs through the rain.

[[@motion: she runs]]

BORIS (O.S.)
Again?
`;

describe("cast notes", () => {
  it("reads a character's look, choices and seed", () => {
    expect(ANNA.name).toBe("ANNA");
    expect(ANNA.outfits).toEqual({ default: "a red t-shirt and a teal apron", rain: "a yellow raincoat and red rubber boots" });
    expect(ANNA.hairstyles.down).toBe("dark hair loose on her shoulders");
    expect(ANNA.makeup.stage).toBe("bright red lipstick");
    expect(ANNA.seed).toBe(4242);
  });

  it("names the character after the note, with a seed from the name, and needs a look", () => {
    const { member } = readCastNote({ look: "a cat" }, "Tom", "Tom.png");
    expect(member?.name).toBe("TOM");
    expect(member?.seed).toBe(nameSeed("TOM"));
    expect(readCastNote({}, "Tom", "Tom.png").problem).toMatch(/no look/);
  });

  it("makes a template that reads as a cast member", () => {
    const yaml = newCastNote("Boris");
    expect(yaml).toMatch(/^---\ncharacter: BORIS\n/);
    expect(yaml).toContain("![[Boris.png]]");
  });
});

describe("storyboards with a cast", () => {
  const { board, warnings } = buildStoryboard(SCRIPT, "x", [ANNA]);

  it("lists the cast in each shot's picture, with the sheet for what they wear", () => {
    expect(warnings).toEqual([]);
    expect(board.shots[0].characters).toEqual([{ name: "ANNA", sheet: "C:/Vault/Cast/Anna.png", changes: [] }]);
    expect(board.shots[1].characters).toEqual([
      { name: "ANNA", sheet: "C:/Vault/Cast/Anna - rain.png", changes: ["outfit: a yellow raincoat and red rubber boots"] },
    ]);
  });

  it("describes the look they wear in the picture", () => {
    expect(board.shots[0].image_prompt).toContain("A slim woman with an oval face and freckles, a dark high ponytail, wearing a red t-shirt and a teal apron pours coffee.");
    expect(board.shots[1].image_prompt).toContain("wearing a yellow raincoat and red rubber boots");
    const turning = buildStoryboard("INT. A - DAY\n\nANNA waits.\n\n[[@motion: ANNA turns]]\n", "x", [ANNA]);
    expect(turning.board.shots[0].motion_prompt).toBe("The dark-haired woman turns.");
  });

  it("gives each cast member's own look and sheet once", () => {
    expect(board.characters).toEqual({
      ANNA: {
        description: "a slim woman with an oval face and freckles, a dark high ponytail, wearing a red t-shirt and a teal apron",
        sheet: "C:/Vault/Cast/Anna.png",
        seed: 4242,
      },
    });
  });

  it("keeps a scene's dress in that scene, and a shot's in that shot", () => {
    const script = `INT. A - DAY\n\n[[@shot: s1]]\n[[@hair ANNA: down]]\n\nANNA waits.\n\n[[@motion: m]]\n\n[[@shot: s2]]\n\nANNA waits.\n\n[[@motion: m]]\n`;
    const shots = buildStoryboard(script, "x", [ANNA]).board.shots;
    expect(shots[0].characters?.[0].sheet).toBe("C:/Vault/Cast/Anna - down.png");
    expect(shots[1].characters?.[0].sheet).toBe("C:/Vault/Cast/Anna.png");
  });

  it("takes a description for a look the cast note doesn't have", () => {
    const script = `INT. A - DAY\n\n[[@wear ANNA: a black evening dress]]\n\nANNA waits.\n\n[[@motion: m]]\n`;
    const shot = buildStoryboard(script, "x", [ANNA]).board.shots[0];
    expect(shot.characters?.[0]).toEqual({ name: "ANNA", sheet: "C:/Vault/Cast/Anna - a black evening dress.png", changes: ["outfit: a black evening dress"] });
  });

  it("warns at the line of a choice that isn't the character's, or a character with no look", () => {
    const script = `INT. A - DAY\n\n[[@wear ANNA: raincoat]]\n[[@wear MIKE: a suit]]\n\nANNA waits.\n\n[[@motion: m]]\n`;
    const { issues } = buildStoryboard(script, "x", [ANNA]);
    expect(issues.map((i) => i.line)).toEqual([2, 3]);
    expect(issues[0].message).toMatch(/no outfit called "raincoat" \(theirs: default, rain\)/);
    expect(issues[1].message).toMatch(/MIKE has no @char tag or cast note/);
  });

  it("lets a script's @char replace a cast note, with a warning", () => {
    const { board, warnings } = buildStoryboard(`[[@char ANNA: a robot]]\n\nINT. A - DAY\n\nANNA waits.\n\n[[@motion: m]]\n`, "x", [ANNA]);
    expect(board.shots[0].characters).toBeUndefined();
    expect(warnings[0]).toMatch(/replaces it/);
  });

  it("names every other look's sheet", () => {
    expect(variantSheet("C:\\Cast\\Anna.png", ["rain", "down"])).toBe("C:\\Cast\\Anna - rain, down.png");
    expect(castVariants(ANNA).map((v) => v.sheet)).toEqual(["C:/Vault/Cast/Anna - rain.png", "C:/Vault/Cast/Anna - down.png", "C:/Vault/Cast/Anna - stage.png"]);
  });
});

describe("tag completion", () => {
  const context = { names: ["ANNA", "BORIS"], cast: [ANNA] };

  it("lists the tags after [[@, with what each does", () => {
    const found = suggest("[[@", "", context)!;
    expect(found.items.map((i) => i.label)).toContain("@shot");
    expect(found.items.find((i) => i.label === "@shot")).toMatchObject({ insert: "shot: ]]", cursor: 6 });
    expect(found.items.find((i) => i.label === "@wear")).toMatchObject({ insert: "wear " });
  });

  it("completes Russian tags in Russian", () => {
    expect(suggest("[[@од", "", context)!.items[0].label).toBe("@одежда");
  });

  it("completes names, then the character's outfits", () => {
    expect(suggest("[[@wear AN", "", context)!.items.map((i) => i.label)).toEqual(["ANNA"]);
    const outfits = suggest("[[@wear ANNA: r", "]]", context)!;
    expect(outfits.items).toEqual([{ label: "rain", detail: "a yellow raincoat and red rubber boots", insert: "rain", cursor: 4 }]);
  });

  it("offers @char only for characters without a cast note", () => {
    expect(suggest("[[@char ", "", context)!.items.map((i) => i.label)).toEqual(["BORIS"]);
  });
});

describe("tag marks", () => {
  it("colours good tags and underlines bad ones with the reason", () => {
    const marks = tagMarks(`INT. A - DAY\n\n[[@shot: wide]]\n[[@zoom: x]]\n[[@wear MIKE: a suit]]\n\nA cat.\n\n[[@motion: m]]\n`, [ANNA]);
    expect(marks.map((m) => m.kind)).toEqual(["shot", "bad", "bad", "motion"]);
    expect(marks[1].message).toMatch(/isn't a storyboard tag/);
    expect(marks[2].message).toMatch(/MIKE has no @char tag/);
  });
});
