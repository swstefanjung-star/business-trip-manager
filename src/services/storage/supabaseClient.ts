import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { FileFolder, StoredFileMeta, TripBundle } from '../../types/trip';

const CONFIG_KEY = 'tripflow_supabase_config_v1';

export interface SupabaseRuntimeConfig {
  url: string;
  anonKey: string;
}

export function getSupabaseConfig(): SupabaseRuntimeConfig {
  const envUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
  const envKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';
  if (envUrl && envKey) {
    return { url: envUrl, anonKey: envKey };
  }
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SupabaseRuntimeConfig;
      if (parsed.url && parsed.anonKey) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return { url: '', anonKey: '' };
}

export function saveSupabaseConfig(cfg: SupabaseRuntimeConfig): void {
  localStorage.setItem(CONFIG_KEY, JSON.stringify({ url: cfg.url.trim(), anonKey: cfg.anonKey.trim() }));
  cachedClient = null;
}

export function clearSupabaseConfig(): void {
  localStorage.removeItem(CONFIG_KEY);
  cachedClient = null;
}

export function isSupabaseConfigured(): boolean {
  const cfg = getSupabaseConfig();
  return Boolean(cfg.url && cfg.anonKey);
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (cachedClient) return cachedClient;
  const cfg = getSupabaseConfig();
  if (!cfg.url || !cfg.anonKey) return null;
  cachedClient = createClient(cfg.url, cfg.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
  });
  return cachedClient;
}

export function getAppRedirectUrl(): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.origin}${window.location.pathname}`;
}

export async function signInWithGoogle(): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, error: 'Supabase 프로젝트 연결 정보가 설정되지 않았습니다.' };
  }
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: getAppRedirectUrl(),
      queryParams: {
        prompt: 'select_account',
      },
    },
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function signInWithMagicLink(email: string): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, error: 'Supabase 프로젝트 연결 정보가 설정되지 않았습니다.' };
  }
  const { error } = await client.auth.signInWithOtp({
    email: email.trim(),
    options: {
      emailRedirectTo: getAppRedirectUrl(),
    },
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function checkGoogleOAuthEnabled(): Promise<boolean> {
  const cfg = getSupabaseConfig();
  if (!cfg.url || !cfg.anonKey) return false;
  try {
    const res = await fetch(`${cfg.url.replace(/\/+$/, '')}/auth/v1/settings`, {
      headers: { apikey: cfg.anonKey },
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { external?: { google?: boolean } };
    return Boolean(data.external?.google);
  } catch {
    return false;
  }
}

/**
 * Supabase Free 클라우드 파일 업로드 (Private Bucket: trip-files)
 */
export async function uploadFileToSupabase(
  userId: string,
  tripId: string,
  folder: FileFolder,
  meta: StoredFileMeta,
  blob: Blob
): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const safeName = meta.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${userId}/${tripId}/${folder}/${meta.id}_${safeName}`;
  const { error } = await client.storage.from('trip-files').upload(storagePath, blob, {
    contentType: meta.mimeType,
    upsert: true,
  });
  if (error) throw error;
  return storagePath;
}

/**
 * Supabase Free 클라우드에서 해당 출장의 첨부파일 전체 삭제 (용량 확보)
 */
export async function purgeTripFilesFromSupabase(userId: string, tripId: string): Promise<number> {
  const client = getSupabaseClient();
  if (!client) return 0;
  const { data: rows, error } = await client
    .from('trip_files')
    .select('id, storage_path')
    .eq('user_id', userId)
    .eq('trip_id', tripId);
  if (error || !rows || rows.length === 0) return 0;

  const paths = rows.map((r: { storage_path: string }) => r.storage_path).filter(Boolean);
  if (paths.length > 0) {
    await client.storage.from('trip-files').remove(paths);
  }
  await client.from('trip_files').delete().eq('user_id', userId).eq('trip_id', tripId);
  return paths.length;
}

/**
 * 출장 번들 JSON을 Supabase trips/하위 테이블과 동기화 (로그인된 경우)
 */
export async function pushTripSummaryToSupabase(bundle: TripBundle): Promise<{ ok: boolean; message: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, message: 'Supabase 연결 정보가 설정되지 않았습니다.' };
  }
  const { data: userData } = await client.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) {
    return { ok: false, message: '먼저 Supabase 계정으로 로그인해 주세요.' };
  }

  const t = bundle.trip;
  const { error } = await client.from('trips').upsert({
    id: t.id,
    user_id: userId,
    title: t.title,
    purpose: t.purpose,
    destination_country: t.destinationCountry,
    destination_city: t.destinationCity,
    region_grade: t.regionGrade,
    organization: t.organization,
    start_date: t.startDate,
    end_date: t.endDate,
    status: t.status,
    default_currency: t.defaultCurrency,
    default_exchange_rate: t.defaultExchangeRate,
    advance_payment_krw: t.advancePaymentKrw,
    corp_submitted: t.corpSubmitted,
    personal_submitted: t.personalSubmitted,
    payment_completed: t.paymentCompleted,
    payment_date: t.paymentDate,
    payment_amount_krw: t.paymentAmountKrw,
    archived_at: t.archivedAt,
    archive_checksum: t.archiveChecksum,
    cloud_storage_cleaned: t.cloudStorageCleaned,
    notes: t.notes,
  });

  if (error) {
    return { ok: false, message: `동기화 실패: ${error.message}` };
  }
  return { ok: true, message: 'Supabase 클라우드에 출장 데이터가 동기화되었습니다.' };
}
