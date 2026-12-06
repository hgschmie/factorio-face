// Native application menu. Items that belong to the document forward a command to the renderer instead of acting in main.
import type { MenuItemConstructorOptions } from "electron";
import { menuAccelerator } from "./accelerators.ts";
import type { ExampleProject } from "./examples.ts";
import { APP_NAME, type KeptItemKind, type MenuCommand, type RecentProject, type SimpleMenuCommandId } from "./ipc.ts";

export interface MenuOptions {
  readonly platform: NodeJS.Platform;
  readonly developerTools: boolean;
  readonly recentProjects: readonly RecentProject[];
  /** The example projects that ship with the app, in the order of the menu. */
  readonly examples: readonly ExampleProject[];
  /** What the project on show keeps of the game: the submenu of the kept item is named after it. A book, or nothing, without it. */
  readonly keptItem?: KeptItemKind | null;
  send(command: MenuCommand): void;
  clearRecentProjects(): void;
}

export function buildMenuTemplate(options: MenuOptions): MenuItemConstructorOptions[] {
  const { platform, recentProjects, examples, send } = options;
  const isMac = platform === "darwin";
  const keptBlueprint = options.keptItem === "blueprint";
  // The keys are in accelerators.ts, which the shortcut overview of the renderer reads as well.
  const command = (label: string, id: SimpleMenuCommandId): MenuItemConstructorOptions => ({ label, accelerator: menuAccelerator(id, isMac), click: () => send({ id }) });
  const separator: MenuItemConstructorOptions = { type: "separator" };

  // The settings of the application, not of the project: where the platform's users look for them.
  const settings = command("Settings...", "app.settings");

  const recentItems: MenuItemConstructorOptions[] =
    recentProjects.length === 0
      ? [{ label: "No Recent Projects", enabled: false }]
      : [...recentProjects.map((project) => ({ label: `${project.name} (${project.path})`, click: () => send({ id: "file.openRecent", path: project.path }) })), separator, { label: "Clear Recent Projects", click: options.clearRecentProjects }];

  // An example is named by its file, which the main process checks against its own list when the renderer asks for it.
  const exampleItems: MenuItemConstructorOptions[] =
    examples.length === 0 ? [{ label: "No Examples", enabled: false }] : examples.map((example) => ({ label: example.name, click: () => send({ id: "file.openExample", file: example.file }) }));

  const appMenu: MenuItemConstructorOptions[] = isMac
    ? [
        {
          label: APP_NAME,
          submenu: [{ role: "about" }, separator, settings, separator, { role: "services" }, separator, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, separator, { role: "quit" }],
        },
      ]
    : [];

  const viewItems: MenuItemConstructorOptions[] = [
    command("Circuit", "view.circuit"),
    command("Source", "view.source"),
    command("Split", "view.split"),
    separator,
    command("Zoom In", "view.zoomIn"),
    command("Zoom Out", "view.zoomOut"),
    command("Actual Size", "view.zoomReset"),
    command("Fit to Content", "view.fit"),
  ];
  // macOS adds its own Enter Full Screen item, with the system shortcut, to a menu titled View. Electron's role item does not use
  // the standard action, so the system does not recognize it as that item and both would be shown.
  if (!isMac) viewItems.push(separator, { role: "togglefullscreen" });
  if (options.developerTools) viewItems.push(separator, { role: "toggleDevTools" });

  return [
    ...appMenu,
    {
      label: "File",
      submenu: [
        command("New Project", "file.new"),
        command("Open Project...", "file.open"),
        { label: "Open Recent", submenu: recentItems },
        { label: "Open Example", submenu: exampleItems },
        separator,
        command("Save", "file.save"),
        command("Save As...", "file.saveAs"),
        separator,
        // A blueprint of the game comes in as a new project and goes out as its string: from and to a text file, or the clipboard.
        { label: "Import Blueprint", submenu: [command("From File...", "file.importBlueprint"), command("Paste Blueprint...", "file.pasteBlueprint")] },
        {
          label: "Export Blueprint",
          submenu: [
            command("As File...", "file.exportBlueprint"),
            command("Show Blueprint", "file.showBlueprint"),
            separator,
            command("To Blueprint Book...", "file.exportToBook"),
            command("To Compakt Circuit...", "file.exportToProcessor"),
          ],
        },
        // What the project keeps of the game: a blueprint of the book, or a compakt circuit, becomes the circuit, a book comes in and leaves the
        // circuit alone, the kept item goes out. The same commands for a book and for a single blueprint, named after what is kept.
        {
          label: keptBlueprint ? "Kept Blueprint" : "Blueprint Book",
          submenu: [
            command(keptBlueprint ? "Choose Circuit..." : "Choose Blueprint...", "file.chooseFromBook"),
            separator,
            command("Load Book From File...", "file.loadBook"),
            command("Paste Book...", "file.pasteBook"),
            separator,
            command("Export As File...", "file.exportBook"),
            command(keptBlueprint ? "Show Blueprint String" : "Show Book String", "file.showBook"),
            separator,
            command(keptBlueprint ? "Remove Blueprint From Project..." : "Remove Book From Project...", "file.removeBook"),
          ],
        },
        separator,
        ...(isMac ? [{ role: "close" } as const] : [settings, separator, { role: "quit" } as const]),
      ],
    },
    {
      label: "Edit",
      submenu: [
        // Undo, Redo, Delete and Select All act on the document or on a focused text field; the renderer decides which.
        command("Undo", "edit.undo"),
        command("Redo", "edit.redo"),
        separator,
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        // No accelerator: a registered Delete or Backspace key would be taken away from text fields.
        command("Delete", "edit.delete"),
        command("Select All", "edit.selectAll"),
      ],
    },
    { label: "View", submenu: viewItems },
    {
      label: "Simulation",
      submenu: [command("Run / Pause", "simulation.toggleRun"), command("Step", "simulation.step"), command("Reset", "simulation.reset")],
    },
    { role: "windowMenu" },
    { label: "Help", role: "help", submenu: [command("Keyboard Shortcuts", "help.shortcuts")] },
  ];
}
