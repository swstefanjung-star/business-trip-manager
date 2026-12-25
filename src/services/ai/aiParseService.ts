import {
  ExpenseCategory,
  FlightLiveStatus,
  FlightRecord,
  MealSlotRecommendation,
  RestaurantTag,
  ScheduleType,
  SettlementType,
  Trip,
} from '../../types/trip';
import { getSupabaseClient } from '../storage/supabaseClient';
import { compressImageFile } from '../../utils/imageCompress';
import { uid } from '../../utils/format';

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

export interface EmptyMealSlotInput {
  slotKey: string;
  date: string;
  mealLabel: string;
  startTime: string;
  endTime: string;
  anchorLocation: string;
  contextNote: string;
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
    throw new Error(error.message || 'AI 서버 호출에 실패했습니다.');
  }
  const payload = data as { ok?: boolean; error?: string } & T;
  if (!payload?.ok) {
    throw new Error(payload?.error || 'AI 요청 처리에 실패했습니다.');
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

/**
 * Google Search 실시간 그라운딩으로 항공기 실시간 운항·연착·터미널·게이트 조회
 */
export async function checkFlightsLiveStatusWithAi(
  flights: FlightRecord[]
): Promise<Record<string, FlightLiveStatus>> {
  if (flights.length === 0) return {};
  const res = await invokeAiParse<{
    checkedAt: string;
    statuses: Array<Omit<FlightLiveStatus, 'checkedAt' | 'citations'>>;
    citations?: Array<{ title: string; url: string }>;
  }>({
    action: 'check_flight_status',
    flights: flights.map((f) => ({
      id: f.id,
      airline: f.airline,
      flightNo: f.flightNo,
      departureAirport: f.departureAirport,
      departureTerminal: f.departureTerminal || '',
      departureGate: f.departureGate || '',
      arrivalAirport: f.arrivalAirport,
      arrivalTerminal: f.arrivalTerminal || '',
      departureTime: f.departureTime,
      arrivalTime: f.arrivalTime,
    })),
  });

  const checkedAt = res.checkedAt || new Date().toISOString();
  const map: Record<string, FlightLiveStatus> = {};
  for (const st of res.statuses || []) {
    const matched =
      flights.find((f) => f.id === st.flightId) ||
      flights.find(
        (f) => f.flightNo.replace(/\s+/g, '').toUpperCase() === (st.flightNo || '').replace(/\s+/g, '').toUpperCase()
      );
    const key = matched?.id || st.flightId;
    if (!key) continue;

    const prevGate = (matched?.departureGate || st.previousDepartureGate || '').trim();
    const newGate = (st.departureGate || '').trim();
    const gateChanged = Boolean(
      st.gateChanged || (prevGate && newGate && prevGate.toUpperCase() !== newGate.toUpperCase())
    );

    map[key] = {
      ...st,
      flightId: key,
      delayMinutes: Number(st.delayMinutes) || 0,
      previousDepartureGate: gateChanged ? prevGate || st.previousDepartureGate : st.previousDepartureGate,
      gateChanged,
      checkedAt,
      citations: res.citations,
    };
  }
  return map;
}

/**
 * 일정표에 식사 일정이 없는 시간대(중식/석식)를 기준으로 방문지·미팅장소·호텔·GPS 위치 주변 실제 식당 추천
 */
export async function recommendRestaurantsForEmptyMealsWithAi(opts: {
  trip: Trip;
  hotelText?: string;
  slots: EmptyMealSlotInput[];
  gps?: { lat: number; lng: number } | null;
  tagPreference?: 'all' | RestaurantTag;
}): Promise<{ checkedAt: string; items: MealSlotRecommendation[] }> {
  const res = await invokeAiParse<{
    checkedAt: string;
    recommendations: Array<Omit<MealSlotRecommendation, 'id'>>;
  }>({
    action: 'recommend_restaurants',
    tripContext: {
      country: opts.trip.destinationCountry,
      city: opts.trip.destinationCity,
      organization: opts.trip.organization,
      hotel: opts.hotelText || '',
    },
    slots: opts.slots,
    gps: opts.gps || undefined,
    tagPreference: opts.tagPreference || 'all',
  });

  const slotMap = new Map(opts.slots.map((s) => [s.slotKey, s]));
  const items: MealSlotRecommendation[] = (res.recommendations || []).map((rec) => {
    const fallbackSlot = slotMap.get(rec.slotKey) || opts.slots[0];
    return {
      id: uid(),
      slotKey: rec.slotKey || fallbackSlot?.slotKey || 'general',
      date: rec.date || fallbackSlot?.date || opts.trip.startDate,
      mealLabel: rec.mealLabel || fallbackSlot?.mealLabel || '식사',
      startTime: rec.startTime || fallbackSlot?.startTime || '18:30',
      endTime: rec.endTime || fallbackSlot?.endTime || '20:00',
      anchorLocation: rec.anchorLocation || fallbackSlot?.anchorLocation || opts.trip.destinationCity,
      name: rec.name,
      cuisine: rec.cuisine || '현지식',
      tag: (['business', 'team', 'solo', 'local'].includes(rec.tag) ? rec.tag : 'local') as RestaurantTag,
      address: rec.address || '',
      distanceNote: rec.distanceNote || '',
      priceRange: rec.priceRange || '',
      recommendedMenu: rec.recommendedMenu || '',
      openingHours: rec.openingHours || '',
      rating: typeof rec.rating === 'number' && rec.rating > 0 ? Math.min(5, Math.max(1, Math.round(rec.rating))) : 4,
      reason: rec.reason || '',
    };
  });

  return {
    checkedAt: res.checkedAt || new Date().toISOString(),
    items,
  };
}
