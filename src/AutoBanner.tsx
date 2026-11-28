import { useState } from "preact/hooks";
import type { AutoDone } from "./autoComplete";
import { dueLabel, todayISO } from "./dates";
import { plain } from "./TaskCard";

export type AutoResult = { done: AutoDone[]; failed: number; error?: string; undone?: number; undoFailed?: number };

type Props = { auto: AutoResult; onUndoAll: () => Promise<void> };

// Shown above the first card only; it disappears once the first card is decided.
export function AutoBanner({ auto, onUndoAll }: Props) {
  const [busy, setBusy] = useState(false);
  const today = todayISO();
  const n = auto.done.length;

  if (auto.undone !== undefined) {
    return (
      <div class="auto-banner" id="auto-banner">
        Undo done: {auto.undone} task{auto.undone === 1 ? " is" : "s are"} back in the deck.
        {!!auto.undoFailed && <p class="error">{auto.undoFailed} could not be restored; check them in Todoist.</p>}
      </div>
    );
  }
  if (n === 0 && !auto.failed) return null;

  return (
    <div class="auto-banner" id="auto-banner">
      {n > 0 && (
        <>
          <strong>Auto-completed {n} recurring task{n === 1 ? "" : "s"}</strong>
          <details>
            <summary>Show</summary>
            <ul>
              {auto.done.map(({ task, after }) => (
                <li key={task.id}>
                  {plain(task.content)} <span class="muted">→ {dueLabel(after.due, today).text}</span>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
      {auto.failed > 0 && (
        <p class="error">
          {auto.error ? `Auto-complete failed (${auto.error}). ` : ""}
          {auto.failed} couldn't be completed; they're shown as cards.
        </p>
      )}
      {n > 0 && (
        <button
          id="undo-all"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onUndoAll();
          }}
        >
          {busy ? "Undoing…" : "Undo all"}
        </button>
      )}
    </div>
  );
}
