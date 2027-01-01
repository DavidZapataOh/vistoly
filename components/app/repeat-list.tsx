"use client";

import { useState } from "react";
import { entrySummary, isEntryComplete, repeatUi } from "@/lib/expediente/repeat-screens";
import { OLD_TEXT, readEntries, repeatGroup, writeEntries } from "@/lib/visa-engine/ds160/repeat";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";

/** Every job, trip, or person the traveler has added, the first one included. */
export function RepeatList({
  listId,
  answers,
  error,
  onPatch,
  onOpen,
  onOpenFirst,
}: {
  listId: string;
  answers: Ds160Answers;
  error?: string;
  onPatch: (patch: Ds160Answers) => void;
  onOpen: (index: number) => void;
  onOpenFirst: () => void;
}) {
  const [removing, setRemoving] = useState<number | null>(null);
  const group = repeatGroup(listId)!;
  const entries = readEntries(group, answers[listId]);
  const all: Ds160Answers[] = [answers, ...entries];

  function remove(position: number) {
    setRemoving(null);
    const [next, ...rest] = entries;
    if (position > 0) {
      onPatch({ [listId]: writeEntries(entries.filter((_, index) => index !== position - 1)) });
    } else if (next) {
      // The first one uses the plain fields, so the second takes its place.
      onPatch({ ...Object.fromEntries(group.fields.map((id) => [id, next[id] ?? ""])), [listId]: writeEntries(rest) });
    }
  }

  return (
    <div className="ex-repeat" id={listId} tabIndex={-1}>
      <ul className="ex-entries">
        {all.map((entry, position) => {
          const { title, detail, dates } = entrySummary(listId, entry);
          const complete = isEntryComplete(listId, entry);
          const name = title || "Sin terminar";
          return (
            <li key={position} className={complete ? "ex-entry" : "ex-entry pending"}>
              <p className="ex-entry-title">{name}</p>
              {[detail, dates].filter(Boolean).map((line) => (
                <p key={line} className="ex-entry-detail">{line}</p>
              ))}
              {position > 0 && entry[OLD_TEXT] && !complete ? <p className="ex-entry-detail">Escribiste: “{String(entry[OLD_TEXT])}”</p> : null}
              {!complete ? <p className="ex-field-error">Faltan datos.</p> : null}
              <div className="ex-entry-actions">
                {removing === position ? (
                  <>
                    <button type="button" onClick={() => remove(position)}>Sí, quitar</button>
                    <button type="button" className="quiet" onClick={() => setRemoving(null)}>No</button>
                  </>
                ) : (
                  <>
                    <button type="button" aria-label={`Editar ${name}`} onClick={() => (position === 0 ? onOpenFirst() : onOpen(position - 1))}>
                      {complete ? "Editar" : "Completar"}
                    </button>
                    {/* With only one, leaving it out is the answer to the previous question. */}
                    {entries.length > 0 && (position > 0 || !entries[0]![OLD_TEXT] || isEntryComplete(listId, entries[0]!)) ? (
                      <button type="button" className="quiet" aria-label={`Quitar ${name}`} onClick={() => setRemoving(position)}>
                        Quitar
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {entries.length < group.max ? (
        <button type="button" className="ex-add-entry" onClick={() => onOpen(entries.length)}>
          + {repeatUi(listId).addEs}
        </button>
      ) : null}
      {error ? (
        <p id={`${listId}-error`} className="ex-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
