export interface CacheSettingsField {
  field_name: string;
  field_type: string;
  field_value?: unknown;
  field_default?: unknown;
  field_description?: string;
  ui_field_name?: string;
  options?: string[] | null;
  link?: string | null;
}

export interface CacheSettingsPayload {
  fields?: CacheSettingsField[];
  current_values?: Record<string, unknown>;
  redis_type_descriptions?: Record<string, string>;
}

export interface CacheTestResult {
  status: string;
  message?: string;
  error?: string | null;
}

export interface DeploymentWarningUpdate {
  ignored: boolean;
  snooze_seconds?: number;
}
