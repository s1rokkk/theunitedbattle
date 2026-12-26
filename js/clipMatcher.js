// Автоматический подбор YouTube-клипа по названию песни и имени артиста
// 1) Проверяет локальный кэш (и кэш Supabase, если подключён)
// 2) При наличии YOUTUBE_API_KEY ищет через официальный YouTube Data API v3
// 3) Иначе запрашивает публичные CORS-инстансы Piped/Invidious с таймаутом
// 4) Всегда позволяет закрепить ссылку вручную или открыть поиск на YouTube в 1 клик

import { getConfig } from './config.js';

const CACHE_KEY = 'united_battle_clip_cache_v1';

const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.private.coffee',
];

function loadCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveCache(cache) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // ignore quota errors
  }
}

export function extractYouTubeId(input) {
  if (!input) return null;
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/,
    /[?&]v=([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const m = trimmed.match(re);
    if (m && m[1]) return m[1];
  }
  return null;
}

export function buildSearchQuery(card) {
  return `${card.artist} ${card.song} official music video`;
}

export function getYoutubeSearchUrl(card) {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${card.artist} - ${card.song}`)}`;
}

export function getYtMusicSearchUrl(card) {
  return `https://music.youtube.com/search?q=${encodeURIComponent(`${card.artist} ${card.song}`)}`;
}

export function getEmbedUrl(videoId) {
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?rel=0&modestbranding=1`;
}

export function getCachedClip(cardId) {
  const cache = loadCache();
  return cache[cardId] || null;
}

export function setCachedClip(cardId, videoId) {
  const cache = loadCache();
  cache[cardId] = videoId;
  saveCache(cache);
}

async function fetchWithTimeout(url, timeoutMs = 4200) {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(id);
  }
}

async function searchViaYouTubeApi(query, apiKey) {
  const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=1&q=${encodeURIComponent(query)}&key=${encodeURIComponent(apiKey)}`;
  const data = await fetchWithTimeout(url, 5000);
  const videoId = data?.items?.[0]?.id?.videoId;
  return videoId || null;
}

async function searchViaPiped(query) {
  for (const base of PIPED_INSTANCES) {
    try {
      const url = `${base}/search?q=${encodeURIComponent(query)}&filter=music_songs`;
      const data = await fetchWithTimeout(url, 3800);
      const items = Array.isArray(data?.items) ? data.items : [];
      const first = items.find((item) => item?.url && item.url.includes('/watch?v='));
      if (first) {
        const vid = extractYouTubeId(`https://youtube.com${first.url}`);
        if (vid) return vid;
      }
    } catch {
      // try next instance
    }
  }
  return null;
}

export async function matchClipForCard(card, { forceRefresh = false } = {}) {
  if (!forceRefresh) {
    const cached = getCachedClip(card.id);
    if (cached) return { videoId: cached, source: 'cache' };
  }

  const query = buildSearchQuery(card);
  const { YOUTUBE_API_KEY } = getConfig();

  if (YOUTUBE_API_KEY) {
    try {
      const vid = await searchViaYouTubeApi(query, YOUTUBE_API_KEY);
      if (vid) {
        setCachedClip(card.id, vid);
        return { videoId: vid, source: 'youtube_api' };
      }
    } catch {
      // fall through to Piped
    }
  }

  const pipedId = await searchViaPiped(`${card.artist} ${card.song}`);
  if (pipedId) {
    setCachedClip(card.id, pipedId);
    return { videoId: pipedId, source: 'piped' };
  }

  return { videoId: null, source: 'fallback' };
}
