import type { Component } from "svelte";
import { FlaskConical, Gauge, KeyRound, Layers3, LayoutDashboard, ScrollText, Terminal, UserRound, Users } from "@lucide/svelte";
import type { PageKey } from "../types";

export const pageTitles: Record<PageKey, { title: string; eyebrow: string }> = {
  overview: { title: "Overview", eyebrow: "Gateway performance and spend" },
  logs: { title: "Request logs", eyebrow: "Inspect every LiteLLM request" },
  models: { title: "Models", eyebrow: "Deployments, pricing and usage" },
  keys: { title: "Virtual keys", eyebrow: "Access, limits and credentials" },
  teams: { title: "Teams", eyebrow: "Team membership, budgets and models" },
  users: { title: "Users", eyebrow: "Internal users, roles and spend limits" },
  budgets: { title: "Budgets", eyebrow: "Reusable spend and rate-limit budgets" },
  playground: { title: "Playground", eyebrow: "Test your proxy with a real request" },
  console: { title: "API Console", eyebrow: "Call any LiteLLM management endpoint" },
};

export const navItems: { id: PageKey; label: string; icon: Component<any> }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "logs", label: "Request logs", icon: ScrollText },
  { id: "models", label: "Models", icon: Layers3 },
  { id: "keys", label: "Virtual keys", icon: KeyRound },
  { id: "teams", label: "Teams", icon: Users },
  { id: "users", label: "Users", icon: UserRound },
  { id: "budgets", label: "Budgets", icon: Gauge },
  { id: "playground", label: "Playground", icon: FlaskConical },
  { id: "console", label: "API Console", icon: Terminal },
];
