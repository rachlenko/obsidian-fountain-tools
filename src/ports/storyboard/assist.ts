/**
 * Help with storyboard tags while writing: what to complete after `[[@`, and
 * what each tag in a script means or gets wrong, for marks on screen. Pure;
 * editor.ts puts it in the editors.
 */

import { parseFountain } from "../../fountain/parser";
import { lineAt, lineStarts } from "../../fountain/lines";
import { ASPECT_SET, type Aspect, buildStoryboard, type CastMember, parseTag, type TagKey, tagWords } from "./storyboard";

export interface TagHelp {
  key: TagKey;
  /** What it does, in one line. */
  about: string;
  /** Whether it takes a character's name before the colon. */
  named: boolean;
  example: string;
  /** For the colours of marks: who, where, the shot, or its motion. */
  group: "who" | "where" | "shot" | "motion";
}

export const TAG_HELP: readonly TagHelp[] = [
  { key: "shot", about: "Starts a shot, with its framing. Action after it is the picture.", named: false, example: "[[@shot: a wide shot of the whole kitchen]]", group: "shot" },
  { key: "motion", about: "What moves in the shot, for the video.", named: false, example: "[[@motion: she pours the coffee slowly]]", group: "motion" },
  { key: "camera", about: "How the camera moves in the shot.", named: false, example: "[[@camera: slowly zooms in]]", group: "motion" },
  { key: "sound", about: "What we hear in the shot.", named: false, example: "[[@sound: rain drums on the window]]", group: "motion" },
  { key: "image", about: "More picture detail for the shot.", named: false, example: "[[@image: steam rises from the mug]]", group: "shot" },
  { key: "set", about: "Where it happens: for the script before the first scene, the scene after a heading, or one shot.", named: false, example: "[[@set: a small cosy kitchen with yellow walls]]", group: "where" },
  { key: "light", about: "The lighting, scoped like @set.", named: false, example: "[[@light: a single warm lamp at night]]", group: "where" },
  { key: "char", about: "A character's look, in place of their name. Not needed for a character with a cast note.", named: true, example: "[[@char ANNA: a slim woman with a dark ponytail | the woman]]", group: "who" },
  { key: "wear", about: "What a character wears: an outfit from their cast note by name, or a description. Scoped like @set.", named: true, example: "[[@wear ANNA: rain]]", group: "who" },
  { key: "hair", about: "A character's hairstyle, like @wear.", named: true, example: "[[@hair ANNA: down]]", group: "who" },
  { key: "makeup", about: "A character's makeup, like @wear.", named: true, example: "[[@makeup ANNA: stage]]", group: "who" },
  { key: "title", about: "The storyboard's title, if not the title page's.", named: false, example: "[[@title: Out of Milk]]", group: "where" },
];

export const helpFor = (key: string): TagHelp | undefined => TAG_HELP.find((t) => t.key === key);

export interface Suggestion {
  label: string;
  detail?: string;
  info?: string;
  /** Text to put in place of what's typed. */
  insert: string;
  /** Where the cursor goes after, from the start of `insert`. */
  cursor: number;
}

export interface Suggestions {
  /** Where the typed text being replaced starts, as an offset into `before`. */
  from: number;
  items: Suggestion[];
}

export interface AssistContext {
  /** Names in the script: cues and @char tags. */
  names: string[];
  cast: readonly CastMember[];
}

const KEY_RE = /\[\[@([\p{L}_]*)$/u;
const NAME_RE = /\[\[@([\p{L}_]+)\s+([^\]:]*)$/u;
const CHOICE_RE = /\[\[@([\p{L}_]+)\s+([^\]:]+?)\s*:\s*([^\]]*)$/u;

function keyOf(word: string): TagKey | undefined {
  const w = word.toLowerCase();
  for (const [key, words] of tagWords()) if (words.includes(w)) return key;
  return undefined;
}

/** What to complete at the cursor: `before` is the line up to it, `after` the rest of the line. */
export function suggest(before: string, after: string, context: AssistContext): Suggestions | null {
  const closed = after.startsWith("]]");
  const close = closed ? "" : "]]";

  let m = KEY_RE.exec(before);
  if (m) {
    const typed = m[1].toLowerCase();
    const items: Suggestion[] = [];
    for (const [key, words] of tagWords()) {
      const help = helpFor(key);
      if (!help) continue;
      // The English word, or the Russian one when that's what's being typed.
      const word = words.find((w) => typed && w.startsWith(typed) && /\p{Script=Cyrillic}/u.test(w)) ?? words.find((w) => w.startsWith(typed)) ?? (typed ? undefined : words[0]);
      if (!word || (typed && !word.startsWith(typed))) continue;
      const insert = help.named ? `${word} ` : `${word}: ${close}`;
      items.push({ label: `@${word}`, detail: help.about, info: help.example, insert, cursor: help.named ? insert.length : word.length + 2 });
    }
    return items.length ? { from: before.length - m[1].length, items } : null;
  }

  m = CHOICE_RE.exec(before);
  if (m) {
    const key = keyOf(m[1]);
    if (key !== "wear" && key !== "hair" && key !== "makeup") return null;
    const member = context.cast.find((c) => c.name.toLowerCase() === m![2].trim().toLowerCase());
    if (!member) return null;
    const typed = m[3].toLowerCase();
    const items = Object.entries(member[ASPECT_SET[key as Aspect]])
      .filter(([choice]) => choice.toLowerCase().startsWith(typed))
      .map(([choice, text]) => ({ label: choice, detail: text, insert: `${choice}${close}`, cursor: choice.length + close.length }));
    return items.length ? { from: before.length - m[3].length, items } : null;
  }

  m = NAME_RE.exec(before);
  if (m) {
    const key = keyOf(m[1]);
    if (!key || !helpFor(key)?.named) return null;
    const typed = m[2].trim().toUpperCase();
    const castNames = new Set(context.cast.map((c) => c.name));
    // @char is for characters without a cast note.
    const names = key === "char" ? context.names.filter((n) => !castNames.has(n)) : [...new Set([...castNames, ...context.names])];
    const items = names
      .filter((n) => n.startsWith(typed))
      .sort()
      .map((n) => ({ label: n, detail: castNames.has(n) ? "cast note" : "in the script", insert: `${n}: `, cursor: n.length + 2 }));
    return items.length ? { from: before.length - m[2].length, items } : null;
  }
  return null;
}

export interface TagMark {
  from: number;
  to: number;
  /** A valid tag's group, for its colour, or "bad". */
  kind: TagHelp["group"] | "bad";
  /** Shown on hover: what the tag does, or what's wrong. */
  message: string;
}

/** Marks for every storyboard tag in a script: what each is, and the storyboard's warnings at their lines. */
export function tagMarks(source: string, cast: readonly CastMember[]): TagMark[] {
  const script = parseFountain(source);
  const starts = lineStarts(source);
  const tags: { from: number; to: number; line: number; key: string }[] = [];
  for (const span of script.spans) {
    if (span.kind !== "note") continue;
    const tag = parseTag(source.slice(span.from + 2, span.to - 2).replace(/\s+/g, " "));
    if (tag) tags.push({ from: span.from, to: span.to, line: lineAt(starts, span.from), key: tag.key });
  }
  if (tags.length === 0) return [];

  const byLine = new Map<number, string[]>();
  for (const issue of buildStoryboard(source, "", cast).issues) byLine.set(issue.line, [...(byLine.get(issue.line) ?? []), issue.message]);
  const marks: TagMark[] = [];
  for (const tag of tags) {
    const help = helpFor(tag.key);
    const problems = byLine.get(tag.line);
    if (!help) marks.push({ from: tag.from, to: tag.to, kind: "bad", message: `@${tag.key} isn't a storyboard tag. Type [[@ for the list.` });
    else if (problems) marks.push({ from: tag.from, to: tag.to, kind: "bad", message: problems.join("\n") });
    else marks.push({ from: tag.from, to: tag.to, kind: help.group, message: `@${help.key}: ${help.about}` });
  }
  return marks;
}
