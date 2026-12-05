import { createClient } from '@supabase/supabase-js';
import { App } from '@capacitor/app';

const SUPABASE_URL = 'https://yexmnedkkkfdtatyolhz.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_vagZGzP3RKbbo7Mbm8owmQ_-n_WV2Xk';
const BUCKET = 'profile-photos';
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
});
const LOGIN_EMAIL = 'thenikahmatrimony@gmail.com';
let realtimeChannel = null;
let syncing = false;
let syncAgain = false;

const localRecords = () => JSON.parse(localStorage.getItem('tnm_records') || '[]');
const deletedIds = () => JSON.parse(localStorage.getItem('tnm_deleted_ids') || '[]');
const saveDeletedIds = ids => localStorage.setItem('tnm_deleted_ids', JSON.stringify([...new Set(ids)]));
const legacyUid = r => { const v = String(r.bio || '') + '|' + String(r.registeredMobile || '') + '|' + String(r.join || '') + '|' + String(r.pkg || ''); let h = 2166136261; for (let i = 0; i < v.length; i++) h = Math.imul(h ^ v.charCodeAt(i), 16777619); return 'legacy-' + encodeURIComponent(String(r.shortId || r.id || 'unknown')) + '-' + String(r.id ?? 'unknown') + '-' + (h >>> 0).toString(36); };
const ensureUid = r => ({ ...r, recordUid: r.recordUid || legacyUid(r) });
const profileKey = r => String(r.recordUid || legacyUid(r));
const isUid = id => /^(tnm-|legacy-|TNMF|TNMM|TNM)/i.test(String(id || ''));
const dataUrlParts = value => {
  const match = /^data:(image\/[\w.+-]+);base64,(.+)$/s.exec(value || '');
  if (!match) throw new Error('A saved profile photo has an unsupported format.');
  const ext = match[1].includes('png') ? 'png' : match[1].includes('webp') ? 'webp' : 'jpg';
  return { contentType: match[1], base64: match[2], ext };
};

async function uploadPhoto(profileId, photo, index) {
  if (!String(photo).startsWith('data:image/')) return photo;
  const { contentType, base64, ext } = dataUrlParts(photo);
  const path = profileId + '/' + index + '.' + ext;
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, {
    contentType, upsert: true, cacheControl: '3600'
  });
  if (error) throw error;
  return { __tnmStoragePath: path };
}
async function dataForCloud(record) {
  const safe = ensureUid(record);
  const photos = [];
  for (let i = 0; i < (safe.photos || []).length; i++) photos.push(await uploadPhoto(profileKey(safe), safe.photos[i], i));
  return { ...safe, photos };
}
async function dataForDevice(record) {
  const photos = [];
  for (const photo of record.photos || []) {
    if (photo && typeof photo === 'object' && photo.__tnmStoragePath) {
      const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(photo.__tnmStoragePath, 60 * 60 * 24 * 30);
      if (error) throw error;
      const response = await fetch(data.signedUrl);
      if (!response.ok) throw new Error('Could not download a saved profile photo.');
      const blob = await response.blob();
      photos.push(await new Promise((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob);
      }));
    } else photos.push(photo);
  }
  return { ...record, photos };
}

async function processRecoveryUrl(url) {
  try {
    const parsed = new URL(url);
    const params = new URLSearchParams(parsed.hash.replace(/^#/, '') || parsed.search.replace(/^\\?/, ''));
    const access_token = params.get('access_token');
    const refresh_token = params.get('refresh_token');
    const type = params.get('type');
    if (!access_token || !refresh_token || type !== 'recovery') return false;
    const { error } = await supabase.auth.setSession({ access_token, refresh_token });
    if (error) throw error;
    window.TNMRecoveryPending = true;
    window.dispatchEvent(new CustomEvent('tnm-password-recovery'));
    return true;
  } catch (error) {
    console.error('TNM password recovery:', error);
    window.TNMRecoveryError = error.message || 'Password recovery link could not be opened.';
    window.dispatchEvent(new CustomEvent('tnm-password-recovery-error'));
    return false;
  }
}
App.addListener('appUrlOpen', ({ url }) => { processRecoveryUrl(url); });
App.getLaunchUrl().then(result => { if (result && result.url) processRecoveryUrl(result.url); }).catch(() => {});
export async function updatePassword(password) {
  if (!password || password.length < 8) throw new Error('Password must be at least 8 characters.');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Recovery session expired. Please request a new password email.');
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
}
export async function ready() {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error) throw error;
  return session;
}
export async function getSession() {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error) throw error;
  return session;
}
export async function resetPassword() {
  const { error } = await supabase.auth.resetPasswordForEmail(LOGIN_EMAIL, {
    redirectTo: 'com.thenikahmatrimony.app://auth/reset'
  });
  if (error) throw error;
}
export async function login(loginId, password) {
  if (String(loginId).trim().toLowerCase() !== 'thenikahmatrimony') throw new Error('Login ID is incorrect.');
  if (!password) throw new Error('Please enter your password.');
  const { data, error } = await supabase.auth.signInWithPassword({ email: LOGIN_EMAIL, password });
  if (error) throw new Error(error.message);
  return data;
}
export async function logout() {
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) throw error;
}
export async function syncNow() {
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  try {
    const session = await getSession();
    if (!session) throw new Error('Please login first.');

    const local = localRecords().map(ensureUid);
    const deleted = deletedIds().filter(isUid);
    const [{ data: remoteRows, error: fetchError }, { data: tombstoneRows, error: tombstoneError }] = await Promise.all([
      supabase.from('tnm_profiles').select('profile_id,data,updated_at'),
      supabase.from('tnm_deleted_profiles').select('profile_id,deleted_at')
    ]);
    if (fetchError) throw fetchError;
    if (tombstoneError) throw tombstoneError;

    // Safety stop: an empty device plus an empty SELECT can mean RLS returned no visible rows.
    // Never interpret that combination as a genuine empty account or write/apply an empty dataset.
    if (local.length === 0 && (!remoteRows || remoteRows.length === 0)) {
      throw new Error('Cloud aur is device se koi saved biodata read nahi hua. Koi data overwrite nahi hua. Check karein ke admin login sahi hai aur Supabase mein profiles visible hain.');
    }

    // Canonical tombstones always win. Local and remote copies must never
    // resurrect a profile after any admin has permanently deleted it.
    const tombstoneMap = new Map((tombstoneRows || [])
      .filter(row => isUid(row.profile_id))
      .map(row => [String(row.profile_id), row]));
    for (const uid of deleted) tombstoneMap.set(String(uid), { profile_id: String(uid), pending: true });

    // Migrate legacy rows only when their canonical record is not deleted.
    const remoteMap = new Map();
    for (const row of (remoteRows || [])) {
      const record = ensureUid(row.data || { id: row.profile_id, shortId: row.profile_id, photos: [] });
      const uid = profileKey(record);
      if (tombstoneMap.has(uid)) {
        const { error } = await supabase.from('tnm_profiles').delete().eq('profile_id', row.profile_id);
        if (error) throw error;
        continue;
      }
      const normalized = { ...row, profile_id: uid, data: record };
      const existing = remoteMap.get(uid);
      const existingTime = existing ? Number(existing.data?.updatedAt || new Date(existing.updated_at).getTime() || 0) : 0;
      const thisTime = Number(record.updatedAt || new Date(row.updated_at).getTime() || 0);
      if (!existing || thisTime >= existingTime) remoteMap.set(uid, normalized);

      if (row.profile_id !== uid) {
        const prepared = await dataForCloud(record);
        const { error: migrationError } = await supabase.from('tnm_profiles').upsert({
          profile_id: uid, data: prepared, updated_at: row.updated_at || new Date().toISOString()
        }, { onConflict: 'profile_id' });
        if (migrationError) throw migrationError;
        const { error: removeLegacyError } = await supabase.from('tnm_profiles').delete().eq('profile_id', row.profile_id);
        if (removeLegacyError) throw removeLegacyError;
      }
    }

    const localMap = new Map(local.map(record => [profileKey(record), record]));
    const merged = new Map();

    for (const [uid, record] of localMap) {
      if (tombstoneMap.has(uid)) continue;
      const localTime = Number(record.updatedAt || 0);
      const remote = remoteMap.get(uid);
      const remoteTime = remote ? Number(remote.data?.updatedAt || new Date(remote.updated_at).getTime() || 0) : 0;
      if (!remote || localTime >= remoteTime) {
        const prepared = await dataForCloud(record);
        const { error } = await supabase.from('tnm_profiles').upsert({
          profile_id: uid, data: prepared, updated_at: new Date(Math.max(Date.now(), localTime)).toISOString()
        }, { onConflict: 'profile_id' });
        if (error) throw error;
        merged.set(uid, record);
      } else {
        merged.set(uid, await dataForDevice(remote.data));
      }
    }

    for (const [uid, remote] of remoteMap) {
      if (!localMap.has(uid) && !tombstoneMap.has(uid)) merged.set(uid, await dataForDevice(remote.data));
    }

    for (const uid of deleted) {
      const { error: tombstoneError } = await supabase.from('tnm_deleted_profiles').upsert({
        profile_id: uid, deleted_at: new Date().toISOString()
      }, { onConflict: 'profile_id' });
      if (tombstoneError) throw tombstoneError;
      const { error } = await supabase.from('tnm_profiles').delete().eq('profile_id', uid);
      if (error) throw error;
      tombstoneMap.set(uid, { profile_id: uid });
      merged.delete(uid);
    }
    for (const uid of tombstoneMap.keys()) {
      merged.delete(uid);
      const { error } = await supabase.from('tnm_profiles').delete().eq('profile_id', uid);
      if (error) throw error;
    }

    const outputMap = new Map([...merged.values()].map(record => [profileKey(record), record]));
    for (const latestRaw of localRecords()) {
      const latest = ensureUid(latestRaw);
      const uid = profileKey(latest);
      if (tombstoneMap.has(uid)) continue;
      const synced = outputMap.get(uid);
      if (!synced || Number(latest.updatedAt || 0) > Number(synced.updatedAt || 0)) outputMap.set(uid, latest);
    }
    saveDeletedIds([]);
    const output = [...outputMap.values()];
    if (window.TNMApplyCloudRecords) window.TNMApplyCloudRecords(output);
    else localStorage.setItem('tnm_records', JSON.stringify(output));
    return output.length;
  } finally {
    syncing = false;
    if (syncAgain) {
      syncAgain = false;
      Promise.resolve().then(() => syncNow()).catch(error => console.warn('TNM queued sync failed:', error.message));
    }
  }
}
export function startRealtime() {
  if (realtimeChannel) return;
  realtimeChannel = supabase.channel('tnm-profile-updates')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tnm_profiles' }, async () => {
      if (document.visibilityState === 'visible' && (await getSession()) && !syncing) {
        try { await syncNow(); } catch (error) { console.warn('TNM background sync:', error.message); }
      }
    }).subscribe();
}
window.TNMSupabase = { ready, getSession, login, resetPassword, logout, syncNow, startRealtime, updatePassword };
