import { createLock, dataPath, readJson, writeJson } from './store.js';

/** Toques por artículo. Solo un conteo: no se guarda nada de quien toca. */
const file = dataPath('.clics.json');
const lock = createLock();

export const readClicks = () => readJson(file, {});

export const countClick = id => lock(async () => {
  const clicks = await readClicks();
  await writeJson(file, { ...clicks, [id]: (Object.hasOwn(clicks, id) ? clicks[id] : 0) + 1 });
});
