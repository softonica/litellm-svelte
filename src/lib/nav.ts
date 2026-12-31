import { goto } from "$app/navigation";
import type { PageKey } from "../types";

export const pagePaths: Record<PageKey, string> = {
  overview: "/",
  logs: "/logs",
  models: "/models",
  keys: "/keys",
  teams: "/teams",
  users: "/users",
  budgets: "/budgets",
  playground: "/playground",
  console: "/console",
};

const pageKeys: PageKey[] = ["overview", "logs", "models", "keys", "teams", "users", "budgets", "playground", "console"];

export function pageFromPath(pathname: string): PageKey {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (clean === "/") return "overview";
  const segment = clean.split("/")[1] as PageKey;
  return pageKeys.includes(segment) ? segment : "overview";
}

export async function navigateTo(page: PageKey): Promise<void> {
  await goto(pagePaths[page]);
  if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
}

export async function navigateToPath(path: string, replace = false): Promise<void> {
  await goto(path, { replaceState: replace });
  if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
}
