import { useEffect, useState } from "preact/hooks";
import { getOverdueAndToday, getProjectTasks, getProjects, getSections, type Project, type Section, type Task } from "./api";
import { AutoBanner, type AutoResult } from "./AutoBanner";
import { autoComplete, isAutoCandidate, undoAutoComplete } from "./autoComplete";
import { todayISO } from "./dates";
import { Deck, sortDeck } from "./Deck";
import { DeckPicker, type DeckChoice } from "./DeckPicker";
import { TokenScreen } from "./TokenScreen";
import { forgetToken, loadToken, saveToken } from "./storage";

export function App() {
  const [token, setToken] = useState(loadToken);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState("");
  const [deck, setDeck] = useState<DeckChoice | null>(null);

  // Saved token: load projects on start.
  useEffect(() => {
    if (!token || projects) return;
    getProjects(token)
      .then(setProjects)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not reach Todoist"));
  }, [token]);

  function logout() {
    forgetToken();
    setToken("");
    setProjects(null);
    setError("");
    setDeck(null);
  }

  if (!token) {
    return (
      <TokenScreen
        onSaved={(t, p) => {
          saveToken(t);
          setToken(t);
          setProjects(p);
        }}
      />
    );
  }
  if (error) {
    return (
      <main class="screen">
        <p class="error">{error}</p>
        <button onClick={() => location.reload()}>Retry</button>
        <button class="link" onClick={logout}>Forget token</button>
      </main>
    );
  }
  if (!projects) return <main class="screen muted">Loading projects…</main>;
  if (deck) return <DeckLoader token={token} choice={deck} projects={projects} onClose={() => setDeck(null)} />;
  return <DeckPicker projects={projects} onStart={setDeck} onForgetToken={logout} />;
}

type LoaderProps = { token: string; choice: DeckChoice; projects: Project[]; onClose: () => void };

// TEMPORARY safety gate while testing step 2b: auto-complete only touches tasks in this project.
// Set to null once the user approves running it on real tasks.
const AUTO_COMPLETE_ONLY_IN: string | null = "Sandbox (todoist-sort)";

const message = (e: unknown) => (e instanceof Error ? e.message : "Could not reach Todoist");

// Loads the deck's tasks (subtasks removed), auto-completes overdue daily/weekly recurring ones,
// then shows the rest as a sorted deck.
function DeckLoader({ token, choice, projects, onClose }: LoaderProps) {
  const [data, setData] = useState<{ tasks: Task[]; sections: Section[]; auto: AutoResult } | null>(null);
  const [status, setStatus] = useState("Loading tasks…");
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const [all, sections] = await Promise.all([
        choice.kind === "overdue-today"
          ? getOverdueAndToday(token)
          : Promise.all(choice.projectIds.map((id) => getProjectTasks(token, id))).then((lists) => lists.flat()),
        getSections(token),
      ]);
      const tasks = all.filter((t) => !t.parent_id);
      const today = todayISO();
      const gate = AUTO_COMPLETE_ONLY_IN && projects.find((p) => p.name === AUTO_COMPLETE_ONLY_IN)?.id;
      const candidates = tasks.filter((t) => isAutoCandidate(t, today) && (!AUTO_COMPLETE_ONLY_IN || t.project_id === gate));

      let auto: AutoResult = { done: [], failed: 0 };
      if (candidates.length) {
        setStatus(`Auto-completing ${candidates.length} recurring task${candidates.length === 1 ? "" : "s"}…`);
        try {
          const r = await autoComplete(token, candidates, today);
          auto = { done: r.done, failed: r.failed.length };
        } catch (e) {
          auto = { done: [], failed: candidates.length, error: message(e) };
        }
      }
      const doneIds = new Set(auto.done.map((d) => d.task.id));
      setData({ tasks: sortDeck(tasks.filter((t) => !doneIds.has(t.id))), sections, auto });
    })().catch((e) => setError(message(e)));
  }, []);

  if (error || !data) {
    return (
      <main class="screen">
        {error ? <p class="error">{error}</p> : <p class="muted">{status}</p>}
        <button onClick={onClose}>Back</button>
      </main>
    );
  }

  async function undoAll() {
    const { done } = data!.auto;
    let failed: Task[];
    try {
      failed = await undoAutoComplete(token, done);
    } catch {
      failed = done.map((d) => d.task);
    }
    const restored = done.map((d) => d.task).filter((t) => !failed.includes(t));
    setData({
      ...data!,
      tasks: sortDeck([...data!.tasks, ...restored]),
      auto: { ...data!.auto, undone: restored.length, undoFailed: failed.length },
    });
  }

  return (
    <Deck
      token={token}
      tasks={data.tasks}
      projects={projects}
      sections={data.sections}
      newTasksInCardProject={choice.kind === "projects"}
      onClose={onClose}
      banner={<AutoBanner auto={data.auto} onUndoAll={undoAll} />}
    />
  );
}
