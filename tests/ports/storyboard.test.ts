import { describe, expect, it } from "vitest";
import { buildStoryboard, parseTag, storyboardPath } from "../../src/ports/storyboard/storyboard";

const DISCO = `Title: The Disco Droids

[[@char RUSTY: a boxy rust-colored robot with large circular glowing eyes | the rust robot]]
[[@char VISOR: a sleek white-and-blue robot with a long glowing visor]]

INT. DISCO CLUB - NIGHT

[[@set: a 1970s disco club with a glittering disco ball]]
[[@light: neon pink and cyan light tubes]]

[[@shot: a wide-angle shot capturing the full bodies]]

RUSTY stands awkwardly next to VISOR on a checkered dance floor.

[[@motion: RUSTY and VISOR shift their weight awkwardly]]
[[@camera: slowly zooms in on their faces]]

RUSTY
(chirping softly)
Beep... boop?

[[@shot: a medium shot]]
[[@light: The lighting is a strobe effect of deep purple and orange.]]

RUSTY spins into VISOR. RUSTY wobbles.

[[@sound: the crowd gasps]]
`;

describe("parseTag", () => {
  it("reads a key and a value after a colon", () => {
    expect(parseTag("@shot: wide")).toEqual({ key: "shot", name: "", value: "wide" });
  });
  it("reads a character's name, look and short name", () => {
    expect(parseTag("@char RUSTY: a robot | the robot")).toEqual({ key: "char", name: "RUSTY", value: "a robot | the robot" });
  });
  it("takes Russian keys as their English ones", () => {
    expect(parseTag("@кадр: общий план")?.key).toBe("shot");
    expect(parseTag("@персонаж ВАНЯ: мальчик")).toEqual({ key: "char", name: "ВАНЯ", value: "мальчик" });
  });
  it("ignores notes that aren't tags", () => {
    expect(parseTag("just a note")).toBeNull();
    expect(parseTag(">Some note|link")).toBeNull();
  });
  it("reads a tag with no value", () => {
    expect(parseTag("@shot")).toEqual({ key: "shot", name: "", value: "" });
  });
});

describe("buildStoryboard", () => {
  const { board, warnings } = buildStoryboard(DISCO, "fallback");

  it("takes the title from the title page", () => {
    expect(board.title).toBe("The Disco Droids");
  });

  it("makes one shot per shot tag", () => {
    expect(board.shots).toHaveLength(2);
    for (const shot of board.shots) expect(Object.keys(shot)).toEqual(["image_prompt", "motion_prompt"]);
  });

  it("writes the image prompt from the action, characters' looks, setting, light and camera", () => {
    expect(board.shots[0].image_prompt).toBe(
      "A boxy rust-colored robot with large circular glowing eyes stands awkwardly next to a sleek white-and-blue robot with a long glowing visor on a checkered dance floor. " +
        "The setting is a 1970s disco club with a glittering disco ball. " +
        "The lighting is neon pink and cyan light tubes. " +
        "The camera is a wide-angle shot capturing the full bodies.",
    );
  });

  it("uses the short name after the first mention in a shot", () => {
    expect(board.shots[1].image_prompt).toContain("A boxy rust-colored robot with large circular glowing eyes spins into a sleek white-and-blue robot with a long glowing visor. The rust robot wobbles.");
  });

  it("lets a shot's light replace the scene's, and keeps the scene's setting", () => {
    const second = board.shots[1].image_prompt;
    expect(second).toContain("The setting is a 1970s disco club");
    expect(second).toContain("The lighting is a strobe effect of deep purple and orange.");
    expect(second).not.toContain("neon pink");
  });

  it("writes the motion prompt from motion, camera, dialogue and sound, in script order", () => {
    expect(board.shots[0].motion_prompt).toBe(
      'The rust robot and Visor shift their weight awkwardly. The camera slowly zooms in on their faces. The rust robot, chirping softly, says "Beep... boop?"',
    );
    expect(board.shots[1].motion_prompt).toBe("The crowd gasps.");
  });

  it("has nothing to warn about", () => {
    expect(warnings).toEqual([]);
  });
});

describe("buildStoryboard fallbacks", () => {
  it("makes a shot of each scene when there are no shot tags", () => {
    const { board } = buildStoryboard("INT. A - DAY\n\nA cat sits.\n\n[[@motion: the cat blinks]]\n\nEXT. B - NIGHT\n\nA dog runs.\n", "Pets");
    expect(board.title).toBe("Pets");
    expect(board.shots).toEqual([
      { image_prompt: "A cat sits.", motion_prompt: "The cat blinks." },
      { image_prompt: "A dog runs.", motion_prompt: "A dog runs." },
    ]);
  });

  it("warns when a shot has no motion and uses its action instead", () => {
    const { warnings } = buildStoryboard("INT. A - DAY\n\n[[@shot]]\n\nA cat sits.\n", "x");
    expect(warnings.join(" ")).toMatch(/shot 1.*no motion/i);
  });

  it("prefers a title tag to the title page", () => {
    expect(buildStoryboard("Title: Old\n\n[[@title: New]]\n\nINT. A - DAY\n\nX.\n", "f").board.title).toBe("New");
  });

  it("warns about unknown tags and tags outside a shot", () => {
    const { warnings } = buildStoryboard("[[@motion: early]]\n\nINT. A - DAY\n\n[[@shot]]\n\n[[@zoom: x]]\n\nA cat.\n\n[[@motion: m]]\n", "f");
    expect(warnings.some((w) => /outside a shot/.test(w))).toBe(true);
    expect(warnings.some((w) => /@zoom/.test(w))).toBe(true);
  });

  it("warns when there is nothing to make shots of", () => {
    const { board, warnings } = buildStoryboard("Just a line of action.\n", "f");
    expect(board.shots).toEqual([]);
    expect(warnings.length).toBeGreaterThan(0);
  });

  it("strips Fountain emphasis from the prompts", () => {
    const { board } = buildStoryboard("INT. A - DAY\n\n[[@shot]]\n\nA *very* _big_ **cat**.\n\n[[@motion: it yawns]]\n", "f");
    expect(board.shots[0].image_prompt).toBe("A very big cat.");
  });
});

describe("storyboardPath", () => {
  it("puts the storyboard next to the script, or in a folder", () => {
    expect(storyboardPath("Plays/Disco.md", "")).toBe("Plays/Disco.storyboard.json");
    expect(storyboardPath("Disco.fountain", "")).toBe("Disco.storyboard.json");
    expect(storyboardPath("Plays/Disco.md", "Boards/")).toBe("Boards/Disco.storyboard.json");
  });
});
