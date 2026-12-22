import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { doorClient, extractItems } from './doorClient.js';
import { mapDoorProperties } from './propertyMapper.js';
import { isFresh, readCache, writeCache } from './cache.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(express.json({ limit: '20kb' }));
app.use('/api', rateLimit({ windowMs: 60_000, limit: 100, standardHeaders: 'draft-7', legacyHeaders: false }));

async function getProperties() {
  const cache = await readCache();
  if (isFresh(cache)) return cache;
  try {
    const payload = await doorClient.listProperties();
    return writeCache(mapDoorProperties(extractItems(payload)));
  } catch (error) {
    // Keep serving the last known inventory when Door is temporarily unavailable.
    if (cache.properties.length) {
      console.error('Door unavailable; serving stale cache:', error.message);
      return cache;
    }
    throw error;
  }
}

const matches = (property, query) => {
  const haystack = `${property.titulo} ${property.ubicacion} ${property.tipo} ${property.operacion}`.toLowerCase();
  const min = query.minPrecio ? Number(query.minPrecio) : null;
  const max = query.maxPrecio ? Number(query.maxPrecio) : null;
  return (!query.q || haystack.includes(String(query.q).toLowerCase()))
    && (!query.ubicacion || property.ubicacion.toLowerCase().includes(String(query.ubicacion).toLowerCase()))
    && (!query.tipo || property.tipo.toLowerCase() === String(query.tipo).toLowerCase())
    && (!query.operacion || property.operacion.toLowerCase() === String(query.operacion).toLowerCase())
    && (!min || property.precio >= min) && (!max || property.precio <= max);
};

app.get('/api/propiedades', async (req, res) => {
  try {
    const cache = await getProperties();
    const properties = cache.properties.filter(property => matches(property, req.query));
    res.json({ data: properties, meta: { total: properties.length, cachedAt: cache.fetchedAt } });
  } catch (error) {
    console.error('GET /api/propiedades failed:', error.message);
    res.status(503).json({ error: 'El inventario no esta disponible temporalmente.' });
  }
});

app.get('/api/propiedades/:slug', async (req, res) => {
  try {
    const cache = await getProperties();
    const property = cache.properties.find(item => item.slug === req.params.slug);
    if (!property) return res.status(404).json({ error: 'Propiedad no encontrada.' });
    res.json({ data: property });
  } catch (error) {
    console.error('GET /api/propiedades/:slug failed:', error.message);
    res.status(503).json({ error: 'El inventario no esta disponible temporalmente.' });
  }
});

app.post('/api/admin/sync', async (req, res) => {
  if (!config.syncToken || req.get('x-sync-token') !== config.syncToken) return res.status(401).json({ error: 'No autorizado.' });
  try {
    const payload = await doorClient.listProperties();
    const cache = await writeCache(mapDoorProperties(extractItems(payload)));
    res.json({ ok: true, total: cache.properties.length, cachedAt: cache.fetchedAt });
  } catch (error) {
    console.error('Manual Door sync failed:', error.message);
    res.status(502).json({ error: 'No se pudo sincronizar Door.' });
  }
});

const lumarkConfigPath = path.join(root, 'server', '.lumark-config.json');
const serviciosConfigPath = path.join(root, 'server', '.servicios-config.json');
const redesConfigPath = path.join(root, 'server', '.redes-config.json');

const defaultRedes = [
  { id: 'red-1', nombre: 'Instagram', url: 'https://www.instagram.com/grupoeleva.mx/' },
  { id: 'red-2', nombre: 'Facebook', url: 'https://www.facebook.com/gpoeleva' },
  { id: 'red-3', nombre: 'YouTube', url: '' },
  { id: 'red-4', nombre: 'Podcast', url: '' },
  { id: 'red-5', nombre: 'Google Business', url: '' }
];

async function readRedes() {
  try {
    const data = JSON.parse(await fs.readFile(redesConfigPath, 'utf8'));
    return Array.isArray(data) ? data : defaultRedes;
  } catch {
    return defaultRedes;
  }
}

const defaultServicios = [
  {
    id: 'srv-1',
    foto: 'assets/srv-meta.png',
    titulo: 'Campañas de Meta Business',
    descripcion: 'Segmentación estratégica y anuncios en Facebook e Instagram para generar prospectos calificados.',
    costo: 'Desde $4,500 MXN / mes',
    cta: 'Cotizar campaña ↗',
    whatsapp: 'https://wa.link/3eb1xh'
  },
  {
    id: 'srv-2',
    foto: 'assets/srv-web.png',
    titulo: 'Desarrollo Web',
    descripcion: 'Sitios web, landing pages y portafolios inmobiliarios de alto impacto conectados a tu CRM.',
    costo: 'Desde $8,500 MXN',
    cta: 'Cotizar sitio web ↗',
    whatsapp: 'https://wa.link/3eb1xh'
  },
  {
    id: 'srv-3',
    foto: 'assets/srv-content.png',
    titulo: 'Producción de Contenidos',
    descripcion: 'Fotografía, video vertical, recorridos y piezas creativas diseñadas para convertir.',
    costo: 'A medida',
    cta: 'Agendar producción ↗',
    whatsapp: 'https://wa.link/3eb1xh'
  }
];

async function readServicios() {
  try {
    const data = JSON.parse(await fs.readFile(serviciosConfigPath, 'utf8'));
    return Array.isArray(data) && data.length ? data : defaultServicios;
  } catch {
    return defaultServicios;
  }
}

function parseChannelCredentials(rawKey, rawPassword, fallbackCrmUrl) {
  const trimmedKey = String(rawKey || '').trim();
  const trimmedPass = String(rawPassword || '').trim();
  const defaultUrl = (fallbackCrmUrl || process.env.LUMARK_CRM_URL || '').trim().replace(/\/$/, '');
  if (!trimmedKey) return null;

  // 1. Support "url|key" format
  if (trimmedKey.includes('|')) {
    const [u, k] = trimmedKey.split('|');
    if (u && k) return { crmUrl: u.trim().replace(/\/$/, ''), channelKey: k.trim(), channelPassword: trimmedPass };
  }

  // 2. Support Base64 / Base64URL JSON: { url/crmUrl, key/hash/token, password? }
  try {
    const normalized = trimmedKey.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = JSON.parse(Buffer.from(normalized, 'base64').toString('utf8'));
    const u = (decoded.url || decoded.crmUrl || defaultUrl).replace(/\/$/, '');
    const k = decoded.key || decoded.hash || decoded.token || decoded.apiKey;
    const p = decoded.password || trimmedPass;
    if (u && k) return { crmUrl: u, channelKey: String(k).trim(), channelPassword: String(p || '').trim() };
  } catch {
    // Plain key string
  }

  return { crmUrl: defaultUrl, channelKey: trimmedKey, channelPassword: trimmedPass };
}

function maskHash(hash) {
  if (!hash || hash.length < 10) return hash ? '••••' : '';
  return `${hash.slice(0, 6)}••••••${hash.slice(-4)}`;
}

async function readLumarkConfig() {
  try {
    return JSON.parse(await fs.readFile(lumarkConfigPath, 'utf8'));
  } catch {
    return {
      connected: false,
      crmUrl: (process.env.LUMARK_CRM_URL || '').replace(/\/$/, ''),
      channelKey: '',
      channelPassword: '',
      lastSync: null,
      instances: [],
      items: []
    };
  }
}

async function writeLumarkConfig(data) {
  await fs.writeFile(lumarkConfigPath, JSON.stringify(data, null, 2));
}

function normalizePropertyItem(item, idx, fallbackInstance = {}) {
  const instanceId = item.instanceId || item.instanciaId || fallbackInstance.id || 'default';
  const instanceName = item.instanceName || item.instanciaNombre || fallbackInstance.name || fallbackInstance.nombre || 'Instancia principal';
  return {
    id: item.id || item.slug || `lumark-${instanceId}-${idx}`,
    instanceId,
    instanceName,
    titulo: item.title || item.titulo || item.name || 'Desarrollo',
    subtitulo: item.subtitle || item.ubicacion || item.location || instanceName,
    ubicacion: item.ubicacion || item.location || item.subtitle || '',
    precio: item.precio || item.price || 0,
    operacion: item.operacion || item.operation || '',
    tipo: item.tipo || item.type || '',
    imagen: item.image || item.imagen || item.cover || 'assets/romano.jpg',
    url: item.url || item.permalink || 'propiedades.html'
  };
}

async function fetchLumarkInventory(crmUrl, channelKey, channelPassword) {
  const headers = {
    Authorization: `Bearer ${channelKey}`,
    'x-channel-key': channelKey,
    'x-channel-hash': channelKey,
    'x-channel-password': channelPassword || '',
    'x-site-origin': config.publicOrigin || '',
    Accept: 'application/json'
  };

  let res = await fetch(`${crmUrl}/api/lumark-connect/v1/global-channel/inventory`, {
    headers,
    signal: AbortSignal.timeout(12000)
  });

  // Fallback to legacy channel endpoints
  if (res.status === 404) {
    res = await fetch(`${crmUrl}/api/lumark-connect/v1/channel/inventory`, {
      headers,
      signal: AbortSignal.timeout(12000)
    });
  }
  if (res.status === 404) {
    res = await fetch(`${crmUrl}/api/lumark-connect/v1/properties?allInstances=true`, {
      headers,
      signal: AbortSignal.timeout(12000)
    });
  }

  if (res.status === 401 || res.status === 403) {
    throw new Error('Clave o contraseña inválida, o canal desactivado por el administrador principal.');
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();

  const instancesMap = new Map();
  const items = [];

  if (Array.isArray(body?.instances) && body.instances.some(inst => Array.isArray(inst.properties || inst.items))) {
    for (const inst of body.instances) {
      const instId = inst.id || inst.instanceId || inst.name || 'default';
      const instName = inst.name || inst.nombre || instId;
      const list = inst.properties || inst.items || [];
      instancesMap.set(instId, { id: instId, name: instName, total: list.length });
      list.forEach((item, idx) => items.push(normalizePropertyItem(item, idx, { id: instId, name: instName })));
    }
  } else {
    const list = Array.isArray(body) ? body : (body.data || body.items || body.properties || []);
    list.forEach((item, idx) => {
      const normalized = normalizePropertyItem(item, idx);
      items.push(normalized);
      const prev = instancesMap.get(normalized.instanceId) || { id: normalized.instanceId, name: normalized.instanceName, total: 0 };
      prev.total += 1;
      instancesMap.set(normalized.instanceId, prev);
    });
    if (Array.isArray(body?.instances)) {
      body.instances.forEach(inst => {
        const instId = inst.id || inst.instanceId;
        if (instId && !instancesMap.has(instId)) {
          instancesMap.set(instId, { id: instId, name: inst.name || inst.nombre || instId, total: 0 });
        }
      });
    }
  }

  return {
    instances: Array.from(instancesMap.values()),
    items
  };
}

app.get('/api/integracion', async (_req, res) => {
  const cfg = await readLumarkConfig();
  const key = cfg.channelKey || cfg.channelHash || cfg.apiKey || '';
  const hasPassword = Boolean(cfg.channelPassword);
  res.json({
    connected: Boolean(cfg.connected),
    crmUrl: cfg.crmUrl || '',
    hasHash: Boolean(key),
    hasPassword,
    maskedHash: maskHash(key),
    lastSync: cfg.lastSync || null,
    totalInstances: Array.isArray(cfg.instances) ? cfg.instances.length : 0,
    instances: Array.isArray(cfg.instances) ? cfg.instances : [],
    totalItems: Array.isArray(cfg.items) ? cfg.items.length : 0
  });
});

app.post('/api/integracion/config', async (req, res) => {
  const crmUrl = String(req.body?.crmUrl || '').trim().replace(/\/$/, '');
  if (!crmUrl) return res.status(400).json({ message: 'Ingresa una URL válida del CRM.' });
  const cfg = await readLumarkConfig();
  await writeLumarkConfig({ ...cfg, crmUrl });
  res.json({ ok: true, crmUrl, message: 'Configuración del servidor CRM guardada.' });
});

app.post('/api/integracion/connect', async (req, res) => {
  const cfg = await readLumarkConfig();
  const rawKey = req.body?.channelKey || req.body?.channelHash || req.body?.connectionToken || req.body?.apiKey;
  const rawPass = req.body?.channelPassword || '';
  const parsed = parseChannelCredentials(rawKey, rawPass, req.body?.crmUrl || cfg.crmUrl);

  if (!parsed || !parsed.channelKey || !parsed.channelPassword) {
    return res.status(400).json({ message: 'Ingresa la Clave generada y la Contraseña del canal.' });
  }
  if (!parsed.crmUrl) {
    return res.status(400).json({ message: 'Configura la URL del CRM en el apartado de Configuración.' });
  }

  let items = [];
  let instances = [];
  let message = 'Credenciales vinculadas correctamente.';
  try {
    const result = await fetchLumarkInventory(parsed.crmUrl, parsed.channelKey, parsed.channelPassword);
    items = result.items;
    instances = result.instances;
    message = `Conectado al CRM (${instances.length} instancia(s), ${items.length} propiedades sincronizadas).`;
  } catch (err) {
    return res.status(401).json({ message: `No se pudo autenticar con el CRM: ${err.message}` });
  }

  await writeLumarkConfig({
    connected: true,
    crmUrl: parsed.crmUrl,
    channelKey: parsed.channelKey,
    channelPassword: parsed.channelPassword,
    lastSync: new Date().toISOString(),
    instances,
    items
  });
  res.json({ ok: true, message, totalInstances: instances.length, totalItems: items.length, instances });
});

app.post('/api/integracion/sync', async (_req, res) => {
  const cfg = await readLumarkConfig();
  const key = cfg.channelKey || cfg.channelHash || cfg.apiKey;
  const pass = cfg.channelPassword || '';
  if (!cfg.connected || !cfg.crmUrl || !key || !pass) {
    return res.status(400).json({ message: 'Conecta primero con la Clave y Contraseña del canal.' });
  }
  try {
    const { items, instances } = await fetchLumarkInventory(cfg.crmUrl, key, pass);
    await writeLumarkConfig({ ...cfg, lastSync: new Date().toISOString(), instances, items });
    res.json({
      ok: true,
      message: `Inventario sincronizado (${instances.length} instancia(s), ${items.length} propiedades).`,
      totalInstances: instances.length,
      totalItems: items.length,
      instances
    });
  } catch (err) {
    res.status(502).json({ message: `No se pudo sincronizar con el CRM: ${err.message}` });
  }
});

app.post('/api/integracion/disconnect', async (_req, res) => {
  const cfg = await readLumarkConfig();
  await writeLumarkConfig({
    connected: false,
    crmUrl: cfg.crmUrl || '',
    channelKey: '',
    channelPassword: '',
    lastSync: null,
    instances: [],
    items: []
  });
  res.json({ ok: true, message: 'Canal desconectado.' });
});

app.get('/api/inventario', async (_req, res) => {
  const cfg = await readLumarkConfig();
  if (cfg.connected && Array.isArray(cfg.items) && cfg.items.length) {
    return res.json({ source: 'lumark', data: cfg.items });
  }
  res.json({
    source: 'default',
    data: [
      { id: 'romano', titulo: 'Romano', subtitulo: 'Departamentos en preventa · Morelia', imagen: 'assets/romano.jpg', url: 'propiedades.html' },
      { id: 'ventura', titulo: 'Ventura Lofts', subtitulo: 'Lofts residenciales · Altozano', imagen: 'assets/ventura.jpg', url: 'propiedades.html' },
      { id: 'calina', titulo: 'Calina', subtitulo: 'Residencial exclusivo · Tres Marías', imagen: 'assets/calina.png', url: 'propiedades.html' }
    ]
  });
});

app.get('/api/equipo', async (_req, res) => {
  const cfg = await readLumarkConfig();
  const key = cfg.channelKey || cfg.channelHash || cfg.apiKey;
  if (cfg.connected && cfg.crmUrl && key) {
    try {
      const r = await fetch(`${cfg.crmUrl}/api/lumark-connect/v1/team`, {
        headers: {
          Authorization: `Bearer ${key}`,
          'x-channel-key': key,
          'x-channel-password': cfg.channelPassword || '',
          Accept: 'application/json'
        },
        signal: AbortSignal.timeout(8000)
      });
      if (r.ok) {
        const body = await r.json();
        const list = Array.isArray(body) ? body : (body.data || body.members || body.users || []);
        if (list.length) {
          return res.json({
            source: 'lumark',
            data: list.map((m, i) => ({
              id: m.id || `member-${i}`,
              nombre: m.name || m.nombre || 'Asesor Eleva',
              rol: m.role || m.rol || 'Asesor Inmobiliario',
              telefono: m.phone || m.telefono || '+52 443 474 4586',
              correo: m.email || m.correo || 'hola@grupo-eleva.mx',
              foto: m.avatar || m.foto || ''
            }))
          });
        }
      }
    } catch { /* fallback below */ }
  }
  res.json({
    source: 'default',
    data: [
      { id: '1', nombre: 'Dirección Comercial', rol: 'Administrador · Grupo Eleva', telefono: '+52 443 474 4586', correo: 'hola@grupo-eleva.mx', foto: '' },
      { id: '2', nombre: 'Asesoría Preventa', rol: 'Asesor Inmobiliario', telefono: '+52 443 474 4586', correo: 'ventas@grupo-eleva.mx', foto: '' },
      { id: '3', nombre: 'Atención a Inversionistas', rol: 'Asesor Patrimonial', telefono: '+52 443 474 4586', correo: 'inversion@grupo-eleva.mx', foto: '' }
    ]
  });
});

app.post('/api/contacto', async (req, res) => {
  const {
    tipoFormulario,
    nombre,
    telefono,
    correo,
    tipoCredito,
    presupuesto,
    zonaInteres,
    detalleAsesoria
  } = req.body || {};

  const isServicios = tipoFormulario === 'servicios' || Boolean(detalleAsesoria);
  if (!nombre || (!telefono && !correo)) {
    return res.status(400).json({ message: 'Nombre y número de contacto son obligatorios.' });
  }

  const cfg = await readLumarkConfig();
  const key = cfg.channelKey || cfg.channelHash || cfg.apiKey;
  if (cfg.connected && cfg.crmUrl && key) {
    const leadPayload = {
      name: nombre,
      phone: telefono || '',
      email: correo || '',
      leadType: isServicios ? 'asesoria_gratuita' : 'propiedad',
      notes: isServicios ? (detalleAsesoria || '') : '',
      creditType: isServicios ? '' : (tipoCredito || ''),
      budget: isServicios ? '' : (presupuesto || ''),
      zoneOfInterest: isServicios ? '' : (zonaInteres || ''),
      source: isServicios ? 'landing-asesoria-gratuita' : 'landing-grupo-eleva'
    };
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
      'x-channel-key': key,
      'x-channel-password': cfg.channelPassword || '',
      'x-site-origin': config.publicOrigin || ''
    };

    try {
      let r = await fetch(`${cfg.crmUrl}/api/lumark-connect/v1/clients`, {
        method: 'POST',
        headers,
        body: JSON.stringify(leadPayload),
        signal: AbortSignal.timeout(8000)
      });
      if (r.status === 404) {
        r = await fetch(`${cfg.crmUrl}/api/lumark-connect/v1/contacts`, {
          method: 'POST',
          headers,
          body: JSON.stringify(leadPayload),
          signal: AbortSignal.timeout(8000)
        });
      }
      if (r.ok) {
        return res.json({
          ok: true,
          synced: true,
          message: 'Gracias. Tu registro quedó guardado automáticamente en nuestro CRM.'
        });
      }
    } catch { /* fallback to local confirmation */ }
  }
  res.json({ ok: true, synced: false, message: 'Gracias. Tu solicitud fue recibida y un asesor te contactará.' });
});

app.get('/api/servicios', async (_req, res) => {
  res.json({ data: await readServicios() });
});

app.post('/api/servicios', async (req, res) => {
  const items = Array.isArray(req.body?.servicios) ? req.body.servicios : null;
  if (!items) return res.status(400).json({ message: 'Formato inválido de servicios.' });
  await fs.writeFile(serviciosConfigPath, JSON.stringify(items, null, 2));
  res.json({ ok: true, message: `Catálogo guardado (${items.length} servicios).`, data: items });
});

app.get('/api/redes', async (_req, res) => {
  res.json({ data: await readRedes() });
});

app.post('/api/redes', async (req, res) => {
  const items = Array.isArray(req.body?.redes) ? req.body.redes : null;
  if (!items) return res.status(400).json({ message: 'Formato inválido de redes sociales.' });
  const cleaned = items
    .map((r, i) => ({
      id: r.id || `red-${Date.now()}-${i}`,
      nombre: String(r.nombre || '').trim(),
      url: String(r.url || '').trim()
    }))
    .filter(r => r.nombre);
  await fs.writeFile(redesConfigPath, JSON.stringify(cleaned, null, 2));
  res.json({ ok: true, message: `Redes sociales guardadas (${cleaned.filter(r => r.url).length} activas).`, data: cleaned });
});

app.use(express.static(root, { extensions: ['html'] }));
app.use((error, req, res, next) => { console.error('Unhandled error:', error.message); res.status(500).json({ error: 'Error interno.' }); });
app.listen(config.port, () => console.log(`Grupo Eleva running on ${config.port}`));
