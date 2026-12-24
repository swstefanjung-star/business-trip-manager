import { RegionGrade } from '../types/trip';
import { detectRegionGradeByCountry } from './allowanceCalc';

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
  KL: 'KLM 네덜란드항공 (KL)',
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
  CA: '중국국제항공 (CA)',
  MU: '중국동방항공 (MU)',
  CZ: '중국남방항공 (CZ)',
  SK: '스칸디나비아항공 (SK)',
};

const KNOWN_AIRPORTS = [
  'ICN', 'GMP', 'PUS', 'CJU', 'HND', 'NRT', 'KIX', 'FUK', 'CTS',
  'JFK', 'EWR', 'LAX', 'SFO', 'ORD', 'SEA', 'ATL', 'LHR', 'CDG', 'FRA', 'MUC',
  'AMS', 'OSL', 'ARN', 'CPH', 'HEL', 'ZRH', 'SIN', 'HKG', 'TPE',
  'PVG', 'SHA', 'PEK', 'CAN', 'SZX', 'BKK', 'SGN', 'HAN', 'SYD', 'DXB', 'DEL',
];

const PLACE_HINTS: Array<{
  keywords: string[];
  country: string;
  city: string;
  currency: string;
  rate: number;
}> = [
  { keywords: ['상하이', '상해', 'Shanghai', 'PVG', 'SHA'], country: '중국', city: '상하이', currency: 'CNY', rate: 192 },
  { keywords: ['베이징', '북경', 'Beijing', 'PEK'], country: '중국', city: '베이징', currency: 'CNY', rate: 192 },
  { keywords: ['선전', '심천', 'Shenzhen', '광저우', 'Guangzhou', '중국', 'China'], country: '중국', city: '', currency: 'CNY', rate: 192 },
  { keywords: ['오슬로', 'Oslo', 'OSL', '노르웨이', 'Norway'], country: '노르웨이', city: '오슬로', currency: 'NOK', rate: 130 },
  { keywords: ['암스테르담', 'Amsterdam', 'AMS', '네덜란드', 'Netherlands'], country: '네덜란드', city: '암스테르담', currency: 'EUR', rate: 1500 },
  { keywords: ['도쿄', 'Tokyo', 'HND', 'NRT'], country: '일본', city: '도쿄', currency: 'JPY', rate: 9.5 },
  { keywords: ['오사카', 'Osaka', 'KIX'], country: '일본', city: '오사카', currency: 'JPY', rate: 9.5 },
  { keywords: ['일본', 'Japan'], country: '일본', city: '', currency: 'JPY', rate: 9.5 },
  { keywords: ['프랑크푸르트', 'Frankfurt', 'FRA', '뮌헨', 'Munich', '독일', 'Germany'], country: '독일', city: '프랑크푸르트', currency: 'EUR', rate: 1500 },
  { keywords: ['파리', 'Paris', 'CDG', '프랑스', 'France'], country: '프랑스', city: '파리', currency: 'EUR', rate: 1500 },
  { keywords: ['런던', 'London', 'LHR', '영국', 'UK'], country: '영국', city: '런던', currency: 'GBP', rate: 1750 },
  { keywords: ['싱가포르', 'Singapore', 'SIN'], country: '싱가포르', city: '싱가포르', currency: 'SGD', rate: 1030 },
  { keywords: ['홍콩', 'Hong Kong', 'HKG'], country: '홍콩', city: '홍콩', currency: 'HKD', rate: 178 },
  { keywords: ['뉴욕', 'New York', 'JFK', 'EWR', '미국', 'USA'], country: '미국', city: '뉴욕', currency: 'USD', rate: 1400 },
  { keywords: ['베트남', '하노이', '호치민', 'Vietnam'], country: '베트남', city: '호치민', currency: 'VND', rate: 0.055 },
  { keywords: ['두바이', 'Dubai', 'DXB', 'UAE'], country: '아랍에미리트', city: '두바이', currency: 'AED', rate: 375 },
  { keywords: ['부산', '창원', '김해', '거제', '울산', '서울', '인천', '대전', '대구', '광주', '제주'], country: '대한민국', city: '', currency: 'KRW', rate: 1 },
];

const EN_MONTHS: Record<string, string> = {
  JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06',
  JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12',
};

export interface ParsedEmailExtract {
  subject: string;
  detectedDate: string;
  detectedEndDate: string;
  detectedTime: string;
  inferredPlace?: {
    country: string;
    city: string;
    regionGrade: RegionGrade;
    currency: string;
    exchangeRate: number;
  };
  organization?: string;
  purpose?: string;
  flight?: {
    airline: string;
    flightNo: string;
    allFlightNos: string[];
    pnr: string;
    departureAirport: string;
    arrivalAirport: string;
  };
  hotel?: {
    hotelName: string;
    confirmationNo: string;
    checkInDate: string;
    checkOutDate: string;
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

function extractAllDates(text: string): string[] {
  const found = new Set<string>();

  // 1) 2027년 1월 11일 - 12일 / 2027년 1월 11일 ~ 1월 12일
  const krRangeRe = /(20\d{2})\s*년\s*(0?[1-9]|1[0-2])\s*월\s*(0?[1-9]|[12]\d|3[01])\s*일?\s*[-~]\s*(?:(0?[1-9]|1[0-2])\s*월\s*)?(0?[1-9]|[12]\d|3[01])\s*일?/g;
  let m: RegExpExecArray | null;
  while ((m = krRangeRe.exec(text)) !== null) {
    const y = m[1];
    const m1 = String(m[2]).padStart(2, '0');
    const d1 = String(m[3]).padStart(2, '0');
    const m2 = String(m[4] || m[2]).padStart(2, '0');
    const d2 = String(m[5]).padStart(2, '0');
    found.add(`${y}-${m1}-${d1}`);
    found.add(`${y}-${m2}-${d2}`);
  }

  // 2) YYYY-MM-DD / YYYY.MM.DD / YYYY/MM/DD / YYYY년 M월 D일
  const ymdRe = /(20\d{2})[-./년\s]+(0?[1-9]|1[0-2])[-./월\s]+(0?[1-9]|[12]\d|3[01])(?:\s*일)?/g;
  while ((m = ymdRe.exec(text)) !== null) {
    found.add(`${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`);
  }

  // 3) e-Ticket format: 06APR27, 11JAN27
  const eticketRe = /\b([0-3]\d)(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})\b/gi;
  while ((m = eticketRe.exec(text)) !== null) {
    const dd = m[1].padStart(2, '0');
    const mm = EN_MONTHS[m[2].toUpperCase()];
    const yy = `20${m[3]}`;
    if (mm) found.add(`${yy}-${mm}-${dd}`);
  }

  return Array.from(found).sort();
}

/**
 * .eml 파일 또는 복사한 Gmail 본문에서 출장 기본정보·항공권·호텔·영수증·일정 핵심 항목을 0원 로컬 정규식으로 자동 추출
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
  const firstLine =
    cleaned
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length > 2 && !/^(From|To|Date|Sent|Cc|Bcc):/i.test(l)) || '';
  const subject = (subjMatch?.[1] || firstLine || '이메일 접수 출장')
    .replace(/^(?:(?:FW|FWD|RE)\s*:\s*)+/i, '')
    .trim()
    .slice(0, 80);

  // 날짜 범위 추출 (출발일 ~ 귀국일)
  const dates = extractAllDates(cleaned);
  const detectedDate = dates[0] || fallbackDate;
  // 너무 먼 날짜(예: 항공권 유효기간 1년 뒤) 제외하고 30일 이내 범위만 귀국일로 채택
  let detectedEndDate = detectedDate;
  if (dates.length >= 2) {
    const startMs = new Date(`${detectedDate}T00:00:00`).getTime();
    const candidates = dates.filter((d) => {
      const diffDays = (new Date(`${d}T00:00:00`).getTime() - startMs) / (1000 * 60 * 60 * 24);
      return diffDays >= 0 && diffDays <= 30;
    });
    if (candidates.length > 0) {
      detectedEndDate = candidates[candidates.length - 1];
    }
  }

  // 시간 추출 (HH:mm)
  const timeMatch = cleaned.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  const detectedTime = timeMatch ? `${String(timeMatch[1]).padStart(2, '0')}:${timeMatch[2]}` : '09:00';

  // 항공권 추출 (복수 편명 지원)
  const fltGlobalRe = /\b(KE|OZ|KL|LJ|TW|ZE|JL|NH|UA|DL|AA|LH|AF|SQ|CX|CA|MU|CZ|SK)\s?(\d{2,4})\b/g;
  const allFlightNos: string[] = [];
  let firstAirlineCode = '';
  let fm: RegExpExecArray | null;
  while ((fm = fltGlobalRe.exec(cleaned)) !== null) {
    const fno = `${fm[1]}${fm[2]}`;
    if (!firstAirlineCode) firstAirlineCode = fm[1];
    if (!allFlightNos.includes(fno)) allFlightNos.push(fno);
  }
  const pnrMatch = cleaned.match(
    /(?:PNR|예약\s*번호|Booking\s*Ref(?:erence)?|Confirmation(?:\s*Code)?)[\s:#-]*([A-Z0-9]{5,8})\b/i
  );
  const airportsFound = KNOWN_AIRPORTS.filter((code) => new RegExp(`\\b${code}\\b`).test(cleaned));
  const destAirports = airportsFound.filter((c) => !['ICN', 'GMP', 'PUS'].includes(c));

  const flight =
    allFlightNos.length > 0 || pnrMatch || airportsFound.length >= 2
      ? {
          airline: firstAirlineCode ? AIRLINE_MAP[firstAirlineCode] || firstAirlineCode : '',
          flightNo: allFlightNos[0] || '',
          allFlightNos,
          pnr: pnrMatch?.[1]?.toUpperCase() || '',
          departureAirport: airportsFound[0] || '',
          arrivalAirport: destAirports[0] || airportsFound[1] || '',
        }
      : undefined;

  // 국가·도시·지역등급 추론
  let inferredPlace: ParsedEmailExtract['inferredPlace'];
  for (const hint of PLACE_HINTS) {
    if (hint.keywords.some((kw) => new RegExp(kw, 'i').test(cleaned))) {
      inferredPlace = {
        country: hint.country,
        city: hint.city,
        regionGrade: detectRegionGradeByCountry(hint.country),
        currency: hint.currency,
        exchangeRate: hint.rate,
      };
      break;
    }
  }

  // 호텔 예약 추론
  const hotelLineMatch = cleaned.match(
    /(?:호텔명?|숙소|Hotel(?:\s*Name)?|Property)[\s:]+([^\n]{2,50})/i
  );
  const hasHotelKeyword = /(?:호텔|Hotel|Check-?in|체크인|확약서|바우처|Booking\.com|Agoda|Expedia)/i.test(cleaned);
  const hotel =
    hotelLineMatch || (hasHotelKeyword && !flight)
      ? {
          hotelName: (hotelLineMatch?.[1] || subject).trim().slice(0, 50),
          confirmationNo: pnrMatch?.[1]?.toUpperCase() || '',
          checkInDate: detectedDate,
          checkOutDate: detectedEndDate,
        }
      : undefined;

  // 방문처 / 목적 추론
  const orgMatch = cleaned.match(/(?:방문처|방문기관|출장업체|출장지역|업체명)[\s:]+([^\n]{2,40})/i);
  const purposeMatch = cleaned.match(/(?:출장목적|목적|Purpose)[\s:]+([^\n]{2,80})/i);

  // 금액 / 통화 추출 (영수증)
  let currency = 'KRW';
  let amountOriginal = 0;

  const nokMatch = cleaned.match(/(?:NOK|kr)\s?([\d,]+(?:\.\d{1,2})?)/i);
  const cnyMatch = cleaned.match(/(?:CNY|RMB)\s?([\d,]+(?:\.\d{1,2})?)|([\d,]+(?:\.\d{1,2})?)\s?위안/i);
  const gbpMatch = cleaned.match(/(?:GBP|£)\s?([\d,]+(?:\.\d{1,2})?)/i);
  const sgdMatch = cleaned.match(/(?:SGD|S\$)\s?([\d,]+(?:\.\d{1,2})?)/i);
  const usdMatch = cleaned.match(/(?:USD|\$)\s?([\d,]+(?:\.\d{1,2})?)/i);
  const jpyMatch = cleaned.match(/(?:JPY|¥)\s?([\d,]+)|([\d,]+)\s?엔/i);
  const eurMatch = cleaned.match(/(?:EUR|€)\s?([\d,]+(?:\.\d{1,2})?)/i);
  const krwMatch = cleaned.match(/(?:KRW|₩)\s?([\d,]+)|([\d,]+)\s?원/);

  if (nokMatch) {
    currency = 'NOK';
    amountOriginal = Number((nokMatch[1] || '0').replace(/,/g, ''));
  } else if (cnyMatch) {
    currency = 'CNY';
    amountOriginal = Number((cnyMatch[1] || cnyMatch[2] || '0').replace(/,/g, ''));
  } else if (gbpMatch) {
    currency = 'GBP';
    amountOriginal = Number((gbpMatch[1] || '0').replace(/,/g, ''));
  } else if (sgdMatch) {
    currency = 'SGD';
    amountOriginal = Number((sgdMatch[1] || '0').replace(/,/g, ''));
  } else if (jpyMatch) {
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
    detectedEndDate,
    detectedTime,
    inferredPlace,
    organization: orgMatch?.[1]?.trim(),
    purpose: purposeMatch?.[1]?.trim(),
    flight,
    hotel,
    expense,
    schedule: {
      title: subject,
      location: (locMatch?.[1] || inferredPlace?.city || '').trim(),
      notes: cleaned.trim().slice(0, 300),
    },
  };
}
