// Writes release/latest.yml for electron-updater (generic provider).
import { createHash } from 'crypto';
import { readFileSync, statSync, writeFileSync } from 'fs';
import { basename, dirname, join } from 'path';

const [installer, version] = process.argv.slice(2);
const sha512 = createHash('sha512').update(readFileSync(installer)).digest('base64');
const size = statSync(installer).size;
const name = basename(installer);
const yml = `version: ${version}
files:
  - url: ${name}
    sha512: ${sha512}
    size: ${size}
path: ${name}
sha512: ${sha512}
releaseDate: '${new Date().toISOString()}'
`;
writeFileSync(join(dirname(installer), 'latest.yml'), yml);
console.log(`Wrote latest.yml for ${name} (${size} bytes)`);
