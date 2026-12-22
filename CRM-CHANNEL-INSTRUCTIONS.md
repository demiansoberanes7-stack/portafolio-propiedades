# Instrucciones para crear el Canal de Conexión en el CRM (Lumark Connect)

Este documento describe lo que debes implementar **del lado del CRM** para que esta web (`integracion.html` + `server/server.js`) pueda conectarse usando **únicamente un Hash de canal** y sincronizar el inventario de **todas las instancias cargadas en el CRM**.

---

## 1. Apartado de Configuración en el CRM (Generación del Hash)

En el panel administrativo del CRM, crea una sección **Configuración → Canales Web / Integraciones**:

1. Permitir crear un **Canal Web** (por ejemplo: `"Portafolio Web Principal"`).
2. Al crear el canal, el CRM debe generar un **Hash único** (por ejemplo usando `crypto.randomBytes(24).toString('hex')` con prefijo `lmk_ch_...`) y asociarlo a:
   - `channelId`
   - `organizationId` / `tenantId`
   - Lista de instancias habilitadas (o `allInstances: true` para exponer todas las instancias activas del CRM).
   - `active: true`
3. **Formato recomendado del Hash para copiar con 1 clic:**
   - **Opción A (Hash autocontenido - recomendada):** Codificar en Base64 el JSON `{"crmUrl":"https://tu-crm.com","hash":"lmk_ch_xxxxx"}`. Así el usuario solo pega el Hash en `/integracion` sin tener que escribir la URL del CRM.
   - **Opción B (Hash simple):** Entregar solo `lmk_ch_xxxxx` y configurar la URL del CRM una sola vez en el apartado **Configuración del servidor CRM** de `/integracion` (o en la variable de entorno `LUMARK_CRM_URL`).

---

## 2. Endpoints requeridos en el CRM

La web enviará el Hash en los siguientes headers en cada petición:
- `x-channel-hash: <HASH>`
- `Authorization: Bearer <HASH>`

El backend del CRM debe validar que el `<HASH>` exista en base de datos y esté activo (`401 Unauthorized` si no es válido).

### A. Sincronizar inventario de todas las instancias
**Endpoint:** `GET /api/lumark-connect/v1/channel/inventory`

Debe consultar **todas las instancias activas** asociadas al CRM/organización del Hash y devolver cualquiera de estos formatos JSON:

#### Formato recomendado (agrupado por instancia)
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

> **Nota:** Si tu CRM ya devuelve un arreglo plano (`{ "data": [...] }`), también es compatible siempre que cada propiedad incluya `instanceId` e `instanceName`.

---

### B. Obtener equipo de asesores
**Endpoint:** `GET /api/lumark-connect/v1/team`

```json
{
  "data": [
    {
      "id": "usr-1",
      "name": "Dirección Comercial",
      "role": "Administrador · Grupo Eleva",
      "phone": "+52 443 474 4586",
      "email": "hola@grupo-eleva.mx",
      "avatar": ""
    }
  ]
}
```

---

### C. Recibir prospectos (Leads) desde el formulario web
**Endpoint:** `POST /api/lumark-connect/v1/contacts`

Payload que envía la web:
```json
{
  "name": "Nombre del cliente",
  "phone": "+52 443 000 0000",
  "email": "cliente@correo.com",
  "creditType": "Bancario / Hipotecario",
  "budget": "$2.5M - $4.0M MXN",
  "zoneOfInterest": "Zona Río, Tijuana",
  "source": "landing-grupo-eleva"
}
```

Debe responder `200 OK` o `201 Created` con `{ "ok": true }`.

---

## 3. Checklist de seguridad en el CRM
- Almacenar el Hash indexado (o hasheado con SHA-256 si solo se muestra una vez al crear el canal).
- Permitir **revocar / regenerar** el Hash desde el panel del CRM sin afectar las instancias.
- Filtrar en la consulta únicamente propiedades con estatus público/publicado (`published = true`).
- Limitar peticiones por IP/Hash (rate limit) para proteger el endpoint de inventario.
