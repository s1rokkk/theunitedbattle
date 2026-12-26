// ============================================================
// UNITED BATTLE — CONFIGURATION
// ============================================================
// 1. Supabase (Login/Password + Cloud Save)
//    Create a free project at https://supabase.com
//    Run supabase/schema.sql in Supabase SQL Editor, then paste keys below.
//
// 2. YouTube Data API v3 (Auto-fetch video clips & thumbnails by Song + Artist)
//    Get a free key at https://console.cloud.google.com/apis/library/youtube.googleapis.com
//    You can also paste the key directly inside the game's Settings modal!
// ============================================================

export const APP_CONFIG = {
  SUPABASE_URL: "",          // e.g. "https://xyzcompany.supabase.co"
  SUPABASE_ANON_KEY: "",     // e.g. "eyJhbGciOiJIUzI1NiIsInR5cCI6..."
  YOUTUBE_API_KEY: "",       // e.g. "AIzaSy..."
  CURRENCY_NAME: "United Coins",
  CURRENCY_SYMBOL: "UC",
  STARTING_COINS: 1200,
  DAILY_BONUS: 500
};
