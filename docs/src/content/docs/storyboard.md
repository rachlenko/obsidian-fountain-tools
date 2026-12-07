---
title: "Storyboard"
description: "Write shots in a script with storyboard tags, and generate the storyboard.json that cartoon_studio renders."
---

A script can carry a storyboard: tags written as Fountain notes that start with `@`. Notes never print, so the script stays a script. **Generate storyboard** turns the tags into `<script>.storyboard.json`, in the format cartoon_studio's `story` command writes and renders:

```json
{
  "title": "The Disco Droids",
  "shots": [
    { "image_prompt": "…", "motion_prompt": "…" }
  ]
}
```

It works on `.fountain` files and on notes with a ` ```fountain ` block. Run it from the command palette, the clapperboard button in a script's header, or a file's right-click menu. The file is saved next to the script, or in the **Storyboard folder** set in the plugin's settings, and is written again each time.

**New storyboard** makes a `Storyboard.fountain` with every tag filled in as an example, ready to rewrite.

## Help while writing

Tags are checked as you type, in `.fountain` files and in a note's ` ```fountain ` block:

- **Completion.** Type `[[@` for the list of tags, each with what it does and an example. Pick one and the tag is written, with the cursor where its text goes. After `@wear`, `@hair`, `@makeup` or `@char` the list has the characters; after `[[@wear ANNA: ` it has ANNA's outfits from her cast note (`@hair` her hairstyles, `@makeup` her makeup). Russian keys complete too (`[[@од` → `@одежда`).
- **Colours.** Each tag is coloured by what it does: blue for the shot and its picture (`@shot`, `@image`), orange for motion (`@motion`, `@camera`, `@sound`), green for where (`@set`, `@light`, `@title`), purple for who (`@char`, `@wear`, `@hair`, `@makeup`). Hover over a tag to see what it does.
- **Mistakes.** A tag that won't do what it looks like is red and underlined, and hovering it says why: a key that isn't a tag, `@motion` outside a shot, `@wear` for a character with no cast note or `@char`, an outfit the cast note doesn't have, and the other storyboard warnings.

## Rendering the video

On a computer, set **cartoon_studio folder** (Settings → Fountain Tools → Storyboard) to the folder with `studio.py`. Then **Render storyboard video** (the film button in a script's header and in the ribbon, or the command) does it all:

1. saves `<script>.storyboard.json`;
2. runs `uv run studio.py story --storyboard <that file>` in the cartoon_studio folder;
3. shows which shot it's rendering in a notice;
4. says when the video is ready, in a notice and a system notification. Click either to play it.

If it fails, the notice gives studio.py's error; its whole output is in the developer console (Ctrl+Shift+I). **Stop storyboard render** stops it. **Render command** changes the command (`{storyboard}` is the file's full path, `{style}` adds `--style` when **Style** is set). On a phone, the button only saves the JSON.

## Cast notes and character sheets

A character drawn from a description alone comes out a little different in every shot. To keep one the same, give them a **cast note**: **New cast character** asks for the name and makes `Cast/<Name>.md` (the folder is **Cast folder** in the settings) with these properties:

```yaml
character: ANNA
look: a slim woman in her thirties with an oval face, big brown eyes and freckles
short: the dark-haired woman
outfit: a red t-shirt, a teal apron and blue jeans
hair: dark brown hair in a high ponytail tied with a red band
makeup:
outfits:
  rain: a yellow raincoat, blue jeans and red rubber boots
hairstyles:
  down: dark brown hair loose on her shoulders
makeups:
  stage: bright red lipstick and dark eyeliner
seed: 4242
```

`look` is what never changes; `outfit`, `hair` and `makeup` are what the character usually has, and `outfits`, `hairstyles` and `makeups` are the others, by name. Write them in English, for the picture models. `seed` is optional: the same seed draws the same sheet.

**Render character sheets** in a cast note draws the character's **sheet**: a full-figure picture on a plain grey backdrop, saved beside the note as `Anna.png` (the note shows it). Each other outfit, hairstyle and makeup is drawn as a change to that picture (`Anna - rain.png`), so the face and body stay the same. In a script, it draws every look the script's shots use. A sheet is drawn once and kept, in every storyboard: delete it to draw it again.

A cast member needs no `@char` tag: their name in a shot's action is enough. The storyboard lists the cast in each shot's picture with the sheet for what they wear there, and **Render storyboard video** draws each such shot from those sheets (with FLUX.1 Kontext), drawing any sheet that's missing first. What they wear is set with tags, scoped like `@set`:

```fountain
EXT. STREET - NIGHT

[[@wear ANNA: rain]]
[[@hair ANNA: down]]
[[@makeup ANNA: a smudged mascara]]
```

A name from the cast note picks that look; anything else is taken as a description, and gets a sheet of its own. `default` goes back to the character's own. A script's own `@char` for a cast member replaces the cast note, so its shots don't use the sheet.

## Tags

| Tag | What it does |
|---|---|
| `[[@title: The Disco Droids]]` | The storyboard's title. Without it, the title page's `Title:`, or the file name. |
| `[[@char RUSTY: a boxy rust-colored robot … \| the rust robot]]` | A character's look. The first time the name is in a shot's picture, the look goes in its place; after that, the short form after `\|` (or the look again, without one). Motion prompts use the short form, or the name. |
| `[[@set: a 1970s disco club …]]` | The setting: "The setting is …". |
| `[[@light: neon pink and cyan light tubes]]` | The lighting: "The lighting is …". |
| `[[@shot: a wide-angle shot …]]` | Starts a shot, with its framing: "The camera is …". |
| `[[@image: extra picture detail]]` | More for the image prompt. |
| `[[@motion: they sway awkwardly]]` | The motion prompt. |
| `[[@camera: slowly zooms in]]` | A camera move, in the motion prompt: "The camera slowly zooms in." |
| `[[@sound: the crowd cheers]]` | A sound, in the motion prompt. |
| `[[@wear ANNA: rain]]` | What a character wears: an outfit from their cast note by name, or a description. |
| `[[@hair ANNA: down]]` | A character's hairstyle, like `@wear`. |
| `[[@makeup ANNA: stage]]` | A character's makeup, like `@wear`. |

Russian keys work too: `@название`, `@персонаж`, `@место`, `@свет`, `@кадр`, `@картинка`, `@движение`, `@камера`, `@звук`, `@одежда` (or `@костюм`), `@причёска`, `@грим`.

`@set`, `@light`, `@wear`, `@hair` and `@makeup` written before the first scene heading hold for the whole script; after a scene heading, for that scene; inside a shot, for that shot only. A value that starts with a capital letter is taken as a whole sentence (`[[@light: The lighting is a strobe of purple and orange.]]`); one that starts in lower case gets "The setting is", "The lighting is" or "The camera is" put before it.

## Shots

A shot runs from its `@shot` tag to the next one or the next scene heading. In a shot:

- **action** is the picture: the start of the image prompt, with characters' looks put in;
- **dialogue** goes into the motion prompt, as `The rust robot, chirping softly, says "Beep... boop?"`;
- `@motion`, `@camera` and `@sound` go into the motion prompt in the order they're written.

A script with no `@shot` tags gets one shot for each scene. A shot with no motion, camera move, sound or dialogue uses its action as the motion prompt, and a notice says so. Everything outside a shot is left out, so a storyboard can follow only part of a play.

**Insert storyboard shot** and **Insert storyboard characters and setting** put a template in at the cursor.

## Example

```fountain
Title: The Disco Droids

[[@char RUSTY: a boxy rust-colored robot with large circular glowing eyes | the rust robot]]
[[@char VISOR: a sleek white-and-blue robot with a long glowing visor | the white robot]]

INT. DISCO CLUB - NIGHT

[[@set: a 1970s disco club with a glittering disco ball]]
[[@light: neon pink and cyan light tubes]]

[[@shot: a wide-angle shot capturing the robots' full bodies]]

RUSTY stands awkwardly next to VISOR on a checkered dance floor.

[[@motion: RUSTY and VISOR shift their weight awkwardly]]
[[@camera: slowly zooms in on their faces]]

RUSTY
(chirping softly)
Beep... boop?
```
