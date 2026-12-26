import { getConfig, saveConfig } from './config.js';
import { sound } from './audio.js';
import {
  extractYouTubeId,
  getEmbedUrl,
  getYoutubeSearchUrl,
  getYtMusicSearchUrl,
  matchClipForCard,
  setCachedClip,
} from './clipMatcher.js';
import { playGoldWalkout } from './goldWalkout.js';
import {
  getAuthProfile,
  getAuthUser,
  initSupabase,
  isSupabaseConfigured,
  loadCloudProgress,
  pushCloudProgress,
  signInWithEmail,
  signOutUser,
  signUpWithEmail,
} from './supabaseClient.js';
import {
  applyLoadedState,
  autoFillBestSquad,
  BATTLE_TIERS,
  canClaimDaily,
  claimDailyBonus,
  computeSquadMetrics,
  countDuplicates,
  gameStore,
  generateEnemySquad,
  initCardCatalog,
  loadLocalState,
  openPack,
  PACKS,
  RARITY_META,
  saveState,
  sellAllDuplicates,
  setSquadSlot,
  SQUAD_SLOTS,
} from './state.js';

const PAGE_SIZE = 24;

let currentTab = 'packs';
let currentPage = 1;
let lastOpenedPackId = 'common';
let activeModalCard = null;
let activePickerSlot = null;
let authMode = 'login';
let battleState = null;

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getInitials(artist) {
  const clean = (artist || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase() || 'US';
}

function getEmblemGradient(card) {
  let hash = 0;
  const key = `${card.iso}-${card.season}-${card.artist}`;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  const h1 = Math.abs(hash) % 360;
  const h2 = (h1 + 52) % 360;
  return `linear-gradient(135deg, hsl(${h1} 72% 44%), hsl(${h2} 76% 32%))`;
}

function showToast(msg) {
  const stack = document.getElementById('toastStack');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s';
    setTimeout(() => el.remove(), 260);
  }, 2800);
}

// FIFA-style Card Renderer (OVR top-left, Flag directly beneath OVR, MEL/TXT/INS bottom)
export function renderCardHtml(card, { ownedCount = 1, showQty = true, extraClass = '' } = {}) {
  const missingClass = ownedCount <= 0 ? 'is-missing' : '';
  const qtyBadge = showQty && ownedCount > 1 ? `<span class="card-qty-badge">×${ownedCount}</span>` : '';
  return `
    <article class="song-card card--${card.rarity} ${missingClass} ${extraClass}" data-card-id="${esc(card.id)}" tabindex="0">
      <div class="card-top">
        <div class="card-rating-col">
          <div class="card-ovr">${card.ovr}</div>
          <div class="card-flag-wrap" title="${esc(card.countryRu)}">
            <img class="card-flag-img" src="https://flagcdn.com/w80/${esc(card.iso)}.png" alt="${esc(card.countryRu)}" loading="lazy" decoding="async" />
          </div>
        </div>
        <div class="card-meta-col">
          <span class="card-season-badge">S${card.season} · #${card.place}</span>
          ${qtyBadge}
        </div>
      </div>

      <div class="card-emblem" style="background:${getEmblemGradient(card)}">
        <span>${esc(getInitials(card.artist))}</span>
        <span class="card-play-dot" title="Смотреть клип">▶</span>
      </div>

      <div class="card-identity">
        <div class="card-artist" title="${esc(card.artist)}">${esc(card.artist)}</div>
        <div class="card-song" title="${esc(card.song)}">${esc(card.song)}</div>
      </div>

      <div class="card-divider"></div>

      <div class="card-stats">
        <div>
          <div class="card-stat-val">${card.stats.melody}</div>
          <div class="card-stat-label">Мелодия</div>
        </div>
        <div>
          <div class="card-stat-val">${card.stats.lyrics}</div>
          <div class="card-stat-label">Текст</div>
        </div>
        <div>
          <div class="card-stat-val">${card.stats.instrumental}</div>
          <div class="card-stat-label">Инструм.</div>
        </div>
      </div>
    </article>
  `;
}

function updateTopbar() {
  document.getElementById('notesBalance').textContent = gameStore.state.notes.toLocaleString('ru-RU');
  document.getElementById('dupeCount').textContent = String(countDuplicates());
  document.getElementById('winsCount').textContent = String(gameStore.state.wins);
  document.getElementById('lossesCount').textContent = String(gameStore.state.losses);

  const dailyBtn = document.getElementById('dailyBonusBtn');
  if (canClaimDaily()) {
    dailyBtn.disabled = false;
    dailyBtn.textContent = '🎁 Ежедневный бонус (+350 🎵)';
  } else {
    dailyBtn.disabled = true;
    dailyBtn.textContent = '✓ Бонус получен сегодня';
  }

  const user = getAuthUser();
  const profile = getAuthProfile();
  const dot = document.getElementById('authStatusDot');
  const label = document.getElementById('authBtnLabel');
  if (user) {
    dot.className = 'status-dot status-dot--cloud';
    label.textContent = profile?.username || user.email?.split('@')[0] || 'Профиль';
  } else {
    dot.className = 'status-dot status-dot--local';
    label.textContent = isSupabaseConfigured() ? 'Войти' : 'Локально';
  }
}

function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.nav__btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === tab);
  });
  document.querySelectorAll('.view').forEach((v) => {
    v.classList.toggle('is-active', v.id === `view-${tab}`);
  });

  if (tab === 'squad') renderSquad();
  if (tab === 'collection') renderCollection();
  if (tab === 'battle') updateBattleLobbyStatus();
}

// ==========================================
// PACKS SHOP & OPENING
// ==========================================
function renderPacksShop() {
  const grid = document.getElementById('packsGrid');
  grid.innerHTML = PACKS.map((p) => `
    <article class="pack-card">
      <div class="pack-card__visual pack-card__visual--${p.id}">
        <span class="pack-card__emblem">${p.emblem}</span>
        <span class="pack-card__tag">${p.tag}</span>
      </div>
      <h3>${esc(p.name)}</h3>
      <p>${esc(p.desc)}</p>
      <div class="pack-odds">${esc(p.oddsText)}</div>
      <button class="btn ${p.id === 'gold' ? 'btn--gold-solid' : 'btn--primary'} btn--full buy-pack-btn" data-pack-id="${p.id}" type="button">
        Открыть за ${p.price.toLocaleString('ru-RU')} 🎵
      </button>
    </article>
  `).join('');
}

async function handleOpenPack(packId) {
  try {
    const { pack, pulled } = openPack(packId);
    lastOpenedPackId = packId;
    updateTopbar();

    const goldPulls = pulled.filter((p) => p.card.rarity === 'gold');
    if (goldPulls.length > 0) {
      // Показываем особую золотую анимацию для лучшей золотой карточки из пака!
      const bestGold = goldPulls[goldPulls.length - 1].card;
      await playGoldWalkout(bestGold, renderCardHtml);
    } else {
      sound.playPackOpen();
    }

    const revealSection = document.getElementById('packRevealSection');
    document.getElementById('revealTitle').textContent = `${pack.name} открыт!`;
    const newCount = pulled.filter((p) => p.isNew).length;
    document.getElementById('revealSubtitle').textContent = `Новых карточек: ${newCount} из ${pulled.length}. Нажми на любую карточку для просмотра клипа.`;

    const grid = document.getElementById('revealCardsGrid');
    grid.innerHTML = pulled
      .map((item, idx) =>
        renderCardHtml(item.card, {
          ownedCount: gameStore.state.inventory[item.card.id] || 1,
          showQty: !item.isNew,
          extraClass: 'card-reveal-anim',
        }).replace('<article ', `<article style="animation-delay:${idx * 90}ms" `)
      )
      .join('');

    revealSection.classList.remove('is-hidden');
    revealSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (err) {
    showToast(err.message);
  }
}

// ==========================================
// COLLECTION (with debounce + pagination)
// ==========================================
function getFilteredCollection() {
  const q = document.getElementById('searchInput').value.trim().toLowerCase();
  const season = document.getElementById('seasonFilter').value;
  const rarity = document.getElementById('rarityFilter').value;
  const owned = document.getElementById('ownedFilter').value;
  const sort = document.getElementById('sortFilter').value;

  let list = gameStore.allCards.filter((c) => {
    if (season !== 'all' && String(c.season) !== season) return false;
    if (rarity !== 'all' && c.rarity !== rarity) return false;
    const qty = gameStore.state.inventory[c.id] || 0;
    if (owned === 'owned' && qty <= 0) return false;
    if (owned === 'missing' && qty > 0) return false;
    if (q) {
      const hay = `${c.artist} ${c.song} ${c.country} ${c.countryRu} ${c.city}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sorters = {
    'ovr-desc': (a, b) => b.ovr - a.ovr || a.season - b.season,
    'season-asc': (a, b) => a.season - b.season || a.place - b.place,
    'season-desc': (a, b) => b.season - a.season || a.place - b.place,
    'melody-desc': (a, b) => b.stats.melody - a.stats.melody,
    'lyrics-desc': (a, b) => b.stats.lyrics - a.stats.lyrics,
    'instrumental-desc': (a, b) => b.stats.instrumental - a.stats.instrumental,
  };
  list.sort(sorters[sort] || sorters['ovr-desc']);
  return list;
}

function renderCollection() {
  const ownedUnique = Object.values(gameStore.state.inventory).filter((q) => q > 0).length;
  document.getElementById('collectionProgress').textContent =
    `Собрано: ${ownedUnique} / ${gameStore.allCards.length} карточек (${Math.round((ownedUnique / Math.max(1, gameStore.allCards.length)) * 100)}%)`;

  const filtered = getFilteredCollection();
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (currentPage > totalPages) currentPage = totalPages;

  const start = (currentPage - 1) * PAGE_SIZE;
  const slice = filtered.slice(start, start + PAGE_SIZE);

  const grid = document.getElementById('collectionGrid');
  if (slice.length === 0) {
    grid.innerHTML = `<p class="muted">По заданным фильтрам карточек не найдено.</p>`;
  } else {
    grid.innerHTML = slice
      .map((card) =>
        renderCardHtml(card, {
          ownedCount: gameStore.state.inventory[card.id] || 0,
          showQty: true,
        })
      )
      .join('');
  }

  const pag = document.getElementById('paginationBar');
  if (totalPages <= 1) {
    pag.innerHTML = '';
    return;
  }
  const btns = [];
  for (let p = 1; p <= totalPages; p++) {
    btns.push(`<button class="page-btn ${p === currentPage ? 'is-active' : ''}" data-page="${p}" type="button">${p}</button>`);
  }
  pag.innerHTML = btns.join('');
}

// ==========================================
// SQUAD BUILDER
// ==========================================
function renderSquad() {
  const m = computeSquadMetrics();
  document.getElementById('squadOvr').textContent = String(m.ovr);
  document.getElementById('squadChem').textContent = `${m.chemistry}%`;
  document.getElementById('squadMel').textContent = String(m.melody);
  document.getElementById('squadLyr').textContent = String(m.lyrics);
  document.getElementById('squadIns').textContent = String(m.instrumental);

  const grid = document.getElementById('squadSlotsGrid');
  grid.innerHTML = SQUAD_SLOTS.map((slot) => {
    const cardId = gameStore.state.squad[slot.index];
    const card = cardId ? gameStore.cardsById.get(cardId) : null;
    return `
      <div class="squad-slot">
        <div class="squad-slot__head">
          <span>${slot.index + 1}. ${esc(slot.name)}</span>
          <span class="squad-slot__bonus">${esc(slot.bonusLabel)}</span>
        </div>
        ${
          card
            ? `${renderCardHtml(card, { ownedCount: gameStore.state.inventory[card.id] || 1, showQty: false })}
               <div class="squad-actions">
                 <button class="btn btn--ghost btn--sm btn--full pick-slot-btn" data-slot="${slot.index}" type="button">Заменить</button>
                 <button class="btn btn--ghost btn--sm remove-slot-btn" data-slot="${slot.index}" type="button" title="Убрать">✕</button>
               </div>`
            : `<button class="squad-empty pick-slot-btn" data-slot="${slot.index}" type="button">
                 <span style="font-size:28px">+</span>
                 <span>Выбрать участника</span>
               </button>`
        }
      </div>
    `;
  }).join('');
}

function openSquadPicker(slotIndex) {
  activePickerSlot = slotIndex;
  const slot = SQUAD_SLOTS[slotIndex];
  document.getElementById('pickerModalTitle').textContent = `Слот ${slotIndex + 1}: ${slot.name} (${slot.bonusLabel})`;
  document.getElementById('pickerSearchInput').value = '';
  renderPickerGrid();
  document.getElementById('pickerModal').classList.remove('is-hidden');
}

function renderPickerGrid() {
  const q = document.getElementById('pickerSearchInput').value.trim().toLowerCase();
  const owned = Object.entries(gameStore.state.inventory)
    .filter(([, qty]) => qty > 0)
    .map(([id]) => gameStore.cardsById.get(id))
    .filter(Boolean)
    .filter((c) => !q || `${c.artist} ${c.song} ${c.countryRu}`.toLowerCase().includes(q))
    .sort((a, b) => b.ovr - a.ovr);

  const grid = document.getElementById('pickerGrid');
  if (owned.length === 0) {
    grid.innerHTML = `<p class="muted">У тебя пока нет карточек. Открой паки в магазине!</p>`;
    return;
  }
  grid.innerHTML = owned
    .map((card) => renderCardHtml(card, { ownedCount: gameStore.state.inventory[card.id], showQty: false }))
    .join('');
}

// ==========================================
// BATTLE SYSTEM (5-Round Stage Duel)
// ==========================================
function updateBattleLobbyStatus() {
  const filled = gameStore.state.squad.filter(Boolean).length;
  const warn = document.getElementById('battleSquadWarning');
  if (filled < 5) {
    warn.textContent = `В твоём составе сейчас ${filled} из 5 карточек. Собери полный состав во вкладке «Состав» (или нажми Автосбор), чтобы начать баттл.`;
    warn.classList.remove('is-hidden');
  } else {
    warn.classList.add('is-hidden');
  }
}

function startBattle(difficulty) {
  const playerCards = gameStore.state.squad.map((id) => gameStore.cardsById.get(id)).filter(Boolean);
  if (playerCards.length < 5) {
    showToast('Сначала собери 5 карточек в разделе «Состав»!');
    switchTab('squad');
    return;
  }

  const metrics = computeSquadMetrics();
  battleState = {
    difficulty,
    tier: BATTLE_TIERS[difficulty] || BATTLE_TIERS.easy,
    round: 0,
    playerScore: 0,
    enemyScore: 0,
    chemBonus: metrics.chemBonus,
    playerCards,
    enemyCards: generateEnemySquad(difficulty),
    roundResolved: false,
  };

  document.getElementById('battleLobby').classList.add('is-hidden');
  document.getElementById('battleArena').classList.remove('is-hidden');
  document.getElementById('battleLog').innerHTML = '';
  renderBattleRound();
}

function renderBattleRound() {
  const b = battleState;
  const pCard = b.playerCards[b.round];
  const eCard = b.enemyCards[b.round];
  const slot = SQUAD_SLOTS[b.round];

  document.getElementById('playerScore').textContent = String(b.playerScore);
  document.getElementById('enemyScore').textContent = String(b.enemyScore);
  document.getElementById('battleRoundBadge').textContent = `Раунд ${b.round + 1} / 5 · ${b.tier.label}`;
  document.getElementById('battleStatusText').textContent = `Выбери категорию (бонус синергии: +${b.chemBonus})`;
  document.getElementById('playerSlotRole').textContent = `${slot.name} (${slot.bonusLabel})`;
  document.getElementById('enemySlotRole').textContent = `Соперник · Слот ${b.round + 1}`;

  document.getElementById('playerDuelCard').innerHTML = renderCardHtml(pCard, { ownedCount: 1, showQty: false });
  document.getElementById('enemyDuelCard').innerHTML = renderCardHtml(eCard, { ownedCount: 1, showQty: false });

  document.querySelectorAll('.cat-btn').forEach((btn) => (btn.disabled = false));
  document.getElementById('nextRoundBtn').classList.add('is-hidden');
  b.roundResolved = false;
}

function resolveBattleRound(category) {
  if (!battleState || battleState.roundResolved) return;
  battleState.roundResolved = true;

  const b = battleState;
  const pCard = b.playerCards[b.round];
  const eCard = b.enemyCards[b.round];
  const slot = SQUAD_SLOTS[b.round];

  const getVal = (card, isPlayer) => {
    let base = category === 'ovr' ? card.ovr : card.stats[category];
    if (isPlayer) {
      if (slot.bonusStat === category) base += slot.bonusVal;
      base += b.chemBonus;
    }
    return Math.min(99, base);
  };

  const pVal = getVal(pCard, true);
  const eVal = getVal(eCard, false);

  const catNames = { melody: 'Мелодия', lyrics: 'Текст', instrumental: 'Инструментал', ovr: 'Общий рейтинг' };
  let outcome = 'draw';
  let statusMsg = `Ничья по «${catNames[category]}» (${pVal} : ${eVal})`;

  if (pVal > eVal) {
    b.playerScore++;
    outcome = 'win';
    statusMsg = `Победа в раунде! ${catNames[category]}: ${pVal} против ${eVal}`;
    sound.playBattleWin();
  } else if (eVal > pVal) {
    b.enemyScore++;
    outcome = 'lose';
    statusMsg = `Соперник сильнее в «${catNames[category]}»: ${pVal} против ${eVal}`;
    sound.playBattleLose();
  }

  document.getElementById('playerScore').textContent = String(b.playerScore);
  document.getElementById('enemyScore').textContent = String(b.enemyScore);
  document.getElementById('battleStatusText').textContent = statusMsg;
  document.querySelectorAll('.cat-btn').forEach((btn) => (btn.disabled = true));

  const log = document.getElementById('battleLog');
  const row = document.createElement('div');
  row.className = `battle-log__row battle-log__row--${outcome}`;
  row.innerHTML = `<span>Раунд ${b.round + 1}: ${esc(pCard.artist)} vs ${esc(eCard.artist)} (${catNames[category]})</span><strong>${pVal} : ${eVal}</strong>`;
  log.prepend(row);

  const nextBtn = document.getElementById('nextRoundBtn');
  if (b.round < 4) {
    nextBtn.textContent = 'Следующий раунд →';
  } else {
    nextBtn.textContent = 'Подвести итоги 🏆';
  }
  nextBtn.classList.remove('is-hidden');
}

function advanceBattle() {
  if (!battleState) return;
  if (battleState.round < 4) {
    battleState.round++;
    renderBattleRound();
    return;
  }

  // Финиш баттла
  const won = battleState.playerScore >= battleState.enemyScore;
  const reward = won ? battleState.tier.winReward : battleState.tier.loseReward;
  gameStore.state.notes += reward;
  if (won) gameStore.state.wins++;
  else gameStore.state.losses++;
  saveState();
  updateTopbar();

  showToast(
    won
      ? `🏆 Победа ${battleState.playerScore}:${battleState.enemyScore}! Получено +${reward} 🎵`
      : `Матч завершён ${battleState.playerScore}:${battleState.enemyScore}. Утешительная награда +${reward} 🎵`
  );

  battleState = null;
  document.getElementById('battleArena').classList.add('is-hidden');
  document.getElementById('battleLobby').classList.remove('is-hidden');
  updateBattleLobbyStatus();
}

// ==========================================
// CARD DETAIL MODAL & CLIP MATCHER
// ==========================================
async function openCardModal(cardId) {
  const card = gameStore.cardsById.get(cardId);
  if (!card) return;
  activeModalCard = card;

  document.getElementById('cardModalTitle').textContent = `${card.artist} — ${card.song}`;
  document.getElementById('cardModalMeta').textContent =
    `Сезон ${card.season} (${card.city}) · ${card.countryRu} · Место #${card.place} (${card.points} б.) · ${RARITY_META[card.rarity].label}`;

  document.getElementById('modalCardPreview').innerHTML = renderCardHtml(card, {
    ownedCount: gameStore.state.inventory[card.id] || 0,
    showQty: true,
  });

  const owned = gameStore.state.inventory[card.id] || 0;
  document.getElementById('modalCardActions').innerHTML = owned > 0
    ? `<button id="quickAddToSquadBtn" class="btn btn--primary btn--sm" type="button">⚡ В свободный слот состава</button>`
    : `<span class="muted" style="text-align:center">Этой карточки пока нет в коллекции</span>`;

  document.getElementById('openYoutubeLink').href = getYoutubeSearchUrl(card);
  document.getElementById('openYtMusicLink').href = getYtMusicSearchUrl(card);
  document.getElementById('customClipInput').value = '';

  const statsHtml = [
    ['Мелодия', card.stats.melody],
    ['Текст', card.stats.lyrics],
    ['Инструментал', card.stats.instrumental],
    ['Общий рейтинг', card.ovr],
  ]
    .map(
      ([label, val]) => `
      <div class="stat-bar-row">
        <span>${label}</span>
        <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${val}%"></div></div>
        <strong>${val}</strong>
      </div>`
    )
    .join('');
  document.getElementById('modalStatsBars').innerHTML = statsHtml;

  document.getElementById('cardModal').classList.remove('is-hidden');
  await loadClipIntoModal(card, false);
}

async function loadClipIntoModal(card, forceRefresh) {
  const wrap = document.getElementById('clipPlayerWrap');
  wrap.innerHTML = `<div class="clip-placeholder">Подбираем клип «${esc(card.artist)} — ${esc(card.song)}»...</div>`;

  const res = await matchClipForCard(card, { forceRefresh });
  // Защита от гонки, если пользователь уже переключил карточку
  if (!activeModalCard || activeModalCard.id !== card.id) return;

  if (res.videoId) {
    wrap.innerHTML = `<iframe src="${getEmbedUrl(res.videoId)}" title="${esc(card.artist)} — ${esc(card.song)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`;
  } else {
    wrap.innerHTML = `
      <div class="clip-placeholder">
        <p style="margin:0 0 10px">Автопоиск клипа временно недоступен без YouTube API-ключа.</p>
        <p style="margin:0;font-size:12px">Нажми «Найти клип на YouTube» ниже или вставь ссылку на видео — мы сохраним её для этой карточки.</p>
      </div>
    `;
  }
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.add('is-hidden');
  if (id === 'cardModal') {
    activeModalCard = null;
    document.getElementById('clipPlayerWrap').innerHTML = '';
  }
}

// ==========================================
// SUPABASE AUTH MODAL
// ==========================================
function refreshAuthModalUI() {
  const banner = document.getElementById('supabaseStateBanner');
  const loggedBox = document.getElementById('authLoggedInBox');
  const formsBox = document.getElementById('authFormsBox');
  const user = getAuthUser();
  const profile = getAuthProfile();
  const cfg = getConfig();

  document.getElementById('cfgSupabaseUrl').value = cfg.SUPABASE_URL;
  document.getElementById('cfgSupabaseKey').value = cfg.SUPABASE_ANON_KEY;
  document.getElementById('cfgYoutubeKey').value = cfg.YOUTUBE_API_KEY;

  if (!isSupabaseConfigured()) {
    banner.textContent = 'Режим локального сохранения. Укажи Supabase URL и Anon Key в настройках ниже (или в js/config.js), чтобы включить вход по логину/паролю и облако.';
  } else if (user) {
    banner.textContent = 'Подключено к Supabase. Твой прогресс синхронизируется с облаком.';
  } else {
    banner.textContent = 'Supabase подключён! Войди или зарегистрируйся, чтобы сохранять карточки и состав в облаке.';
  }

  if (user) {
    loggedBox.classList.remove('is-hidden');
    formsBox.classList.add('is-hidden');
    const uname = profile?.username || user.email?.split('@')[0] || 'Игрок';
    document.getElementById('profileUsername').textContent = uname;
    document.getElementById('profileEmail').textContent = user.email || '';
    document.getElementById('profileAvatar').textContent = uname[0].toUpperCase();
  } else {
    loggedBox.classList.add('is-hidden');
    formsBox.classList.remove('is-hidden');
  }
}

function setAuthMode(mode) {
  authMode = mode;
  document.querySelectorAll('.auth-tab').forEach((t) => {
    t.classList.toggle('is-active', t.dataset.authMode === mode);
  });
  document.getElementById('usernameFieldWrap').classList.toggle('is-hidden', mode !== 'register');
  document.getElementById('authSubmitBtn').textContent = mode === 'register' ? 'Создать аккаунт' : 'Войти';
  document.getElementById('authErrorMsg').classList.add('is-hidden');
}

// ==========================================
// EVENTS & BOOTSTRAP
// ==========================================
function bindEvents() {
  // Navigation
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll('[data-tab-link]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      switchTab(a.dataset.tabLink);
    });
  });

  // Sound toggle
  const soundBtn = document.getElementById('soundToggleBtn');
  soundBtn.textContent = sound.enabled ? '🔊' : '🔇';
  soundBtn.addEventListener('click', () => {
    const on = sound.toggle();
    soundBtn.textContent = on ? '🔊' : '🔇';
    showToast(on ? 'Звук включён' : 'Звук выключен');
  });

  // Daily & Duplicates
  document.getElementById('dailyBonusBtn').addEventListener('click', () => {
    const res = claimDailyBonus();
    if (res.ok) {
      sound.playPackOpen();
      updateTopbar();
      showToast(`Получен ежедневный бонус: +${res.amount} 🎵`);
    }
  });

  document.getElementById('sellDupesBtn').addEventListener('click', () => {
    const { sold, earned } = sellAllDuplicates();
    if (sold === 0) {
      showToast('Нет дубликатов для продажи');
      return;
    }
    sound.playPackOpen();
    updateTopbar();
    if (currentTab === 'collection') renderCollection();
    showToast(`Продано дубликатов: ${sold} за +${earned.toLocaleString('ru-RU')} 🎵`);
  });

  // Packs click delegation
  document.getElementById('packsGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('.buy-pack-btn');
    if (btn) handleOpenPack(btn.dataset.packId);
  });

  document.getElementById('openAnotherBtn').addEventListener('click', () => handleOpenPack(lastOpenedPackId));
  document.getElementById('closeRevealBtn').addEventListener('click', () => {
    document.getElementById('packRevealSection').classList.add('is-hidden');
  });

  // Card click delegation (Collection, Reveal, Squad, Duel)
  document.addEventListener('click', (e) => {
    // Picker modal card selection
    const pickerCard = e.target.closest('#pickerGrid .song-card');
    if (pickerCard && activePickerSlot !== null) {
      setSquadSlot(activePickerSlot, pickerCard.dataset.cardId);
      closeModal('pickerModal');
      renderSquad();
      showToast('Карточка добавлена в состав!');
      return;
    }

    const cardEl = e.target.closest('.song-card');
    if (cardEl && !e.target.closest('#goldWalkoutOverlay')) {
      openCardModal(cardEl.dataset.cardId);
      return;
    }

    const closeTarget = e.target.closest('[data-close-modal]');
    if (closeTarget) {
      closeModal(closeTarget.dataset.closeModal);
    }
  });

  // Squad controls
  document.getElementById('squadSlotsGrid').addEventListener('click', (e) => {
    const pick = e.target.closest('.pick-slot-btn');
    if (pick) {
      openSquadPicker(Number(pick.dataset.slot));
      return;
    }
    const rem = e.target.closest('.remove-slot-btn');
    if (rem) {
      setSquadSlot(Number(rem.dataset.slot), null);
      renderSquad();
    }
  });

  document.getElementById('autoSquadBtn').addEventListener('click', () => {
    autoFillBestSquad();
    renderSquad();
    showToast('Собран сильнейший состав из твоих карточек!');
  });

  document.getElementById('clearSquadBtn').addEventListener('click', () => {
    gameStore.state.squad = [null, null, null, null, null];
    saveState();
    renderSquad();
  });

  document.getElementById('pickerSearchInput').addEventListener('input', renderPickerGrid);

  // Quick add from Card Modal
  document.getElementById('modalCardActions').addEventListener('click', (e) => {
    if (e.target.closest('#quickAddToSquadBtn') && activeModalCard) {
      const emptyIdx = gameStore.state.squad.findIndex((x) => !x);
      const targetSlot = emptyIdx !== -1 ? emptyIdx : 0;
      setSquadSlot(targetSlot, activeModalCard.id);
      showToast(`Добавлено в слот ${targetSlot + 1} (${SQUAD_SLOTS[targetSlot].name})`);
      if (currentTab === 'squad') renderSquad();
    }
  });

  // Clip controls
  document.getElementById('rematchClipBtn').addEventListener('click', () => {
    if (activeModalCard) loadClipIntoModal(activeModalCard, true);
  });

  document.getElementById('saveCustomClipBtn').addEventListener('click', () => {
    if (!activeModalCard) return;
    const raw = document.getElementById('customClipInput').value;
    const vid = extractYouTubeId(raw);
    if (!vid) {
      showToast('Не удалось распознать ссылку YouTube');
      return;
    }
    setCachedClip(activeModalCard.id, vid);
    loadClipIntoModal(activeModalCard, false);
    showToast('Клип закреплён за этой карточкой!');
  });

  // Battle controls
  document.querySelectorAll('.start-battle-btn').forEach((btn) => {
    btn.addEventListener('click', () => startBattle(btn.dataset.difficulty));
  });
  document.getElementById('categoryPicker').addEventListener('click', (e) => {
    const btn = e.target.closest('.cat-btn');
    if (btn) resolveBattleRound(btn.dataset.cat);
  });
  document.getElementById('nextRoundBtn').addEventListener('click', advanceBattle);
  document.getElementById('quitBattleBtn').addEventListener('click', () => {
    battleState = null;
    document.getElementById('battleArena').classList.add('is-hidden');
    document.getElementById('battleLobby').classList.remove('is-hidden');
  });

  // Collection filters with debounce
  let searchTimer = null;
  document.getElementById('searchInput').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      currentPage = 1;
      renderCollection();
    }, 180);
  });

  ['seasonFilter', 'rarityFilter', 'ownedFilter', 'sortFilter'].forEach((id) => {
    document.getElementById(id).addEventListener('change', () => {
      currentPage = 1;
      renderCollection();
    });
  });

  document.getElementById('paginationBar').addEventListener('click', (e) => {
    const btn = e.target.closest('.page-btn');
    if (!btn) return;
    currentPage = Number(btn.dataset.page);
    renderCollection();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Auth modal
  document.getElementById('authOpenBtn').addEventListener('click', () => {
    refreshAuthModalUI();
    document.getElementById('authModal').classList.remove('is-hidden');
  });
  document.querySelectorAll('.auth-tab').forEach((t) => {
    t.addEventListener('click', () => setAuthMode(t.dataset.authMode));
  });

  document.getElementById('authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('authErrorMsg');
    errEl.classList.add('is-hidden');
    const email = document.getElementById('authEmail').value.trim();
    const password = document.getElementById('authPassword').value;
    const username = document.getElementById('authUsername').value.trim();

    try {
      if (authMode === 'register') {
        const res = await signUpWithEmail(email, password, username);
        if (res.needsEmailConfirm) {
          showToast('Аккаунт создан! Подтверди Email для входа.');
        } else {
          await pushCloudProgress(gameStore.state);
          showToast('Регистрация успешна! Прогресс сохранён в Supabase.');
        }
      } else {
        await signInWithEmail(email, password);
        const cloud = await loadCloudProgress();
        if (cloud) applyLoadedState(cloud);
        showToast('Вход выполнен! Прогресс загружен из Supabase.');
      }
      updateTopbar();
      refreshAuthModalUI();
      if (currentTab === 'collection') renderCollection();
      if (currentTab === 'squad') renderSquad();
    } catch (err) {
      errEl.textContent = err.message || 'Ошибка авторизации';
      errEl.classList.remove('is-hidden');
    }
  });

  document.getElementById('syncNowBtn').addEventListener('click', async () => {
    try {
      await pushCloudProgress(gameStore.state);
      showToast('Прогресс синхронизирован с Supabase ☁️');
    } catch (err) {
      showToast(`Ошибка синхронизации: ${err.message}`);
    }
  });

  document.getElementById('logoutBtn').addEventListener('click', async () => {
    await signOutUser();
    updateTopbar();
    refreshAuthModalUI();
    showToast('Вы вышли из аккаунта');
  });

  document.getElementById('configForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    saveConfig({
      SUPABASE_URL: document.getElementById('cfgSupabaseUrl').value.trim(),
      SUPABASE_ANON_KEY: document.getElementById('cfgSupabaseKey').value.trim(),
      YOUTUBE_API_KEY: document.getElementById('cfgYoutubeKey').value.trim(),
    });
    const res = await initSupabase();
    if (res.user) {
      const cloud = await loadCloudProgress();
      if (cloud) applyLoadedState(cloud);
    }
    updateTopbar();
    refreshAuthModalUI();
    showToast(res.configured ? 'Supabase подключён!' : 'Настройки сохранены');
  });
}

async function bootstrap() {
  loadLocalState();
  const res = await fetch('./data/participants.json');
  const data = await res.json();
  initCardCatalog(data.cards || []);

  const sb = await initSupabase();
  if (sb.user) {
    try {
      const cloud = await loadCloudProgress();
      if (cloud) applyLoadedState(cloud);
    } catch {
      // keep local state if offline
    }
  }

  renderPacksShop();
  bindEvents();
  updateTopbar();
}

bootstrap();
