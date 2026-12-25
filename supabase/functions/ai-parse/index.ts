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

function extractCitations(data: Record<string, unknown>): Array<{ title: string; url: string }> {
  const citations: Array<{ title: string; url: string }> = [];
  const seen = new Set<string>();
  const steps = Array.isArray(data.steps) ? data.steps : [];
  for (const step of steps) {
    const st = step as {
      type?: string;
      content?: Array<{
        type?: string;
        annotations?: Array<{ type?: string; url?: string; title?: string }>;
      }>;
    };
    if (st?.type !== "model_output" || !Array.isArray(st.content)) continue;
    for (const cb of st.content) {
      if (!Array.isArray(cb?.annotations)) continue;
      for (const ann of cb.annotations) {
        if (ann?.type === "url_citation" && ann.url && !seen.has(ann.url)) {
          seen.add(ann.url);
          citations.push({ title: ann.title || "출처", url: ann.url });
        }
      }
    }
  }
  return citations.slice(0, 5);
}

function parseJsonLoose(rawText: string): Record<string, unknown> {
  const cleaned = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("AI 응답에서 JSON을 파싱하지 못했습니다.");
  }
}

async function callGeminiStructured(
  apiKey: string,
  systemInstruction: string,
  input: Array<Record<string, unknown>>,
  schema: Record<string, unknown>,
  useGoogleSearch = false
): Promise<{ parsed: Record<string, unknown>; citations: Array<{ title: string; url: string }> }> {
  const endpoint = useGoogleSearch
    ? "https://generativelanguage.googleapis.com/v1beta/interactions"
    : "https://generativelanguage.googleapis.com/v1/interactions";

  const makeBody = (includeSchema: boolean, includeSearch: boolean) => {
    const b: Record<string, unknown> = {
      model: MODEL,
      store: false,
      system_instruction: systemInstruction,
      input,
    };
    if (includeSearch) {
      b.tools = [{ type: "google_search" }];
    }
    if (includeSchema) {
      b.response_format = {
        type: "text",
        mime_type: "application/json",
        schema,
      };
    }
    return b;
  };

  let res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify(makeBody(true, useGoogleSearch)),
  });

  // Fallback: if combining google_search + response_format is rejected by an API revision, retry with google_search + JSON prompt
  if (!res.ok && useGoogleSearch && res.status === 400) {
    res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(makeBody(false, true)),
    });
  }

  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const errMsg =
      (payload as { error?: { message?: string } })?.error?.message ||
      `Gemini API 오류 (HTTP ${res.status})`;
    throw new Error(errMsg);
  }

  const rawText = extractInteractionText(payload);
  if (!rawText) {
    throw new Error("AI 응답에서 JSON 텍스트를 추출하지 못했습니다.");
  }
  return {
    parsed: parseJsonLoose(rawText),
    citations: extractCitations(payload),
  };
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
    const action = String(body.action || "");

    const envKey = (Deno.env.get("GEMINI_API_KEY") || "").trim();

    const resolveApiKey = async (): Promise<{ key: string; source: "supabase_secret" | "user_vault" | "none" }> => {
      if (envKey) return { key: envKey, source: "supabase_secret" };
      const { data: row } = await adminClient
        .from("user_ai_keys")
        .select("gemini_api_key")
        .eq("user_id", userId)
        .maybeSingle();
      const stored = (row?.gemini_api_key || "").trim();
      if (stored) return { key: stored, source: "user_vault" };
      return { key: "", source: "none" };
    };

    if (action === "status") {
      const { key, source } = await resolveApiKey();
      return jsonResp({ ok: true, configured: Boolean(key), source, model: MODEL });
    }

    if (action === "save_key") {
      const apiKey = String(body.apiKey || "").trim();
      if (!apiKey || apiKey.length < 15) {
        return jsonResp({ ok: false, error: "올바른 Gemini API 키를 입력해 주세요." }, 400);
      }
      const { error: upsertErr } = await adminClient.from("user_ai_keys").upsert({
        user_id: userId,
        gemini_api_key: apiKey,
        updated_at: new Date().toISOString(),
      });
      if (upsertErr) {
        return jsonResp({ ok: false, error: `저장 실패: ${upsertErr.message}` }, 500);
      }
      return jsonResp({ ok: true, configured: true, source: "user_vault", model: MODEL });
    }

    if (action === "delete_key") {
      await adminClient.from("user_ai_keys").delete().eq("user_id", userId);
      return jsonResp({ ok: true, configured: Boolean(envKey), source: envKey ? "supabase_secret" : "none" });
    }

    const { key: apiKey } = await resolveApiKey();
    if (!apiKey) {
      return jsonResp(
        {
          ok: false,
          error: "Gemini API 키가 아직 등록되지 않았습니다. [연동] 탭에서 무료 API 키를 1회 등록해 주세요.",
        },
        400
      );
    }

    // -------------------------------------------------------------------------
    // 1) 실시간 항공기 운항·연착·터미널·게이트 조회 (Google Search 실시간 그라운딩)
    // -------------------------------------------------------------------------
    if (action === "check_flight_status") {
      const flights = Array.isArray(body.flights) ? body.flights : [];
      if (flights.length === 0) {
        return jsonResp({ ok: false, error: "조회할 항공편이 없습니다." }, 400);
      }
      const nowIso = new Date().toISOString();
      const todayYmd = nowIso.slice(0, 10);

      const systemInstruction = `당신은 Google 실시간 검색을 활용해 항공편 실시간 운항·연착·게이트 변경·터미널·기종·좌석배열 정보를 조회하는 항공 운항 도우미입니다.
현재 UTC 시각은 ${nowIso} (오늘 날짜: ${todayYmd}) 입니다.
반드시 순수 JSON 객체만 출력하세요 (마크다운 코드블록 없이 JSON만 출력).
조회 규칙:
1. 각 항공편의 출발일(departureTime 앞 10자리)이 오늘 기준 ±2일 이내이면, Google 검색으로 해당 날짜+편명(예: "KE2071 flight status")의 실시간 운항 상태(정시/지연 시간/예상 출발·도착 시각/출발·도착 터미널/출발·도착 탑승 게이트/게이트 변경 여부/수하물 수취대/투입 기종)를 정확히 확인하세요.
2. 기존에 알려진 탑승구(currentGate)가 있는 상태에서 실제 배정 탑승구가 달라졌거나 공항/항공사에서 게이트 변경을 공지했다면:
   - gateChanged: true
   - previousDepartureGate: 기존 탑승구
   - departureGate: 변경된 새 탑승구
   - summary 맨 앞에 "[게이트 변경: 기존 → 신규]" 를 명시하세요.
3. 출발일이 미래(오늘보다 3일 이상 뒤)여서 당일 실시간 게이트 배정이 아직 없는 경우:
   - status는 "scheduled" 로 설정하세요.
   - Google 검색으로 해당 편명의 공식 출도착 터미널, 투입 예정 기종(aircraftType, 예: "Boeing 737-800", "Airbus A321neo", "Boeing 787-9"), 이코노미 좌석 배열(seatLayout, 예: "3-3", "3-3-3", "2-4-2", "3-4-3", "2-2") 및 최근 운항 정시율을 확인해 안내하세요.
4. status 값은 반드시 다음 중 하나만 사용:
   - "scheduled": 출발 전 운항 예정 (미래 날짜)
   - "on_time": 당일/임박 정상(정시) 운항 예정
   - "boarding": 탑승 중
   - "in_air": 이륙 후 비행 중
   - "delayed": 출발 또는 도착 지연(연착)
   - "landed": 착륙/도착 완료
   - "cancelled": 결항
5. delayMinutes: 지연 분(정수, 정시면 0).
6. estimatedDeparture, estimatedArrival: 변경/예상 시각이 확인되면 "YYYY-MM-DDTHH:MM" 또는 "HH:MM", 기존과 같거나 미정이면 빈 문자열 "".
7. aircraftType: 예) "Boeing 737-800", "Boeing 787-9", "Airbus A321neo", "Airbus A330-300", "Airbus A350-900".
8. seatLayout: 예) "3-3", "3-3-3", "2-4-2", "3-4-3", "2-3-2", "2-2".`;

      const flightListText = flights
        .map((f, idx) => {
          const rec = f as Record<string, string>;
          return `${idx + 1}. id="${rec.id || ""}" | 편명=${rec.flightNo || ""} (${rec.airline || ""}) | 구간=${rec.departureAirport || ""} -> ${rec.arrivalAirport || ""} | 예정출발=${rec.departureTime || ""} | 예정도착=${rec.arrivalTime || ""} | currentTerminal=${rec.departureTerminal || "미정"} | currentGate=${rec.departureGate || "미정"}`;
        })
        .join("\n");

      const flightStatusSchema = {
        type: "object",
        properties: {
          statuses: {
            type: "array",
            items: {
              type: "object",
              properties: {
                flightId: { type: "string" },
                flightNo: { type: "string" },
                status: {
                  type: "string",
                  enum: ["scheduled", "on_time", "boarding", "in_air", "delayed", "landed", "cancelled"],
                },
                statusLabel: { type: "string" },
                delayMinutes: { type: "number" },
                estimatedDeparture: { type: "string" },
                estimatedArrival: { type: "string" },
                departureTerminal: { type: "string" },
                departureGate: { type: "string" },
                previousDepartureGate: { type: "string" },
                gateChanged: { type: "boolean" },
                arrivalTerminal: { type: "string" },
                arrivalGate: { type: "string" },
                baggageClaim: { type: "string" },
                aircraftType: { type: "string" },
                seatLayout: { type: "string" },
                summary: { type: "string" },
              },
              required: ["flightId", "flightNo", "status", "statusLabel", "delayMinutes", "summary"],
            },
          },
        },
        required: ["statuses"],
      };

      const { parsed, citations } = await callGeminiStructured(
        apiKey,
        systemInstruction,
        [
          {
            type: "text",
            text: `아래 항공편들의 실시간 운항·연착·터미널·탑승구(게이트 변경 여부 포함)·투입 기종·좌석 배열을 Google 검색으로 확인하여 JSON 형식({ "statuses": [...] })으로 반환해 주세요:\n${flightListText}`,
          },
        ],
        flightStatusSchema,
        true
      );

      return jsonResp({
        ok: true,
        checkedAt: nowIso,
        statuses: Array.isArray(parsed.statuses) ? parsed.statuses : [],
        citations,
      });
    }

    // -------------------------------------------------------------------------
    // 2) 일정표 식사 공백 기반 위치 맞춤 식당 추천 (Google Search 실시간 그라운딩)
    // -------------------------------------------------------------------------
    if (action === "recommend_restaurants") {
      const ctx = (body.tripContext || {}) as Record<string, string>;
      const slots = Array.isArray(body.slots) ? body.slots : [];
      const gps = body.gps as { lat?: number; lng?: number } | undefined;
      const tagPreference = String(body.tagPreference || "all");

      const systemInstruction = `당신은 해외출장자의 일정표에서 식사 일정이 비어 있는 시간대를 분석해, 해당 시간대의 방문지/미팅장소/호텔/현재위치 주변의 실제 영업 중인 검증된 식당을 Google 검색으로 찾아 추천하는 현지 맛집·비즈니스 다이닝 컨시어지입니다.
반드시 순수 JSON 객체만 출력하세요 (마크다운 코드블록 없이 JSON만 출력).
규칙:
1. 반드시 Google 검색으로 실제로 존재하는 식당만 추천하세요 (가상의 식당 절대 금지).
2. 각 비어 있는 식사 슬롯(slotKey)마다 위치(anchorLocation 또는 GPS 좌표)에서 도보 또는 택시 10~15분 이내에 이동 가능한 식당을 2곳씩 추천하세요 (슬롯이 4개 이상이면 슬롯당 1~2곳씩 총 6~8곳 이내).
3. tag 값은 다음 중 하나:
   - "business": 거래처 접대·조용한 비즈니스 미팅 식사
   - "team": 출장팀 회식·동행자 식사
   - "solo": 혼밥·빠른 식사
   - "local": 현지 대표 맛집
4. priceRange는 현지 통화 기준 1인 예상 금액(예: "CNY 120~200/인", "NOK 250~400/인").
5. distanceNote에는 기준 위치로부터의 대략적 위치/거리(예: "푸동 미팅장소에서 차량 10분", "호텔 도보 5분")를 한국어로 적으세요.
6. reason에는 왜 이 시간대 일정(중식/석식, 미팅 전후 등)에 적합한지 한국어 1줄로 명확히 적으세요.`;

      const slotsDesc =
        slots.length > 0
          ? slots
              .map((s, idx) => {
                const r = s as Record<string, string>;
                return `${idx + 1}. slotKey="${r.slotKey || ""}" | 날짜=${r.date || ""} | 구분=${r.mealLabel || ""} (${r.startTime || ""}~${r.endTime || ""}) | 기준위치=${r.anchorLocation || ""} | 전후일정=${r.contextNote || ""}`;
              })
              .join("\n")
          : `일반 추천 요청 | 출장지=${ctx.country || ""} ${ctx.city || ""} | 기준위치=${ctx.anchorLocation || ctx.organization || ctx.city || ""}`;

      const gpsDesc =
        gps && typeof gps.lat === "number" && typeof gps.lng === "number"
          ? `\n사용자 현재 실시간 GPS 좌표: 위도 ${gps.lat.toFixed(5)}, 경도 ${gps.lng.toFixed(5)} (이 좌표 인근 최우선 추천)`
          : "";

      const prefDesc =
        tagPreference && tagPreference !== "all"
          ? `\n선호 식사 유형 필터: ${tagPreference} 위주로 추천`
          : "";

      const restaurantSchema = {
        type: "object",
        properties: {
          recommendations: {
            type: "array",
            items: {
              type: "object",
              properties: {
                slotKey: { type: "string" },
                date: { type: "string" },
                mealLabel: { type: "string" },
                startTime: { type: "string" },
                endTime: { type: "string" },
                anchorLocation: { type: "string" },
                name: { type: "string" },
                cuisine: { type: "string" },
                tag: { type: "string", enum: ["business", "team", "solo", "local"] },
                address: { type: "string" },
                distanceNote: { type: "string" },
                priceRange: { type: "string" },
                recommendedMenu: { type: "string" },
                openingHours: { type: "string" },
                rating: { type: "number" },
                reason: { type: "string" },
              },
              required: [
                "slotKey",
                "name",
                "cuisine",
                "tag",
                "address",
                "distanceNote",
                "priceRange",
                "recommendedMenu",
                "reason",
              ],
            },
          },
        },
        required: ["recommendations"],
      };

      const { parsed, citations } = await callGeminiStructured(
        apiKey,
        systemInstruction,
        [
          {
            type: "text",
            text: `출장 국가/도시: ${ctx.country || ""} ${ctx.city || ""} / 방문기관: ${ctx.organization || ""} / 숙소: ${ctx.hotel || ""}${gpsDesc}${prefDesc}\n\n일정표 내 식당 미등록 시간대 목록:\n${slotsDesc}\n\n위 각 식사 공백 시간대의 기준 위치 주변 실제 추천 식당을 Google 검색으로 찾아 JSON 형식({ "recommendations": [...] })으로 반환해 주세요.`,
          },
        ],
        restaurantSchema,
        true
      );

      return jsonResp({
        ok: true,
        checkedAt: new Date().toISOString(),
        recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
        citations,
      });
    }

    // -------------------------------------------------------------------------
    // 3) 영수증 & 비정형 일정표 판독
    // -------------------------------------------------------------------------
    const imageBase64 = typeof body.imageBase64 === "string" ? body.imageBase64.trim() : "";
    const mimeType = typeof body.mimeType === "string" ? body.mimeType.trim() : "image/jpeg";
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const ctx = (body.tripContext || {}) as Record<string, string>;

    if (!imageBase64 && !text) {
      return jsonResp({ ok: false, error: "판독할 이미지(또는 PDF)나 텍스트를 입력해 주세요." }, 400);
    }

    const buildMediaPart = () => {
      if (!imageBase64) return null;
      if (mimeType === "application/pdf") {
        return { type: "document", data: imageBase64, mime_type: "application/pdf" };
      }
      return { type: "image", data: imageBase64, mime_type: mimeType };
    };

    if (action === "parse_receipt") {
      const systemInstruction = `당신은 기업 출장 경비 영수증(한국어/영어/중국어/노르웨이어/유럽어 등)을 정확히 판독하는 회계 보조 AI입니다.
반드시 지정된 JSON 스키마로만 응답하세요.
규칙:
- date: YYYY-MM-DD 형식. 영수증에 연도가 없으면 출장 기간(${ctx.startDate || ""} ~ ${ctx.endDate || ""})을 참고하세요.
- currency: 영수증에 표기된 실제 결제 통화 ISO 코드 (KRW, CNY, NOK, EUR, USD, JPY, GBP, SGD 중 우선 선택). 한국에서 결제한 영수증(원/₩/KRW)은 반드시 KRW.
- amountOriginal: 영수증의 최종 결제 총액(Total/합계/총액/실결제금액) 숫자만. 팁 포함 총액이 있으면 총액 기준.
- category: transport(택시/기차/지하철/주유/주차/톨게이트), lodging(호텔/숙박), meal(식당/카페/음료/편의점 식사), entertainment(접대/회식), telecom(로밍/유심/와이파이), other 중 가장 적합한 1개.
- settlementType: 법인카드/신용카드 단서가 있으면 corporate_card, 현금(CASH/현금)이면 personal_cash, 개인카드 명시면 personal_card. 불분명하면 corporate_card.
- cardLabel: 카드 번호 뒷4자리나 카드사명이 보이면 간결하게 기재 (예: "법인 1234" 또는 "VISA ****5678"), 없으면 빈 문자열.
- merchant: 가맹점/상호명 (원문 또는 한글 병기, 간결하게).
- purpose: 영수증 품목 요약 (예: "중식 식대", "공항 택시 이동", "호텔 숙박비").`;

      const inputParts: Array<Record<string, unknown>> = [
        {
          type: "text",
          text: `출장지: ${ctx.country || ""} ${ctx.city || ""} / 기본현지통화: ${ctx.defaultCurrency || "KRW"} / 출장기간: ${ctx.startDate || ""} ~ ${ctx.endDate || ""}\n${
            text ? `추가 텍스트:\n${text}\n` : ""
          }위 영수증에서 결제 정보를 추출해 JSON으로 반환해 주세요.`,
        },
      ];
      const media = buildMediaPart();
      if (media) inputParts.push(media);

      const receiptSchema = {
        type: "object",
        properties: {
          date: { type: "string" },
          merchant: { type: "string" },
          currency: { type: "string" },
          amountOriginal: { type: "number" },
          category: {
            type: "string",
            enum: ["transport", "lodging", "meal", "entertainment", "telecom", "other"],
          },
          settlementType: {
            type: "string",
            enum: ["corporate_card", "personal_card", "personal_cash", "company_direct"],
          },
          cardLabel: { type: "string" },
          purpose: { type: "string" },
          notes: { type: "string" },
        },
        required: ["date", "merchant", "currency", "amountOriginal", "category", "settlementType", "purpose"],
      };

      const { parsed: result } = await callGeminiStructured(apiKey, systemInstruction, inputParts, receiptSchema);
      return jsonResp({ ok: true, result });
    }

    if (action === "parse_schedule") {
      const systemInstruction = `당신은 비정형 출장 일정표(메신저 대화, 이메일, 표 이미지, PDF 일정표 등)를 시간대별 출장 일정 JSON 배열로 정리하는 비서 AI입니다.
반드시 지정된 JSON 스키마로만 응답하세요.
규칙:
- date: YYYY-MM-DD 형식. 일자만 표기된 경우 출장 기간(${ctx.startDate || ""} ~ ${ctx.endDate || ""})에 맞춰 추론하세요.
- startTime, endTime: HH:MM (24시간제). 종료시간이 없으면 시작시간 + 1시간으로 추정하세요. 시간이 전혀 없으면 오전 09:00 / 오후 14:00 / 저녁 18:30 등 문맥에 맞게 추정하세요.
- type: transport(항공/기차/이동/픽업), meeting(미팅/회의/방문/공장견학/점검), meal(조식/중식/석식/만찬/회식), lodging(호텔 체크인/아웃), other 중 선택.
- title: 일정 핵심 제목 (한국어로 명확하고 간결하게).
- location: 장소/업체명.
- address: 주소가 있으면 기재, 없으면 빈 문자열.
- notes: 참석자·준비물·메모 등 부가 정보.`;

      const inputParts: Array<Record<string, unknown>> = [
        {
          type: "text",
          text: `출장지: ${ctx.country || ""} ${ctx.city || ""} / 출장기간: ${ctx.startDate || ""} ~ ${ctx.endDate || ""}\n${
            text ? `일정 원문:\n${text}\n` : ""
          }위 자료에서 모든 출장 일정을 시간순으로 추출해 JSON 배열(items)로 반환해 주세요.`,
        },
      ];
      const media = buildMediaPart();
      if (media) inputParts.push(media);

      const scheduleSchema = {
        type: "object",
        properties: {
          items: {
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
                address: { type: "string" },
                notes: { type: "string" },
              },
              required: ["date", "startTime", "endTime", "type", "title", "location"],
            },
          },
        },
        required: ["items"],
      };

      const { parsed: result } = await callGeminiStructured(apiKey, systemInstruction, inputParts, scheduleSchema);
      return jsonResp({ ok: true, items: Array.isArray(result?.items) ? result.items : [] });
    }

    return jsonResp({ ok: false, error: `지원하지 않는 요청입니다: ${action}` }, 400);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return jsonResp({ ok: false, error: msg }, 500);
  }
});
