# Integracion segura con Door

## Arquitectura recomendada

La recomendacion es Node.js + Express como middleware entre Door y el navegador:

`Navegador -> Express /api/propiedades -> cache local -> doorClient -> Door`

El navegador nunca recibe `DOOR_API_KEY`. Express consulta Door, transforma su respuesta al modelo propio de Grupo Eleva y entrega solo los campos publicables. El cache permite servir el ultimo inventario conocido si Door esta lento o fuera de servicio.

## Tres opciones

| Opcion | Arquitectura | Seguridad | Complejidad | Costo aproximado | Mantenimiento |
|---|---|---|---|---|---|
| A. Node + Express | API propia, `doorClient`, cache y frontend vanilla | Alta si la key vive en env y se protege el endpoint de sync | Media | USD 5-25/mes en VPS o servicio Node basico | Bajo/medio; control total |
| B. WordPress | Plugin o mu-plugin con endpoint proxy y CPT opcional | Alta si se usa servidor; evitar llamadas Door desde JS | Media/alta | USD 0-30/mes adicional | Medio; depende de WP y plugins |
| C. n8n | Cron/Webhook n8n consulta Door y guarda/expone datos | Media/alta; requiere proteger webhook y credenciales | Baja/media | USD 0-50+/mes según hosting y ejecuciones | Medio; flujos visuales y monitoreo |

### Opcion A: recomendada

Es la implementacion incluida en esta carpeta. Conviene porque ya trabajas con Node, JavaScript y Hostinger, y permite resolver filtros, SEO, cache y futuras operaciones sin acoplar el frontend al contrato desconocido de Door.

### Opcion B: WordPress

Usaria un plugin propio o mu-plugin con un endpoint `wp-json/eleva/v1/propiedades`. Para pocas propiedades, guardaria el inventario normalizado como Custom Post Type y refrescaria con WP-Cron. Para inventario grande, mantendria cache en una tabla propia. La API key iria en `wp-config.php` o en variables del servidor, nunca en el theme.

### Opcion C: n8n

Flujo sugerido: `Cron -> HTTP Request Door -> Code (mapper) -> Data Store/Postgres -> Webhook GET -> respuesta JSON`. Un segundo flujo puede recibir un webhook futuro de Door y repetir la normalizacion. El webhook publico debe tener token, rate limit en el proxy y no debe entregar credenciales de n8n.

## Estructura

```text
sitio propieedades/
  index.html
  propiedades.html
  properties.css
  properties.js
  package.json
  .env.example
  DOOR-INTEGRATION.md
  server/
    server.js
    config.js
    doorClient.js
    propertyMapper.js
    cache.js
    sync.js
  data/
    properties-cache.json       # generado, no versionar
  assets/
```

## Variables de entorno

Copiar `.env.example` a `.env` y completar:

```env
DOOR_API_BASE_URL=https://URL-REAL-DE-DOOR
DOOR_API_KEY=CLAVE_ROTADA_Y_PRIVADA
DOOR_AUTH_HEADER=Authorization
DOOR_AUTH_PREFIX=Bearer
DOOR_PROPERTIES_PATH=/properties
DOOR_PROPERTY_PATH=/properties/:id
DOOR_LEADS_PATH=/leads
DOOR_TIMEOUT_MS=8000
DOOR_RETRY_COUNT=2
CACHE_FILE=./data/properties-cache.json
CACHE_TTL_SECONDS=300
SYNC_TOKEN=TOKEN-LARGO-ALEATORIO
PORT=3000
PUBLIC_ORIGIN=https://www.grupo-eleva.mx
```

Los paths, header y prefijo son placeholders. No se debe asumir que Door usa Bearer ni que esos endpoints existen hasta confirmar la documentacion.

## Endpoints internos

- `GET /api/propiedades`: lista normalizada. Acepta `q`, `ubicacion`, `tipo`, `operacion`, `minPrecio`, `maxPrecio`.
- `GET /api/propiedades/:slug`: detalle normalizado por URL amigable.
- `POST /api/admin/sync`: sincronizacion manual. Requiere header `x-sync-token`.

Los dos primeros son publicables porque no exponen la key. El tercero debe quedar restringido y protegido por HTTPS.

## Descubrimiento seguro de Door sin documentacion

1. Confirmar en el panel de Door si existe una seccion API, OpenAPI, ejemplos cURL o exportacion de inventario.
2. Consultar soporte de Door solicitando base URL, version, endpoints de lectura/escritura, paginacion, limites, estados y formato de errores.
3. Usar una cuenta de prueba o inventario sandbox; nunca probar escrituras sobre produccion.
4. Hacer primero una solicitud `GET` de solo lectura con una key temporal y un timeout corto.
5. No hacer fuzzing, escaneo masivo ni adivinar rutas contra infraestructura ajena. Solo probar rutas publicadas o autorizadas por Door.
6. Registrar status, headers no sensibles y forma de la respuesta, eliminando tokens, cookies y datos personales.
7. Actualizar unicamente `config.js`, `doorClient.js` y `propertyMapper.js` cuando Door entregue el contrato real.

## Cache y sincronizacion

- En cada visita, Express sirve cache fresco durante `CACHE_TTL_SECONDS`.
- Si expira, intenta refrescar desde Door.
- Si Door falla, entrega el ultimo cache no vacio y registra el error.
- Ejecutar `npm run sync` por cron cada 5-15 minutos para mantener el cache caliente.
- Si Door soporta webhooks, apuntarlos a un endpoint autenticado que dispare el mismo sync, con firma HMAC y proteccion contra replay.
- Mantener `POST /api/admin/sync` como fallback manual.

Ejemplo de cron:

```cron
*/10 * * * * cd /ruta/sitio\ propieedades && npm run sync >> /var/log/eleva-door-sync.log 2>&1
```

## SEO y leads

`propiedades.html` es una base funcional para el grid y detalle. Para SEO fuerte, renderizar las fichas en servidor o generar paginas estaticas durante el sync, incluyendo `title`, canonical, Open Graph y JSON-LD `RealEstateListing`/`Residence` cuando los datos reales esten confirmados.

La ruta futura de leads debe ser `POST /api/leads`, validada en servidor y enviada por `doorClient.createLead()`. No crearla hasta confirmar el schema de Door, campos obligatorios, consentimiento y politica de privacidad.

## Seguridad

- Revocar y rotar inmediatamente la key que se compartio durante la configuracion.
- Guardar la nueva key solo en `.env`, secret manager o variables del hosting.
- Nunca imprimir request headers, tokens, payloads completos ni datos personales en logs.
- Usar HTTPS, Helmet, rate limiting y un token largo para el sync.
- Validar y limitar query params; no interpolar HTML sin escapar en el frontend.
- Aplicar CORS solo si el frontend vive en otro dominio; si comparte dominio, no habilitar CORS.
- Rotar la key de Door periódicamente y ante cualquier sospecha.
- Separar credenciales de lectura y escritura si Door lo permite.

## Despliegue

1. Rotar la API key y crear `.env` a partir de `.env.example`.
2. Confirmar los endpoints reales y ajustar los placeholders.
3. Ejecutar `npm install` y `npm run sync` en un entorno de prueba.
4. Revisar el cache generado y probar `GET /api/propiedades`.
5. Iniciar con `npm start` o usar PM2/systemd.
6. Poner HTTPS y proxy reverso delante de Express.
7. Configurar cron y monitoreo de errores.
8. En Hostinger, usar Node.js Application si el plan lo soporta; si no, desplegar el middleware en un VPS/servicio Node y apuntar el frontend al mismo dominio o configurar un proxy seguro.

## Checklist de pruebas

- [ ] La key no aparece en HTML, JS del navegador, respuestas ni logs.
- [ ] `GET /api/propiedades` funciona con cache fresco.
- [ ] El sistema sirve cache anterior si Door falla.
- [ ] El timeout y reintentos no bloquean indefinidamente.
- [ ] Filtros combinados devuelven resultados correctos.
- [ ] Slugs sin acentos y sin caracteres peligrosos.
- [ ] Detalle inexistente devuelve `404`.
- [ ] Sync sin token devuelve `401`.
- [ ] Rate limit bloquea abuso básico.
- [ ] Imágenes faltantes usan fallback y tienen `alt`.
- [ ] Layout funciona en móvil.
- [ ] Se valida consentimiento antes de enviar leads.

## Supuestos pendientes por confirmar con Door

- URL base exacta y versión de API.
- Método y formato de autenticación.
- Endpoints reales equivalentes a `GET /properties`, `GET /properties/:id` y `POST /leads`.
- Nombres reales de campos, envoltura de respuestas y paginación.
- Filtros soportados por Door y límites de rate.
- Estados oficiales de inventario y formato de precio/moneda.
- URLs públicas o privadas de imágenes y sus tamaños.
- Soporte de webhooks, firma, reintentos e idempotencia.
- Permisos separados para lectura, escritura y leads.
- Reglas de retención, privacidad y eliminación de datos de contacto.
