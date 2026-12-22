import { createHash, timingSafeEqual } from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';

const digest = value => createHash('sha256').update(value).digest();

function passwordFrom(req) {
  const [scheme, encoded] = (req.get('authorization') || '').split(' ');
  if (!/^basic$/i.test(scheme) || !encoded) return null;
  const decoded = Buffer.from(encoded, 'base64').toString('utf8');
  return decoded.slice(decoded.indexOf(':') + 1);
}

const loginLimit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 20,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode !== 401,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Demasiados intentos. Espera 15 minutos.' }
});

/**
 * Protege el panel de integración con ADMIN_PASSWORD (cualquier usuario).
 * Sin contraseña configurada el panel queda cerrado, no abierto.
 */
function checkPassword(req, res, next) {
  if (!config.adminPassword) {
    return res.status(503).json({ message: 'Panel deshabilitado: configura ADMIN_PASSWORD en el servidor.' });
  }
  const password = passwordFrom(req);
  if (password === null || !timingSafeEqual(digest(password), digest(config.adminPassword))) {
    res.set('WWW-Authenticate', 'Basic realm="Panel de integracion", charset="UTF-8"');
    return res.status(401).json({ message: 'Contraseña de administrador requerida.' });
  }
  // El navegador adjunta la contraseña solo: otro sitio no debe poder usarla.
  const site = req.get('sec-fetch-site');
  if (req.method !== 'GET' && site && site !== 'same-origin') {
    return res.status(403).json({ message: 'Solicitud de otro sitio rechazada.' });
  }
  res.set('Cache-Control', 'no-store');
  next();
}

export const requireAdmin = [loginLimit, checkPassword];
