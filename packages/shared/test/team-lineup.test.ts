import { describe, expect, it } from 'vitest';
import {
  CHARACTERS,
  DEFAULT_TEAM_SIZE,
  EMPTY_SLOT_OVR,
  FIT_FACTOR,
  FORMATIONS,
  FORMATION_IDS,
  INITIAL_BUDGET,
  LEGACY_ROOM_PROFILE,
  MAX_ROSTER,
  STARTERS,
  TEAM_FORMATIONS,
  TEAM_SIZES,
  TEAM_SIZE_PROFILES,
  autoLineupFor,
  availableTeamSizes,
  computeLineupProfile,
  defaultFormationId,
  effectiveOvr,
  formationsFor,
  getCharacter,
  isTeamSize,
  migrateLegacyLineup,
  mulberry32,
  ovrFor,
  positionFit,
  resolveFormationId,
  shuffle,
  synergyBonusPct,
  validateLineup,
  type Character,
  type FormationId,
  type Position,
  type TeamSize,
} from '../src';

const pick = (id: string): Character => getCharacter(id);
/** Personagem de uma posição principal, sem posições secundárias (encaixe previsível). */
const pure = (position: Position, skip = 0): Character => {
  const list = CHARACTERS.filter((c) => c.position === position && c.secondaryPositions.length === 0);
  const found = list[skip];
  if (!found) throw new Error(`sem personagem puro ${position}`);
  return found;
};
const ids = (list: readonly Character[]): string[] => list.map((c) => c.id);
const listsGol = (c: Character): boolean => c.position === 'GOL' || c.secondaryPositions.includes('GOL');
const toChars = (lineup: readonly (string | null)[]): (Character | null)[] => lineup.map((id) => (id ? pick(id) : null));

describe('tamanhos de equipe e orçamento', () => {
  it('elencos 6, 8 e 13: titulares + reservas', () => {
    expect(TEAM_SIZES).toEqual([5, 7, 11]);
    expect(DEFAULT_TEAM_SIZE).toBe(5);
    const expected = { 5: [5, 1, 6], 7: [7, 1, 8], 11: [11, 2, 13] } as const;
    for (const size of TEAM_SIZES) {
      const p = TEAM_SIZE_PROFILES[size];
      expect([p.starters, p.reserves, p.roster]).toEqual(expected[size]);
      expect(p.starters + p.reserves).toBe(p.roster);
      expect(p.starters).toBe(size);
    }
  });

  it('orçamento proporcional à economia do Marco 1 (100 M para 7 personagens): 86, 114 e 186', () => {
    expect(TEAM_SIZES.map((s) => TEAM_SIZE_PROFILES[s].initialBudget)).toEqual([86, 114, 186]);
    for (const size of TEAM_SIZES) {
      const p = TEAM_SIZE_PROFILES[size];
      expect(p.initialBudget).toBe(Math.round((INITIAL_BUDGET / MAX_ROSTER) * p.roster));
      expect(Number.isInteger(p.initialBudget)).toBe(true);
    }
  });

  it('limites de participantes: 7, 7 e 4, e a fila inteira cabe no catálogo', () => {
    expect(TEAM_SIZES.map((s) => TEAM_SIZE_PROFILES[s].maxParticipants)).toEqual([7, 7, 4]);
    for (const size of TEAM_SIZES) {
      const p = TEAM_SIZE_PROFILES[size];
      expect(p.maxParticipants * p.roster).toBeLessThanOrEqual(CHARACTERS.length);
    }
  });

  it('availableTeamSizes respeita o limite de cada tamanho', () => {
    expect(availableTeamSizes(2)).toEqual([5, 7, 11]);
    expect(availableTeamSizes(4)).toEqual([5, 7, 11]);
    expect(availableTeamSizes(5)).toEqual([5, 7]);
    expect(availableTeamSizes(7)).toEqual([5, 7]);
    expect(availableTeamSizes(8)).toEqual([]);
  });

  it('sala antiga continua 5 titulares + 2 reservas e 100 M; constantes do Marco 1 intactas', () => {
    expect(LEGACY_ROOM_PROFILE).toMatchObject({ teamSize: 5, starters: 5, reserves: 2, roster: 7, initialBudget: 100 });
    expect([STARTERS, MAX_ROSTER, INITIAL_BUDGET]).toEqual([5, 7, 100]);
    expect(isTeamSize(7)).toBe(true);
    expect(isTeamSize(6)).toBe(false);
    expect(isTeamSize('5')).toBe(false);
  });
});

describe('formações: validação matemática', () => {
  it('as 9 formações somam (tamanho - 1) jogadores de linha, com goleiro e ao menos 1 por linha', () => {
    expect(FORMATION_IDS).toHaveLength(9);
    for (const id of FORMATION_IDS) {
      const f = TEAM_FORMATIONS[id];
      const [d, m, a] = id.split('-').map(Number);
      expect([f.defenders, f.midfielders, f.attackers]).toEqual([d, m, a]);
      expect(f.defenders + f.midfielders + f.attackers).toBe(f.teamSize - 1);
      expect(f.slots).toHaveLength(f.teamSize);
      expect(f.slots[0]).toBe('GOL');
      expect(f.slots.filter((s) => s === 'GOL')).toHaveLength(1);
      expect(f.slots.filter((s) => s === 'ZAG')).toHaveLength(f.defenders);
      expect(f.slots.filter((s) => s === 'MEI')).toHaveLength(f.midfielders);
      expect(f.slots.filter((s) => s === 'ATA')).toHaveLength(f.attackers);
      expect(Math.min(f.defenders, f.midfielders, f.attackers)).toBeGreaterThanOrEqual(1);
      expect(f.slots).not.toContain('LIVRE');
    }
  });

  it('cada tamanho tem exatamente 3 formações, uma por orientação', () => {
    for (const size of TEAM_SIZES) {
      const list = formationsFor(size);
      expect(list).toHaveLength(3);
      expect(list.map((f) => f.style)).toEqual(['equilibrada', 'defensiva', 'ofensiva']);
      expect(FORMATION_IDS.filter((id) => TEAM_FORMATIONS[id].teamSize === size)).toHaveLength(3);
    }
  });

  it('orientação de cada formação conforme definido', () => {
    const style = Object.fromEntries(FORMATION_IDS.map((id) => [id, TEAM_FORMATIONS[id].style]));
    expect(style).toEqual({
      '1-2-1': 'equilibrada',
      '2-1-1': 'defensiva',
      '1-1-2': 'ofensiva',
      '2-2-2': 'equilibrada',
      '3-2-1': 'defensiva',
      '2-3-1': 'ofensiva',
      '4-4-2': 'equilibrada',
      '3-4-3': 'defensiva',
      '4-3-3': 'ofensiva',
    });
  });

  it('preserva os multiplicadores numéricos do Marco 1', () => {
    for (const id of FORMATION_IDS) {
      const f = TEAM_FORMATIONS[id];
      const legacy = FORMATIONS[f.style];
      expect([f.attack, f.mid, f.defense]).toEqual([legacy.attack, legacy.mid, legacy.defense]);
    }
    expect([FORMATIONS.ofensiva.attack, FORMATIONS.ofensiva.defense]).toEqual([1.04, 0.97]);
    expect([FORMATIONS.defensiva.attack, FORMATIONS.defensiva.defense]).toEqual([0.97, 1.04]);
  });

  it('resolveFormationId aceita ids antigos e rejeita formação de outro tamanho', () => {
    expect(resolveFormationId('equilibrada', 5)).toBe('1-2-1');
    expect(resolveFormationId('defensiva', 5)).toBe('2-1-1');
    expect(resolveFormationId('ofensiva', 5)).toBe('1-1-2');
    expect(resolveFormationId('ofensiva', 11)).toBe('4-3-3');
    expect(resolveFormationId('4-4-2', 11)).toBe('4-4-2');
    expect(resolveFormationId('4-4-2', 5)).toBeNull();
    expect(resolveFormationId('xyz', 5)).toBeNull();
    expect(resolveFormationId(undefined, 7)).toBeNull();
    for (const size of TEAM_SIZES) expect(TEAM_FORMATIONS[defaultFormationId(size)].style).toBe('equilibrada');
  });
});

describe('encaixe de posição: 100% / 90% / 50%', () => {
  const zag = pure('ZAG');
  const mei = pure('MEI');
  const ata = pure('ATA');
  const gol = pure('GOL');

  it('posição principal e secundária valem 100%', () => {
    const withSecondary = CHARACTERS.find((c) => c.secondaryPositions.length > 0);
    expect(withSecondary).toBeDefined();
    const c = withSecondary as Character;
    expect(positionFit(c, c.position)).toBe('NATURAL');
    for (const sec of c.secondaryPositions) {
      expect(positionFit(c, sec)).toBe('NATURAL');
      expect(effectiveOvr(c, sec)).toBe(ovrFor(c.attributes, sec));
    }
  });

  it('ZAG↔MEI e MEI↔ATA são vizinhas (90%)', () => {
    expect(positionFit(zag, 'MEI')).toBe('NEIGHBOR');
    expect(positionFit(mei, 'ZAG')).toBe('NEIGHBOR');
    expect(positionFit(mei, 'ATA')).toBe('NEIGHBOR');
    expect(positionFit(ata, 'MEI')).toBe('NEIGHBOR');
    expect(effectiveOvr(mei, 'ATA')).toBe(Math.round(ovrFor(mei.attributes, 'ATA') * 0.9));
  });

  it('ZAG↔ATA são distantes (50%)', () => {
    expect(positionFit(zag, 'ATA')).toBe('DISTANT');
    expect(positionFit(ata, 'ZAG')).toBe('DISTANT');
    expect(effectiveOvr(ata, 'ZAG')).toBe(Math.round(ovrFor(ata.attributes, 'ZAG') * 0.5));
  });

  it('goleiro na linha vale 50%; jogador de linha no gol também (improviso)', () => {
    for (const slot of ['ZAG', 'MEI', 'ATA'] as const) {
      expect(positionFit(gol, slot)).toBe('DISTANT');
      expect(effectiveOvr(gol, slot)).toBe(Math.round(ovrFor(gol.attributes, slot) * 0.5));
    }
    expect(positionFit(ata, 'GOL')).toBe('DISTANT');
    expect(positionFit(mei, 'GOL')).toBe('DISTANT');
  });

  it('fatores configurados', () => {
    expect(FIT_FACTOR).toEqual({ NATURAL: 1, NEIGHBOR: 0.9, DISTANT: 0.5 });
  });
});

describe('perfil do time e sinergia', () => {
  const natural = [pure('GOL'), pure('ZAG'), pure('MEI'), pure('MEI', 1), pure('ATA')];

  it('posição vizinha e posição vazia não penalizam a sinergia', () => {
    const neighbor = [pure('GOL'), pure('MEI', 2), pure('MEI'), pure('MEI', 1), pure('ATA')]; // MEI no slot ZAG
    const p = computeLineupProfile(neighbor, '1-2-1');
    expect(p.warnings.map((w) => w.code)).toEqual(['POSITION_NEIGHBOR']);
    expect(p.warnings.every((w) => !w.penalizesSynergy)).toBe(true);
    expect(p.synergyPct).toBe(synergyBonusPct(neighbor));

    const empty = computeLineupProfile([pure('GOL'), pure('ZAG'), pure('MEI'), null, pure('ATA')], '1-2-1');
    expect(empty.warnings.map((w) => w.code)).toEqual(['EMPTY_SLOT']);
    expect(empty.synergyPct).toBe(synergyBonusPct([pure('GOL'), pure('ZAG'), pure('MEI'), pure('ATA')]));
  });

  it('cada posição distante tira 2 pontos de sinergia, com limite de -4', () => {
    const one = [pure('GOL'), pure('ATA', 1), pure('MEI'), pure('MEI', 1), pure('ATA')]; // ATA no slot ZAG
    const two = [pure('GOL'), pure('ATA', 1), pure('MEI'), pure('MEI', 1), pure('ZAG')]; // + ZAG no slot ATA
    const base = (l: Character[]) => synergyBonusPct(l);
    const p1 = computeLineupProfile(one, '1-2-1');
    const p2 = computeLineupProfile(two, '1-2-1');
    expect(p1.warnings.filter((w) => w.penalizesSynergy)).toHaveLength(1);
    expect(p1.synergyPct).toBe(Math.max(-4, Math.min(8, base(one) - 2)));
    expect(p2.warnings.filter((w) => w.penalizesSynergy)).toHaveLength(2);
    expect(p2.synergyPct).toBe(Math.max(-4, Math.min(8, base(two) - 4)));
    // quatro ocorrências distantes ainda custam no máximo 4
    const many = [pure('ATA', 2), pure('ATA', 1), pure('GOL'), pure('GOL', 1), pure('ZAG')]; // gol improvisado, ZAG←ATA, MEI←GOL x2, ATA←ZAG
    const pm = computeLineupProfile(many, '1-2-1');
    expect(pm.warnings.filter((w) => w.penalizesSynergy).length).toBeGreaterThanOrEqual(4);
    expect(pm.synergyPct).toBe(Math.max(-4, Math.min(8, base(many) - 4)));
  });

  it('goleiro na linha e goleiro improvisado têm código próprio e penalizam', () => {
    const gkInField = computeLineupProfile([pure('GOL'), pure('GOL', 1), pure('MEI'), pure('MEI', 1), pure('ATA')], '1-2-1');
    expect(gkInField.warnings.find((w) => w.code === 'GOALKEEPER_IN_FIELD')?.penalizesSynergy).toBe(true);
    const improvised = computeLineupProfile([pure('ATA', 1), pure('ZAG'), pure('MEI'), pure('MEI', 1), pure('ATA')], '1-2-1');
    const w = improvised.warnings.find((x) => x.code === 'IMPROVISED_GOALKEEPER');
    expect(w).toMatchObject({ slot: 'GOL', index: 0, penalizesSynergy: true });
  });

  it('em todas as 9 formações, cada linha é a média dos jogadores dela × multiplicador da formação', () => {
    const rng = mulberry32(99);
    for (const id of FORMATION_IDS) {
      const f = TEAM_FORMATIONS[id];
      const roster = shuffle(CHARACTERS, rng).slice(0, TEAM_SIZE_PROFILES[f.teamSize].roster);
      const lineup = toChars(autoLineupFor(roster, id));
      const p = computeLineupProfile(lineup, id);
      const line = (pos: Position) => {
        const v = f.slots.flatMap((slot, i) => (slot === pos ? [effectiveOvr(lineup[i] as Character, slot)] : []));
        return v.reduce((a, b) => a + b, 0) / v.length;
      };
      expect(p.defense).toBe(Math.round(line('ZAG') * f.defense * 10) / 10);
      expect(p.mid).toBe(Math.round(line('MEI') * f.mid * 10) / 10);
      expect(p.attack).toBe(Math.round(line('ATA') * f.attack * 10) / 10);
      expect(p.formation).toBe(id);
    }
  });

  it('ofensiva eleva o ataque e reduz a defesa em relação à equilibrada, com os mesmos jogadores por linha', () => {
    const lineup = [pure('GOL'), pure('ZAG'), pure('MEI'), pure('MEI', 1), pure('ATA')];
    const bal = computeLineupProfile(lineup, '1-2-1');
    const raw = bal.attack / 1;
    expect(raw).toBeGreaterThan(0);
    // multiplicadores do Marco 1: +4% ataque / -3% defesa
    expect(TEAM_FORMATIONS['1-1-2'].attack / TEAM_FORMATIONS['1-2-1'].attack).toBeCloseTo(1.04, 5);
    expect(TEAM_FORMATIONS['1-1-2'].defense / TEAM_FORMATIONS['1-2-1'].defense).toBeCloseTo(0.97, 5);
    expect(TEAM_FORMATIONS['2-1-1'].defense).toBeGreaterThan(TEAM_FORMATIONS['1-2-1'].defense);
  });

  it('defesa, meio e ataque são médias das linhas; slot vazio vale 30', () => {
    const lineup = toChars(autoLineupFor(Object.values(natural), '1-2-1'));
    const p = computeLineupProfile(lineup, '1-2-1');
    const [g, z, m1, m2, a] = lineup as Character[];
    expect(p.gk).toBe(Math.round(effectiveOvr(g as Character, 'GOL') * 10) / 10);
    expect(p.defense).toBe(Math.round(effectiveOvr(z as Character, 'ZAG') * 10) / 10);
    expect(p.mid).toBe(Math.round(((effectiveOvr(m1 as Character, 'MEI') + effectiveOvr(m2 as Character, 'MEI')) / 2) * 10) / 10);
    expect(p.attack).toBe(Math.round(effectiveOvr(a as Character, 'ATA') * 10) / 10);
    const vazio = computeLineupProfile([null, null, null, null, null], '1-2-1');
    expect(vazio.gk).toBe(EMPTY_SLOT_OVR);
    expect(vazio.mid).toBe(EMPTY_SLOT_OVR);
  });

  it('bônus de universo respeita o teto de +7 e o total o teto de +8, mesmo com 7 ou 11 do mesmo universo', () => {
    const blueLock = CHARACTERS.filter((c) => c.animeId === 'blue-lock');
    expect(blueLock.length).toBe(8);
    const bonus = synergyBonusPct(blueLock);
    expect(bonus).toBeGreaterThanOrEqual(7);
    expect(bonus).toBeLessThanOrEqual(8);
    const ids7 = autoLineupFor(blueLock, '2-2-2');
    expect(computeLineupProfile(toChars(ids7), '2-2-2').synergyPct).toBeLessThanOrEqual(8);
  });
});

describe('goleiro: nunca bloqueia o jogo', () => {
  const noGk = CHARACTERS.filter((c) => !c.secondaryPositions.includes('GOL') && c.position !== 'GOL');
  const goalkeepers = CHARACTERS.filter((c) => c.position === 'GOL');

  it('linha no gol é proibido quando o elenco tem goleiro', () => {
    const roster = [pure('GOL'), pure('ZAG'), pure('MEI'), pure('MEI', 1), pure('ATA'), pure('ATA', 1)];
    const bad = [pure('ATA'), pure('ZAG'), pure('MEI'), pure('MEI', 1), pure('GOL')];
    expect(validateLineup(ids(bad), ids(roster), '1-2-1')).toMatch(/goleiro/);
    const good = [pure('GOL'), pure('ZAG'), pure('MEI'), pure('MEI', 1), pure('ATA')];
    expect(validateLineup(ids(good), ids(roster), '1-2-1')).toBeNull();
  });

  it('sem nenhum goleiro no elenco, o improviso de emergência é aceito e marcado', () => {
    const roster = [pure('ZAG'), pure('MEI'), pure('MEI', 1), pure('ATA'), pure('ATA', 1), pure('ZAG', 1)];
    const lineup = autoLineupFor(roster, '1-2-1');
    expect(lineup.every((id) => id !== null)).toBe(true);
    expect(validateLineup(lineup, ids(roster), '1-2-1')).toBeNull();
    const profile = computeLineupProfile(toChars(lineup), '1-2-1');
    expect(profile.warnings.some((w) => w.code === 'IMPROVISED_GOALKEEPER' && w.penalizesSynergy)).toBe(true);
  });

  it('rejeita id fora do elenco, repetido e tamanho errado (por formação)', () => {
    const roster = ids([pure('GOL'), pure('ZAG'), pure('MEI'), pure('MEI', 1), pure('ATA'), pure('ATA', 1)]);
    expect(validateLineup([roster[0] ?? null, roster[0] ?? null, null, null, null], roster, '1-2-1')).toMatch(/repetido/);
    expect(validateLineup(['x', null, null, null, null], roster, '1-2-1')).toMatch(/elenco/);
    expect(validateLineup([null, null], roster, '1-2-1')).toMatch(/5 posições/);
    expect(validateLineup(Array(5).fill(null), roster, '4-4-2')).toMatch(/11 posições/);
    expect(validateLineup(Array(11).fill(null), roster, '4-4-2')).toBeNull();
  });

  it('1000 elencos aleatórios, com e sem goleiro, em todos os tamanhos e formações: escalação sempre completa e válida', () => {
    const rng = mulberry32(2026);
    let withoutGk = 0;
    for (let i = 0; i < 1000; i++) {
      const size = TEAM_SIZES[i % 3] as TeamSize;
      const profile = TEAM_SIZE_PROFILES[size];
      const useNoGk = i % 2 === 0;
      const source = useNoGk ? noGk : CHARACTERS;
      const roster = shuffle(source, rng).slice(0, profile.roster);
      const formation = formationsFor(size)[i % 3]?.id as FormationId;
      const lineup = autoLineupFor(roster, formation);
      expect(lineup).toHaveLength(size);
      expect(lineup.every((id) => id !== null)).toBe(true);
      expect(new Set(lineup).size).toBe(size);
      expect(validateLineup(lineup, ids(roster), formation)).toBeNull();
      const hasGk = roster.some(listsGol);
      if (hasGk) expect(listsGol(pick(lineup[0] as string))).toBe(true);
      else withoutGk++;
    }
    expect(withoutGk).toBeGreaterThan(400);
    expect(goalkeepers).toHaveLength(7);
    expect(CHARACTERS.filter(listsGol).length).toBeGreaterThanOrEqual(7);
  });
});

describe('escalação automática', () => {
  it('é ótima: bate a força bruta na soma do OVR efetivo (5 jogadores, elenco de 6)', () => {
    const rng = mulberry32(7);
    const slots = TEAM_FORMATIONS['1-2-1'].slots;
    for (let t = 0; t < 25; t++) {
      const roster = shuffle(CHARACTERS, rng).slice(0, 6);
      const hasGk = roster.some(listsGol);
      let best = -1;
      const used = new Set<number>();
      const cur: number[] = [];
      const walk = (k: number, sum: number) => {
        if (k === slots.length) {
          best = Math.max(best, sum);
          return;
        }
        for (let i = 0; i < roster.length; i++) {
          if (used.has(i)) continue;
          const c = roster[i] as Character;
          if (slots[k] === 'GOL' && hasGk && !listsGol(c)) continue;
          used.add(i);
          cur[k] = i;
          walk(k + 1, sum + effectiveOvr(c, slots[k] as Position));
          used.delete(i);
        }
      };
      walk(0, 0);
      const got = autoLineupFor(roster, '1-2-1').reduce((s, id, k) => s + effectiveOvr(pick(id as string), slots[k] as Position), 0);
      expect(got).toBe(best);
    }
  });

  it('é determinística', () => {
    const roster = shuffle(CHARACTERS, mulberry32(11)).slice(0, 13);
    expect(autoLineupFor(roster, '4-3-3')).toEqual(autoLineupFor(roster, '4-3-3'));
  });

  it('elenco de 13 para 11 titulares roda rápido', () => {
    const roster = shuffle(CHARACTERS, mulberry32(3)).slice(0, 13);
    const t0 = Date.now();
    autoLineupFor(roster, '3-4-3');
    expect(Date.now() - t0).toBeLessThan(1500);
  });

  it('elenco incompleto deixa posições vazias em vez de falhar', () => {
    const roster = [pure('GOL'), pure('ZAG'), pure('MEI'), pure('ATA')];
    const lineup = autoLineupFor(roster, '1-2-1');
    expect(lineup.filter((id) => id === null)).toHaveLength(1);
    expect(validateLineup(lineup, ids(roster), '1-2-1')).toBeNull();
  });

  it('com goleiro no elenco, só ele ocupa o gol', () => {
    const roster = shuffle(CHARACTERS, mulberry32(5)).slice(0, 8);
    if (!roster.some(listsGol)) roster[0] = pure('GOL');
    const lineup = autoLineupFor(roster, '2-3-1');
    expect(listsGol(pick(lineup[0] as string))).toBe(true);
  });
});

describe('compatibilidade com o Marco 1 (migração de escalações antigas)', () => {
  const legacyRoster = ['blue-lock-gagamaru', 'blue-lock-rensuke-kunigami', 'blue-lock-sae-itoshi', 'blue-lock-rin-itoshi', 'blue-lock-meguru-bachira', 'naruto-naruto-uzumaki', 'dragon-ball-piccolo'].map(pick);

  it('migra escalação antiga para o layout novo de 5 mantendo os mesmos personagens', () => {
    const legacy = autoLineupFor(legacyRoster, '1-2-1');
    for (const [style, expected] of [['equilibrada', '1-2-1'], ['defensiva', '2-1-1'], ['ofensiva', '1-1-2']] as const) {
      const migrated = migrateLegacyLineup(legacy, style);
      expect(migrated.formation).toBe(expected);
      expect(new Set(migrated.lineup)).toEqual(new Set(legacy));
      expect(validateLineup(migrated.lineup, ids(legacyRoster), migrated.formation)).toBeNull();
    }
    expect(() => migrateLegacyLineup([null, null], 'equilibrada')).toThrow();
  });

  it('migração com o elenco completo: o goleiro do banco (inclusive Gaara, GOL secundário) entra no gol em vez de improvisar', () => {
    const gaara = pick('naruto-gaara');
    expect(gaara.secondaryPositions).toContain('GOL');
    const starters = [pure('ATA'), pure('ZAG'), pure('MEI'), pure('MEI', 1), pure('ATA', 1)]; // atacante no gol, sem goleiro entre os titulares
    const legacy = ids(starters);
    const roster = [...starters, gaara, pure('ATA', 2)];
    const sem = migrateLegacyLineup(legacy, 'ofensiva'); // sem o elenco: só reencaixa os titulares (improviso)
    expect(computeLineupProfile(toChars(sem.lineup), sem.formation).warnings.some((w) => w.code === 'IMPROVISED_GOALKEEPER')).toBe(true);
    const com = migrateLegacyLineup(legacy, 'ofensiva', roster);
    expect(com.formation).toBe('1-1-2');
    expect(com.lineup[0]).toBe(gaara.id);
    expect(com.lineup).toHaveLength(5);
    expect(new Set(com.lineup).size).toBe(5);
    expect(validateLineup(com.lineup, ids(roster), com.formation)).toBeNull();
    expect(computeLineupProfile(toChars(com.lineup), com.formation).warnings.some((w) => w.code === 'IMPROVISED_GOALKEEPER')).toBe(false);
    // com goleiro entre os titulares nada muda: o banco não é usado
    const withKeeper = [pure('GOL'), pure('ZAG'), pure('MEI'), pure('MEI', 1), pure('ATA')];
    const same = migrateLegacyLineup(ids(withKeeper), 'equilibrada', [...withKeeper, gaara]);
    expect(new Set(same.lineup)).toEqual(new Set(ids(withKeeper)));
  });

  it('migração aceita escalação incompleta', () => {
    const legacy = autoLineupFor(legacyRoster, '1-2-1');
    const partial = [legacy[0] ?? null, legacy[1] ?? null, null, legacy[3] ?? null, legacy[4] ?? null];
    const migrated = migrateLegacyLineup(partial, 'equilibrada');
    expect(migrated.lineup.filter((id) => id === null)).toHaveLength(1);
  });
});
