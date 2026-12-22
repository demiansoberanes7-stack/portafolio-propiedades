const grid = document.querySelector('#property-grid');
const status = document.querySelector('#properties-status');
const form = document.querySelector('#property-filters');
const prevButton = document.querySelector('#property-prev');
const nextButton = document.querySelector('#property-next');
const dots = document.querySelector('#property-dots');
let allProperties = [];
let carouselIndex = 0;

const money = property => property.precio == null ? 'Precio disponible bajo consulta' : new Intl.NumberFormat('es-MX', { style: 'currency', currency: property.moneda || 'MXN', maximumFractionDigits: 0 }).format(property.precio);
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' }[character]));
const imageFor = property => property.imagenes?.[0] || 'assets/hero.png';

function renderCards(properties) {
  carouselIndex = 0;
  if (!properties.length) { grid.innerHTML = '<p class="empty">No encontramos propiedades con esos filtros.</p>'; dots.innerHTML = ''; updateCarousel(); return; }
  grid.innerHTML = properties.map(property => `<article class="property-card"><img src="${escapeHtml(imageFor(property))}" alt="${escapeHtml(property.titulo)}" loading="lazy"><div class="property-card-content"><p class="eyebrow">${escapeHtml(property.estatus || property.operacion || 'Disponible')}</p><h2>${escapeHtml(property.titulo)}</h2><p>${escapeHtml(property.ubicacion)}</p><div class="property-meta">${[[property.recamaras, 'recámaras'], [property.banos, 'baños'], [property.construccion_m2, 'm²']].filter(([value]) => value != null).map(([value, label]) => `<span>${escapeHtml(value)} ${label}</span>`).join('')}</div><strong class="property-price">${money(property)}</strong><a href="${escapeHtml(property.whatsapp)}" target="_blank" rel="noopener noreferrer" data-item="${escapeHtml(property.id)}" class="detail-button">Hablar por WhatsApp</a></div></article>`).join('');
  dots.innerHTML = properties.map((_, index) => `<button class="property-dot${index === 0 ? ' is-active' : ''}" type="button" aria-label="Ir a propiedades ${index + 1}" data-slide="${index}"></button>`).join('');
  dots.querySelectorAll('[data-slide]').forEach(dot => dot.addEventListener('click', () => { carouselIndex = Number(dot.dataset.slide); updateCarousel(); }));
  updateCarousel();
}

function visibleSlides() { return window.innerWidth <= 600 ? 1 : window.innerWidth <= 900 ? 2 : 3; }
function updateCarousel() {
  const cards = [...grid.querySelectorAll('.property-card')];
  const maxIndex = Math.max(0, cards.length - visibleSlides());
  carouselIndex = Math.min(carouselIndex, maxIndex);
  const offset = cards[0] ? (cards[0].getBoundingClientRect().width + 18) * carouselIndex : 0;
  grid.style.transform = `translate3d(${-offset}px, 0, 0)`;
  prevButton.disabled = carouselIndex === 0;
  nextButton.disabled = carouselIndex >= maxIndex;
  dots.querySelectorAll('.property-dot').forEach((dot, index) => dot.classList.toggle('is-active', index === carouselIndex));
}

function fillFilters(properties) {
  for (const [name, values] of [['tipo', [...new Set(properties.map(item => item.tipo).filter(Boolean))]], ['operacion', [...new Set(properties.map(item => item.operacion).filter(Boolean))]]]) {
    const select = form.elements[name];
    values.forEach(value => select.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`));
  }
}

async function loadProperties(query = '') {
  status.textContent = 'Cargando propiedades...';
  try {
    const response = await fetch(`/api/propiedades${query}`);
    if (!response.ok) throw new Error('No se pudo cargar el inventario');
    const payload = await response.json();
    if (payload.meta?.source !== 'lumark') { showDoor(); return; }
    document.querySelector('#crm-catalog').hidden = false;
    allProperties = payload.data || [];
    if (!query) fillFilters(allProperties);
    // El CRM enlaza cada propiedad con `?slug=`: esa va primero.
    const slug = new URLSearchParams(window.location.search).get('slug');
    allProperties.sort((a, b) => (b.slug === slug) - (a.slug === slug));
    renderCards(allProperties);
    status.textContent = `${allProperties.length} propiedad${allProperties.length === 1 ? '' : 'es'} disponible${allProperties.length === 1 ? '' : 's'}.`;
  } catch (error) {
    // Sin CRM ni Door por API (la situación previa a conectar), queda el catálogo incrustado.
    if (!query) { showDoor(); return; }
    status.textContent = error.message;
    grid.innerHTML = '';
  }
}

function showDoor() {
  const frame = document.querySelector('#door-catalog iframe');
  frame.src = frame.dataset.src;
  document.querySelector('#door-catalog').hidden = false;
}

grid.addEventListener('click', event => {
  const link = event.target.closest('[data-item]');
  if (link) navigator.sendBeacon('/api/clics', new Blob([JSON.stringify({ id: link.dataset.item })], { type: 'application/json' }));
});
form.addEventListener('submit', event => { event.preventDefault(); const params = new URLSearchParams(new FormData(form)); loadProperties(`?${params}`); });
prevButton.addEventListener('click', () => { carouselIndex -= 1; updateCarousel(); });
nextButton.addEventListener('click', () => { carouselIndex += 1; updateCarousel(); });
window.addEventListener('resize', updateCarousel);
loadProperties();
