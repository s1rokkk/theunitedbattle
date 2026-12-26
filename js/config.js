// Настройки подключения Supabase и YouTube Data API v3.
// Можно указать ключи прямо здесь перед публикацией на GitHub Pages
// или ввести их прямо в приложении в разделе «Аккаунт Supabase -> Настройка ключей».

export const DEFAULT_CONFIG = {
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',
  YOUTUBE_API_KEY: '',
};

const STORAGE_KEY = 'united_battle_runtime_config_v1';

export function getConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      SUPABASE_URL: (parsed.SUPABASE_URL || DEFAULT_CONFIG.SUPABASE_URL || '').trim(),
      SUPABASE_ANON_KEY: (parsed.SUPABASE_ANON_KEY || DEFAULT_CONFIG.SUPABASE_ANON_KEY || '').trim(),
      YOUTUBE_API_KEY: (parsed.YOUTUBE_API_KEY || DEFAULT_CONFIG.YOUTUBE_API_KEY || '').trim(),
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(partial) {
  const next = { ...getConfig(), ...partial };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}
