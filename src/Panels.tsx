// The two pop-up panels: New task (quick add) and Edit task.
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Project, Task } from "./api";
import { dayOf, timeOf } from "./dates";
import { detect, matchProjects, projectQuery, withoutProject } from "./quickParse";

function Sheet({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <div class="sheet-backdrop">
      <div class="sheet" role="dialog" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

type NewProps = {
  projects: Project[];
  defaultProject: string; // where it goes without a #project, e.g. "Sandbox (todoist-sort)" or "your Inbox"
  onAdd: (text: string, projectId: string | null) => Promise<void>;
  onClose: () => void;
};

// Quick add with live highlighting (dates, p1–p4, #project) and a project list when typing #.
export function NewTaskPanel({ projects, defaultProject, onAdd, onClose }: NewProps) {
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [picked, setPicked] = useState<Project | null>(null);
  const [active, setActive] = useState(0); // highlighted row in the project list
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  useEffect(() => input.current?.focus(), []); // (on iPhone the keyboard may still need a tap on the box)

  const parsed = detect(text, projects, picked);
  const typing = projectQuery(text, caret);
  const choices = typing && !(picked && typing.query.startsWith(picked.name)) ? matchProjects(projects, typing.query) : [];

  function update(el: HTMLInputElement) {
    setText(el.value);
    setCaret(el.selectionStart ?? el.value.length);
    setActive(0);
    if (mirror.current) mirror.current.scrollLeft = el.scrollLeft;
  }

  function pick(project: Project) {
    if (!typing) return;
    const after = text.slice(caret);
    const next = `${text.slice(0, typing.start)}#${project.name} ${after.replace(/^\s+/, "")}`;
    const pos = typing.start + project.name.length + 2;
    setText(next);
    setPicked(project);
    setCaret(pos);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(pos, pos);
    });
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!choices.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a + (e.key === "ArrowDown" ? 1 : choices.length - 1)) % choices.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault(); // Enter picks the project instead of adding the task
      pick(choices[active]);
    }
  }

  async function submit(e: Event) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError("");
    try {
      const project = parsed.project;
      await onAdd(project ? withoutProject(text, project) : text.trim(), project?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reach Todoist");
      setBusy(false);
    }
  }

  // The text again, with recognised parts coloured; shown behind the (transparent) input.
  let at = 0;
  const pieces = parsed.ranges.flatMap((r, i) => {
    const out = [text.slice(at, r.start), <mark key={i} class={`qa-${r.kind}`}>{text.slice(r.start, r.end)}</mark>];
    at = r.end;
    return out;
  });
  pieces.push(text.slice(at));

  const found = [
    parsed.date && `📅 ${parsed.date}`,
    parsed.priority && `P${parsed.priority}`,
    `# ${parsed.project?.name ?? defaultProject}`,
  ].filter(Boolean);

  return (
    <Sheet title="New task">
      <form onSubmit={submit} class="sheet-form">
        <div class="qa-field">
          <div class="qa-mirror" ref={mirror} aria-hidden="true">{pieces}</div>
          <input
            id="new-task"
            ref={input}
            class="qa-input"
            autocomplete="off"
            autocapitalize="sentences"
            placeholder="e.g. Call the bank tomorrow p2 #Project"
            value={text}
            onInput={(e) => update(e.target as HTMLInputElement)}
            onKeyUp={(e) => setCaret((e.target as HTMLInputElement).selectionStart ?? 0)}
            onClick={(e) => setCaret((e.target as HTMLInputElement).selectionStart ?? 0)}
            onScroll={(e) => mirror.current && (mirror.current.scrollLeft = (e.target as HTMLInputElement).scrollLeft)}
            onKeyDown={onKeyDown}
          />
        </div>
        {choices.length > 0 && (
          <ul class="qa-projects" id="project-list" role="listbox">
            {choices.map((p, i) => (
              <li key={p.id} role="option" aria-selected={i === active}>
                {/* pointerdown (not click) so the keyboard stays open on the phone */}
                <button type="button" class={i === active ? "active" : ""} onPointerDown={(e) => { e.preventDefault(); pick(p); }}>
                  # {p.name}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p class="qa-found small" id="qa-found">{found.join(" · ")}</p>
        <p class="muted small">Dates are read by Todoist when you tap Add; the colours here are a preview.</p>
        {error && <p class="error">{error}</p>}
        <div class="sheet-actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" class="primary" disabled={busy || !text.trim()}>{busy ? "Adding…" : "Add"}</button>
        </div>
      </form>
    </Sheet>
  );
}

type EditProps = { task: Task; projects: Project[]; onSave: (after: Task) => void; onClose: () => void };

// Builds the edited task; saving happens in the deck (so it can be undone and retried like other changes).
export function EditPanel({ task, projects, onSave, onClose }: EditProps) {
  const [content, setContent] = useState(task.content);
  const [description, setDescription] = useState(task.description);
  const [date, setDate] = useState(task.due ? dayOf(task.due) : "");
  // Safari keeps showing a date in a field emptied from code, and then silently blocks Save as "invalid".
  // So "No date" swaps in a fresh, empty date field.
  const [cleared, setCleared] = useState(0);
  const [projectId, setProjectId] = useState(task.project_id);

  function save(e: Event) {
    e.preventDefault();
    if (!content.trim()) return;
    let due = task.due;
    if (!date) due = null;
    else if (!task.due) due = { date, string: date, lang: "en", is_recurring: false, timezone: null };
    else if (date !== dayOf(task.due)) {
      const time = timeOf(task.due) ? `T${task.due.date.slice(11)}` : ""; // keep its time of day
      due = { ...task.due, date: date + time };
    }
    const moved = projectId !== task.project_id;
    onSave({
      ...task,
      content: content.trim(),
      description,
      due,
      project_id: projectId,
      section_id: moved ? null : task.section_id,
    });
  }

  return (
    <Sheet title="Edit task">
      <form onSubmit={save} class="sheet-form">
        <label>
          Title
          <input id="edit-content" value={content} onInput={(e) => setContent((e.target as HTMLInputElement).value)} />
        </label>
        <label>
          Description
          <textarea id="edit-description" rows={4} value={description} onInput={(e) => setDescription((e.target as HTMLTextAreaElement).value)} />
        </label>
        {/* The date row is outside the label: inside it, clicking "No date" would also put the cursor in the date field. */}
        <div class="field">
          <label for="edit-date">
            Due date {task.due?.is_recurring && <span class="muted small">(repeats {task.due.string}; the repeat is kept)</span>}
          </label>
          <span class="date-row">
            <input key={cleared} id="edit-date" type="date" value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} />
            {date ? (
              <button type="button" class="link" onClick={() => { setDate(""); setCleared((n) => n + 1); }}>No date</button>
            ) : (
              <span class="muted small" id="no-date-note">No date</span> // Safari shows today's date in an empty field
            )}
          </span>
        </div>
        <label>
          Project
          <select id="edit-project" value={projectId} onChange={(e) => setProjectId((e.target as HTMLSelectElement).value)}>
            {projects.filter((p) => !p.is_archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <div class="sheet-actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" class="primary" disabled={!content.trim()}>Save</button>
        </div>
      </form>
    </Sheet>
  );
}
