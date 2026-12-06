/**
 * Storyboards from scripts: turns a Fountain script marked up with storyboard
 * tags into the storyboard.json that cartoon_studio renders, of the shape
 * `{ "title": …, "shots": [{ "image_prompt": …, "motion_prompt": … }] }`.
 *
 * Tags are Fountain notes that start with `@`, so they never print and the
 * script stays a script:
 *
 *   [[@title: The Disco Droids]]           storyboard title (else Title: on the title page)
 *   [[@char RUSTY: a boxy robot | the rust robot]]
 *                                          a character's look, put in place of the
 *                                          name the first time it's in a shot's image;
 *                                          the short form after `|` is used after that
 *                                          and in motion prompts
 *   [[@set: a 1970s disco club]]           setting; before any scene heading for the
 *                                          whole script, after one for that scene,
 *                                          inside a shot for that shot
 *   [[@light: neon pink light]]            lighting, scoped as @set
 *   [[@shot: a wide-angle shot]]           starts a shot, with its framing
 *   [[@image: extra picture detail]]       more image prompt text
 *   [[@motion: they sway]]                 motion prompt text
 *   [[@camera: slowly zooms in]]           camera movement, in the motion prompt
 *   [[@sound: the crowd cheers]]           sound, in the motion prompt
 *
 * In a shot, action is the image and dialogue goes into the motion prompt.
 * A script with no @shot tags makes one shot of each scene.
 */

import { parseFountain, stripCharacterExtension, type ScriptElement } from "../../fountain/parser";
import { lineAt, lineStarts } from "../../fountain/lines";
import { escapeRe, wholeWordRe, wholeWords } from "../../fountain/wholeWords";

export interface Shot {
  image_prompt: string;
  motion_prompt: string;
}

export interface Storyboard {
  title: string;
  shots: Shot[];
}

export interface StoryboardResult {
  board: Storyboard;
  /** Things the writer probably wants to fix, each naming where. */
  warnings: string[];
}

export type TagKey = "title" | "char" | "set" | "light" | "shot" | "image" | "motion" | "camera" | "sound";

export interface Tag {
  key: TagKey | string;
  /** The word between the key and the colon, such as a character's name. */
  name: string;
  value: string;
}

/** Every key a tag may use, Russian ones included, by the key it stands for. */
const KEYS: Record<string, TagKey> = {
  title: "title",
  char: "char",
  character: "char",
  set: "set",
  place: "set",
  light: "light",
  shot: "shot",
  image: "image",
  motion: "motion",
  camera: "camera",
  sound: "sound",
  "название": "title",
  "персонаж": "char",
  "место": "set",
  "свет": "light",
  "кадр": "shot",
  "картинка": "image",
  "движение": "motion",
  "камера": "camera",
  "звук": "sound",
};

const TAG_RE = /^@([\p{L}_]+)\s*([^:]*?)\s*(?::\s*([\s\S]*))?$/u;

/** A note's text as a tag, or null if it isn't one (doesn't start with `@`). */
export function parseTag(note: string): Tag | null {
  const m = TAG_RE.exec(note.trim());
  if (!m) return null;
  const raw = m[1].toLowerCase();
  return { key: KEYS[raw] ?? raw, name: m[2].trim(), value: (m[3] ?? "").trim() };
}

/** The vault path to save a script's storyboard at: next to it, or in `folder` if one is given. */
export function storyboardPath(scriptPath: string, folder: string): string {
  const slash = scriptPath.lastIndexOf("/");
  const dir = slash < 0 ? "" : scriptPath.slice(0, slash);
  const base = scriptPath.slice(slash + 1).replace(/\.[^.]+$/, "");
  const target = folder.trim().replace(/^\/+|\/+$/g, "") || dir;
  return `${target ? `${target}/` : ""}${base}.storyboard.json`;
}

// ------------------------------------------------------------------ text

const EMPHASIS_RE = /(\*{1,3}|_)(\S(?:[\s\S]*?\S)?)\1/g;

/** Text without Fountain emphasis marks and with its spaces collapsed. */
function plain(text: string): string {
  let out = text;
  for (let before = ""; before !== out; ) {
    before = out;
    out = out.replace(EMPHASIS_RE, "$2");
  }
  return out.replace(/\s+/g, " ").trim();
}

/** A capital at the start of the text and after each sentence's end (not after an ellipsis, "Beep... boop"). */
function capitalizeSentences(text: string): string {
  return text.replace(/(^|(?:^|[^.])[.!?]["”»]?\s+)(\p{Ll})/gu, (_, before: string, c: string) => before + c.toUpperCase());
}

/** The text as a sentence: capital first, full stop last unless it has an end already. */
function sentence(text: string): string {
  const t = plain(text);
  if (!t) return "";
  const ended = /[.!?…]["”»)]?$/.test(t) ? t : `${t}.`;
  return ended.charAt(0).toUpperCase() + ended.slice(1);
}

/** A value as a sentence, with `lead` before it unless it already reads as one (starts with a capital). */
function described(value: string, lead: string): string {
  const t = plain(value);
  if (!t) return "";
  return sentence(/^\p{Lu}/u.test(t) ? t : `${lead} ${t}`);
}

/** "RUSTY" → "Rusty", "MRS. GREEN" → "Mrs. Green". */
function titleCase(name: string): string {
  return name.toLowerCase().replace(/(^|[\s.-])(\p{L})/gu, (_, before: string, c: string) => before + c.toUpperCase());
}

// ------------------------------------------------------------ characters

interface Look {
  name: string;
  look: string;
  short?: string;
}

/** Puts characters' looks in place of their names: the look the first time (per `seen`), the short form after. */
function withLooks(text: string, looks: Look[], seen: Set<string>, motion: boolean): string {
  if (looks.length === 0) return text;
  const byName = new Map(looks.map((l) => [l.name.toLowerCase(), l]));
  // Longest first, so "MARY ANN" wins over "MARY".
  const names = [...looks].sort((a, b) => b.name.length - a.name.length).map((l) => escapeRe(l.name));
  let out = "";
  let at = 0;
  for (const match of wholeWords(text, wholeWordRe(names.join("|")))) {
    // Only the name as written in capitals or as a name ("RUSTY", "Rusty"), not a word ("rusty").
    if (!/^\p{Lu}/u.test(match.text)) continue;
    const look = byName.get(match.text.toLowerCase());
    if (!look) continue;
    const key = look.name.toLowerCase();
    const said = motion ? (look.short ?? titleCase(look.name)) : seen.has(key) ? (look.short ?? look.look) : look.look;
    seen.add(key);
    out += text.slice(at, match.index) + said;
    at = match.index + match.text.length;
  }
  return out + text.slice(at);
}

// ------------------------------------------------------------------ shots

interface Scope {
  set: string;
  light: string;
}

interface ShotDraft {
  /** 1-based, for warnings. */
  number: number;
  line: number;
  camera: string;
  /** The setting and light of the scene (or script) the shot is in. */
  scene: Scope;
  /** The shot's own, which win over the scene's. */
  scope: Partial<Scope>;
  action: string[];
  image: string[];
  /** Motion prompt sentences, in script order, before looks are put in. */
  motion: string[];
}

type Event = { line: number; order: 0; tag: Tag } | { line: number; order: 1; element: ScriptElement };

interface Speech {
  speaker: string;
  paren: string;
}

const ACTION_TYPES = new Set(["action", "preface", "preface_list_item"]);

/** The storyboard of a script, from its storyboard tags. `fallbackTitle` is used if the script names none. */
export function buildStoryboard(source: string, fallbackTitle: string): StoryboardResult {
  const text = source.replace(/\r\n/g, "\n");
  const script = parseFountain(text);
  const starts = lineStarts(text);
  const warnings: string[] = [];
  const where = (line: number) => `line ${line + 1}`;

  const events: Event[] = [];
  const looks: Look[] = [];
  let titleTag = "";
  for (const span of script.spans) {
    if (span.kind !== "note") continue;
    const tag = parseTag(text.slice(span.from + 2, span.to - 2).replace(/\s+/g, " "));
    if (!tag) continue;
    const line = lineAt(starts, span.from);
    if (tag.key === "char") {
      const [look, short] = tag.value.split("|").map((s) => plain(s));
      if (!tag.name || !look) warnings.push(`${where(line)}: @char needs a name and a look, as [[@char NAME: what they look like]].`);
      else looks.push({ name: stripCharacterExtension(tag.name), look, short: short || undefined });
    } else if (tag.key === "title") titleTag = plain(tag.value);
    else events.push({ line, order: 0, tag });
  }
  for (const element of script.elements) events.push({ line: element.line, order: 1, element });
  events.sort((a, b) => a.line - b.line || a.order - b.order);

  const explicit = events.some((e) => e.order === 0 && e.tag.key === "shot");
  const global: Scope = { set: "", light: "" };
  let scene: Scope | null = null;
  let shot: ShotDraft | null = null;
  let speech: Speech | null = null;
  const drafts: ShotDraft[] = [];

  const open = (line: number, camera: string) => {
    shot = { number: drafts.length + 1, line, camera, scene: scene ?? global, scope: {}, action: [], image: [], motion: [] };
    drafts.push(shot);
  };

  for (const event of events) {
    if (event.order === 1) {
      const el = event.element;
      if (el.type === "scene_heading") {
        scene = { ...global };
        shot = null;
        if (!explicit) open(el.line, "");
        continue;
      }
      const current = shot as ShotDraft | null;
      if (!current) continue;
      if (ACTION_TYPES.has(el.type)) current.action.push(plain(el.text));
      else if (el.type === "character") speech = { speaker: stripCharacterExtension(el.text.replace(/\^$/, "").trim()), paren: "" };
      else if (el.type === "parenthetical" && speech) speech.paren = plain(el.text.replace(/^\(|\)$/g, ""));
      else if (el.type === "dialogue" && speech) {
        const paren = speech.paren ? `, ${speech.paren},` : "";
        current.motion.push(`${titleCase(speech.speaker)}${paren} says "${plain(el.text)}"`);
        speech.paren = "";
      }
      continue;
    }

    const { tag, line } = event;
    const current = shot as ShotDraft | null;
    switch (tag.key) {
      case "shot":
        open(line, tag.value);
        break;
      case "set":
      case "light": {
        const into: Partial<Scope> = current ? current.scope : (scene ?? global);
        into[tag.key] = tag.value;
        break;
      }
      case "image":
      case "motion":
      case "camera":
      case "sound":
        if (!current) {
          warnings.push(`${where(line)}: @${tag.key} is outside a shot, so it's left out.`);
          break;
        }
        if (tag.key === "image") current.image.push(sentence(tag.value));
        else if (tag.key === "camera") current.motion.push(described(tag.value, "The camera"));
        else current.motion.push(sentence(tag.value));
        break;
      default:
        warnings.push(`${where(line)}: @${tag.key} isn't a storyboard tag, so it's left out.`);
    }
  }

  const shots: Shot[] = [];
  for (const draft of drafts) {
    const set = draft.scope.set ?? draft.scene.set;
    const light = draft.scope.light ?? draft.scene.light;
    const seen = new Set<string>();
    const action = draft.action.filter(Boolean).join(" ");
    const image = [
      action,
      ...draft.image,
      described(set, "The setting is"),
      described(light, "The lighting is"),
      described(draft.camera, "The camera is"),
    ]
      .filter(Boolean)
      .map((part) => withLooks(part, looks, seen, false))
      .join(" ");
    let motion = draft.motion.filter(Boolean).join(" ");
    if (!motion) {
      warnings.push(`Shot ${draft.number} (${where(draft.line)}) has no motion, camera move, sound or dialogue; its action is used as the motion prompt.`);
      motion = action;
    }
    motion = withLooks(motion, looks, new Set(), true);
    if (!image) {
      warnings.push(`Shot ${draft.number} (${where(draft.line)}) has nothing to picture, so it's left out.`);
      continue;
    }
    shots.push({ image_prompt: capitalizeSentences(image), motion_prompt: capitalizeSentences(motion) });
  }

  if (shots.length === 0 && drafts.length === 0) warnings.push("No shots: add [[@shot]] tags, or scene headings for a shot each.");
  const title = titleTag || plain(script.titleValues.title?.join(" ") ?? "") || fallbackTitle;
  return { board: { title, shots }, warnings };
}

/** A new storyboard script to fill in: title, characters, setting and two shots, every tag shown once. */
export function newStoryboardScript(title: string): string {
  return `Title: ${title}

[[@char HERO: a small round orange robot with big blue eyes and stubby legs | the orange robot]]
[[@char FRIEND: a tall thin silver robot with a red antenna | the silver robot]]

INT. PLACE - NIGHT

[[@set: where it happens and what it looks like]]
[[@light: the lighting of the whole scene]]

[[@shot: a wide-angle shot capturing both robots' full bodies]]

HERO stands next to FRIEND. Write what we see in the first frame.

[[@motion: HERO and FRIEND turn toward each other]]
[[@camera: slowly zooms in]]

HERO
(softly)
Hello?

[[@shot: a close-up of the silver robot]]
[[@light: warm golden light from one side]]

FRIEND tilts its head.

[[@motion: FRIEND's antenna blinks twice]]
[[@sound: a soft electronic chime]]
`;
}