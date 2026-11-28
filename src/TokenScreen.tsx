import { useState } from "preact/hooks";
import { getProjects, type Project } from "./api";

type Props = { onSaved: (token: string, projects: Project[]) => void };

export function TokenScreen({ onSaved }: Props) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: Event) {
    e.preventDefault();
    const token = value.trim();
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const projects = await getProjects(token); // also checks the token works
      onSaved(token, projects);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reach Todoist");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main class="screen">
      <h1>Todoist Sort</h1>
      <p>Paste your Todoist API token. You'll find it in Todoist → Settings → Integrations → Developer.</p>
      <p class="muted">It is stored only in this browser, on this device.</p>
      <form onSubmit={submit}>
        <input
          id="token"
          type="password"
          autocomplete="off"
          placeholder="API token"
          value={value}
          onInput={(e) => setValue((e.target as HTMLInputElement).value)}
        />
        <button type="submit" class="primary" disabled={busy || !value.trim()}>
          {busy ? "Checking…" : "Save"}
        </button>
      </form>
      {error && <p class="error">{error}</p>}
    </main>
  );
}
