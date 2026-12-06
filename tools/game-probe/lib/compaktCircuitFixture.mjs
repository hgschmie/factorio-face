// Fixture F-31 from what compakt-circuit.lua records in its two runs: every string of the game decoded to the JSON it holds (with
// fflate alone, see blueprintFixture.mjs), the fields in a fixed order, one sample field and one step per line.
import { render } from "./blueprintBookFixture.mjs";
import { decodeString } from "./blueprintFixture.mjs";

// The game writes an empty Lua table as an object.
const list = (value) => (Array.isArray(value) ? value : []);
const defined = (record) => Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
const sorted = (record) => Object.fromEntries(Object.keys(record ?? {}).sort().map((name) => [name, record[name]]));
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

// The exports of the first run that are the samples of the fixture: [name, label of the case, name of the export].
export const SAMPLES = [
  ["processor", "sample: compaktcircuit-processor", "plain"],
  ["wired", "sample: compaktcircuit-processor", "wired"],
  ["book", "sample: compaktcircuit-processor", "book"],
  ["processor_1x1", "sample: compaktcircuit-processor_1x1", "plain"],
  ["processor-1x1_8", "sample: compaktcircuit-processor-1x1_8", "plain"],
  ["nested", "sample: nested processor", "nested"],
  ["model", "sample: processor that names a model", "model"],
  ["nested-model", "d: a nested processor that names a model and has no tick", "nested model"],
];

/**
 * The JSON of a blueprint or a book with every `tags.blueprint` of an entity, which is a blueprint string, replaced by the JSON
 * it holds, at any depth. A string that cannot be read stays and gets `unreadable` next to it.
 */
export function expand(data) {
  if (isRecord(data?.blueprint_book)) return { ...data, blueprint_book: { ...data.blueprint_book, ...(data.blueprint_book.blueprints && { blueprints: list(data.blueprint_book.blueprints).map(expand) }) } };
  if (!isRecord(data?.blueprint) || !Array.isArray(data.blueprint.entities)) return data;
  const entity = (entry) => {
    if (typeof entry?.tags?.blueprint !== "string") return entry;
    try {
      return { ...entry, tags: { ...entry.tags, blueprint: expand(decodeString(entry.tags.blueprint)) } };
    } catch (error) {
      return { ...entry, tags: { ...entry.tags, unreadable: String(error.message) } };
    }
  };
  return { ...data, blueprint: { ...data.blueprint, entities: data.blueprint.entities.map(entity) } };
}

const decoded = (string) => (typeof string === "string" ? expand(decodeString(string)) : undefined);

/** Where two JSON values differ, as [{ path, was, is }]; a value only one of them has is undefined in the other. */
export function differences(was, is, path = "") {
  if (JSON.stringify(was) === JSON.stringify(is)) return [];
  const both = (Array.isArray(was) && Array.isArray(is)) || (isRecord(was) && isRecord(is));
  if (!both) return [defined({ path, was, is })];
  const keys = Array.isArray(was) ? Array.from({ length: Math.max(was.length, is.length) }, (_, index) => index) : [...new Set([...Object.keys(was), ...Object.keys(is)])];
  return keys.flatMap((key) => differences(was[key], is[key], Array.isArray(was) ? `${path}[${key}]` : path === "" ? key : `${path}.${key}`));
}

const isProcessor = (entity) => typeof entity?.name === "string" && entity.name.startsWith("compaktcircuit-processor");

/**
 * A blueprint for a comparison, at any depth: every position relative to the first processor, since the game writes positions
 * relative to a point that depends on where the blueprint was taken, and the wires in a fixed order, since the game's changes.
 */
function anchored(data) {
  const body = data?.blueprint;
  if (!Array.isArray(body?.entities)) return data;
  const anchor = body.entities.find(isProcessor)?.position ?? { x: 0, y: 0 };
  const byNumbers = (a, b) => {
    const at = a.findIndex((value, index) => value !== b[index]);
    return at < 0 ? 0 : a[at] - b[at];
  };
  const inner = (entity) => (isRecord(entity.tags?.blueprint) ? { ...entity, tags: { ...entity.tags, blueprint: anchored(entity.tags.blueprint) } } : entity);
  const entities = body.entities.map((entity) => inner({ ...entity, position: { x: entity.position.x - anchor.x, y: entity.position.y - anchor.y } }));
  return { ...data, blueprint: { ...body, entities, ...(body.wires && { wires: [...body.wires].sort(byNumbers) }) } };
}

/** The inner blueprint strings of the processors of a blueprint string; of a book those of its first blueprint. */
function innerStrings(string) {
  if (typeof string !== "string") return [];
  const data = decodeString(string);
  const body = data.blueprint ?? data.blueprint_book?.blueprints?.[0]?.blueprint;
  return list(body?.entities).filter(isProcessor).map((entity) => entity.tags?.blueprint);
}

const processorRecord = (info) =>
  defined({
    name: info.name, position: info.position, model: info.model, tick: info.tick, label: info.label, isPacked: info.is_packed, valueId: info.value_id, hasBlueprint: info.unknown ? undefined : typeof info.blueprint === "string",
    hasCircuits: info.has_circuits, inputValues: info.input_values, sprite1: info.sprite1, sprite2: info.sprite2, references: info.references && list(Object.keys(info.references)).sort(), direction: info.direction, iopoints: info.iopoints && list(info.iopoints),
    internalIopoints: info.internal_iopoints && list(info.internal_iopoints), editing: info.surface === undefined ? undefined : true, unknown: info.unknown, standing: sorted(info.packed),
  });

/** One step as the fixture has it: what was asked (`sent`) and what the game said; `wait` steps are left out. */
function stepRecord(sent, seen, compared, imported) {
  const head = { op: sent.op, as: sent.as, tick: seen.tick };
  const of = { processor: sent.processor, iopoint: sent.iopoint };
  const body = {
    import: () => ({ slot: seen.slot, sent: decoded(sent.string), result: seen.result, item: seen.item, entities: seen.entities }),
    reexport: () => ({ sent: decoded(sent.string), result: seen.result, exported: decoded(seen.string) }),
    build: () => ({ at: sent.at, revive: sent.revive, ghosts: sorted(seen.ghosts), left: seen.left && sorted(seen.left), errors: seen.errors }),
    revive: () => ({ left: sorted(seen.left), errors: seen.errors }),
    place: () => ({ name: sent.name, position: seen.position, signal: sent.signal, count: sent.count }),
    wire: () => ({ ...of, to: sent.to, color: sent.color, connected: seen.connected }),
    blueprint: () => {
      const exported = decoded(seen.string);
      const inner = innerStrings(seen.string);
      const asImported = sent.raise === false || inner.length === 0 ? undefined : inner.map((string) => string !== undefined && imported.includes(string));
      return { modEvent: sent.raise === false ? false : undefined, mapped: seen.mapped, empty: seen.empty, innerAsImported: asImported, exported, differences: compared && exported ? differences(anchored(compared), anchored(exported)) : undefined };
    },
    book: () => ({ exported: decoded(seen.string) }),
    entities: () => ({ counts: sorted(seen.counts) }),
    processors: () => ({ processors: list(seen.processors).map(processorRecord) }),
    signals: () => ({ ...of, expected: sent.expected && { red: sorted(sent.expected.red), green: sorted(sent.expected.green) }, red: seen.red && sorted(seen.red), green: seen.green && sorted(seen.green) }),
    connected: () => ({ ...of, offset: seen.offset, wires: seen.wires && list(seen.wires) }),
    open: () => of,
    close: () => ({ ...of, recursionError: seen.recursion_error }),
    inner: () => ({ ...of, entities: seen.entities && list(seen.entities), internalIopoints: seen.internal_iopoints && list(seen.internal_iopoints) }),
    add_model: () => ({ ...of, name: sent.name, refused: seen.refused }),
    lamp_tags: () => ({ ...of, width: seen.width, raised: seen.raised, lamps: seen.lamps && list(seen.lamps) }),
    models: () => ({ name: sent.name, models: seen.models && list(seen.models).map(({ name, tick, blueprint, references }) => defined({ name, tick, blueprint: decoded(blueprint), references })) }),
  }[sent.op];
  if (!body) throw new Error(`no such step: ${sent.op}`);
  return defined({ ...head, ...body(), error: seen.error });
}

/**
 * The fixture for the recordings of the two runs, `first` and `second` ({ game_version, active_mods, cases: [{ label, steps }] }),
 * and the cases that were sent for each (`sent.first`, `sent.second` of compaktCircuitCases.mjs); `mods` says which mod was
 * loaded and what with ({ mod: { name, version }, dependencies: [{ name, version }] }), `source` where the recording is from.
 */
export function buildFixture({ first, second, sent, mods, source }) {
  if (!first?.game_version || first.game_version !== second?.game_version) throw new Error("the recordings have no game version or not the same one");
  const runs = [[sent.first, list(first.cases)], [sent.second, list(second.cases)]];
  for (const [asked, seen] of runs) if (asked.length !== seen.length || asked.some((entry, index) => entry.label !== seen[index].label || entry.steps.length !== list(seen[index].steps).length)) throw new Error("a recording has not one case per case sent, or not all of its steps");
  const exportOf = (label, as) => {
    const string = list(first.cases).find((entry) => entry.label === label)?.steps.find((step) => step.as === as)?.string;
    if (!string) throw new Error(`the first run has no export '${as}' of '${label}'`);
    return string;
  };
  const cases = runs.flatMap(([asked, seen], run) =>
    asked.map((entry, index) => {
      const compared = entry.compare && decoded(exportOf(entry.compare.with, entry.compare.as));
      // The inner blueprint strings of the blueprint a case imported last, to tell whether an export has them unchanged.
      let imported = [];
      const steps = entry.steps.map((step, at) => {
        if (step.op === "import") imported = innerStrings(step.string);
        return step.op === "wait" ? undefined : stepRecord(step, seen[index].steps[at], compared, imported);
      }).filter(Boolean);
      return defined({ label: entry.label, run: run + 1, asks: entry.asks, editor: entry.editor, comparedWith: entry.compare && `${entry.compare.with}, ${entry.compare.as}`, steps });
    }),
  );
  return {
    format: 1,
    id: "F-31-compakt-circuit",
    covers: ["F-31"],
    title: "Compakt circuits: how the mod stores the circuit of a processor in a blueprint, and what the game and the mod make of such blueprints written or changed outside the game",
    provenance: "game",
    source,
    gameVersion: first.game_version,
    mod: mods.mod,
    dependencies: mods.dependencies,
    activeMods: sorted(first.active_mods),
    layout:
      "samples: blueprints the game exported for processors the mod built and its editor saved; string is the string, exported the JSON in it, and expanded the same with every `tags.blueprint`, which is a blueprint string itself, " +
      "replaced by the JSON it holds, at any depth. Everywhere else in the fixture a blueprint is shown expanded like that. cases: per case what was asked (asks) and its steps in order, each with the game tick it ran on; run 2 is the second run of the game, " +
      "whose cases are made from exports of the first (comparedWith: the export a case started from; differences in its blueprint steps: where the export differs from that one, as path, was and is, " +
      "with every position taken relative to the first processor and the wires in a fixed order, since the game writes positions relative to where a blueprint was taken and wires in changing order). " +
      "The steps: import: import_stack of `sent` (result 0: no errors); of a book the blueprint in `slot`. reexport: import_stack and export_stack alone. build: build_blueprint with forced build mode and raise_built " +
      "(ghosts: what it made, by name), then every ghost revived with silent_revive and raise_revive, processors first (left: ghosts still there; errors: what the mod raised meanwhile); revive: false leaves the ghosts. " +
      "place and wire: an entity made by the probe and a wire from connection point `iopoint` of a processor to it. blueprint: create_blueprint of the surface, the mod's event on_script_setup_blueprint raised with the mapping " +
      "(modEvent: false where it was not), export_stack; mapped is the number of entities the game mapped, innerAsImported says per processor whether its `tags.blueprint` is, byte for byte, a string of the blueprint the case imported last. book: that blueprint put into a new book, exported. entities: everything on the surface, counted by name. " +
      "processors: what the mod keeps per processor (isPacked, model, tick, valueId, hasBlueprint, hasCircuits, internalIopoints: those of an open editor), the direction it faces (0 north, 4 east, 8 south, 12 west), iopoints: where its connection points 1, 2, 3 and so on stand relative to it, and standing: what stands within its bounding box. " +
      "signals: the circuit network signals on connection point `iopoint` (from 1) of processor `processor`, with what the probe expected where it expected something. connected: where that point stands relative to the processor and what its wires lead to " +
      "(connector 1 red, 2 green; origin: who made the wire). open, inner, close: the mod's editor through the hook: open builds the circuit on the editing surface, inner lists what stands there, close saves it as a player leaving the editor does. " +
      "add_model and models: the open circuit stored as a model, and the models the mod has for a kind of processor. lamp_tags: the tags ext_name and ext_position of every small-lamp in the circuit the mod keeps for a processor, " +
      "read from that blueprint in the game: x and y as hexadecimal floating point texts (0x1.8p1 is 3), which name one double each, as the decimal texts of the game do not always; width is the width of the processor's selection box and " +
      "raised a tenth of width / 2.4, computed in the game as the mod computes what it takes off the y of every lamp. " +
      "A case with `editor` was written by the editor's own code from a sample (tools/game-probe/lib/compaktCircuitEdits.ts): from: the sample, path: the circuit that was read and written (processors: places in the `entities` lists, from 0; none: the blueprint itself), " +
      "warnings: what the export said, findings: what the export dialog says the mod makes of the circuit. Processors are counted from 1 by position (x, then y). An `error` is what the game or the mod raised for a step.",
    samples: SAMPLES.map(([name, label, as]) => {
      const string = exportOf(label, as);
      const exported = decodeString(string);
      return { name, from: `${label}, ${as}`, string, exported, expanded: expand(exported) };
    }),
    cases,
  };
}

/** Everything the game or the mod could not do, as "case, step: error". */
export function fixtureErrors(fixture) {
  return fixture.cases.flatMap((entry) => entry.steps.flatMap((step) => [step.error, ...(step.errors ?? [])].filter(Boolean).map((error) => `${entry.label}, ${step.op}: ${error.split("\n").slice(0, 5).join(" | ")}`)));
}

/** One field of a sample and one step of a case per line: readable, and the same bytes for the same recording. */
export function serialiseFixture(fixture) {
  const top = Object.fromEntries(Object.keys(fixture).map((key) => [key, 0]));
  return `${render(fixture, { ...top, samples: 2, cases: 3 }, "")}\n`;
}

const signalText = (signals) => Object.entries(signals ?? {}).map(([name, count]) => `${name.replace("signal-", "")}=${count}`).join(" ") || "nothing";

/** The answers of a fixture, as lines to print. */
export function summarise({ samples, cases }) {
  const entityNames = (data) => [...new Set(list(data.blueprint?.entities).map((entity) => entity.name))].sort().join(", ");
  return [
    ...samples.filter((sample) => sample.exported.blueprint).map((sample) => `sample ${sample.name}: ${sample.exported.blueprint.entities.length} entities (${entityNames(sample.exported)})`),
    ...cases.flatMap((entry) =>
      entry.steps.filter((step) => step.op === "signals").map((step) => {
        const seen = `red ${signalText(step.red)}, green ${signalText(step.green)}`;
        const verdict = step.expected ? (JSON.stringify([step.expected.red, step.expected.green]) === JSON.stringify([step.red, step.green]) ? "as expected" : `EXPECTED red ${signalText(step.expected.red)}, green ${signalText(step.expected.green)}`) : "nothing expected";
        return `${entry.label}: processor ${step.processor} point ${step.iopoint}: ${step.error ?? seen} (${verdict})`;
      }),
    ),
  ];
}
