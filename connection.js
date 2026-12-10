// The publishable key identifies this public site. Supabase Auth identifies each visitor.
const PROJECT_URL = 'https://cbluzwpzyxkmnjhepjoy.supabase.co';
const PUBLIC_KEY = 'sb_publishable_PZd0EofehqHxCg0ypiSvSQ_7Hi-vQmI';
const cloud = supabase.createClient(PROJECT_URL, PUBLIC_KEY, {
  auth: { storage: sessionStorage, storageKey: 'campuscart.cloud.auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
});
