-- Appended by tools/game-probe/compakt-circuit.mjs to the control.lua of its copy of the mod "Compakt circuits": a remote
-- interface for the scenario of the probe (compakt-circuit.lua). The mod's editor is driven by a player and a GUI, and a headless
-- game has neither, so `open`, `close` and `add_model` do what the mod does there, with the mod's own functions and in its order;
-- nothing of the mod is replaced. `info` reads what the mod keeps for a processor.
local face_build = require("scripts.build")
local face_editor = require("scripts.editor")
local face_input = require("scripts.input")

local function face_procinfo(processor)
  local procinfo = face_build.get_procinfo(processor, false)
  if not procinfo then error("the mod has no record of this processor") end
  return procinfo
end

remote.add_interface("face-compakt-probe", {
  -- What the mod keeps for a processor, or nil.
  info = function(processor)
    local procinfo = face_build.get_procinfo(processor, false)
    if not procinfo then return nil end
    local internal = {}
    for _, point in pairs(procinfo.iopoint_infos or {}) do
      internal[#internal + 1] = { index = point.index, label = point.label, input = point.input, output = point.output, red_display = point.red_display, green_display = point.green_display }
    end
    table.sort(internal, function(a, b) return (a.index or 0) < (b.index or 0) end)
    return {
      blueprint = procinfo.blueprint, has_circuits = procinfo.circuits ~= nil, model = procinfo.model, tick = procinfo.tick, label = procinfo.label, is_packed = procinfo.is_packed,
      value_id = procinfo.value_id, input_values = procinfo.input_values, sprite1 = procinfo.sprite1, sprite2 = procinfo.sprite2, references = procinfo.references,
      surface = procinfo.surface and procinfo.surface.valid and procinfo.surface.name or nil, iopoints = procinfo.iopoints, internal_iopoints = internal,
    }
  end,

  -- editor.edit_selected without the player: the editing surface of the processor, with its circuit built on it.
  open = function(processor)
    local procinfo = face_build.get_procinfo(processor, true)
    local surface = face_editor.get_or_create_surface(procinfo)
    if procinfo.is_packed then
      face_build.restore_packed_circuits(procinfo)
      face_input.apply_parameters(procinfo)
      face_input.disconnect_comms(surface)
    end
    return surface.name
  end,

  -- on_player_changed_surface for a player who leaves the editor of a packed processor through its exit button.
  close = function(processor)
    local procinfo = face_procinfo(processor)
    procinfo.tick = game.tick
    face_build.save_packed_circuits(procinfo)
    if not procinfo.is_packed then error("the processor is not packed") end
    face_editor.delete_surface(procinfo)
    local _, recursion_error = face_build.create_packed_circuit(procinfo)
    face_input.apply_parameters(procinfo)
    return recursion_error
  end,

  -- add_model of scripts/models_lib.lua, for a processor whose editor is open: the circuit becomes the model `name` of its force.
  add_model = function(processor, name)
    local procinfo = face_procinfo(processor)
    if face_build.get_model(processor.force, processor.name, name) then return "model_already_exists" end
    procinfo.model = name
    face_build.save_packed_circuits(procinfo)
    face_build.get_models(processor.force, processor.name)[name] = {
      blueprint = procinfo.blueprint, references = procinfo.references, tick = game.tick, name = name, sprite1 = procinfo.sprite1, sprite2 = procinfo.sprite2,
    }
  end,

  -- The models the mod has stored for a force and a kind of processor, as [{ name, tick, blueprint }].
  models = function(force, processor_name)
    local out = {}
    for name, model in pairs(face_build.get_models(force, processor_name)) do out[#out + 1] = { name = name, tick = model.tick, blueprint = model.blueprint, references = model.references } end
    table.sort(out, function(a, b) return a.name < b.name end)
    return out
  end,
})
