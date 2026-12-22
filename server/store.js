import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';

/** Archivos privados del servidor (credenciales, leads). Nunca se sirven al navegador. */
export const dataPath = name => path.join(config.dataDir, name);

export async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

/** Escritura atómica: un corte a media escritura no deja el archivo truncado. */
export async function writeJson(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  await fs.rename(temporary, file);
}

/** Ejecuta en serie las operaciones que leen y luego escriben el mismo archivo. */
export function createLock() {
  let tail = Promise.resolve();
  return task => {
    const run = tail.then(task);
    tail = run.catch(() => {});
    return run;
  };
}
