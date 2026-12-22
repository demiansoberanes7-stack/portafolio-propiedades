const badge = document.getElementById('conn-badge');
const statusMsg = document.getElementById('status-msg');
const loginForm = document.getElementById('login');

// Solo en esta pestaña: la clave y la contraseña nunca forman parte de la página.
const SESSION = 'lumark-panel';
let credentials = JSON.parse(sessionStorage.getItem(SESSION) || 'null');

/** Pide o cambia lo que guarda el CRM. Lanza un error con el mensaje para el administrador. */
async function panelRequest(change) {
  let response;
  try {
    response = await fetch(`${SITE_API}/admin`, {
      method: change ? 'PUT' : 'GET',
      headers: {
        'x-channel-key': credentials.key,
        'x-channel-password': credentials.password,
        ...(change ? { 'Content-Type': 'application/json' } : {})
      },
      body: change && JSON.stringify(change),
      signal: AbortSignal.timeout(20000)
    });
  } catch {
    // El navegador no distingue un CRM caído de un sitio que el CRM no reconoce.
    throw new Error(`No se pudo conectar con el CRM (${CRM_URL}). Revisa que esté en línea y que la conexión se haya creado con la dirección de este sitio: ${new URL('.', location.href).href}`);
  }
  const body = await response.json().catch(() => null);
  if (response.ok) return body;
  if (response.status === 401) logout();
  const messages = {
    invalid_credentials: 'La clave o la contraseña no es correcta.',
    channel_inactive: 'La conexión está pausada o revocada en el CRM. La web no muestra propiedades hasta que se reactive.'
  };
  throw new Error(messages[body?.error?.code] || body?.error?.message || 'El CRM no pudo completar la operación.');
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
  }).join('') || '<p class="sub">El CRM todavía no tiene instancias con inventario.</p>';
}

function renderPanel(data) {
  badge.textContent = 'Conectado';
  badge.classList.add('ok');
  loginForm.hidden = true;
  document.getElementById('connection').hidden = false;
  document.getElementById('panel').hidden = false;
  document.getElementById('meta-name').textContent = data.name;
  document.getElementById('meta-key').textContent = `${data.keyPrefix}…`;
  document.getElementById('meta-instances').textContent = data.instances.length;
  document.getElementById('meta-total').textContent = data.instances.flatMap(instance => instance.properties).filter(item => item.included).length;
  document.getElementById('whatsapp-note').textContent = data.whatsapp
    ? `Los toques en las propiedades abren el WhatsApp +${data.whatsapp}, el de la instancia principal.`
    : 'La instancia principal no tiene un WhatsApp conectado en el CRM: los toques abren el WhatsApp general de esta página, sin mensaje escrito.';
  renderSelection(data.instances);
}

/** Llena los formularios solo al entrar: guardar una sección no borra lo escrito en otra. */
function fillForms(settings) {
  const current = { ...SITE_DEFAULTS, ...settings };
  Object.entries(current.contacto).forEach(([key, value]) => { contactForm.elements[key].value = value; });
  redes = current.redes.map(red => ({ ...red }));
  servicios = current.servicios.map(servicio => ({ ...servicio }));
  renderRedes();
  renderServicios();
}

async function enter() {
  statusMsg.textContent = 'Consultando el CRM...';
  try {
    const data = await panelRequest();
    sessionStorage.setItem(SESSION, JSON.stringify(credentials));
    statusMsg.textContent = '';
    renderPanel(data);
    fillForms(data.settings);
  } catch (error) {
    statusMsg.textContent = error.message;
  }
}

function logout() {
  credentials = null;
  sessionStorage.removeItem(SESSION);
  badge.textContent = 'Sin entrar';
  badge.classList.remove('ok');
  loginForm.hidden = false;
  document.getElementById('connection').hidden = true;
  document.getElementById('panel').hidden = true;
}

loginForm.addEventListener('submit', event => {
  event.preventDefault();
  credentials = {
    key: document.getElementById('channelKey').value.trim(),
    password: document.getElementById('channelPassword').value.trim()
  };
  enter();
});

document.getElementById('logout-btn').addEventListener('click', () => {
  logout();
  loginForm.reset();
  statusMsg.textContent = '';
});

selectionList.addEventListener('change', async event => {
  const input = event.target;
  const boxes = selectionList.querySelectorAll('input');
  boxes.forEach(box => { box.disabled = true; });
  selectionStatus.textContent = 'Guardando...';
  try {
    renderPanel(await panelRequest({
      selection: {
        organizationId: input.closest('div[data-org]').dataset.org,
        ...(input.dataset.product ? { productId: input.dataset.product } : {}),
        included: input.checked
      }
    }));
    selectionStatus.textContent = 'Guardado. La web ya muestra el cambio.';
  } catch (error) {
    // No se guardó: el interruptor regresa a lo que el CRM sí tiene.
    input.checked = !input.checked;
    boxes.forEach(box => { box.disabled = false; });
    selectionStatus.textContent = error.message;
  }
});

async function saveSettings(settings, output) {
  output.textContent = 'Guardando...';
  try {
    const { settings: saved } = await panelRequest({ settings });
    output.textContent = 'Guardado. La web ya muestra el cambio.';
    return saved;
  } catch (error) {
    output.textContent = error.message;
    return null;
  }
}

const contactForm = document.getElementById('contact-config');
contactForm.addEventListener('submit', async event => {
  event.preventDefault();
  const saved = await saveSettings({ contacto: Object.fromEntries(new FormData(contactForm)) }, document.getElementById('contact-status'));
  if (saved) contactForm.elements.whatsapp.value = saved.contacto.whatsapp;
});

const redesList = document.getElementById('redes-list');
let redes = [];

function renderRedes() {
  redesList.innerHTML = redes.map((r, idx) => `
    <div class="red" style="border:1px solid #e2e8f0;border-radius:12px;padding:14px;background:#f8fafc;display:grid;grid-template-columns:1fr 1.6fr auto;gap:12px;align-items:end">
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
  redes.push({ nombre: '', url: '' });
  renderRedes();
});

document.getElementById('save-redes-btn').addEventListener('click', () =>
  saveSettings({ redes: redes.filter(red => red.nombre.trim() || red.url.trim()) }, document.getElementById('redes-status')));

const srvList = document.getElementById('srv-list');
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
  servicios.push({ foto: 'assets/preventa.png', titulo: '', descripcion: '', costo: '', cta: 'Solicitar información ↗', whatsapp: 'https://wa.link/3eb1xh' });
  renderServicios();
});

document.getElementById('save-srv-btn').addEventListener('click', () =>
  saveSettings({ servicios }, document.getElementById('srv-status')));

if (credentials) enter();
