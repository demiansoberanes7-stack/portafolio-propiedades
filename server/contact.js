import { dataPath, readJson, writeJson } from './store.js';

/** Datos de contacto que muestra el sitio. Se editan en el panel de integración. */
const file = dataPath('.contacto-config.json');

const defaults = {
  telefono: '+52 443 474 4586',
  correo: 'hola@grupo-eleva.mx',
  whatsapp: 'https://wa.link/3eb1xh',
  privacidad: 'https://www.grupo-eleva.mx/avisodeprivacidad'
};

export const readContact = async () => ({ ...defaults, ...(await readJson(file, {})) });

const digits = value => value.replace(/\D/g, '');

function httpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/** Acepta un número con código de país o un enlace de WhatsApp. */
function whatsappLink(value) {
  if (/^\+?[\d\s().-]+$/.test(value)) {
    const number = digits(value);
    return number.length >= 11 && number.length <= 15 ? `https://wa.me/${number}` : null;
  }
  const url = httpsUrl(value);
  return url && ['wa.link', 'wa.me', 'api.whatsapp.com'].includes(new URL(url).hostname) ? url : null;
}

/** Devuelve `{ contact }` ya guardado o `{ message }` con el campo por corregir. */
export async function saveContact(input) {
  const text = key => (typeof input?.[key] === 'string' ? input[key].trim() : '');
  const telefono = text('telefono');
  const correo = text('correo');
  const whatsapp = whatsappLink(text('whatsapp'));
  const privacidad = httpsUrl(text('privacidad'));
  if (!/^\+?[\d\s().-]{10,25}$/.test(telefono) || digits(telefono).length < 10) return { message: 'Escribe un teléfono de al menos 10 dígitos.' };
  if (correo.length > 255 || !/^[^\s@?&]+@[^\s@?&]+\.[^\s@?&]{2,}$/.test(correo)) return { message: 'Escribe un correo electrónico válido.' };
  if (!whatsapp) return { message: 'Escribe el WhatsApp con código de país (por ejemplo, 52 y diez dígitos) o un enlace de WhatsApp.' };
  if (!privacidad) return { message: 'Escribe la dirección completa del aviso de privacidad, con https://' };
  const contact = { telefono, correo, whatsapp, privacidad };
  await writeJson(file, contact);
  return { contact };
}
