import { getSupabaseClient, getSupabaseConfig } from '../storage/supabaseClient';

export interface SyncedGmailLogItem {
  gmail_message_id: string;
  subject: string;
  trip_id: string | null;
  status: 'imported' | 'merged' | 'skipped' | 'error';
  summary: string;
  synced_at: string;
}

export interface GmailSyncStatus {
  configured: boolean;
  bridgeUrlPreview: string;
  lastSyncAt: string | null;
  lastSyncSummary: string;
  hasGeminiKey: boolean;
  recentLogs: SyncedGmailLogItem[];
}

export interface GmailSyncRunResult {
  ok: boolean;
  configured: boolean;
  checkedCount: number;
  newCount: number;
  importedCount: number;
  skippedCount: number;
  hasMore?: boolean;
  summaries: string[];
  lastSyncAt?: string;
  message: string;
}

async function callGmailSyncFn<T>(payload: Record<string, unknown>): Promise<T> {
  const client = getSupabaseClient();
  const cfg = getSupabaseConfig();
  if (!client || !cfg.url || !cfg.anonKey) {
    throw new Error('Supabase 클라우드 연결이 설정되지 않았습니다.');
  }
  const { data: sessData } = await client.auth.getSession();
  const token = sessData.session?.access_token;
  if (!token) {
    throw new Error('먼저 클라우드 계정에 로그인해 주세요.');
  }

  const endpoint = `${cfg.url.replace(/\/+$/, '')}/functions/v1/gmail-sync`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: cfg.anonKey,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & T;
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Gmail 동기화 서버 오류 (HTTP ${res.status})`);
  }
  return data;
}

export async function getGmailSyncStatus(): Promise<GmailSyncStatus> {
  try {
    const res = await callGmailSyncFn<GmailSyncStatus>({ action: 'status' });
    return {
      configured: Boolean(res.configured),
      bridgeUrlPreview: res.bridgeUrlPreview || '',
      lastSyncAt: res.lastSyncAt || null,
      lastSyncSummary: res.lastSyncSummary || '',
      hasGeminiKey: Boolean(res.hasGeminiKey),
      recentLogs: Array.isArray(res.recentLogs) ? res.recentLogs : [],
    };
  } catch {
    return {
      configured: false,
      bridgeUrlPreview: '',
      lastSyncAt: null,
      lastSyncSummary: '',
      hasGeminiKey: false,
      recentLogs: [],
    };
  }
}

export async function saveGmailBridgeConfig(
  bridgeUrl: string,
  bridgeSecret: string
): Promise<{ configured: boolean; bridgeUrlPreview: string; email?: string }> {
  return callGmailSyncFn<{ configured: boolean; bridgeUrlPreview: string; email?: string }>({
    action: 'save_bridge',
    bridgeUrl: bridgeUrl.trim(),
    bridgeSecret: bridgeSecret.trim(),
  });
}

export async function deleteGmailBridgeConfig(): Promise<void> {
  await callGmailSyncFn({ action: 'delete_bridge' });
}

export async function triggerGmailSyncNow(): Promise<GmailSyncRunResult> {
  return callGmailSyncFn<GmailSyncRunResult>({ action: 'sync_now' });
}

export function generateBridgeSecretToken(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `tf_${hex}`;
}

export function buildAppsScriptBridgeCode(secretToken: string): string {
  const safeToken = (secretToken || 'tf_replace_with_token').replace(/'/g, '');
  return `// TripFlow Gmail 실시간 자동 동기화 브릿지 (무료 · 만료 없음)
const SECRET_TOKEN = '${safeToken}';

function doGet(e) {
  try {
    const token = (e && e.parameter && e.parameter.token) || '';
    if (token !== SECRET_TOKEN) {
      return jsonOut({ ok: false, error: 'unauthorized' });
    }
    const action = (e && e.parameter && e.parameter.action) || 'list';
    if (action === 'ping') {
      return jsonOut({ ok: true, email: Session.getActiveUser().getEmail() || '' });
    }

    const limit = Math.min(20, Math.max(1, Number((e.parameter && e.parameter.limit) || 12)));
    const threads = GmailApp.search('in:inbox newer_than:60d', 0, limit);
    const messages = [];

    for (let i = 0; i < threads.length; i++) {
      const msgs = threads[i].getMessages();
      const msg = msgs[msgs.length - 1];
      const attachments = [];
      const rawAtts = msg.getAttachments({ includeInlineImages: false, includeAttachments: true });
      for (let j = 0; j < rawAtts.length && attachments.length < 1; j++) {
        const att = rawAtts[j];
        const ct = att.getContentType() || '';
        const bytes = att.getBytes();
        if ((ct === 'application/pdf' || ct.indexOf('image/') === 0) && bytes.length <= 3 * 1024 * 1024) {
          attachments.push({
            name: att.getName() || 'attachment',
            mimeType: ct,
            base64: Utilities.base64Encode(bytes),
          });
        }
      }

      messages.push({
        id: msg.getId(),
        threadId: threads[i].getId(),
        subject: msg.getSubject() || '',
        from: msg.getFrom() || '',
        dateIso: msg.getDate().toISOString(),
        bodyText: (msg.getPlainBody() || '').slice(0, 10000),
        attachments: attachments,
      });
    }

    return jsonOut({ ok: true, messages: messages });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
`;
}
