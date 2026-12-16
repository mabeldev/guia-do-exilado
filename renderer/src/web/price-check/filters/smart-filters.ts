import type { PricePlan, StatFilter } from './interfaces';

// Trade supports a single total for attributes. Flat attack damage needs a weighted group.
function groupStats(stats: StatFilter[], range: number): StatFilter[] {
  const physical = ['explicit.stat_3032590688', 'implicit.stat_3032590688'];
  const elemental = [
    'explicit.stat_1573130764',
    'implicit.stat_1573130764',
    'explicit.stat_4067062424',
    'explicit.stat_1754445556',
    'implicit.stat_1754445556',
  ];
  const chaos = ['explicit.stat_674553446'];
  const damage: Record<'physical' | 'elemental' | 'chaos', StatFilter[]> = {
    physical: [],
    elemental: [],
    chaos: [],
  };
  const attrs: StatFilter[] = [];
  let total = 0;
  for (const r of stats) {
    if (
      r.kind !== 'stat' ||
      ['pseudo', 'rune'].includes(r.tag) ||
      r.value == null ||
      !Number.isFinite(r.value)
    )
      continue;
    const key = (r.key || '').toLowerCase();
    const attributes =
      /^# to (strength|dexterity|intelligence)( and (strength|dexterity|intelligence))?$/.exec(key);
    if (attributes || key === '# to all attributes') {
      total += r.value * (!attributes ? 3 : attributes[2] ? 2 : 1);
      attrs.push(r);
    }
    const id = r.alt || r.tradeId;
    if (physical.includes(id)) damage.physical.push(r);
    if (elemental.includes(id)) damage.elemental.push(r);
    if (chaos.includes(id)) damage.chaos.push(r);
  }
  const extra: StatFilter[] = [];
  const consumed = new Set<StatFilter>();
  function add(
    name: string,
    label: string,
    value: number,
    sources: StatFilter[],
    weights?: string[],
  ) {
    if (!(value > 0)) return;
    const key = 'pseudo.pseudo_' + name;
    sources.forEach((r) => consumed.add(r));
    extra.push({
      key,
      kind: 'stat',
      tradeId: key,
      tag: 'pseudo',
      text: '+' + value + ' ' + label,
      value,
      enabled: false,
      min: smartMinimum(value, range),
      max: null,
      weights,
      sourceCount: sources.length,
    });
  }
  if (attrs.length) add('total_attributes', 'total to Attributes', total, attrs);
  function attack(type: string, sources: StatFilter[], ids: string[]) {
    const value = sources.reduce((sum, r) => sum + (r.value ?? 0), 0);
    add(
      'adds_' + type + 'damage_to_attacks',
      type.replace('_', ' ') + 'damage to Attacks (avg)',
      value,
      sources,
      ids,
    );
  }
  if (damage.chaos.length) {
    attack(
      '',
      [...damage.physical, ...damage.elemental, ...damage.chaos],
      [...physical, ...elemental, ...chaos],
    );
  } else {
    attack('physical_', damage.physical, physical);
    attack('elemental_', damage.elemental, elemental);
  }
  return [
    ...extra,
    ...stats.map((r) =>
      consumed.has(r) ||
      (total > 0 &&
        /^pseudo\.pseudo_total_(strength|dexterity|intelligence|all_attributes)$/.test(r.tradeId))
        ? { ...r, hidden: true, enabled: false }
        : r,
    ),
  ];
}

export function smartMinimum(value: number, range: number) {
  const factor = Number.isInteger(value) ? 1 : 100;
  return Math.round((value * (100 - range) * factor) / 100) / factor;
}

export function suggestFilters(plan: PricePlan, range: number): PricePlan | null {
  if (
    !plan.category ||
    plan.mode !== 'search' ||
    plan.statsIgnored ||
    plan.preset !== 'pseudo' ||
    !['Rare', 'Magic'].includes(plan.rarity) ||
    plan.filters?.unidentified ||
    plan.reason === 'price.r.unidentified' ||
    !/^(armour\.|accessory\.|weapon\.|jewel$)/.test(plan.category)
  )
    return null;

  const rows = groupStats(plan.stats, range);
  const jewel = plan.category === 'jewel';
  const caster = /^weapon\.(wand|staff|sceptre)$/.test(plan.category);
  const props = new Set(rows.filter((x) => x.kind === 'prop').map((x) => x.propKey));
  const categories: [string, RegExp][] = [
    ['elemental', /total_elemental_resistance|to (?:all |fire|lightning|cold).*resistance/],
    ['chaos', /total_chaos_resistance|to chaos resistance/],
    ['life', /total_life|to maximum life$/],
    ['mana', /total_mana|to maximum mana$/],
    ['move', /increased_movement_speed|increased movement speed$/],
    ['attributes', /total_(all_)?attributes|to all attributes/],
    ...['strength', 'dexterity', 'intelligence'].map((a): [string, RegExp] => [
      a,
      new RegExp('total_' + a + '|to ' + a + '$'),
    ]),
  ];
  function group(row: StatFilter) {
    const key = (row.key || '').toLowerCase();
    if (row.kind === 'prop' && row.propKey)
      return /^(p|e)?dps$/.test(row.propKey) ? 'damage' : row.propKey;
    return categories.find(([, pattern]) => pattern.test(key))?.[0] || row.tradeId;
  }
  // Tier counts and tag weights are not exposed by the Guide. Use the best
  // contributing affix for a pseudo and scale by its combined magnitude.
  function quality(row: StatFilter) {
    const tier = row.tier && row.tier > 0 ? Math.max(0.2, 2 - 0.24 * (row.tier - 1)) : 1;
    return tier + 0.5 * Math.max(0, Math.min(1, row.roll ?? 0.5));
  }
  const candidates: { row: StatFilter; id: string; score: number }[] = [];
  const pseudo = new Set(rows.filter((r) => r.tag === 'pseudo' && !r.hidden).map(group));
  for (const row of rows) {
    if (
      row.hidden ||
      row.tag === 'rune' ||
      row.tag === 'skill' ||
      (row.kind !== 'prop' && !row.tradeId)
    )
      continue;
    const key = (row.key || '').toLowerCase();
    const id = group(row);
    const v = row.value ?? 0;
    if ((row.value != null && v <= 0) || (row.tag !== 'pseudo' && pseudo.has(id))) continue;
    let score = quality(row);
    if (row.tag === 'pseudo') {
      const sources = rows.filter(
        (r) => r.kind === 'stat' && r.tag !== 'pseudo' && group(r) === id,
      );
      if (sources.length) score = Math.max(...sources.map(quality));
    }
    const scale = (target: number, base = 1) => base + Math.min(2, (v || 0) / target);
    if (row.weights) score += 2.8 + Math.min(2, v / 25);
    else if (row.kind === 'prop') {
      if (id === 'damage') {
        if (caster) continue;
        const total = rows.find((r) => r.propKey === 'dps')?.value || v;
        const dominant = rows.find(
          (r) => ['pdps', 'edps'].includes(r.propKey ?? '') && (r.value ?? 0) >= total * 0.75,
        );
        if (row.propKey !== (dominant?.propKey || 'dps')) continue;
        score += scale(350, 2);
      } else if (['ar', 'ev', 'es', 'ward'].includes(id)) {
        const chest = plan.category === 'armour.chest';
        score += scale((id === 'es' ? 140 : 450) * (chest ? 2.5 : 1), id === 'es' ? 1.25 : 1);
      } else if (id === 'spirit') score += scale(60, 2);
      else if (id === 'block') score += scale(30);
      else continue;
    } else if (id === 'elemental') score += scale(35, 1.25);
    else if (id === 'chaos') score += scale(24, 1.25);
    else if (id === 'life') score += scale(90, 1.1);
    else if (id === 'mana') score += scale(120, caster ? 1.3 : 0.7);
    else if (id === 'move') score += scale(25, 2);
    else if (id === 'attributes') score = 0.5 + v / 25 + ((row.sourceCount ?? 0) > 1 ? 1.3 : 0);
    else if (['strength', 'dexterity', 'intelligence'].includes(id)) score += scale(30);
    else if (
      /regenerat|stun threshold|light radius|on kill|reduced attribute requirements/.test(key)
    )
      continue;
    else if (/level.*skill|skill.*level|additional (?:arrow|projectile)|charm slot/.test(key))
      score += 3;
    else if (/jewel.*radius|radius.*jewel/.test(key)) score += 2;
    else if (/rarity of items|spirit/.test(key)) {
      if (props.has('spirit') && /spirit/.test(key)) continue;
      score += 2;
    } else if (/energy shield|armour|evasion/.test(key)) {
      if (
        (props.has('es') && /energy shield/.test(key)) ||
        (props.has('ar') && /armour/.test(key)) ||
        (props.has('ev') && /evasion/.test(key))
      )
        continue;
      score += 1.8;
    } else if (
      /attack speed|physical damage|adds .*damage|elemental damage/.test(key) &&
      (props.has('dps') || props.has('pdps')) &&
      !caster &&
      !/spells/.test(key)
    )
      continue;
    else if (
      /critical|speed|damage|penetrat|extra |multiplier|maximum .*resistance|maximum life|projectile|block/.test(
        key,
      )
    )
      score += 1.8;
    else if (jewel || row.origin === 'fractured' || row.origin === 'corrupted') score += 1;
    if (score >= 3) candidates.push({ row, id, score });
  }
  const picks = new Map<string, StatFilter>();
  for (const { id, row } of candidates.sort((a, b) => b.score - a.score)) {
    if (!picks.has(id)) picks.set(id, row);
    if (picks.size === 4) break;
  }
  // Keep native selection when we cannot identify a meaningful comparison.
  if (!picks.size && !rows.some((r) => r.sourceCount)) return plan;
  const selected = new Set(picks.values());
  return {
    ...plan,
    smartComparison: true,
    stats: rows.map((r) => {
      const enabled = selected.has(r) || (!picks.size && !!r.sourceCount);
      const min =
        r.kind === 'stat' &&
        r.value != null &&
        r.value > 0 &&
        r.min != null &&
        r.option == null &&
        !/charm slot|pseudo_number_of_/i.test(r.key)
          ? smartMinimum(r.value, range)
          : r.min;
      return { ...r, enabled, min };
    }),
  };
}
