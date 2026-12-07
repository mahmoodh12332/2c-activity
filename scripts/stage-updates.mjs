// Copies the latest desktop installer + latest.yml into the admin panel's Hosting
// output (dist/browser/updates), so `firebase deploy --only hosting` publishes the
// update feed that installed desktop apps check: https://desktop-activity.web.app/updates
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const release = join(root, 'apps/desktop/release');
const target = join(root, 'apps/admin-web/dist/browser/updates');
const yml = join(release, 'latest.yml');

if (!existsSync(yml)) {
  console.log('No desktop release found (apps/desktop/release/latest.yml); deploying the admin panel only.');
  process.exit(0);
}
const exe = /path: (.+)/.exec(readFileSync(yml, 'utf8'))?.[1]?.trim();
if (!exe || !existsSync(join(release, exe))) {
  console.error(`latest.yml points to ${exe}, which is missing in apps/desktop/release.`);
  process.exit(1);
}
mkdirSync(target, { recursive: true });
copyFileSync(yml, join(target, 'latest.yml'));
copyFileSync(join(release, exe), join(target, exe));
console.log(`Staged desktop update ${exe} for Firebase Hosting /updates`);
