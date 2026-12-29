const sitePromise = loadSite();
const slides = [...document.querySelectorAll('.hero-slide')];
window.addEventListener('load', () => window.scrollTo(0, 0));
const dots = document.querySelector('.hero-dots');
if (slides.length && dots) {
  let current = 0;
  slides.forEach((_, index) => { const dot = document.createElement('i'); if (!index) dot.classList.add('active'); dots.append(dot); });
  const setSlide = (index) => { current = (index + slides.length) % slides.length; slides.forEach((slide, i) => slide.classList.toggle('active', i === current)); [...dots.children].forEach((dot, i) => dot.classList.toggle('active', i === current)); };
  document.querySelector('.hero-next')?.addEventListener('click', () => setSlide(current + 1));
  document.querySelector('.hero-prev')?.addEventListener('click', () => setSlide(current - 1));
  setInterval(() => setSlide(current + 1), 5000);
}

const watsiTabs = [...document.querySelectorAll('.watsi-tab')];
if (watsiTabs.length) {
  const topLine = document.querySelector('.watsi-line-top');
  const bottomLine = document.querySelector('.watsi-line-bottom');
  const lead = document.querySelector('.watsi-lead');
  const cta = document.querySelector('.watsi-cta-dark');
  const modes = {
    comprar: {
      top: 'ELEVA TU',
      bottom: 'PATRIMONIO',
      lead: 'Invierte en preventa etapa 0 y maximiza tu plusvalía.',
      ctaText: 'Ver propiedades ↗',
      ctaHref: '#proyectos'
    },
    desarrollos: {
      top: 'SOLUCIONES',
      bottom: 'DIGITALES',
      lead: 'Proyectos residenciales con ubicación estratégica y alta demanda.',
      ctaText: 'Explorar catálogo ↗',
      ctaHref: 'propiedades.html'
    }
  };
  watsiTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const mode = modes[tab.dataset.mode];
      if (!mode) return;
      watsiTabs.forEach(t => {
        const active = t === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', String(active));
      });
      if (topLine) topLine.textContent = mode.top;
      if (bottomLine) bottomLine.textContent = mode.bottom;
      if (lead) lead.textContent = mode.lead;
      if (cta) {
        cta.innerHTML = mode.ctaText.replace('↗', '<span>↗</span>');
        cta.setAttribute('href', mode.ctaHref);
      }
      const invSection = document.getElementById('inventario');
      const teamSection = document.getElementById('nosotros');
      const srvSection = document.getElementById('servicios');
      const heroImg = document.querySelector('.watsi-hero-img');
      const isDesarrollos = tab.dataset.mode === 'desarrollos';
      if (invSection) invSection.classList.toggle('is-hidden', isDesarrollos);
      if (teamSection) teamSection.classList.toggle('is-hidden', isDesarrollos);
      if (srvSection) srvSection.classList.toggle('is-hidden', !isDesarrollos);
      if (heroImg) heroImg.src = isDesarrollos ? 'assets/zorrito.jpg' : 'assets/hero-person.png';
      document.body.classList.toggle('theme-dark', isDesarrollos);

      // Switch contact form between Propiedades and Servicios (Asesorías gratuitas)
      const propFields = document.querySelector('.property-only-fields');
      const srvFields = document.querySelector('.service-only-fields');
      const tipoFormInput = document.getElementById('tipo-formulario');
      const contactEyebrow = document.getElementById('contact-eyebrow');
      const contactTitle = document.getElementById('contact-title');
      const contactNote = document.getElementById('contact-note');
      const contactBtnText = document.getElementById('contact-submit-text');

      if (tipoFormInput) tipoFormInput.value = isDesarrollos ? 'servicios' : 'propiedades';
      if (propFields && srvFields) {
        propFields.classList.toggle('is-hidden', isDesarrollos);
        srvFields.classList.toggle('is-hidden', !isDesarrollos);
        propFields.querySelectorAll('input, select').forEach(el => {
          el.disabled = isDesarrollos;
          if (!isDesarrollos) el.setAttribute('required', '');
          else el.removeAttribute('required');
        });
        srvFields.querySelectorAll('input, select, textarea').forEach(el => {
          el.disabled = !isDesarrollos;
          if (isDesarrollos) el.setAttribute('required', '');
          else el.removeAttribute('required');
        });
      }
      if (contactEyebrow) contactEyebrow.textContent = isDesarrollos ? 'ASESORÍA GRATUITA' : 'HABLEMOS';
      if (contactTitle) contactTitle.innerHTML = isDesarrollos ? 'Agenda tu<br>asesoría gratuita.' : 'El siguiente paso<br>comienza aquí.';
      if (contactNote) contactNote.textContent = isDesarrollos
        ? 'Cuéntanos qué tema quieres aprender o resolver. Te conectamos con un especialista sin costo para guiarte paso a paso.'
        : 'Cuéntanos qué tipo de crédito, presupuesto y zona buscas. Tu solicitud se registra directo en nuestro CRM para asignarte un asesor.';
      if (contactBtnText) contactBtnText.textContent = isDesarrollos ? 'Solicitar asesoría gratuita' : 'Enviar solicitud';
    });
  });
}

const arrowIcon = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/></svg>';
const invGrid = document.getElementById('watsi-inventory-grid');
sitePromise.then(({ contacto }) => {
  const { telefono, correo, whatsapp, privacidad } = contacto;
  const href = { telefono: `tel:${telefono.replace(/[^\d+]/g, '')}`, correo: `mailto:${correo}`, whatsapp: safeUrl(whatsapp), privacidad: safeUrl(privacidad) };
  document.querySelectorAll('[data-contact]').forEach(link => {
    const field = link.dataset.contact;
    link.href = href[field];
    // Los otros dos enlaces llevan un ícono o su propio texto.
    if (field === 'telefono' || field === 'correo') link.textContent = contacto[field];
  });
});

const INVENTORY_PAGE = 9;
if (invGrid) {
  countClicks(invGrid);
  sitePromise.then(({ estado, items, contacto }) => {
    if (!items.length) {
      invGrid.innerHTML = estado === 'sin-conexion'
        ? `<p>No pudimos cargar las propiedades. <a href="${esc(safeUrl(contacto.whatsapp))}" target="_blank" rel="noopener noreferrer">Escríbenos por WhatsApp</a> y te las compartimos.</p>`
        : '<p>Pronto publicaremos nuevos desarrollos.</p>';
      return;
    }
    const card = item => `
      <article class="watsi-dev-card">
        <a href="${esc(item.whatsapp)}" target="_blank" rel="noopener noreferrer" data-item="${esc(item.id)}">
          <div class="watsi-dev-media"><img src="${esc(item.imagen)}" alt="${esc(item.titulo)}" loading="lazy"></div>
          <h3>${esc(item.titulo)}</h3>
          <p>${esc(item.subtitulo)}</p>
          <span class="watsi-dev-link">Hablar por WhatsApp ${arrowIcon}</span>
        </a>
      </article>`;
    invGrid.innerHTML = items.slice(0, INVENTORY_PAGE).map(card).join('');
    let shown = INVENTORY_PAGE;
    if (items.length > shown) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'watsi-more';
      more.textContent = 'Ver más';
      more.addEventListener('click', () => {
        invGrid.insertAdjacentHTML('beforeend', items.slice(shown, shown + INVENTORY_PAGE).map(card).join(''));
        shown += INVENTORY_PAGE;
        if (shown >= items.length) more.remove();
      });
      invGrid.after(more);
    }
  });
}

const menu = document.querySelector('.nav');
document.querySelector('.menu-toggle').addEventListener('click', (event) => { const open = menu.classList.toggle('open'); event.currentTarget.setAttribute('aria-expanded', open); });
menu.addEventListener('click', (e) => { if (e.target.closest('a')) menu.classList.remove('open'); });

// Menú y pie de página muestran las mismas redes. En el pie, las conocidas conservan su ícono.
const navSocialLinks = document.getElementById('nav-social-links');
const footerSocialLinks = document.getElementById('footer-social-links');
if (navSocialLinks || footerSocialLinks) {
  const icons = new Map([...(footerSocialLinks?.querySelectorAll('a') ?? [])]
    .map(link => [link.textContent.trim().toLowerCase(), link.querySelector('svg')?.outerHTML ?? '']));
  sitePromise.then(({ redes }) => {
    const links = redes.filter(red => red.nombre && safeUrl(red.url));
    if (navSocialLinks) {
      navSocialLinks.innerHTML = links
        .map(red => `<a href="${esc(red.url)}" target="_blank" rel="noreferrer">${esc(red.nombre)}</a>`).join('');
    }
    if (footerSocialLinks) {
      footerSocialLinks.innerHTML = links
        .map(red => `<a class="footer-social" href="${esc(red.url)}" target="_blank" rel="noreferrer">${icons.get(red.nombre.trim().toLowerCase()) ?? ''} ${esc(red.nombre)}</a>`).join('');
      footerSocialLinks.parentElement.hidden = !links.length;
    }
  });
}

const galleryImages = [...document.querySelectorAll('.gallery-item img')].map(image => image.src);
let galleryIndex = 0;
const lightbox = document.querySelector('.lightbox');
const lightboxImage = lightbox.querySelector('img');
const showLightbox = index => { galleryIndex = (index + galleryImages.length) % galleryImages.length; lightboxImage.src = galleryImages[galleryIndex]; lightbox.classList.add('open'); lightbox.setAttribute('aria-hidden', 'false'); };
document.querySelectorAll('.gallery-item').forEach(item => item.addEventListener('click', () => showLightbox(Number(item.dataset.index))));
document.querySelector('.lightbox-close').addEventListener('click', () => { lightbox.classList.remove('open'); lightbox.setAttribute('aria-hidden', 'true'); });
document.querySelector('.lightbox-prev').addEventListener('click', () => showLightbox(galleryIndex - 1));
document.querySelector('.lightbox-next').addEventListener('click', () => showLightbox(galleryIndex + 1));
const galleryTrack = document.querySelector('.gallery-track');
const moveGallery = direction => galleryTrack.scrollBy({ left: direction * (galleryTrack.querySelector('.gallery-item').getBoundingClientRect().width + 40), behavior: 'smooth' });
document.querySelector('#gallery-prev').addEventListener('click', () => moveGallery(-1));
document.querySelector('#gallery-next').addEventListener('click', () => moveGallery(1));
document.addEventListener('keydown', event => { if (event.key === 'Escape') lightbox.querySelector('.lightbox-close').click(); if (lightbox.classList.contains('open') && event.key === 'ArrowRight') showLightbox(galleryIndex + 1); if (lightbox.classList.contains('open') && event.key === 'ArrowLeft') showLightbox(galleryIndex - 1); });

const mapToggleBtn = document.getElementById('map-toggle-btn');
const zoneDrawer = document.getElementById('zone-map-drawer');
const zoneInput = document.getElementById('zona-interes');
const zoneFrame = document.getElementById('zone-map-frame');
if (mapToggleBtn && zoneDrawer) {
  mapToggleBtn.addEventListener('click', () => {
    const isHidden = zoneDrawer.hasAttribute('hidden');
    if (isHidden) {
      zoneDrawer.removeAttribute('hidden');
      mapToggleBtn.textContent = 'Ocultar mapa ▴';
      mapToggleBtn.setAttribute('aria-expanded', 'true');
    } else {
      zoneDrawer.setAttribute('hidden', '');
      mapToggleBtn.textContent = 'Ver mapa desplegable de zonas ▾';
      mapToggleBtn.setAttribute('aria-expanded', 'false');
    }
  });
  zoneDrawer.querySelectorAll('.zone-chips button').forEach(btn => {
    btn.addEventListener('click', () => {
      if (zoneInput) zoneInput.value = btn.dataset.zone || '';
      if (zoneFrame && btn.dataset.bbox) {
        zoneFrame.src = `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(btn.dataset.bbox)}&layer=mapnik`;
      }
    });
  });
}

const contactForm = document.querySelector('#contact-form');
let requestId = null;
// Reintentar el mismo envío no duplica al cliente; corregir un dato es otro envío.
contactForm.addEventListener('input', () => { requestId = null; });
contactForm.addEventListener('submit', async event => {
  event.preventDefault();
  const status = contactForm.querySelector('.form-status');
  const button = contactForm.querySelector('[type=submit]');
  const form = Object.fromEntries(new FormData(contactForm).entries());
  const isServicios = form.tipoFormulario === 'servicios';
  requestId ??= crypto.randomUUID();
  const lead = {
    name: form.nombre,
    phone: form.telefono,
    email: form.correo || '',
    sitio_web: form.sitio_web,
    requestId,
    ...(isServicios
      ? { leadType: 'asesoria_gratuita', notes: form.detalleAsesoria, source: 'landing-asesoria-gratuita' }
      : { leadType: 'propiedad', creditType: form.tipoCredito, budget: form.presupuesto, zoneOfInterest: form.zonaInteres, source: 'landing-grupo-eleva' })
  };
  status.textContent = 'Enviando solicitud...';
  button.disabled = true;
  let message = '';
  try {
    const response = await fetch(`${SITE_API}/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lead),
      signal: AbortSignal.timeout(20000)
    });
    if (response.ok) {
      contactForm.reset();
      requestId = null;
      message = 'Gracias. Recibimos tu solicitud y un asesor te contactará.';
    } else if (response.status === 422) {
      message = (await response.json()).error?.message;
    }
  } catch { /* Sin respuesta del CRM: se ofrece WhatsApp. */ }
  button.disabled = false;
  if (message) {
    status.textContent = message;
    return;
  }
  const { contacto } = await sitePromise;
  status.innerHTML = `No pudimos enviar tu solicitud. Inténtalo de nuevo o <a href="${esc(safeUrl(contacto.whatsapp))}" target="_blank" rel="noopener noreferrer">escríbenos por WhatsApp</a>.`;
});

const servicesGrid = document.getElementById('services-grid');
if (servicesGrid) {
  sitePromise.then(({ servicios, contacto }) => {
    servicesGrid.innerHTML = servicios.map(s => `
      <article class="service-card">
        <div class="service-media"><img src="${esc(safeUrl(s.foto, 'assets/preventa.png'))}" alt="${esc(s.titulo)}" loading="lazy"></div>
        <div class="service-body">
          <h3>${esc(s.titulo)}</h3>
          <p class="service-desc">${esc(s.descripcion)}</p>
          <div class="service-footer">
            <span class="service-cost">${esc(s.costo)}</span>
            <a class="service-cta" href="${esc(safeUrl(s.whatsapp, safeUrl(contacto.whatsapp)))}" target="_blank" rel="noreferrer">${esc((s.cta || 'Solicitar información').replace('↗', '').trim())} ${arrowIcon}</a>
          </div>
        </div>
      </article>`).join('');
  });
}

const setupScrollReveal = () => {
  const targets = document.querySelectorAll(
    '.watsi-bottom-left, .watsi-bottom-right, .watsi-trust-bar, .watsi-inventory-head, .watsi-dev-card, .team-head, .team-card, .services-section .team-head, .service-card, .contact-grid > div, #contact-form, .footer-grid > div'
  );
  if (!targets.length) return;

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12, rootMargin: '0px 0px -30px 0px' }
  );

  targets.forEach((el, idx) => {
    el.classList.add('reveal');
    el.style.transitionDelay = `${(idx % 4) * 70}ms`;
    observer.observe(el);
  });
};

setupScrollReveal();
