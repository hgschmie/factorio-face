-- Scenario run headless by tools/game-probe/compakt-circuit.mjs via `factorio --test-scenario`, with the mod "Compakt circuits"
-- switched on. The tool puts one line in front of this file: CASES_JSON, as [{ label, steps: [{ op, ... }] }]. Every case gets a
-- surface of its own and its steps are run one per tick, so that the mod's own handlers run in between and its tick stamps
-- differ; what each step saw goes to script-output/face-compakt-circuit.json as [{ label, steps: [{ op, ... }] }]. A step the
-- game refuses is recorded with its error and the rest goes on. The steps:
--   import     { string, slot? }           import_stack into the working stack; of a book the blueprint in `slot` (1 without)
--   reexport   { string }                  import_stack and export_stack, nothing else: what the game's own reader keeps
--   build      { at?, revive? }            build_blueprint of the working stack; the ghosts are revived, processors first
--   revive     {}                          the ghosts of the surface are revived, processors first
--   place      { name, position, signal?, count? }   create_entity; a constant combinator gets one signal
--   wire       { processor, iopoint, to, color }     a wire from a connection point of a processor to a placed entity
--   blueprint  { raise?, area? }           create_blueprint of the surface into the working stack and export_stack; with `raise`
--                                          (the default) the mod's event on_script_setup_blueprint is raised in between
--   book       {}                          the working stack inside a new blueprint book, exported
--   entities   {}                          what stands on the surface, as counts by name
--   processors {}                          what the mod keeps for every processor of the surface
--   signals    { processor, iopoint }      the signals on a connection point of a processor
--   connected  { processor, iopoint }      what the wires of a connection point lead to
--   open, close { processor }              the mod's editor for a processor (see compakt-circuit-hook.lua)
--   inner      { processor }               what stands on the editing surface of an open processor
--   add_model  { processor, name }         the open processor's circuit becomes a model
--   models     { name }                    the models the mod has stored for a kind of processor
--   lamp_tags  { processor }               the tags of the lamps in the circuit the mod keeps for a processor, numbers as hexadecimal texts
--   wait       { ticks }
-- Processors are counted from 1 in the order of their positions (x, then y); placed entities in the order they were placed.

local OUTPUT = "face-compakt-circuit.json"
local ERROR_OUTPUT = "face-compakt-circuit-error.txt"
local HOOK = "face-compakt-probe"
local MAIN = defines.inventory.item_main
local HALF = 24
local AREA = { { -HALF, -HALF }, { HALF, HALF } }
local PROCESSORS = { "compaktcircuit-processor", "compaktcircuit-processor_1x1", "compaktcircuit-processor-1x1_8" }
local IS_PROCESSOR = {}
for _, name in ipairs(PROCESSORS) do IS_PROCESSOR[name] = true end
local CONNECTORS = { red = defines.wire_connector_id.circuit_red, green = defines.wire_connector_id.circuit_green }

-- An error without the line of this file it was raised on, which is not the game's and changes with the file.
local function message(err) return (string.gsub(tostring(err), "^__level__/control.lua:%d+: ", "")) end

-- A flat floor without anything on it, so that every ghost can be revived.
local function new_surface(name)
  local surface = game.create_surface(name, { width = 4 * HALF, height = 4 * HALF, default_enable_all_autoplace_controls = false, autoplace_settings = { entity = { treat_missing_as_default = false }, decorative = { treat_missing_as_default = false } } })
  surface.request_to_generate_chunks({ 0, 0 }, 2)
  surface.force_generate_chunk_requests()
  local tiles = {}
  for x = -HALF - 8, HALF + 7 do
    for y = -HALF - 8, HALF + 7 do tiles[#tiles + 1] = { name = "refined-concrete", position = { x, y } } end
  end
  surface.set_tiles(tiles)
  for _, entity in pairs(surface.find_entities()) do entity.destroy() end
  return surface
end

local function by_position(a, b)
  if a.position.x ~= b.position.x then return a.position.x < b.position.x end
  return a.position.y < b.position.y
end

local function processors_of(surface)
  local found = surface.find_entities_filtered({ name = PROCESSORS })
  table.sort(found, by_position)
  return found
end

local function processor_of(context, step)
  local processor = processors_of(context.surface)[step.processor or 1]
  if not processor then error("the surface has no processor " .. tostring(step.processor or 1)) end
  return processor
end

local function iopoint_of(context, step)
  local processor = processor_of(context, step)
  local info = remote.call(HOOK, "info", processor)
  local point = info and info.iopoints and info.iopoints[step.iopoint]
  if not (point and point.valid) then error("the processor has no connection point " .. tostring(step.iopoint)) end
  return point, processor
end

local function count_by_name(entities)
  local counts = {}
  for _, entity in pairs(entities) do
    local name = entity.type == "entity-ghost" and ("ghost of " .. entity.ghost_name) or entity.name
    counts[name] = (counts[name] or 0) + 1
  end
  return counts
end

local function signals_of(entity, connector)
  local out = {}
  for _, signal in pairs(entity.get_signals(connector) or {}) do out[signal.signal.name] = signal.count end
  return out
end

local OPS = {}

function OPS.import(context, step)
  local scratch = context.inventory[2]
  scratch.clear()
  local out = { result = scratch.import_stack(step.string) }
  if not scratch.valid_for_read then return out end
  out.item = scratch.name
  local source = scratch
  if scratch.is_blueprint_book then
    source = scratch.get_inventory(MAIN)[step.slot or 1]
    out.slot = step.slot or 1
  end
  context.stack.set_stack(source)
  out.entities = context.stack.get_blueprint_entity_count()
  return out
end

function OPS.reexport(context, step)
  local scratch = context.inventory[2]
  scratch.clear()
  local out = { result = scratch.import_stack(step.string) }
  if scratch.valid_for_read then out.string = scratch.export_stack() end
  return out
end

-- A processor first: the mod revives the ghosts of its connection points when the processor is built. What the mod raises while
-- one ghost is revived is kept and the others are still revived.
local function revive(surface)
  local ghosts, errors = surface.find_entities_filtered({ type = "entity-ghost" }), {}
  table.sort(ghosts, by_position)
  for _, first in ipairs({ true, false }) do
    for _, ghost in ipairs(ghosts) do
      if ghost.valid and (IS_PROCESSOR[ghost.ghost_name] == true) == first then
        local ok, err = pcall(ghost.silent_revive, { raise_revive = true })
        if not ok then errors[#errors + 1] = message(err) end
      end
    end
  end
  return { left = count_by_name(surface.find_entities_filtered({ type = "entity-ghost" })), errors = #errors > 0 and errors or nil }
end

function OPS.build(context, step)
  local ghosts = context.stack.build_blueprint({ surface = context.surface, force = "player", position = step.at or { 0, 0 }, build_mode = defines.build_mode.forced, raise_built = true })
  local out = { ghosts = count_by_name(ghosts) }
  if step.revive == false then return out end
  local revived = revive(context.surface)
  out.left, out.errors = revived.left, revived.errors
  return out
end

function OPS.revive(context) return revive(context.surface) end

function OPS.place(context, step)
  local entity = context.surface.create_entity({ name = step.name, position = step.position, force = "player", raise_built = true })
  if not entity then error("the game did not place " .. step.name) end
  if step.signal then
    entity.get_or_create_control_behavior().get_section(1).filters = { { value = { type = "virtual", name = step.signal, quality = "normal", comparator = "=" }, min = step.count or 1 } }
  end
  context.placed[#context.placed + 1] = entity
  return { placed = #context.placed, position = entity.position }
end

function OPS.wire(context, step)
  local point = iopoint_of(context, step)
  local target = context.placed[step.to]
  local connector = CONNECTORS[step.color]
  return { connected = point.get_wire_connector(connector, true).connect_to(target.get_wire_connector(connector, true), false) }
end

function OPS.blueprint(context, step)
  local stack = context.stack
  stack.set_stack({ name = "blueprint" })
  local mapping = stack.create_blueprint({ surface = context.surface, force = "player", area = step.area or AREA })
  local out = { mapped = #mapping }
  if not stack.is_blueprint_setup() then
    out.empty = true
    return out
  end
  if step.raise ~= false then script.raise_event("on_script_setup_blueprint", { stack = stack, mapping = mapping, surface = context.surface }) end
  out.string = stack.export_stack()
  return out
end

function OPS.book(context)
  local book = context.inventory[3]
  book.set_stack({ name = "blueprint-book" })
  local inventory = book.get_inventory(MAIN)
  inventory.insert({ name = "blueprint", count = 1 })
  inventory[1].set_stack(context.stack)
  book.label = "compakt circuit"
  return { string = book.export_stack() }
end

function OPS.entities(context) return { counts = count_by_name(context.surface.find_entities()) } end

function OPS.processors(context)
  local out = {}
  for index, processor in ipairs(processors_of(context.surface)) do
    local info = remote.call(HOOK, "info", processor) or { unknown = true }
    -- Where each connection point stands relative to the processor, in the order of their indexes.
    local offsets = {}
    for at, point in ipairs(info.iopoints or {}) do
      if point.valid then offsets[at] = { x = point.position.x - processor.position.x, y = point.position.y - processor.position.y } end
    end
    info.iopoints = offsets
    info.name, info.position, info.direction = processor.name, processor.position, processor.direction
    -- What the mod built for the packed circuit stands on the processor itself.
    local box = processor.bounding_box
    info.packed = count_by_name(context.surface.find_entities_filtered({ area = box }))
    out[index] = info
  end
  return { processors = out }
end

function OPS.signals(context, step)
  local point = iopoint_of(context, step)
  return { red = signals_of(point, CONNECTORS.red), green = signals_of(point, CONNECTORS.green) }
end

function OPS.connected(context, step)
  local point, processor = iopoint_of(context, step)
  local out = { offset = { x = point.position.x - processor.position.x, y = point.position.y - processor.position.y }, wires = {} }
  for id, connector in pairs(point.get_wire_connectors(false)) do
    for _, connection in pairs(connector.connections) do
      local owner = connection.target.owner
      out.wires[#out.wires + 1] = { connector = id, to = owner.name, to_connector = connection.target.wire_connector_id, origin = connection.origin == defines.wire_origin.script and "script" or "player" }
    end
  end
  table.sort(out.wires, function(a, b)
    if a.connector ~= b.connector then return a.connector < b.connector end
    return a.to < b.to
  end)
  return out
end

function OPS.open(context, step) return { surface_made = remote.call(HOOK, "open", processor_of(context, step)) ~= nil } end

function OPS.close(context, step) return { recursion_error = remote.call(HOOK, "close", processor_of(context, step)) } end

function OPS.inner(context, step)
  local info = remote.call(HOOK, "info", processor_of(context, step))
  if not (info and info.surface) then error("the processor has no editing surface") end
  local out = {}
  for _, entity in pairs(game.surfaces[info.surface].find_entities()) do
    local ghost = entity.type == "entity-ghost"
    out[#out + 1] = { name = ghost and entity.ghost_name or entity.name, ghost = ghost or nil, position = entity.position }
  end
  table.sort(out, function(a, b)
    if a.name ~= b.name then return a.name < b.name end
    return by_position(a, b)
  end)
  return { entities = out, internal_iopoints = info.internal_iopoints }
end

function OPS.add_model(context, step) return { refused = remote.call(HOOK, "add_model", processor_of(context, step), step.name) } end

function OPS.models(_, step) return { models = remote.call(HOOK, "models", "player", step.name) } end

-- A number as a hexadecimal floating point text (0x1.8p1 is 3), which names one double: the decimal texts of the game, in its
-- JSON and from string.format alike, are not always the nearest ones.
local function exact(number)
  if not number then return nil end
  if number == 0 then return "0x0p0" end
  local mantissa, exponent = math.frexp(math.abs(number))
  local fraction = mantissa * 2 - 1
  local high = math.floor(fraction * 2 ^ 24)
  local low = (fraction * 2 ^ 24 - high) * 2 ^ 28
  return string.format("%s0x1.%06x%07xp%d", number < 0 and "-" or "", high, low, exponent - 1)
end

function OPS.lamp_tags(context, step)
  local processor = processor_of(context, step)
  local info = remote.call(HOOK, "info", processor)
  if not (info and info.blueprint) then error("the mod keeps no circuit for the processor") end
  local scratch = context.inventory[2]
  scratch.clear()
  scratch.import_stack(info.blueprint)
  local lamps = {}
  for _, entity in pairs(scratch.get_blueprint_entities() or {}) do
    if entity.name == "small-lamp" then
      local tags = entity.tags or {}
      local place = tags.ext_position or {}
      lamps[#lamps + 1] = { position = entity.position, ext_name = tags.ext_name, x = exact(place.x), y = exact(place.y) }
    end
  end
  -- What the mod's editor takes off the y of every lamp (scripts/build.lua, save_packed_circuits2), computed here as it computes it.
  local box = processor.selection_box
  local width = box.right_bottom.x - box.left_top.x
  local scale = width / 2.4
  return { width = width, raised = exact(scale * 0.1), lamps = lamps }
end

function OPS.wait() return {} end

local cases, record
local at_case, at_step, waiting, context = 1, 0, 0, nil

-- One step per tick; true once every case is through.
local function advance()
  if not cases then
    cases = helpers.json_to_table(CASES_JSON)
    record = { game_version = helpers.game_version, active_mods = script.active_mods, cases = {} }
  end
  if waiting > 0 then
    waiting = waiting - 1
    return false
  end
  local case = cases[at_case]
  if not case then return true end
  if at_step == 0 then
    context = { surface = new_surface("face-compakt-" .. at_case), inventory = game.create_inventory(3), placed = {} }
    context.stack = context.inventory[1]
    record.cases[at_case] = { label = case.label, steps = {} }
    at_step = 1
    return false
  end
  local step = case.steps[at_step]
  if not step then
    context.inventory.destroy()
    at_case, at_step = at_case + 1, 0
    return false
  end
  local ok, result = pcall(OPS[step.op] or function() error("no such step") end, context, step)
  local seen = ok and result or { error = message(result) }
  seen.op, seen.tick, seen.as = step.op, game.tick, step.as
  record.cases[at_case].steps[at_step] = seen
  at_step = at_step + 1
  if step.op == "wait" then waiting = step.ticks or 1 end
  return false
end

local finished = false
script.on_event(defines.events.on_tick, function()
  if finished then return end
  local ok, done = pcall(advance)
  if ok and not done then return end
  finished = true
  if ok then helpers.write_file(OUTPUT, helpers.table_to_json(record)) else helpers.write_file(ERROR_OUTPUT, message(done)) end
  script.finish_test(ok)
end)
