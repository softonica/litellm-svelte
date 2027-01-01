import type { KeyRecord } from '../types';

/**
 * Form values for the phase 1 key editor. Every field is a string, boolean or
 * string list so it can be bound directly to an input, and every payload
 * mapping happens in `buildKeyPatch`.
 */
export interface KeyEditValues {
  keyAlias: string;
  models: string[];
  keyType: string;
  extraRoutes: string;
  allowedIps: string[];
  maxBudget: string;
  softBudget: string;
  budgetDuration: string;
  tpmLimit: string;
  rpmLimit: string;
  tpdLimit: string;
  maxParallel: string;
  throttleOnBudget: boolean;
  promptCaching: boolean;
  tags: string[];
  teamId: string;
  metadata: string;
  duration: string;
  neverExpire: boolean;
  autoRotate: boolean;
  rotationInterval: string;
}

type NumericField = 'maxBudget' | 'softBudget' | 'tpmLimit' | 'rpmLimit' | 'tpdLimit' | 'maxParallel';

/** Form field to `/key/update` payload name for every numeric limit. */
const NUMERIC_FIELDS: ReadonlyArray<readonly [NumericField, string]> = [
  ['maxBudget', 'max_budget'],
  ['softBudget', 'soft_budget'],
  ['tpmLimit', 'tpm_limit'],
  ['rpmLimit', 'rpm_limit'],
  ['tpdLimit', 'tpd_limit'],
  ['maxParallel', 'max_parallel_requests'],
];

/** Durations the proxy accepts for budget reset, expiry and rotation. */
const DURATION_PATTERN = /^(\d+(s|m|h|d|w|mo))?$/;

const DURATION_UNIT_MS: Record<string, number> = {
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
  // The proxy treats a month as 30 whole days.
  mo: 2_592_000_000,
};

const REQUEST_DURATION_PATTERN = /^(\d+)(s|m|h|d|w|mo)$/;

/**
 * Largest timestamp `Date` can represent, ±8.64e15 ms. The duration pattern
 * accepts unbounded digits, so a value like `1000000000d` overflows the date
 * range and `toISOString()` throws `RangeError`. Anything past this bound is
 * treated as "no expiry" instead.
 */
const MAX_DATE_MS = 8.64e15;

const KEY_TYPES = ['default', 'llm_api', 'management'];

/** Bare route sentinels that map to a key type and never to an extra route. */
const TYPE_ROUTES = new Set(['management_routes', 'llm_api_routes']);

const DURATION_MESSAGE = 'Invalid duration format (example: 24h, 7d, 30d, 1mo)';

function asJsonObject(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  return null;
}

/** Parse the metadata textarea; an empty box means an empty object. */
function parseMetadataObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (trimmed === '') return {};
  try {
    return asJsonObject(JSON.parse(trimmed));
  } catch {
    return null;
  }
}

/** Trimmed, non-empty, de-duplicated strings from a raw record list. */
function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const entries = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (trimmed !== '') entries.add(trimmed);
  }
  return [...entries];
}

/** Set comparison for arrays that the proxy stores without order. */
function sameStrings(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  const sortedLeft = [...left].sort();
  const sortedRight = [...right].sort();
  return sortedLeft.every((value, index) => value === sortedRight[index]);
}

/** Numbers as form text; `null`, missing and non-numbers become an empty box. */
function numberText(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  return '';
}

/**
 * Form text to a payload number; blank, zero and negative mean "no limit"
 * (`null`). The proxy treats a stored `0` budget as exhausted, so it must never
 * be sent as a limit.
 */
function numberOrNull(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Whether the raw stored text is a non-positive number (e.g. a legacy
 * `max_budget: 0`) that normalizes to "no limit" but still exists on the record.
 */
function isStoredNonPositive(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === '') return false;
  const value = Number(trimmed);
  return Number.isFinite(value) && value <= 0;
}

/**
 * Payload routes for a key type. Anything the user typed in `extraRoutes` is
 * kept after the type sentinel, matching the official UI's custom routes.
 */
function routesFor(keyType: string, extraRoutes: string): string[] {
  const base = keyType === 'management' ? ['management_routes'] : keyType === 'llm_api' ? ['llm_api_routes'] : [];
  const extras = extraRoutes
    .split(',')
    .map((route) => route.trim())
    .filter((route) => route !== '');
  return [...new Set([...base, ...extras])];
}

function setToggle(metadata: Record<string, unknown>, field: string, enabled: boolean): void {
  if (enabled) metadata[field] = true;
  else delete metadata[field];
}

/** One IPv4 address or CIDR; IPv6 is anything containing a colon. */
function isIpOrCidr(entry: string): boolean {
  if (entry.includes(':')) return true;
  const parts = entry.split('/');
  if (parts.length > 2) return false;
  const [address, prefix] = parts;
  if (prefix !== undefined && (!/^\d{1,2}$/.test(prefix) || Number(prefix) > 32)) return false;
  const octets = address.split('.');
  if (octets.length !== 4) return false;
  return octets.every((octet) => /^\d{1,3}$/.test(octet) && Number(octet) <= 255);
}

/**
 * Form values from a `/key/list` or `/key/info` record.
 *
 * The alias comes from `key_alias` only: a key without an alias keeps an empty
 * field even when `key_name` is present, so the form never writes a display
 * fallback back to the API.
 */
export function editValuesFromRecord(record: KeyRecord): KeyEditValues {
  const metadata = asJsonObject(record.metadata) ?? {};
  const routes = stringList(record.allowed_routes);
  const keyType = routes.includes('management_routes')
    ? 'management'
    : routes.includes('llm_api_routes')
      ? 'llm_api'
      : 'default';
  const extraRoutes = routes.filter((route) => !TYPE_ROUTES.has(route));
  const tags = Array.isArray(record.tags) ? stringList(record.tags) : stringList(metadata.tags);
  const softBudget = record.litellm_budget_table?.soft_budget ?? record.soft_budget;
  const promptCaching = metadata.enable_prompt_caching ?? record.enable_prompt_caching;

  return {
    keyAlias: typeof record.key_alias === 'string' ? record.key_alias : '',
    models: stringList(record.models),
    keyType,
    extraRoutes: extraRoutes.join(', '),
    allowedIps: stringList(record.allowed_ips),
    maxBudget: numberText(record.max_budget),
    softBudget: numberText(softBudget),
    budgetDuration: typeof record.budget_duration === 'string' ? record.budget_duration : '',
    tpmLimit: numberText(record.tpm_limit),
    rpmLimit: numberText(record.rpm_limit),
    tpdLimit: numberText(record.tpd_limit),
    maxParallel: numberText(record.max_parallel_requests),
    throttleOnBudget: metadata.throttle_on_budget_exceeded === true,
    promptCaching: promptCaching === true,
    tags,
    teamId: typeof record.team_id === 'string' ? record.team_id : '',
    metadata: Object.keys(metadata).length ? JSON.stringify(metadata, null, 2) : '',
    duration: record.duration ?? '',
    neverExpire: !record.expires && !record.duration,
    autoRotate: record.auto_rotate === true,
    rotationInterval: typeof record.rotation_interval === 'string' ? record.rotation_interval : '',
  };
}

/**
 * Dirty `/key/update` patch: only fields whose normalized value changed.
 *
 * Metadata replaces the whole object on the proxy, so it is sent only when the
 * text changed (parsed as-is, keeping every untouched key) or when the
 * throttle/prompt caching toggles inside it changed. Advanced phase 2 and
 * enterprise fields are never part of a phase 1 patch.
 *
 * `now` is accepted for callers that render the expiry preview next to the
 * patch; the proxy derives `expires` from `duration` itself.
 */
export function buildKeyPatch(
  initial: KeyEditValues,
  current: KeyEditValues,
  now: number = Date.now(),
): Record<string, unknown> {
  void now;
  const patch: Record<string, unknown> = {};

  const alias = current.keyAlias.trim();
  if (alias !== initial.keyAlias.trim()) patch.key_alias = alias;

  // Becoming a management key always clears model access, even when it is
  // already empty, because the proxy keeps stale model grants otherwise.
  const managementSwitch = current.keyType === 'management' && initial.keyType !== 'management';
  const models = stringList(current.models);
  if (managementSwitch || !sameStrings(models, stringList(initial.models))) {
    patch.models = managementSwitch ? [] : models;
  }

  const routes = routesFor(current.keyType, current.extraRoutes);
  if (managementSwitch || !sameStrings(routes, routesFor(initial.keyType, initial.extraRoutes))) {
    patch.allowed_routes = routes;
  }

  const ips = stringList(current.allowedIps);
  if (!sameStrings(ips, stringList(initial.allowedIps))) patch.allowed_ips = ips;

  for (const [field, payload] of NUMERIC_FIELDS) {
    const value = numberOrNull(current[field]);
    if (value !== numberOrNull(initial[field]) || (value === null && isStoredNonPositive(initial[field]))) {
      patch[payload] = value;
    }
  }

  const budgetDuration = current.budgetDuration.trim();
  if (budgetDuration !== initial.budgetDuration.trim()) {
    patch.budget_duration = budgetDuration === '' ? null : budgetDuration;
  }

  const duration = current.duration.trim();
  if (current.neverExpire === true && initial.neverExpire === false) {
    patch.duration = null;
  } else if (duration !== initial.duration.trim()) {
    patch.duration = duration === '' ? null : duration;
  }

  const tags = stringList(current.tags);
  if (!sameStrings(tags, stringList(initial.tags))) patch.tags = tags;

  const teamId = current.teamId.trim();
  if (teamId !== initial.teamId.trim()) patch.team_id = teamId === '' ? null : teamId;

  if (current.autoRotate !== initial.autoRotate) patch.auto_rotate = current.autoRotate;
  const rotationInterval = current.rotationInterval.trim();
  if (rotationInterval !== initial.rotationInterval.trim()) {
    patch.rotation_interval = rotationInterval === '' ? null : rotationInterval;
  }

  const metadataTextChanged = current.metadata.trim() !== initial.metadata.trim();
  const throttleChanged = current.throttleOnBudget !== initial.throttleOnBudget;
  const cachingChanged = current.promptCaching !== initial.promptCaching;
  if (metadataTextChanged || throttleChanged || cachingChanged) {
    const metadata = parseMetadataObject(current.metadata);
    if (metadata === null) throw new Error('Metadata must be a JSON object');
    if (throttleChanged) setToggle(metadata, 'throttle_on_budget_exceeded', current.throttleOnBudget);
    if (cachingChanged) setToggle(metadata, 'enable_prompt_caching', current.promptCaching);
    patch.metadata = metadata;
  }

  return patch;
}

/** Inline field errors for the edit form; the form calls this before saving. */
export function validateEditValues(values: KeyEditValues): Record<string, string> {
  const errors: Record<string, string> = {};

  for (const [field] of NUMERIC_FIELDS) {
    const text = values[field].trim();
    if (text === '') continue;
    const value = Number(text);
    if (!Number.isFinite(value) || value < 0) errors[field] = 'Must be a number ≥ 0';
  }

  if (!KEY_TYPES.includes(values.keyType)) {
    errors.keyType = 'Unknown key type';
  }
  if (!DURATION_PATTERN.test(values.budgetDuration.trim())) {
    errors.budgetDuration = DURATION_MESSAGE;
  }
  const durationText = values.duration.trim();
  if (!DURATION_PATTERN.test(durationText)) {
    errors.duration = DURATION_MESSAGE;
  } else if (durationText !== '' && durationToExpires(durationText) === null) {
    errors.duration = 'Duration is too large';
  }
  if (values.rotationInterval.trim() !== '' && !DURATION_PATTERN.test(values.rotationInterval.trim())) {
    errors.rotationInterval = DURATION_MESSAGE;
  }

  const invalidIp = stringList(values.allowedIps).find((entry) => !isIpOrCidr(entry));
  if (invalidIp !== undefined) errors.allowedIps = `Invalid IP/CIDR: ${invalidIp}`;

  if (parseMetadataObject(values.metadata) === null) {
    errors.metadata = 'Metadata must be a JSON object';
  }

  return errors;
}

/** ISO expiry for a duration like `24h`/`30d`/`1mo`; empty or junk means never. */
export function durationToExpires(duration: string, now: number = Date.now()): string | null {
  const match = REQUEST_DURATION_PATTERN.exec(duration.trim());
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = DURATION_UNIT_MS[match[2]];
  if (!Number.isFinite(amount) || unit === undefined) return null;
  const time = now + amount * unit;
  // Reject non-finite or out-of-range timestamps before `Date` throws on them.
  if (!Number.isFinite(time) || Math.abs(time) > MAX_DATE_MS) return null;
  return new Date(time).toISOString();
}
