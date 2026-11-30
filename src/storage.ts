// Everything is stored only in this browser (localStorage).
const TOKEN_KEY = "todoist-sort.token";
const PROJECTS_KEY = "todoist-sort.selectedProjects";

export const loadToken = () => localStorage.getItem(TOKEN_KEY) ?? "";
export const saveToken = (token: string) => localStorage.setItem(TOKEN_KEY, token);
export const forgetToken = () => localStorage.removeItem(TOKEN_KEY);

export function loadSelectedProjects(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(PROJECTS_KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
export const saveSelectedProjects = (ids: string[]) => localStorage.setItem(PROJECTS_KEY, JSON.stringify(ids));

// Collapsed projects in the picker. null = never changed in this browser (then Todoist's own state is used).
const COLLAPSED_KEY = "todoist-sort.collapsedProjects";

export function loadCollapsed(): string[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "null");
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}
export const saveCollapsed = (ids: string[]) => localStorage.setItem(COLLAPSED_KEY, JSON.stringify(ids));

// The "Only overdue + today" switch for project decks.
const ONLY_DUE_KEY = "todoist-sort.onlyDue";
export const loadOnlyDue = () => localStorage.getItem(ONLY_DUE_KEY) === "1";
export const saveOnlyDue = (on: boolean) => localStorage.setItem(ONLY_DUE_KEY, on ? "1" : "0");
