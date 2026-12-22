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
import { requireAdmin } from './adminAuth.js';
import { countClick, readClicks } from './clicks.js';
import { discardLead, flushLeads, isPending, leadQueue, saveLead } from './leads.js';
import {
  ChannelRejectedError, channelSelection, connectChannel, disconnectChannel, fetchTeam, isLinked, maskHash,
  normalizeCrmUrl, parseChannelCredentials, readLumarkConfig, setCrmUrl, syncChannel, whatsappUrl
} from './lumark.js';
import { readContact, saveContact } from './contact.js';
import { dataPath, writeJson } from './store.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.disable('x-powered-by');
// Detrás de un proxy, sin esto todos los visitantes compartirían el mismo límite de solicitudes.
if (config.trustProxy) app.set('trust proxy', config.trustProxy);
app.use(helmet({
  crossOriginResourcePolicy: false,
  contentSecurityPolicy: {
    directives: {
      // Las fotos llegan del CRM y de las URLs que captura el administrador.
      'img-src': ["'self'", 'data:', 'https:', 'http:'],
      'frame-src': ['https://ver.door.mx', 'https://www.openstreetmap.org'],
      'upgrade-insecure-requests': config.publicOrigin.startsWith('https:') ? [] : null
    }
  }
}));
app.use(express.json({ limit: '20kb' }));
app.use('/api', rateLimit({ windowMs: 60_000, limit: 100, standardHeaders: 'draft-7', legacyHeaders: false }));

/** Express 4 no captura el rechazo de un handler async: sin esto tumbaría el proceso. */
const route = handler => (req, res, next) => handler(req, res, next).catch(next);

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
    && (!min || property.precio >= min) && (!max || (property.precio != null && property.precio <= max));
};

async function withWhatsapp(cfg) {
  const { whatsapp } = await readContact();
  return cfg.items.map(item => ({ ...item, whatsapp: whatsappUrl(cfg, item, whatsapp) }));
}

/** Con un canal vinculado manda el CRM; sin él, el catálogo de Door de siempre. */
async function currentCatalog() {
  const cfg = await readLumarkConfig();
  if (isLinked(cfg)) return { source: 'lumark', properties: await withWhatsapp(cfg), fetchedAt: cfg.lastSync };
  return { source: 'door', ...(await getProperties()) };
}

app.get('/api/propiedades', route(async (req, res) => {
  try {
    const catalog = await currentCatalog();
    const properties = catalog.properties.filter(property => matches(property, req.query));
    res.json({ data: properties, meta: { source: catalog.source, total: properties.length, cachedAt: catalog.fetchedAt } });
  } catch (error) {
    console.error('GET /api/propiedades failed:', error.message);
    res.status(503).json({ error: 'El inventario no esta disponible temporalmente.' });
  }
}));

app.get('/api/propiedades/:slug', route(async (req, res) => {
  try {
    const catalog = await currentCatalog();
    const property = catalog.properties.find(item => item.slug === req.params.slug);
    if (!property) return res.status(404).json({ error: 'Propiedad no encontrada.' });
    res.json({ data: property });
  } catch (error) {
    console.error('GET /api/propiedades/:slug failed:', error.message);
    res.status(503).json({ error: 'El inventario no esta disponible temporalmente.' });
  }
}));

app.post('/api/admin/sync', route(async (req, res) => {
  if (!config.syncToken || req.get('x-sync-token') !== config.syncToken) return res.status(401).json({ error: 'No autorizado.' });
  try {
    const payload = await doorClient.listProperties();
    const cache = await writeCache(mapDoorProperties(extractItems(payload)));
    res.json({ ok: true, total: cache.properties.length, cachedAt: cache.fetchedAt });
  } catch (error) {
    console.error('Manual Door sync failed:', error.message);
    res.status(502).json({ error: 'No se pudo sincronizar Door.' });
  }
}));

const serviciosConfigPath = dataPath('.servicios-config.json');
const redesConfigPath = dataPath('.redes-config.json');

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

app.use('/api/integracion', requireAdmin);

app.get('/api/integracion', route(async (_req, res) => {
  const cfg = await readLumarkConfig();
  res.json({
    connected: Boolean(cfg.connected),
    suspended: Boolean(cfg.suspended),
    crmUrl: cfg.crmUrl,
    maskedHash: maskHash(cfg.channelKey),
    lastSync: cfg.lastSync,
    lastError: cfg.lastError,
    whatsapp: cfg.whatsapp,
    totalInstances: cfg.instances.length,
    instances: cfg.instances,
    totalItems: cfg.items.length,
    leads: await leadQueue()
  });
}));

const invalidCrmUrl = 'Escribe la dirección completa del CRM, con https://';

app.post('/api/integracion/config', route(async (req, res) => {
  const crmUrl = normalizeCrmUrl(req.body?.crmUrl);
  if (!crmUrl) return res.status(400).json({ message: invalidCrmUrl });
  const wasLinked = isLinked(await readLumarkConfig());
  const cfg = await setCrmUrl(crmUrl);
  res.json({
    ok: true,
    crmUrl,
    message: wasLinked && !isLinked(cfg)
      ? 'Servidor cambiado. Vuelve a ingresar la clave y la contraseña del canal.'
      : 'Configuración del servidor CRM guardada.'
  });
}));

app.post('/api/integracion/connect', route(async (req, res) => {
  const cfg = await readLumarkConfig();
  const rawKey = req.body?.channelKey || req.body?.channelHash || req.body?.connectionToken || req.body?.apiKey;
  const parsed = parseChannelCredentials(rawKey, req.body?.channelPassword, req.body?.crmUrl || cfg.crmUrl);
  if (!parsed?.channelKey || !parsed.channelPassword) {
    return res.status(400).json({ message: 'Ingresa la Clave generada y la Contraseña del canal.' });
  }
  const crmUrl = normalizeCrmUrl(parsed.crmUrl);
  if (!crmUrl) return res.status(400).json({ message: invalidCrmUrl });
  try {
    const { instances, items } = await connectChannel({ ...parsed, crmUrl });
    flushInBackground();
    res.json({
      ok: true,
      message: `Conectado al CRM (${instances.length} instancia(s), ${items.length} propiedades sincronizadas).`
    });
  } catch (error) {
    // 401 haría que el navegador volviera a pedir la contraseña del panel.
    res.status(error instanceof ChannelRejectedError ? 422 : 502)
      .json({ message: `No se pudo conectar con el CRM: ${error.message}` });
  }
}));

app.post('/api/integracion/sync', route(async (_req, res) => {
  try {
    const cfg = await syncChannel();
    if (!cfg) return res.status(400).json({ message: 'Conecta primero con la Clave y Contraseña del canal.' });
    flushInBackground();
    res.json({
      ok: true,
      message: `Inventario sincronizado (${cfg.instances.length} instancia(s), ${cfg.items.length} propiedades).`
    });
  } catch (error) {
    res.status(502).json({ message: `No se pudo sincronizar con el CRM: ${error.message}` });
  }
}));

app.post('/api/integracion/disconnect', route(async (_req, res) => {
  await disconnectChannel();
  res.json({ ok: true, message: 'Canal desconectado.' });
}));

async function selectionWithClicks(instances) {
  const clicks = await readClicks();
  return instances.map(instance => ({
    ...instance,
    properties: instance.properties.map(item => ({ ...item, clicks: clicks[item.id] || 0 }))
  }));
}

const selectionError = (res, error) => res.status(502).json({ message: `No se pudo consultar la selección en el CRM: ${error.message}` });

app.get('/api/integracion/seleccion', route(async (_req, res) => {
  try {
    res.json({ instances: await selectionWithClicks(await channelSelection() || []) });
  } catch (error) {
    selectionError(res, error);
  }
}));

app.put('/api/integracion/seleccion', route(async (req, res) => {
  const { organizationId, productId, included } = req.body || {};
  if (typeof organizationId !== 'string' || !organizationId || typeof included !== 'boolean' || (productId !== undefined && typeof productId !== 'string')) {
    return res.status(400).json({ message: 'Selección inválida.' });
  }
  let instances;
  try {
    instances = await channelSelection({ organizationId, included, ...(productId ? { productId } : {}) });
  } catch (error) {
    return selectionError(res, error);
  }
  if (!instances) return res.status(400).json({ message: 'Conecta primero con la Clave y Contraseña del canal.' });
  // El cambio ya quedó en el CRM: si esta lectura falla, llega en la próxima sincronización.
  const synced = await syncChannel().then(() => true, () => false);
  res.json({
    instances: await selectionWithClicks(instances),
    message: synced ? 'Guardado. La web ya muestra el cambio.' : 'Guardado. La web lo mostrará en su próxima sincronización.'
  });
}));

app.delete('/api/integracion/leads/:requestId', route(async (req, res) => {
  await discardLead(req.params.requestId);
  res.json({ ok: true, message: 'Solicitud descartada.' });
}));

app.get('/api/inventario', route(async (_req, res) => {
  const cfg = await readLumarkConfig();
  // Vinculado y sin propiedades (canal pausado, todo excluido): vacío, no los ejemplos.
  if (isLinked(cfg)) {
    return res.json({ source: 'lumark', data: await withWhatsapp(cfg) });
  }
  res.json({
    source: 'default',
    data: [
      { id: 'romano', titulo: 'Romano', subtitulo: 'Departamentos en preventa · Morelia', imagen: 'assets/romano.jpg', url: 'propiedades.html' },
      { id: 'ventura', titulo: 'Ventura Lofts', subtitulo: 'Lofts residenciales · Altozano', imagen: 'assets/ventura.jpg', url: 'propiedades.html' },
      { id: 'calina', titulo: 'Calina', subtitulo: 'Residencial exclusivo · Tres Marías', imagen: 'assets/calina.png', url: 'propiedades.html' }
    ]
  });
}));

app.post('/api/clics', route(async (req, res) => {
  const cfg = await readLumarkConfig();
  const item = cfg.items.find(({ id }) => id === req.body?.id);
  // Solo artículos publicados: nadie puede llenar el archivo con ids inventados.
  if (item) await countClick(item.id);
  res.sendStatus(204);
}));

app.get('/api/equipo', route(async (_req, res) => {
  const [team, contact] = await Promise.all([fetchTeam(), readContact()]);
  if (team.length) {
    return res.json({
      source: 'lumark',
      data: team.map((member, index) => ({
        id: member.id || `member-${index}`,
        nombre: member.name || 'Asesor Eleva',
        rol: member.role || 'Asesor Inmobiliario',
        telefono: member.phone || contact.telefono,
        correo: member.email || contact.correo,
        foto: member.avatar || ''
      }))
    });
  }
  res.json({
    source: 'default',
    data: [
      { id: '1', nombre: 'Dirección Comercial', rol: 'Administrador · Grupo Eleva', telefono: contact.telefono, correo: contact.correo, foto: '' },
      { id: '2', nombre: 'Asesoría Preventa', rol: 'Asesor Inmobiliario', telefono: contact.telefono, correo: contact.correo, foto: '' },
      { id: '3', nombre: 'Atención a Inversionistas', rol: 'Asesor Patrimonial', telefono: contact.telefono, correo: contact.correo, foto: '' }
    ]
  });
}));

const clean = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

app.post('/api/contacto', route(async (req, res) => {
  const form = req.body || {};
  const isServicios = form.tipoFormulario === 'servicios' || Boolean(form.detalleAsesoria);
  const name = clean(form.nombre, 120);
  const phone = clean(form.telefono, 40);
  const email = clean(form.correo, 255);
  const digits = phone.replace(/\D/g, '').length;
  if (!name || digits < 10 || digits > 15) {
    return res.status(400).json({ message: 'Escribe tu nombre y un teléfono de 10 dígitos.' });
  }
  if ((!isServicios && !email) || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))) {
    return res.status(400).json({ message: 'Escribe un correo electrónico válido.' });
  }

  const lead = isServicios
    ? { leadType: 'asesoria_gratuita', notes: clean(form.detalleAsesoria, 2000), source: 'landing-asesoria-gratuita' }
    : {
        leadType: 'propiedad',
        creditType: clean(form.tipoCredito, 120),
        budget: clean(form.presupuesto, 120),
        zoneOfInterest: clean(form.zonaInteres, 255),
        source: 'landing-grupo-eleva'
      };
  let requestId;
  try {
    requestId = await saveLead({ name, phone, email, ...lead });
  } catch (error) {
    console.error('No se pudo guardar la solicitud:', error.message);
    return res.status(500).json({ message: 'No pudimos registrar tu solicitud. Escríbenos por WhatsApp o inténtalo de nuevo.' });
  }
  // Ya está a salvo en disco: un CRM lento no debe hacer esperar al visitante.
  const synced = await Promise.race([
    flushLeads().then(() => isPending(requestId)).then(pending => !pending),
    new Promise(resolve => setTimeout(resolve, 8_000, false).unref())
  ]).catch(error => {
    console.error('Envío de solicitudes al CRM falló:', error.message);
    return false;
  });
  res.json({ ok: true, synced, message: 'Gracias. Recibimos tu solicitud y un asesor te contactará.' });
}));

app.get('/api/servicios', route(async (_req, res) => {
  res.json({ data: await readServicios() });
}));

app.post('/api/servicios', requireAdmin, route(async (req, res) => {
  const items = Array.isArray(req.body?.servicios) ? req.body.servicios : null;
  if (!items) return res.status(400).json({ message: 'Formato inválido de servicios.' });
  await writeJson(serviciosConfigPath, items);
  res.json({ ok: true, message: `Catálogo guardado (${items.length} servicios).`, data: items });
}));

app.get('/api/datos-contacto', route(async (_req, res) => {
  res.json({ data: await readContact() });
}));

app.post('/api/datos-contacto', requireAdmin, route(async (req, res) => {
  const { contact, message } = await saveContact(req.body);
  if (!contact) return res.status(400).json({ message });
  res.json({ ok: true, message: 'Datos de contacto guardados. La web ya los muestra.', data: contact });
}));

app.get('/api/redes', route(async (_req, res) => {
  res.json({ data: await readRedes() });
}));

app.post('/api/redes', requireAdmin, route(async (req, res) => {
  const items = Array.isArray(req.body?.redes) ? req.body.redes : null;
  if (!items) return res.status(400).json({ message: 'Formato inválido de redes sociales.' });
  const cleaned = items
    .map((r, i) => ({
      id: r.id || `red-${Date.now()}-${i}`,
      nombre: String(r.nombre || '').trim(),
      url: String(r.url || '').trim()
    }))
    .filter(r => r.nombre);
  await writeJson(redesConfigPath, cleaned);
  res.json({ ok: true, message: `Redes sociales guardadas (${cleaned.filter(r => r.url).length} activas).`, data: cleaned });
}));

app.get(['/integracion', '/integracion.html'], requireAdmin, (_req, res) => res.sendFile(path.join(root, 'integracion.html')));

// `express.static` publica la carpeta entera, así que solo pasa lo que sí es del
// sitio. Se compara la ruta ya decodificada: `/%69ntegracion.html` es la misma página.
const publicPath = /^\/(?:assets\/.+|[\w-]+(?:\.(?:html|css|js|png|jpe?g|webp|svg|ico|txt|xml|webmanifest))?)?$/i;
app.use((req, res, next) => {
  let requested;
  try {
    requested = path.posix.normalize(decodeURIComponent(req.path)).replace(/^\/+/, '/');
  } catch {
    return res.sendStatus(400);
  }
  if (!publicPath.test(requested) || /^\/integracion(?:\.html)?\/?$/i.test(requested)) return res.sendStatus(404);
  next();
});
app.use(express.static(root, { extensions: ['html'] }));
app.use((error, req, res, next) => {
  // JSON mal formado o demasiado grande es culpa de la solicitud, no del servidor.
  if (error.status >= 400 && error.status < 500) return res.status(error.status).json({ message: 'Solicitud inválida.' });
  console.error('Unhandled error:', error.message);
  res.status(500).json({ error: 'Error interno.' });
});

function flushInBackground() {
  flushLeads().catch(error => console.error('Envío de solicitudes al CRM falló:', error.message));
}

async function syncLoop() {
  await syncChannel().catch(error => console.error('Sincronización con el CRM falló:', error.message));
  flushInBackground();
  setTimeout(syncLoop, config.syncIntervalSeconds * 1000).unref();
}

app.listen(config.port, () => {
  console.log(`Grupo Eleva running on ${config.port}`);
  if (!config.adminPassword) console.warn('ADMIN_PASSWORD no está configurada: el panel de integración está cerrado.');
  void syncLoop();
});
