import fs from 'node:fs';
import path from 'node:path';

// Keep only tier levels and tags in the renderer. Group each base separately
// so the same family on several armour bases doesn't inflate the tier count.
export function priceTiers() {
  const dir = path.resolve(import.meta.dirname, '../renderer/public/data/craft');
  const index = {};
  const names = {
    body: 'chest',
    quarterstaff: 'warstaff',
    axe1: 'oneaxe',
    axe2: 'twoaxe',
    mace1: 'onemace',
    mace2: 'twomace',
    sword1: 'onesword',
    sword2: 'twosword',
  };
  for (const file of fs.readdirSync(dir).sort()) {
    if (!file.endsWith('.json') || file === 'index.json') continue;
    const { kind, mods } = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    const byText = (index[names[kind] ?? kind] ??= {});
    for (const family of Object.values(Object.groupBy(mods, (m) => m.fam))) {
      const levels = family.map((m) => m.lvl).sort((a, b) => b - a);
      for (const m of family) {
        // Keep a hybrid affix under its full multi-line key, not as two independent rolls.
        if (!m.en) continue;
        const key = m.en
          .toLowerCase()
          .replace(/\(\d+(?:\.\d+)?[—–-]\d+(?:\.\d+)?\)|\d+(?:\.\d+)?/g, '#')
          .replace(/^\+/gm, '');
        if (!byText[key] || levels.length > byText[key][0].length)
          byText[key] = [levels, m.tags ?? []];
      }
    }
  }
  return index;
}
