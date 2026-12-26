import { APP_CONFIG } from "./config.js";
import {
  getCachedVideoId,
  getThumbnailUrl,
  getFallbackArtwork,
  resolveCardYouTubeId,
  getEffectiveYouTubeKey,
  setCustomYouTubeKey
} from "./youtube.js";
import {
  getSupabaseConfig,
  setCustomSupabaseConfig,
  getCurrentUser,
  signInEmail,
  signUpEmail,
  signOutUser,
  loadCloudProfile,
  saveCloudProfile
} from "./supabaseClient.js";

const LOCAL_STATE_KEY = "ub_local_state_v1";

const PACKS = [
  {
    id: "common",
    name: "Обычный пак",
    price: 150,
    count: 3,
    oddsLabel: "75% Обычная • 20% Бронза • 4% Серебро • 1% Золото",
    weights: { common: 75, bronze: 20, silver: 4, gold: 1 }
  },
  {
    id: "bronze",
    name: "Бронзовый пак",
    price: 400,
    count: 3,
    oddsLabel: "30% Обычная • 50% Бронза • 16% Серебро • 4% Золото",
    weights: { common: 30, bronze: 50, silver: 16, gold: 4 }
  },
  {
    id: "silver",
    name: "Серебристый пак",
    price: 900,
    count: 3,
    oddsLabel: "10% Обычная • 32% Бронза • 46% Серебро • 12% Золото",
    weights: { common: 10, bronze: 32, silver: 46, gold: 12 }
  },
  {
    id: "gold",
    name: "Золотой пак",
    price: 2000,
    count: 3,
    oddsLabel: "0% Обычная • 20% Бронза • 45% Серебро • 35% Золото",
    weights: { common: 0, bronze: 20, silver: 45, gold: 35 }
  }
];

const SQUAD_ROLES = [
  "Капитан / Хит",
  "Мелодия (MEL)",
  "Текст (LYR)",
  "Инструментал (INS)",
  "Джокер / Финал"
];

const SELL_VALUES = { common: 40, bronze: 120, silver: 300, gold: 800 };

let ALL_CARDS = [];
let CARD_MAP = new Map();
let CURRENT_USER = null;
let ACTIVE_PICKER_SLOT = null;

let state = {
  username: "Гость",
  coins: APP_CONFIG.STARTING_COINS,
  collection: [], // array of card IDs (duplicates allowed)
  squad: [null, null, null, null, null],
  wins: 0,
  losses: 0,
  lastDaily: null
};

// Battle runtime state
let battle = null;

// ---------------- Helpers ----------------
function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

function saveState() {
  localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(state));
  if (CURRENT_USER) {
    saveCloudProfile(CURRENT_USER.id, state).catch(() => {});
  }
  updateTopbar();
}

function loadLocalState() {
  try {
    const raw = localStorage.getItem(LOCAL_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      state = { ...state, ...parsed };
    }
  } catch {
    // ignore
  }
}

function getFlagUrl(code) {
  return `https://flagcdn.com/w80/${(code || "eu").toLowerCase()}.png`;
}

function getRarityLabel(r) {
  return { common: "Обычная", bronze: "Бронзовая", silver: "Серебряная", gold: "Легендарка" }[r] || r;
}

// ---------------- Card Renderer ----------------
function createCardElement(card, { count = 0, onClick = null } = {}) {
  const div = document.createElement("div");
  div.className = `tusc-card rarity-${card.rarity}`;
  div.dataset.cardId = card.id;

  const ytId = getCachedVideoId(card);
  const imgSrc = ytId ? getThumbnailUrl(ytId) : getFallbackArtwork(card);

  div.innerHTML = `
    ${count > 1 ? `<span class="dup-badge">×${count}</span>` : ""}
    <div class="card-top">
      <div class="card-rating-col">
        <div class="card-ovr">${card.ovr}</div>
        <img class="card-flag" src="${getFlagUrl(card.code)}" alt="${card.country}" loading="lazy" decoding="async" />
        <span class="card-season-tag">S${card.season}</span>
      </div>
      <div class="card-thumb-wrap">
        <img class="card-thumb" src="${imgSrc}" alt="${card.song}" loading="lazy" decoding="async" />
        <span class="card-play-badge">▶</span>
      </div>
    </div>
    <div class="card-meta">
      <div class="card-artist" title="${card.artist}">${card.artist}</div>
      <div class="card-song" title="${card.song}">${card.song}</div>
    </div>
    <div class="card-stats">
      <div class="stat-cell"><div class="stat-val">${card.mel}</div><div class="stat-lbl">МЕЛ</div></div>
      <div class="stat-cell"><div class="stat-val">${card.lyr}</div><div class="stat-lbl">ТКС</div></div>
      <div class="stat-cell"><div class="stat-val">${card.ins}</div><div class="stat-lbl">ИНС</div></div>
    </div>
    <div class="card-footer-badge">
      <span>${card.country}</span>
      <span>${card.status}</span>
    </div>
  `;

  // Lazy YouTube thumbnail upgrade if API key is present
  if (!ytId && getEffectiveYouTubeKey()) {
    resolveCardYouTubeId(card).then(foundId => {
      if (foundId) {
        const img = div.querySelector(".card-thumb");
        if (img) img.src = getThumbnailUrl(foundId);
      }
    });
  }

  div.addEventListener("click", () => {
    if (onClick) onClick(card);
    else openCardDetailModal(card);
  });

  return div;
}

// ---------------- UI Updates ----------------
function updateTopbar() {
  document.getElementById("coin-amount").textContent = `${state.coins} ${APP_CONFIG.CURRENCY_SYMBOL}`;
  document.getElementById("user-btn").textContent = CURRENT_USER ? `👤 ${state.username}` : "🔑 Войти";
}

function renderPacks() {
  const grid = document.getElementById("packs-grid");
  grid.innerHTML = "";
  PACKS.forEach(pack => {
    const box = document.createElement("div");
    box.className = `pack-box pack-${pack.id}`;
    box.innerHTML = `
      <div class="pack-visual">
        <div style="font-size:0.75rem;opacity:0.8">TUSC S1–S8</div>
        <div style="font-size:1.25rem;margin:6px 0">${pack.name.split(" ")[0].toUpperCase()}</div>
        <div style="font-size:0.75rem;opacity:0.85">${pack.count} КАРТЫ</div>
      </div>
      <h3>${pack.name}</h3>
      <div class="pack-odds">${pack.oddsLabel}</div>
      <button class="btn ${pack.id === "gold" ? "btn-gold" : "btn-primary"}" style="width:100%">
        Открыть за ${pack.price} ${APP_CONFIG.CURRENCY_SYMBOL}
      </button>
    `;
    box.querySelector("button").addEventListener("click", () => openPack(pack));
    grid.appendChild(box);
  });
}

function rollRarity(weights) {
  const r = Math.random() * 100;
  let acc = 0;
  for (const [rarity, w] of Object.entries(weights)) {
    acc += w;
    if (r <= acc) return rarity;
  }
  return "common";
}

function openPack(pack) {
  if (state.coins < pack.price) {
    toast(`Недостаточно ${APP_CONFIG.CURRENCY_NAME}! Сыграйте баттл или заберите ежедневный бонус.`);
    return;
  }
  state.coins -= pack.price;

  const pulled = [];
  for (let i = 0; i < pack.count; i++) {
    const targetRarity = rollRarity(pack.weights);
    let pool = ALL_CARDS.filter(c => c.rarity === targetRarity);
    if (!pool.length) pool = ALL_CARDS;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    pulled.push(picked);
    state.collection.push(picked.id);
  }
  saveState();
  renderCollection();

  const goldCard = pulled.find(c => c.rarity === "gold");
  if (goldCard) {
    triggerGoldWalkout(goldCard, () => showPackResultModal(pack.name, pulled));
  } else {
    showPackResultModal(pack.name, pulled);
  }
}

function triggerGoldWalkout(card, onDone) {
  const overlay = document.getElementById("walkout-overlay");
  const slot = document.getElementById("walkout-card-slot");
  const sub = document.getElementById("walkout-sub");
  slot.innerHTML = "";
  slot.appendChild(createCardElement(card, { onClick: () => {} }));
  sub.textContent = `${card.country} • TUSC #${card.season} • ${card.artist} — ${card.song}`;
  overlay.classList.add("active");

  const closeBtn = document.getElementById("walkout-continue");
  closeBtn.onclick = () => {
    overlay.classList.remove("active");
    if (onDone) onDone();
  };
}

function showPackResultModal(packName, cards) {
  const modal = document.getElementById("pack-modal");
  document.getElementById("pack-modal-title").textContent = `Выпало из: ${packName}`;
  const container = document.getElementById("pack-modal-cards");
  container.innerHTML = "";
  cards.forEach(c => container.appendChild(createCardElement(c)));
  modal.classList.add("open");
}

// ---------------- Collection ----------------
function renderCollection() {
  const grid = document.getElementById("collection-grid");
  const search = (document.getElementById("filter-search").value || "").toLowerCase();
  const rarity = document.getElementById("filter-rarity").value;
  const season = document.getElementById("filter-season").value;
  const onlyOwned = document.getElementById("filter-owned").checked;

  const counts = {};
  state.collection.forEach(id => { counts[id] = (counts[id] || 0) + 1; });

  const filtered = ALL_CARDS.filter(c => {
    if (onlyOwned && !counts[c.id]) return false;
    if (rarity !== "all" && c.rarity !== rarity) return false;
    if (season !== "all" && String(c.season) !== season) return false;
    if (search && !`${c.artist} ${c.song} ${c.country}`.toLowerCase().includes(search)) return false;
    return true;
  }).sort((a, b) => b.ovr - a.ovr);

  const uniqueOwned = Object.keys(counts).length;
  document.getElementById("collection-counter").textContent =
    `Собрано: ${uniqueOwned} / ${ALL_CARDS.length} уникальных (${state.collection.length} всего)`;

  grid.innerHTML = "";
  if (!filtered.length) {
    grid.innerHTML = `<p style="color:var(--muted);grid-column:1/-1;text-align:center;padding:30px">Карточки не найдены. Откройте паки или измените фильтры!</p>`;
    return;
  }

  filtered.forEach(card => {
    const el = createCardElement(card, { count: counts[card.id] || 0 });
    if (!counts[card.id]) el.style.opacity = "0.42";
    grid.appendChild(el);
  });
}

// ---------------- Squad Builder ----------------
function renderSquad() {
  const slotsWrap = document.getElementById("squad-slots");
  slotsWrap.innerHTML = "";

  let totalOvr = 0;
  let filled = 0;
  const seasonsUsed = new Set();

  state.squad.forEach((cardId, idx) => {
    const slot = document.createElement("div");
    slot.className = "squad-slot";
    const label = document.createElement("div");
    label.className = "slot-label";
    label.textContent = `${idx + 1}. ${SQUAD_ROLES[idx]}`;
    slot.appendChild(label);

    const card = cardId ? CARD_MAP.get(cardId) : null;
    if (card) {
      filled++;
      totalOvr += card.ovr;
      seasonsUsed.add(card.season);
      slot.appendChild(createCardElement(card, { onClick: () => openSquadPicker(idx) }));
    } else {
      const empty = document.createElement("div");
      empty.className = "empty-slot";
      empty.innerHTML = `<span style="font-size:2rem">＋</span><span>Выбрать карту</span>`;
      empty.addEventListener("click", () => openSquadPicker(idx));
      slot.appendChild(empty);
    }
    slotsWrap.appendChild(slot);
  });

  const avgOvr = filled ? Math.round(totalOvr / filled) : 0;
  const chemBonus = filled === 5 ? (seasonsUsed.size <= 2 ? 100 : 80) : filled * 15;
  document.getElementById("squad-ovr").textContent = avgOvr;
  document.getElementById("squad-chem").textContent = `${chemBonus}%`;
  document.getElementById("squad-filled").textContent = `${filled} / 5`;
}

function openSquadPicker(slotIndex) {
  ACTIVE_PICKER_SLOT = slotIndex;
  const modal = document.getElementById("picker-modal");
  const grid = document.getElementById("picker-grid");
  grid.innerHTML = "";

  const uniqueOwnedIds = [...new Set(state.collection)];
  const alreadyInSquad = new Set(state.squad.filter((id, i) => id && i !== slotIndex));

  const available = uniqueOwnedIds
    .filter(id => !alreadyInSquad.has(id))
    .map(id => CARD_MAP.get(id))
    .filter(Boolean)
    .sort((a, b) => b.ovr - a.ovr);

  if (!available.length) {
    grid.innerHTML = `<p style="color:var(--muted)">Нет свободных карт в коллекции. Откройте паки в магазине!</p>`;
  } else {
    available.forEach(card => {
      grid.appendChild(createCardElement(card, {
        onClick: () => {
          state.squad[slotIndex] = card.id;
          saveState();
          renderSquad();
          modal.classList.remove("open");
        }
      }));
    });
  }

  document.getElementById("picker-clear-btn").onclick = () => {
    state.squad[slotIndex] = null;
    saveState();
    renderSquad();
    modal.classList.remove("open");
  };

  modal.classList.add("open");
}

function autoFillSquad() {
  const uniqueOwned = [...new Set(state.collection)]
    .map(id => CARD_MAP.get(id))
    .filter(Boolean)
    .sort((a, b) => b.ovr - a.ovr)
    .slice(0, 5);

  if (!uniqueOwned.length) {
    toast("Сначала откройте хотя бы один пак!");
    return;
  }
  state.squad = [0, 1, 2, 3, 4].map(i => uniqueOwned[i]?.id || null);
  saveState();
  renderSquad();
  toast("Лучший состав собран автоматически!");
}

// ---------------- Battle Arena ----------------
function startBattle() {
  const playerCards = state.squad.map(id => CARD_MAP.get(id)).filter(Boolean);
  if (playerCards.length < 5) {
    toast("Соберите полный состав из 5 карт во вкладке «Состав»!");
    return;
  }

  // Generate balanced AI opponent squad
  const shuffled = [...ALL_CARDS].sort(() => Math.random() - 0.5).slice(0, 5);
  battle = {
    round: 0,
    playerScore: 0,
    aiScore: 0,
    playerCards,
    aiCards: shuffled,
    finished: false
  };
  renderBattleRound();
}

function renderBattleRound() {
  const stage = document.getElementById("battle-active");
  const idle = document.getElementById("battle-idle");
  if (!battle) {
    stage.style.display = "none";
    idle.style.display = "block";
    return;
  }
  idle.style.display = "none";
  stage.style.display = "block";

  document.getElementById("battle-score").textContent =
    `Вы ${battle.playerScore} : ${battle.aiScore} Соперник`;
  document.getElementById("battle-round-label").textContent =
    battle.finished ? "Матч завершён" : `Раунд ${battle.round + 1} / 5`;

  const pSlot = document.getElementById("battle-player-card");
  const aSlot = document.getElementById("battle-ai-card");
  pSlot.innerHTML = "";
  aSlot.innerHTML = "";

  const idx = Math.min(battle.round, 4);
  pSlot.appendChild(createCardElement(battle.playerCards[idx], { onClick: () => {} }));

  if (battle.revealAi) {
    aSlot.appendChild(createCardElement(battle.aiCards[idx], { onClick: () => {} }));
  } else {
    aSlot.innerHTML = `<div class="empty-slot" style="cursor:default"><span style="font-size:2.4rem">❓</span><span>Карта соперника</span></div>`;
  }

  document.querySelectorAll(".battle-stat-btn").forEach(btn => {
    btn.disabled = battle.finished || battle.revealAi;
  });
}

function playBattleStat(statKey) {
  if (!battle || battle.finished || battle.revealAi) return;
  const pCard = battle.playerCards[battle.round];
  const aCard = battle.aiCards[battle.round];
  const statName = { mel: "Мелодия", lyr: "Текст", ins: "Инструментал" }[statKey];

  battle.revealAi = true;
  const log = document.getElementById("battle-log");

  if (pCard[statKey] > aCard[statKey]) {
    battle.playerScore++;
    log.textContent = `Победа в раунде! ${statName}: ${pCard[statKey]} против ${aCard[statKey]}`;
  } else if (pCard[statKey] < aCard[statKey]) {
    battle.aiScore++;
    log.textContent = `Поражение в раунде. ${statName}: ${pCard[statKey]} против ${aCard[statKey]}`;
  } else {
    log.textContent = `Ничья в раунде! ${statName}: ${pCard[statKey]} = ${aCard[statKey]}`;
  }

  renderBattleRound();

  setTimeout(() => {
    battle.revealAi = false;
    battle.round++;
    if (battle.round >= 5) {
      battle.finished = true;
      if (battle.playerScore > battle.aiScore) {
        const reward = 250;
        state.coins += reward;
        state.wins++;
        log.textContent = `🏆 ПОБЕДА В МАТЧЕ! Награда: +${reward} ${APP_CONFIG.CURRENCY_SYMBOL}`;
      } else if (battle.playerScore < battle.aiScore) {
        const reward = 60;
        state.coins += reward;
        state.losses++;
        log.textContent = `Поражение в матче. Утешительный приз: +${reward} ${APP_CONFIG.CURRENCY_SYMBOL}`;
      } else {
        const reward = 130;
        state.coins += reward;
        log.textContent = `Ничья! Награда: +${reward} ${APP_CONFIG.CURRENCY_SYMBOL}`;
      }
      saveState();
    }
    renderBattleRound();
  }, 1500);
}

// ---------------- Card Detail & YouTube Modal ----------------
async function openCardDetailModal(card) {
  const modal = document.getElementById("detail-modal");
  document.getElementById("detail-title").textContent = `${card.artist} — ${card.song}`;
  document.getElementById("detail-sub").textContent =
    `${card.country} • The United Song #${card.season} • ${card.status} • ${getRarityLabel(card.rarity)} (${card.ovr} OVR)`;

  const ownedCount = state.collection.filter(id => id === card.id).length;
  const sellBtn = document.getElementById("detail-sell-btn");
  if (ownedCount > 1) {
    sellBtn.style.display = "inline-block";
    sellBtn.textContent = `Продать дубликат (+${SELL_VALUES[card.rarity]} ${APP_CONFIG.CURRENCY_SYMBOL})`;
    sellBtn.onclick = () => {
      const idx = state.collection.indexOf(card.id);
      if (idx !== -1) {
        state.collection.splice(idx, 1);
        state.coins += SELL_VALUES[card.rarity];
        saveState();
        renderCollection();
        modal.classList.remove("open");
        toast(`Дубликат продан за +${SELL_VALUES[card.rarity]} ${APP_CONFIG.CURRENCY_SYMBOL}`);
      }
    };
  } else {
    sellBtn.style.display = "none";
  }

  const ytWrap = document.getElementById("detail-yt-wrap");
  const ytSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(card.artist + " " + card.song)}`;
  ytWrap.innerHTML = `<div style="display:grid;place-items:center;height:100%;color:var(--muted);padding:16px;text-align:center">Поиск клипа на YouTube...</div>`;
  modal.classList.add("open");

  const videoId = await resolveCardYouTubeId(card);
  if (videoId) {
    ytWrap.innerHTML = `<iframe src="https://www.youtube.com/embed/${videoId}?autoplay=0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`;
  } else {
    ytWrap.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:10px;padding:18px;text-align:center">
        <p style="color:var(--muted);font-size:0.9rem">Добавьте <strong>YouTube API Key</strong> в Настройках, чтобы клипы и обложки подтягивались автоматически.</p>
        <a class="btn btn-primary" href="${ytSearchUrl}" target="_blank" rel="noopener noreferrer">▶ Найти клип на YouTube</a>
      </div>`;
  }
}

// ---------------- Auth & Settings ----------------
function bindModals() {
  document.querySelectorAll("[data-close-modal]").forEach(btn => {
    btn.addEventListener("click", () => {
      btn.closest(".modal-backdrop").classList.remove("open");
      if (btn.closest("#detail-modal")) {
        document.getElementById("detail-yt-wrap").innerHTML = "";
      }
    });
  });

  // Auth Modal
  document.getElementById("user-btn").addEventListener("click", () => {
    document.getElementById("auth-modal").classList.add("open");
    renderAuthModalState();
  });

  document.getElementById("auth-login-btn").addEventListener("click", async () => {
    const email = document.getElementById("auth-email").value.trim();
    const pass = document.getElementById("auth-pass").value;
    try {
      const user = await signInEmail(email, pass);
      await handleUserSignedIn(user);
      document.getElementById("auth-modal").classList.remove("open");
      toast("Успешный вход в аккаунт!");
    } catch (err) {
      toast(err.message || "Ошибка входа");
    }
  });

  document.getElementById("auth-register-btn").addEventListener("click", async () => {
    const email = document.getElementById("auth-email").value.trim();
    const pass = document.getElementById("auth-pass").value;
    const username = document.getElementById("auth-username").value.trim() || email.split("@")[0];
    try {
      const user = await signUpEmail(email, pass, username);
      if (user) await handleUserSignedIn(user);
      document.getElementById("auth-modal").classList.remove("open");
      toast("Аккаунт создан! Проверьте почту, если включено подтверждение.");
    } catch (err) {
      toast(err.message || "Ошибка регистрации");
    }
  });

  document.getElementById("auth-logout-btn").addEventListener("click", async () => {
    await signOutUser();
    CURRENT_USER = null;
    state.username = "Гость";
    updateTopbar();
    renderAuthModalState();
    toast("Вы вышли из аккаунта (данные сохранены локально).");
  });

  // Settings Modal (YouTube API + Supabase keys)
  document.getElementById("settings-btn").addEventListener("click", () => {
    const sb = getSupabaseConfig();
    document.getElementById("cfg-yt-key").value = getEffectiveYouTubeKey();
    document.getElementById("cfg-sb-url").value = sb.url;
    document.getElementById("cfg-sb-key").value = sb.key;
    document.getElementById("settings-modal").classList.add("open");
  });

  document.getElementById("save-settings-btn").addEventListener("click", () => {
    setCustomYouTubeKey(document.getElementById("cfg-yt-key").value);
    setCustomSupabaseConfig(
      document.getElementById("cfg-sb-url").value,
      document.getElementById("cfg-sb-key").value
    );
    document.getElementById("settings-modal").classList.remove("open");
    renderCollection();
    renderSquad();
    toast("Настройки API сохранены!");
  });

  // Daily Bonus
  document.getElementById("daily-btn").addEventListener("click", () => {
    const now = Date.now();
    const last = state.lastDaily ? new Date(state.lastDaily).getTime() : 0;
    if (now - last < 24 * 60 * 60 * 1000) {
      toast("Ежедневный бонус уже получен! Возвращайтесь завтра.");
      return;
    }
    state.coins += APP_CONFIG.DAILY_BONUS;
    state.lastDaily = new Date().toISOString();
    saveState();
    toast(`🎁 Получено +${APP_CONFIG.DAILY_BONUS} ${APP_CONFIG.CURRENCY_SYMBOL}!`);
  });
}

function renderAuthModalState() {
  const loggedInBox = document.getElementById("auth-logged-in");
  const formBox = document.getElementById("auth-form-box");
  if (CURRENT_USER) {
    loggedInBox.style.display = "block";
    formBox.style.display = "none";
    document.getElementById("auth-user-info").textContent =
      `${state.username} (${CURRENT_USER.email}) • Побед: ${state.wins} / Поражений: ${state.losses}`;
  } else {
    loggedInBox.style.display = "none";
    formBox.style.display = "block";
  }
}

async function handleUserSignedIn(user) {
  CURRENT_USER = user;
  const profile = await loadCloudProfile(user.id);
  if (profile) {
    state.username = profile.username || user.email.split("@")[0];
    state.coins = profile.coins ?? state.coins;
    state.collection = Array.isArray(profile.collection) ? profile.collection : state.collection;
    state.squad = Array.isArray(profile.squad) && profile.squad.length === 5 ? profile.squad : state.squad;
    state.wins = profile.wins || 0;
    state.losses = profile.losses || 0;
    state.lastDaily = profile.last_daily || null;
  } else {
    state.username = user.user_metadata?.username || user.email.split("@")[0];
    await saveCloudProfile(user.id, state);
  }
  updateTopbar();
  renderCollection();
  renderSquad();
}

// ---------------- Navigation & Boot ----------------
function bindNavigation() {
  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
      document.querySelectorAll(".section").forEach(s => s.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`sec-${btn.dataset.tab}`).classList.add("active");
      if (btn.dataset.tab === "collection") renderCollection();
      if (btn.dataset.tab === "squad") renderSquad();
    });
  });

  ["filter-search", "filter-rarity", "filter-season", "filter-owned"].forEach(id => {
    document.getElementById(id).addEventListener("input", renderCollection);
    document.getElementById(id).addEventListener("change", renderCollection);
  });

  document.getElementById("autofill-squad-btn").addEventListener("click", autoFillSquad);
  document.getElementById("start-battle-btn").addEventListener("click", startBattle);
  document.getElementById("restart-battle-btn").addEventListener("click", startBattle);
  document.querySelectorAll(".battle-stat-btn").forEach(btn => {
    btn.addEventListener("click", () => playBattleStat(btn.dataset.stat));
  });
}

async function init() {
  loadLocalState();
  const res = await fetch("./data/cards.json");
  ALL_CARDS = await res.json();
  ALL_CARDS.forEach(c => CARD_MAP.set(c.id, c));

  bindNavigation();
  bindModals();
  renderPacks();
  renderCollection();
  renderSquad();
  updateTopbar();

  const user = await getCurrentUser();
  if (user) await handleUserSignedIn(user);
}

init();
