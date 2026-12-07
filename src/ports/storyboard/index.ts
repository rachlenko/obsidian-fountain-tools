/**
 * Storyboards: write shots in a script with storyboard tags (see storyboard.ts),
 * save them as the storyboard.json cartoon_studio renders, and, on the desktop,
 * run studio.py on it and say when the video is ready (render.ts).
 * Works on .fountain files and on notes with a ```fountain block.
 * Characters can be kept in cast notes (cast.ts), drawn once as character
 * sheets and drawn from those in every shot. While writing, tags complete
 * after `[[@` and are coloured, or underlined with what's wrong (editor.ts).
 */

import { FileSystemAdapter, MarkdownView, Notice, TFile, debounce, normalizePath, type Setting, type View, type WorkspaceLeaf } from "obsidian";
import { FountainView } from "../../editor/FountainView";
import { FOUNTAIN_EXTENSION, freeScriptPath } from "../../files";
import { extractFountain } from "../../tools/source";
import type { PortHost } from "../host";
import { CastLibrary, sheetsBoard } from "./castVault";
import { TagSuggest, tagCompletionSource, tagMarksExtension } from "./editor";
import { StoryboardRenderer, canRender } from "./render";
import { buildStoryboard, newStoryboardScript, storyboardPath, type Storyboard } from "./storyboard";
import { DEFAULT_COMMAND, sheetsCommand } from "./studio";

export const NAME = "storyboard";

export interface StoryboardSettings {
  /** Vault folder for storyboards, new and generated; blank for next to the script. */
  folder: string;
  /** The cartoon_studio folder, where studio.py is. Blank: no rendering, only the JSON. */
  studioFolder: string;
  /** The command that renders, run in the studio folder (see studio.ts). */
  command: string;
  /** cartoon_studio style preset, such as cartoon or retro_comic; blank for its default. */
  style: string;
  /** Vault folder of cast notes, one per character. */
  castFolder: string;
}

const DEFAULTS: StoryboardSettings = { folder: "", studioFolder: "", command: DEFAULT_COMMAND, style: "", castFolder: "Cast" };
const ICON = "clapperboard";
const RENDER_ICON = "film";
const NOT_A_SCRIPT = "Open a .fountain file or a note with a ```fountain block to make a storyboard of.";

/** What to put in at the cursor for a new shot. */
export const SHOT_TEMPLATE = `[[@shot: a wide-angle shot capturing the full scene]]

WHO does what we see in the picture.

[[@motion: what moves, and how]]
[[@camera: slowly zooms in]]

`;

/** What to put in at the cursor to set up a storyboard: characters' looks, setting and light. */
export const SETUP_TEMPLATE = `[[@char NAME: what they look like, in full | a short name for them]]
[[@set: where it happens, what it looks like]]
[[@light: the lighting]]

`;

export function register(host: PortHost): void {
  const { app, plugin } = host;
  const settings = host.portSettings<StoryboardSettings>(NAME, { ...DEFAULTS });
  const renderer = new StoryboardRenderer();
  plugin.register(() => renderer.stopAll());

  const castLibrary = new CastLibrary(app, () => settings.castFolder.trim().replace(/^\/+|\/+$/g, ""));
  const cast = () => castLibrary.members();
  plugin.registerEvent(app.metadataCache.on("changed", (file) => castLibrary.isCastNote(file) && castLibrary.invalidate()));
  plugin.registerEvent(app.vault.on("delete", () => castLibrary.invalidate()));
  plugin.registerEvent(app.vault.on("rename", () => castLibrary.invalidate()));
  app.workspace.onLayoutReady(() => castLibrary.invalidate());

  // Help with tags while writing: in notes' ```fountain blocks and in .fountain files.
  plugin.registerEditorExtension(tagMarksExtension(cast, false));
  plugin.registerEditorSuggest(new TagSuggest(app, cast));
  host.addScriptEditor(tagMarksExtension(cast, true), tagCompletionSource(cast));

  /** Whether the button renders a video (desktop, studio folder set) or only writes the JSON. */
  const renders = () => canRender() && settings.studioFolder.trim() !== "";

  /** The script in front: its file and current text (unsaved edits included) and view. */
  const scriptInFront = (): { file: TFile; text: string; view: MarkdownView | FountainView } | null => {
    const fountain = app.workspace.getActiveViewOfType(FountainView);
    if (fountain?.file) return { file: fountain.file, text: fountain.getViewData(), view: fountain };
    const markdown = app.workspace.getActiveViewOfType(MarkdownView);
    if (markdown?.file && extractFountain(markdown.editor.getValue(), false)) return { file: markdown.file, text: markdown.editor.getValue(), view: markdown };
    return null;
  };
  const textOf = (view: MarkdownView | FountainView) => (view instanceof FountainView ? view.getViewData() : view.editor.getValue());

  /** Writes the storyboard.json; its vault path and the storyboard, or null after saying why not. */
  const generate = async (file: TFile, content: string, quiet = false): Promise<{ path: string; board: Storyboard } | null> => {
    const source = extractFountain(content, file.extension === FOUNTAIN_EXTENSION);
    if (!source) {
      new Notice(NOT_A_SCRIPT);
      return null;
    }
    const { board, warnings } = buildStoryboard(source.text, file.basename, cast());
    for (const warning of warnings) console.warn(`[fountain-tools] storyboard of ${file.path}: ${warning}`);
    if (board.shots.length === 0) {
      new Notice(`No storyboard written. ${warnings.join(" ")}`, 10000);
      return null;
    }
    const path = normalizePath(storyboardPath(file.path, settings.folder));
    const json = `${JSON.stringify(board, null, 2)}\n`;
    try {
      const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
      if (folder && !app.vault.getAbstractFileByPath(folder)) await app.vault.createFolder(folder);
      const existing = app.vault.getAbstractFileByPath(path);
      if (existing instanceof TFile) await app.vault.modify(existing, json);
      else await app.vault.create(path, json);
    } catch (error) {
      console.error("[fountain-tools] could not save storyboard", error);
      new Notice(`Couldn't save the storyboard to ${path}: ${error instanceof Error ? error.message : String(error)}`, 10000);
      return null;
    }
    const shots = `${board.shots.length} ${board.shots.length === 1 ? "shot" : "shots"}`;
    const told = warnings.length > 0 ? ` ${warnings.length === 1 ? "1 warning" : `${warnings.length} warnings`}: ${warnings.slice(0, 3).join(" ")}` : "";
    if (!quiet || warnings.length > 0) new Notice(`Storyboard "${board.title}", ${shots}, saved to ${path}.${told}`, warnings.length > 0 ? 12000 : 6000);
    return { path, board };
  };

  /** The vault's folder on disk, if studio.py can be run here; or null after saying why not. */
  const studioReady = (): FileSystemAdapter | null => {
    if (!canRender()) {
      new Notice("Rendering runs studio.py, so it works only in Obsidian on a computer.");
      return null;
    }
    if (!settings.studioFolder.trim()) {
      new Notice("Set the cartoon_studio folder in Settings → Fountain Tools → Storyboard to render.", 10000);
      return null;
    }
    const adapter = app.vault.adapter;
    if (!(adapter instanceof FileSystemAdapter)) {
      new Notice("Can't find this vault's folder on disk to hand the storyboard to studio.py.");
      return null;
    }
    return adapter;
  };

  /** Writes the storyboard.json, then runs studio.py on it. */
  const render = async (file: TFile, content: string) => {
    if (!canRender()) {
      new Notice("Rendering runs studio.py, so it works only in Obsidian on a computer. The storyboard is saved.");
      await generate(file, content);
      return;
    }
    const adapter = studioReady();
    if (!adapter) return;
    const made = await generate(file, content, true);
    if (!made) return;
    renderer.render({
      storyboard: adapter.getFullPath(made.path),
      studioFolder: settings.studioFolder.trim(),
      command: settings.command,
      style: settings.style,
      title: made.board.title,
    });
  };

  /**
   * Draws character sheets: in a cast note, the character's and one for each
   * other outfit, hairstyle and makeup; in a script, every look its shots use.
   */
  const renderSheets = async (file: TFile, content: string) => {
    const adapter = studioReady();
    if (!adapter) return;
    let path: string;
    let title: string;
    if (castLibrary.isCastNote(file)) {
      const member = castLibrary.memberOf(file);
      if (!member) {
        new Notice(`${file.basename} needs a look property to be drawn. See the cast note template (New cast character).`, 10000);
        return;
      }
      path = normalizePath(`${app.vault.configDir}/plugins/${plugin.manifest.id}/sheets/${file.basename}.json`);
      const folder = path.slice(0, path.lastIndexOf("/"));
      if (!(await adapter.exists(folder))) await adapter.mkdir(folder);
      await adapter.write(path, `${JSON.stringify(sheetsBoard(member), null, 2)}\n`);
      title = member.name;
    } else {
      const made = await generate(file, content, true);
      if (!made) return;
      if (!made.board.characters) {
        new Notice("No cast member is in a shot's picture, so there are no sheets to draw. Make cast notes with New cast character.", 10000);
        return;
      }
      path = made.path;
      title = made.board.title;
    }
    renderer.render({
      storyboard: adapter.getFullPath(path),
      studioFolder: settings.studioFolder.trim(),
      command: sheetsCommand(settings.command),
      style: settings.style,
      title,
      sheetsOnly: true,
    });
  };

  const inFront = (run: (file: TFile, content: string) => Promise<unknown>) => (checking: boolean) => {
    const script = scriptInFront();
    if (!script) return false;
    if (!checking) void run(script.file, script.text);
    return true;
  };
  const insert = (text: string) => (checking: boolean) => {
    const script = scriptInFront();
    if (!script) return false;
    if (checking) return true;
    if (script.view instanceof FountainView) {
      if (script.view.refuseIfReading()) return true;
      script.view.insertAtCursor(text);
    } else script.view.editor.replaceSelection(text);
    return true;
  };

  const newStoryboard = async () => {
    const folder = settings.folder || app.workspace.getActiveFile()?.parent?.path || "";
    try {
      if (folder && !app.vault.getAbstractFileByPath(folder)) await app.vault.createFolder(folder);
      const path = freeScriptPath(folder, "Storyboard", (p) => !!app.vault.getAbstractFileByPath(p));
      const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.fountain$/, "");
      const file = await app.vault.create(path, newStoryboardScript(name));
      await app.workspace.getLeaf(true).openFile(file);
    } catch (error) {
      new Notice(`Couldn't create the storyboard: ${error instanceof Error ? error.message : String(error)}`, 10000);
    }
  };

  plugin.addRibbonIcon(RENDER_ICON, "Render storyboard video", () => {
    const script = scriptInFront();
    if (script) void render(script.file, script.text);
    else new Notice(NOT_A_SCRIPT);
  });
  host.addExportFormat({
    id: NAME,
    name: "Storyboard JSON (cartoon_studio)",
    description: "The shots as <script>.storyboard.json, the file cartoon_studio renders with studio.py story --storyboard. Saved in the storyboard folder (Settings → Storyboard).",
    run: (file, source) => generate(file, source),
  });
  plugin.addCommand({ id: `${NAME}-new-character`, name: "New cast character", icon: "user-plus", callback: () => castLibrary.newCharacter() });
  plugin.addCommand({
    id: `${NAME}-render-sheets`,
    name: "Render character sheets",
    icon: "contact",
    checkCallback: (checking) => {
      const active = app.workspace.getActiveFile();
      if (active && castLibrary.isCastNote(active)) {
        if (!checking) void app.vault.read(active).then((content) => renderSheets(active, content));
        return true;
      }
      return inFront(renderSheets)(checking);
    },
  });
  plugin.addCommand({ id: `${NAME}-new`, name: "New storyboard", icon: "file-plus", callback: () => void newStoryboard() });
  plugin.addCommand({ id: `${NAME}-generate`, name: "Generate storyboard", icon: ICON, checkCallback: inFront(generate) });
  plugin.addCommand({ id: `${NAME}-render`, name: "Render storyboard video", icon: RENDER_ICON, checkCallback: inFront(render) });
  plugin.addCommand({
    id: `${NAME}-stop`,
    name: "Stop storyboard render",
    icon: "square",
    checkCallback: (checking) => {
      if (!renderer.isRunning()) return false;
      if (!checking) renderer.stopAll();
      return true;
    },
  });
  plugin.addCommand({ id: `${NAME}-insert-shot`, name: "Insert storyboard shot", icon: "image-plus", checkCallback: insert(SHOT_TEMPLATE) });
  plugin.addCommand({ id: `${NAME}-insert-setup`, name: "Insert storyboard characters and setting", icon: "users", checkCallback: insert(SETUP_TEMPLATE) });

  plugin.registerEvent(
    app.workspace.on("file-menu", (menu, file) => {
      if (!(file instanceof TFile)) return;
      // Notes only if they have a code block, which a ```fountain block is.
      const hasCode = file.extension === "md" && !!app.metadataCache.getFileCache(file)?.sections?.some((s) => s.type === "code");
      if (file.extension !== FOUNTAIN_EXTENSION && !hasCode) return;
      const withText = (run: (file: TFile, content: string) => Promise<unknown>) => () => void app.vault.cachedRead(file).then((content) => run(file, content));
      menu.addItem((item) => item.setTitle("Generate storyboard").setIcon(ICON).onClick(withText(generate)));
      if (renders()) menu.addItem((item) => item.setTitle("Render storyboard video").setIcon(RENDER_ICON).onClick(withText(render)));
    }),
  );

  // Buttons in the header of every script, .fountain or note: render the video, and write the JSON.
  const buttons = new Map<View, HTMLElement[]>();
  const isScriptView = (view: View): view is MarkdownView | FountainView =>
    view instanceof FountainView ? !!view.file : view instanceof MarkdownView && !!view.file && extractFountain(view.editor.getValue(), false) !== null;
  const removeButtons = (view: View) => {
    for (const el of buttons.get(view) ?? []) el.remove();
    buttons.delete(view);
  };
  const refresh = (leaf: WorkspaceLeaf | null) => {
    const view = leaf?.view;
    if (!view) return;
    const has = buttons.get(view);
    if (!isScriptView(view)) {
      if (has) removeButtons(view);
      return;
    }
    const wanted = renders() ? 2 : 1;
    if (has && has.length === wanted && has.every((el) => el.isConnected)) return;
    removeButtons(view);
    const added = [view.addAction(ICON, "Generate storyboard (JSON)", () => view.file && void generate(view.file, textOf(view)))];
    if (renders()) added.push(view.addAction(RENDER_ICON, "Render storyboard video", () => view.file && void render(view.file, textOf(view))));
    buttons.set(view, added);
  };
  const refreshAll = () => app.workspace.iterateAllLeaves((leaf) => refresh(leaf));
  app.workspace.onLayoutReady(refreshAll);
  plugin.registerEvent(app.workspace.on("active-leaf-change", refresh));
  plugin.registerEvent(app.workspace.on("file-open", () => refresh(app.workspace.getMostRecentLeaf())));
  // A ```fountain block written into a note, or taken out of one, brings or takes the buttons.
  const refreshActive = debounce(() => refresh(app.workspace.getMostRecentLeaf()), 1000, true);
  plugin.registerEvent(app.workspace.on("editor-change", () => refreshActive()));
  plugin.register(() => {
    for (const view of [...buttons.keys()]) removeButtons(view);
  });

  const textSetting =
    (key: keyof StoryboardSettings, placeholder: string, clean: (v: string) => string = (v) => v.trim()) =>
    (setting: Setting) => {
      setting.addText((c) =>
        c
          .setPlaceholder(placeholder)
          .setValue(settings[key])
          .onChange((v) => {
            settings[key] = clean(v);
            void host.save();
            refreshAll();
          }),
      );
    };

  host.addSettingsSection({
    type: "group",
    heading: "Storyboard",
    items: [
      {
        name: "Storyboard folder",
        desc: "Vault folder for new storyboards and for <script>.storyboard.json. Blank for next to the script.",
        render: textSetting("folder", "Next to the script", (v) => v.trim().replace(/^\/+|\/+$/g, "")),
      },
      {
        name: "Cast folder",
        desc: "Vault folder of cast notes, one per character, made with New cast character. A cast note's character is drawn the same in every shot, from its character sheet.",
        render: (setting: Setting) =>
          setting.addText((c) =>
            c
              .setPlaceholder("Cast")
              .setValue(settings.castFolder)
              .onChange((v) => {
                settings.castFolder = v.trim().replace(/^\/+|\/+$/g, "");
                castLibrary.invalidate();
                void host.save();
              }),
          ),
      },
      {
        name: "cartoon_studio folder",
        desc: "Full path of the folder with studio.py. When set, Render storyboard video saves the JSON, runs studio.py on it and tells you when the video is ready. Computer only.",
        render: textSetting("studioFolder", "C:\\Users\\you\\Documents\\ComfyUI\\cartoon_studio"),
      },
      {
        name: "Render command",
        desc: "Run in the cartoon_studio folder. {storyboard} is the storyboard's full path; {style} adds --style when a style is set below.",
        render: textSetting("command", DEFAULT_COMMAND, (v) => v.trim() || DEFAULT_COMMAND),
      },
      {
        name: "Style",
        desc: "A style from cartoon_studio's config.json, such as cartoon or retro_comic. Blank for its default.",
        render: textSetting("style", "cartoon"),
      },
    ],
  });
}
