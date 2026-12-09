// ABOUTME: Copies Relate's WebAssembly engine files, unchanged, into public/relate for runtime loading.
// ABOUTME: Follows Relate's browser guide: relate.js, relate_bg.wasm, trap.js and snippets/ side by side.
import { cpSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const from = join('node_modules', '@relate', 'relate-wasm');
const to = join('public', 'relate');
mkdirSync(to, { recursive: true });
for (const f of ['relate.js', 'relate_bg.wasm', 'trap.js', 'snippets']) {
  cpSync(join(from, f), join(to, f), { recursive: true });
}
console.log(`copied the Relate engine to ${to}`);
