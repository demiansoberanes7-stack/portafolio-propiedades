import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADMIN = `Basic ${Buffer.from('admin:clave-de-prueba').toString('base64')}`;

/** CRM simulado: `mode` decide cómo responde. */
const crm = { mode: 'ok', leads: [], requests: 0, whatsapp: '5214430000000' };
const crmServer = http.createServer(async (req, res) => {
  crm.requests += 1;
  let body = '';
  for await (const chunk of req) body += chunk;
  const reply = (status, json) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json));
  if (crm.mode === 'down') return reply(500, {});
  if (crm.mode === 'paused') return reply(403, { error: { code: 'channel_inactive' } });
  if (crm.mode === 'redirect') return res.writeHead(302, { location: `http://127.0.0.1:${thief.address().port}/` }).end();
  if (req.headers['x-channel-password'] !== 'secreta-123') return reply(401, {});
  if (req.url.endsWith('/selection')) {
    if (req.method === 'PUT') crm.selection = JSON.parse(body);
    return reply(200, { ok: true, instances: [{ id: 'org_1', name: 'Principal', included: true, properties: [{ id: 'p1', name: 'Romano', tipo: 'inmueble', included: crm.selection?.included ?? true }] }] });
  }
  if (req.url.endsWith('/inventory')) {
    return reply(200, { ok: true, whatsapp: crm.whatsapp, instances: [
      { id: 'org_1', name: 'Principal', properties: [{ id: 'p1', slug: 'romano-p1', title: 'Romano <b>x</b>', precio: 2500000, tipo: 'Casa', ubicacion: 'Morelia', image: 'javascript:alert(1)', images: ['https://crm.test/a.webp'], url: 'https://otro.test/' }] },
      { id: 'org_2', name: 'Segunda', properties: [{ id: 'p2', slug: 'sin-precio-p2', title: 'Sin precio', precio: null }] }
    ] });
  }
  if (req.url.endsWith('/team')) return reply(200, { ok: true, data: [{ id: 't1', name: 'Asesora' }] });
  if (crm.mode === 'invalid') return reply(422, { error: { message: 'Teléfono inválido' } });
  crm.leads.push(JSON.parse(body));
  return reply(201, { ok: true });
});
let stolen = 0;
const thief = http.createServer((_req, res) => { stolen += 1; res.end('{}'); });

let web;
let base;
let dataDir;
let output = '';

async function startWeb(extra = {}) {
  const probe = http.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  const child = spawn(process.execPath, ['server/server.js'], {
    cwd: root,
    env: { ...process.env, PORT: port, DATA_DIR: dataDir, ADMIN_PASSWORD: 'clave-de-prueba', LUMARK_SYNC_SECONDS: '3600', PUBLIC_ORIGIN: `http://127.0.0.1:${port}`, ...extra }
  });
  child.stderr.on('data', chunk => { output += chunk; });
  await once(child.stdout, 'data');
  return { child, base: `http://127.0.0.1:${port}` };
}

const call = async (url, { method = 'GET', body, headers } = {}) => {
  const res = await fetch(base + url, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body && JSON.stringify(body)
  });
  return { status: res.status, headers: res.headers, json: await res.json().catch(() => null) };
};
const admin = (url, body) => call(url, { method: body ? 'POST' : 'GET', body, headers: { authorization: ADMIN } });
const lead = { nombre: 'Juan', telefono: '55 1234 5678', correo: 'juan@example.com', presupuesto: '3 MDP' };
const connect = () => admin('/api/integracion/connect', {
  crmUrl: `http://127.0.0.1:${crmServer.address().port}`, channelKey: 'lmk_global_prueba', channelPassword: 'secreta-123'
});

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eleva-'));
  crmServer.listen(0, '127.0.0.1');
  thief.listen(0, '127.0.0.1');
  await Promise.all([once(crmServer, 'listening'), once(thief, 'listening')]);
  ({ child: web, base } = await startWeb());
});
after(async () => {
  web?.kill();
  crmServer.close();
  thief.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('el panel exige la contraseña y no expone archivos del servidor', async () => {
  for (const url of ['/integracion', '/integracion.html', '/api/integracion']) assert.equal((await call(url)).status, 401, url);
  for (const url of ['/api/integracion/config', '/api/integracion/connect', '/api/integracion/sync', '/api/integracion/disconnect', '/api/servicios', '/api/redes', '/api/datos-contacto']) {
    assert.equal((await call(url, { method: 'POST', body: {} })).status, 401, url);
  }
  // Variantes de la misma ruta que un servidor de estáticos también resolvería.
  for (const url of ['/INTEGRACION.HTML', '/integracion.html/', '/%69ntegracion.html', '//integracion.html', '/./integracion.html']) {
    const page = await fetch(base + url);
    assert.ok(page.status >= 400, `${url} → ${page.status}`);
  }
  for (const url of ['/server/server.js', '/SERVER/server.js', '/%73erver/config.js', '//server/server.js', '/package.json', '/node_modules/express/package.json', '/assets/..%2fserver/server.js', '/assets/%2e%2e/server/config.js', '/CRM-CHANNEL-INSTRUCTIONS.md', '/data/x', '/.env']) {
    assert.equal((await fetch(base + url)).status, 404, url);
  }
  const crossSite = await call('/api/integracion/disconnect', { method: 'POST', headers: { authorization: ADMIN, 'sec-fetch-site': 'cross-site' } });
  assert.equal(crossSite.status, 403);
  assert.equal((await admin('/api/integracion')).status, 200);
});

test('las páginas públicas siguen abiertas', async () => {
  for (const url of ['/', '/index.html', '/propiedades', '/propiedades.html?slug=x', '/script.js', '/styles.css', '/integracion.js', '/assets/hero.png']) {
    assert.equal((await fetch(base + url)).status, 200, url);
  }
});

test('sin ADMIN_PASSWORD el panel queda cerrado', async () => {
  const other = await startWeb({ ADMIN_PASSWORD: '' });
  try {
    assert.equal((await fetch(`${other.base}/api/integracion`)).status, 503);
    assert.equal((await fetch(`${other.base}/integracion.html`)).status, 503);
  } finally {
    other.child.kill();
  }
});

test('una solicitud previa a conectar se guarda y se entrega al conectar', async () => {
  const sent = await call('/api/contacto', { method: 'POST', body: { ...lead, nombre: 'Previa' } });
  assert.equal(sent.status, 200);
  assert.equal(sent.json.synced, false);
  assert.equal((await connect()).status, 200);
  for (let i = 0; i < 40 && !crm.leads.length; i += 1) await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(crm.leads[0]?.name, 'Previa');
});

test('sirve el inventario del CRM saneado', async () => {
  const { json } = await call('/api/propiedades');
  assert.equal(json.meta.source, 'lumark');
  assert.equal(json.data.length, 2);
  assert.equal(json.data[0].imagen, 'https://crm.test/a.webp');
  assert.equal(json.data[0].whatsapp, `https://wa.me/5214430000000?text=${encodeURIComponent('Hola, me interesa Romano <b>x</b> de Principal.')}`);
  assert.equal((await call('/api/propiedades/romano-p1')).json.data.precio, 2500000);
  assert.equal((await call('/api/propiedades?maxPrecio=100')).json.data.length, 0);
  assert.equal((await call('/api/equipo')).json.data[0].nombre, 'Asesora');
  const status = JSON.stringify((await admin('/api/integracion')).json);
  assert.ok(!status.includes('secreta-123') && !status.includes('lmk_global_prueba'));
});

test('sin número en el CRM usa el enlace general', async () => {
  crm.whatsapp = 'javascript:alert(1)';
  await admin('/api/integracion/sync', {});
  assert.equal((await call('/api/inventario')).json.data[0].whatsapp, 'https://wa.link/3eb1xh');
  crm.whatsapp = '5214430000000';
  await admin('/api/integracion/sync', {});
});

test('la selección se guarda en el CRM y los toques se cuentan', async () => {
  const change = { organizationId: 'org_1', productId: 'p1', included: false };
  assert.equal((await call('/api/integracion/seleccion', { method: 'PUT', body: change })).status, 401);
  const put = body => call('/api/integracion/seleccion', { method: 'PUT', body, headers: { authorization: ADMIN } });
  assert.equal((await put({ organizationId: 'org_1' })).status, 400);
  const saved = await put(change);
  assert.equal(saved.status, 200);
  assert.deepEqual(crm.selection, change);
  await Promise.all([1, 2, 3].map(() => call('/api/clics', { method: 'POST', body: { id: 'p1' } })));
  await call('/api/clics', { method: 'POST', body: { id: '__proto__' } });
  const { json } = await admin('/api/integracion/seleccion');
  assert.deepEqual([json.instances[0].properties[0].clicks, json.instances[0].properties[0].included], [3, false]);
  crm.mode = 'down';
  assert.equal((await put(change)).status, 502);
  crm.mode = 'ok';
});

test('los datos de contacto se editan en el panel y se validan', async () => {
  const contact = { telefono: '+52 443 111 2233', correo: 'hola@arveo.test', whatsapp: '52 443 111 2233', privacidad: 'https://arveo.test/privacidad' };
  for (const bad of [{ telefono: '123' }, { correo: 'mal' }, { whatsapp: 'https://malo.test' }, { whatsapp: '4431112233' }, { privacidad: 'javascript:alert(1)' }]) {
    assert.equal((await admin('/api/datos-contacto', { ...contact, ...bad })).status, 400, JSON.stringify(bad));
  }
  assert.equal((await admin('/api/datos-contacto', contact)).status, 200);
  assert.deepEqual((await call('/api/datos-contacto')).json.data, { ...contact, whatsapp: 'https://wa.me/524431112233' });
  crm.whatsapp = '';
  await admin('/api/integracion/sync', {});
  assert.equal((await call('/api/inventario')).json.data[0].whatsapp, 'https://wa.me/524431112233');
  crm.whatsapp = '5214430000000';
  await admin('/api/integracion/sync', {});
});

test('valida el formulario y manda ambos tipos con el contrato del CRM', async () => {
  assert.equal((await call('/api/contacto', { method: 'POST', body: { ...lead, telefono: '123' } })).status, 400);
  assert.equal((await call('/api/contacto', { method: 'POST', body: { ...lead, correo: 'mal' } })).status, 400);
  crm.leads = [];
  assert.equal((await call('/api/contacto', { method: 'POST', body: lead })).json.synced, true);
  assert.equal((await call('/api/contacto', { method: 'POST', body: { nombre: 'Ana', telefono: '4431112233', tipoFormulario: 'servicios', detalleAsesoria: 'Crédito' } })).json.synced, true);
  assert.equal(crm.leads[0].leadType, 'propiedad');
  assert.ok(crm.leads[0].requestId);
  assert.equal(crm.leads[1].leadType, 'asesoria_gratuita');
  assert.equal(crm.leads[1].notes, 'Crédito');
});

test('con el CRM caído conserva inventario y reintenta sin duplicar', async () => {
  crm.mode = 'down';
  crm.leads = [];
  assert.equal((await call('/api/contacto', { method: 'POST', body: lead })).json.synced, false);
  assert.equal((await admin('/api/integracion/sync', {})).status, 502);
  assert.equal((await call('/api/inventario')).json.data.length, 2);
  assert.equal((await admin('/api/integracion')).json.leads.pending, 1);
  crm.mode = 'ok';
  assert.equal((await call('/api/contacto', { method: 'POST', body: { ...lead, nombre: 'Otra' } })).json.synced, true);
  assert.deepEqual(crm.leads.map(item => item.name), ['Juan', 'Otra']);
  assert.equal((await admin('/api/integracion')).json.leads.pending, 0);
});

test('pausar el canal retira propiedades; reactivarlo las regresa sin reconectar', async () => {
  crm.mode = 'paused';
  await admin('/api/integracion/sync', {});
  const paused = await call('/api/inventario');
  assert.deepEqual([paused.json.source, paused.json.data.length], ['lumark', 0]);
  assert.equal((await admin('/api/integracion')).json.suspended, true);
  crm.mode = 'ok';
  assert.equal((await admin('/api/integracion/sync', {})).status, 200);
  assert.equal((await call('/api/inventario')).json.data.length, 2);
});

test('una solicitud que el CRM rechaza queda visible y no bloquea a las demás', async () => {
  crm.mode = 'invalid';
  await call('/api/contacto', { method: 'POST', body: lead });
  crm.mode = 'ok';
  const { leads } = (await admin('/api/integracion')).json;
  assert.deepEqual([leads.pending, leads.rejected.length, leads.rejected[0].lastError], [0, 1, 'Teléfono inválido']);
  const removed = await call(`/api/integracion/leads/${leads.rejected[0].requestId}`, { method: 'DELETE', headers: { authorization: ADMIN } });
  assert.equal(removed.status, 200);
  assert.equal((await admin('/api/integracion')).json.leads.rejected.length, 0);
});

test('la clave nunca se entrega a otro servidor', async () => {
  crm.mode = 'redirect';
  assert.equal((await admin('/api/integracion/sync', {})).status, 502);
  crm.mode = 'ok';
  assert.equal(stolen, 0);
  assert.equal((await admin('/api/integracion/config', { crmUrl: 'http://ejemplo.test' })).status, 400);
  assert.equal((await admin('/api/integracion/config', { crmUrl: `http://127.0.0.1:${thief.address().port}` })).status, 200);
  assert.equal((await admin('/api/integracion/sync', {})).status, 400);
  assert.equal(stolen, 0);
});

test('una contraseña equivocada no desconecta lo que ya funcionaba', async () => {
  assert.equal((await connect()).status, 200);
  const wrong = await admin('/api/integracion/connect', { crmUrl: `http://127.0.0.1:${crmServer.address().port}`, channelKey: 'lmk_global_x', channelPassword: 'mala' });
  assert.equal(wrong.status, 422);
  assert.equal((await call('/api/inventario')).json.data.length, 2);
});

test('las credenciales sobreviven a un reinicio y el archivo es privado', async () => {
  const file = path.join(dataDir, '.lumark-config.json');
  assert.equal((await fs.stat(file)).mode & 0o077, 0);
  web.kill();
  await once(web, 'exit');
  ({ child: web, base } = await startWeb());
  assert.equal((await call('/api/inventario')).json.data.length, 2);
  assert.ok(!output.includes('secreta-123'));
});
