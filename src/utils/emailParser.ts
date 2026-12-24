const COLLECTION_EMAIL_KEY = 'tripflow_collection_email_v1';
export const DEFAULT_COLLECTION_EMAIL =
  (import.meta.env.VITE_COLLECTION_EMAIL as string | undefined)?.trim() || '';

export function getCollectionEmail(): string {
  try {
    const saved = localStorage.getItem(COLLECTION_EMAIL_KEY)?.trim();
    if (saved) return saved;
  } catch {
    // ignore
  }
  return DEFAULT_COLLECTION_EMAIL;
}

export function saveCollectionEmail(email: string): void {
  localStorage.setItem(COLLECTION_EMAIL_KEY, email.trim() || DEFAULT_COLLECTION_EMAIL);
}

export function buildGmailInboxUrl(email: string, query?: string): string {
  const user = encodeURIComponent(email.trim() || DEFAULT_COLLECTION_EMAIL);
  if (query && query.trim()) {
    return `https://mail.google.com/mail/u/?authuser=${user}#search/${encodeURIComponent(query.trim())}`;
  }
  return `https://mail.google.com/mail/u/?authuser=${user}#inbox`;
}

export function buildMailtoUrl(to: string, subject: string, body: string): string {
  const clipped = body.length > 1800 ? `${body.slice(0, 1800)}\n...(이하 생략)` : body;
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(clipped)}`;
}

const AIRLINE_MAP: Record<string, string> = {
  KE: '대한항공 (KE)',
  OZ: '아시아나항공 (OZ)',
  LJ: '진에어 (LJ)',
  TW: '티웨이항공 (TW)',
  ZE: '이스타항공 (ZE)',
  JL: '일본항공 (JL)',
  NH: '전일본공수 (NH)',
  UA: '유나이티드항공 (UA)',
  DL: '델타항공 (DL)',
  AA: '아메리칸항공 (AA)',
  LH: '루프트한자 (LH)',
  AF: '에어프랑스 (AF)',
  SQ: '싱가포르항공 (SQ)',
  CX: '캐세이퍼시픽 (CX)',
};

const KNOWN_AIRPORTS = [
  'ICN', 'GMP', 'PUS', 'CJU', 'HND', 'NRT', 'KIX', 'FUK', 'CTS',
  'JFK', 'LAX', 'SFO', 'ORD', 'SEA', 'ATL', 'LHR', 'CDG', 'FRA',
  'AMS', 'SIN', 'HKG', 'TPE', 'PVG', 'PEK', 'BKK', 'SGN', 'HAN',
];

export interface ParsedEmailExtract {
  subject: string;
  detectedDate: string;
  detectedTime: string;
  flight?: {
    airline: string;
    flightNo: string;
    pnr: string;
    departureAirport: string;
    arrivalAirport: string;
  };
  expense?: {
    merchant: string;
    currency: string;
    amountOriginal: number;
  };
  schedule?: {
    title: string;
    location: string;
    notes: string;
  };
}

/**
 * .eml 파일 또는 복사한 Gmail 본문에서 항공권·영수증·일정 핵심 항목을 0원 로컬 정규식으로 자동 추출
 */
export function parseBusinessTripEmail(rawText: string, fallbackDate: string): ParsedEmailExtract {
  const cleaned = rawText
    .replace(/\r\n/g, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+\n/g, '\n');

  const subjMatch = cleaned.match(/^Subject:\s*(.+)$/im);
  const firstLine = cleaned.split('\n').map((l) => l.trim()).find((l) => l.length > 2 && !l.includes(':')) || '';
  const subject = (subjMatch?.[1] || firstLine || '이메일 수집 항목').trim().slice(0, 80);

  // 날짜 추출 (YYYY-MM-DD / YYYY.MM.DD / YYYY/MM/DD)
  const dateMatch = cleaned.match(/(20\d{2})[-./년\s]+(0?[1-9]|1[0-2])[-./월\s]+(0?[1-9]|[12]\d|3[01])/);
  const detectedDate = dateMatch
    ? `${dateMatch[1]}-${String(dateMatch[2]).padStart(2, '0')}-${String(dateMatch[3]).padStart(2, '0')}`
    : fallbackDate;

  // 시간 추출 (HH:mm)
  const timeMatch = cleaned.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  const detectedTime = timeMatch ? `${String(timeMatch[1]).padStart(2, '0')}:${timeMatch[2]}` : '09:00';

  // 항공권 추출
  const fltMatch = cleaned.match(/\b(KE|OZ|LJ|TW|ZE|JL|NH|UA|DL|AA|LH|AF|SQ|CX)\s?(\d{2,4})\b/);
  const pnrMatch = cleaned.match(/(?:PNR|예약\s*번호|Booking\s*Ref(?:erence)?|Confirmation(?:\s*Code)?)[\s:#-]*([A-Z0-9]{5,8})\b/i);
  const airportsFound = KNOWN_AIRPORTS.filter((code) => new RegExp(`\\b${code}\\b`).test(cleaned));

  const flight =
    fltMatch || pnrMatch || airportsFound.length >= 2
      ? {
          airline: fltMatch ? AIRLINE_MAP[fltMatch[1]] || fltMatch[1] : '',
          flightNo: fltMatch ? `${fltMatch[1]}${fltMatch[2]}` : '',
          pnr: pnrMatch?.[1]?.toUpperCase() || '',
          departureAirport: airportsFound[0] || '',
          arrivalAirport: airportsFound[1] || '',
        }
      : undefined;

  // 금액 / 통화 추출 (영수증)
  let currency = 'KRW';
  let amountOriginal = 0;

  const usdMatch = cleaned.match(/(?:USD|\$)\s?([\d,]+(?:\.\d{1,2})?)/i);
  const jpyMatch = cleaned.match(/(?:JPY|¥)\s?([\d,]+)|([\d,]+)\s?엔/i);
  const eurMatch = cleaned.match(/(?:EUR|€)\s?([\d,]+(?:\.\d{1,2})?)/i);
  const krwMatch = cleaned.match(/(?:KRW|₩)\s?([\d,]+)|([\d,]+)\s?원/);

  if (jpyMatch) {
    currency = 'JPY';
    amountOriginal = Number((jpyMatch[1] || jpyMatch[2] || '0').replace(/,/g, ''));
  } else if (usdMatch) {
    currency = 'USD';
    amountOriginal = Number((usdMatch[1] || '0').replace(/,/g, ''));
  } else if (eurMatch) {
    currency = 'EUR';
    amountOriginal = Number((eurMatch[1] || '0').replace(/,/g, ''));
  } else if (krwMatch) {
    currency = 'KRW';
    amountOriginal = Number((krwMatch[1] || krwMatch[2] || '0').replace(/,/g, ''));
  }

  const merchantMatch = cleaned.match(/(?:가맹점|상호|이용처|Merchant|Hotel|Restaurant|호텔)[\s:]*([^\n]{2,40})/i);
  const expense =
    amountOriginal > 0
      ? {
          merchant: (merchantMatch?.[1] || subject).trim(),
          currency,
          amountOriginal,
        }
      : undefined;

  const locMatch = cleaned.match(/(?:장소|위치|주소|Location|Address|Hotel)[\s:]*([^\n]{2,60})/i);

  return {
    subject,
    detectedDate,
    detectedTime,
    flight,
    expense,
    schedule: {
      title: subject,
      location: (locMatch?.[1] || '').trim(),
      notes: cleaned.trim().slice(0, 300),
    },
  };
}
