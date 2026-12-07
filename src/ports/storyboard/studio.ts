/**
 * Talking to cartoon_studio's studio.py: the command line that renders a
 * storyboard, and what its output lines say. Pure, so it's tested without
 * running anything; render.ts runs the command.
 */

/** The command run in the studio folder; {storyboard} is the storyboard's full path, {style} the style (or nothing). */
export const DEFAULT_COMMAND = "uv run studio.py story --storyboard {storyboard} {style}";

/** The command that draws character sheets only: studio.py's `cast` in place of `story --storyboard`. */
export function sheetsCommand(command: string): string {
  const c = command.trim() || DEFAULT_COMMAND;
  const story = /\bstory\s+--storyboard\b/;
  return story.test(c) ? c.replace(story, "cast") : "uv run studio.py cast {storyboard} {style}";
}

/** Splits a command line into words, keeping "quoted words" together. */
export function splitCommand(command: string): string[] {
  const words: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  for (const m of command.matchAll(re)) words.push(m[1] ?? m[2] ?? m[3]);
  return words;
}

/**
 * The program and arguments to run for a storyboard. Placeholders are put in
 * as whole arguments, so paths with spaces need no quoting; {style} with no
 * style is left out, and with one becomes `--style <name>`.
 */
export function studioCommand(command: string, storyboard: string, style: string): { program: string; args: string[] } {
  const words: string[] = [];
  for (const word of splitCommand(command.trim() || DEFAULT_COMMAND)) {
    if (word === "{style}") {
      if (style.trim()) words.push("--style", style.trim());
    } else words.push(word.split("{storyboard}").join(storyboard));
  }
  const [program = "", ...args] = words;
  return { program, args };
}

export type StudioEvent =
  | { kind: "storyboard"; title: string; shots: number; dir: string }
  | { kind: "shot"; shot: number; shots: number }
  | { kind: "sheet"; sheet: number; sheets: number; what: string }
  | { kind: "sheets"; drawn: number }
  | { kind: "final"; path: string }
  | { kind: "unjoined" }
  | { kind: "error"; message: string };

/** What a line of studio.py's output says, if it's one of the lines worth telling. */
export function readStudioLine(line: string): StudioEvent | null {
  const text = line.trim();
  let m = /^storyboard: (.*) \((\d+) shots?\) -> (.+)$/.exec(text);
  if (m) return { kind: "storyboard", title: m[1], shots: Number(m[2]), dir: m[3].replace(/[\\/]storyboard\.json$/, "") };
  m = /^shot (\d+)\/(\d+):/.exec(text);
  if (m) return { kind: "shot", shot: Number(m[1]), shots: Number(m[2]) };
  m = /^sheet (\d+)\/(\d+): (.*)$/.exec(text);
  if (m) return { kind: "sheet", sheet: Number(m[1]), sheets: Number(m[2]), what: m[3] };
  m = /^sheets: (\d+) drawn/.exec(text);
  if (m) return { kind: "sheets", drawn: Number(m[1]) };
  m = /^final: (.+)$/.exec(text);
  if (m) return { kind: "final", path: m[1] };
  if (/^ffmpeg not found/.test(text)) return { kind: "unjoined" };
  m = /^error: (.+)$/.exec(text);
  if (m) return { kind: "error", message: m[1] };
  return null;
}
