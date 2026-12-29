# Instrucciones para crear el Apartado de Monitoreo y Conexión Multi-Instancia en el CRM

Esta función permite que **todas las instancias cargadas en el CRM** sincronicen su inventario con sitios web externos como este (`crm.js` + `integracion.html`).

Dado que expone el inventario global de múltiples instancias, **solo el Administrador de la Instancia Principal** debe poder ver, activar, monitorear y generar las credenciales de acceso.

---

## 1. Control de Acceso (Solo Administrador de Instancia Principal)

En el backend y frontend del CRM, protege el módulo de **Monitoreo y Conexión Multi-Instancia** con una validación estricta:

```js
// Ejemplo de middleware en el CRM
function requirePrimaryInstanceAdmin(req, res, next) {
  const user = req.user; // Sesión autenticada del CRM
  if (!user || user.role !== 'admin' || !user.isPrimaryInstance) {
    return res.status(403).json({
      error: 'Solo el administrador de la instancia principal puede gestionar canales globales.'
    });
  }
  next();
}
```

---

## 2. Apartado de Monitoreo y Conexión en el CRM

Crea una vista exclusiva para el administrador principal: **Configuración → Monitoreo y Conexión Web (Multi-Instancia)**.

### A. Generación de Credenciales (Clave + Contraseña)
Al registrar un nuevo sitio web conectado (ej. `"Portafolio Web Principal"`):
1. **Clave generada (`channelKey`)**: Token único generado automáticamente, por ejemplo `lmk_global_<24_bytes_hex>`.
2. **Contraseña (`channelPassword`)**: Contraseña definida por el administrador (o generada por el sistema) y guardada en base de datos con hash seguro (`bcrypt` / `scrypt`).
3. **Estado (`active`)**: Switch para **Activar / Pausar / Revocar** el canal en tiempo real.

### B. Panel de Monitoreo en el CRM
Muestra una tabla con el estado de cada sitio conectado:
- Nombre del sitio / Origen (`x-site-origin`)
- Estado (`Activo` / `Pausado` / `Revocado`)
- Última sincronización (`lastSyncAt`)
- Instancias sincronizadas y total de propiedades entregadas
- Botones: **Pausar/Activar**, **Regenerar contraseña**, **Revocar clave**

---

## 3. Endpoints requeridos en el CRM

La página es estática (GitHub Pages) y habla directo con el CRM. Usa `/api/lumark-connect/v1/site`, que reconoce al sitio por el `Origin` del navegador y no lleva credenciales:
- `GET /site`: propiedades de todas las instancias, WhatsApp de la principal, contacto, redes y servicios.
- `POST /site/leads`: solicitudes de los dos formularios.
- `POST /site/clicks`: un toque en una tarjeta.
- `GET` y `PUT /site/admin`: el panel de integración, con `x-channel-key` y `x-channel-password`.

Los endpoints que siguen son para sitios con servidor propio, que envían:
- `x-channel-key: <CLAVE_GENERADA>` (o `Authorization: Bearer <CLAVE_GENERADA>`)
- `x-channel-password: <CONTRASEÑA>`
- `x-site-origin: <URL_DEL_SITIO>`

El CRM debe:
1. Buscar el canal por `channelKey`.
2. Verificar que `channel.active === true`.
3. Validar `channelPassword` contra el hash almacenado (`401 Unauthorized` si no coincide).
4. Actualizar `lastSyncAt` y `lastOrigin` para alimentar el panel de monitoreo.

### Endpoint principal: Inventario de todas las instancias
**`GET /api/lumark-connect/v1/global-channel/inventory`**

Debe consultar **todas las instancias activas** del CRM y devolver:

```json
{
  "ok": true,
  "instances": [
    {
      "id": "inst-morelia",
      "name": "Morelia Centro",
      "properties": [
        {
          "id": "prop-101",
          "slug": "romano-torre-a",
          "title": "Romano",
          "subtitle": "Departamentos en preventa · Morelia",
          "ubicacion": "Morelia, Michoacán",
          "precio": 2450000,
          "operacion": "Preventa",
          "tipo": "Departamento",
          "image": "https://cdn.tu-crm.com/romano.jpg",
          "url": "https://tu-web.com/propiedades.html?slug=romano-torre-a"
        }
      ]
    },
    {
      "id": "inst-altozano",
      "name": "Altozano",
      "properties": [
        {
          "id": "prop-205",
          "slug": "ventura-lofts",
          "title": "Ventura Lofts",
          "subtitle": "Lofts residenciales · Altozano",
          "ubicacion": "Altozano, Morelia",
          "precio": 3100000,
          "operacion": "Venta",
          "tipo": "Loft",
          "image": "https://cdn.tu-crm.com/ventura.jpg",
          "url": "https://tu-web.com/propiedades.html?slug=ventura-lofts"
        }
      ]
    }
  ]
}
```

### Endpoints complementarios
- **`GET /api/lumark-connect/v1/team`**: Lista de asesores.
- **`POST /api/lumark-connect/v1/clients`** (y respaldo `/contacts`): Registra automáticamente los leads de **ambos formularios** (Propiedades y Asesoría Gratuita) directamente en el módulo de **Clientes** del CRM:
  ```json
  {
    "name": "Nombre del prospecto",
    "phone": "+52 443 000 0000",
    "email": "opcional@correo.com",
    "leadType": "propiedad | asesoria_gratuita",
    "notes": "Para qué necesita la asesoría gratuita (si aplica)",
    "creditType": "Bancario / Hipotecario",
    "budget": "$2.5M - $4.0M MXN",
    "zoneOfInterest": "Morelia",
    "source": "landing-grupo-eleva | landing-asesoria-gratuita",
    "propertyId": "id de la propiedad de interés (opcional)",
    "requestId": "identificador del envío: repetirlo no duplica al cliente"
  }
  ```

---

## Poner en marcha el sitio

1. `crm.js` tiene la dirección del CRM (`CRM_URL`). Es lo único que se configura en el código.
2. En el CRM, crea la conexión con la dirección completa del sitio, por ejemplo `https://usuario.github.io/portafolio-propiedades/`. Si el sitio cambia de dominio, crea otra conexión con la nueva dirección.
3. En la misma pantalla del CRM abre «Contacto y redes» y guarda el WhatsApp y las redes que muestra la web. Lo que quede vacío en contacto usa el dato de `crm.js`.
4. Opcional: abre `integracion.html` y entra con la clave y la contraseña. Quedan solo en esa pestaña y nunca se publican.
5. En «Qué se muestra en la web» se enciende o apaga cada instancia, propiedad o producto. Teléfono, correo, WhatsApp general, aviso de privacidad, redes y servicios se editan ahí mismo. Todo se guarda en el CRM.
6. Cada propiedad abre el WhatsApp guardado en «Contacto y redes»; sin él, el conectado en la instancia principal, y si no hay, el general de `crm.js`.
7. Si la conexión está pausada, la web no muestra propiedades. Si el CRM no responde, la portada y el formulario ofrecen WhatsApp, y el catálogo muestra el de Door.

Pruebas: `npm test`.

---

## 4. Checklist de Auditoría y Seguridad
- [ ] Verificar que **ningún usuario de instancias secundarias** pueda ver el módulo de Monitoreo y Conexión Multi-Instancia.
- [ ] Guardar `channelPassword` hasheada (nunca en texto plano en la base de datos del CRM).
- [ ] Permitir revocar o pausar un canal al instante desde el monitor del CRM (devolviendo `403 Forbidden`).
- [ ] Filtrar únicamente propiedades publicadas (`published = true`).
- [ ] Registrar logs de auditoría cada vez que un sitio sincroniza el inventario global.
