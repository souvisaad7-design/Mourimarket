// Writes one JSON file per interface language from src/i18n/messages.js (the single source of the texts).
// The site then loads only the language in use: Arabic up front, French / English / Hassaniya when chosen.
// Runs automatically before `npm run dev` and `npm run build`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { messages } from '../src/i18n/messages.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/i18n/generated');
fs.mkdirSync(dir, { recursive: true });
for (const [code, dict] of Object.entries(messages)) {
  fs.writeFileSync(path.join(dir, `${code}.json`), JSON.stringify(dict));
}
console.log(`i18n: wrote ${Object.keys(messages).join(', ')} to src/i18n/generated`);
