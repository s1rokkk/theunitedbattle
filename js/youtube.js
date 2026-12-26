import { APP_CONFIG } from "./config.js";

const CACHE_KEY = "ub_yt_cache_v1";

function loadCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveCache(cache) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // ignore storage quota errors
  }
}

export function getEffectiveYouTubeKey() {
  return localStorage.getItem("ub_custom_yt_key") || APP_CONFIG.YOUTUBE_API_KEY || "";
}

export function setCustomYouTubeKey(key) {
  const clean = (key || "").trim();
  if (clean) localStorage.setItem("ub_custom_yt_key", clean);
  else localStorage.removeItem("ub_custom_yt_key");
}

export function getThumbnailUrl(videoId) {
  if (!videoId) return null;
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

export function getCachedVideoId(card) {
  if (card.youtubeId) return card.youtubeId;
  const cache = loadCache();
  return cache[card.id] || null;
}

/**
 * Finds the best matching YouTube music video by artist + song title using YouTube Data API v3.
 * Results are cached in localStorage so API quota is preserved.
 */
export async function resolveCardYouTubeId(card) {
  const existing = getCachedVideoId(card);
  if (existing) return existing;

  const apiKey = getEffectiveYouTubeKey();
  if (!apiKey) return null;

  const query = encodeURIComponent(`${card.artist} - ${card.song} official video`);
  const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&maxResults=1&q=${query}&key=${apiKey}`;

  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const videoId = data?.items?.[0]?.id?.videoId || null;
    if (videoId) {
      const cache = loadCache();
      cache[card.id] = videoId;
      saveCache(cache);
      card.youtubeId = videoId;
    }
    return videoId;
  } catch {
    return null;
  }
}

/**
 * Generates a clean SVG fallback cover when no YouTube API key has been configured yet.
 */
export function getFallbackArtwork(card) {
  const palettes = {
    gold: ["#3b2a05", "#c89620", "#ffe896"],
    silver: ["#1b2432", "#7589a3", "#e2ebf5"],
    bronze: ["#2d180e", "#9c562c", "#ebb28a"],
    common: ["#1f2430", "#4d5669", "#eef2f7"]
  };
  const [c1, c2, c3] = palettes[card.rarity] || palettes.common;
  const initials = (card.artist || "?")
    .split(/\s+/)
    .slice(0, 2)
    .map(w => w[0]?.toUpperCase() || "")
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="65%" stop-color="${c2}"/>
        <stop offset="100%" stop-color="${c1}"/>
      </linearGradient>
    </defs>
    <rect width="320" height="180" fill="url(#g)"/>
    <circle cx="160" cy="84" r="44" fill="rgba(0,0,0,0.28)" stroke="${c3}" stroke-width="2.5"/>
    <text x="160" y="96" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-weight="800" font-size="32" fill="${c3}">${initials}</text>
    <text x="160" y="156" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-weight="600" font-size="12" fill="rgba(255,255,255,0.8)">TUSC #${card.season} • ${card.country}</text>
  </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}
