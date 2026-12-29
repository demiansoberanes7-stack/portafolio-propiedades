import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFile(path.join(root, file), 'utf8');
const source = await read('crm.js');

/** Ejecuta crm.js como lo haría la página, con la respuesta indicada del CRM. */
async function load(status, body) {
  const context = vm.createContext({
    URL, AbortSignal, encodeURIComponent,
    document: { baseURI: 'https://sitio.test/portafolio/' },
    fetch: async () => {
      if (!status) throw new TypeError('Failed to fetch');
      return { ok: status < 400, status, json: async () => body };
    }
  });
  vm.runInContext(source, context);
  // Copia plana: los objetos del contexto tienen otros prototipos.
  return JSON.parse(JSON.stringify(await vm.runInContext('loadSite()', context)));
}

const inventory = {
  ok: true,
  whatsapp: '5214430000000',
  settings: {},
  instances: [
    { id: 'o1', name: 'Principal', properties: [{ id: 'p1', slug: 'romano-p1', title: 'Romano', subtitle: '', ubicacion: 'Morelia', precio: 2500000, image: 'https://crm.test/a.webp', clase: 'inmueble' }] },
    { id: 'o2', name: 'Segunda', properties: [{ id: 'p2', slug: 'silla-p2', title: 'Silla & más', image: 'javascript:alert(1)', clase: 'producto' }] }
  ]
};

test('junta los artículos de todas las instancias y los manda al WhatsApp principal', async () => {
  const { estado, items } = await load(200, inventory);
  assert.equal(estado, 'conectado');
  assert.deepEqual(items.map(item => item.id), ['p1', 'p2']);
  assert.equal(items[1].whatsapp, `https://wa.me/5214430000000?text=${encodeURIComponent('Hola, me interesa Silla & más de Segunda.')}`);
  assert.equal(items[0].subtitulo, 'Morelia');
  assert.equal(items[1].tipo, 'Producto');
});

test('una imagen peligrosa se reemplaza', async () => {
  assert.equal((await load(200, inventory)).items[1].imagen, 'assets/hero.png');
});

test('sin número en el CRM usa el WhatsApp del panel', async () => {
  const contacto = { telefono: '4431112233', correo: 'a@b.mx', whatsapp: 'https://wa.link/abc', privacidad: 'https://b.mx' };
  const { items } = await load(200, { ...inventory, whatsapp: null, settings: { contacto } });
  assert.equal(items[0].whatsapp, 'https://wa.link/abc');
});

test('lo guardado en el panel reemplaza lo predeterminado por sección', async () => {
  const site = await load(200, { ...inventory, settings: { redes: [] } });
  assert.deepEqual(site.redes, []);
  assert.equal(site.contacto.correo, 'hola@grupo-eleva.mx');
  assert.equal(site.servicios.length, 3);
});

test('un solo dato de contacto guardado no borra los demás', async () => {
  const site = await load(200, { ...inventory, settings: { contacto: { whatsapp: 'https://wa.me/524431112233' } } });
  assert.equal(site.contacto.whatsapp, 'https://wa.me/524431112233');
  assert.equal(site.contacto.correo, 'hola@grupo-eleva.mx');
  // Los servicios sin WhatsApp propio abren el general.
  assert.ok(site.servicios.every(servicio => !servicio.whatsapp));
});

test('distingue el canal pausado de un CRM sin respuesta', async () => {
  const paused = await load(403, { error: { code: 'channel_inactive' } });
  assert.deepEqual([paused.estado, paused.items.length], ['pausado', 0]);
  for (const down of [await load(0), await load(500, null), await load(404, { error: { code: 'not_found' } })]) {
    assert.deepEqual([down.estado, down.items.length], ['sin-conexion', 0]);
    assert.ok(down.contacto.telefono);
  }
});

test('las páginas no llevan credenciales ni rutas del servidor anterior', async () => {
  for (const file of ['crm.js', 'script.js', 'properties.js', 'integracion.js', 'index.html', 'propiedades.html', 'integracion.html']) {
    const text = await read(file);
    assert.doesNotMatch(text, /lmk_global_[0-9a-f]{6}/, file);
    // GitHub Pages sirve el sitio dentro de una carpeta: nada puede partir de la raíz.
    assert.doesNotMatch(text, /(?:fetch\(|href=|src=)['"`]\//, file);
  }
});

let child;
let base;
before(async () => {
  const probe = http.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  child = spawn(process.execPath, ['server/server.js'], { cwd: root, env: { ...process.env, PORT: port } });
  await once(child.stdout, 'data');
  base = `http://127.0.0.1:${port}`;
});
after(() => child.kill());

test('el servidor local publica las páginas y no sus archivos internos', async () => {
  for (const url of ['/', '/index.html', '/propiedades.html', '/integracion.html', '/crm.js', '/assets/hero.png']) {
    assert.equal((await fetch(base + url)).status, 200, url);
  }
  for (const url of ['/server/config.js', '/%73erver/config.js', '/assets/..%2fserver/config.js', '/.env', '/package.json']) {
    assert.notEqual((await fetch(base + url)).status, 200, url);
  }
});
