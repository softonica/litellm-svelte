import type {
  ApiKey, ConnectionConfig, DashboardData, RangeKey, RequestLog, ToastMessage,
} from "../types";
import {
  checkModelHealth, deleteVirtualKeys, fetchModelDeployments, generateVirtualKey, loadLiveData, normalizeBaseUrl,
  sendChatCompletion, updateVirtualKey,
  type ChatInput, type KeyLimitsInput, type NewKeyInput,
} from "./litellm";

export const defaultConfig: ConnectionConfig = { baseUrl: "https://lane.gourl.my.id", apiKey: "", rememberKey: false };

export function readStorage<T>(key: string, fallback: T): T {
  if (typeof localStorage === "undefined") return fallback;
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : (JSON.parse(value) as T);
  } catch { return fallback; }
}

export function writeStorage(key: string, value: unknown): void {
  if (typeof localStorage === "undefined") return;
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode or full storage */ }
}

function initialConfig(): ConnectionConfig {
  const saved = readStorage<Partial<ConnectionConfig>>("litellm-connection", {});
  let sessionKey = "";
  if (typeof sessionStorage !== "undefined") {
    try { sessionKey = sessionStorage.getItem("litellm-session-key") || ""; } catch { /* unavailable */ }
  }
  return {
    baseUrl: typeof saved.baseUrl === "string" && saved.baseUrl ? saved.baseUrl : defaultConfig.baseUrl,
    apiKey: sessionKey || (typeof saved.apiKey === "string" ? saved.apiKey : ""),
    rememberKey: saved.rememberKey === true,
  };
}

function initialRange(): RangeKey {
  const saved = readStorage<RangeKey>("litellm-range", "30d");
  return ["24h", "7d", "30d"].includes(saved) ? saved : "30d";
}

export function emptyData(): DashboardData {
  return {
    logs: [], models: [], deployments: [], keys: [], teams: [], users: [], budgets: [],
    credentials: [], providerFields: [], passThroughEndpoints: [], healthChecks: [], deploymentWarnings: [],
    routerSettings: [], daily: [], dailyByModel: {}, generatedAt: new Date().toISOString(), source: "live", partialErrors: [],
  };
}

interface AppStore {
  data: DashboardData;
  connected: boolean;
  connectError: string;
  range: RangeKey;
  model: string;
  project: string;
  playgroundModel: string;
  connectionConfig: ConnectionConfig;
  autoRefresh: number;
  loading: boolean;
  sidebarOpen: boolean;
  settingsOpen: boolean;
  commandOpen: boolean;
  selectedLog: RequestLog | null;
  logStatusPreset: "all" | "error";
  toasts: ToastMessage[];
  errorsVisible: boolean;
}

export const app: AppStore = $state({
  data: emptyData(),
  connected: false,
  connectError: "",
  range: initialRange(),
  model: "all",
  project: "all",
  playgroundModel: "",
  connectionConfig: initialConfig(),
  autoRefresh: readStorage<number>("litellm-auto-refresh", 0),
  loading: false,
  sidebarOpen: false,
  settingsOpen: false,
  commandOpen: false,
  selectedLog: null,
  logStatusPreset: "all",
  toasts: [],
  errorsVisible: true,
});

let toastCounter = 0;

export function notify(title: string, description?: string, tone: ToastMessage["tone"] = "default"): void {
  const id = ++toastCounter;
  app.toasts = [...app.toasts.slice(-3), { id, title, description, tone }];
  window.setTimeout(() => (app.toasts = app.toasts.filter((item) => item.id !== id)), 5000);
}

export function dismissToast(id: number): void {
  app.toasts = app.toasts.filter((item) => item.id !== id);
}

export async function refreshLive(announce = true): Promise<void> {
  app.loading = true;
  try {
    const live = await loadLiveData(app.connectionConfig);
    app.data = live;
    app.connected = true;
    if (announce) notify("LiteLLM data refreshed", `${live.logs.length.toLocaleString()} logs and ${live.models.length} models loaded`, "success");
    if (announce && live.partialErrors.length) {
      notify("Some endpoints were unavailable", `${live.partialErrors.length} request${live.partialErrors.length === 1 ? "" : "s"} failed; available data remains visible.`, "error");
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load LiteLLM data";
    if (announce) notify("Refresh failed", message, "error");
    else app.data = { ...app.data, partialErrors: [...app.data.partialErrors.filter((item) => !item.startsWith("Auto refresh:")), `Auto refresh: ${message}`] };
    throw error;
  } finally {
    app.loading = false;
  }
}

export async function reload(): Promise<void> {
  try { await refreshLive(false); } catch { /* partial errors are shown in the banner */ }
}

/** Refresh only model deployments, so model-management actions update immediately. */
export async function reloadModels(): Promise<void> {
  const deployments = await fetchModelDeployments(app.connectionConfig);
  app.data = { ...app.data, deployments };
}

/**
 * Remove a deployment from the in-memory state right after a successful
 * DELETE so the table updates immediately instead of waiting for the next
 * full refresh. Model groups that lose their last deployment are dropped too.
 */
export function applyModelDeletion(deploymentId: string): void {
  const deployments = app.data.deployments.filter((item) => item.id !== deploymentId);
  const survivingGroups = new Set(deployments.map((item) => item.modelName));
  app.data = {
    ...app.data,
    deployments,
    models: app.data.models.filter((model) => survivingGroups.has(model.name)),
  };
}

export async function refresh(): Promise<void> {
  if (!app.connected) return;
  try { await refreshLive(); } catch { /* toast already shown */ }
}

export async function connect(config: ConnectionConfig): Promise<void> {
  app.loading = true;
  app.connectError = "";
  try {
    const normalized = { ...config, baseUrl: normalizeBaseUrl(config.baseUrl) };
    const live = await loadLiveData(normalized);
    app.data = live;
    app.connected = true;
    app.connectionConfig = normalized;
    writeStorage("litellm-was-live", true);
    writeStorage("litellm-connection", { baseUrl: normalized.baseUrl, apiKey: normalized.rememberKey ? normalized.apiKey : "", rememberKey: normalized.rememberKey });
    try {
      if (normalized.rememberKey) sessionStorage.removeItem("litellm-session-key");
      else sessionStorage.setItem("litellm-session-key", normalized.apiKey);
    } catch { /* session storage unavailable */ }
    app.settingsOpen = false;
    notify("Connected to LiteLLM", `${live.models.length} models · ${live.logs.length.toLocaleString()} recent logs`, "success");
    if (live.partialErrors.length) notify("Connected with partial data", "Open the warning below the header for endpoint details.", "error");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Connection failed";
    app.connectError = message;
    notify("Could not connect to LiteLLM", message, "error");
    throw error;
  } finally {
    app.loading = false;
  }
}

export function disconnect(): void {
  const clean = { ...app.connectionConfig, apiKey: "", rememberKey: false };
  app.connectionConfig = clean;
  app.connected = false;
  app.data = emptyData();
  writeStorage("litellm-was-live", false);
  writeStorage("litellm-connection", { baseUrl: clean.baseUrl, apiKey: "", rememberKey: false });
  try { sessionStorage.removeItem("litellm-session-key"); } catch { /* unavailable */ }
  app.settingsOpen = false;
  notify("Disconnected from proxy", "Masukkan kembali kredensial untuk terhubung.");
}

export async function createKey(input: NewKeyInput): Promise<string | undefined> {
  let result: unknown;
  try { result = await generateVirtualKey(app.connectionConfig, input); }
  catch (error) { notify("Key creation failed", error instanceof Error ? error.message : undefined, "error"); throw error; }
  const body = result && typeof result === "object" ? (result as Record<string, unknown>) : {};
  const secret = typeof body.key === "string" ? body.key : undefined;
  notify("Virtual key created on LiteLLM", input.alias, "success");
  await reload();
  return secret;
}

export async function revokeKey(id: string): Promise<void> {
  try { await deleteVirtualKeys(app.connectionConfig, [id]); }
  catch (error) { notify("Could not revoke key", error instanceof Error ? error.message : undefined, "error"); throw error; }
  notify("Virtual key revoked on LiteLLM", "The proxy accepted the delete request.", "success");
  await reload();
}

export async function updateKey(id: string, input: KeyLimitsInput): Promise<void> {
  try { await updateVirtualKey(app.connectionConfig, id, input); }
  catch (error) { notify("Could not update limits", error instanceof Error ? error.message : undefined, "error"); throw error; }
  notify("Key limits updated on LiteLLM", undefined, "success");
  await reload();
}

export async function runHealthCheck(name: string): Promise<void> {
  try {
    const status = await checkModelHealth(app.connectionConfig, name);
    app.data = { ...app.data, models: app.data.models.map((item) => (item.name === name ? { ...item, status } : item)) };
    notify(`Health check: ${status}`, `${name} responded through LiteLLM /health.`, status === "unhealthy" ? "error" : "success");
  } catch (error) {
    notify("Health check failed", error instanceof Error ? error.message : undefined, "error");
  }
}

export async function sendChat(input: ChatInput): Promise<unknown> {
  try {
    const result = await sendChatCompletion(app.connectionConfig, input);
    notify("Completion received", `${input.model} responded through your LiteLLM proxy.`, "success");
    return result;
  } catch (error) {
    notify("Completion failed", error instanceof Error ? error.message : undefined, "error");
    throw error;
  }
}

export function resetWorkspace(): void {
  ["litellm-range", "litellm-auto-refresh", "litellm-playground-history"].forEach((key) => localStorage.removeItem(key));
  app.range = "30d";
  app.autoRefresh = 0;
  app.model = "all";
  app.project = "all";
  notify("Local preferences reset", "Range, auto-refresh, dan playground history sudah dihapus. Koneksi proxy tidak diubah.", "success");
}

export function clearConnectError(): void {
  app.connectError = "";
}

export type { ApiKey };
