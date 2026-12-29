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
// Detrás de un proxy, sin esto todos los visitantes compartirían el mismo límite de solicitudes.
if (config.trustProxy) app.set('trust proxy', config.trustProxy);
app.use(helmet({
  crossOriginResourcePolicy: false,
  contentSecurityPolicy: {
    directives: {
      // Las fotos llegan del CRM y de las URLs que captura el administrador.
      'img-src': ["'self'", 'data:', 'https:', 'http:'],
      'connect-src': ["'self'", 'https://lumarketing.digital'],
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

app.get('/api/propiedades', route(async (req, res) => {
  try {
    const catalog = await getProperties();
    const properties = catalog.properties.filter(property => matches(property, req.query));
    res.json({ data: properties, meta: { total: properties.length, cachedAt: catalog.fetchedAt } });
  } catch (error) {
    console.error('GET /api/propiedades failed:', error.message);
    res.status(503).json({ error: 'El inventario no esta disponible temporalmente.' });
  }
}));

app.get('/api/propiedades/:slug', route(async (req, res) => {
  try {
    const catalog = await getProperties();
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

// `express.static` publica la carpeta entera, así que solo pasa lo que sí es del
// sitio. Se compara la ruta ya decodificada: `/%73erver/config.js` es el mismo archivo.
const publicPath = /^\/(?:assets\/.+|[\w-]+(?:\.(?:html|css|js|png|jpe?g|webp|svg|ico|txt|xml|webmanifest))?)?$/i;
app.use((req, res, next) => {
  let requested;
  try {
    requested = path.posix.normalize(decodeURIComponent(req.path)).replace(/^\/+/, '/');
  } catch {
    return res.sendStatus(400);
  }
  if (!publicPath.test(requested)) return res.sendStatus(404);
  next();
});
app.use(express.static(root, { extensions: ['html'] }));
app.use((error, req, res, next) => {
  // JSON mal formado o demasiado grande es culpa de la solicitud, no del servidor.
  if (error.status >= 400 && error.status < 500) return res.status(error.status).json({ message: 'Solicitud inválida.' });
  console.error('Unhandled error:', error.message);
  res.status(500).json({ error: 'Error interno.' });
});

app.listen(config.port, () => {
  console.log(`Grupo Eleva running on ${config.port}`);
});
