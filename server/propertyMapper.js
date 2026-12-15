const first = (...values) => values.find(value => value !== undefined && value !== null && value !== '');
const text = value => value == null ? '' : String(value).trim();
const number = value => {
  if (typeof value === 'number') return value;
  const parsed = Number(String(value ?? '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
};
const array = value => Array.isArray(value) ? value : value ? [value] : [];

export function slugify(value) {
  return text(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'propiedad';
}

export function mapDoorProperty(raw) {
  // IMPORTANT: replace these candidate paths with Door's official response fields once documented.
  const location = raw.location || raw.address || {};
  const id = text(first(raw.id, raw.propertyId, raw.uuid, raw._id));
  const titulo = text(first(raw.title, raw.name, raw.titulo, 'Propiedad'));
  return {
    id,
    slug: slugify(`${titulo}-${id}`),
    titulo,
    precio: number(first(raw.price, raw.precio, raw.salePrice, raw.rentPrice)),
    moneda: text(first(raw.currency, raw.moneda, 'MXN')),
    operacion: text(first(raw.operation, raw.transactionType, raw.operacion)),
    tipo: text(first(raw.type, raw.propertyType, raw.tipo)),
    ubicacion: text(first(raw.city, location.city, raw.ubicacion)),
    direccion: text(first(raw.address, location.fullAddress, location.address, raw.direccion)),
    recamaras: number(first(raw.bedrooms, raw.recamaras)),
    banos: number(first(raw.bathrooms, raw.banos)),
    estacionamientos: number(first(raw.parkingSpaces, raw.garages, raw.estacionamientos)),
    terreno_m2: number(first(raw.landArea, raw.terrainM2, raw.terreno_m2)),
    construccion_m2: number(first(raw.builtArea, raw.constructionM2, raw.construccion_m2)),
    descripcion: text(first(raw.description, raw.descripcion)),
    imagenes: array(first(raw.images, raw.photos, raw.imagenes)).map(image => text(image?.url || image?.src || image)).filter(Boolean),
    estatus: text(first(raw.status, raw.availability, raw.estatus))
  };
}

export const mapDoorProperties = items => items.map(mapDoorProperty).filter(property => property.id);
