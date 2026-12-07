/**
 * Rendering a storyboard with cartoon_studio: runs studio.py on the desktop,
 * shows its progress in a notice, and says when the video is ready.
 *
 * Desktop only. Node's child_process is required lazily, when a render
 * starts, so the plugin still loads on mobile, where this is never offered.
 */

import { Notice, Platform } from "obsidian";
import type { ChildProcess } from "child_process";
import { readStudioLine, studioCommand } from "./studio";

export interface RenderOptions {
  /** Full path of the storyboard.json. */
  storyboard: string;
  /** The cartoon_studio folder, where the command runs. */
  studioFolder: string;
  command: string;
  style: string;
  title: string;
  /** Draws the character sheets only (the command is studio.py cast), with no video. */
  sheetsOnly?: boolean;
}

/** Whether renders can run here at all. */
export function canRender(): boolean {
  return Platform.isDesktopApp;
}

/** Opens a file in the system's app for it (the video player, for a video). */
function openInSystem(path: string): void {
  try {
    const { shell } = (window as unknown as { require: (m: string) => { shell: { openPath: (p: string) => Promise<string> } } }).require("electron");
    void shell.openPath(path);
  } catch (error) {
    console.error("[fountain-tools] could not open", path, error);
    new Notice(`Couldn't open ${path}`);
  }
}

/** A desktop notification as well as a notice, for when Obsidian is in the background. */
function notifySystem(title: string, body: string, onClick?: () => void): void {
  try {
    if (typeof Notification === "undefined") return;
    const send = () => {
      const n = new Notification(title, { body });
      if (onClick) n.onclick = onClick;
    };
    if (Notification.permission === "granted") send();
    else if (Notification.permission !== "denied") void Notification.requestPermission().then((p) => p === "granted" && send());
  } catch {
    // A notice is shown anyway.
  }
}

/** Runs one render at a time per storyboard, and can stop them. */
export class StoryboardRenderer {
  private running = new Map<string, ChildProcess>();

  isRunning(): boolean {
    return this.running.size > 0;
  }

  /** Stops every render; each says it stopped when its process ends. */
  stopAll(): void {
    for (const child of this.running.values()) child.kill();
  }

  render(options: RenderOptions): void {
    if (this.running.has(options.storyboard)) {
      new Notice(`"${options.title}" is already rendering.`);
      return;
    }
    const { program, args } = studioCommand(options.command, options.storyboard, options.style);
    const { spawn } = require("child_process") as typeof import("child_process");
    const progress = new Notice(`🎬 "${options.title}": starting studio.py…`, 0);
    const say = (text: string) => progress.setMessage(`🎬 "${options.title}": ${text}`);

    let child: ChildProcess;
    try {
      child = spawn(program, args, {
        cwd: options.studioFolder,
        env: { ...process.env, PYTHONUNBUFFERED: "1", PYTHONIOENCODING: "utf-8" },
        windowsHide: true,
      });
    } catch (error) {
      progress.hide();
      new Notice(`Couldn't start ${program}: ${error instanceof Error ? error.message : String(error)}`, 15000);
      return;
    }
    this.running.set(options.storyboard, child);

    let dir = "";
    let final = "";
    let unjoined = false;
    let sheets = -1;
    let errorLine = "";
    const tail: string[] = [];
    const lines = (onLine: (line: string) => void) => {
      let rest = "";
      return (chunk: Buffer) => {
        const text = rest + chunk.toString("utf8");
        const parts = text.split(/\r?\n/);
        rest = parts.pop() ?? "";
        for (const part of parts) if (part.trim()) onLine(part);
      };
    };
    const onLine = (line: string) => {
      console.log(`[studio.py] ${line}`);
      tail.push(line);
      if (tail.length > 20) tail.shift();
      const event = readStudioLine(line);
      if (!event) return;
      if (event.kind === "storyboard") {
        dir = event.dir;
        say(`${event.shots} shots, rendering…`);
      } else if (event.kind === "shot") say(`rendering shot ${event.shot} of ${event.shots}…`);
      else if (event.kind === "sheet") say(`drawing character sheet ${event.sheet} of ${event.sheets}: ${event.what}…`);
      else if (event.kind === "sheets") sheets = event.drawn;
      else if (event.kind === "final") final = event.path;
      else if (event.kind === "unjoined") unjoined = true;
      else errorLine = event.message;
    };
    child.stdout?.on("data", lines(onLine));
    child.stderr?.on("data", lines(onLine));

    child.on("error", (error) => {
      this.running.delete(options.storyboard);
      progress.hide();
      const hint = (error as NodeJS.ErrnoException).code === "ENOENT" ? ` Is "${program}" installed and on PATH, and does the studio folder exist (${options.studioFolder})?` : "";
      new Notice(`Couldn't run studio.py: ${error.message}.${hint}`, 20000);
    });

    child.on("close", (code, signal) => {
      if (!this.running.has(options.storyboard)) return;
      this.running.delete(options.storyboard);
      progress.hide();
      if (signal) {
        new Notice(`"${options.title}": render stopped.`);
        return;
      }
      if (code === 0 && final) {
        const notice = new Notice(`✅ Video "${options.title}" is ready: ${final}\nClick to play it.`, 0);
        notice.messageEl.addEventListener("click", () => openInSystem(final));
        notifySystem("Video ready", `${options.title}\n${final}`, () => openInSystem(final));
        return;
      }
      if (code === 0 && sheets >= 0 && options.sheetsOnly) {
        new Notice(sheets === 0 ? `"${options.title}": every character sheet is already drawn. Delete one to draw it again.` : `✅ "${options.title}": ${sheets} character ${sheets === 1 ? "sheet" : "sheets"} drawn, beside the cast notes.`, 10000);
        return;
      }
      if (code === 0) {
        const where = dir || options.studioFolder;
        const why = unjoined ? "ffmpeg isn't on PATH, so the clips weren't joined" : "no joined video was reported";
        const notice = new Notice(`"${options.title}": shots rendered, but ${why}. Click to open ${where}.`, 0);
        notice.messageEl.addEventListener("click", () => openInSystem(where));
        notifySystem("Shots rendered", `${options.title}: ${why}`);
        return;
      }
      const reason = errorLine || tail.slice(-3).join("\n") || `exit code ${code}`;
      new Notice(`❌ "${options.title}" failed: ${reason}\n(Full output in the developer console.)`, 0);
      notifySystem("Video render failed", `${options.title}: ${reason}`);
    });
  }
}
