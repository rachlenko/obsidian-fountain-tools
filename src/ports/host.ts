/**
 * What each ported plugin gets from Fountain Tools. Each port lives in
 * src/ports/<name>/, exports `register(host: PortHost): void`, keeps its
 * settings under its own key in the plugin's data, and its CSS in
 * src/ports/<name>/styles.css (appended to styles.css by the build).
 */

import type { App, Plugin, SettingDefinitionItem } from "obsidian";
import type { FountainStageSettings, Library } from "../library";

export interface PortHost {
  app: App;
  plugin: Plugin;
  library: Library;
  /** The whole plugin settings (read-only use; Fountain Stage's own keys). */
  settings: () => FountainStageSettings;
  /**
   * This port's own settings object, stored under `ports[name]` in data.json.
   * Missing keys are filled from `defaults`; mutate the returned object, then call save().
   */
  portSettings<T extends object>(name: string, defaults: T): T;
  save: () => Promise<void>;
  /**
   * Adds a group to the plugin's settings tab, after Fountain Tools' own groups.
   * Use `{ type: "group", heading, items: [{ name, desc, render: (setting) => ... }] }`:
   * draw controls in `render` (not `control`, whose keys belong to the main tab).
   */
  addSettingsSection: (section: SettingDefinitionItem) => void;
}

/** Groups the ports added, read by the settings tab. */
export const portSettingSections: SettingDefinitionItem[] = [];

/** Builds a host over the plugin's settings object, keeping each port's settings in `settings.ports`. */
export function makePortHost(base: Omit<PortHost, "portSettings" | "addSettingsSection">): PortHost {
  return {
    ...base,
    portSettings<T extends object>(name: string, defaults: T): T {
      const all = base.settings() as unknown as { ports?: Record<string, unknown> };
      all.ports ??= {};
      const saved = all.ports[name];
      const merged = { ...defaults, ...(typeof saved === "object" && saved !== null ? saved : {}) } as T;
      all.ports[name] = merged;
      return merged;
    },
    addSettingsSection: (section) => portSettingSections.push(section),
  };
}
