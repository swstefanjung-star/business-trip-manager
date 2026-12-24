import { ExpenseCategory, ScheduleType, SettlementType, Trip } from '../../types/trip';
import { getSupabaseClient } from '../storage/supabaseClient';
import { compressImageFile } from '../../utils/imageCompress';

export interface AiKeyStatus {
  configured: boolean;
  source: 'supabase_secret' | 'user_vault' | 'none';
  model?: string;
  error?: string;
}

export interface ParsedReceiptResult {
  date: string;
  merchant: string;
  currency: string;
  amountOriginal: number;
  category: ExpenseCategory;
  settlementType: SettlementType;
  cardLabel?: string;
  purpose: string;
  notes?: string;
}

export interface ParsedScheduleItem {
  date: string;
  startTime: string;
  endTime: string;
  type: ScheduleType;
  title: string;
  location: string;
  address?: string;
  notes?: string;
}

async function fileToBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  let blob: Blob = file;
  let mimeType = file.type || 'image/jpeg';
  if (file.type.startsWith('image/')) {
    const compressed = await compressImageFile(file, { maxDimension: 1400, quality: 0.82 });
    blob = compressed.blob;
    mimeType = compressed.mimeType || 'image/jpeg';
  }
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return { base64: btoa(binary), mimeType };
}

async function invokeAiParse<T>(body: Record<string, unknown>): Promise<T> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase 클라우드가 연결되지 않았습니다.');
  }
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session) {
    throw new Error('먼저 [연동] 탭에서 로그인해 주세요.');
  }

  const { data, error } = await client.functions.invoke('ai-parse', {
    body,
  });

  if (error) {
    throw new Error(error.message || 'AI 판독 서버 호출에 실패했습니다.');
  }
  const payload = data as { ok?: boolean; error?: string } & T;
  if (!payload?.ok) {
    throw new Error(payload?.error || 'AI 판독 처리에 실패했습니다.');
  }
  return payload;
}

export async function getAiParseStatus(): Promise<AiKeyStatus> {
  try {
    const res = await invokeAiParse<{ configured: boolean; source: AiKeyStatus['source']; model?: string }>({
      action: 'status',
    });
    return {
      configured: Boolean(res.configured),
      source: res.source || 'none',
      model: res.model,
    };
  } catch (err) {
    return {
      configured: false,
      source: 'none',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function saveUserGeminiApiKey(apiKey: string): Promise<AiKeyStatus> {
  const res = await invokeAiParse<{ configured: boolean; source: AiKeyStatus['source']; model?: string }>({
    action: 'save_key',
    apiKey: apiKey.trim(),
  });
  return {
    configured: Boolean(res.configured),
    source: res.source || 'user_vault',
    model: res.model,
  };
}

export async function deleteUserGeminiApiKey(): Promise<AiKeyStatus> {
  const res = await invokeAiParse<{ configured: boolean; source: AiKeyStatus['source'] }>({
    action: 'delete_key',
  });
  return {
    configured: Boolean(res.configured),
    source: res.source || 'none',
  };
}

export async function parseReceiptWithAi(opts: {
  file?: File | null;
  text?: string;
  trip: Trip;
}): Promise<ParsedReceiptResult> {
  let imageBase64 = '';
  let mimeType = 'image/jpeg';
  if (opts.file) {
    const encoded = await fileToBase64(opts.file);
    imageBase64 = encoded.base64;
    mimeType = encoded.mimeType;
  }

  const res = await invokeAiParse<{ result: ParsedReceiptResult }>({
    action: 'parse_receipt',
    imageBase64,
    mimeType,
    text: opts.text || '',
    tripContext: {
      country: opts.trip.destinationCountry,
      city: opts.trip.destinationCity,
      defaultCurrency: opts.trip.defaultCurrency,
      startDate: opts.trip.startDate,
      endDate: opts.trip.endDate,
    },
  });
  return res.result;
}

export async function parseScheduleWithAi(opts: {
  file?: File | null;
  text?: string;
  trip: Trip;
}): Promise<ParsedScheduleItem[]> {
  let imageBase64 = '';
  let mimeType = 'image/jpeg';
  if (opts.file) {
    const encoded = await fileToBase64(opts.file);
    imageBase64 = encoded.base64;
    mimeType = encoded.mimeType;
  }

  const res = await invokeAiParse<{ items: ParsedScheduleItem[] }>({
    action: 'parse_schedule',
    imageBase64,
    mimeType,
    text: opts.text || '',
    tripContext: {
      country: opts.trip.destinationCountry,
      city: opts.trip.destinationCity,
      startDate: opts.trip.startDate,
      endDate: opts.trip.endDate,
    },
  });
  return res.items || [];
}
