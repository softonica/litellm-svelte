/** Tabs available on the `/keys` detail page (phase 1). */
export type KeyTab = 'overview' | 'activity' | 'settings';

const TABS: readonly KeyTab[] = ['overview', 'activity', 'settings'];
const DEFAULT_TAB: KeyTab = 'overview';
const DEFAULT_FILTER = 'all';

export interface KeysQuery {
  /** `token_id` (or legacy `token`) of the open key; `null` shows the list. */
  key: string | null;
  tab: KeyTab;
  q: string;
  status: string;
  env: string;
}

/** `URLSearchParams` shape shared by the browser API and SvelteKit's read-only page URL. */
export interface KeysQueryParams {
  get(name: string): string | null;
}

export interface KeysPathInput {
  key?: string | null;
  tab?: KeyTab;
  q?: string;
  status?: string;
  env?: string;
}

function isKeyTab(value: string | null): value is KeyTab {
  return value !== null && (TABS as readonly string[]).includes(value);
}

/** Parse `/keys` URL state; unknown tabs fall back to `overview`, missing filters to `all`. */
export function readKeysQuery(params: KeysQueryParams): KeysQuery {
  const tab = params.get('tab');
  const key = params.get('key');
  return {
    key: key || null,
    tab: isKeyTab(tab) ? tab : DEFAULT_TAB,
    q: params.get('q') ?? '',
    status: params.get('status') || DEFAULT_FILTER,
    env: params.get('env') || DEFAULT_FILTER,
  };
}

/**
 * Build a `/keys` URL, emitting parameters in the order `key`, `tab`, `q`, `status`, `env`
 * and omitting defaults so the same state always produces the same string.
 */
export function keysPath(query: KeysPathInput = {}): string {
  const params = new URLSearchParams();
  if (query.key) params.set('key', query.key);
  if (query.tab && query.tab !== DEFAULT_TAB) params.set('tab', query.tab);
  if (query.q) params.set('q', query.q);
  if (query.status && query.status !== DEFAULT_FILTER) params.set('status', query.status);
  if (query.env && query.env !== DEFAULT_FILTER) params.set('env', query.env);
  const search = params.toString();
  return search ? `/keys?${search}` : '/keys';
}
