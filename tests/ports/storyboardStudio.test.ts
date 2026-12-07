import { describe, expect, it } from "vitest";
import { DEFAULT_COMMAND, readStudioLine, splitCommand, studioCommand } from "../../src/ports/storyboard/studio";
import { newStoryboardScript } from "../../src/ports/storyboard/storyboard";
import { buildStoryboard } from "../../src/ports/storyboard/storyboard";
import { makePortHost, portExportFormats } from "../../src/ports/host";

describe("splitCommand", () => {
  it("keeps quoted words together", () => {
    expect(splitCommand(`uv run "my studio.py" --x 'a b'`)).toEqual(["uv", "run", "my studio.py", "--x", "a b"]);
  });
});

describe("studioCommand", () => {
  const board = "C:\\Vault\\Plays\\Disco Droids.storyboard.json";

  it("runs studio.py story with the storyboard as one argument", () => {
    expect(studioCommand(DEFAULT_COMMAND, board, "")).toEqual({
      program: "uv",
      args: ["run", "studio.py", "story", "--storyboard", board],
    });
  });

  it("adds the style when there is one", () => {
    expect(studioCommand(DEFAULT_COMMAND, board, "retro_comic").args.slice(-2)).toEqual(["--style", "retro_comic"]);
  });

  it("falls back to the default command when blank", () => {
    expect(studioCommand("  ", board, "").program).toBe("uv");
  });

  it("takes a command of the user's own", () => {
    expect(studioCommand("C:\\py\\python.exe studio.py story --storyboard={storyboard} --seed 1", board, "")).toEqual({
      program: "C:\\py\\python.exe",
      args: ["studio.py", "story", `--storyboard=${board}`, "--seed", "1"],
    });
  });
});

describe("readStudioLine", () => {
  it("reads the storyboard line and its output folder", () => {
    expect(readStudioLine("storyboard: The Disco Droids (3 shots) -> C:\\cs\\renders\\20261206_story_x\\storyboard.json")).toEqual({
      kind: "storyboard",
      title: "The Disco Droids",
      shots: 3,
      dir: "C:\\cs\\renders\\20261206_story_x",
    });
  });
  it("reads progress, the final video, a missing ffmpeg and errors", () => {
    expect(readStudioLine("shot 2/3: A boxy robot...")).toEqual({ kind: "shot", shot: 2, shots: 3 });
    expect(readStudioLine("final: C:\\cs\\renders\\x\\story.mp4")).toEqual({ kind: "final", path: "C:\\cs\\renders\\x\\story.mp4" });
    expect(readStudioLine("ffmpeg not found on PATH: clips left unjoined")).toEqual({ kind: "unjoined" });
    expect(readStudioLine("error: Cannot reach ComfyUI at http://x")).toEqual({ kind: "error", message: "Cannot reach ComfyUI at http://x" });
  });
  it("ignores other lines", () => {
    expect(readStudioLine("  queued p1, waiting...")).toBeNull();
  });
});

describe("newStoryboardScript", () => {
  it("is a script that makes a storyboard with no warnings", () => {
    const { board, warnings } = buildStoryboard(newStoryboardScript("Robots"), "x");
    expect(board.title).toBe("Robots");
    expect(board.shots.length).toBeGreaterThan(0);
    expect(warnings).toEqual([]);
  });
});

describe("export formats", () => {
  it("offers a port's format in the export dialog", () => {
    const host = makePortHost({ app: {} as never, plugin: {} as never, library: {} as never, settings: () => ({}) as never, save: async () => {} });
    const format = { id: "test-format", name: "Test", description: "", run: async () => {} };
    host.addExportFormat(format);
    expect(portExportFormats).toContain(format);
  });
});
