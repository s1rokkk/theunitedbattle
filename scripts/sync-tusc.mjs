/**
 * UnitedBattle — Автоматический сборщик всех участников The United Song Contest (Сезоны 1–8)
 *
 * Запуск (Node.js 18+):
 *   node scripts/sync-tusc.mjs
 *
 * С автоподбором клипов и обложек через YouTube Data API v3:
 *   YOUTUBE_API_KEY=ваш_ключ node scripts/sync-tusc.mjs
 */

import fs from "node:fs";
import path from "node:path";

const FINAL_RESULTS = JSON.parse(
  fs.readFileSync(path.resolve("data/final-results.json"), "utf-8")
);

const COUNTRY_CODES = {
  "andorra": "ad", "armenia": "am", "australia": "au", "austria": "at",
  "azerbaijan": "az", "belarus": "by", "belgium": "be", "bosnia & herzegovina": "ba",
  "bosnia and herzegovina": "ba", "brazil": "br", "bulgaria": "bg", "canada": "ca",
  "croatia": "hr", "cyprus": "cy", "czechia": "cz", "denmark": "dk", "estonia": "ee",
  "finland": "fi", "france": "fr", "georgia": "ge", "germany": "de", "greece": "gr",
  "hungary": "hu", "iceland": "is", "ireland": "ie", "israel": "il", "italy": "it",
  "kazakhstan": "kz", "latvia": "lv", "liechtenstein": "li", "lithuania": "lt",
  "luxembourg": "lu", "malta": "mt", "mexico": "mx", "moldova": "md", "monaco": "mc",
  "montenegro": "me", "netherlands": "nl", "north macedonia": "mk", "norway": "no",
  "poland": "pl", "portugal": "pt", "republic of korea": "kr", "south korea": "kr",
  "romania": "ro", "russia": "ru", "san marino": "sm", "serbia": "rs", "slovakia": "sk",
  "slovenia": "si", "spain": "es", "sweden": "se", "switzerland": "ch",
  "turkiye": "tr", "turkey": "tr", "ukraine": "ua", "united kingdom": "gb",
  "united states": "us", "usa": "us"
};

function computeRarity(place, artist) {
  if (/igoris\s+jarmolenka/i.test(artist)) return "gold";
  if (!place) return "common";
  if (place === 1) return "gold";
  if (place >= 2 && place <= 5) return "silver";
  if (place >= 6 && place <= 18) return "bronze";
  return "common";
}

function deterministicStats(rarity, place, seedStr) {
  let hash = 0;
  for (const ch of seedStr) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const jitter = (shift) => ((hash >> shift) % 5) - 2;

  let base = 70;
  if (rarity === "gold") base = 94;
  else if (rarity === "silver") base = 89 - (place - 2);
  else if (rarity === "bronze") base = 82 - Math.floor((place - 6) / 2);
  else if (place) base = 74 - Math.min(5, place - 19);

  const clamp = (v) => Math.max(62, Math.min(99, v));
  const mel = clamp(base + jitter(0));
  const lyr = clamp(base + jitter(4));
  const ins = clamp(base + jitter(8));
  const ovr = Math.round((mel + lyr + ins) / 3);
  return { mel, lyr, ins, ovr };
}

async function fetchYouTubeId(artist, song, apiKey) {
  if (!apiKey) return "";
  const q = encodeURIComponent(`${artist} - ${song} official video`);
  const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&maxResults=1&q=${q}&key=${apiKey}`;
  try {
    const res = await fetch(url);
    if (!res.ok) return "";
    const data = await res.json();
    return data?.items?.[0]?.id?.videoId || "";
  } catch {
    return "";
  }
}

function parseEntriesFromHtml(html, season) {
  // Strips tags and extracts patterns like "CountryArtist — Song" or structured list items
  const cleanText = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, "\n")
    .replace(/\r/g, "")
    .split("\n")
    .map(s => s.trim())
    .filter(Boolean);

  const entries = [];
  const seen = new Set();

  for (let i = 0; i < cleanText.length; i++) {
    const line = cleanText[i];
    if (!line.includes("—")) continue;
    const [leftRaw, songRaw] = line.split("—").map(s => s.trim());
    if (!leftRaw || !songRaw) continue;

    // Try matching country either in previous line or as prefix of leftRaw
    let country = cleanText[i - 1] || "";
    let artist = leftRaw;

    const lowerPrev = country.toLowerCase();
    if (!COUNTRY_CODES[lowerPrev]) {
      for (const cName of Object.keys(COUNTRY_CODES)) {
        if (leftRaw.toLowerCase().startsWith(cName)) {
          country = leftRaw.slice(0, cName.length);
          artist = leftRaw.slice(cName.length).trim();
          break;
        }
      }
    }

    const code = COUNTRY_CODES[country.toLowerCase()];
    if (!code || !artist) continue;

    const key = `${season}-${code}`;
    if (seen.has(key)) continue;
    seen.add(key);

    entries.push({ season, country, code, artist, song: songRaw });
  }
  return entries;
}

async function run() {
  const apiKey = process.env.YOUTUBE_API_KEY || "";
  const allCards = [];

  for (let s = 1; s <= 8; s++) {
    const url = `https://theunitedsong.online/scoreboard/results?season=${s}`;
    console.log(`Загрузка сезона #${s}: ${url}`);
    const res = await fetch(url);
    const html = await res.text();
    const parsed = parseEntriesFromHtml(html, s);
    console.log(`  Найдено участников: ${parsed.length}`);

    const seasonFinals = FINAL_RESULTS[String(s)] || [];
    for (const item of parsed) {
      const fin = seasonFinals.find(
        f => f.country.toLowerCase() === item.country.toLowerCase()
      );
      const place = fin ? fin.place : null;
      const points = fin ? fin.points : 0;
      const rarity = computeRarity(place, item.artist);
      const stats = deterministicStats(rarity, place, `${s}-${item.artist}-${item.song}`);
      const youtubeId = await fetchYouTubeId(item.artist, item.song, apiKey);

      allCards.push({
        id: `s${s}-${item.code}`,
        season: s,
        country: item.country,
        code: item.code,
        artist: item.artist,
        song: item.song,
        place,
        points,
        ...stats,
        rarity,
        status: place ? `#${place} Финал` : "Полуфинал (NQ)",
        youtubeId
      });
    }
  }

  if (allCards.length > 0) {
    fs.writeFileSync(
      path.resolve("data/cards.json"),
      JSON.stringify(allCards, null, 2),
      "utf-8"
    );
    console.log(`Готово! Сохранено ${allCards.length} карточек в data/cards.json`);
  } else {
    console.log("Не удалось распарсить страницы (возможно, сайт использует клиентский рендеринг). Текущий data/cards.json сохранён без изменений.");
  }
}

run();
