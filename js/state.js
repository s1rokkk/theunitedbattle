// Игровое состояние: валюта (Ноты), 4 типа паков, редкости, составы, баттлы

import { scheduleCloudSync } from './supabaseClient.js';

const LOCAL_STATE_KEY = 'united_battle_state_v1';

export const RARITY_META = {
  common: { label: 'Обычный', sellValue: 35, minOvr: 0, maxOvr: 69 },
  bronze: { label: 'Бронзовый', sellValue: 95, minOvr: 70, maxOvr: 77 },
  silver: { label: 'Серебристый', sellValue: 260, minOvr: 78, maxOvr: 85 },
  gold:   { label: 'Золотой', sellValue: 680, minOvr: 86, maxOvr: 99 },
};

export const PACKS = [
  {
    id: 'common',
    name: 'Обычный пак',
    tag: 'COMMON',
    emblem: '🎙️',
    price: 150,
    count: 3,
    desc: 'Базовый набор из 3 карточек. Отличный старт для наполнения коллекции.',
    oddsText: 'Обычн. 68% · Бронз. 24% · Серебр. 6.5% · Золот. 1.5%',
    weights: { common: 68, bronze: 24, silver: 6.5, gold: 1.5 },
    guarantee: null,
  },
  {
    id: 'bronze',
    name: 'Бронзовый пак',
    tag: 'BRONZE',
    emblem: '🎸',
    price: 400,
    count: 3,
    desc: '3 карточки с гарантией минимум 1 Бронзовой (OVR 70+) или выше.',
    oddsText: 'Обычн. 34% · Бронз. 46% · Серебр. 15% · Золот. 5%',
    weights: { common: 34, bronze: 46, silver: 15, gold: 5 },
    guarantee: ['bronze', 'silver', 'gold'],
  },
  {
    id: 'silver',
    name: 'Серебристый пак',
    tag: 'SILVER',
    emblem: '🎹',
    price: 900,
    count: 4,
    desc: '4 карточки с гарантией минимум 1 Серебристой (OVR 78+) или Золотой.',
    oddsText: 'Обычн. 12% · Бронз. 36% · Серебр. 38% · Золот. 14%',
    weights: { common: 12, bronze: 36, silver: 38, gold: 14 },
    guarantee: ['silver', 'gold'],
  },
  {
    id: 'gold',
    name: 'Золотой пак',
    tag: 'GOLD',
    emblem: '🏆',
    price: 2000,
    count: 5,
    desc: '5 элитных карточек и гарантированная Золотая (OVR 86+) с особой анимацией!',
    oddsText: 'Бронз. 18% · Серебр. 47% · Золот. 35% (1 гарантирована)',
    weights: { common: 0, bronze: 18, silver: 47, gold: 35 },
    guarantee: ['gold'],
  },
];

export const SQUAD_SLOTS = [
  { index: 0, name: 'Хедлайнер', bonusStat: 'ovr', bonusVal: 2, bonusLabel: '+2 OVR' },
  { index: 1, name: 'Мелодия', bonusStat: 'melody', bonusVal: 3, bonusLabel: '+3 МЕЛ' },
  { index: 2, name: 'Текст', bonusStat: 'lyrics', bonusVal: 3, bonusLabel: '+3 ТКС' },
  { index: 3, name: 'Инструментал', bonusStat: 'instrumental', bonusVal: 3, bonusLabel: '+3 ИНС' },
  { index: 4, name: 'Финал', bonusStat: 'ovr', bonusVal: 2, bonusLabel: '+2 OVR' },
];

export const BATTLE_TIERS = {
  easy:   { label: 'Квалификация', minOvr: 60, maxOvr: 76, winReward: 160, loseReward: 45 },
  medium: { label: 'Полуфинал',    minOvr: 72, maxOvr: 84, winReward: 320, loseReward: 85 },
  hard:   { label: 'Гранд-финал',  minOvr: 82, maxOvr: 95, winReward: 600, loseReward: 140 },
};

export const gameStore = {
  allCards: [],
  cardsById: new Map(),
  cardsByRarity: { common: [], bronze: [], silver: [], gold: [] },
  state: {
    notes: 1500,
    wins: 0,
    losses: 0,
    lastDailyClaim: 0,
    inventory: {}, // { cardId: count }
    squad: [null, null, null, null, null],
  },
};

export function initCardCatalog(cards) {
  gameStore.allCards = cards;
  gameStore.cardsById.clear();
  gameStore.cardsByRarity = { common: [], bronze: [], silver: [], gold: [] };
  for (const card of cards) {
    gameStore.cardsById.set(card.id, card);
    if (gameStore.cardsByRarity[card.rarity]) {
      gameStore.cardsByRarity[card.rarity].push(card);
    }
  }
}

export function loadLocalState() {
  try {
    const raw = localStorage.getItem(LOCAL_STATE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    gameStore.state = {
      notes: typeof parsed.notes === 'number' ? parsed.notes : 1500,
      wins: parsed.wins || 0,
      losses: parsed.losses || 0,
      lastDailyClaim: parsed.lastDailyClaim || 0,
      inventory: parsed.inventory || {},
      squad: Array.isArray(parsed.squad) && parsed.squad.length === 5
        ? parsed.squad
        : [null, null, null, null, null],
    };
  } catch {
    // keep defaults
  }
}

export function applyLoadedState(next) {
  if (!next) return;
  gameStore.state = {
    notes: typeof next.notes === 'number' ? next.notes : 1500,
    wins: next.wins || 0,
    losses: next.losses || 0,
    lastDailyClaim: next.lastDailyClaim || 0,
    inventory: next.inventory || {},
    squad: Array.isArray(next.squad) && next.squad.length === 5
      ? next.squad
      : [null, null, null, null, null],
  };
  saveState({ skipCloud: true });
}

export function saveState({ skipCloud = false } = {}) {
  try {
    localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(gameStore.state));
  } catch {
    // ignore storage errors
  }
  if (!skipCloud) {
    scheduleCloudSync(gameStore.state);
  }
}

function pickWeightedRarity(weights) {
  const entries = Object.entries(weights).filter(([, w]) => w > 0);
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let r = Math.random() * total;
  for (const [rarity, w] of entries) {
    r -= w;
    if (r <= 0) return rarity;
  }
  return entries[entries.length - 1][0];
}

function randomFrom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

export function openPack(packId) {
  const pack = PACKS.find((p) => p.id === packId);
  if (!pack) throw new Error('Пак не найден');
  if (gameStore.state.notes < pack.price) {
    throw new Error(`Недостаточно Нот! Нужно ${pack.price} 🎵`);
  }

  gameStore.state.notes -= pack.price;
  const pulled = [];

  for (let i = 0; i < pack.count; i++) {
    let rarity;
    if (i === pack.count - 1 && pack.guarantee) {
      // Гарантированный слот
      const allowed = pack.guarantee;
      const filteredWeights = {};
      for (const r of allowed) {
        filteredWeights[r] = pack.weights[r] || 1;
      }
      rarity = pickWeightedRarity(filteredWeights);
    } else {
      rarity = pickWeightedRarity(pack.weights);
    }

    const pool = gameStore.cardsByRarity[rarity];
    const card = randomFrom(pool && pool.length ? pool : gameStore.allCards);
    const prevQty = gameStore.state.inventory[card.id] || 0;
    gameStore.state.inventory[card.id] = prevQty + 1;
    pulled.push({ card, isNew: prevQty === 0 });
  }

  // Сортируем: лучшие карточки в конце (для драмы)
  pulled.sort((a, b) => a.card.ovr - b.card.ovr);
  saveState();
  return { pack, pulled };
}

export function canClaimDaily() {
  const dayMs = 24 * 60 * 60 * 1000;
  return Date.now() - (gameStore.state.lastDailyClaim || 0) >= dayMs;
}

export function claimDailyBonus() {
  if (!canClaimDaily()) return { ok: false, amount: 0 };
  const amount = 350;
  gameStore.state.notes += amount;
  gameStore.state.lastDailyClaim = Date.now();
  saveState();
  return { ok: true, amount };
}

export function countDuplicates() {
  let dupes = 0;
  for (const qty of Object.values(gameStore.state.inventory)) {
    if (qty > 1) dupes += qty - 1;
  }
  return dupes;
}

export function sellAllDuplicates() {
  let sold = 0;
  let earned = 0;
  for (const [cardId, qty] of Object.entries(gameStore.state.inventory)) {
    if (qty > 1) {
      const card = gameStore.cardsById.get(cardId);
      const extra = qty - 1;
      const price = card ? RARITY_META[card.rarity].sellValue : 35;
      sold += extra;
      earned += extra * price;
      gameStore.state.inventory[cardId] = 1;
    }
  }
  if (sold > 0) {
    gameStore.state.notes += earned;
    saveState();
  }
  return { sold, earned };
}

export function setSquadSlot(slotIndex, cardId) {
  if (slotIndex < 0 || slotIndex > 4) return;
  // Убираем дубликат из другого слота, если эта карточка уже в составе
  if (cardId) {
    gameStore.state.squad = gameStore.state.squad.map((id) => (id === cardId ? null : id));
  }
  gameStore.state.squad[slotIndex] = cardId || null;
  saveState();
}

export function autoFillBestSquad() {
  const owned = Object.keys(gameStore.state.inventory)
    .filter((id) => gameStore.state.inventory[id] > 0)
    .map((id) => gameStore.cardsById.get(id))
    .filter(Boolean)
    .sort((a, b) => b.ovr - a.ovr);

  const next = [null, null, null, null, null];
  for (let i = 0; i < 5 && i < owned.length; i++) {
    next[i] = owned[i].id;
  }
  gameStore.state.squad = next;
  saveState();
  return next;
}

export function computeSquadMetrics() {
  const cards = gameStore.state.squad
    .map((id, idx) => (id ? { card: gameStore.cardsById.get(id), slot: SQUAD_SLOTS[idx] } : null))
    .filter((x) => x && x.card);

  if (cards.length === 0) {
    return { count: 0, ovr: 0, chemistry: 0, melody: 0, lyrics: 0, instrumental: 0, chemBonus: 0 };
  }

  // Синергия за общие сезоны и общие страны
  const seasonCounts = {};
  const countryCounts = {};
  let sumOvr = 0;
  let sumMel = 0;
  let sumLyr = 0;
  let sumIns = 0;

  for (const { card, slot } of cards) {
    seasonCounts[card.season] = (seasonCounts[card.season] || 0) + 1;
    countryCounts[card.iso] = (countryCounts[card.iso] || 0) + 1;

    const mel = Math.min(99, card.stats.melody + (slot.bonusStat === 'melody' ? slot.bonusVal : 0));
    const lyr = Math.min(99, card.stats.lyrics + (slot.bonusStat === 'lyrics' ? slot.bonusVal : 0));
    const ins = Math.min(99, card.stats.instrumental + (slot.bonusStat === 'instrumental' ? slot.bonusVal : 0));
    const ovr = Math.min(99, card.ovr + (slot.bonusStat === 'ovr' ? slot.bonusVal : 0));

    sumOvr += ovr;
    sumMel += mel;
    sumLyr += lyr;
    sumIns += ins;
  }

  let chem = cards.length * 10; // база до 50% за полный состав
  for (const cnt of Object.values(seasonCounts)) {
    if (cnt >= 2) chem += (cnt - 1) * 12;
  }
  for (const cnt of Object.values(countryCounts)) {
    if (cnt >= 2) chem += (cnt - 1) * 15;
  }
  chem = Math.min(100, chem);
  const chemBonus = Math.floor(chem / 35); // +0..+2 к статам в баттле

  return {
    count: cards.length,
    ovr: Math.round(sumOvr / cards.length),
    chemistry: chem,
    chemBonus,
    melody: Math.round(sumMel / cards.length),
    lyrics: Math.round(sumLyr / cards.length),
    instrumental: Math.round(sumIns / cards.length),
  };
}

export function generateEnemySquad(difficulty) {
  const tier = BATTLE_TIERS[difficulty] || BATTLE_TIERS.easy;
  const pool = gameStore.allCards.filter((c) => c.ovr >= tier.minOvr && c.ovr <= tier.maxOvr);
  const source = pool.length >= 5 ? [...pool] : [...gameStore.allCards];
  const squad = [];
  for (let i = 0; i < 5; i++) {
    const idx = Math.floor(Math.random() * source.length);
    squad.push(source.splice(idx, 1)[0]);
  }
  return squad;
}
