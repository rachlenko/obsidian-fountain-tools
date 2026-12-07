/**
 * Cast notes: one Markdown note per character, in the cast folder, with the
 * character's look in its properties. cartoon_studio draws a character sheet
 * for each (a picture beside the note, with the note's name) and draws the
 * character from it in every shot, so they stay the same from shot to shot.
 * Other outfits, hairstyles and makeup are changes to that sheet.
 *
 *   ---
 *   character: ANNA
 *   look: a slim woman in her thirties, oval face, brown eyes, freckles
 *   short: the dark-haired woman
 *   outfit: a red t-shirt, a teal apron and blue jeans
 *   hair: dark brown hair in a high ponytail with a red band
 *   makeup:
 *   outfits:
 *     rain: a yellow raincoat and red rubber boots
 *   hairstyles:
 *     down: dark brown hair loose on her shoulders
 *   makeups:
 *     stage: bright red lipstick and dark eyeliner
 *   seed: 4242
 *   ---
 */

import type { CastMember } from "./storyboard";

const text = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : typeof value === "number" ? String(value) : "");

/** A map of named choices from a property: `{ rain: "a yellow raincoat" }`. Blank ones are left out. */
function choices(value: unknown, own: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (text(own)) out.default = text(own);
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) if (text(v) && key.trim()) out[key.trim()] = text(v);
  }
  return out;
}

/** A seed from the name, so a sheet drawn again comes out the same without one set. */
export function nameSeed(name: string): number {
  let h = 2166136261;
  for (const c of name.toUpperCase()) h = Math.imul(h ^ c.codePointAt(0)!, 16777619) >>> 0;
  return h % 1_000_000_000;
}

/**
 * A cast member from a cast note's properties, or the reason it isn't one.
 * `noteName` is the note's name, the character's name if `character` isn't
 * set; `sheet` is the full path of the picture beside the note.
 */
export function readCastNote(properties: Record<string, unknown> | undefined, noteName: string, sheet: string): { member?: CastMember; problem?: string } {
  const p = properties ?? {};
  const name = (text(p.character) || noteName).toUpperCase();
  const look = text(p.look);
  if (!look) return { problem: `${noteName} has no look property, so ${name} isn't in the cast.` };
  const seed = typeof p.seed === "number" && Number.isFinite(p.seed) ? Math.abs(Math.trunc(p.seed)) : nameSeed(name);
  return {
    member: {
      name,
      look,
      short: text(p.short) || undefined,
      outfits: choices(p.outfits, p.outfit),
      hairstyles: choices(p.hairstyles, p.hair),
      makeup: choices(p.makeups, p.makeup),
      seed,
      sheet,
    },
  };
}

/** A new cast note for a character: every property, to fill in, in English for the picture models. */
export function newCastNote(name: string): string {
  const file = name.replace(/[\\/:*?"<>|#^[\]]+/g, " ").trim();
  return `---
character: ${name.toUpperCase()}
look: what never changes, in English - age, build, face, eyes, skin, height
short: a short name for them, such as the tall woman
outfit: what they usually wear
hair: their usual hairstyle and hair color
makeup:
outfits:
  rain: another outfit, used with [[@wear ${name.toUpperCase()}: rain]]
hairstyles:
  down: another hairstyle, used with [[@hair ${name.toUpperCase()}: down]]
makeups:
  stage: other makeup, used with [[@makeup ${name.toUpperCase()}: stage]]
---

Run **Render character sheets** to draw ${name.toUpperCase()} and every outfit, hairstyle and makeup above. Draw again by deleting a picture and rendering.

![[${file}.png]]
`;
}
