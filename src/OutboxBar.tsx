// Status of the changes waiting to be sent (see outbox.ts). Shows nothing when everything is sent.
import { useEffect, useState } from "preact/hooks";
import { clearRejected, flush, outboxState, subscribe } from "./outbox";

export function useOutbox() {
  const [s, setS] = useState(outboxState);
  useEffect(() => subscribe(setS), []);
  return s;
}

export function OutboxBar() {
  const { waiting, sending, offline, rejected } = useOutbox();
  const n = (k: number) => `${k} change${k === 1 ? "" : "s"}`;

  if (rejected.length) {
    return (
      <div class="save-bar error" id="save-rejected">
        <span>
          Todoist refused {n(rejected.length)} (“{rejected[0]}”{rejected.length > 1 ? ", …" : ""}). The task may have been
          changed or deleted elsewhere.
        </span>
        <button onClick={clearRejected}>OK</button>
      </div>
    );
  }
  if (waiting && offline && !sending) {
    return (
      <div class="save-bar waiting" id="save-waiting">
        <span>
          No connection: {n(waiting)} waiting. They're kept on this device and sent automatically.
        </span>
        <button onClick={() => void flush()}>Retry now</button>
      </div>
    );
  }
  return waiting ? <div class="save-bar muted" id="saving">Saving…</div> : null;
}
