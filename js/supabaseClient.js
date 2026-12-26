// Интеграция авторизации (логин/пароль) и облачного сохранения через Supabase
// При отсутствии ключей автоматически работает в локальном гостевом режиме.

import { getConfig } from './config.js';

let supabase = null;
let currentUser = null;
let currentProfile = null;
let syncTimer = null;

export async function initSupabase() {
  const { SUPABASE_URL, SUPABASE_ANON_KEY } = getConfig();
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    supabase = null;
    currentUser = null;
    currentProfile = null;
    return { configured: false, user: null };
  }

  try {
    const mod = await import('https://esm.sh/@supabase/supabase-js@2');
    supabase = mod.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });

    const { data } = await supabase.auth.getSession();
    currentUser = data?.session?.user || null;
    if (currentUser) {
      await fetchProfile();
    }
    return { configured: true, user: currentUser };
  } catch (err) {
    console.warn('Supabase init fallback:', err);
    supabase = null;
    return { configured: false, user: null, error: err.message };
  }
}

export function isSupabaseConfigured() {
  return Boolean(supabase);
}

export function getAuthUser() {
  return currentUser;
}

export function getAuthProfile() {
  return currentProfile;
}

async function fetchProfile() {
  if (!supabase || !currentUser) return null;
  const { data } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', currentUser.id)
    .maybeSingle();
  currentProfile = data || {
    id: currentUser.id,
    username: currentUser.user_metadata?.username || currentUser.email?.split('@')[0] || 'Игрок',
  };
  return currentProfile;
}

export async function signUpWithEmail(email, password, username) {
  if (!supabase) {
    throw new Error('Сначала укажи Supabase URL и Anon Key в разделе настроек ниже.');
  }
  const cleanName = (username || email.split('@')[0]).trim();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { username: cleanName } },
  });
  if (error) throw error;
  currentUser = data.user || null;
  if (currentUser && data.session) {
    await fetchProfile();
  }
  return { user: currentUser, needsEmailConfirm: !data.session };
}

export async function signInWithEmail(email, password) {
  if (!supabase) {
    throw new Error('Сначала укажи Supabase URL и Anon Key в разделе настроек ниже.');
  }
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  currentUser = data.user || null;
  await fetchProfile();
  return { user: currentUser, profile: currentProfile };
}

export async function signOutUser() {
  if (supabase) {
    await supabase.auth.signOut();
  }
  currentUser = null;
  currentProfile = null;
}

export async function loadCloudProgress() {
  if (!supabase || !currentUser) return null;
  const uid = currentUser.id;

  const [profRes, cardsRes, squadRes] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', uid).maybeSingle(),
    supabase.from('user_cards').select('card_id, quantity').eq('user_id', uid),
    supabase.from('user_squads').select('slot_index, card_id').eq('user_id', uid),
  ]);

  if (profRes.error) throw profRes.error;
  const prof = profRes.data;
  if (!prof) return null;

  const inventory = {};
  (cardsRes.data || []).forEach((row) => {
    inventory[row.card_id] = row.quantity;
  });

  const squad = [null, null, null, null, null];
  (squadRes.data || []).forEach((row) => {
    if (row.slot_index >= 0 && row.slot_index < 5) {
      squad[row.slot_index] = row.card_id;
    }
  });

  return {
    notes: prof.notes ?? 1500,
    wins: prof.wins ?? 0,
    losses: prof.losses ?? 0,
    lastDailyClaim: prof.daily_claim_at ? new Date(prof.daily_claim_at).getTime() : 0,
    inventory,
    squad,
  };
}

export async function pushCloudProgress(state) {
  if (!supabase || !currentUser) return false;
  const uid = currentUser.id;

  const profilePayload = {
    id: uid,
    username: currentProfile?.username || currentUser.user_metadata?.username || currentUser.email?.split('@')[0] || 'Игрок',
    notes: state.notes,
    wins: state.wins,
    losses: state.losses,
    daily_claim_at: state.lastDailyClaim ? new Date(state.lastDailyClaim).toISOString() : null,
    updated_at: new Date().toISOString(),
  };

  await supabase.from('profiles').upsert(profilePayload, { onConflict: 'id' });

  const cardRows = Object.entries(state.inventory)
    .filter(([, qty]) => qty > 0)
    .map(([card_id, quantity]) => ({ user_id: uid, card_id, quantity }));

  if (cardRows.length > 0) {
    await supabase.from('user_cards').upsert(cardRows, { onConflict: 'user_id,card_id' });
  }

  await supabase.from('user_squads').delete().eq('user_id', uid);
  const squadRows = state.squad
    .map((card_id, slot_index) => (card_id ? { user_id: uid, slot_index, card_id } : null))
    .filter(Boolean);
  if (squadRows.length > 0) {
    await supabase.from('user_squads').insert(squadRows);
  }

  return true;
}

export function scheduleCloudSync(state) {
  if (!supabase || !currentUser) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    pushCloudProgress(state).catch((err) => console.warn('Cloud sync error:', err));
  }, 900);
}
