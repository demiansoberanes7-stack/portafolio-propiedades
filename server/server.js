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

const defaultServicios = [
  {
    id: 'srv-1',
    foto: 'assets/preventa.png',
    titulo: 'Comercialización de Desarrollos',
    descripcion: 'Estrategia integral de ventas, marketing digital y cierre para proyectos en preventa.',
    costo: 'Desde 3% comisión',
    cta: 'Cotizar servicio ↗',
    whatsapp: 'https://wa.link/3eb1xh'
  },
  {
    id: 'srv-2',
    foto: 'assets/romano.jpg',
    titulo: 'Gestión y Administración Inmobiliaria',
    descripcion: 'Administración de rentas, mantenimiento, cobranza y control operativo de tu portafolio.',
    costo: 'Desde $4,500 MXN / mes',
    cta: 'Hablar por WhatsApp ↗',
    whatsapp: 'https://wa.link/3eb1xh'
  },
  {
    id: 'srv-3',
    foto: 'assets/ventura.jpg',
    titulo: 'Estructuración de Preventa Etapa 0',
    descripcion: 'Modelado financiero, lista de precios por etapas y acompañamiento legal-comercial.',
    costo: 'A medida',
    cta: 'Agendar asesoría ↗',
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

function parseLumarkToken(connectionToken, crmUrl, apiKey) {
  if (connectionToken) {
    try {
      const decoded = JSON.parse(Buffer.from(connectionToken, 'base64').toString('utf8'));
      if (decoded.url && decoded.key) return { crmUrl: decoded.url.replace(/\/$/, ''), apiKey: decoded.key };
      if (decoded.crmUrl && decoded.apiKey) return { crmUrl: decoded.crmUrl.replace(/\/$/, ''), apiKey: decoded.apiKey };
    } catch {
      if (connectionToken.includes('|')) {
        const [u, k] = connectionToken.split('|');
        if (u && k) return { crmUrl: u.trim().replace(/\/$/, ''), apiKey: k.trim() };
      }
    }
  }
  if (crmUrl && apiKey) return { crmUrl: crmUrl.replace(/\/$/, ''), apiKey };
  return null;
}

async function readLumarkConfig() {
  try {
    return JSON.parse(await fs.readFile(lumarkConfigPath, 'utf8'));
  } catch {
    return { connected: false, crmUrl: '', apiKey: '', lastSync: null, items: [] };
  }
}

async function writeLumarkConfig(data) {
  await fs.writeFile(lumarkConfigPath, JSON.stringify(data, null, 2));
}

async function fetchLumarkInventory(crmUrl, apiKey) {
  const res = await fetch(`${crmUrl}/api/lumark-connect/v1/properties`, {
    headers: { Authorization: `Bearer ${apiKey}`, 'x-api-key': apiKey, Accept: 'application/json' },
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  const list = Array.isArray(body) ? body : (body.data || body.items || body.properties || []);
  return list.map((item, idx) => ({
    id: item.id || item.slug || `lumark-${idx}`,
    titulo: item.title || item.titulo || item.name || 'Desarrollo',
    subtitulo: item.subtitle || item.ubicacion || item.location || 'Morelia, Michoacán',
    imagen: item.image || item.imagen || item.cover || 'assets/romano.jpg',
    url: item.url || item.permalink || `propiedades.html`
  }));
}

app.get('/api/integracion', async (_req, res) => {
  const cfg = await readLumarkConfig();
  res.json({
    connected: Boolean(cfg.connected),
    crmUrl: cfg.crmUrl || '',
    lastSync: cfg.lastSync || null,
    totalItems: Array.isArray(cfg.items) ? cfg.items.length : 0
  });
});

app.post('/api/integracion/connect', async (req, res) => {
  const parsed = parseLumarkToken(req.body?.connectionToken, req.body?.crmUrl, req.body?.apiKey);
  if (!parsed) return res.status(400).json({ message: 'Ingresa un token de conexión válido o URL + API Key.' });
  let items = [];
  let message = 'Token guardado y vinculado.';
  try {
    items = await fetchLumarkInventory(parsed.crmUrl, parsed.apiKey);
    message = `Conectado con Lumark Connect (${items.length} propiedades vinculadas).`;
  } catch (err) {
    message = `Token guardado (${parsed.crmUrl}). Sincronización pendiente: ${err.message}`;
  }
  await writeLumarkConfig({ connected: true, crmUrl: parsed.crmUrl, apiKey: parsed.apiKey, lastSync: new Date().toISOString(), items });
  res.json({ ok: true, message, totalItems: items.length });
});

app.post('/api/integracion/sync', async (_req, res) => {
  const cfg = await readLumarkConfig();
  if (!cfg.connected || !cfg.crmUrl || !cfg.apiKey) return res.status(400).json({ message: 'Conecta primero un token de Lumark.' });
  try {
    const items = await fetchLumarkInventory(cfg.crmUrl, cfg.apiKey);
    await writeLumarkConfig({ ...cfg, lastSync: new Date().toISOString(), items });
    res.json({ ok: true, message: `Inventario actualizado (${items.length} propiedades).` });
  } catch (err) {
    res.status(502).json({ message: `No se pudo sincronizar con Lumark: ${err.message}` });
  }
});

app.post('/api/integracion/disconnect', async (_req, res) => {
  await writeLumarkConfig({ connected: false, crmUrl: '', apiKey: '', lastSync: null, items: [] });
  res.json({ ok: true });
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
  if (cfg.connected && cfg.crmUrl && cfg.apiKey) {
    try {
      const r = await fetch(`${cfg.crmUrl}/api/lumark-connect/v1/team`, {
        headers: { Authorization: `Bearer ${cfg.apiKey}`, 'x-api-key': cfg.apiKey, Accept: 'application/json' },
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
  const { nombre, telefono, correo, tipoCredito, presupuesto, zonaInteres } = req.body || {};
  if (!nombre || !correo) return res.status(400).json({ message: 'Nombre y correo son obligatorios.' });
  const cfg = await readLumarkConfig();
  if (cfg.connected && cfg.crmUrl && cfg.apiKey) {
    try {
      const r = await fetch(`${cfg.crmUrl}/api/lumark-connect/v1/contacts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
          'x-api-key': cfg.apiKey
        },
        body: JSON.stringify({
          name: nombre,
          phone: telefono,
          email: correo,
          creditType: tipoCredito,
          budget: presupuesto,
          zoneOfInterest: zonaInteres,
          source: 'landing-grupo-eleva'
        }),
        signal: AbortSignal.timeout(8000)
      });
      if (r.ok) return res.json({ ok: true, synced: true, message: 'Gracias. Tus datos se registraron en nuestro CRM.' });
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

app.use(express.static(root, { extensions: ['html'] }));
app.use((error, req, res, next) => { console.error('Unhandled error:', error.message); res.status(500).json({ error: 'Error interno.' }); });
app.listen(config.port, () => console.log(`Grupo Eleva running on ${config.port}`));
