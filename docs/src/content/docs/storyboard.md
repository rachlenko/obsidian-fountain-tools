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

## Rendering the video

On a computer, set **cartoon_studio folder** (Settings → Fountain Tools → Storyboard) to the folder with `studio.py`. Then **Render storyboard video** (the film button in a script's header and in the ribbon, or the command) does it all:

1. saves `<script>.storyboard.json`;
2. runs `uv run studio.py story --storyboard <that file>` in the cartoon_studio folder;
3. shows which shot it's rendering in a notice;
4. says when the video is ready, in a notice and a system notification. Click either to play it.

If it fails, the notice gives studio.py's error; its whole output is in the developer console (Ctrl+Shift+I). **Stop storyboard render** stops it. **Render command** changes the command (`{storyboard}` is the file's full path, `{style}` adds `--style` when **Style** is set). On a phone, the button only saves the JSON.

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

Russian keys work too: `@название`, `@персонаж`, `@место`, `@свет`, `@кадр`, `@картинка`, `@движение`, `@камера`, `@звук`.

`@set` and `@light` written before the first scene heading hold for the whole script; after a scene heading, for that scene; inside a shot, for that shot only. A value that starts with a capital letter is taken as a whole sentence (`[[@light: The lighting is a strobe of purple and orange.]]`); one that starts in lower case gets "The setting is", "The lighting is" or "The camera is" put before it.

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
