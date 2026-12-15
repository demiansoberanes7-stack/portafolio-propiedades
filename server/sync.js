import { doorClient, extractItems } from './doorClient.js';
import { mapDoorProperties } from './propertyMapper.js';
import { writeCache } from './cache.js';

try {
  const payload = await doorClient.listProperties();
  const cache = await writeCache(mapDoorProperties(extractItems(payload)));
  console.log(`Door sync complete: ${cache.properties.length} properties`);
} catch (error) {
  console.error('Door sync failed:', error.message);
  process.exitCode = 1;
}
