import { randomUUID } from 'node:crypto';
import { crmRequest, isLinked, readLumarkConfig } from './lumark.js';
import { createLock, dataPath, readJson, writeJson } from './store.js';

/**
 * Cola de solicitudes. Cada una se guarda en disco ANTES de llamar al CRM y solo
 * se borra cuando el CRM confirma. `requestId` evita que un reintento la duplique.
 */
const file = dataPath('.leads-pendientes.json');
const lock = createLock();
let flushing = null;

const read = () => readJson(file, []);

/** Datos que el CRM nunca aceptará: reintentar no sirve, los revisa una persona. */
const isPermanent = status => [400, 413, 422].includes(status);

export async function saveLead(payload) {
  const entry = { requestId: randomUUID(), createdAt: new Date().toISOString(), attempts: 0, lastError: '', rejected: false, payload };
  await lock(async () => writeJson(file, [...(await read()), entry]));
  return entry.requestId;
}

const patch = (requestId, change) => lock(async () => {
  const entries = await read();
  await writeJson(file, change === null
    ? entries.filter(entry => entry.requestId !== requestId)
    : entries.map(entry => (entry.requestId === requestId ? { ...entry, ...change } : entry)));
});

async function sendPending() {
  const cfg = await readLumarkConfig();
  if (!isLinked(cfg)) return;
  for (const entry of (await read()).filter(item => !item.rejected)) {
    const failed = lastError => patch(entry.requestId, { attempts: entry.attempts + 1, lastError });
    let response;
    try {
      response = await crmRequest(cfg, '/clients', {
        method: 'POST',
        body: { ...entry.payload, requestId: entry.requestId },
        timeoutMs: 10_000
      });
    } catch (error) {
      // CRM caído o canal pausado: las demás fallarían igual, se espera al próximo ciclo.
      await failed(error.message);
      return;
    }
    if (response.ok) {
      await patch(entry.requestId, null);
    } else if (isPermanent(response.status)) {
      const body = await response.json().catch(() => null);
      const reason = body?.error?.message || `HTTP ${response.status}`;
      await patch(entry.requestId, { attempts: entry.attempts + 1, rejected: true, lastError: reason });
      console.error(`Lead ${entry.requestId} rechazado por el CRM: ${reason}`);
    } else {
      await failed(`HTTP ${response.status}`);
      if (response.status === 429) return;
    }
  }
}

/** Una sola pasada a la vez; quien llega durante otra espera también la siguiente. */
export async function flushLeads() {
  if (flushing) await flushing.catch(() => {});
  if (!flushing) flushing = sendPending().finally(() => { flushing = null; });
  return flushing;
}

export async function isPending(requestId) {
  return (await read()).some(entry => entry.requestId === requestId);
}

export async function leadQueue() {
  const entries = await read();
  return {
    pending: entries.filter(entry => !entry.rejected).length,
    rejected: entries.filter(entry => entry.rejected).map(({ requestId, createdAt, lastError, payload }) => ({
      requestId, createdAt, lastError, name: payload.name, phone: payload.phone, email: payload.email
    }))
  };
}

export const discardLead = requestId => patch(requestId, null);
