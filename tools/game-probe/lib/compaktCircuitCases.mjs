// What the compakt circuit probe asks the game: per case the steps of the scenario (compakt-circuit.lua). The blueprints written
// by hand are made here with fflate alone, not with packages/blueprints, so that the fixture can be held against that package.
// The game runs twice: `firstCases` build processors from blueprints written by hand, have the mod's editor write them anew and
// blueprint them again; `secondCases` are made from what the game exported in the first run, changed the way a tool other than
// the game would change it, and `editorCases` from what the editor's own code made of those exports (lib/compaktCircuitEdits.ts,
// which `loadEdits` loads). A `signals` step may say what it expects; the fixture has both, and neither run stops at a difference.
import { build } from "esbuild";
import { strToU8, zlibSync } from "fflate";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { decodeString } from "./blueprintFixture.mjs";
import { SAMPLES } from "./compaktCircuitFixture.mjs";

// 2.1.26.0, which the game takes like its own 2.1.26.9 (fixture F-01).
const VERSION = 562954250092544;
const PREFIX = "compaktcircuit";
export const PROCESSOR_NAMES = [`${PREFIX}-processor`, `${PREFIX}-processor_1x1`, `${PREFIX}-processor-1x1_8`];
const [PROCESSOR, PROCESSOR_1X1] = PROCESSOR_NAMES;
export const IOPOINT = `${PREFIX}-iopoint`;
export const INTERNAL_IOPOINT = `${PREFIX}-internal_iopoint`;
// Wire connector ids: of an entity with one connection red 1 and green 2; of a combinator the input red 1 and green 2, the output red 3 and green 4.
const RED = 1, GREEN = 2, OUT_RED = 3, OUT_GREEN = 4;
const MODEL = "face-model";

/** The blueprint string of a JSON object: the version character, then the deflated JSON in base64. */
export const encodeString = (data) => `0${Buffer.from(zlibSync(strToU8(JSON.stringify(data)), { level: 9 })).toString("base64")}`;

const signal = (name) => ({ type: "virtual", name });
const numbered = (entities) => entities.map((entity, index) => ({ entity_number: index + 1, ...entity }));
const blueprint = (label, entities, wires) => ({ blueprint: { item: "blueprint", label, entities: numbered(entities), ...(wires?.length && { wires }), version: VERSION } });
const at = (x, y) => ({ x, y });

const constant = (position, name, count, rest = {}) => ({
  name: "constant-combinator", position, control_behavior: { sections: { sections: [{ index: 1, filters: [{ index: 1, type: "virtual", name, quality: "normal", comparator: "=", count }] }] } }, ...rest,
});
const doubler = (position) => ({
  name: "arithmetic-combinator", position, control_behavior: { arithmetic_conditions: { first_signal: signal("signal-each"), second_constant: 2, operation: "*", output_signal: signal("signal-each") } },
});
const decider = (position, rest = {}) => ({
  name: "decider-combinator", position,
  control_behavior: { decider_conditions: { conditions: [{ first_signal: signal("signal-A"), constant: 0, comparator: ">" }], outputs: [{ signal: signal("signal-C"), copy_count_from_input: false }] } },
  ...rest,
});
const internalPoint = (position, tags) => ({ name: INTERNAL_IOPOINT, position, ...(tags && { tags }) });
const point = (index, label, output) => ({ index, label, input: !output, output, red_display: 0, green_display: 0 });
const INPUT_POINT = point(1, "in", false);
const OUTPUT_POINT = point(2, "out", true);
const OUR_TAGS = { "face-note": "kept", "face-list": [1, 2, { deep: true }] };
// What the mod's editor writes on a lamp when it saves a circuit; without them the mod cannot build a lamp that has settings.
const LAMP_TAGS = { ext_name: `${PREFIX}-lamp1`, ext_position: at(0, -0.1) };

/**
 * The inner circuit of the samples: what comes in on connection point 1 is doubled and goes out on point 2 in red, next to the
 * signal A of a constant combinator; a decider that sees A puts C = 1 on point 2 in green. With `extras` a lamp, a display, an
 * input and an internal connector of the mod stand beside it. `a` is the count of A, `tag` puts tags of ours on the decider and on a connection point,
 * `lampTags` leaves the lamp without the mod's, and `more` are entities after these with their wires.
 */
export function innerCircuit({ a = 5, tag = false, extras = true, lampTags = true, output = OUTPUT_POINT, more = [], moreWires = [] } = {}) {
  const entities = [
    internalPoint(at(-4.5, -0.5), tag ? { ...INPUT_POINT, ...OUR_TAGS } : INPUT_POINT),
    doubler(at(-1.5, 0)),
    constant(at(0.5, -2.5), "signal-A", a),
    decider(at(1.5, 0), tag ? { tags: OUR_TAGS } : {}),
    internalPoint(at(4.5, -0.5), output),
    ...(extras
      ? [
          { name: "small-lamp", position: at(0.5, 3.5), control_behavior: { circuit_enabled: true, circuit_condition: { first_signal: signal("signal-A"), constant: 0, comparator: ">" } }, ...(lampTags && { tags: LAMP_TAGS }) },
          { name: `${PREFIX}-display`, position: at(3.5, 3.5), tags: { type: 3, scale: 1, is_internal: false, offsetx: 0, offsety: 0, orientation: 0, halign: 1, valign: 1, text: "face", color: 1 } },
          { name: `${PREFIX}-input`, position: at(-3.5, 3.5), tags: { type: 1, label: "n", width: 60, default_value: 0, signal: "virtual-signal/signal-N", value_id: 900 } },
          { name: `${PREFIX}-internal_connector`, position: at(2.5, -2.5) },
        ]
      : []),
    ...more,
  ];
  const wires = [[1, RED, 2, RED], [2, OUT_RED, 5, RED], [3, RED, 5, RED], [3, GREEN, 4, GREEN], [4, OUT_GREEN, 5, GREEN], ...(extras ? [[3, GREEN, 6, GREEN], [8, GREEN, 6, GREEN], [3, RED, 9, RED]] : []), ...moreWires];
  return blueprint("inner", entities, wires);
}

/**
 * A circuit around a nested small processor that holds `innerCircuit` without its extras: point 1 goes to the nested point 1,
 * the nested point 2 to point 2, which also has D = 4 of a constant combinator. `nested` are tags of the nested processor.
 */
export function nestingCircuit(nested = {}, a = 5) {
  const entities = [
    internalPoint(at(-6.5, -0.5), INPUT_POINT),
    { name: PROCESSOR_1X1, position: at(0.5, 0.5), tags: { blueprint: encodeString(innerCircuit({ a, extras: false })), ...nested } },
    // The connection points of a small processor are 0.3 below, right of, above and left of its center, in this order.
    { name: IOPOINT, position: at(0.5, 0.8), tags: { proc_index: 2, iopoint_index: 1 } },
    { name: IOPOINT, position: at(0.8, 0.5), tags: { proc_index: 2, iopoint_index: 2 } },
    internalPoint(at(6.5, -0.5), OUTPUT_POINT),
    constant(at(3.5, -3.5), "signal-D", 4),
  ];
  return blueprint("nesting", entities, [[1, RED, 3, RED], [4, RED, 5, RED], [4, GREEN, 5, GREEN], [6, RED, 5, RED]]);
}

const center = (name) => (name === PROCESSOR ? at(0, 0) : at(0.5, 0.5));
const processor = (name, tags, position = center(name)) => ({ name, position, ...(tags && { tags }) });
const outer = (...entities) => encodeString(blueprint("processor", entities));
/** A blueprint string of one processor that has `tags`. */
const single = (name, tags) => outer(processor(name, tags));

const WAIT = { op: "wait", ticks: 5 };
/** The steps that import a blueprint string, build it and say what stands there. */
const built = (string, rest = {}) => [{ op: "import", string, ...rest }, { op: "build" }, WAIT, { op: "entities" }, { op: "processors" }];
const signals = (expected, at = 1, iopoint = 2) => ({ op: "signals", processor: at, iopoint, ...(expected && { expected }) });
/** The mod's editor opened and left again, which makes the mod write the inner blueprint anew. */
const edited = (at = 1) => [{ op: "open", processor: at }, { op: "inner", processor: at }, { op: "close", processor: at }, WAIT];
const exported = (as, rest = {}) => ({ op: "blueprint", as, ...rest });
const OUT = { red: { "signal-A": 5 }, green: { "signal-C": 1 } };
const NESTED_OUT = { red: { "signal-A": 5, "signal-D": 4 }, green: { "signal-C": 1 } };
const out = (a) => ({ red: { "signal-A": a }, green: { "signal-C": 1 } });
const nestedOut = (a, d = 4) => ({ red: { "signal-A": a, "signal-D": d }, green: { "signal-C": 1 } });
const block = (left, top, columns, rows) => Array.from({ length: columns * rows }, (_, index) => at(left + (index % columns), top + Math.floor(index / columns)));
/** Where the lamps of the cases "i" stand in the circuit, by the name of the arrangement. */
export const LAMP_LAYOUTS = [
  ["one", [at(0.5, 3.5)]],
  ["two apart", [at(-3.5, 5.5), at(4.5, 7.5)]],
  ["three in a row", block(0.5, 5.5, 3, 1)],
  ["a block of two by four", block(0.5, 5.5, 4, 2)],
  ["two at the corners of the editing area", [at(-14.5, -14.5), at(15.5, 15.5)]],
];

export function firstCases() {
  const inner = encodeString(innerCircuit());
  const plain = encodeString(innerCircuit({ extras: false }));
  const other = encodeString(innerCircuit({ a: 7, extras: false }));
  const sample = (name, more = []) => ({
    label: `sample: ${name}`,
    asks: "a, b, c: a processor whose only tag is `blueprint`, written by hand: built, opened in the mod's editor and left again, blueprinted",
    steps: [...built(single(name, { blueprint: inner })), signals(OUT), exported("as built"), ...edited(), { op: "processors" }, signals(OUT), exported("without the mod's event", { raise: false }), exported("plain"), ...more],
  });
  const wired = [
    { op: "place", name: "constant-combinator", position: at(-4.5, 0.5), signal: "signal-B", count: 3 },
    { op: "place", name: "medium-electric-pole", position: at(4.5, 0.5) },
    { op: "wire", processor: 1, iopoint: 1, to: 1, color: "red" },
    { op: "wire", processor: 1, iopoint: 2, to: 2, color: "red" },
    { op: "wire", processor: 1, iopoint: 2, to: 2, color: "green" },
    WAIT,
    signals({ red: { "signal-A": 5, "signal-B": 6 }, green: { "signal-C": 1 } }),
    { op: "connected", processor: 1, iopoint: 1 },
    { op: "connected", processor: 1, iopoint: 2 },
    exported("wired"),
    { op: "book", as: "book" },
  ];
  const withPoint = (label, asks, name, circuit, points) => ({
    label, asks, steps: [...built(single(name, { blueprint: encodeString(circuit) })), ...points.map((iopoint) => signals(undefined, 1, iopoint)), ...edited(), { op: "processors" }, ...points.map((iopoint) => signals(undefined, 1, iopoint)), exported("edited")],
  });
  // A blueprint entity faces north without `direction`; east is 4, south 8 and west 12.
  const turned = PROCESSOR_NAMES.flatMap((name, row) => [0, 4, 8, 12].map((direction, column) => ({ ...processor(name, { blueprint: plain }, at(center(name).x + 4 * column, center(name).y + 4 * row)), ...(direction && { direction }) })));
  return [
    sample(PROCESSOR, wired),
    ...PROCESSOR_NAMES.slice(1).map((name) => sample(name)),
    {
      label: "a: connection points by direction",
      asks: "a: every kind of processor facing north, east, south and west in one blueprint: where the connection points 1, 2, 3 and so on stand around each (processors are counted by x, then y: per direction the large, the small and the one with eight points)",
      steps: [{ op: "import", string: outer(...turned) }, { op: "build" }, WAIT, { op: "processors" }, exported("as built")],
    },
    {
      label: "sample: nested processor",
      asks: "a, b, e: a processor that holds a small processor wired through compaktcircuit-iopoint entities, written by hand: built, opened in the mod's editor and left again, blueprinted",
      steps: [...built(single(PROCESSOR, { blueprint: encodeString(nestingCircuit()) })), signals(NESTED_OUT), ...edited(), { op: "processors" }, signals(NESTED_OUT), exported("nested")],
    },
    {
      label: "c: blueprint and circuits disagree",
      asks: "c: `blueprint` has A = 5 and `circuits` is a list with one constant combinator of the mod that has A = 9",
      steps: [
        ...built(single(PROCESSOR, { blueprint: plain, circuits: JSON.stringify([{ name: `${PREFIX}-cc`, position: at(0.5, -2.5), parameters: [{ signal: signal("signal-A"), count: 9, index: 1 }], connections: [] }]) })),
        signals(OUT), exported("as built"),
      ],
    },
    {
      label: "c: circuits alone",
      asks: "c: a processor with `circuits` and without `blueprint`",
      steps: [...built(single(PROCESSOR, { circuits: JSON.stringify([{ name: `${PREFIX}-cc`, position: at(0.5, -2.5), parameters: [{ signal: signal("signal-A"), count: 9, index: 1 }], connections: [] }]) })), signals(), exported("as built")],
    },
    {
      label: "d: one model, two circuits, no model stored",
      asks: "d: two processors name the same model and have different circuits (A = 5 and A = 7); the mod has no model of that name",
      steps: [
        ...built(outer(processor(PROCESSOR_1X1, { model: "face-twins", tick: 5, blueprint: plain }), processor(PROCESSOR_1X1, { model: "face-twins", tick: 5, blueprint: other }, at(4.5, 0.5)))),
        signals(out(5), 1), signals(out(7), 2), { op: "models", name: PROCESSOR_1X1 }, exported("as built"),
      ],
    },
    {
      label: "d: a stored model and the tick of a processor",
      asks:
        "d: the circuit of the first processor (A = 5) is made the model in the mod's editor. Then four processors are built that name the model and have A = 7: " +
        "with a tick before the model's, with a tick after it, without a tick, and one nested in a larger processor with a tick before the model's",
      steps: [
        ...built(single(PROCESSOR_1X1, { blueprint: plain })), { op: "open", processor: 1 }, { op: "add_model", processor: 1, name: MODEL }, { op: "close", processor: 1 }, WAIT, { op: "models", name: PROCESSOR_1X1 },
        {
          op: "import",
          string: outer(
            processor(PROCESSOR_1X1, { model: MODEL, tick: 1, blueprint: other }), processor(PROCESSOR_1X1, { model: MODEL, tick: 100000, blueprint: other }, at(4.5, 0.5)),
            processor(PROCESSOR_1X1, { model: MODEL, blueprint: other }, at(8.5, 0.5)), processor(PROCESSOR, { blueprint: encodeString(nestingCircuit({ model: MODEL, tick: 1 }, 7)) }, at(13, 1)),
          ),
        },
        { op: "build", at: at(12, 6) }, WAIT, { op: "processors" },
        signals(out(5), 1), signals(out(5), 2), signals(out(7), 3), signals(out(7), 4), signals(NESTED_OUT, 5), { op: "models", name: PROCESSOR_1X1 }, exported("as built"),
      ],
    },
    {
      label: "f: tags of ours",
      asks: "f: tags of ours on a decider and a constant combinator next to a processor, on the processor, and inside it on a decider and on a connection point: as ghosts, built, and after the mod's editor",
      steps: [
        { op: "import", string: outer(processor(PROCESSOR, { blueprint: encodeString(innerCircuit({ tag: true })), ...OUR_TAGS }), decider(at(4.5, 0), { tags: OUR_TAGS }), constant(at(6.5, 0.5), "signal-B", 3, { tags: OUR_TAGS })) },
        { op: "build", revive: false }, exported("ghosts"), { op: "revive" }, WAIT, exported("built"), ...edited(), exported("edited"),
      ],
    },
    {
      label: "g: lamp without the mod's tags",
      asks: "g: the inner blueprint has a lamp with a circuit condition and without the tags ext_name and ext_position",
      steps: [...built(single(PROCESSOR, { blueprint: encodeString(innerCircuit({ lampTags: false })) })), signals(), exported("as built")],
    },
    // The mod's editing surface has ground on the tiles -16 to 16: an entity of one tile stands on it with its center at up to 16.5.
    ...[16.5, 17.5, 40.5].map((x) =>
      withPoint(
        `g: inner blueprint out to x = ${x}`, `g: a constant combinator with E = 8 stands at x = ${x}, wired to the internal iopoint of point 3 one tile to its left; the ground of the mod's editor ends at x = 17`, PROCESSOR,
        innerCircuit({ extras: false, more: [internalPoint(at(x - 1, 0.5), point(3, "far", true)), constant(at(x, 0.5), "signal-E", 8)], moreWires: [[6, RED, 7, RED]] }), [2, 3],
      ),
    ),
    withPoint(
      "g: a wire longer than its reach", "g: a constant combinator with E = 8 stands 12 tiles from the internal iopoint of point 2 and is wired to it", PROCESSOR,
      innerCircuit({ extras: false, more: [constant(at(16.5, 0.5), "signal-E", 8)], moreWires: [[5, RED, 6, RED]] }), [2],
    ),
    withPoint("g: internal iopoint without tags", "g: the internal iopoint of point 2 has no tags", PROCESSOR, innerCircuit({ extras: false, output: null }), [1, 2]),
    withPoint(
      "g: index used twice", "g: two internal iopoints have index 2, one with A = 5 on it and one with B = 3", PROCESSOR,
      blueprint("inner", [internalPoint(at(-4.5, -0.5), point(2, "one", true)), constant(at(-2.5, -0.5), "signal-A", 5), internalPoint(at(4.5, -0.5), point(2, "two", true)), constant(at(2.5, -0.5), "signal-B", 3)], [[1, RED, 2, RED], [3, RED, 4, RED]]),
      [1, 2],
    ),
    withPoint(
      "g: index out of range", "g: a small processor has four points; its internal iopoints have index 7 (A = 5) and index 0 (B = 3)", PROCESSOR_1X1,
      blueprint("inner", [internalPoint(at(-4.5, -0.5), point(7, "seven", true)), constant(at(-2.5, -0.5), "signal-A", 5), internalPoint(at(4.5, -0.5), point(0, "zero", true)), constant(at(2.5, -0.5), "signal-B", 3)], [[1, RED, 2, RED], [3, RED, 4, RED]]),
      [1, 2, 3, 4],
    ),
    {
      label: "a: the tag wires",
      asks: "a: a processor with the tag `wires`, which names a constant combinator of the same blueprint by its position on the surface",
      steps: [
        { op: "import", string: outer(processor(PROCESSOR, { blueprint: plain, wires: [{ iopoint_index: 1, src_connector: RED, dst_connector: RED, dst_name: "constant-combinator", dst_pos: at(-4.5, 0.5) }] }), constant(at(-4.5, 0.5), "signal-B", 3)) },
        { op: "build", at: at(-2, 0) }, WAIT, { op: "entities" }, { op: "connected", processor: 1, iopoint: 1 }, signals({ red: { "signal-A": 5, "signal-B": 6 }, green: { "signal-C": 1 } }), exported("as built"),
      ],
    },
    // The model of "d: a stored model and the tick of a processor" (A = 5) is still stored: one game runs all cases.
    {
      label: "sample: processor that names a model",
      asks: "d: a small processor that names the stored model, has a tick after the model's and A = 7: built, opened in the mod's editor and left again, blueprinted",
      steps: [...built(single(PROCESSOR_1X1, { model: MODEL, tick: 100000, blueprint: other })), signals(out(7)), ...edited(), { op: "processors" }, { op: "models", name: PROCESSOR_1X1 }, signals(out(7)), exported("model")],
    },
    {
      label: "d: a nested processor that names a model and has no tick",
      asks: "d: a processor that holds a small processor which names the stored model (A = 5), has A = 7 and no tick: built, opened in the mod's editor and left again, blueprinted",
      steps: [...built(single(PROCESSOR, { blueprint: encodeString(nestingCircuit({ model: MODEL }, 7)) })), signals(nestedOut(7)), ...edited(), { op: "processors" }, signals(nestedOut(7)), exported("nested model")],
    },
    ...LAMP_LAYOUTS.flatMap(([layout, places]) =>
      [PROCESSOR, PROCESSOR_1X1].map((name) => ({
        label: `i: lamps, ${layout}, ${name}`,
        asks: `i: ${places.length === 1 ? "a lamp" : `${places.length} lamps`} without settings and without tags at ${places.map(({ x, y }) => `(${x}, ${y})`).join(", ")} of the circuit: what the mod's editor writes as ext_name and ext_position of each when it saves`,
        steps: [...built(single(name, { blueprint: encodeString(innerCircuit({ extras: false, more: places.map((position) => ({ name: "small-lamp", position })) })) })), ...edited(), { op: "lamp_tags", processor: 1 }, exported("edited")],
      })),
    ),
  ];
}

/** The string a step of the first run exported under the name `as`. */
export function exportOf(first, label, as) {
  const string = first.cases.find((entry) => entry.label === label)?.steps.find((step) => step.as === as)?.string;
  if (!string) throw new Error(`the first run has no export '${as}' of '${label}'`);
  return string;
}

const processorsIn = (data) => data.blueprint.entities.filter((entity) => PROCESSOR_NAMES.includes(entity.name));

/** A blueprint of the game with the inner blueprint of its first processor changed by `change`, and without `circuits`. */
function withInner(string, change) {
  const data = decodeString(string);
  const { tags } = processorsIn(data)[0];
  const inner = decodeString(tags.blueprint);
  change(inner.blueprint);
  tags.blueprint = encodeString(inner);
  delete tags.circuits;
  return encodeString(data);
}

/**
 * The entities of a blueprint in another order: `order` lists the old entity numbers as they then stand, `number` gives each its
 * new number from its old one and its place (from 1). The wires follow the numbers; proc_index does with `tags`.
 */
function reorder(body, order, number, tags) {
  const renamed = new Map(order.map((old, index) => [old, number(old, index + 1)]));
  body.entities = order.map((old) => {
    const entity = body.entities.find((candidate) => candidate.entity_number === old);
    const moved = { ...entity, entity_number: renamed.get(old) };
    if (tags && entity.tags?.proc_index !== undefined) moved.tags = { ...entity.tags, proc_index: renamed.get(entity.tags.proc_index) };
    return moved;
  });
  body.wires = body.wires.map(([from, fromConnector, to, toConnector]) => [renamed.get(from), fromConnector, renamed.get(to), toConnector]);
}

export function secondCases(first) {
  const plain = exportOf(first, `sample: ${PROCESSOR}`, "plain");
  const wired = exportOf(first, `sample: ${PROCESSOR}`, "wired");
  const nested = exportOf(first, "sample: nested processor", "nested");
  const setA = (body) => {
    body.entities.find((entity) => entity.name === "constant-combinator").control_behavior.sections.sections[0].filters[0].count = 11;
  };
  const deletePoints = (body) => {
    for (const entity of body.entities) if (entity.name === IOPOINT) entity.tags = { __delete: true };
  };
  const reversed = (body) => body.entities.map((entity) => entity.entity_number).reverse();
  const forward = (body) => body.entities.map((entity) => entity.entity_number);
  const renumbering = (label, asks, change, expected) => {
    const string = withInner(nested, change);
    return { label, asks, steps: [{ op: "reexport", string: processorsIn(decodeString(string))[0].tags.blueprint }, ...built(string), signals(expected), ...edited(), signals(expected), exported("edited")] };
  };
  const onlyWired = () => {
    const data = decodeString(wired);
    const body = data.blueprint;
    const used = new Set(body.wires.flatMap(([from, , to]) => [from, to]));
    reorder(body, body.entities.filter((entity) => entity.name !== IOPOINT || used.has(entity.entity_number)).map((entity) => entity.entity_number), (_, place) => place, false);
    return encodeString(data);
  };
  const wiredOut = { red: { "signal-A": 5, "signal-B": 6 }, green: { "signal-C": 1 } };
  return [
    {
      label: "h: a constant changed outside the game",
      asks: "h: the game's export of the sample, with A of the inner constant combinator changed from 5 to 11 and the inner string encoded again by this tool: built, blueprinted, and blueprinted again after the mod's editor",
      compare: { with: `sample: ${PROCESSOR}`, as: "plain" },
      steps: [...built(withInner(plain, setA)), signals(out(11)), exported("as built"), ...edited(), signals(out(11)), exported("edited")],
    },
    {
      label: "h: the game's export built again",
      asks: "a, h: the game's export of the wired sample, as it is: built and blueprinted again",
      compare: { with: `sample: ${PROCESSOR}`, as: "wired" },
      steps: [...built(wired), signals(wiredOut), { op: "connected", processor: 1, iopoint: 1 }, exported("as built")],
    },
    {
      label: "a: only the wired connection points listed",
      asks: "a: the game's export of the wired sample without the compaktcircuit-iopoint entities that have no wire, the others renumbered",
      compare: { with: `sample: ${PROCESSOR}`, as: "wired" },
      steps: [...built(onlyWired()), signals(wiredOut), exported("as built")],
    },
    {
      label: "a: the sample inside a book",
      asks: "a: the book the game exported with the wired sample inside: the blueprint in its first slot built",
      steps: [...built(exportOf(first, `sample: ${PROCESSOR}`, "book")), signals(wiredOut)],
    },
    renumbering("e: entities in reverse order, renumbered", "e: the inner blueprint of the nested sample with its entities in reverse order, numbered anew from 1, wires and proc_index following", (body) => reorder(body, reversed(body), (_, place) => place, true), NESTED_OUT),
    renumbering(
      "e: entities in reverse order, numbers kept", "e: the same with every entity keeping its number, so that the numbers run backwards through the list; wires and proc_index as they were",
      (body) => reorder(body, reversed(body), (old) => old, true),
    ),
    renumbering("e: proc_index left behind", "e: entities in reverse order and numbered anew, the wires following, proc_index as it was", (body) => reorder(body, reversed(body), (_, place) => place, false)),
    renumbering("e: numbers with gaps", "e: the entities in their order, numbered 10, 20, 30 and so on, wires and proc_index following", (body) => reorder(body, forward(body), (old) => old * 10, true)),
    {
      label: "g: a connection point marked deleted that has a wire",
      asks: "g: the nested sample with the tags of the connection points of the nested processor replaced by { __delete: true }, which is what the mod's editor writes for a point without a processor; two of them have wires",
      steps: [...built(withInner(nested, deletePoints)), signals(), ...edited(), exported("edited")],
    },
  ];
}

/**
 * lib/compaktCircuitEdits.ts ({ EDIT_INPUTS, editCases }): TypeScript that imports the editor's packages and its session, which
 * Node cannot run by stripping types, so it is bundled with esbuild first; the bundle is written to `workDir`.
 */
export async function loadEdits(workDir) {
  const outfile = path.join(workDir, "compakt-circuit-edits.mjs");
  await build({ entryPoints: [path.join(import.meta.dirname, "compaktCircuitEdits.ts")], bundle: true, format: "esm", platform: "node", target: "node24", outfile, logLevel: "silent" });
  return import(`${pathToFileURL(outfile).href}?at=${Date.now()}`);
}

/** The strings of the first run the editor works on, by the names of lib/compaktCircuitEdits.ts, which are those of the samples. */
export const editInputs = (first, names) => Object.fromEntries(names.map((name) => [name, exportOf(first, ...SAMPLES.find(([sample]) => sample === name).slice(1))]));

/** The highest `tick` among the tags of the processors of a blueprint string, at any depth. */
function lastTick(string) {
  const ticks = processorsIn(decodeString(string)).flatMap(({ tags }) => [tags?.tick ?? 0, ...(typeof tags?.blueprint === "string" ? [lastTick(tags.blueprint)] : [])]);
  return Math.max(0, ...ticks);
}

/**
 * The cases of the second run that build what the editor wrote: `written` are the edits of lib/compaktCircuitEdits.ts
 * ([{ key, input, what, path, string, warnings, findings }]) applied to the exports of the first run.
 */
export function editorCases(first, written) {
  const of = (key) => {
    const found = written.find((entry) => entry.key === key);
    if (!found) throw new Error(`the editor wrote no '${key}'`);
    return found;
  };
  const sampleOf = (name) => {
    const [, label, as] = SAMPLES.find(([sample]) => sample === name);
    return { with: label, as };
  };
  const wiredOut = { red: { "signal-A": 5, "signal-B": 6 }, green: { "signal-C": 1 } };
  const wires = [{ op: "connected", processor: 1, iopoint: 1 }, { op: "connected", processor: 1, iopoint: 2 }];
  /** Built, blueprinted, opened in the mod's editor and left, blueprinted again; both blueprints are held against `against`, a sample. */
  const roundTrip = (key, expected, { against, before = [], after = [] } = {}) => {
    const { input, what, path, string, warnings, findings } = of(key);
    return {
      label: `editor: ${key}`, asks: `${what}: built, blueprinted, and blueprinted again after the mod's editor`, editor: { from: input, path, warnings, findings }, compare: sampleOf(against ?? input),
      steps: [...built(string), signals(expected), ...before, exported("as built"), ...edited(), { op: "processors" }, signals(expected), ...after, exported("edited")],
    };
  };
  /** A model stored at a tick after every tick of `sample`; then the sample as the game wrote it and what the editor made of it, side by side. */
  const model = (key, fromModel, expected) => {
    const { input, what, path, string, warnings, findings } = of(key);
    const sample = exportOf(first, sampleOf(input).with, sampleOf(input).as);
    return {
      label: `editor: ${key}`, editor: { from: input, path, warnings, findings },
      asks:
        `d: ${what}. The model (A = 5) is stored in this game at a tick after the tick of the sample. Processor 1 is the one the model is made from, ` +
        "processor 2 the sample as the game wrote it, with its tick, and processor 3 what the editor wrote",
      steps: [
        { op: "wait", ticks: lastTick(sample) + 10 }, ...built(single(PROCESSOR_1X1, { blueprint: encodeString(innerCircuit({ extras: false })) })),
        { op: "open", processor: 1 }, { op: "add_model", processor: 1, name: MODEL }, { op: "close", processor: 1 }, WAIT, { op: "models", name: PROCESSOR_1X1 },
        { op: "import", string: sample }, { op: "build", at: at(8, 0) }, WAIT, { op: "import", string }, { op: "build", at: at(16, 0) }, WAIT,
        { op: "processors" }, signals(fromModel, 2), signals(expected, 3), exported("as built"),
      ],
    };
  };
  return [
    roundTrip("untouched, processor", OUT), roundTrip("untouched, wired", wiredOut, { before: wires }), roundTrip("untouched, nested", NESTED_OUT),
    { ...roundTrip("untouched, book", wiredOut, { against: "wired", before: wires }), asks: `${of("untouched, book").what}: the blueprint in the first slot of the book built, blueprinted, and blueprinted again after the mod's editor` },
    roundTrip("untouched, processor_1x1", OUT), roundTrip("untouched, processor-1x1_8", OUT),
    roundTrip("a constant changed", out(13)),
    roundTrip("an entity in front, proc_index follows", nestedOut(5, 6)),
    roundTrip("a write two levels down", nestedOut(13)),
    model("a model, the tick dropped", out(5), out(13)),
    model("a nested model, the tick dropped", nestedOut(5), nestedOut(13)),
    roundTrip("a lamp added, processor", OUT, { after: [{ op: "lamp_tags", processor: 1 }] }),
    roundTrip("a lamp added, processor_1x1", OUT, { after: [{ op: "lamp_tags", processor: 1 }] }),
    roundTrip("the nested processor removed", { red: { "signal-D": 4 }, green: {} }),
    roundTrip("the blueprint itself, wired", wiredOut, { before: wires }),
    roundTrip("the blueprint itself, nested", NESTED_OUT),
    roundTrip("the blueprint itself, book", wiredOut, { against: "wired", before: wires }),
  ];
}
