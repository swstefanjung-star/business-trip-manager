import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const MODEL = "gemini-helium";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResp(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

interface BridgeAttachment {
  name: string;
  mimeType: string;
  base64: string;
}

interface BridgeMessage {
  id: string;
  threadId?: string;
  subject: string;
  from: string;
  dateIso: string;
  bodyText: string;
  attachments?: BridgeAttachment[];
}

interface ParsedFlight {
  segmentType: "outbound" | "inbound" | "domestic_transfer";
  airline: string;
  flightNo: string;
  pnr: string;
  departureAirport: string;
  departureTerminal?: string;
  departureTime: string;
  arrivalAirport: string;
  arrivalTerminal?: string;
  arrivalTime: string;
  seatNo?: string;
  baggageInfo?: string;
}

interface ParsedHotel {
  hotelName: string;
  address?: string;
  phone?: string;
  checkInDate: string;
  checkInTime?: string;
  checkOutDate: string;
  checkOutTime?: string;
  confirmationNo?: string;
  roomType?: string;
  breakfastIncluded?: boolean;
  currency?: string;
  totalAmountOriginal?: number;
}

interface ParsedSchedule {
  date: string;
  startTime: string;
  endTime: string;
  type: "transport" | "meeting" | "meal" | "lodging" | "other";
  title: string;
  location?: string;
  notes?: string;
}

interface ParsedTripEmail {
  isTripRelated: boolean;
  category: "flight" | "hotel" | "application" | "schedule" | "receipt" | "other";
  title: string;
  purpose: string;
  destinationCountry: string;
  destinationCity: string;
  regionGrade: "domestic" | "overseas_a" | "overseas_b";
  organization: string;
  startDate: string;
  endDate: string;
  defaultCurrency: string;
  defaultExchangeRate: number;
  summary: string;
  flights: ParsedFlight[];
  hotels: ParsedHotel[];
  schedules: ParsedSchedule[];
  airfareKrw?: number;
  airfareCurrency?: string;
  airfareOriginal?: number;
  expenseMerchant?: string;
  expenseCurrency?: string;
  expenseAmountOriginal?: number;
  expenseCategory?: "transport" | "lodging" | "meal" | "entertainment" | "telecom" | "other";
  companionNames?: string[];
}

const SPECIAL_COUNTRIES = [
  "미국", "캐나다", "영국", "프랑스", "독일", "이탈리아", "스위스", "네덜란드", "벨기에",
  "스페인", "스웨덴", "노르웨이", "덴마크", "핀란드", "오스트리아", "일본", "호주",
  "뉴질랜드", "싱가포르", "홍콩", "아랍에미리트", "사우디아라비아", "USA", "UK",
  "Norway", "Netherlands", "Germany", "France", "Japan", "Singapore",
];

const PLACE_HINTS: Array<{
  keywords: string[];
  country: string;
  city: string;
  currency: string;
  rate: number;
}> = [
  { keywords: ["상하이", "상해", "Shanghai", "PVG", "SHA"], country: "중국", city: "상하이", currency: "CNY", rate: 195 },
  { keywords: ["베이징", "북경", "Beijing", "PEK"], country: "중국", city: "베이징", currency: "CNY", rate: 195 },
  { keywords: ["선전", "심천", "Shenzhen", "광저우", "Guangzhou", "중국", "China"], country: "중국", city: "", currency: "CNY", rate: 195 },
  { keywords: ["오슬로", "Oslo", "OSL", "노르웨이", "Norway"], country: "노르웨이", city: "오슬로", currency: "NOK", rate: 132 },
  { keywords: ["암스테르담", "Amsterdam", "AMS", "네덜란드", "Netherlands"], country: "네덜란드", city: "암스테르담", currency: "EUR", rate: 1520 },
  { keywords: ["도쿄", "Tokyo", "HND", "NRT"], country: "일본", city: "도쿄", currency: "JPY", rate: 9.5 },
  { keywords: ["오사카", "Osaka", "KIX"], country: "일본", city: "오사카", currency: "JPY", rate: 9.5 },
  { keywords: ["프랑크푸르트", "Frankfurt", "FRA", "뮌헨", "Munich", "독일", "Germany"], country: "독일", city: "프랑크푸르트", currency: "EUR", rate: 1520 },
  { keywords: ["파리", "Paris", "CDG", "프랑스", "France"], country: "프랑스", city: "파리", currency: "EUR", rate: 1520 },
  { keywords: ["런던", "London", "LHR", "영국", "UK"], country: "영국", city: "런던", currency: "GBP", rate: 1760 },
  { keywords: ["싱가포르", "Singapore", "SIN"], country: "싱가포르", city: "싱가포르", currency: "SGD", rate: 1050 },
  { keywords: ["홍콩", "Hong Kong", "HKG"], country: "홍콩", city: "홍콩", currency: "HKD", rate: 180 },
  { keywords: ["뉴욕", "New York", "JFK", "EWR", "휴스턴", "Houston", "미국", "USA"], country: "미국", city: "뉴욕", currency: "USD", rate: 1400 },
  { keywords: ["두바이", "Dubai", "DXB", "UAE"], country: "아랍에미리트", city: "두바이", currency: "AED", rate: 380 },
  { keywords: ["하노이", "호치민", "베트남", "Vietnam", "SGN", "HAN"], country: "베트남", city: "호치민", currency: "VND", rate: 0.056 },
];

const NON_TRIP_RE =
  /(magic\s*link|confirm\s*your\s*signup|verify\s*your\s*email|security\s*alert|보안\s*알림|인증\s*코드|로그인\s*링크|비밀번호\s*재설정|newsletter|unsubscribe|광고\)|\(광고\)|프로모션|Supabase\s*Auth)/i;

const EN_MONTHS: Record<string, string> = {
  JAN: "01", FEB: "02", MAR: "03", APR: "04", MAY: "05", JUN: "06",
  JUL: "07", AUG: "08", SEP: "09", OCT: "10", NOV: "11", DEC: "12",
};

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function isValidYmd(s: unknown): s is string {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.trim());
}

function addDays(ymd: string, delta: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function diffDaysInclusive(start: string, end: string): { days: number; nights: number } {
  const s = new Date(`${start}T00:00:00Z`).getTime();
  const e = new Date(`${end}T00:00:00Z`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return { days: 1, nights: 0 };
  const nights = Math.round((e - s) / (1000 * 60 * 60 * 24));
  return { days: nights + 1, nights };
}

function detectRegionGrade(country: string): "domestic" | "overseas_a" | "overseas_b" {
  const c = (country || "").trim();
  if (!c || c === "대한민국" || c === "한국" || c.toLowerCase() === "korea") return "domestic";
  if (SPECIAL_COUNTRIES.some((sc) => c.toLowerCase().includes(sc.toLowerCase()))) return "overseas_a";
  return "overseas_b";
}

function maskUrl(raw: string): string {
  if (!raw) return "";
  if (raw.length <= 42) return raw;
  return `${raw.slice(0, 36)}...${raw.slice(-8)}`;
}

function extractInteractionText(data: Record<string, unknown>): string {
  if (typeof data.output_text === "string" && data.output_text.trim()) {
    return data.output_text;
  }
  const steps = Array.isArray(data.steps) ? data.steps : [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i] as { type?: string; content?: Array<{ type?: string; text?: string }> };
    if (step?.type === "model_output" && Array.isArray(step.content)) {
      const joined = step.content
        .filter((c) => c?.type === "text" && typeof c.text === "string")
        .map((c) => c.text)
        .join("");
      if (joined.trim()) return joined;
    }
  }
  return "";
}

async function parseEmailWithGemini(
  apiKey: string,
  msg: BridgeMessage
): Promise<ParsedTripEmail> {
  const systemInstruction = `당신은 기업 해외출장 관리 비서 AI입니다. 수신된 이메일(본문 + 첨부 PDF/이미지)을 분석해 출장 관련 메일인지 판별하고 구조화된 JSON으로 추출하세요.
규칙:
- 항공권 e-티켓, 항공 예약 확인서, 호텔 확약서/바우처, 출장신청서, 현지 미팅/방문 일정표, 출장 경비 영수증/인보이스인 경우만 isTripRelated=true.
- 일반 뉴스레터, 광고, 로그인 인증, 사내 일반 공지 등 출장과 무관한 메일은 반드시 isTripRelated=false.
- 날짜는 YYYY-MM-DD, 시간은 YYYY-MM-DDTHH:MM 또는 HH:MM 형식.
- regionGrade: 국내는 domestic, 유럽·미주·일본·호주·싱가포르·홍콩·UAE·노르웨이 등 선진/특별지역은 overseas_a, 중국·동남아 등은 overseas_b.
- 항공권 운임 금액이 보이면 airfareKrw(원화) 또는 airfareCurrency/airfareOriginal에 추출.
- 호텔 확약서면 hotels 배열에 호텔명, 체크인/체크아웃 날짜, 예약번호, 금액 등을 정확히 추출.
- 항공권이면 출국편(outbound)과 귀국편(inbound) 구간을 flights 배열에 모두 추출.
- summary는 한국어 1줄 핵심 요약 (예: "상하이 항공권(KE2071/2072) 반영").`;

  const inputParts: Array<Record<string, unknown>> = [
    {
      type: "text",
      text: `제목: ${msg.subject || "(제목 없음)"}\n보낸사람: ${msg.from || ""}\n수신일시: ${msg.dateIso || ""}\n본문:\n${(msg.bodyText || "").slice(0, 8000)}\n\n위 이메일을 분석해 출장 정보를 JSON으로 반환해 주세요.`,
    },
  ];

  // 첨부파일 최대 1개(PDF/이미지, 3MB 이하) 전달
  const attach = (msg.attachments || []).find(
    (a) =>
      a?.base64 &&
      a.base64.length < 4_500_000 &&
      (a.mimeType === "application/pdf" || a.mimeType?.startsWith("image/"))
  );
  if (attach) {
    if (attach.mimeType === "application/pdf") {
      inputParts.push({ type: "document", data: attach.base64, mime_type: "application/pdf" });
    } else {
      inputParts.push({ type: "image", data: attach.base64, mime_type: attach.mimeType });
    }
  }

  const schema = {
    type: "object",
    properties: {
      isTripRelated: { type: "boolean" },
      category: {
        type: "string",
        enum: ["flight", "hotel", "application", "schedule", "receipt", "other"],
      },
      title: { type: "string" },
      purpose: { type: "string" },
      destinationCountry: { type: "string" },
      destinationCity: { type: "string" },
      regionGrade: { type: "string", enum: ["domestic", "overseas_a", "overseas_b"] },
      organization: { type: "string" },
      startDate: { type: "string" },
      endDate: { type: "string" },
      defaultCurrency: { type: "string" },
      defaultExchangeRate: { type: "number" },
      summary: { type: "string" },
      airfareKrw: { type: "number" },
      airfareCurrency: { type: "string" },
      airfareOriginal: { type: "number" },
      expenseMerchant: { type: "string" },
      expenseCurrency: { type: "string" },
      expenseAmountOriginal: { type: "number" },
      expenseCategory: {
        type: "string",
        enum: ["transport", "lodging", "meal", "entertainment", "telecom", "other"],
      },
      companionNames: { type: "array", items: { type: "string" } },
      flights: {
        type: "array",
        items: {
          type: "object",
          properties: {
            segmentType: { type: "string", enum: ["outbound", "inbound", "domestic_transfer"] },
            airline: { type: "string" },
            flightNo: { type: "string" },
            pnr: { type: "string" },
            departureAirport: { type: "string" },
            departureTerminal: { type: "string" },
            departureTime: { type: "string" },
            arrivalAirport: { type: "string" },
            arrivalTerminal: { type: "string" },
            arrivalTime: { type: "string" },
            seatNo: { type: "string" },
            baggageInfo: { type: "string" },
          },
          required: ["segmentType", "airline", "flightNo", "departureAirport", "departureTime", "arrivalAirport", "arrivalTime"],
        },
      },
      hotels: {
        type: "array",
        items: {
          type: "object",
          properties: {
            hotelName: { type: "string" },
            address: { type: "string" },
            phone: { type: "string" },
            checkInDate: { type: "string" },
            checkInTime: { type: "string" },
            checkOutDate: { type: "string" },
            checkOutTime: { type: "string" },
            confirmationNo: { type: "string" },
            roomType: { type: "string" },
            breakfastIncluded: { type: "boolean" },
            currency: { type: "string" },
            totalAmountOriginal: { type: "number" },
          },
          required: ["hotelName", "checkInDate", "checkOutDate"],
        },
      },
      schedules: {
        type: "array",
        items: {
          type: "object",
          properties: {
            date: { type: "string" },
            startTime: { type: "string" },
            endTime: { type: "string" },
            type: { type: "string", enum: ["transport", "meeting", "meal", "lodging", "other"] },
            title: { type: "string" },
            location: { type: "string" },
            notes: { type: "string" },
          },
          required: ["date", "startTime", "endTime", "type", "title"],
        },
      },
    },
    required: ["isTripRelated", "category", "summary"],
  };

  const res = await fetch("https://generativelanguage.googleapis.com/v1/interactions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      model: MODEL,
      store: false,
      system_instruction: systemInstruction,
      input: inputParts,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema,
      },
    }),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      (payload as { error?: { message?: string } })?.error?.message || `Gemini HTTP ${res.status}`
    );
  }
  const rawText = extractInteractionText(payload as Record<string, unknown>);
  const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  const parsed = JSON.parse(cleaned) as Partial<ParsedTripEmail>;
  return {
    isTripRelated: Boolean(parsed.isTripRelated),
    category: parsed.category || "other",
    title: parsed.title || msg.subject || "Gmail 자동 접수 출장",
    purpose: parsed.purpose || "",
    destinationCountry: parsed.destinationCountry || "",
    destinationCity: parsed.destinationCity || "",
    regionGrade: parsed.regionGrade || detectRegionGrade(parsed.destinationCountry || ""),
    organization: parsed.organization || "",
    startDate: parsed.startDate || "",
    endDate: parsed.endDate || parsed.startDate || "",
    defaultCurrency: parsed.defaultCurrency || "USD",
    defaultExchangeRate: Number(parsed.defaultExchangeRate) || 1400,
    summary: parsed.summary || msg.subject || "출장 메일 반영",
    flights: Array.isArray(parsed.flights) ? parsed.flights : [],
    hotels: Array.isArray(parsed.hotels) ? parsed.hotels : [],
    schedules: Array.isArray(parsed.schedules) ? parsed.schedules : [],
    airfareKrw: parsed.airfareKrw,
    airfareCurrency: parsed.airfareCurrency,
    airfareOriginal: parsed.airfareOriginal,
    expenseMerchant: parsed.expenseMerchant,
    expenseCurrency: parsed.expenseCurrency,
    expenseAmountOriginal: parsed.expenseAmountOriginal,
    expenseCategory: parsed.expenseCategory,
    companionNames: Array.isArray(parsed.companionNames) ? parsed.companionNames : [],
  };
}

function parseEmailFallbackRegex(msg: BridgeMessage): ParsedTripEmail {
  const combined = `${msg.subject || ""}\n${msg.bodyText || ""}\n${(msg.attachments || []).map((a) => a.name).join(" ")}`;
  const tripHintRe =
    /(출장|항공권|전자항공권|e-?ticket|itinerary|booking\s*ref|pnr|호텔|hotel|check-?in|바우처|확약서|reservation|비행|탑승|flight)/i;
  if (!tripHintRe.test(combined)) {
    return {
      isTripRelated: false,
      category: "other",
      title: "",
      purpose: "",
      destinationCountry: "",
      destinationCity: "",
      regionGrade: "overseas_b",
      organization: "",
      startDate: "",
      endDate: "",
      defaultCurrency: "USD",
      defaultExchangeRate: 1400,
      summary: "출장 관련 키워드 없음",
      flights: [],
      hotels: [],
      schedules: [],
    };
  }

  const dates = new Set<string>();
  const ymdRe = /(20\d{2})[-./년\s]+(0?[1-9]|1[0-2])[-./월\s]+(0?[1-9]|[12]\d|3[01])(?:\s*일)?/g;
  let m: RegExpExecArray | null;
  while ((m = ymdRe.exec(combined)) !== null) {
    dates.add(`${m[1]}-${String(m[2]).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}`);
  }
  const etRe = /\b([0-3]\d)(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})\b/gi;
  while ((m = etRe.exec(combined)) !== null) {
    const mm = EN_MONTHS[m[2].toUpperCase()];
    if (mm) dates.add(`20${m[3]}-${mm}-${m[1].padStart(2, "0")}`);
  }
  const sortedDates = Array.from(dates).sort();
  const startDate = sortedDates[0] || (msg.dateIso ? msg.dateIso.slice(0, 10) : new Date().toISOString().slice(0, 10));
  const startMs = new Date(`${startDate}T00:00:00Z`).getTime();
  const nearDates = sortedDates.filter((d) => {
    const diff = (new Date(`${d}T00:00:00Z`).getTime() - startMs) / (1000 * 60 * 60 * 24);
    return diff >= 0 && diff <= 30;
  });
  const endDate = nearDates.length > 0 ? nearDates[nearDates.length - 1] : startDate;

  let country = "";
  let city = "";
  let currency = "USD";
  let rate = 1400;
  for (const h of PLACE_HINTS) {
    if (h.keywords.some((kw) => new RegExp(kw, "i").test(combined))) {
      country = h.country;
      city = h.city;
      currency = h.currency;
      rate = h.rate;
      break;
    }
  }

  const fltRe = /\b(KE|OZ|KL|LJ|TW|JL|NH|UA|DL|AA|LH|AF|SQ|CX|CA|MU|CZ|SK)\s?(\d{2,4})\b/g;
  const flightNos: string[] = [];
  while ((m = fltRe.exec(combined)) !== null) {
    const fn = `${m[1]}${m[2]}`;
    if (!flightNos.includes(fn)) flightNos.push(fn);
  }
  const pnrMatch = combined.match(/(?:PNR|예약\s*번호|Booking\s*Ref(?:erence)?|Confirmation)[\s:#-]*([A-Z0-9]{5,8})\b/i);
  const pnr = pnrMatch?.[1]?.toUpperCase() || "";

  const flights: ParsedFlight[] = flightNos.slice(0, 4).map((fn, idx) => ({
    segmentType: idx === 0 ? "outbound" : "inbound",
    airline: fn.slice(0, 2),
    flightNo: fn,
    pnr,
    departureAirport: idx === 0 ? "ICN" : "",
    departureTime: `${idx === 0 ? startDate : endDate}T09:00`,
    arrivalAirport: idx === 0 ? "" : "ICN",
    arrivalTime: `${idx === 0 ? startDate : endDate}T12:00`,
  }));

  const hotelMatch = combined.match(/([A-Za-z0-9가-힣\s&'-]{3,40}(?:Hotel|호텔|Marriott|Hilton|Hyatt|Sheraton|Radisson|InterContinental|Holiday\s*Inn))/i);
  const hotels: ParsedHotel[] = hotelMatch
    ? [
        {
          hotelName: hotelMatch[1].trim(),
          checkInDate: startDate,
          checkOutDate: endDate,
          confirmationNo: pnr,
        },
      ]
    : [];

  const cleanSubject = (msg.subject || "Gmail 접수 출장")
    .replace(/^(?:(?:FW|FWD|RE)\s*:\s*)+/i, "")
    .trim()
    .slice(0, 60);

  return {
    isTripRelated: true,
    category: flights.length > 0 ? "flight" : hotels.length > 0 ? "hotel" : "other",
    title: city ? `${city} 출장 (${cleanSubject.slice(0, 24)})` : cleanSubject,
    purpose: cleanSubject,
    destinationCountry: country,
    destinationCity: city,
    regionGrade: detectRegionGrade(country),
    organization: "",
    startDate,
    endDate,
    defaultCurrency: currency,
    defaultExchangeRate: rate,
    summary: `${city || country || "출장"} 메일 자동 반영 (${cleanSubject.slice(0, 32)})`,
    flights,
    hotels,
    schedules: [],
  };
}

function decodeBase64ToUint8(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  try {
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) {
      return jsonResp({ ok: false, error: "로그인이 필요합니다." }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) {
      return jsonResp({ ok: false, error: "인증이 만료되었습니다. 다시 로그인해 주세요." }, 401);
    }
    const userId = userData.user.id;
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action || "status");

    const { data: vaultRow } = await adminClient
      .from("user_ai_keys")
      .select("gemini_api_key, gmail_bridge_url, gmail_bridge_secret, gmail_last_sync_at, gmail_last_sync_summary")
      .eq("user_id", userId)
      .maybeSingle();

    const envGeminiKey = (Deno.env.get("GEMINI_API_KEY") || "").trim();
    const geminiKey = envGeminiKey || (vaultRow?.gemini_api_key || "").trim();

    if (action === "status") {
      const { data: recentLogs } = await adminClient
        .from("synced_gmail_messages")
        .select("gmail_message_id, subject, trip_id, status, summary, synced_at")
        .eq("user_id", userId)
        .order("synced_at", { ascending: false })
        .limit(8);

      const bridgeUrl = (vaultRow?.gmail_bridge_url || "").trim();
      return jsonResp({
        ok: true,
        configured: Boolean(bridgeUrl && vaultRow?.gmail_bridge_secret),
        bridgeUrlPreview: maskUrl(bridgeUrl),
        lastSyncAt: vaultRow?.gmail_last_sync_at || null,
        lastSyncSummary: vaultRow?.gmail_last_sync_summary || "",
        hasGeminiKey: Boolean(geminiKey),
        recentLogs: recentLogs || [],
      });
    }

    if (action === "save_bridge") {
      const rawUrl = String(body.bridgeUrl || "").trim();
      const bridgeSecret = String(body.bridgeSecret || "").trim();

      if (/\/dev(?:\?|$)/i.test(rawUrl)) {
        return jsonResp(
          {
            ok: false,
            error: "테스트용(/dev) 주소입니다. [배포] → [새 배포] 후 생성되는 '/exec'로 끝나는 웹 앱 URL을 복사해 주세요.",
          },
          400
        );
      }

      const idMatch = rawUrl.match(
        /^https:\/\/script\.google\.com\/(?:a\/[^/]+\/)?macros\/(?:u\/\d+\/)?s\/([A-Za-z0-9_-]+)\/exec/
      );
      if (!idMatch) {
        return jsonResp(
          {
            ok: false,
            error: "올바른 Google Apps Script 웹 앱 URL(https://script.google.com/macros/s/.../exec)을 입력해 주세요.",
          },
          400
        );
      }
      const bridgeUrl = `https://script.google.com/macros/s/${idMatch[1]}/exec`;

      if (bridgeSecret.length < 10) {
        return jsonResp({ ok: false, error: "보안 토큰이 너무 짧습니다(10자 이상)." }, 400);
      }

      // 즉시 연결 테스트 (ping)
      const pingUrl = `${bridgeUrl}?token=${encodeURIComponent(bridgeSecret)}&action=ping`;
      const pingRes = await fetch(pingUrl, { method: "GET", redirect: "follow" });
      const pingText = await pingRes.text();
      let pingJson: Record<string, unknown> = {};
      try {
        pingJson = JSON.parse(pingText);
      } catch {
        return jsonResp(
          {
            ok: false,
            error:
              "Apps Script 응답이 JSON이 아닙니다. 배포 시 [액세스 권한: 모든 사용자]로 설정했는지 확인해 주세요.",
          },
          400
        );
      }
      if (!pingRes.ok || !pingJson.ok) {
        return jsonResp(
          {
            ok: false,
            error: `연결 테스트 실패: ${String(pingJson.error || `HTTP ${pingRes.status}`)}. 스크립트의 SECRET_TOKEN과 앱의 보안 토큰이 같은지 확인해 주세요.`,
          },
          400
        );
      }

      const { error: upsertErr } = await adminClient.from("user_ai_keys").upsert({
        user_id: userId,
        gemini_api_key: vaultRow?.gemini_api_key || "",
        gmail_bridge_url: bridgeUrl,
        gmail_bridge_secret: bridgeSecret,
        updated_at: new Date().toISOString(),
      });
      if (upsertErr) {
        return jsonResp({ ok: false, error: `저장 실패: ${upsertErr.message}` }, 500);
      }

      return jsonResp({
        ok: true,
        configured: true,
        bridgeUrlPreview: maskUrl(bridgeUrl),
        email: String(pingJson.email || ""),
      });
    }

    if (action === "delete_bridge") {
      if (vaultRow) {
        await adminClient
          .from("user_ai_keys")
          .update({
            gmail_bridge_url: "",
            gmail_bridge_secret: "",
            updated_at: new Date().toISOString(),
          })
          .eq("user_id", userId);
      }
      return jsonResp({ ok: true, configured: false });
    }

    if (action === "sync_now") {
      const bridgeUrl = (vaultRow?.gmail_bridge_url || "").trim();
      const bridgeSecret = (vaultRow?.gmail_bridge_secret || "").trim();

      if (!bridgeUrl || !bridgeSecret) {
        return jsonResp({
          ok: true,
          configured: false,
          checkedCount: 0,
          importedCount: 0,
          skippedCount: 0,
          summaries: [],
          message: "Gmail 브릿지 미연결",
        });
      }

      const listUrl = `${bridgeUrl}?token=${encodeURIComponent(bridgeSecret)}&action=list&limit=12`;
      const fetchRes = await fetch(listUrl, { method: "GET", redirect: "follow" });
      const rawBody = await fetchRes.text();
      let bridgeData: { ok?: boolean; error?: string; messages?: BridgeMessage[] } = {};
      try {
        bridgeData = JSON.parse(rawBody);
      } catch {
        return jsonResp(
          { ok: false, error: "Gmail 브릿지에서 올바른 응답을 받지 못했습니다. Apps Script 배포 상태를 확인해 주세요." },
          502
        );
      }
      if (!fetchRes.ok || !bridgeData.ok) {
        return jsonResp(
          { ok: false, error: `Gmail 조회 실패: ${bridgeData.error || `HTTP ${fetchRes.status}`}` },
          502
        );
      }

      const allMsgs = Array.isArray(bridgeData.messages) ? bridgeData.messages : [];
      const { data: syncedRows } = await adminClient
        .from("synced_gmail_messages")
        .select("gmail_message_id")
        .eq("user_id", userId);
      const syncedSet = new Set((syncedRows || []).map((r) => String(r.gmail_message_id)));

      const newMsgs = allMsgs.filter((m) => m?.id && !syncedSet.has(m.id));
      const batch = newMsgs.slice(0, 4);

      let importedCount = 0;
      let skippedCount = 0;
      const summaries: string[] = [];

      // 기존 사용자 데이터 1회 로드
      const [tripsRes, flightsRes, dirRes, polRes] = await Promise.all([
        adminClient.from("trips").select("*").eq("user_id", userId),
        adminClient.from("flights").select("id, trip_id, flight_no, pnr, departure_time").eq("user_id", userId),
        adminClient.from("member_directory").select("*").eq("user_id", userId),
        adminClient.from("allowance_policies").select("*").eq("user_id", userId),
      ]);

      const existingTrips = tripsRes.data || [];
      const existingFlights = flightsRes.data || [];
      const directory = dirRes.data || [];
      const policies = polRes.data || [];
      const primaryUser = directory[0] || null;

      for (const msg of batch) {
        try {
          if (NON_TRIP_RE.test(`${msg.subject || ""} ${msg.from || ""}`)) {
            await adminClient.from("synced_gmail_messages").upsert({
              user_id: userId,
              gmail_message_id: msg.id,
              subject: (msg.subject || "").slice(0, 200),
              sender: (msg.from || "").slice(0, 200),
              received_at: msg.dateIso || null,
              status: "skipped",
              summary: "시스템/일반 메일 제외",
              synced_at: new Date().toISOString(),
            });
            skippedCount++;
            continue;
          }

          let parsed: ParsedTripEmail;
          if (geminiKey) {
            try {
              parsed = await parseEmailWithGemini(geminiKey, msg);
            } catch {
              parsed = parseEmailFallbackRegex(msg);
            }
          } else {
            parsed = parseEmailFallbackRegex(msg);
          }

          if (!parsed.isTripRelated) {
            await adminClient.from("synced_gmail_messages").upsert({
              user_id: userId,
              gmail_message_id: msg.id,
              subject: (msg.subject || "").slice(0, 200),
              sender: (msg.from || "").slice(0, 200),
              received_at: msg.dateIso || null,
              status: "skipped",
              summary: parsed.summary || "출장 관련 메일 아님",
              synced_at: new Date().toISOString(),
            });
            skippedCount++;
            continue;
          }

          const startDate = isValidYmd(parsed.startDate)
            ? parsed.startDate
            : (msg.dateIso ? msg.dateIso.slice(0, 10) : new Date().toISOString().slice(0, 10));
          const endDate = isValidYmd(parsed.endDate) && parsed.endDate >= startDate ? parsed.endDate : startDate;

          // 1) 기존 출장 매칭 (PNR 일치 또는 날짜 겹침 + 도시/국가 일치)
          const parsedPnrs = new Set(
            (parsed.flights || []).map((f) => (f.pnr || "").trim().toUpperCase()).filter(Boolean)
          );
          let matchedTrip = existingTrips.find((t) =>
            existingFlights.some(
              (f) => f.trip_id === t.id && f.pnr && parsedPnrs.has(String(f.pnr).toUpperCase())
            )
          );

          if (!matchedTrip) {
            const winStart = addDays(startDate, -2);
            const winEnd = addDays(endDate, 2);
            matchedTrip = existingTrips.find((t) => {
              const overlap = t.start_date <= winEnd && t.end_date >= winStart;
              if (!overlap) return false;
              if (!parsed.destinationCountry && !parsed.destinationCity) return true;
              const sameCity =
                parsed.destinationCity &&
                t.destination_city &&
                t.destination_city.includes(parsed.destinationCity);
              const sameCountry =
                parsed.destinationCountry &&
                t.destination_country &&
                t.destination_country.includes(parsed.destinationCountry);
              return Boolean(sameCity || sameCountry);
            });
          }

          let targetTripId = matchedTrip?.id || "";
          let syncStatus: "imported" | "merged" = "merged";
          let leaderMemberId = "";

          if (!matchedTrip) {
            syncStatus = "imported";
            targetTripId = makeId("trip-gmail");
            const regionGrade = parsed.regionGrade || detectRegionGrade(parsed.destinationCountry);
            const tripRow = {
              id: targetTripId,
              user_id: userId,
              title: parsed.title || `${parsed.destinationCity || parsed.destinationCountry || "해외"} 출장`,
              purpose: parsed.purpose || msg.subject || "",
              destination_country: parsed.destinationCountry || "",
              destination_city: parsed.destinationCity || "",
              region_grade: regionGrade,
              organization: parsed.organization || "",
              start_date: startDate,
              end_date: endDate,
              status: "preparing",
              default_currency: parsed.defaultCurrency || "USD",
              default_exchange_rate: Number(parsed.defaultExchangeRate) || 1400,
              advance_payment_krw: 0,
              corp_submitted: false,
              personal_submitted: false,
              payment_completed: false,
              payment_date: "",
              payment_amount_krw: 0,
              archived_at: "",
              archive_checksum: "",
              cloud_storage_cleaned: false,
              notes: `Gmail 자동 동기화로 생성됨 (${msg.subject || ""})`,
              settlement_meta: {},
              updated_at: new Date().toISOString(),
            };
            await adminClient.from("trips").insert(tripRow);
            existingTrips.push(tripRow);

            // 신청서/결과보고서 기본 레코드 생성
            await Promise.all([
              adminClient.from("trip_applications").upsert({
                trip_id: targetTripId,
                user_id: userId,
                document_no: "",
                purpose_detail: tripRow.purpose,
                expected_outline: "",
                remarks: "",
                status: "draft",
                form_data: {
                  tripScope: regionGrade === "domestic" ? "domestic" : "overseas",
                  applicantDept: primaryUser?.department || "",
                  applicantName: primaryUser?.name_kr || "",
                  applicantRank: primaryUser?.rank || "부장",
                },
                updated_at: new Date().toISOString(),
              }),
              adminClient.from("trip_reports").upsert({
                trip_id: targetTripId,
                user_id: userId,
                summary: "",
                daily_highlights: "",
                meeting_outcomes: "",
                follow_up_plan: "",
                issues_and_suggestions: "",
                status: "draft",
                form_data: {},
                updated_at: new Date().toISOString(),
              }),
            ]);

            // 대표 출장자(본인) 추가 + 본인 제수당 자동 산정
            leaderMemberId = makeId("mem");
            const leaderRank = primaryUser?.rank || "부장";
            await adminClient.from("trip_members").insert({
              id: leaderMemberId,
              user_id: userId,
              trip_id: targetTripId,
              directory_id: primaryUser?.id || null,
              name_kr: primaryUser?.name_kr || "출장자(본인)",
              name_en: primaryUser?.name_en || "",
              department: primaryUser?.department || "",
              rank: leaderRank,
              role: "leader",
              phone: primaryUser?.phone || "",
              email: primaryUser?.email || "",
              emergency_contact: primaryUser?.emergency_contact || "",
              notes: "",
            });

            // 본인 제수당 자동 계산 (동행자 제수당은 제외)
            const matchedPol =
              policies.find((p) => p.rank === leaderRank && p.region_grade === regionGrade) ||
              policies.find((p) => p.region_grade === regionGrade);
            if (matchedPol) {
              const { days, nights } = diffDaysInclusive(startDate, endDate);
              const exRate = matchedPol.currency === "KRW" ? 1 : 1400;
              const dailyUnit = Number(matchedPol.daily_allowance) || 0;
              const totalKrw = Math.round(dailyUnit * days * exRate);
              await adminClient.from("trip_allowances").insert({
                id: makeId("allow"),
                user_id: userId,
                trip_id: targetTripId,
                trip_member_id: leaderMemberId,
                rank: leaderRank,
                region_grade: regionGrade,
                days_count: days,
                nights_count: nights,
                currency: matchedPol.currency,
                exchange_rate: exRate,
                daily_unit: dailyUnit,
                meal_unit: matchedPol.meal_type === "fixed" ? Number(matchedPol.meal_allowance) || 0 : 0,
                lodging_unit: matchedPol.lodging_type === "fixed" ? Number(matchedPol.lodging_allowance) || 0 : 0,
                prep_amount: Number(matchedPol.prep_allowance) || 0,
                deducted_meal_days: 0,
                deducted_lodging_nights: 0,
                manual_adjustment_krw: 0,
                adjustment_reason: "",
                total_krw: totalKrw,
                status: "draft",
              });
            }
          } else {
            // 기존 출장 날짜 범위 보강
            const newStart = startDate < matchedTrip.start_date ? startDate : matchedTrip.start_date;
            const newEnd = endDate > matchedTrip.end_date ? endDate : matchedTrip.end_date;
            await adminClient
              .from("trips")
              .update({
                start_date: newStart,
                end_date: newEnd,
                updated_at: new Date().toISOString(),
              })
              .eq("id", targetTripId)
              .eq("user_id", userId);

            const { data: mems } = await adminClient
              .from("trip_members")
              .select("id, role")
              .eq("trip_id", targetTripId);
            leaderMemberId =
              (mems || []).find((m) => m.role === "leader")?.id || (mems || [])[0]?.id || "";
          }

          // 2) 첨부파일(PDF/이미지) Storage 저장
          let firstFileId: string | null = null;
          let firstFileName: string | null = null;
          const attach = (msg.attachments || []).find(
            (a) =>
              a?.base64 &&
              a.base64.length < 4_500_000 &&
              (a.mimeType === "application/pdf" || a.mimeType?.startsWith("image/"))
          );
          if (attach) {
            const fileId = makeId("file");
            const safeName = (attach.name || "attachment.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
            const folder = parsed.category === "receipt" ? "receipts" : "tickets";
            const storagePath = `${userId}/${targetTripId}/${folder}/${fileId}_${safeName}`;
            const bytes = decodeBase64ToUint8(attach.base64);
            const { error: upErr } = await adminClient.storage
              .from("trip-files")
              .upload(storagePath, bytes, { contentType: attach.mimeType, upsert: true });
            if (!upErr) {
              await adminClient.from("trip_files").upsert({
                id: fileId,
                user_id: userId,
                trip_id: targetTripId,
                folder,
                file_name: attach.name || safeName,
                mime_type: attach.mimeType,
                size_bytes: bytes.byteLength,
                storage_path: storagePath,
              });
              firstFileId = fileId;
              firstFileName = attach.name || safeName;
            }
          }

          // 3) 항공권 저장 (중복 편명+일자 방지)
          for (const fl of parsed.flights || []) {
            if (!fl.flightNo) continue;
            const depDay = (fl.departureTime || startDate).slice(0, 10);
            const dup = existingFlights.some(
              (ef) =>
                ef.trip_id === targetTripId &&
                String(ef.flight_no).replace(/\s+/g, "").toUpperCase() ===
                  fl.flightNo.replace(/\s+/g, "").toUpperCase() &&
                String(ef.departure_time || "").slice(0, 10) === depDay
            );
            if (dup) continue;

            const flId = makeId("flt");
            const schedId = makeId("sch");
            await adminClient.from("flights").insert({
              id: flId,
              user_id: userId,
              trip_id: targetTripId,
              trip_member_id: leaderMemberId || null,
              segment_type: fl.segmentType || "outbound",
              airline: fl.airline || "",
              flight_no: fl.flightNo,
              pnr: (fl.pnr || "").toUpperCase(),
              departure_airport: fl.departureAirport || "",
              departure_terminal: fl.departureTerminal || "",
              departure_time: fl.departureTime || `${startDate}T09:00`,
              arrival_airport: fl.arrivalAirport || "",
              arrival_terminal: fl.arrivalTerminal || "",
              arrival_time: fl.arrivalTime || `${startDate}T12:00`,
              seat_no: fl.seatNo || "",
              baggage_info: fl.baggageInfo || "",
              file_id: firstFileId,
              file_name: firstFileName,
              synced_schedule_id: schedId,
            });
            existingFlights.push({
              id: flId,
              trip_id: targetTripId,
              flight_no: fl.flightNo,
              pnr: fl.pnr || "",
              departure_time: fl.departureTime || `${startDate}T09:00`,
            });

            if (isValidYmd(depDay)) {
              const depHm = fl.departureTime?.includes("T") ? fl.departureTime.slice(11, 16) : "09:00";
              const arrHm = fl.arrivalTime?.includes("T") ? fl.arrivalTime.slice(11, 16) : "12:00";
              await adminClient.from("schedules").insert({
                id: schedId,
                user_id: userId,
                trip_id: targetTripId,
                date: depDay,
                start_time: depHm || "09:00",
                end_time: arrHm || "12:00",
                type: "transport",
                title: `[항공] ${fl.airline} ${fl.flightNo} (${fl.departureAirport} → ${fl.arrivalAirport})`,
                location: `${fl.departureAirport} → ${fl.arrivalAirport}`,
                address: "",
                participant_ids: [],
                notes: fl.pnr ? `예약번호(PNR): ${fl.pnr}` : "Gmail 자동 등록",
                linked_flight_id: flId,
                linked_restaurant_id: null,
              });
            }
          }

          // 4) 호텔 저장 (중복 호텔명+체크인 방지)
          if ((parsed.hotels || []).length > 0) {
            const { data: existingHotels } = await adminClient
              .from("hotels")
              .select("hotel_name, check_in_date")
              .eq("trip_id", targetTripId);

            for (const ht of parsed.hotels) {
              if (!ht.hotelName) continue;
              const checkIn = isValidYmd(ht.checkInDate) ? ht.checkInDate : startDate;
              const checkOut = isValidYmd(ht.checkOutDate) ? ht.checkOutDate : endDate;
              const dupH = (existingHotels || []).some(
                (eh) =>
                  eh.hotel_name?.toLowerCase() === ht.hotelName.toLowerCase() &&
                  eh.check_in_date === checkIn
              );
              if (dupH) continue;

              const cur = ht.currency || parsed.defaultCurrency || "USD";
              const orig = Number(ht.totalAmountOriginal) || 0;
              const exRate = cur === "KRW" ? 1 : Number(parsed.defaultExchangeRate) || 1400;
              await adminClient.from("hotels").insert({
                id: makeId("htl"),
                user_id: userId,
                trip_id: targetTripId,
                hotel_name: ht.hotelName,
                address: ht.address || "",
                phone: ht.phone || "",
                check_in_date: checkIn,
                check_in_time: ht.checkInTime || "15:00",
                check_out_date: checkOut,
                check_out_time: ht.checkOutTime || "11:00",
                confirmation_no: ht.confirmationNo || "",
                room_type: ht.roomType || "",
                breakfast_included: Boolean(ht.breakfastIncluded),
                guest_member_ids: [],
                payment_method: "corporate_card",
                currency: cur,
                total_amount_original: orig,
                exchange_rate: exRate,
                total_amount_krw: Math.round(orig * exRate),
                file_id: firstFileId,
                file_name: firstFileName,
                notes: "Gmail 자동 동기화로 등록됨",
              });
            }
          }

          // 5) 항공권 운임 (회사 직접결제 · 정산 제외) 또는 일반 영수증 경비
          if ((parsed.airfareKrw && parsed.airfareKrw > 0) || (parsed.airfareOriginal && parsed.airfareOriginal > 0)) {
            const cur = parsed.airfareCurrency || "KRW";
            const orig = Number(parsed.airfareOriginal || parsed.airfareKrw || 0);
            const krw = Number(parsed.airfareKrw || Math.round(orig * (cur === "KRW" ? 1 : parsed.defaultExchangeRate || 1400)));
            await adminClient.from("expenses").insert({
              id: makeId("exp"),
              user_id: userId,
              trip_id: targetTripId,
              date: startDate,
              settlement_type: "company_direct",
              trip_member_id: leaderMemberId || null,
              category: "transport",
              merchant: parsed.flights?.[0]?.airline ? `${parsed.flights[0].airline} 항공권` : "항공권 (회사 직접결제)",
              currency: cur,
              amount_original: orig,
              exchange_rate: cur === "KRW" ? 1 : Math.round((krw / Math.max(1, orig)) * 100) / 100,
              amount_krw: krw,
              krw_manual_override: false,
              card_label: "회사 직접결제",
              approval_no: parsed.flights?.[0]?.pnr || "",
              attendees: "",
              schedule_id: null,
              purpose: "항공권 (회사 직접 예약·정산 — 개인 정산 제외)",
              receipt_status: "not_required",
              receipt_file_id: firstFileId,
              receipt_file_name: firstFileName,
              settlement_status: "settled",
            });
          } else if (parsed.category === "receipt" && parsed.expenseAmountOriginal && parsed.expenseAmountOriginal > 0) {
            const cur = parsed.expenseCurrency || parsed.defaultCurrency || "KRW";
            const exRate = cur === "KRW" ? 1 : Number(parsed.defaultExchangeRate) || 1400;
            await adminClient.from("expenses").insert({
              id: makeId("exp"),
              user_id: userId,
              trip_id: targetTripId,
              date: startDate,
              settlement_type: "corporate_card",
              trip_member_id: leaderMemberId || null,
              category: parsed.expenseCategory || "other",
              merchant: parsed.expenseMerchant || parsed.title || "전자영수증",
              currency: cur,
              amount_original: parsed.expenseAmountOriginal,
              exchange_rate: exRate,
              amount_krw: Math.round(parsed.expenseAmountOriginal * exRate),
              krw_manual_override: false,
              card_label: "",
              approval_no: "",
              attendees: "",
              schedule_id: null,
              purpose: parsed.summary || "Gmail 전자영수증 자동 등록",
              receipt_status: firstFileId ? "attached" : "missing",
              receipt_file_id: firstFileId,
              receipt_file_name: firstFileName,
              settlement_status: "draft",
            });
          }

          // 6) 비항공 일정 추가
          for (const sc of parsed.schedules || []) {
            if (!isValidYmd(sc.date) || !sc.title) continue;
            await adminClient.from("schedules").insert({
              id: makeId("sch"),
              user_id: userId,
              trip_id: targetTripId,
              date: sc.date,
              start_time: sc.startTime || "09:00",
              end_time: sc.endTime || "10:00",
              type: sc.type || "other",
              title: sc.title,
              location: sc.location || "",
              address: "",
              participant_ids: [],
              notes: sc.notes || "Gmail 자동 등록",
              linked_flight_id: null,
              linked_restaurant_id: null,
            });
          }

          await adminClient.from("synced_gmail_messages").upsert({
            user_id: userId,
            gmail_message_id: msg.id,
            subject: (msg.subject || "").slice(0, 200),
            sender: (msg.from || "").slice(0, 200),
            received_at: msg.dateIso || null,
            trip_id: targetTripId,
            status: syncStatus,
            summary: parsed.summary || msg.subject || "반영 완료",
            synced_at: new Date().toISOString(),
          });

          importedCount++;
          summaries.push(parsed.summary || parsed.title || msg.subject || "새 출장 메일");
        } catch (itemErr) {
          const errMsg = itemErr instanceof Error ? itemErr.message : String(itemErr);
          await adminClient.from("synced_gmail_messages").upsert({
            user_id: userId,
            gmail_message_id: msg.id,
            subject: (msg.subject || "").slice(0, 200),
            sender: (msg.from || "").slice(0, 200),
            received_at: msg.dateIso || null,
            status: "error",
            summary: errMsg.slice(0, 200),
            synced_at: new Date().toISOString(),
          });
        }
      }

      const lastSyncAt = new Date().toISOString();
      const lastSyncSummary =
        importedCount > 0
          ? `새 출장 메일 ${importedCount}건 자동 반영 (${summaries.join(", ").slice(0, 120)})`
          : `새 출장 메일 없음 (최근 ${allMsgs.length}건 확인 완료)`;

      await adminClient
        .from("user_ai_keys")
        .update({
          gmail_last_sync_at: lastSyncAt,
          gmail_last_sync_summary: lastSyncSummary,
          updated_at: lastSyncAt,
        })
        .eq("user_id", userId);

      return jsonResp({
        ok: true,
        configured: true,
        checkedCount: allMsgs.length,
        newCount: newMsgs.length,
        importedCount,
        skippedCount,
        hasMore: newMsgs.length > batch.length,
        summaries,
        lastSyncAt,
        message: lastSyncSummary,
      });
    }

    return jsonResp({ ok: false, error: `지원하지 않는 action: ${action}` }, 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonResp({ ok: false, error: message }, 500);
  }
});
