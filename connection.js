// The publishable key identifies this public site. Supabase Auth identifies each visitor.
const PROJECT_URL = 'https://cbluzwpzyxkmnjhepjoy.supabase.co';
const PUBLIC_KEY = 'sb_publishable_PZd0EofehqHxCg0ypiSvSQ_7Hi-vQmI';
const AUTH_STORAGE_KEY = 'campuscart.cloud.auth';

function migrateTabSession() {
  let previous;
  let session;
  try {
    previous = sessionStorage.getItem(AUTH_STORAGE_KEY);
    if (!previous) return;
    session = JSON.parse(previous);
  } catch {
    return;
  }

  if (session?.user?.app_metadata?.access_type === 'quick') return sessionStorage;

  try {
    if (session?.access_token && session?.refresh_token && !localStorage.getItem(AUTH_STORAGE_KEY)) {
      localStorage.setItem(AUTH_STORAGE_KEY, previous);
    }
    sessionStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // Keep an open tab signed in if the browser blocks persistent storage.
    return sessionStorage;
  }
}

const cloud = supabase.createClient(PROJECT_URL, PUBLIC_KEY, {
  // Supabase uses localStorage for regular sessions.
  auth: { storage: migrateTabSession(), storageKey: AUTH_STORAGE_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
});
