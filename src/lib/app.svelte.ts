import type {
  ApiKey, ConnectionConfig, DashboardData, KeyRecord, RangeKey, RequestLog, ToastMessage,
} from "../types";
import {
  checkModelHealth, deleteVirtualKeys, fetchModelDeployments, fetchRecentLogs, generateVirtualKey, loadCoreData, normalizeBaseUrl,
  sendChatCompletion, updateKeyFields,
  type ChatInput, type NewKeyInput,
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

const RANGE_VALUES: RangeKey[] = ["12h", "24h", "7d", "30d"];

function validRange(value: unknown, fallback: RangeKey): RangeKey {
  return typeof value === "string" && RANGE_VALUES.includes(value as RangeKey) ? (value as RangeKey) : fallback;
}

function initialRange(): RangeKey {
  return validRange(readStorage<unknown>("litellm-range", null), "7d");
}

function initialLogsRange(): RangeKey {
  return validRange(readStorage<unknown>("litellm-logs-range", null), "24h");
}

export function emptyData(): DashboardData {
  return {
    logs: [], models: [], deployments: [], keys: [], teams: [], users: [], budgets: [],
    credentials: [], providerFields: [], passThroughEndpoints: [], healthChecks: [], deploymentWarnings: [],
    routerSettings: [], daily: [], dailyTotals: undefined, dailyByModel: {}, generatedAt: new Date().toISOString(), source: "live", partialErrors: [],
  };
}

interface AppStore {
  data: DashboardData;
  recentLogs: RequestLog[];
  recentLogsLoading: boolean;
  connected: boolean;
  connectError: string;
  range: RangeKey;
  logsRange: RangeKey;
  model: string;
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
  recentLogs: [],
  recentLogsLoading: false,
  connected: false,
  connectError: "",
  range: initialRange(),
  logsRange: initialLogsRange(),
  model: "all",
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
let recentSeq = 0;
let recentInFlight: { seq: number; promise: Promise<void> } | null = null;

export function notify(title: string, description?: string, tone: ToastMessage["tone"] = "default"): void {
  const id = ++toastCounter;
  app.toasts = [...app.toasts.slice(-3), { id, title, description, tone }];
  window.setTimeout(() => (app.toasts = app.toasts.filter((item) => item.id !== id)), 5000);
}

export function dismissToast(id: number): void {
  app.toasts = app.toasts.filter((item) => item.id !== id);
}

export function ensureRecentLogs(force = false): Promise<void> {
  if (!app.connected) return Promise.resolve();
  if (!force && app.recentLogs.length) return Promise.resolve();
  if (!force && recentInFlight) return recentInFlight.promise;
  const seq = ++recentSeq;
  app.recentLogsLoading = true;
  const promise = fetchRecentLogs(app.connectionConfig, 50)
    .then((logs) => {
      if (seq === recentSeq) app.recentLogs = logs;
    })
    .catch(() => { /* recent tables simply stay empty */ })
    .finally(() => {
      if (seq === recentSeq) app.recentLogsLoading = false;
      if (recentInFlight?.seq === seq) recentInFlight = null;
    });
  recentInFlight = { seq, promise };
  return promise;
}

export async function refreshLive(announce = true): Promise<void> {
  app.loading = true;
  try {
    const core = await loadCoreData(app.connectionConfig);
    app.data = core;
    app.connected = true;
    if (announce) {
      notify("LiteLLM data refreshed", `${core.models.length} models loaded`, "success");
    }
    if (announce && core.partialErrors.length) {
      notify("Some endpoints were unavailable", `${core.partialErrors.length} request${core.partialErrors.length === 1 ? "" : "s"} failed; available data remains visible.`, "error");
    }
    void ensureRecentLogs(true);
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
 * Confirm a deleted deployment is really gone from the router. Eviction is
 * eventually consistent after DELETE returns, so the list can briefly "resurrect"
 * the row. Refetch up to 3 times (1.5 s apart) until the id disappears; the caller
 * falls back to a full reload when this returns false.
 */
export async function confirmDeploymentRemoved(deploymentId: string): Promise<boolean> {
  const attempts = 3;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const deployments = await fetchModelDeployments(app.connectionConfig);
      app.data = { ...app.data, deployments };
      if (!deployments.some((item) => item.id === deploymentId)) return true;
    } catch {
      return false;
    }
    if (attempt < attempts - 1) await new Promise((resolve) => window.setTimeout(resolve, 1500));
  }
  return false;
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
    const core = await loadCoreData(normalized);
    app.data = core;
    app.connected = true;
    app.connectionConfig = normalized;
    app.recentLogs = [];
    writeStorage("litellm-was-live", true);
    writeStorage("litellm-connection", { baseUrl: normalized.baseUrl, apiKey: normalized.rememberKey ? normalized.apiKey : "", rememberKey: normalized.rememberKey });
    try {
      if (normalized.rememberKey) sessionStorage.removeItem("litellm-session-key");
      else sessionStorage.setItem("litellm-session-key", normalized.apiKey);
    } catch { /* session storage unavailable */ }
    app.settingsOpen = false;
    notify("Connected to LiteLLM", `${core.models.length} models loaded`, "success");
    if (core.partialErrors.length) notify("Connected with partial data", "Open the warning below the header for endpoint details.", "error");
    void ensureRecentLogs(true);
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
  app.recentLogs = [];
  app.recentLogsLoading = false;
  recentSeq += 1;
  recentInFlight = null;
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

/**
 * Patches a virtual key through `/key/update` and returns the proxy's record so
 * the detail view can merge it into local state. Only dirty fields plus the
 * identifier are sent; the caller builds that patch with `buildKeyPatch`.
 */
export async function updateKey(tokenId: string, patch: Record<string, unknown>): Promise<KeyRecord> {
  const updated = await updateKeyFields(app.connectionConfig, tokenId, patch);
  notify("Key updated", undefined, "success");
  await reload();
  return updated;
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
  ["litellm-range", "litellm-logs-range", "litellm-auto-refresh", "litellm-playground-history"].forEach((key) => localStorage.removeItem(key));
  app.range = "7d";
  app.logsRange = "24h";
  app.autoRefresh = 0;
  app.model = "all";
  notify("Local preferences reset", "Range, auto-refresh, dan playground history sudah dihapus. Koneksi proxy tidak diubah.", "success");
}

export function clearConnectError(): void {
  app.connectError = "";
}

export type { ApiKey };
