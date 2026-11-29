import { useState } from "preact/hooks";
import type { Project } from "./api";
import { daysBetween, shortDay, todayISO } from "./dates";
import type { Reviews } from "./reviews";
import { OutboxBar } from "./OutboxBar";
import { loadCollapsed, loadSelectedProjects, saveCollapsed, saveSelectedProjects } from "./storage";

export type DeckChoice = { kind: "overdue-today" } | { kind: "projects"; projectIds: string[] };

type Props = {
  projects: Project[];
  reviews: Reviews; // last review date per project
  notice: string; // e.g. changes from the last session that were just sent
  onStart: (choice: DeckChoice) => void;
  onForgetToken: () => void;
};

type Row = { project: Project; depth: number; descendants: string[] };

// Projects in the same order and nesting as in Todoist. Children of collapsed projects are skipped
// unless showAll (used while searching, so matches inside collapsed projects still appear).
function flatten(projects: Project[], collapsed: Set<string>, showAll: boolean): Row[] {
  const children = new Map<string | null, Project[]>();
  for (const p of projects) {
    if (p.is_archived) continue;
    const key = p.parent_id ?? null;
    children.set(key, [...(children.get(key) ?? []), p]);
  }
  const sorted = (parent: string | null) =>
    (children.get(parent) ?? []).sort(
      (a, b) => Number(!!b.inbox_project) - Number(!!a.inbox_project) || a.child_order - b.child_order,
    );
  const descendantsOf = (id: string): string[] => sorted(id).flatMap((c) => [c.id, ...descendantsOf(c.id)]);

  const out: Row[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const p of sorted(parent)) {
      out.push({ project: p, depth, descendants: descendantsOf(p.id) });
      if (showAll || !collapsed.has(p.id)) walk(p.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

// Case- and accent-insensitive: "evolution" finds "ÉVOLUTION", "elec" finds "Électricité".
const normalize = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function DeckPicker({ projects, reviews, notice, onStart, onForgetToken }: Props) {
  const today = todayISO();
  const [query, setQuery] = useState("");
  const existing = new Set(projects.map((p) => p.id));
  // Drop remembered projects that no longer exist.
  const [selected, setSelected] = useState(() => new Set(loadSelectedProjects().filter((id) => existing.has(id))));
  // Start as collapsed in Todoist; after that, the app remembers its own choice.
  const [collapsed, setCollapsed] = useState(
    () => new Set(loadCollapsed() ?? projects.filter((p) => p.is_collapsed).map((p) => p.id)),
  );

  function toggleCollapsed(id: string) {
    const next = new Set(collapsed);
    next.has(id) ? next.delete(id) : next.add(id);
    setCollapsed(next);
    saveCollapsed([...next]);
  }

  function toggle(id: string) {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
    saveSelectedProjects([...next]);
  }

  return (
    <main class="screen">
      <h1>Todoist Sort</h1>
      {notice && <p class="notice" id="notice">{notice}</p>}
      <OutboxBar />

      <button class="primary big" onClick={() => onStart({ kind: "overdue-today" })}>
        Review Overdue + Today
      </button>

      <div class="picker-head">
        <h2>Or review projects</h2>
        {selected.size > 0 && (
          <button
            class="link"
            id="clear-selection"
            onClick={() => {
              setSelected(new Set());
              saveSelectedProjects([]);
            }}
          >
            Clear selection
          </button>
        )}
      </div>
      <input
        id="project-search"
        type="search"
        placeholder="Search projects"
        autocomplete="off"
        value={query}
        onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
      />
      <ul class="projects">
        {flatten(projects, collapsed, query.trim() !== "")
          .filter(({ project }) => normalize(project.name).includes(normalize(query.trim())))
          .map(({ project, depth, descendants }) => {
            const isCollapsed = !query.trim() && collapsed.has(project.id);
            const hiddenTicked = isCollapsed ? descendants.filter((id) => selected.has(id)).length : 0;
            return (
              <li key={project.id} style={{ paddingLeft: `${depth * 1.25}rem` }}>
                <label>
                  <input type="checkbox" checked={selected.has(project.id)} onChange={() => toggle(project.id)} />
                  <span>{project.name}</span>
                  {hiddenTicked > 0 && <span class="hidden-ticked">{hiddenTicked} ticked</span>}
                  <ReviewDate date={reviews[project.id]?.date} today={today} />
                </label>
                {descendants.length > 0 && !query.trim() ? (
                  <button
                    class={`chevron${isCollapsed ? " collapsed" : ""}`}
                    aria-label={`${isCollapsed ? "Expand" : "Collapse"} ${project.name}`}
                    aria-expanded={!isCollapsed}
                    onClick={() => toggleCollapsed(project.id)}
                  >
                    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                      <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                    </svg>
                  </button>
                ) : (
                  <span class="chevron-space" aria-hidden="true" />
                )}
              </li>
            );
          })}
      </ul>

      <div class="sticky-bottom">
        <button
          class="primary big"
          disabled={selected.size === 0}
          onClick={() => onStart({ kind: "projects", projectIds: [...selected] })}
        >
          Review {selected.size} project{selected.size === 1 ? "" : "s"}
        </button>
        <button class="link" onClick={onForgetToken}>
          Forget token
        </button>
      </div>
    </main>
  );
}

// Last review: "today", "yesterday", "22 Nov"; red when more than 7 days ago; a grey dash if never.
function ReviewDate({ date, today }: { date?: string; today: string }) {
  if (!date) return <span class="reviewed never" title="Never reviewed">—</span>;
  const stale = daysBetween(date, today) > 7;
  return (
    <span class={`reviewed${stale ? " stale" : ""}`} title={`Last reviewed ${date}`}>
      {shortDay(date, today)}
    </span>
  );
}
