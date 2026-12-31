import type { ModelDeployment } from "../types";

export type AutoRouterKind = "semantic" | "complexity" | "adaptive" | "quality" | "switchyard";

export interface AutoRouterKindInfo {
  id: AutoRouterKind;
  label: string;
  model: string;
  description: string;
}

export const AUTO_ROUTER_KINDS: AutoRouterKindInfo[] = [
  {
    id: "complexity",
    label: "Complexity",
    model: "auto_router/complexity_router",
    description: "Klasifikasikan kompleksitas request lalu pilih model dari tier SIMPLE/MEDIUM/COMPLEX/REASONING.",
  },
  {
    id: "semantic",
    label: "Semantic",
    model: "auto_router/semantic_router",
    description: "Cocokkan makna request ke route berbasis embedding, dengan fallback ke default model.",
  },
  {
    id: "adaptive",
    label: "Adaptive",
    model: "auto_router/adaptive_router",
    description: "Bandit routing yang belajar memilih model dari available_models berdasarkan kualitas dan biaya.",
  },
  {
    id: "quality",
    label: "Quality",
    model: "auto_router/quality_router",
    description: "Pilih model berdasarkan quality tier yang dideklarasikan di model_info.litellm_routing_preferences.",
  },
  {
    id: "switchyard",
    label: "Switchyard",
    model: "auto_router/switchyard",
    description: "Router berbasis config models.capable / efficient / judge untuk routing dan klasifikasi.",
  },
];

const KIND_BY_ID = new Map(AUTO_ROUTER_KINDS.map((kind) => [kind.id, kind]));

export function autoRouterKindInfo(kind: AutoRouterKind): AutoRouterKindInfo {
  return KIND_BY_ID.get(kind) ?? AUTO_ROUTER_KINDS[0];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Semantic router configs are stored as a JSON string; the other configs are objects. */
export function parseAutoRouterConfig(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      return asRecord(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return asRecord(value);
}

export function autoRouterConfig(deployment: ModelDeployment): Record<string, unknown> {
  const params = deployment.params;
  const kind = autoRouterKind(deployment);
  if (!kind) return {};
  if (kind === "semantic") return parseAutoRouterConfig(params.auto_router_config);
  if (kind === "complexity") return asRecord(params.complexity_router_config);
  if (kind === "adaptive") return asRecord(params.adaptive_router_config);
  if (kind === "quality") return asRecord(params.quality_router_config);
  return asRecord(params.switchyard_router_config);
}

export function autoRouterKind(deployment: ModelDeployment): AutoRouterKind | null {
  const params = deployment.params;
  const model = typeof params.model === "string" ? params.model : "";
  if (model.startsWith("auto_router/")) {
    const suffix = model.slice("auto_router/".length);
    if (suffix.startsWith("switchyard")) return "switchyard";
    if (suffix.startsWith("complexity_router")) return "complexity";
    if (suffix.startsWith("adaptive_router")) return "adaptive";
    if (suffix.startsWith("quality_router")) return "quality";
    return "semantic";
  }
  if (params.switchyard_router_config) return "switchyard";
  if (params.complexity_router_config) return "complexity";
  if (params.adaptive_router_config) return "adaptive";
  if (params.quality_router_config) return "quality";
  if (params.auto_router_config || params.auto_router_config_path) return "semantic";
  if (deployment.mode.toLowerCase().includes("auto_router")) return "semantic";
  return null;
}

export function isAutoRouter(deployment: ModelDeployment): boolean {
  return autoRouterKind(deployment) !== null;
}

export function autoRouterType(deployment: ModelDeployment): string {
  const kind = autoRouterKind(deployment);
  return kind ? autoRouterKindInfo(kind).label : "Auto router";
}

function addTarget(targets: Set<string>, value: unknown) {
  if (typeof value === "string" && value.trim()) {
    targets.add(value.trim());
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => addTarget(targets, item));
    return;
  }
  if (value && typeof value === "object") {
    const row = value as Record<string, unknown>;
    for (const key of ["model", "model_name", "model_group", "name"]) {
      if (typeof row[key] === "string" && row[key].trim()) targets.add((row[key] as string).trim());
    }
  }
}

function targetsFromSemanticConfig(config: Record<string, unknown>): string[] {
  const targets = new Set<string>();
  const routes = config.routes;
  if (Array.isArray(routes)) {
    for (const route of routes) addTarget(targets, route);
  }
  return [...targets];
}

function targetsFromComplexityConfig(config: Record<string, unknown>): string[] {
  const targets = new Set<string>();
  const tiers = asRecord(config.tiers);
  for (const value of Object.values(tiers)) addTarget(targets, value);
  const tierModelConfigs = asRecord(config.tier_model_configs);
  for (const value of Object.values(tierModelConfigs)) addTarget(targets, value);
  if (!targets.size) addTarget(targets, config.available_models);
  return [...targets];
}

/** Every model a router may route to, deduplicated and in config order. */
export function autoRouterRoutes(deployment: ModelDeployment): string[] {
  const kind = autoRouterKind(deployment);
  if (!kind) return [];
  const config = autoRouterConfig(deployment);
  if (kind === "semantic") return targetsFromSemanticConfig(config);
  if (kind === "complexity") return targetsFromComplexityConfig(config);
  if (kind === "adaptive" || kind === "quality") {
    const targets = new Set<string>();
    addTarget(targets, config.available_models);
    return [...targets];
  }
  const targets = new Set<string>();
  const models = asRecord(config.models);
  for (const key of ["capable", "efficient", "judge"]) addTarget(targets, models[key]);
  return [...targets];
}

export function autoRouterDefaultModel(deployment: ModelDeployment): string {
  const kind = autoRouterKind(deployment);
  if (!kind) return "";
  const params = deployment.params;
  const paramKey: Record<Exclude<AutoRouterKind, "switchyard">, string> = {
    semantic: "auto_router_default_model",
    complexity: "complexity_router_default_model",
    adaptive: "adaptive_router_default_model",
    quality: "quality_router_default_model",
  };
  if (kind !== "switchyard") {
    const direct = params[paramKey[kind]];
    if (typeof direct === "string" && direct.trim()) return direct.trim();
  }
  const config = autoRouterConfig(deployment);
  for (const key of ["default_model", "auto_router_default_model", "quality_router_default_model"]) {
    const value = config[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

export function autoRouterClassifier(deployment: ModelDeployment): string {
  const config = autoRouterConfig(deployment);
  const value = config.classifier_type;
  return typeof value === "string" ? value : "";
}

export function autoRouterEmbeddingModel(deployment: ModelDeployment): string {
  const params = deployment.params;
  const direct = params.auto_router_embedding_model;
  if (typeof direct === "string") return direct;
  const config = autoRouterConfig(deployment);
  return typeof config.embedding_model === "string" ? config.embedding_model : "";
}
