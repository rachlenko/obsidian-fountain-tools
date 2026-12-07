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
 *   [[@wear ANNA: rain]]                   what a character wears: a cast note's outfit
 *                                          by name, or a description; scoped as @set
 *   [[@hair ANNA: down]]                   hairstyle, as @wear
 *   [[@makeup ANNA: stage]]                makeup, as @wear
 *
 * Characters can also come from cast notes (see cast.ts): a look kept once,
 * with a character sheet picture that keeps them the same in every shot.
 * A shot lists the cast in its picture, each with the sheet for what they
 * wear there, for cartoon_studio to draw them from.
 *
 * In a shot, action is the image and dialogue goes into the motion prompt.
 * A script with no @shot tags makes one shot of each scene.
 */

import { parseFountain, stripCharacterExtension, type ScriptElement } from "../../fountain/parser";
import { lineAt, lineStarts } from "../../fountain/lines";
import { escapeRe, wholeWordRe, wholeWords } from "../../fountain/wholeWords";

/** A cast member in a shot's picture: the sheet to draw them from, and how it differs from their own. */
export interface ShotCharacter {
  name: string;
  sheet: string;
  /** What's changed from the cast note's own look, such as `outfit: a yellow raincoat`; none for the sheet itself. */
  changes: string[];
}

export interface Shot {
  image_prompt: string;
  motion_prompt: string;
  characters?: ShotCharacter[];
}

/** A cast member as the storyboard gives them to cartoon_studio. */
export interface BoardCharacter {
  /** Their whole look, as drawn on their sheet. */
  description: string;
  sheet: string;
  seed: number;
  /** Sheets in other clothes, hair or makeup, made from the main one. */
  variants?: { sheet: string; changes: string[] }[];
}

export interface Storyboard {
  title: string;
  characters?: Record<string, BoardCharacter>;
  shots: Shot[];
}

/** A warning at a line of the script (0-based), to mark it there. */
export interface Issue {
  line: number;
  message: string;
}

export interface StoryboardResult {
  board: Storyboard;
  /** Things the writer probably wants to fix, each naming where. */
  warnings: string[];
  /** The warnings that are about one line, by line. */
  issues: Issue[];
}

/** A character from a cast note (see cast.ts). Outfits, hairstyles and makeup by name; "default" is their own. */
export interface CastMember {
  name: string;
  look: string;
  short?: string;
  outfits: Record<string, string>;
  hairstyles: Record<string, string>;
  makeup: Record<string, string>;
  seed: number;
  /** Full path of the character sheet picture. Sheets for other looks go beside it. */
  sheet: string;
}

export type Aspect = "wear" | "hair" | "makeup";
export const ASPECTS: readonly Aspect[] = ["wear", "hair", "makeup"];
/** Where a cast member keeps each aspect's choices, and what an edit calls it. */
export const ASPECT_SET = { wear: "outfits", hair: "hairstyles", makeup: "makeup" } as const;
const ASPECT_WORD: Record<Aspect, string> = { wear: "outfit", hair: "hairstyle", makeup: "makeup" };

export type TagKey = "title" | "char" | "set" | "light" | "shot" | "image" | "motion" | "camera" | "sound" | Aspect;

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
  wear: "wear",
  outfit: "wear",
  hair: "hair",
  makeup: "makeup",
  "название": "title",
  "персонаж": "char",
  "место": "set",
  "свет": "light",
  "кадр": "shot",
  "картинка": "image",
  "движение": "motion",
  "камера": "camera",
  "звук": "sound",
  "одежда": "wear",
  "костюм": "wear",
  "причёска": "hair",
  "прическа": "hair",
  "грим": "makeup",
};

/** Every word a tag may start with, by the key it stands for. */
export function tagWords(): Map<TagKey, string[]> {
  const words = new Map<TagKey, string[]>();
  for (const [word, key] of Object.entries(KEYS)) words.set(key, [...(words.get(key) ?? []), word]);
  return words;
}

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

/** A character as the script knows them: from an @char tag, or from the cast. */
interface Person {
  name: string;
  look: string;
  short?: string;
  /** For a cast member; a character from an @char tag has none. */
  member?: CastMember;
}

/** What scope says a character wears, as written: a cast note's choice by name, or a description. */
type Dress = Partial<Record<Aspect, string>>;

/**
 * Puts characters' looks in place of their names: the look the first time (per `seen`), the short form after.
 * `seen` gets every character named, by lower-case name.
 */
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

/** A cast member's choice for an aspect: one of theirs by name (any case), or null. */
export function castChoice(member: CastMember, aspect: Aspect, value: string): { key: string; text: string } | null {
  const set = member[ASPECT_SET[aspect]];
  const wanted = value.trim().toLowerCase();
  for (const [key, text] of Object.entries(set)) if (key.toLowerCase() === wanted) return { key, text };
  return null;
}

/** A whole look: features, hair, clothes and makeup, as one description. */
export function describeLook(look: string, hair: string, outfit: string, makeup: string): string {
  const wearing = outfit && !/^wearing\b/i.test(outfit) ? `wearing ${outfit}` : outfit;
  return [look, hair, wearing, makeup].map((part) => plain(part).replace(/[.,;]+$/, "")).filter(Boolean).join(", ");
}

/** A name for a look in a file name: the choice's own name, or its description shortened. */
function fileLabel(text: string): string {
  return text.replace(/[\\/:*?"<>|#^[\]]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40).trim();
}

/** The sheet for a look other than a cast member's own, beside their sheet: `Anna - rain, down.png`. */
export function variantSheet(sheet: string, labels: string[]): string {
  if (labels.length === 0) return sheet;
  const dot = sheet.lastIndexOf(".");
  const base = dot > sheet.lastIndexOf("/") && dot > sheet.lastIndexOf("\\") ? sheet.slice(0, dot) : sheet;
  return `${base} - ${labels.join(", ")}.png`;
}

/** How a character looks in a shot, with what scope says they wear. */
function dressed(person: Person, dress: Dress | undefined): { look: string; sheet?: string; changes: string[] } {
  const member = person.member;
  if (!member) {
    const extra = dress ? describeLook("", dress.hair ?? "", dress.wear ?? "", dress.makeup ?? "") : "";
    return { look: extra ? `${person.look}, ${extra}` : person.look, changes: [] };
  }
  const texts: Record<Aspect, string> = { wear: member.outfits.default ?? "", hair: member.hairstyles.default ?? "", makeup: member.makeup.default ?? "" };
  const changes: string[] = [];
  const labels: string[] = [];
  for (const aspect of ASPECTS) {
    const value = dress?.[aspect];
    if (!value || value.trim().toLowerCase() === "default") continue;
    const choice = castChoice(member, aspect, value);
    const text = choice ? choice.text : plain(value);
    if (text === texts[aspect]) continue;
    texts[aspect] = text;
    changes.push(`${ASPECT_WORD[aspect]}: ${text}`);
    labels.push(choice ? choice.key : fileLabel(text));
  }
  return { look: describeLook(member.look, texts.hair, texts.wear, texts.makeup), sheet: variantSheet(member.sheet, labels), changes };
}

/** A cast member as the storyboard gives them, with their own look. */
export function boardCharacter(member: CastMember): BoardCharacter {
  return {
    description: describeLook(member.look, member.hairstyles.default ?? "", member.outfits.default ?? "", member.makeup.default ?? ""),
    sheet: member.sheet,
    seed: member.seed,
  };
}

/** Every other look a cast member has, one change each, for their sheets to be drawn ahead. */
export function castVariants(member: CastMember): { sheet: string; changes: string[] }[] {
  const variants: { sheet: string; changes: string[] }[] = [];
  for (const aspect of ASPECTS) {
    for (const key of Object.keys(member[ASPECT_SET[aspect]])) {
      if (key.toLowerCase() === "default") continue;
      const { sheet, changes } = dressed({ name: member.name, look: member.look, member }, { [aspect]: key });
      if (sheet && changes.length > 0) variants.push({ sheet, changes });
    }
  }
  return variants;
}

// ------------------------------------------------------------------ shots

interface Scope {
  set: string;
  light: string;
  /** What characters wear, by lower-case name. */
  dress: Map<string, Dress>;
}

interface ShotDraft {
  /** 1-based, for warnings. */
  number: number;
  line: number;
  camera: string;
  /** The setting, light and dress of the scene (or script) the shot is in. */
  scene: Scope;
  /** The shot's own, which win over the scene's. */
  scope: { set?: string; light?: string; dress: Map<string, Dress> };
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

const copyScope = (scope: Scope): Scope => ({ set: scope.set, light: scope.light, dress: new Map([...scope.dress].map(([k, v]) => [k, { ...v }])) });

/**
 * The storyboard of a script, from its storyboard tags. `fallbackTitle` is
 * used if the script names none; `cast` are the characters from cast notes,
 * which the script's own @char tags replace.
 */
export function buildStoryboard(source: string, fallbackTitle: string, cast: readonly CastMember[] = []): StoryboardResult {
  const text = source.replace(/\r\n/g, "\n");
  const script = parseFountain(text);
  const starts = lineStarts(text);
  const warnings: string[] = [];
  const issues: Issue[] = [];
  const where = (line: number) => `line ${line + 1}`;
  const warnAt = (line: number, message: string) => {
    warnings.push(`${where(line)}: ${message}`);
    issues.push({ line, message });
  };

  const people = new Map<string, Person>(cast.map((m) => [m.name.toLowerCase(), { name: m.name, look: m.look, short: m.short, member: m }]));
  const events: Event[] = [];
  let titleTag = "";
  for (const span of script.spans) {
    if (span.kind !== "note") continue;
    const tag = parseTag(text.slice(span.from + 2, span.to - 2).replace(/\s+/g, " "));
    if (!tag) continue;
    const line = lineAt(starts, span.from);
    if (tag.key === "char") {
      const [look, short] = tag.value.split("|").map((s) => plain(s));
      const name = stripCharacterExtension(tag.name);
      if (!name || !look) {
        if (!name || !people.get(name.toLowerCase())?.member) warnAt(line, "@char needs a name and a look, as [[@char NAME: what they look like]], or a cast note.");
        continue;
      }
      if (people.get(name.toLowerCase())?.member) warnAt(line, `${name} has a cast note; this @char replaces it, so their shots don't use the character sheet.`);
      people.set(name.toLowerCase(), { name, look, short: short || undefined });
    } else if (tag.key === "title") titleTag = plain(tag.value);
    else events.push({ line, order: 0, tag });
  }
  for (const element of script.elements) events.push({ line: element.line, order: 1, element });
  events.sort((a, b) => a.line - b.line || a.order - b.order);

  const explicit = events.some((e) => e.order === 0 && e.tag.key === "shot");
  const global: Scope = { set: "", light: "", dress: new Map() };
  let scene: Scope | null = null;
  let shot: ShotDraft | null = null;
  let speech: Speech | null = null;
  const drafts: ShotDraft[] = [];

  const open = (line: number, camera: string) => {
    shot = { number: drafts.length + 1, line, camera, scene: scene ?? global, scope: { dress: new Map() }, action: [], image: [], motion: [] };
    drafts.push(shot);
  };

  for (const event of events) {
    if (event.order === 1) {
      const el = event.element;
      if (el.type === "scene_heading") {
        scene = copyScope(global);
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
        const into = current ? current.scope : (scene ?? global);
        into[tag.key] = tag.value;
        break;
      }
      case "wear":
      case "hair":
      case "makeup": {
        const name = stripCharacterExtension(tag.name);
        const person = people.get(name.toLowerCase());
        if (!name || !tag.value) {
          warnAt(line, `@${tag.key} needs a character and what they wear, as [[@${tag.key} NAME: …]].`);
          break;
        }
        if (!person) {
          warnAt(line, `${name} has no @char tag or cast note, so this @${tag.key} is left out.`);
          break;
        }
        if (person.member && !/\s/.test(tag.value.trim()) && !castChoice(person.member, tag.key, tag.value) && tag.value.trim().toLowerCase() !== "default") {
          const known = Object.keys(person.member[ASPECT_SET[tag.key]]).join(", ") || "none";
          warnAt(line, `${person.name}'s cast note has no ${ASPECT_WORD[tag.key]} called "${tag.value.trim()}" (theirs: ${known}), so it's read as a description.`);
        }
        const dress = (current ? current.scope : (scene ?? global)).dress;
        const key = person.name.toLowerCase();
        dress.set(key, { ...dress.get(key), [tag.key]: tag.value });
        break;
      }
      case "image":
      case "motion":
      case "camera":
      case "sound":
        if (!current) {
          warnAt(line, `@${tag.key} is outside a shot, so it's left out.`);
          break;
        }
        if (tag.key === "image") current.image.push(sentence(tag.value));
        else if (tag.key === "camera") current.motion.push(described(tag.value, "The camera"));
        else current.motion.push(sentence(tag.value));
        break;
      default:
        warnAt(line, `@${tag.key} isn't a storyboard tag, so it's left out.`);
    }
  }

  const shots: Shot[] = [];
  const used = new Map<string, CastMember>();
  for (const draft of drafts) {
    const set = draft.scope.set ?? draft.scene.set;
    const light = draft.scope.light ?? draft.scene.light;
    const looks = new Map<string, { look: Look; sheet?: string; changes: string[]; member?: CastMember }>();
    for (const [key, person] of people) {
      const dress = { ...draft.scene.dress.get(key), ...draft.scope.dress.get(key) };
      const d = dressed(person, dress);
      looks.set(key, { look: { name: person.name, look: d.look, short: person.short }, sheet: d.sheet, changes: d.changes, member: person.member });
    }
    const lookList = [...looks.values()].map((l) => l.look);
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
      .map((part) => withLooks(part, lookList, seen, false))
      .join(" ");
    let motion = draft.motion.filter(Boolean).join(" ");
    if (!motion) {
      warnings.push(`Shot ${draft.number} (${where(draft.line)}) has no motion, camera move, sound or dialogue; its action is used as the motion prompt.`);
      issues.push({ line: draft.line, message: `Shot ${draft.number} has no motion, camera move, sound or dialogue; its action is used as the motion prompt.` });
      motion = action;
    }
    motion = withLooks(motion, lookList, new Set(), true);
    if (!image) {
      warnings.push(`Shot ${draft.number} (${where(draft.line)}) has nothing to picture, so it's left out.`);
      issues.push({ line: draft.line, message: `Shot ${draft.number} has nothing to picture, so it's left out.` });
      continue;
    }
    const out: Shot = { image_prompt: capitalizeSentences(image), motion_prompt: capitalizeSentences(motion) };
    const inPicture: ShotCharacter[] = [];
    for (const key of seen) {
      const l = looks.get(key);
      if (!l?.member || !l.sheet) continue;
      used.set(key, l.member);
      inPicture.push({ name: l.member.name, sheet: l.sheet, changes: l.changes });
    }
    if (inPicture.length > 0) out.characters = inPicture;
    shots.push(out);
  }

  if (shots.length === 0 && drafts.length === 0) warnings.push("No shots: add [[@shot]] tags, or scene headings for a shot each.");
  const title = titleTag || plain(script.titleValues.title?.join(" ") ?? "") || fallbackTitle;
  const board: Storyboard = { title, shots };
  if (used.size > 0) board.characters = Object.fromEntries([...used.values()].map((m) => [m.name, boardCharacter(m)]));
  return { board, warnings, issues };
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