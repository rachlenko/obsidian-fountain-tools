/**
 * Fountain Stage's settings tab: page breaks and runtime in the editor, the
 * drafts folder, and the styles and fonts folders and what's in them. Drawn from
 * getSettingDefinitions(), which also puts the settings in Obsidian's settings
 * search.
 */

import { type App, normalizePath, type Plugin, PluginSettingTab, type Setting, type SettingDefinitionItem } from "obsidian";
import type { Library, LoadedFonts, FountainStageSettings } from "./library";
import { PauseWordsModal } from "./pauseWordsModal";
import { setUpPlay } from "./setupCommand";
import type { LoadedStyles } from "./pdf/userStyles";
import { listFamilies } from "./pdf/vaultFonts";
import { portSettingSections } from "./ports/host";

const FOLDER_PLACEHOLDER = "Folder in your vault";
const RUNTIME_METHODS = { words: "Words spoken", pages: "Pages" };
const ACTION_DEPTHS = { "2": "## and deeper", "3": "### and deeper", "4": "#### and deeper" };

/** The settings the tab's controls read and write, each by its own key. */
const FOLDER_KEYS = ["stylesFolder", "fontsFolder", "draftsFolder", "beatNotesFolder", "frameworksFolder"] as const;
const CONTROL_KEYS = [...FOLDER_KEYS, "showPageBreaks", "showCheckMarks", "runtimeMethod", "wordsPerMinute", "minutesPerPage", "actionDepth"] as const;
type ControlKey = (typeof CONTROL_KEYS)[number];
const isControlKey = (key: string): key is ControlKey => (CONTROL_KEYS as readonly string[]).includes(key);
const isFolderKey = (key: string): key is (typeof FOLDER_KEYS)[number] => (FOLDER_KEYS as readonly string[]).includes(key);

/** A positive number, or the reason it isn't. */
const positive = (n: number): string | undefined => (Number.isFinite(n) && n > 0 ? undefined : "Enter a number more than 0.");

export class FountainStageSettingTab extends PluginSettingTab {
  private refreshTimer: number | null = null;

  constructor(
    app: App,
    plugin: Plugin,
    private readonly settings: FountainStageSettings,
    private readonly save: () => Promise<void>,
    private readonly library: Library,
  ) {
    super(app, plugin);
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const byWords = () => this.settings.runtimeMethod === "words";
    const t = this.settings.tools;
    const text = (key: "author" | "draft" | "watermark", placeholder: string) => (setting: Setting) => {
      setting.addText((c) =>
        c.setPlaceholder(placeholder).setValue(t[key]).onChange((v) => {
          t[key] = v;
          void this.save();
        }),
      );
    };
    const toggle = (key: "draftInFileName" | "openPdf" | "formatFirst" | "checkOnStartup" | "renderBlocks" | "blockNotes" | "blockSynopses") => (setting: Setting) => {
      setting.addToggle((c) =>
        c.setValue(t[key]).onChange((v) => {
          t[key] = v;
          void this.save();
        }),
      );
    };
    return [
      {
        type: "group",
        heading: "Fountain Tools — fountain2pdf и форматирование",
        items: [
          { name: "Автор", desc: "По умолчанию для титула, «© автор» внизу страниц и водяного знака.", render: text("author", "Имя автора") },
          { name: "Драфт", desc: "По умолчанию, например «Черновик 2».", render: text("draft", "Черновик 1") },
          { name: "Водяной знак", desc: "{author} заменяется на автора; пусто — без водяного знака.", render: text("watermark", "© {author}") },
          { name: "Драфт в имени PDF", desc: "«Пьеса - Черновик 2.pdf», чтобы драфты не перезаписывали друг друга.", render: toggle("draftInFileName") },
          { name: "Открывать PDF после создания", render: toggle("openPdf") },
          { name: "Форматировать перед PDF", render: toggle("formatFirst") },
          { name: "Проверять зависимости при запуске", desc: "Шрифт с кириллицей и конфликтующие плагины Fountain.", render: toggle("checkOnStartup") },
          { name: "Показывать блоки ```fountain как сценарий", desc: "В режиме чтения и Live Preview.", render: toggle("renderBlocks") },
          { name: "В блоках: пометки [[ ]]", render: toggle("blockNotes") },
          { name: "В блоках: синопсисы =", render: toggle("blockSynopses") },
        ],
      },
      {
        name: "Set up a play",
        desc: "Make the folders below that aren't there yet, and a first script if the vault has none.",
        aliases: ["Folders", "Getting started"],
        render: (setting) => {
          setting.addButton((button) => button.setButtonText("Set up").onClick(() => setUpPlay(this.app, this.settings, () => this.update())));
        },
      },
      {
        type: "group",
        heading: "Page breaks and runtime",
        items: [
          {
            name: "Show page breaks",
            desc: "Show where the PDF's pages break, with each page's number, in Live Preview and reading view.",
            control: { type: "toggle", key: "showPageBreaks" },
          },
          {
            name: "Style for page breaks",
            desc: "Pages break as they would in this style, unless a script's title page names one with a Style key.",
            render: (setting) => this.addStyleDropdown(setting),
          },
          {
            name: "Estimate runtime from",
            desc: "Words spoken counts dialogue at a speaking rate, stage directions at half that, and the pauses a script asks for, such as (beat) or Silence. Pages counts minutes per page of the PDF.",
            aliases: ["Running time", "Length"],
            control: { type: "dropdown", key: "runtimeMethod", options: RUNTIME_METHODS },
          },
          {
            name: "Words per minute",
            desc: "How fast the dialogue is spoken.",
            visible: byWords,
            control: { type: "number", key: "wordsPerMinute", min: 1, placeholder: "150", validate: positive },
          },
          {
            name: "Minutes per page",
            desc: "How long a page of the PDF runs.",
            visible: () => !byWords(),
            control: { type: "number", key: "minutesPerPage", min: 0, step: "any", placeholder: "1", validate: positive },
          },
          {
            name: "Pause words",
            desc: "Add time where a script asks for a pause, such as beat or silence.",
            aliases: ["Beat", "Silence", "Moment"],
            visible: byWords,
            render: (setting) => this.pauseWordsRow(setting),
          },
        ],
      },
      {
        type: "group",
        heading: "Drafts",
        items: [
          {
            name: "Drafts folder",
            desc: "Freeze draft saves a copy of the script here. Scripts in this folder open read-only, in reading view.",
            aliases: ["Freeze draft", "Frozen drafts"],
            control: { type: "folder", key: "draftsFolder", placeholder: FOLDER_PLACEHOLDER },
          },
        ],
      },
      {
        type: "group",
        heading: "Story outline",
        items: [
          {
            name: "Action beats",
            desc: "Sections this deep or deeper are action beats, which belong to the scene they're in. Shallower sections are story beats, which hold the scenes after them.",
            aliases: ["Beats", "Sections"],
            control: { type: "dropdown", key: "actionDepth", options: ACTION_DEPTHS },
          },
          {
            name: "Beat notes folder",
            desc: "Create linked note puts a beat's or scene's note here.",
            aliases: ["Linked notes"],
            control: { type: "folder", key: "beatNotesFolder", placeholder: FOLDER_PLACEHOLDER },
          },
          {
            name: "Frameworks folder",
            desc: "Framework templates of your own, as notes: a ## heading for each beat, with a Position: line and a description.",
            aliases: ["Import framework", "Beat sheet"],
            control: { type: "folder", key: "frameworksFolder", placeholder: FOLDER_PLACEHOLDER },
          },
        ],
      },
      {
        type: "group",
        heading: "Checks",
        items: [
          {
            name: "Mark findings in the editor",
            desc: "Underline what the checks find in the script, such as screen language in a stage direction. The Checks tab lists everything.",
            control: { type: "toggle", key: "showCheckMarks" },
          },
          {
            name: "Phrases to check in stage directions",
            desc: "As well as the built-in ones, such as \"realises\" and \"we see\". One phrase a line, matched as whole words in any case.",
            aliases: ["Stage direction check"],
            render: (setting) => this.directionPhrasesRow(setting),
          },
          {
            name: "Dismissed findings",
            desc: "Findings you've dismissed stay hidden until the text they're about changes.",
            render: (setting) => this.dismissedRow(setting),
          },
        ],
      },
      {
        type: "group",
        heading: "PDF export",
        items: [
          {
            name: "Styles folder",
            desc: "JSON files of your own styles. Each one extends another style and changes only what differs.",
            control: { type: "folder", key: "stylesFolder", placeholder: FOLDER_PLACEHOLDER },
          },
          {
            name: "Fonts folder",
            desc: "Font files (.ttf or .otf) for styles that name a font family, such as Palatino for APT.",
            control: { type: "folder", key: "fontsFolder", placeholder: FOLDER_PLACEHOLDER },
          },
        ],
      },
      {
        type: "group",
        heading: "Styles",
        items: [
          {
            name: "Styles found",
            desc: "The built-in styles, and those in your styles folder.",
            aliases: ["Style key"],
            render: (setting) => void this.fillDesc(setting, async (el) => this.styleList(el, await this.library.loadStyles())),
          },
        ],
      },
      {
        type: "group",
        heading: "Fonts",
        items: [
          {
            name: "Font families found",
            desc: "The font families in your fonts folder.",
            render: (setting) => void this.fillDesc(setting, async (el) => this.fontList(el, await this.library.loadFonts())),
          },
        ],
      },
      ...portSettingSections,
    ];
  }

  getControlValue(key: string): unknown {
    if (!isControlKey(key)) return undefined;
    // The dropdown's options are keyed by strings.
    if (key === "actionDepth") return String(this.settings.actionDepth);
    return this.settings[key];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    if (!isControlKey(key)) return;
    const { settings } = this;
    if (isFolderKey(key)) {
      const path = typeof value === "string" ? value.trim() : "";
      settings[key] = path ? normalizePath(path) : "";
    } else if (key === "runtimeMethod") {
      settings.runtimeMethod = value === "pages" ? "pages" : "words";
    } else if (key === "actionDepth") {
      const depth = Number(value);
      settings.actionDepth = [2, 3, 4].includes(depth) ? depth : 2;
    } else if (key === "showPageBreaks" || key === "showCheckMarks") {
      settings[key] = value === true;
    } else {
      // Words per minute and minutes per page, already checked as positive.
      const n = Number(value);
      if (!Number.isFinite(n) || n <= 0) return;
      settings[key] = n;
    }
    await this.save();
    // Words per minute or minutes per page, and pause words, show by the method.
    if (key === "runtimeMethod") this.refreshDomState();
    // The styles and fonts found, once typing in a folder setting pauses.
    if (key === "stylesFolder" || key === "fontsFolder") this.refreshSoon();
  }

  hide(): void {
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
  }

  private refreshSoon(): void {
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      this.update();
    }, 500);
  }

  /** Puts what `fill` draws in a row's description, in place of what's there. */
  private async fillDesc(setting: Setting, fill: (el: HTMLElement) => Promise<void>): Promise<void> {
    const el = createDiv();
    await fill(el);
    setting.descEl.empty();
    setting.descEl.appendChild(el);
  }

  /** The style dropdown, once the styles (built in and the vault's) are loaded. */
  private addStyleDropdown(setting: Setting): void {
    const { settings } = this;
    void this.library.loadStyles().then(({ styles }) => {
      setting.addDropdown((dropdown) => {
        for (const style of styles) dropdown.addOption(style.id, style.name);
        if (!styles.some((style) => style.id === settings.pageBreakStyle)) dropdown.addOption(settings.pageBreakStyle, settings.pageBreakStyle);
        dropdown.setValue(settings.pageBreakStyle).onChange(async (value) => {
          settings.pageBreakStyle = value;
          await this.save();
        });
      });
    });
  }

  /** A summary of the pause words, with a button to the page where they're edited. */
  private pauseWordsRow(setting: Setting): void {
    const words = this.settings.pauseWords.map((w) => w.word).filter(Boolean);
    const list = words.length <= 1 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
    setting.setDesc(words.length === 0 ? "No words add pauses." : `Add time where a script asks for a pause: ${list}.`).addButton((button) =>
      button.setButtonText("Edit").onClick(() => {
        new PauseWordsModal(
          this.app,
          this.settings.pauseWords,
          (changed) => {
            this.settings.pauseWords = changed;
            void this.save();
          },
          () => this.update(),
        ).open();
      }),
    );
  }

  /** Your phrases for the stage direction check, one a line. */
  private directionPhrasesRow(setting: Setting): void {
    setting.addTextArea((text) => {
      text.setPlaceholder("suddenly\nwe realise").setValue(this.settings.directionPhrases.join("\n"));
      text.inputEl.rows = 4;
      text.onChange(async (value) => {
        this.settings.directionPhrases = value
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean);
        await this.save();
      });
    });
  }

  /** How many findings are dismissed, with a button to bring them all back. */
  private dismissedRow(setting: Setting): void {
    const count = this.settings.dismissedFindings.length;
    setting.setDesc(count === 0 ? "None dismissed." : `${count} dismissed. They stay hidden until the text they're about changes.`);
    if (count === 0) return;
    setting.addButton((button) =>
      button.setButtonText("Bring all back").onClick(async () => {
        this.settings.dismissedFindings = [];
        await this.save();
        this.update();
      }),
    );
  }

  private styleList(el: HTMLElement, { styles, problems }: LoadedStyles): void {
    const listEl = el.createEl("ul", { cls: "fountain-stage-settings-list" });
    for (const style of styles) {
      const item = listEl.createEl("li");
      item.createSpan({ text: style.name });
      item.createSpan({ cls: "fountain-stage-settings-detail", text: ` (Style: ${style.id}) ${style.source ?? "built in"}` });
    }
    for (const problem of problems) {
      const item = listEl.createEl("li", { cls: "fountain-stage-settings-problem" });
      item.createSpan({ text: `${problem.path} is left out:` });
      const reasons = item.createEl("ul");
      for (const message of problem.messages) reasons.createEl("li", { text: message });
    }
  }

  private fontList(el: HTMLElement, { fonts, problems }: LoadedFonts): void {
    const listEl = el.createEl("ul", { cls: "fountain-stage-settings-list" });
    const families = listFamilies(fonts);
    if (families.length === 0 && problems.length === 0) {
      listEl.createEl("li", { cls: "fountain-stage-settings-detail", text: "No fonts yet. PDFs use the standard fonts every PDF reader has." });
    }
    for (const { family, count } of families) {
      listEl.createEl("li", { text: `${family} (${count} ${count === 1 ? "face" : "faces"})` });
    }
    for (const { path, message } of problems) {
      listEl.createEl("li", { cls: "fountain-stage-settings-problem", text: `${path} ${message}.` });
    }
  }
}
