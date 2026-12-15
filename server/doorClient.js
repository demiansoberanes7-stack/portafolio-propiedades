import { config, assertDoorConfig } from './config.js';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function buildUrl(path, params = {}) {
  const url = new URL(path, `${config.door.baseUrl}/`);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
  });
  return url;
}

function authValue() {
  return config.door.authPrefix
    ? `${config.door.authPrefix} ${config.door.apiKey}`
    : config.door.apiKey;
}

async function request(path, options = {}) {
  assertDoorConfig();
  const headers = {
    Accept: 'application/json',
    [config.door.authHeader]: authValue(),
    ...(options.body ? { 'Content-Type': 'application/json' } : {})
  };

  for (let attempt = 0; attempt <= config.door.retryCount; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.door.timeoutMs);
    try {
      const response = await fetch(buildUrl(path), {
        ...options,
        headers: { ...headers, ...(options.headers || {}) },
        signal: controller.signal
      });
      const text = await response.text();
      let payload = null;
      try { payload = text ? JSON.parse(text) : null; } catch { payload = { raw: text }; }

      if (response.ok) return payload;
      const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
      if (!retryable || attempt === config.door.retryCount) {
        throw new Error(`Door request failed with HTTP ${response.status}`);
      }
    } catch (error) {
      const retryable = error.name === 'AbortError' || error.message.includes('fetch');
      if (!retryable || attempt === config.door.retryCount) throw error;
    } finally {
      clearTimeout(timer);
    }
    await sleep(250 * (2 ** attempt));
  }
}

const replaceId = (path, id) => path.replace(':id', encodeURIComponent(id));

export const doorClient = {
  async listProperties() {
    return request(config.door.propertiesPath);
  },
  async getProperty(id) {
    return request(replaceId(config.door.propertyPath, id));
  },
  async createLead(lead) {
    return request(config.door.leadsPath, { method: 'POST', body: JSON.stringify(lead) });
  }
};

export function extractItems(payload) {
  // Door may return an array, { data: [] }, { properties: [] }, or another documented envelope.
  if (Array.isArray(payload)) return payload;
  for (const key of ['data', 'properties', 'items', 'results']) {
    if (Array.isArray(payload?.[key])) return payload[key];
  }
  return [];
}
