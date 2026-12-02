/**
 * Fonts installed on the computer, for the desktop app only: so a style that
 * asks for Courier New gets it — Cyrillic and all — without copying font files
 * into the vault. On mobile there's no filesystem, and this returns nothing;
 * the vault's fonts folder still works everywhere.
 */

import { describeFont, type FontInfo } from "./vaultFonts";

type NodeFs = typeof import("fs");
type NodePath = typeof import("path");

/** Node's fs and path: there in the desktop app (Electron), not on mobile. */
function node(): { fs: NodeFs; path: NodePath } | null {
  if (typeof require !== "function") return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return { fs: require("fs") as NodeFs, path: require("path") as NodePath };
  } catch {
    return null;
  }
}

/** Where fonts live on each system. */
export function systemFontDirs(platform: string, env: Record<string, string | undefined>): string[] {
  if (platform === "win32") {
    return [`${env.WINDIR ?? "C:\\Windows"}\\Fonts`, env.LOCALAPPDATA ? `${env.LOCALAPPDATA}\\Microsoft\\Windows\\Fonts` : ""].filter(Boolean);
  }
  if (platform === "darwin") {
    return ["/System/Library/Fonts", "/System/Library/Fonts/Supplemental", "/Library/Fonts", env.HOME ? `${env.HOME}/Library/Fonts` : ""].filter(Boolean);
  }
  return ["/usr/share/fonts", "/usr/local/share/fonts", env.HOME ? `${env.HOME}/.fonts` : "", env.HOME ? `${env.HOME}/.local/share/fonts` : ""].filter(Boolean);
}

/**
 * Whether a font file's name could belong to a family, so only a handful of the
 * hundreds of system fonts are opened: "Courier New" → cour.ttf, CourierNew-Bold.ttf,
 * "PT Mono" → PTM55F.ttf is missed but pt-mono.ttf is found.
 */
export function fileMayBeFamily(fileName: string, family: string): boolean {
  const name = fileName.toLowerCase().replace(/[^a-z0-9]/g, "");
  const fam = family.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!fam) return false;
  if (name.startsWith(fam)) return true;
  // Windows short names: the first four letters of the family ("cour", "time", "aria").
  const short = family.toLowerCase().replace(/[^a-z]/g, "").slice(0, 4);
  return short.length === 4 && name.startsWith(short);
}

const cache = new Map<string, FontInfo | string>();

function listFonts(fs: NodeFs, path: NodePath, dir: string, depth: number, out: string[]): void {
  let entries: import("fs").Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory() && depth > 0) listFonts(fs, path, full, depth - 1, out);
    else if (/\.(ttf|otf)$/i.test(e.name)) out.push(full);
  }
}

/** The system fonts that may belong to any of the families, read and described. */
export function systemFonts(families: readonly string[]): FontInfo[] {
  const n = node();
  if (!n || families.length === 0) return [];
  const env = (globalThis as { process?: { env: Record<string, string | undefined>; platform: string } }).process;
  if (!env) return [];
  const files: string[] = [];
  for (const dir of systemFontDirs(env.platform, env.env)) listFonts(n.fs, n.path, dir, 3, files);
  const fonts: FontInfo[] = [];
  for (const file of files) {
    const base = n.path.basename(file);
    if (!families.some((f) => fileMayBeFamily(base, f))) continue;
    let info = cache.get(file);
    if (info === undefined) {
      try {
        info = describeFont(file, new Uint8Array(n.fs.readFileSync(file)));
      } catch (error) {
        info = error instanceof Error ? error.message : String(error);
      }
      cache.set(file, info);
    }
    if (typeof info !== "string") fonts.push(info);
  }
  return fonts;
}
