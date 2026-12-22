const slides = [...document.querySelectorAll('.hero-slide')];
const interestSlug = new URLSearchParams(window.location.search).get('propiedad');
window.addEventListener('load', () => { if (!interestSlug) window.scrollTo(0, 0); });
const esc = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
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
if (invGrid) {
  fetch('/api/inventario')
    .then(r => r.ok ? r.json() : null)
    .then(res => {
      if (!res || !Array.isArray(res.data)) return;
      if (!res.data.length) {
        invGrid.innerHTML = '<p>Pronto publicaremos nuevos desarrollos.</p>';
        return;
      }
      invGrid.innerHTML = res.data.map(item => `
        <article class="watsi-dev-card">
          <a href="${esc(item.url || 'propiedades.html')}">
            <div class="watsi-dev-media"><img src="${esc(item.imagen || 'assets/romano.jpg')}" alt="${esc(item.titulo || 'Desarrollo')}" loading="lazy"></div>
            <h3>${esc(item.titulo || 'Desarrollo')}</h3>
            <p>${esc(item.subtitulo)}</p>
            <span class="watsi-dev-link">Ver detalle ${arrowIcon}</span>
          </a>
        </article>
      `).join('');
    })
    .catch(() => {});
}

const menu = document.querySelector('.nav');
document.querySelector('.menu-toggle').addEventListener('click', (event) => { const open = menu.classList.toggle('open'); event.currentTarget.setAttribute('aria-expanded', open); });
menu.addEventListener('click', (e) => { if (e.target.closest('a')) menu.classList.remove('open'); });

const navSocialLinks = document.getElementById('nav-social-links');
if (navSocialLinks) {
  const renderNavRedes = (list) => {
    const active = (Array.isArray(list) ? list : []).filter(r => r && r.nombre && r.url && r.url.trim() !== '');
    if (!active.length) return;
    navSocialLinks.innerHTML = active
      .map(r => `<a href="${r.url.trim()}" target="_blank" rel="noreferrer">${r.nombre.trim()}</a>`)
      .join('');
  };

  fetch('/api/redes')
    .then(r => r.ok ? r.json() : null)
    .then(res => {
      if (res && Array.isArray(res.data)) {
        renderNavRedes(res.data);
        return;
      }
      throw new Error();
    })
    .catch(() => {
      try {
        const saved = localStorage.getItem('arveo_redes');
        if (saved) renderNavRedes(JSON.parse(saved));
      } catch {}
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

const teamGrid = document.getElementById('team-grid');
if (teamGrid) {
  fetch('/api/equipo')
    .then(r => r.ok ? r.json() : null)
    .then(res => {
      if (!res || !Array.isArray(res.data) || !res.data.length) return;
      teamGrid.innerHTML = res.data.map(m => {
        const initials = (m.nombre || 'GE').split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase();
        const avatar = m.foto ? `<img src="${esc(m.foto)}" alt="${esc(m.nombre)}">` : esc(initials);
        return `
          <article class="team-card">
            <div class="team-avatar">${avatar}</div>
            <h3>${esc(m.nombre)}</h3>
            <p class="team-role">${esc(m.rol)}</p>
            <a class="team-contact" href="mailto:${esc(m.correo)}">${esc(m.correo)}</a>
          </article>
        `;
      }).join('');
    })
    .catch(() => {});
}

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

document.querySelector('#contact-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const status = form.querySelector('.form-status');
  status.textContent = 'Enviando solicitud...';
  const payload = Object.fromEntries(new FormData(form).entries());
  try {
    const res = await fetch('/api/contacto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    status.textContent = data.message || 'Gracias. Tu solicitud ha sido enviada.';
    if (res.ok) {
      const propiedadId = form.elements.propiedadId.value;
      form.reset();
      form.elements.propiedadId.value = propiedadId;
    }
  } catch {
    status.textContent = 'No pudimos enviar tu solicitud. Revisa tu conexión e inténtalo de nuevo.';
  }
});

// Llega desde el detalle de una propiedad: el CRM asigna la solicitud a su instancia.
if (interestSlug) {
  fetch(`/api/propiedades/${encodeURIComponent(interestSlug)}`)
    .then(r => r.ok ? r.json() : null)
    .then(res => {
      if (!res?.data) return;
      document.getElementById('propiedad-id').value = res.data.id;
      const note = document.getElementById('contact-property');
      note.textContent = `Propiedad de interés: ${res.data.titulo}`;
      note.hidden = false;
      if (zoneInput && !zoneInput.value) zoneInput.value = res.data.ubicacion || '';
    })
    .catch(() => {})
    .finally(() => document.getElementById('contacto').scrollIntoView());
}

const servicesGrid = document.getElementById('services-grid');
if (servicesGrid) {
  const defaultServices = [
    {
      foto: 'assets/srv-meta.png',
      titulo: 'Campañas de Meta Business',
      descripcion: 'Segmentación estratégica y anuncios en Facebook e Instagram para generar prospectos calificados.',
      costo: 'Desde $4,500 MXN / mes',
      cta: 'Cotizar campaña ↗',
      whatsapp: 'https://wa.link/3eb1xh'
    },
    {
      foto: 'assets/srv-web.png',
      titulo: 'Desarrollo Web',
      descripcion: 'Sitios web, landing pages y portafolios inmobiliarios de alto impacto conectados a tu CRM.',
      costo: 'Desde $8,500 MXN',
      cta: 'Cotizar sitio web ↗',
      whatsapp: 'https://wa.link/3eb1xh'
    },
    {
      foto: 'assets/srv-content.png',
      titulo: 'Producción de Contenidos',
      descripcion: 'Fotografía, video vertical, recorridos y piezas creativas diseñadas para convertir.',
      costo: 'A medida',
      cta: 'Agendar producción ↗',
      whatsapp: 'https://wa.link/3eb1xh'
    }
  ];
  const renderServices = (items) => {
    servicesGrid.innerHTML = items.map(s => `
      <article class="service-card">
        <div class="service-media"><img src="${s.foto || 'assets/preventa.png'}" alt="${s.titulo || 'Servicio'}" loading="lazy"></div>
        <div class="service-body">
          <h3>${s.titulo || 'Servicio'}</h3>
          <p class="service-desc">${s.descripcion || ''}</p>
          <div class="service-footer">
            <span class="service-cost">${s.costo || ''}</span>
            <a class="service-cta" href="${s.whatsapp || 'https://wa.link/3eb1xh'}" target="_blank" rel="noreferrer">${(s.cta || 'Solicitar información').replace('↗', '').trim()} ${arrowIcon}</a>
          </div>
        </div>
      </article>
    `).join('');
  };
  renderServices(defaultServices);
  fetch('/api/servicios')
    .then(r => r.ok ? r.json() : null)
    .then(res => {
      if (res && Array.isArray(res.data) && res.data.length) renderServices(res.data);
    })
    .catch(() => {});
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
