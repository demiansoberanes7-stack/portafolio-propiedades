/**
 * Conexión de la página con el CRM. No lleva claves: el CRM reconoce al sitio por
 * su dirección y solo entrega lo publicado.
 */
const CRM_URL = 'https://lumarketing.digital';
const SITE_API = `${CRM_URL}/api/lumark-connect/v1/site`;

/**
 * Se usan hasta que el administrador guarde otros en el CRM (Ajustes › Monitoreo web ›
 * Contacto y redes) o en el panel de integración. Un servicio sin WhatsApp propio usa el general.
 */
const SITE_DEFAULTS = {
  contacto: {
    telefono: '+52 443 474 4586',
    correo: 'hola@grupo-eleva.mx',
    whatsapp: 'https://wa.link/3eb1xh',
    privacidad: 'https://www.grupo-eleva.mx/avisodeprivacidad'
  },
  redes: [
    { nombre: 'Instagram', url: 'https://www.instagram.com/grupoeleva.mx/' },
    { nombre: 'Facebook', url: 'https://www.facebook.com/gpoeleva' },
    { nombre: 'YouTube', url: '' },
    { nombre: 'Podcast', url: '' },
    { nombre: 'Google Business', url: '' }
  ],
  servicios: [
    {
      foto: 'assets/srv-meta.png',
      titulo: 'Campañas de Meta Business',
      descripcion: 'Segmentación estratégica y anuncios en Facebook e Instagram para generar prospectos calificados.',
      costo: 'Desde $4,500 MXN / mes',
      cta: 'Cotizar campaña ↗'
    },
    {
      foto: 'assets/srv-web.png',
      titulo: 'Desarrollo Web',
      descripcion: 'Sitios web, landing pages y portafolios inmobiliarios de alto impacto conectados a tu CRM.',
      costo: 'Desde $8,500 MXN',
      cta: 'Cotizar sitio web ↗'
    },
    {
      foto: 'assets/srv-content.png',
      titulo: 'Producción de Contenidos',
      descripcion: 'Fotografía, video vertical, recorridos y piezas creativas diseñadas para convertir.',
      costo: 'A medida',
      cta: 'Agendar producción ↗'
    }
  ]
};

const esc = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));

/** Solo http(s): un enlace `javascript:` capturado en el CRM no llega a la página. */
function safeUrl(value, fallback = '') {
  if (!value) return fallback;
  try {
    return ['https:', 'http:'].includes(new URL(value, document.baseURI).protocol) ? value : fallback;
  } catch {
    return fallback;
  }
}

/** Lo guardado reemplaza cada sección; en contacto, dato por dato. */
function withDefaults(settings) {
  return { ...SITE_DEFAULTS, ...settings, contacto: { ...SITE_DEFAULTS.contacto, ...settings?.contacto } };
}

/**
 * `estado`: "conectado", "pausado" (lo apagó el administrador) o "sin-conexion"
 * (el CRM no respondió o todavía no tiene registrado este sitio).
 */
async function loadSite() {
  const site = { estado: 'sin-conexion', items: [], ...SITE_DEFAULTS };
  try {
    const response = await fetch(SITE_API, { signal: AbortSignal.timeout(15000) });
    const body = await response.json();
    if (body?.error?.code === 'channel_inactive') return { ...site, estado: 'pausado' };
    if (!response.ok || !Array.isArray(body?.instances)) return site;
    const settings = withDefaults(body.settings);
    return {
      ...settings,
      estado: 'conectado',
      items: body.instances.flatMap(instance => instance.properties.map(item => toCard(item, instance, body.whatsapp, settings.contacto)))
    };
  } catch {
    return site;
  }
}

function toCard(item, instance, whatsapp, contacto) {
  const message = `Hola, me interesa ${item.title} de ${instance.name}.`;
  return {
    id: item.id,
    slug: item.slug,
    titulo: item.title,
    subtitulo: item.subtitle || item.ubicacion || instance.name,
    ubicacion: item.ubicacion,
    precio: item.precio,
    moneda: item.moneda,
    operacion: item.operacion,
    tipo: item.tipo || (item.clase === 'producto' ? 'Producto' : ''),
    estatus: item.operacion || item.estado,
    recamaras: item.recamaras,
    banos: item.banos,
    construccion_m2: item.construccion_m2,
    imagen: safeUrl(item.image, 'assets/hero.png'),
    // El número elegido en el CRM; si es un enlace corto o no hay, el WhatsApp general del sitio.
    whatsapp: whatsapp ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(message)}` : safeUrl(contacto.whatsapp)
  };
}

/** Cuenta el toque de una tarjeta. `keepalive` sobrevive a que se abra WhatsApp. */
function countClicks(container) {
  container.addEventListener('click', event => {
    const link = event.target.closest('[data-item]');
    if (link) fetch(`${SITE_API}/clicks`, { method: 'POST', body: link.dataset.item, keepalive: true }).catch(() => {});
  });
}
