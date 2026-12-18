// 確認每個語言檔都是合法 JSON，且鍵值與 en.json 完全一致。
import { readFileSync, readdirSync } from 'node:fs';
const dir = new URL('../i18n/', import.meta.url);
const base = JSON.parse(readFileSync(new URL('en.json', dir), 'utf8'));
const baseKeys = Object.keys(base).sort();
let failed = false;
for (const f of readdirSync(dir).filter(f => f.endsWith('.json'))) {
  const d = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
  const keys = Object.keys(d);
  const missing = baseKeys.filter(k => !(k in d));
  const extra = keys.filter(k => !(k in base));
  const empty = keys.filter(k => !String(d[k]).trim());
  if (missing.length || extra.length || empty.length) {
    failed = true;
    console.error(`${f}: missing=${missing} extra=${extra} empty=${empty}`);
  } else console.log(`${f}: ok (${keys.length})`);
}
process.exit(failed ? 1 : 0);
