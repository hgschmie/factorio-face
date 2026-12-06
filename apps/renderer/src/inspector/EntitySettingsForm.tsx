// Dispatches to the settings form of the entity's kind. All forms are controlled: they render `entity` and emit a
// complete replacement through `onChange`. A prototype without a form (`hasSettingsForm`) gets a line that says so, and a
// generic entity the notes of the editor on its type in front of its settings. An entity of the mod "Compakt circuits" has
// what its tags say in front of everything, to read and not to change.
import type { Entity } from "@face/model";
import { useMemo } from "react";
import { compaktTagRows } from "../entities/compaktTags.ts";
import { hasSettingsForm } from "../entities/kindInfo.ts";
import { prototypeNotes } from "../entities/typeInfo.ts";
import { ArithmeticForm } from "./ArithmeticForm.tsx";
import { ConstantForm } from "./ConstantForm.tsx";
import { DeciderForm } from "./DeciderForm.tsx";
import { GenericForm } from "./GenericForm.tsx";
import { LampForm } from "./LampForm.tsx";
import { SelectorForm } from "./SelectorForm.tsx";
import { SpeakerForm } from "./SpeakerForm.tsx";

export interface EntitySettingsFormProps {
  readonly entity: Entity;
  onChange(next: Entity): void;
}

function KindForm({ entity, onChange }: EntitySettingsFormProps) {
  switch (entity.kind) {
    case "constant":
      return <ConstantForm entity={entity} onChange={onChange} />;
    case "arithmetic":
      return <ArithmeticForm entity={entity} onChange={onChange} />;
    case "decider":
      return <DeciderForm entity={entity} onChange={onChange} />;
    case "selector":
      return <SelectorForm entity={entity} onChange={onChange} />;
    case "lamp":
      return <LampForm entity={entity} onChange={onChange} />;
    case "pole":
      // A pole has nothing to set.
      return null;
    case "speaker":
      return <SpeakerForm entity={entity} onChange={onChange} />;
    case "entity":
      return <GenericForm entity={entity} onChange={onChange} />;
  }
}

/** The tags of an entity of the mod, as a list of what they say. The editor does not change them. */
function CompaktTags({ entity }: { readonly entity: Entity }) {
  // Reading the circuit of a processor decodes its string: once per entity and kept data.
  const rows = useMemo(() => compaktTagRows(entity), [entity.prototype, entity.blueprintData]);
  if (rows.length === 0) return null;
  return (
    <section className="form-section compakt-tags" aria-label="Compakt circuit">
      <div className="section-label">
        <span>Compakt circuit</span>
      </div>
      <dl className="tag-list">
        {rows.map((row, index) => (
          <div key={index}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      <p className="muted-note">Set by the mod. The editor does not change these tags and writes them back on export.</p>
    </section>
  );
}

export function EntitySettingsForm({ entity, onChange }: EntitySettingsFormProps) {
  if (!hasSettingsForm(entity.prototype)) {
    return (
      <div className="settings-notes">
        <CompaktTags entity={entity} />
        <p className="muted-note" data-note="settings-not-shown">
          The settings of this entity are not shown here. They stay in the source as they are.
        </p>
      </div>
    );
  }
  const notes = entity.kind === "entity" ? prototypeNotes(entity.prototype) : [];
  return (
    <>
      <CompaktTags entity={entity} />
      {notes.length > 0 && (
        <div className="settings-notes">
          {notes.map((note) => (
            <p key={note} className="muted-note prototype-note">
              {note}
            </p>
          ))}
        </div>
      )}
      <KindForm entity={entity} onChange={onChange} />
    </>
  );
}
