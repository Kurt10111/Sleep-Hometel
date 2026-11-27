import * as SecureStore from 'expo-secure-store';

export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:4000').replace(/\/$/, '');
const KEY = 'bh_token';

let memoryToken = null; // used when "Remember me" is off: token lives only for this app session
let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

export const tokenStore = {
  async get() {
    if (memoryToken) return memoryToken;
    return SecureStore.getItemAsync(KEY);
  },
  async set(token, remember) {
    memoryToken = token;
    if (remember) await SecureStore.setItemAsync(KEY, token);
    else await SecureStore.deleteItemAsync(KEY);
  },
  async clear() {
    memoryToken = null;
    await SecureStore.deleteItemAsync(KEY);
  },
};

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || `Request failed (${status})`);
    this.status = status;
    this.body = body;
  }
}

export async function api(path, { method = 'GET', body, query } = {}) {
  let url = `${API_URL}/api${path}`;
  if (query) {
    const qs = Object.entries(query)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');
    if (qs) url += `?${qs}`;
  }
  const token = await tokenStore.get();
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, { error: `Cannot reach the server at ${API_URL}. Check EXPO_PUBLIC_API_URL.` });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized();
    throw new ApiError(res.status, data);
  }
  return data;
}

export const assetUrl = (u) => (!u ? null : /^https?:\/\//.test(u) ? u : `${API_URL}${u}`);

/** Human-readable error including double-booking conflicts. */
export function errorText(err) {
  if (!err) return '';
  const conflicts = err.body?.details?.conflicts;
  const fields = Array.isArray(err.body?.details) ? err.body.details : null;
  let msg = err.message;
  if (conflicts) msg += `\n${conflicts.map((c) => `• ${c.reference}: ${c.check_in.slice(0, 16)} → ${c.check_out.slice(0, 16)}`).join('\n')}`;
  if (fields) msg += `\n${fields.map((f) => `• ${f.field}: ${f.message}`).join('\n')}`;
  return msg;
}
