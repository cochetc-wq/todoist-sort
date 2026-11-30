import { useEffect, useRef, useState } from "preact/hooks";
import { getOverdueAndToday, getProjectTasks, getProjects, getSections, type Project, type Section, type Task } from "./api";
import { AutoBanner, type AutoResult } from "./AutoBanner";
import { autoComplete, isAutoCandidate, undoAutoComplete } from "./autoComplete";
import { todayISO } from "./dates";
import { Deck } from "./Deck";
import { dueByToday, sortDeck, withSubprojects } from "./deckTasks";
import { DeckPicker, type DeckChoice } from "./DeckPicker";
import { startOutbox } from "./outbox";
import { cachedReviews, loadReviews, markReviewed, type Reviews } from "./reviews";
import { TokenScreen } from "./TokenScreen";
import { forgetToken, loadToken, saveToken } from "./storage";

export function App() {
  const [token, setToken] = useState(loadToken);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState("");
  const [deck, setDeck] = useState<DeckChoice | null>(null);
  const [notice, setNotice] = useState("");
  const [reviews, setReviews] = useState<Reviews>(cachedReviews);
  const reviewsRef = useRef(reviews);

  // Review dates: refreshed from Todoist on start and each time you come back to the project list.
  useEffect(() => {
    if (!token || deck) return;
    loadReviews(token)
      .then((r) => {
        reviewsRef.current = r;
        setReviews(r);
      })
      .catch(() => {}); // offline: the local copy is shown
  }, [token, deck]);

  function projectsReviewed(projectIds: string[]) {
    const reviewedProjects = projectIds.map((id) => ({ id, name: projects?.find((p) => p.id === id)?.name ?? "project" }));
    reviewsRef.current = markReviewed(reviewsRef.current, reviewedProjects, todayISO());
    setReviews(reviewsRef.current);
  }

  // On start: first send changes left over from last time (so lists are up to date), then load projects.
  useEffect(() => {
    if (!token) return;
    (async () => {
      const sent = await startOutbox(token);
      if (sent) setNotice(`${sent} change${sent === 1 ? " from your last session was" : "s from your last session were"} sent to Todoist.`);
      if (!projects) setProjects(await getProjects(token));
    })().catch((e) => setError(e instanceof Error ? e.message : "Could not reach Todoist"));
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
  if (deck) {
    return <DeckLoader token={token} choice={deck} projects={projects} onReviewed={projectsReviewed} onClose={() => setDeck(null)} />;
  }
  return <DeckPicker projects={projects} reviews={reviews} notice={notice} onStart={setDeck} onForgetToken={logout} />;
}

type LoaderProps = { token: string; choice: DeckChoice; projects: Project[]; onReviewed: (projectIds: string[]) => void; onClose: () => void };

const message = (e: unknown) => (e instanceof Error ? e.message : "Could not reach Todoist");

// Loads the deck's tasks (subtasks removed; a ticked project brings its subprojects), auto-completes overdue
// daily/weekly recurring ones, then shows the rest as a sorted deck.
function DeckLoader({ token, choice, projects, onReviewed, onClose }: LoaderProps) {
  const [projectIds] = useState(() => (choice.kind === "projects" ? withSubprojects(projects, choice.projectIds) : []));
  const onlyDue = choice.kind === "projects" && choice.onlyDue;
  const [data, setData] = useState<{ tasks: Task[]; sections: Section[]; auto: AutoResult } | null>(null);
  const [status, setStatus] = useState("Loading tasks…");
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const [all, sections] = await Promise.all([
        choice.kind === "overdue-today"
          ? getOverdueAndToday(token)
          : Promise.all(projectIds.map((id) => getProjectTasks(token, id))).then((lists) => lists.flat()),
        getSections(token),
      ]);
      const today = todayISO();
      const topLevel = all.filter((t) => !t.parent_id);
      const tasks = onlyDue ? dueByToday(topLevel, today) : topLevel;
      const candidates = tasks.filter((t) => isAutoCandidate(t, today));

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
      reviewable={onlyDue ? [] : projectIds} // a partial review (only overdue + today) doesn't count
      onReviewed={onReviewed}
      onClose={onClose}
      banner={<AutoBanner auto={data.auto} onUndoAll={undoAll} />}
    />
  );
}
