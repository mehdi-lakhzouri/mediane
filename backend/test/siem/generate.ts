import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { generatedArtifacts, WAZUH_DIR } from './siem-artifacts';

/** `npm run siem:artifacts`: rewrites the generated files under deploy/wazuh/. */
for (const [path, content] of Object.entries(generatedArtifacts())) {
  const target = join(WAZUH_DIR, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content, 'utf8');
  console.log(`wrote deploy/wazuh/${path}`);
}
