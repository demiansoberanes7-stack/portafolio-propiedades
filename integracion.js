const esc = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));

const badge = document.getElementById('conn-badge');
const statusMsg = document.getElementById('status-msg');
const configMsg = document.getElementById('config-msg');
const metaCrm = document.getElementById('meta-crm');
const metaHash = document.getElementById('meta-hash');
const metaInstances = document.getElementById('meta-instances');
const metaTotal = document.getElementById('meta-total');
const metaSync = document.getElementById('meta-sync');
const instancesList = document.getElementById('instances-list');
const crmUrlConfig = document.getElementById('crmUrlConfig');

function renderLeads(leads) {
  document.getElementById('leads-pending').textContent = leads?.pending ?? 0;
  const list = document.getElementById('leads-rejected');
  list.innerHTML = (leads?.rejected || []).map(lead => `
    <div style="border:1px solid #fecaca;border-radius:12px;padding:14px;background:#fef2f2;font-size:14px">
      <strong>${esc(lead.name)}</strong> · ${esc(lead.phone)} ${esc(lead.email)}
      <p class="sub" style="margin:6px 0">El CRM no la aceptó: ${esc(lead.lastError)}. Regístrala a mano y luego descártala.</p>
      <button type="button" class="btn-danger" data-discard="${esc(lead.requestId)}">Descartar</button>
    </div>`).join('');
  list.querySelectorAll('[data-discard]').forEach(button => button.addEventListener('click', async () => {
    if (!window.confirm('¿Descartar esta solicitud? Sus datos se borrarán.')) return;
    await fetch(`/api/integracion/leads/${encodeURIComponent(button.dataset.discard)}`, { method: 'DELETE' });
    loadStatus();
  }));
}

const selectionList = document.getElementById('selection-list');
const selectionStatus = document.getElementById('selection-status');

function renderSelection(instances) {
  const open = new Set([...selectionList.querySelectorAll('details[open]')].map(item => item.dataset.org));
  selectionList.innerHTML = instances.map(instance => {
    const shown = instance.properties.filter(item => item.included).length;
    return `
    <div data-org="${esc(instance.id)}" style="border:1px solid #e2e8f0;border-radius:12px;padding:14px;background:#f8fafc">
      <label class="switch"><input type="checkbox" ${instance.included ? 'checked' : ''}><span><strong>${esc(instance.name)}</strong></span><small>${shown} de ${instance.properties.length} en la web</small></label>
      ${instance.properties.length ? `<details data-org="${esc(instance.id)}" ${open.has(instance.id) ? 'open' : ''} style="margin-top:10px">
        <summary style="cursor:pointer;font-size:13px;color:#64748b">Ver inventario</summary>
        <div style="display:grid;gap:10px;margin:12px 0 0 28px">${instance.properties.map(item => `
          <label class="switch"><input type="checkbox" data-product="${esc(item.id)}" ${item.included ? 'checked' : ''}><span>${esc(item.name)}${item.tipo === 'producto' ? ' <small>(producto)</small>' : ''}</span><small>${Number(item.clicks) || 0} toques</small></label>`).join('')}
        </div>
      </details>` : ''}
    </div>`;
  }).join('') || '<p class="sub">Conecta el canal para elegir qué se muestra.</p>';
}

async function requestSelection(change) {
  try {
    const res = await fetch('/api/integracion/seleccion', change ? {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(change)
    } : {});
    const data = await res.json();
    selectionStatus.textContent = data.message || '';
    if (res.ok) renderSelection(data.instances);
    return res.ok;
  } catch {
    selectionStatus.textContent = 'No se pudo consultar la selección.';
    return false;
  }
}

selectionList.addEventListener('change', async event => {
  const input = event.target;
  const boxes = selectionList.querySelectorAll('input');
  boxes.forEach(box => { box.disabled = true; });
  selectionStatus.textContent = 'Guardando...';
  const saved = await requestSelection({
    organizationId: input.closest('div[data-org]').dataset.org,
    ...(input.dataset.product ? { productId: input.dataset.product } : {}),
    included: input.checked
  });
  if (saved) return;
  // No se guardó: el interruptor regresa a lo que el CRM sí tiene.
  input.checked = !input.checked;
  boxes.forEach(box => { box.disabled = false; });
});

async function loadStatus() {
  try {
    const res = await fetch('/api/integracion');
    const data = await res.json();
    badge.textContent = data.suspended ? 'Pausado por el CRM' : data.connected ? 'Conectado' : 'Desconectado';
    badge.classList.toggle('ok', Boolean(data.connected && !data.suspended));
    document.getElementById('meta-error').textContent = data.lastError || '';
    renderLeads(data.leads);
    document.getElementById('whatsapp-note').textContent = !data.connected ? ''
      : data.whatsapp ? `Los toques abren el WhatsApp +${data.whatsapp}, el de la instancia principal.`
      : 'El CRM no informó un WhatsApp conectado en la instancia principal: los toques abren el enlace general del sitio, sin mensaje escrito.';
    if (data.connected && !data.suspended) requestSelection();
    else renderSelection([]);
    metaCrm.textContent = data.crmUrl || '—';
    metaHash.textContent = data.maskedHash || '—';
    metaInstances.textContent = data.totalInstances ?? 0;
    metaTotal.textContent = data.totalItems ?? 0;
    metaSync.textContent = data.lastSync ? new Date(data.lastSync).toLocaleString('es-MX') : '—';
    if (data.crmUrl && !crmUrlConfig.value) crmUrlConfig.value = data.crmUrl;

    const insts = Array.isArray(data.instances) ? data.instances : [];
    instancesList.innerHTML = insts.map(i =>
      `<span class="instance-chip">${esc(i.name || i.id)}: ${Number(i.total) || 0} prop.</span>`
    ).join('');
  } catch {
    statusMsg.textContent = 'No se pudo consultar el estado de la integración.';
  }
}

document.getElementById('integracion-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  statusMsg.textContent = 'Validando clave, contraseña y sincronizando instancias...';
  const payload = {
    channelKey: document.getElementById('channelKey').value.trim(),
    channelPassword: document.getElementById('channelPassword').value.trim(),
    crmUrl: crmUrlConfig.value.trim()
  };
  const res = await fetch('/api/integracion/connect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  statusMsg.textContent = data.message || (res.ok ? 'Canal vinculado.' : 'Error al conectar.');
  loadStatus();
});

document.getElementById('config-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  configMsg.textContent = 'Guardando URL del CRM...';
  const res = await fetch('/api/integracion/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ crmUrl: crmUrlConfig.value.trim() })
  });
  const data = await res.json();
  configMsg.textContent = data.message || 'Configuración guardada.';
  loadStatus();
});

document.getElementById('sync-btn').addEventListener('click', async () => {
  statusMsg.textContent = 'Sincronizando inventario de todas las instancias...';
  const res = await fetch('/api/integracion/sync', { method: 'POST' });
  const data = await res.json();
  statusMsg.textContent = data.message || 'Sincronización completada.';
  loadStatus();
});

document.getElementById('disconnect-btn').addEventListener('click', async () => {
  const res = await fetch('/api/integracion/disconnect', { method: 'POST' });
  const data = await res.json();
  statusMsg.textContent = data.message || 'Canal desconectado.';
  loadStatus();
});

loadStatus();

const srvList = document.getElementById('srv-list');
const srvStatus = document.getElementById('srv-status');
let servicios = [];

function renderServicios() {
  srvList.innerHTML = servicios.map((s, idx) => `
    <div style="border:1px solid #e2e8f0;border-radius:12px;padding:16px;background:#f8fafc">
      <div class="row">
        <div><label>Título</label><input data-idx="${idx}" data-key="titulo" value="${esc(s.titulo)}" placeholder="Ej. Comercialización"></div>
        <div><label>Costo</label><input data-idx="${idx}" data-key="costo" value="${esc(s.costo)}" placeholder="Ej. Desde $4,500 MXN"></div>
      </div>
      <label>Descripción</label>
      <textarea data-idx="${idx}" data-key="descripcion" rows="2" placeholder="Describe el servicio...">${esc(s.descripcion)}</textarea>
      <div class="row">
        <div><label>Fotografía (URL o ruta)</label><input data-idx="${idx}" data-key="foto" value="${esc(s.foto)}" placeholder="assets/preventa.png"></div>
        <div><label>Texto del CTA</label><input data-idx="${idx}" data-key="cta" value="${esc(s.cta)}" placeholder="Cotizar servicio ↗"></div>
      </div>
      <div class="row" style="align-items:end">
        <div><label>Vínculo de WhatsApp</label><input data-idx="${idx}" data-key="whatsapp" value="${esc(s.whatsapp)}" placeholder="https://wa.link/3eb1xh"></div>
        <div style="margin-bottom:16px"><button type="button" class="btn-danger" data-remove-srv="${idx}">Eliminar</button></div>
      </div>
    </div>
  `).join('');

  srvList.querySelectorAll('[data-remove-srv]').forEach(el => el.addEventListener('click', () => removeSrv(Number(el.dataset.removeSrv))));
  srvList.querySelectorAll('input, textarea').forEach(el => {
    el.addEventListener('input', () => {
      servicios[Number(el.dataset.idx)][el.dataset.key] = el.value;
    });
  });
}

const removeSrv = (idx) => {
  servicios.splice(idx, 1);
  renderServicios();
};

document.getElementById('add-srv-btn').addEventListener('click', () => {
  servicios.push({ id: `srv-${Date.now()}`, foto: 'assets/preventa.png', titulo: '', descripcion: '', costo: '', cta: 'Solicitar información ↗', whatsapp: 'https://wa.link/3eb1xh' });
  renderServicios();
});

document.getElementById('save-srv-btn').addEventListener('click', async () => {
  srvStatus.textContent = 'Guardando catálogo...';
  const res = await fetch('/api/servicios', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ servicios })
  });
  const data = await res.json();
  srvStatus.textContent = data.message || 'Catálogo guardado.';
});

fetch('/api/servicios').then(r => r.json()).then(d => { servicios = d.data || []; renderServicios(); }).catch(() => {});

// Redes Sociales
const redesList = document.getElementById('redes-list');
const redesStatus = document.getElementById('redes-status');
const defaultRedes = [
  { id: 'red-1', nombre: 'Instagram', url: 'https://www.instagram.com/grupoeleva.mx/' },
  { id: 'red-2', nombre: 'Facebook', url: 'https://www.facebook.com/gpoeleva' },
  { id: 'red-3', nombre: 'YouTube', url: '' },
  { id: 'red-4', nombre: 'Podcast', url: '' },
  { id: 'red-5', nombre: 'Google Business', url: '' }
];
let redes = [];

function renderRedes() {
  redesList.innerHTML = redes.map((r, idx) => `
    <div style="border:1px solid #e2e8f0;border-radius:12px;padding:14px;background:#f8fafc;display:grid;grid-template-columns:1fr 1.6fr auto;gap:12px;align-items:end">
      <div>
        <label>Nombre de la red</label>
        <input style="margin-bottom:0" data-ridx="${idx}" data-rkey="nombre" value="${esc(r.nombre)}" placeholder="Ej. Podcast, Instagram, YouTube...">
      </div>
      <div>
        <label>URL (si está vacía se oculta)</label>
        <input style="margin-bottom:0" data-ridx="${idx}" data-rkey="url" type="url" value="${esc(r.url)}" placeholder="https://...">
      </div>
      <button type="button" class="btn-danger" data-remove-red="${idx}">Eliminar</button>
    </div>
  `).join('');

  redesList.querySelectorAll('[data-remove-red]').forEach(el => el.addEventListener('click', () => removeRed(Number(el.dataset.removeRed))));
  redesList.querySelectorAll('input').forEach(el => {
    el.addEventListener('input', () => {
      redes[Number(el.dataset.ridx)][el.dataset.rkey] = el.value;
    });
  });
}

const removeRed = (idx) => {
  redes.splice(idx, 1);
  renderRedes();
};

document.getElementById('add-red-btn').addEventListener('click', () => {
  redes.push({ id: `red-${Date.now()}`, nombre: '', url: '' });
  renderRedes();
});

document.getElementById('save-redes-btn').addEventListener('click', async () => {
  redesStatus.textContent = 'Guardando redes sociales...';
  localStorage.setItem('arveo_redes', JSON.stringify(redes));
  try {
    const res = await fetch('/api/redes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ redes })
    });
    const data = await res.json();
    redesStatus.textContent = data.message || 'Redes guardadas.';
  } catch {
    redesStatus.textContent = 'Redes guardadas localmente (servidor no disponible).';
  }
});

(async () => {
  try {
    const res = await fetch('/api/redes');
    if (res.ok) {
      const d = await res.json();
      redes = Array.isArray(d.data) ? d.data : defaultRedes;
    } else {
      throw new Error();
    }
  } catch {
    const saved = localStorage.getItem('arveo_redes');
    redes = saved ? JSON.parse(saved) : defaultRedes;
  }
  renderRedes();
})();

const contactForm = document.getElementById('contact-config');
const contactStatus = document.getElementById('contact-status');
const fillContact = data => Object.entries(data).forEach(([key, value]) => {
  if (contactForm.elements[key]) contactForm.elements[key].value = value;
});

contactForm.addEventListener('submit', async event => {
  event.preventDefault();
  contactStatus.textContent = 'Guardando...';
  try {
    const res = await fetch('/api/datos-contacto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(new FormData(contactForm)))
    });
    const data = await res.json();
    contactStatus.textContent = data.message;
    if (res.ok) fillContact(data.data);
  } catch {
    contactStatus.textContent = 'No se pudieron guardar los datos de contacto.';
  }
});

fetch('/api/datos-contacto')
  .then(res => res.json())
  .then(res => fillContact(res.data))
  .catch(() => { contactStatus.textContent = 'No se pudieron consultar los datos de contacto.'; });
