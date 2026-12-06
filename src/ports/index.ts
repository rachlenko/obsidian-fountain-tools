/** Registers every ported plugin (see host.ts). */
import { register as registerEditorMd } from "./editor-md";
import type { PortHost } from "./host";
import { register as registerReferences } from "./references";
import { register as registerSceneNotes } from "./scenenotes";
import { register as registerStoryboard } from "./storyboard";
import { register as registerWriter } from "./writer";

export function registerPorts(host: PortHost): void {
  registerEditorMd(host);
  registerReferences(host);
  registerSceneNotes(host);
  registerStoryboard(host);
  registerWriter(host);
}
