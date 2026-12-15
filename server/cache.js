import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';

const filePath = path.resolve(config.cacheFile);

export async function readCache() {
  try { return JSON.parse(await fs.readFile(filePath, 'utf8')); }
  catch { return { fetchedAt: 0, properties: [] }; }
}

export async function writeCache(properties) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const payload = { fetchedAt: Date.now(), properties };
  await fs.writeFile(filePath, JSON.stringify(payload, null, 2), 'utf8');
  return payload;
}

export const isFresh = cache => Date.now() - cache.fetchedAt < config.cacheTtlSeconds * 1000;
