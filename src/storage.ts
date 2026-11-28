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
