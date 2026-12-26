import { APP_CONFIG } from "./config.js";

let supabase = null;

export function getSupabaseConfig() {
  const url = localStorage.getItem("ub_custom_sb_url") || APP_CONFIG.SUPABASE_URL || "";
  const key = localStorage.getItem("ub_custom_sb_key") || APP_CONFIG.SUPABASE_ANON_KEY || "";
  return { url: url.trim(), key: key.trim() };
}

export function setCustomSupabaseConfig(url, key) {
  if (url?.trim()) localStorage.setItem("ub_custom_sb_url", url.trim());
  else localStorage.removeItem("ub_custom_sb_url");
  if (key?.trim()) localStorage.setItem("ub_custom_sb_key", key.trim());
  else localStorage.removeItem("ub_custom_sb_key");
  supabase = null;
}

export async function initSupabase() {
  const { url, key } = getSupabaseConfig();
  if (!url || !key) return null;
  if (supabase) return supabase;
  try {
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
    supabase = createClient(url, key);
    return supabase;
  } catch (err) {
    console.warn("Supabase init failed, falling back to local mode:", err);
    return null;
  }
}

export async function signUpEmail(email, password, username) {
  const client = await initSupabase();
  if (!client) throw new Error("Supabase не настроен. Укажите URL и Anon Key в Настройках или js/config.js.");
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: { data: { username } }
  });
  if (error) throw error;
  if (data.user) {
    await client.from("profiles").upsert({
      id: data.user.id,
      username: username || email.split("@")[0],
      coins: APP_CONFIG.STARTING_COINS,
      collection: [],
      squad: [null, null, null, null, null],
      wins: 0,
      losses: 0
    });
  }
  return data.user;
}

export async function signInEmail(email, password) {
  const client = await initSupabase();
  if (!client) throw new Error("Supabase не настроен. Укажите URL и Anon Key в Настройках или js/config.js.");
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.user;
}

export async function signOutUser() {
  const client = await initSupabase();
  if (client) await client.auth.signOut();
}

export async function getCurrentUser() {
  const client = await initSupabase();
  if (!client) return null;
  const { data } = await client.auth.getUser();
  return data?.user || null;
}

export async function loadCloudProfile(userId) {
  const client = await initSupabase();
  if (!client || !userId) return null;
  const { data, error } = await client
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .single();
  if (error) return null;
  return data;
}

export async function saveCloudProfile(userId, state) {
  const client = await initSupabase();
  if (!client || !userId) return;
  await client.from("profiles").upsert({
    id: userId,
    username: state.username,
    coins: state.coins,
    collection: state.collection,
    squad: state.squad,
    wins: state.wins,
    losses: state.losses,
    last_daily: state.lastDaily || null,
    updated_at: new Date().toISOString()
  });
}
