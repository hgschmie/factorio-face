// Compakt circuits (the mod "Compakt circuits"): a pasted blueprint with a processor lists the circuit inside it, the circuit is
// opened, edited and written back into its processor, and the kept blueprint goes out as a string with the change in it. The
// same for a processor inside a processor and for a blueprint of a book, and what a blueprint with a processor is without the
// game data of the mod.
//
// The game data with the mod comes from the stand-in of the game (fakeGame.ts, apps/desktop/test/support/fakeFactorio.mjs): a
// canned dump with two electric poles of the mod, read through the application settings as a user reads the game. That gives
// the entity table a wired entity of the module `compaktcircuit`, with which the model adds the processors (`unwired.ts`). The
// canned game has the signal A and no other, so the blueprints here are built for it and are not the samples of fixture F-31,
// and they do without the connection points around a processor (`compaktcircuit-iopoint`), which a blueprint need not list.
//
// Written and NOT run (2026-12-05). What the first run has to show before anything else: that a read of the canned dump with
// `COMPAKT_ENTITIES` and `COMPAKT_MOD` gives the module `compaktcircuit` and its two poles (the helpers of gameData.spec.ts do
// this for `some-mod` only), and that the File menu is rebuilt with "Kept Blueprint" once the window reports a kept blueprint.
import type { ElectronApplication, Locator, Page } from "@playwright/test";
import type { WiredEntity } from "../../apps/desktop/test/support/cannedDump.ts";
import { decodeBlueprintString, encodeBlueprintString } from "../../packages/blueprints/src/string.ts";
import { APP_TITLE, clickMenu, closeApp, entityNames, expect, launchApp, menuLabels, selectEntity, sourceText, test, type RunningApp } from "./app.ts";
import { inspector, setSource } from "./board.ts";
import { addFakeProgram, writeFakeGame, type FakeMod } from "./fakeGame.ts";

const MODULE = "compaktcircuit";
const COMPAKT_MOD: FakeMod = { name: MODULE, version: "2.2.0", title: "Compakt circuits" };
/** The two electric poles of the mod: what a circuit meets a connection point of its processor with, and a plain connector. */
const COMPAKT_ENTITIES: readonly WiredEntity[] = [
  { name: "compaktcircuit-internal_iopoint", type: "electric-pole", label: "Input/Output pole", size: [1, 1], poleReach: 64, module: MODULE },
  { name: "compaktcircuit-internal_connector", type: "electric-pole", label: "Internal connector", size: [1, 1], poleReach: 64, module: MODULE },
];
const NEEDS_MOD = "The blueprint holds compakt circuits, which can be opened only with the game data of a game that has the mod Compakt circuits.";

const VERSION = 562954249109504;
type Json = Record<string, unknown>;
const at = (x: number, y: number) => ({ x, y });
const constant = (number: number, x: number, count: number) => ({
  entity_number: number,
  name: "constant-combinator",
  position: at(x + 0.5, 0.5),
  control_behavior: { sections: { sections: [{ index: 1, filters: [{ index: 1, type: "virtual", name: "signal-A", quality: "normal", comparator: "=", count }] }] } },
});
const blueprint = (entities: readonly object[], more: object = {}) => ({ blueprint: { item: "blueprint", version: VERSION, ...more, entities } });
const processor = (number: number, name: string, x: number, y: number, tags: object) => ({ entity_number: number, name, position: at(x, y), tags: { input_values: "{}", tick: 100, ...tags } });
const POINT_TAGS = { green_display: 0, index: 1, input: false, label: "out", output: true, red_display: 2 };

/** The circuit inside the processor "Adder": a constant, a connection point of the processor with the wire to it, and a lamp. */
const ADDER = blueprint(
  [constant(1, 0, 5), { entity_number: 2, name: "compaktcircuit-internal_iopoint", position: at(2.5, 0.5), tags: POINT_TAGS }, { entity_number: 3, name: "small-lamp", position: at(4.5, 0.5) }],
  { wires: [[1, 1, 2, 1]], description: "Adds", icons: [{ signal: { type: "virtual", name: "signal-A" }, index: 1 }] },
);
/** A constant combinator beside a processor. */
const OUTER = blueprint([constant(1, -4, 1), processor(2, "compaktcircuit-processor", 0, 0, { blueprint: encodeBlueprintString(ADDER), label: "Adder" })], { label: "Outer" });
const OUTER_STRING = encodeBlueprintString(OUTER);
const OUTER_ROWS = ["Outer2 entities, 2 known to the editor", "AdderCompact processor, 3 entities, at (0, 0)"];

/** A processor whose circuit has a constant and a small processor, whose circuit "Core" is one constant. */
const CORE = blueprint([constant(1, 0, 3)], { label: "Core" });
const SHELL = blueprint([constant(1, 0, 4), processor(2, "compaktcircuit-processor_1x1", 2.5, 0.5, { blueprint: encodeBlueprintString(CORE) })]);
const NEST_STRING = encodeBlueprintString(blueprint([processor(1, "compaktcircuit-processor", 0, 0, { blueprint: encodeBlueprintString(SHELL), label: "Shell" })], { label: "Nest" }));
const NEST_ROWS = ["Nest1 entity, 1 known to the editor", "ShellCompact processor, 2 entities, at (0, 0)", "Mini compact processorCompakt circuit, 1 entity, at (2.5, 0.5)"];

/** A book with a plain blueprint and the one with the processor. */
const BOOK_STRING = encodeBlueprintString({
  blueprint_book: { item: "blueprint-book", label: "Mods", active_index: 0, blueprints: [{ index: 0, ...blueprint([constant(1, 0, 9)], { label: "Plain" }) }, { index: 1, ...OUTER }], version: VERSION },
});
const BOOK_ROWS = ["Plain1 entity, 1 known to the editor", ...OUTER_ROWS];

const SETTINGS_MENU = process.platform === "darwin" ? [APP_TITLE, "Settings..."] : ["File", "Settings..."];
const dialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const button = (within: Locator, name: string) => within.getByRole("button", { name, exact: true });
const bookLine = (page: Page) => page.locator(".statusbar .status-book");
/** The radio button of a row by its key: the path of its blueprint, and for a compakt circuit the processors after a slash. */
const rowRadio = (within: Locator, key: string) => within.locator(`li[data-path="${key}"] input[type="radio"]`);

const writeClipboard = (app: ElectronApplication, text: string): Promise<void> => app.evaluate(({ clipboard }, value) => clipboard.writeText(value), text);
const pasteClipboard = (app: ElectronApplication): Promise<void> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.paste());

/** Answers the native message boxes: yes to running the game, Discard to unsaved changes. */
async function answerMessageBoxes(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ dialog: native }) => {
    native.showMessageBox = (async (_window: unknown, options: Electron.MessageBoxOptions) => {
      const run = options.buttons?.indexOf("Run the Game") ?? -1;
      return { response: run >= 0 ? run : 1, checkboxChecked: false };
    }) as typeof native.showMessageBox;
  });
}

/** The app with the game data of a game that has the mod, read from the stand-in through the application settings. */
async function launchWithMod(): Promise<RunningApp> {
  const game = await writeFakeGame({ bundle: process.platform === "darwin" });
  const program = await addFakeProgram(game, { entities: COMPAKT_ENTITIES }, {}, [COMPAKT_MOD]);
  const running = await launchApp({ open: "start", env: { FACE_GAME_DIR: game.folder, FACE_GAME_MODS_DIR: program.modDirectory } });
  const { app, page } = running;
  await answerMessageBoxes(app);
  await clickMenu(app, ...SETTINGS_MENU);
  const settings = page.getByRole("dialog", { name: "Application settings" });
  const section = settings.getByRole("region", { name: "Game data" });
  await section.getByRole("button", { name: /^Read (from the game|the game again)\.\.\.$/ }).click();
  // The window is loaded again with the new data, and the dialog is back with the source in it.
  await expect(section.locator(".game-data-source > span")).toHaveText(/^Read from your game on .+: 2\.1\.26 with \d+ mods?$/, { timeout: 20_000 });
  await page.waitForFunction(() => window.faceSession?.getState().project.gameData === true);
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
  // The message boxes of the window that was loaded again are those of the same main process: they stay answered.
  const modules = await page.evaluate(() => window.faceSession!.getState().catalog.modules.map((module) => module.name));
  expect(modules, "the game data has the mod as a module").toContain(MODULE);
  return running;
}

/** Opens the paste dialog of an import, pastes `text` into its box and returns the dialog. */
async function pasteImport(app: ElectronApplication, page: Page, text: string): Promise<Locator> {
  await writeClipboard(app, text);
  await clickMenu(app, "File", "Import Blueprint", "Paste Blueprint...");
  const paste = dialog(page, "Paste blueprint string");
  await expect(paste.getByRole("textbox", { name: "Blueprint string" })).toBeFocused();
  await pasteClipboard(app);
  return paste;
}

/** Imports the row with `key` of a pasted blueprint or book and closes the report, which says that the mod was switched on. */
async function importRow(app: ElectronApplication, page: Page, text: string, key: string): Promise<void> {
  const paste = await pasteImport(app, page, text);
  await rowRadio(paste, key).check();
  await button(paste, "Import").click();
  const report = dialog(page, "Blueprint imported");
  await expect(report.getByRole("region", { name: "Signal groups" }).getByRole("listitem")).toHaveText([/^Switched on: Compakt circuits\. /]);
  await button(report, "OK").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

function bookState(page: Page) {
  return page.evaluate(() => {
    const { book } = window.faceSession!.getState();
    return book && { kind: book.kind, label: book.label, origin: book.origin, processors: book.originProcessors, way: book.originWay, problem: book.problem };
  });
}

function keptString(page: Page): Promise<string | undefined> {
  return page.evaluate(() => {
    const exported = window.faceSession!.commands.exportBook();
    return exported.ok ? exported.string : undefined;
  });
}

function decoded(string: string): Json {
  const result = decodeBlueprintString(string);
  if (!result.ok) throw new Error(result.message);
  return result.data as Json;
}

const entitiesOf = (item: Json): Json[] => ((item.blueprint as Json).entities as Json[]) ?? [];
/** The blueprint inside the processor at `index` of the entities of a blueprint. */
const insideOf = (item: Json, index: number): Json => decoded((entitiesOf(item)[index]!.tags as Json).blueprint as string);
/** The counts of the constants of a blueprint. */
const counts = (item: Json): number[] =>
  entitiesOf(item).flatMap((entity) => ((entity.control_behavior as { sections?: { sections?: { filters?: { count: number }[] }[] } } | undefined)?.sections?.sections ?? []).flatMap((section) => (section.filters ?? []).map((filter) => filter.count)));

/** Changes the one constant of the circuit on show from `from` to `to`, in the source. */
async function changeConstant(page: Page, from: number, to: number): Promise<void> {
  const source = await sourceText(page);
  expect(source).toContain(`virtual:signal-A = ${from}`);
  await setSource(page, source.replace(`virtual:signal-A = ${from}`, `virtual:signal-A = ${to}`));
  await page.waitForFunction(() => window.faceSession!.getState().editable);
}

/** File > Export Blueprint > To Compakt Circuit, as far as its dialog. */
async function openExport(app: ElectronApplication, page: Page): Promise<Locator> {
  await clickMenu(app, "File", "Export Blueprint", "To Compakt Circuit...");
  const target = dialog(page, "Export to compakt circuit");
  await expect(target).toBeVisible();
  return target;
}

test("a pasted blueprint with a processor: the circuit inside is chosen, edited, written back and is in the string of the kept blueprint", async () => {
  const { app, page } = await launchWithMod();
  try {
    await expect(bookLine(page)).toHaveCount(0);
    const paste = await pasteImport(app, page, OUTER_STRING);
    await expect(paste.locator('[data-message="book"]')).toHaveText("This blueprint holds 1 compakt circuit. Choose the blueprint itself or the circuit inside one of its processors.");
    const list = paste.getByRole("radiogroup", { name: "The blueprint and its compakt circuits" });
    await expect(list.getByRole("listitem")).toHaveText(OUTER_ROWS);
    // The blueprint itself is what an import opens unless the circuit is chosen.
    await expect(rowRadio(paste, "")).toBeChecked();
    await expect(paste.locator('[data-message="note"]')).toContainText("The project keeps the blueprint: File > Kept Blueprint has its compakt circuits and exports it again.");
    await rowRadio(paste, "/1").check();
    await expect(paste.locator('[data-message="note"]')).toContainText("The circuit opens as a new project on the blueprint board.");
    await button(paste, "Import").click();
    const report = dialog(page, "Blueprint imported");
    await expect(report.locator('[data-message="summary"]')).toHaveText('"Adder": Imported 3 entities and 1 wire.');
    await button(report, "OK").click();

    // The inner circuit is the circuit of the project; the blueprint is kept, and the line names the processor.
    expect(await entityNames(page)).toEqual(["constant1", "pole1", "lamp1"]);
    expect(await bookState(page)).toEqual({ kind: "blueprint", label: "Outer", origin: [], processors: [1], way: ["Adder"], problem: null });
    await expect(bookLine(page).locator("span")).toHaveText(["Blueprint: Outer", "Processor 'Adder'"]);
    await expect(bookLine(page)).toHaveAttribute("title", 'The project keeps the blueprint "Outer". The circuit came from the circuit inside its processor "Adder", or was last exported to it. Press to choose a circuit of the blueprint.');
    expect(await keptString(page)).toBe(OUTER_STRING);
    expect(await page.evaluate(() => window.faceSession!.getState().catalog.modules.find((module) => module.name === "compaktcircuit")?.enabled)).toBe(true);

    // The inspector says what the tags of the connection point say, and offers nothing to change them with.
    await selectEntity(page, "pole1");
    const tags = inspector(page).getByRole("region", { name: "Compakt circuit" });
    await expect(tags.locator("dt")).toHaveText(["Green display", "Index", "Direction", "Label", "Red display"]);
    await expect(tags.locator("dd")).toHaveText(["all signals", "1", "output", "out", "none"]);
    await expect(tags.locator("input, select, textarea, button")).toHaveCount(0);

    // Edited, and back into the processor it came from. Nothing of the mod's rules is broken, so the dialog lists no finding.
    await changeConstant(page, 5, 7);
    const target = await openExport(app, page);
    await expect(target.locator('[data-message="book"]')).toHaveText('Choose the processor of the kept blueprint "Outer" that the circuit is written into.');
    await expect(target.getByRole("radiogroup", { name: "Compakt circuits" }).getByRole("listitem")).toHaveText([OUTER_ROWS[0]!, "AdderCircuit came from hereCompact processor, 3 entities, at (0, 0)"]);
    await expect(rowRadio(target, "/1")).toBeChecked();
    await expect(target.getByRole("radio")).toHaveCount(1);
    await expect(target.locator('[data-message="target"]')).toHaveText('The circuit goes back into the processor "Adder" of the kept blueprint "Outer", where it came from.');
    await expect(target.getByRole("region", { name: "What the mod makes of this circuit" })).toHaveCount(0);
    await expect(target.locator('[data-message="lamps"]')).toHaveText("1 lamp of the circuit gets the tags of the mod that say where on the processor it is drawn, as the mod's editor writes them on a save.");
    await button(target, "Write to Processor").click();
    const done = dialog(page, "Exported to compakt circuit");
    await expect(done.locator('[data-message="exported"]')).toHaveText('The circuit was written into the processor "Adder" of the kept blueprint "Outer".');
    await button(done, "OK").click();
    await expect(bookLine(page).locator("span")).toHaveText(["Blueprint: Outer", "Processor 'Adder'"]);

    // The string of the kept blueprint, as the menu shows it: the blueprint around the processor as it was, the circuit with the change.
    await expect.poll(() => menuLabels(app, "File")).toContain("Kept Blueprint");
    expect(await menuLabels(app, "File", "Kept Blueprint")).toEqual(["Choose Circuit...", "-", "Load Book From File...", "Paste Book...", "-", "Export As File...", "Show Blueprint String", "-", "Remove Blueprint From Project..."]);
    await clickMenu(app, "File", "Kept Blueprint", "Show Blueprint String");
    const shown = dialog(page, "Kept blueprint string");
    const string = await shown.getByRole("textbox").inputValue();
    expect(string).toBe(await keptString(page));
    expect(string).not.toBe(OUTER_STRING);
    await button(shown, "Close").click();
    const root = decoded(string);
    expect((root.blueprint as Json).label).toBe("Outer");
    expect(entitiesOf(root)[0]).toEqual(entitiesOf(OUTER)[0]);
    expect(entitiesOf(root)[1]).toMatchObject({ name: "compaktcircuit-processor", position: at(0, 0), tags: { label: "Adder", input_values: "{}", tick: 100 } });
    const inner = insideOf(root, 1);
    expect(counts(inner)).toEqual([7]);
    // What the editor does not model of the circuit stays: the description and the icons of the blueprint, the tags of the connection point.
    expect(inner.blueprint).toMatchObject({ description: "Adds", icons: (ADDER.blueprint as Json).icons });
    expect(entitiesOf(inner).find((entity) => entity.name === "compaktcircuit-internal_iopoint")?.tags).toEqual(POINT_TAGS);
    expect(entitiesOf(inner).find((entity) => entity.name === "small-lamp")?.tags).toMatchObject({ ext_name: "compaktcircuit-lamp1", ext_position: { x: 0 } });

    // A circuit that leaves the mod's editing area is written all the same, after the dialog said what that means.
    const source = await sourceText(page);
    await setSource(page, source.replace("tile (0.5, 0.5)", "tile (40.5, 0.5)"));
    await page.waitForFunction(() => window.faceSession!.getState().editable);
    const warned = await openExport(app, page);
    const findings = warned.getByRole("region", { name: "What the mod makes of this circuit" }).getByRole("listitem");
    await expect(findings).toHaveText([
      "'constant1' stands outside the 32 by 32 tiles of the mod's editor. The circuit runs, but the next time it is opened in the mod's editor in the game it is saved empty and lost.",
      "The wire between 'constant1' and 'pole1' is longer than it reaches in the game: it carries nothing in the processor.",
    ]);
    await expect(warned.locator('[data-message="note"]')).toContainText("The warnings above do not stop the export.");
    await button(warned, "Write to Processor").click();
    await button(dialog(page, "Exported to compakt circuit"), "OK").click();
    expect(entitiesOf(insideOf(decoded((await keptString(page))!), 1)).some((entity) => (entity.position as { x: number }).x > 30)).toBe(true);

    // The blueprint itself from the same list: the processor is an entity of the circuit, and Undo brings the inner circuit back.
    await bookLine(page).click();
    const choose = dialog(page, "Choose circuit");
    await expect(choose.locator('[data-message="book"]')).toHaveText('Kept blueprint "Outer": choose the blueprint itself or the circuit inside one of its processors.');
    await expect(choose.locator('li[data-path="/1"] [data-mark="origin"]')).toHaveText("Circuit came from here");
    await rowRadio(choose, "").check();
    await button(choose, "Replace Circuit").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await sourceText(page)).toContain("compaktcircuit-processor ");
    await expect(bookLine(page).locator("span")).toHaveText(["Blueprint: Outer"]);
    await selectEntity(page, (await entityNames(page)).find((name) => name.startsWith("compaktcircuit"))!);
    const processorTags = inspector(page).getByRole("region", { name: "Compakt circuit" });
    await expect(processorTags.locator("dl > div").filter({ hasText: "Circuit" })).toHaveText("Circuitinner circuit, 3 entities");
    await expect(processorTags).not.toContainText("0eN");
    await clickMenu(app, "Edit", "Undo");
    await expect.poll(() => entityNames(page)).toEqual(["constant1", "pole1", "lamp1"]);
    await expect(bookLine(page).locator("span")).toHaveText(["Blueprint: Outer", "Processor 'Adder'"]);
  } finally {
    await closeApp(app);
  }
});

test("a processor inside a processor: its circuit is opened by the way to it and written back through both", async () => {
  const { app, page } = await launchWithMod();
  try {
    const paste = await pasteImport(app, page, NEST_STRING);
    await expect(paste.locator('[data-message="book"]')).toHaveText("This blueprint holds 2 compakt circuits. Choose the blueprint itself or the circuit inside one of its processors.");
    await expect(paste.getByRole("radiogroup", { name: "The blueprint and its compakt circuits" }).getByRole("listitem")).toHaveText(NEST_ROWS);
    // The nested one stands one step further in than its processor.
    const indents = await paste.locator("ul.book-list > li").evaluateAll((items) => items.map((item) => (item as HTMLElement).style.paddingLeft));
    expect(indents).toEqual(["0px", "18px", "36px"]);
    await rowRadio(paste, "/0.1").check();
    await button(paste, "Import").click();
    await button(dialog(page, "Blueprint imported"), "OK").click();

    expect(await entityNames(page)).toEqual(["constant1"]);
    expect(await bookState(page)).toEqual({ kind: "blueprint", label: "Nest", origin: [], processors: [0, 1], way: ["Shell", "Mini compact processor"], problem: null });
    await expect(bookLine(page).locator("span")).toHaveText(["Blueprint: Nest", "... > Processor 'Mini compact processor'"]);
    await expect(bookLine(page)).toHaveAttribute("title", /the circuit inside its processors "Shell" > "Mini compact processor"/);

    await changeConstant(page, 3, 8);
    const target = await openExport(app, page);
    await expect(rowRadio(target, "/0.1")).toBeChecked();
    await expect(target.locator('[data-message="target"]')).toHaveText('The circuit goes back into the processor "Mini compact processor", inside the processor "Shell" of the kept blueprint "Nest", where it came from.');
    // The processor around it is a target too, and not the one the circuit came from: the dialog says what that replaces.
    await rowRadio(target, "/0").check();
    await expect(target.locator('[data-message="target"]')).toHaveText(
      'The circuit takes the place of the circuit inside the processor "Shell" of the kept blueprint "Nest". The circuit of the project did not come from that processor; Undo does not bring the replaced circuit back.',
    );
    await expect(button(target, "Overwrite Circuit")).toBeVisible();
    await rowRadio(target, "/0.1").check();
    await button(target, "Write to Processor").click();
    const done = dialog(page, "Exported to compakt circuit");
    await expect(done.locator('[data-message="exported"]')).toHaveText('The circuit was written into the processor "Mini compact processor", inside the processor "Shell" of the kept blueprint "Nest".');
    await button(done, "OK").click();

    // Every level was encoded again: the innermost circuit has the change, the one around it is as it was.
    const shell = insideOf(decoded((await keptString(page))!), 0);
    expect(counts(shell)).toEqual([4]);
    expect(counts(insideOf(shell, 1))).toEqual([8]);
    expect((insideOf(shell, 1).blueprint as Json).label).toBe("Core");
  } finally {
    await closeApp(app);
  }
});

test("a book: a compakt circuit under its blueprint is opened and written back, and the line names book, blueprint and processor", async () => {
  const { app, page } = await launchWithMod();
  try {
    const paste = await pasteImport(app, page, BOOK_STRING);
    await expect(paste.getByRole("radiogroup", { name: "Blueprints of the book" }).getByRole("listitem")).toHaveText(BOOK_ROWS);
    await expect(paste.locator('[data-message="note"]')).toContainText("The project keeps the book: File > Blueprint Book has its other blueprints and their compakt circuits and exports it again.");
    await button(paste, "Cancel").click();
    await importRow(app, page, BOOK_STRING, "1/1");

    expect(await bookState(page)).toEqual({ kind: "book", label: "Mods", origin: [1], processors: [1], way: ["Adder"], problem: null });
    await expect(bookLine(page).locator("span")).toHaveText(["Book: Mods", "Blueprint: Outer > Processor 'Adder'"]);
    // The submenu of a book keeps its name.
    expect(await menuLabels(app, "File")).toContain("Blueprint Book");

    await changeConstant(page, 5, 6);
    const target = await openExport(app, page);
    await expect(target.locator('[data-message="target"]')).toHaveText('The circuit goes back into the processor "Adder" of the blueprint "Outer" of the book "Mods", where it came from.');
    await button(target, "Write to Processor").click();
    const done = dialog(page, "Exported to compakt circuit");
    await expect(done.locator('[data-message="exported"]')).toHaveText('The circuit was written into the processor "Adder" of the blueprint "Outer" of the book "Mods".');
    await button(done, "OK").click();

    await clickMenu(app, "File", "Blueprint Book", "Show Book String");
    const string = await dialog(page, "Blueprint book string").getByRole("textbox").inputValue();
    await page.keyboard.press("Escape");
    const items = (decoded(string).blueprint_book as { blueprints: Json[] }).blueprints;
    expect(items[0]).toEqual({ index: 0, ...blueprint([constant(1, 0, 9)], { label: "Plain" }) });
    expect(counts(insideOf(items[1]!, 1))).toEqual([6]);

    // Into the book the circuit goes as a new blueprint: the blueprint around the processor is not where it came from.
    await clickMenu(app, "File", "Export Blueprint", "To Blueprint Book...");
    const toBook = dialog(page, "Export to blueprint book");
    await expect(rowRadio(toBook, "")).toBeChecked();
    await expect(toBook.locator('li[data-path="1"] [data-mark="origin"]')).toHaveCount(0);
    await expect(toBook.locator('li[data-path="1/1"] [data-mark="origin"]')).toHaveText("Circuit came from here");
    await button(toBook, "Cancel").click();
  } finally {
    await closeApp(app);
  }
});

test("without the game data of the mod a blueprint with a processor imports as any other, and the report says what it holds", async ({ app, page }) => {
  const paste = await pasteImport(app, page, OUTER_STRING);
  // No list: one blueprint, of which the editor knows the constant combinator.
  await expect(paste.getByRole("radiogroup")).toHaveCount(0);
  await expect(paste.locator('[data-message="blueprint"]')).toHaveText('"Outer": 1 of 2 entities can be imported. The rest is dropped; a report lists it after the import.');
  await button(paste, "Import").click();
  const report = dialog(page, "Blueprint imported");
  await expect(report.getByRole("region", { name: "Dropped entities" }).getByRole("listitem")).toHaveText(["1 x compaktcircuit-processor"]);
  await expect(report.getByRole("region", { name: "Blueprint", exact: true }).getByRole("listitem").filter({ hasText: "compakt circuits" })).toHaveText([NEEDS_MOD]);
  await button(report, "OK").click();

  // Nothing is kept, so there is no line, and the way into a processor says why it leads nowhere.
  expect(await entityNames(page)).toEqual(["constant1"]);
  expect(await bookState(page)).toBeNull();
  await expect(bookLine(page)).toHaveCount(0);
  await clickMenu(app, "File", "Export Blueprint", "To Compakt Circuit...");
  const none = dialog(page, "No compakt circuit");
  await expect(none.locator('[data-message="notice"]')).toHaveText(
    "The project keeps no blueprint with a compakt circuit. File > Import Blueprint opens a blueprint or a book of the game as a new project and keeps it for its compakt circuits. Compakt circuits are read with the game data of a game that has the mod Compakt circuits: the settings of the application read it from the game.",
  );
  await button(none, "Close").click();
  expect(await menuLabels(app, "File")).toContain("Blueprint Book");
});
