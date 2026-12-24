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

async function callGeminiStructured(
  apiKey: string,
  systemInstruction: string,
  input: Array<Record<string, unknown>>,
  schema: Record<string, unknown>
) {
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
      input,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema,
      },
    }),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg =
      (payload as { error?: { message?: string } })?.error?.message ||
      `Gemini API 오류 (HTTP ${res.status})`;
    throw new Error(errMsg);
  }

  const rawText = extractInteractionText(payload as Record<string, unknown>);
  if (!rawText) {
    throw new Error("AI 응답에서 JSON 텍스트를 추출하지 못했습니다.");
  }
  const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  return JSON.parse(cleaned);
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

      const result = await callGeminiStructured(apiKey, systemInstruction, inputParts, receiptSchema);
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

      const result = await callGeminiStructured(apiKey, systemInstruction, inputParts, scheduleSchema);
      return jsonResp({ ok: true, items: Array.isArray(result?.items) ? result.items : [] });
    }

    return jsonResp({ ok: false, error: `지원하지 않는 요청입니다: ${action}` }, 400);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return jsonResp({ ok: false, error: msg }, 500);
  }
});
