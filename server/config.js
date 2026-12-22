import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = path.dirname(fileURLToPath(import.meta.url));

const number = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? value : fallback;
};

export const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: number('PORT', 3000),
  publicOrigin: process.env.PUBLIC_ORIGIN || 'http://localhost:3000',
  // Contraseña del panel /integracion.html. Vacía = panel cerrado.
  adminPassword: process.env.ADMIN_PASSWORD || '',
  // Credenciales del canal y solicitudes pendientes. En hosting, usa un volumen persistente.
  dataDir: path.resolve(process.env.DATA_DIR || serverDir),
  lumarkCrmUrl: (process.env.LUMARK_CRM_URL || '').trim().replace(/\/+$/, ''),
  syncIntervalSeconds: Math.max(5, number('LUMARK_SYNC_SECONDS', 300)),
  trustProxy: number('TRUST_PROXY', 0),
  door: {
    baseUrl: (process.env.DOOR_API_BASE_URL || '').replace(/\/$/, ''),
    apiKey: process.env.DOOR_API_KEY || '',
    authHeader: process.env.DOOR_AUTH_HEADER || 'Authorization',
    authPrefix: process.env.DOOR_AUTH_PREFIX ?? 'Bearer',
    propertiesPath: process.env.DOOR_PROPERTIES_PATH || '/properties',
    propertyPath: process.env.DOOR_PROPERTY_PATH || '/properties/:id',
    leadsPath: process.env.DOOR_LEADS_PATH || '/leads',
    timeoutMs: number('DOOR_TIMEOUT_MS', 8000),
    retryCount: number('DOOR_RETRY_COUNT', 2)
  },
  cacheFile: process.env.CACHE_FILE || './data/properties-cache.json',
  cacheTtlSeconds: number('CACHE_TTL_SECONDS', 300),
  syncToken: process.env.SYNC_TOKEN || ''
};

export function assertDoorConfig() {
  if (!config.door.baseUrl || !config.door.apiKey) {
    throw new Error('Missing DOOR_API_BASE_URL or DOOR_API_KEY. Configure .env before syncing.');
  }
}
