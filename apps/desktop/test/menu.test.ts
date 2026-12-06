import type { MenuItemConstructorOptions } from "electron";
import { describe, expect, it } from "vitest";
import { menuAccelerator } from "../src/accelerators.ts";
import { APP_NAME, type MenuCommand, type SimpleMenuCommandId } from "../src/ipc.ts";
import { buildMenuTemplate, type MenuOptions } from "../src/menu.ts";

function build(options: Partial<MenuOptions> = {}): { readonly template: MenuItemConstructorOptions[]; readonly sent: MenuCommand[]; readonly cleared: () => number } {
  const sent: MenuCommand[] = [];
  let cleared = 0;
  const template = buildMenuTemplate({ platform: "darwin", developerTools: false, recentProjects: [], examples: [], send: (command) => void sent.push(command), clearRecentProjects: () => void cleared++, ...options });
  return { template, sent, cleared: () => cleared };
}

const OPENED = "2026-11-11T12:00:00.000Z";
const itemsOf = (item: MenuItemConstructorOptions): MenuItemConstructorOptions[] => (Array.isArray(item.submenu) ? item.submenu : []);
const flatten = (items: readonly MenuItemConstructorOptions[]): MenuItemConstructorOptions[] => items.flatMap((item) => [item, ...flatten(itemsOf(item))]);
const menu = (template: readonly MenuItemConstructorOptions[], label: string): MenuItemConstructorOptions[] => itemsOf(template.find((item) => item.label === label)!);
const names = (items: readonly MenuItemConstructorOptions[]): string[] => items.map((item) => (item.type === "separator" ? "-" : (item.label ?? `role:${item.role}`)));
const click = (item: MenuItemConstructorOptions): void => (item.click as () => void)();
/** The blueprint group of the File menu, three submenus: in from a file or the clipboard, out to a file, a dialog to copy from or the book of the project, and that book. */
const BLUEPRINT_ITEMS = ["Import Blueprint", "Export Blueprint", "Blueprint Book"];

describe("application menu", () => {
  it("has the application menu first on macOS only", () => {
    expect(names(build({ platform: "darwin" }).template)).toEqual([APP_NAME, "File", "Edit", "View", "Simulation", "role:windowMenu", "Help"]);
    for (const platform of ["linux", "win32"] as const) expect(names(build({ platform }).template)).toEqual(["File", "Edit", "View", "Simulation", "role:windowMenu", "Help"]);
  });

  it("has the required items in the File, Edit and Simulation menus", () => {
    const { template } = build({ platform: "darwin" });
    expect(names(menu(template, "File"))).toEqual(["New Project", "Open Project...", "Open Recent", "Open Example", "-", "Save", "Save As...", "-", ...BLUEPRINT_ITEMS, "-", "role:close"]);
    expect(names(menu(template, "Edit"))).toEqual(["Undo", "Redo", "-", "role:cut", "role:copy", "role:paste", "Delete", "Select All"]);
    expect(names(menu(template, "Simulation"))).toEqual(["Run / Pause", "Step", "Reset"]);
    // The system adds its search field to the menu with the help role.
    expect(template.find((item) => item.label === "Help")?.role).toBe("help");
    expect(menu(template, "Help").map((item) => [item.label, item.accelerator])).toEqual([["Keyboard Shortcuts", undefined]]);
    expect(names(menu(build({ platform: "linux" }).template, "File")).at(-1)).toBe("role:quit");
  });

  it("has the application settings where the platform keeps them: after About on macOS, in the File menu elsewhere", () => {
    const darwin = build({ platform: "darwin" }).template;
    expect(names(menu(darwin, APP_NAME))).toEqual(["role:about", "-", "Settings...", "-", "role:services", "-", "role:hide", "role:hideOthers", "role:unhide", "-", "role:quit"]);
    expect(menu(darwin, APP_NAME).find((item) => item.label === "Settings...")?.accelerator).toBe("CmdOrCtrl+,");
    expect(names(menu(darwin, "File"))).not.toContain("Settings...");
    for (const platform of ["linux", "win32"] as const) {
      const { template, sent } = build({ platform });
      expect(names(menu(template, "File"))).toEqual(["New Project", "Open Project...", "Open Recent", "Open Example", "-", "Save", "Save As...", "-", ...BLUEPRINT_ITEMS, "-", "Settings...", "-", "role:quit"]);
      const settings = menu(template, "File").find((item) => item.label === "Settings...")!;
      expect(settings.accelerator).toBe("CmdOrCtrl+,");
      click(settings);
      expect(sent).toEqual([{ id: "app.settings" }]);
      expect(flatten(template).filter((item) => item.label === "Settings...")).toHaveLength(1);
    }
  });

  it("shows one full screen entry: the system's own in the View menu on macOS, the role item elsewhere", () => {
    const view = ["Circuit", "Source", "Split", "-", "Zoom In", "Zoom Out", "Actual Size", "Fit to Content"];
    const darwin = build({ platform: "darwin" }).template;
    expect(names(menu(darwin, "View"))).toEqual(view);
    expect(flatten(darwin).filter((item) => item.role === "togglefullscreen")).toHaveLength(0);
    // The system only adds its item to a menu with this title.
    expect(darwin.filter((item) => item.label === "View")).toHaveLength(1);
    for (const platform of ["linux", "win32"] as const) {
      const template = build({ platform }).template;
      expect(names(menu(template, "View"))).toEqual([...view, "-", "role:togglefullscreen"]);
      expect(flatten(template).filter((item) => item.role === "togglefullscreen")).toHaveLength(1);
    }
  });

  it("adds the developer tools at the end of the View menu when asked to", () => {
    expect(names(menu(build({ platform: "darwin", developerTools: true }).template, "View")).slice(-2)).toEqual(["-", "role:toggleDevTools"]);
    expect(names(menu(build({ platform: "linux", developerTools: true }).template, "View")).slice(-4)).toEqual(["-", "role:togglefullscreen", "-", "role:toggleDevTools"]);
    expect(flatten(build().template).some((item) => item.role === "toggleDevTools")).toBe(false);
  });

  it.each(["darwin", "linux", "win32"] as const)("has no stray separators and no accelerator twice on %s", (platform) => {
    const { template } = build({ platform, developerTools: true, recentProjects: [{ name: "Demo", path: "/projects/demo.faceproj", openedAt: OPENED }], examples: [{ file: "demo.faceproj", name: "Demo" }] });
    for (const item of flatten(template)) {
      const entries = names(itemsOf(item));
      if (entries.length === 0) continue;
      expect(entries[0]).not.toBe("-");
      expect(entries.at(-1)).not.toBe("-");
      expect(entries.join(" ")).not.toContain("- -");
    }
    const accelerators = flatten(template).flatMap((item) => (item.accelerator ? [item.accelerator.toLowerCase()] : []));
    expect(new Set(accelerators).size).toBe(accelerators.length);
  });

  it("forwards document commands to the renderer instead of acting in the main process", () => {
    const { template, sent } = build({ platform: "darwin" });
    for (const item of flatten(template)) if (item.click) click(item);
    expect(sent.map((command) => command.id)).toEqual([
      "app.settings",
      "file.new", "file.open", "file.save", "file.saveAs", "file.importBlueprint", "file.pasteBlueprint", "file.exportBlueprint", "file.showBlueprint", "file.exportToBook", "file.exportToProcessor",
      "file.chooseFromBook", "file.loadBook", "file.pasteBook", "file.exportBook", "file.showBook", "file.removeBook",
      "edit.undo", "edit.redo", "edit.delete", "edit.selectAll",
      "view.circuit", "view.source", "view.split", "view.zoomIn", "view.zoomOut", "view.zoomReset", "view.fit",
      "simulation.toggleRun", "simulation.step", "simulation.reset",
      "help.shortcuts",
    ]);
  });

  it("takes the keys of its commands from the accelerator table", () => {
    for (const platform of ["darwin", "linux", "win32"] as const) {
      const { template, sent } = build({ platform });
      const mac = platform === "darwin";
      for (const item of flatten(template)) {
        if (!item.click) continue;
        click(item);
        expect(item.accelerator, `${platform} ${item.label}`).toBe(menuAccelerator(sent.at(-1)!.id as SimpleMenuCommandId, mac));
      }
      expect(menu(template, "File").find((item) => item.label === "Save As...")?.accelerator).toBe("CmdOrCtrl+Shift+S");
      expect(menu(template, "View").find((item) => item.label === "Actual Size")?.accelerator).toBeUndefined();
    }
    // No letter of a menu title is a mnemonic, so Alt with a letter (the wire tools) opens no menu on Windows and Linux.
    for (const item of flatten(build({ platform: "win32" }).template)) expect(item.label ?? "").not.toContain("&");
  });

  it("leaves undo and redo to the renderer, which knows where the focus is", () => {
    for (const platform of ["darwin", "linux"] as const) {
      const edit = menu(build({ platform }).template, "Edit");
      expect(flatten(edit).some((item) => item.role === "undo" || item.role === "redo")).toBe(false);
      expect(edit.slice(0, 2).map((item) => [item.label, item.accelerator])).toEqual([["Undo", "CmdOrCtrl+Z"], ["Redo", platform === "darwin" ? "Shift+Cmd+Z" : "Ctrl+Y"]]);
      // Delete has no accelerator: a registered key would be taken away from text fields.
      expect(edit.find((item) => item.label === "Delete")?.accelerator).toBeUndefined();
    }
  });

  it("names the submenu of the kept item after what the project keeps: a book unless it is a single blueprint", () => {
    const book = ["Choose Blueprint...", "-", "Load Book From File...", "Paste Book...", "-", "Export As File...", "Show Book String", "-", "Remove Book From Project..."];
    for (const keptItem of [undefined, null, "book"] as const) expect(names(menu(menu(build({ keptItem }).template, "File"), "Blueprint Book"))).toEqual(book);
    const { template, sent } = build({ keptItem: "blueprint" });
    const file = menu(template, "File");
    expect(names(file)).toContain("Kept Blueprint");
    expect(names(file)).not.toContain("Blueprint Book");
    const kept = menu(file, "Kept Blueprint");
    expect(names(kept)).toEqual(["Choose Circuit...", "-", "Load Book From File...", "Paste Book...", "-", "Export As File...", "Show Blueprint String", "-", "Remove Blueprint From Project..."]);
    // The same commands, whatever they are called.
    for (const item of kept) if (item.click) click(item);
    expect(sent.map((command) => command.id)).toEqual(["file.chooseFromBook", "file.loadBook", "file.pasteBook", "file.exportBook", "file.showBook", "file.removeBook"]);
    expect(names(menu(file, "Export Blueprint"))).toEqual(["As File...", "Show Blueprint", "-", "To Blueprint Book...", "To Compakt Circuit..."]);
  });

  it("has the blueprint commands in three submenus of the File menu, those of the circuit with their keys, and nowhere else", () => {
    for (const platform of ["darwin", "linux", "win32"] as const) {
      const { template, sent } = build({ platform });
      const file = menu(template, "File");
      expect(names(menu(file, "Import Blueprint"))).toEqual(["From File...", "Paste Blueprint..."]);
      expect(names(menu(file, "Export Blueprint"))).toEqual(["As File...", "Show Blueprint", "-", "To Blueprint Book...", "To Compakt Circuit..."]);
      // The book of the project: a blueprint out of it, a book into the project, the book out, and away with it.
      expect(names(menu(file, "Blueprint Book"))).toEqual(["Choose Blueprint...", "-", "Load Book From File...", "Paste Book...", "-", "Export As File...", "Show Book String", "-", "Remove Book From Project..."]);
      const items = BLUEPRINT_ITEMS.flatMap((label) => menu(file, label)).filter((item) => item.type !== "separator");
      // The commands of the book have no key: none next to those of the blueprint is free and says what it does.
      expect(items.map((item) => item.accelerator)).toEqual(["CmdOrCtrl+Shift+O", "CmdOrCtrl+Shift+B", "CmdOrCtrl+Shift+E", "CmdOrCtrl+Shift+C", ...Array.from({ length: 8 }, () => undefined)]);
      for (const item of items) click(item);
      expect(sent.map((command) => command.id)).toEqual([
        "file.importBlueprint", "file.pasteBlueprint", "file.exportBlueprint", "file.showBlueprint", "file.exportToBook", "file.exportToProcessor",
        "file.chooseFromBook", "file.loadBook", "file.pasteBook", "file.exportBook", "file.showBook", "file.removeBook",
      ]);
      // The three submenus and the four of their items that name a blueprint: no blueprint item anywhere else, the Edit menu included.
      expect(flatten(template).filter((item) => /blueprint/i.test(item.label ?? "")).map((item) => item.label)).toEqual([
        "Import Blueprint", "Paste Blueprint...", "Export Blueprint", "Show Blueprint", "To Blueprint Book...", "Blueprint Book", "Choose Blueprint...",
      ]);
      // Every item of the book that goes on to ask something says so with its dots; Show Book String shows the string at once, like Show Blueprint.
      expect(flatten(file).filter((item) => /book/i.test(item.label ?? "") && item.click && !item.label!.endsWith("...")).map((item) => item.label)).toEqual(["Show Book String"]);
    }
  });

  it("lists recent projects with a way to clear them", () => {
    expect(menu(menu(build().template, "File"), "Open Recent")).toEqual([{ label: "No Recent Projects", enabled: false }]);
    const { template, sent, cleared } = build({ recentProjects: [{ name: "Demo", path: "/projects/demo.faceproj", openedAt: OPENED }, { name: "Other", path: "/projects/other.faceproj", openedAt: OPENED }] });
    const recent = menu(menu(template, "File"), "Open Recent");
    expect(names(recent)).toEqual(["Demo (/projects/demo.faceproj)", "Other (/projects/other.faceproj)", "-", "Clear Recent Projects"]);
    click(recent[1]!);
    expect(sent).toEqual([{ id: "file.openRecent", path: "/projects/other.faceproj" }]);
    click(recent[3]!);
    expect(cleared()).toBe(1);
  });

  it("lists the examples by project name and names the chosen one by its file", () => {
    expect(menu(menu(build().template, "File"), "Open Example")).toEqual([{ label: "No Examples", enabled: false }]);
    const { template, sent } = build({ examples: [{ file: "adder.faceproj", name: "Adder" }, { file: "Feedback example.faceproj", name: "Feedback example" }] });
    const examples = menu(menu(template, "File"), "Open Example");
    expect(names(examples)).toEqual(["Adder", "Feedback example"]);
    expect(examples.map((item) => item.accelerator)).toEqual([undefined, undefined]);
    click(examples[1]!);
    expect(sent).toEqual([{ id: "file.openExample", file: "Feedback example.faceproj" }]);
  });
});
