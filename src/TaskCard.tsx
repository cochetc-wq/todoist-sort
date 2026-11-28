import type { Task } from "./api";
import { dueLabel } from "./dates";

// Todoist shows markdown in titles; keep the readable text only.
export const plain = (s: string) =>
  s.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/__([^_]+)__/g, "$1");

type Props = {
  task: Task;
  priority: Task["priority"]; // current (possibly changed) value
  projectName: string;
  sectionName?: string;
  today: string;
  shake: boolean;
};

export function TaskCard({ task, priority, projectName, sectionName, today, shake }: Props) {
  const due = dueLabel(task.due, today);
  const p = 5 - priority; // API 4 = P1
  return (
    <article class={`card p${p}${shake ? " shake" : ""}`}>
      <div class="card-meta">
        <span>{projectName}{sectionName ? ` / ${sectionName}` : ""}</span>
        <span class={`prio p${p}`}>P{p}{priority !== task.priority ? " •" : ""}</span>
      </div>
      <h2 class="card-title">{plain(task.content)}</h2>
      <div class={`due ${due.tone}`}>
        {due.text}
        {task.due?.is_recurring && <span class="repeat"> ↻ {task.due.string}</span>}
      </div>
      {task.labels.length > 0 && (
        <div class="labels">{task.labels.map((l) => <span key={l}>@{l}</span>)}</div>
      )}
      {task.description && <p class="desc">{plain(task.description)}</p>}
    </article>
  );
}
