import { config } from './config.js';
import { slugify } from './propertyMapper.js';
import { createLock, dataPath, readJson, writeJson } from './store.js';

const file = dataPath('.lumark-config.json');
const lock = createLock();
/** El enlace de WhatsApp que el sitio ya usaba, por si el CRM no informa un número. */
const FALLBACK_WHATSAPP = 'https://wa.link/3eb1xh';
const TEAM_TTL_MS = 5 * 60_000;
let teamCache = null;

const empty = () => ({
  connected: false,
  suspended: false,
  crmUrl: config.lumarkCrmUrl,
  channelKey: '',
  channelPassword: '',
  lastSync: null,
  lastError: '',
  whatsapp: '',
  instances: [],
  items: []
});

export async function readLumarkConfig() {
  return { ...empty(), ...(await readJson(file, {})) };
}

const update = change => lock(async () => {
  const next = { ...(await readLumarkConfig()), ...change };
  await writeJson(file, next);
  return next;
});

/** El CRM rechazó las credenciales o pausó el canal: no es una caída temporal. */
export class ChannelRejectedError extends Error {}

/** Las credenciales viajan en cada petición: solo por HTTPS, salvo en local. */
export function normalizeCrmUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.username || url.password) return null;
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
    return url.origin + url.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function parseChannelCredentials(rawKey, rawPassword, fallbackCrmUrl) {
  const key = String(rawKey || '').trim();
  const password = String(rawPassword || '').trim();
  if (!key) return null;

  // Formato "url|clave"
  if (key.includes('|')) {
    const [url, channelKey] = key.split('|');
    if (url && channelKey) return { crmUrl: url.trim(), channelKey: channelKey.trim(), channelPassword: password };
  }
  // Base64/Base64URL de { url, key, password? }
  try {
    const decoded = JSON.parse(Buffer.from(key.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    const channelKey = decoded.key || decoded.hash || decoded.token || decoded.apiKey;
    if (channelKey) {
      return {
        crmUrl: decoded.url || decoded.crmUrl || fallbackCrmUrl,
        channelKey: String(channelKey).trim(),
        channelPassword: String(decoded.password || password).trim()
      };
    }
  } catch {
    // Clave simple
  }
  return { crmUrl: fallbackCrmUrl, channelKey: key, channelPassword: password };
}

export function maskHash(hash) {
  if (!hash || hash.length < 10) return hash ? '••••' : '';
  return `${hash.slice(0, 6)}••••••${hash.slice(-4)}`;
}

export async function crmRequest(cfg, path, { method = 'GET', body, timeoutMs = 12_000 } = {}) {
  const response = await fetch(`${cfg.crmUrl}/api/lumark-connect/v1${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${cfg.channelKey}`,
      'x-channel-key': cfg.channelKey,
      'x-channel-password': cfg.channelPassword,
      'x-site-origin': config.publicOrigin,
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    // Seguir una redirección entregaría la clave y la contraseña a otro servidor.
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (response.status === 401 || response.status === 403) {
    throw new ChannelRejectedError('Clave o contraseña inválida, o canal desactivado por el administrador principal.');
  }
  return response;
}

const text = value => (value == null ? '' : String(value));
const number = value => (value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
const imageUrl = value => (/^https?:\/\//i.test(text(value)) ? text(value) : '');

/** Modelo único del sitio: lo usan la portada, el catálogo y el detalle. */
export function normalizeProperty(item, instance) {
  const id = text(item.id || item.slug);
  const titulo = text(item.title || item.titulo || item.name) || 'Desarrollo';
  const slug = text(item.slug) || slugify(`${titulo}-${id}`);
  const imagenes = [item.image, item.imagen, ...(Array.isArray(item.images) ? item.images : [])].map(imageUrl).filter(Boolean);
  const ubicacion = text(item.ubicacion || item.location);
  return {
    id,
    slug,
    instanceId: instance.id,
    instanceName: instance.name,
    titulo,
    subtitulo: text(item.subtitle) || ubicacion || instance.name,
    ubicacion,
    direccion: '',
    precio: number(item.precio ?? item.price) || null,
    moneda: /^[A-Z]{3}$/.test(text(item.moneda)) ? item.moneda : 'MXN',
    operacion: text(item.operacion || item.operation),
    tipo: text(item.tipo || item.type) || (item.clase === 'producto' ? 'Producto' : ''),
    estatus: text(item.operacion || item.estado),
    descripcion: text(item.descripcion),
    recamaras: number(item.recamaras),
    banos: number(item.banos),
    estacionamientos: number(item.estacionamientos),
    construccion_m2: number(item.construccion_m2),
    terreno_m2: number(item.terreno_m2),
    amenidades: text(item.amenidades),
    imagenes: [...new Set(imagenes)],
    imagen: imagenes[0] || 'assets/hero.png'
  };
}

async function fetchInventory(cfg) {
  const response = await crmRequest(cfg, '/global-channel/inventory', { timeoutMs: 30_000 });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = await response.json();
  if (!Array.isArray(body?.instances)) throw new Error('Respuesta inesperada del CRM');
  const instances = [];
  const items = [];
  for (const raw of body.instances) {
    const instance = { id: text(raw.id), name: text(raw.name) || text(raw.id) };
    const properties = (Array.isArray(raw.properties) ? raw.properties : [])
      .map(item => normalizeProperty(item, instance))
      .filter(item => item.id);
    instances.push({ ...instance, total: properties.length });
    items.push(...properties);
  }
  const whatsapp = /^\d{11,15}$/.test(text(body.whatsapp)) ? text(body.whatsapp) : '';
  return { whatsapp, instances, items };
}

export async function connectChannel(credentials) {
  const inventory = await fetchInventory(credentials);
  teamCache = null;
  return update({
    ...credentials,
    ...inventory,
    connected: true,
    suspended: false,
    lastError: '',
    lastSync: new Date().toISOString()
  });
}

export async function disconnectChannel() {
  teamCache = null;
  const { crmUrl } = await readLumarkConfig();
  return update({ ...empty(), crmUrl });
}

/** Cambiar de servidor olvida las credenciales: nunca se envían a uno distinto. */
export async function setCrmUrl(crmUrl) {
  const cfg = await readLumarkConfig();
  if (cfg.crmUrl === crmUrl) return cfg;
  teamCache = null;
  return update({ ...empty(), crmUrl });
}

/** Enlace que abre WhatsApp de la instancia principal con el mensaje escrito. */
export function whatsappUrl(cfg, item) {
  // El enlace de respaldo es corto y no admite texto.
  if (!cfg.whatsapp) return FALLBACK_WHATSAPP;
  const message = `Hola, me interesa ${item.titulo} de ${item.instanceName}.`;
  return `https://wa.me/${cfg.whatsapp}?text=${encodeURIComponent(message)}`;
}

/** Lee la selección del canal o la cambia; el CRM es la única copia. */
export async function channelSelection(change) {
  const cfg = await readLumarkConfig();
  if (!isLinked(cfg)) return null;
  const response = await crmRequest(cfg, '/global-channel/selection', change ? { method: 'PUT', body: change } : {});
  const body = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(body?.instances)) throw new Error(body?.error?.message || `HTTP ${response.status}`);
  return body.instances;
}

export const isLinked = cfg => Boolean(cfg.connected && cfg.crmUrl && cfg.channelKey && cfg.channelPassword);

/**
 * Trae el inventario. Si el CRM rechaza el canal (pausado, revocado), retira las
 * propiedades del sitio; si solo está caído, conserva la última copia.
 */
export async function syncChannel() {
  const cfg = await readLumarkConfig();
  if (!isLinked(cfg)) return null;
  let change;
  let failure = null;
  try {
    change = { ...(await fetchInventory(cfg)), suspended: false, lastError: '', lastSync: new Date().toISOString() };
  } catch (error) {
    failure = error;
    change = error instanceof ChannelRejectedError
      ? { suspended: true, items: [], instances: [], lastError: error.message }
      : { lastError: `CRM no disponible: ${error.message}` };
    if (change.suspended) teamCache = null;
  }
  // Si el administrador reconectó o desconectó entre tanto, este resultado ya no vale.
  const saved = await lock(async () => {
    const current = await readLumarkConfig();
    if (current.channelKey !== cfg.channelKey || current.channelPassword !== cfg.channelPassword || current.crmUrl !== cfg.crmUrl) return current;
    const next = { ...current, ...change };
    await writeJson(file, next);
    return next;
  });
  if (failure) throw failure;
  return saved;
}

export async function fetchTeam() {
  const cfg = await readLumarkConfig();
  if (!isLinked(cfg) || cfg.suspended) return [];
  if (teamCache && Date.now() - teamCache.at < TEAM_TTL_MS) return teamCache.list;
  let list = [];
  try {
    const response = await crmRequest(cfg, '/team', { timeoutMs: 8_000 });
    if (response.ok) {
      const body = await response.json();
      list = Array.isArray(body?.data) ? body.data : [];
    }
  } catch (error) {
    console.error('CRM team unavailable:', error.message);
  }
  teamCache = { at: Date.now(), list };
  return list;
}
