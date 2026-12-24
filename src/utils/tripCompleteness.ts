import { RegionGrade, TripBundle } from '../types/trip';
import { checkPassportExpiryWarning } from './format';

export type JumpTarget = {
  mainTab: 'checklist' | 'application' | 'flights' | 'hotels' | 'schedule' | 'report' | 'docs';
  preTripSub?: 'application' | 'members' | 'flights' | 'passports' | 'entry';
  scheduleSub?: 'guide' | 'timeline' | 'routes' | 'restaurants';
  reportSub?: 'report' | 'meetings' | 'expenses';
  expenseSub?: 'all' | 'corp' | 'personal' | 'allowances' | 'consolidated' | 'erp' | 'print';
};

export interface MissingFieldItem {
  id: string;
  label: string;
  severity: 'missing' | 'warning';
  target: JumpTarget;
}

export interface TripCompletenessSummary {
  completedCount: number;
  totalCount: number;
  percent: number;
  missing: MissingFieldItem[];
}

export function evaluateTripCompleteness(bundle: TripBundle): TripCompletenessSummary {
  const missing: MissingFieldItem[] = [];
  const totalCount = 8;

  // 1. 출장자(인원)
  if (bundle.members.length === 0) {
    missing.push({
      id: 'members',
      label: '출장자(인원·직급)',
      severity: 'missing',
      target: { mainTab: 'application', preTripSub: 'members' },
    });
  }

  // 2. 출장신청서
  if (bundle.application.status !== 'completed' || !bundle.application.purposeDetail.trim()) {
    missing.push({
      id: 'application',
      label: '출장신청서 작성',
      severity: 'missing',
      target: { mainTab: 'application', preTripSub: 'application' },
    });
  }

  // 3. 항공권
  if (bundle.flights.length === 0 && bundle.trip.regionGrade !== 'domestic') {
    missing.push({
      id: 'flights',
      label: '항공권',
      severity: 'missing',
      target: { mainTab: 'flights', preTripSub: 'flights' },
    });
  }

  // 4. 여권 (해외 출장 시)
  if (bundle.trip.regionGrade !== 'domestic') {
    const expiredOrWarn = bundle.passports.some(
      (p) => checkPassportExpiryWarning(p.expiryDate, bundle.trip.startDate).level !== 'ok'
    );
    if (bundle.passports.length === 0) {
      missing.push({
        id: 'passports',
        label: '여권 정보',
        severity: 'missing',
        target: { mainTab: 'flights', preTripSub: 'passports' },
      });
    } else if (expiredOrWarn) {
      missing.push({
        id: 'passports-warn',
        label: '여권 만료(6개월 미만) 확인',
        severity: 'warning',
        target: { mainTab: 'flights', preTripSub: 'passports' },
      });
    }
  }

  // 5. 호텔예약확약서
  if ((bundle.hotels || []).length === 0 && bundle.trip.startDate !== bundle.trip.endDate) {
    missing.push({
      id: 'hotels',
      label: '호텔예약확약서',
      severity: 'missing',
      target: { mainTab: 'hotels' },
    });
  }

  // 6. 일정표
  if (bundle.schedules.length === 0) {
    missing.push({
      id: 'schedules',
      label: '시간대별 일정',
      severity: 'missing',
      target: { mainTab: 'schedule', scheduleSub: 'timeline' },
    });
  }

  // 7. 영수증 미첨부 (회사 직접결제 제외)
  const missingReceipts = bundle.expenses.filter(
    (e) => e.settlementType !== 'company_direct' && e.receiptStatus === 'missing'
  ).length;
  if (missingReceipts > 0) {
    missing.push({
      id: 'receipts',
      label: `영수증 미첨부 (${missingReceipts}건)`,
      severity: 'warning',
      target: { mainTab: 'report', reportSub: 'expenses' },
    });
  }

  // 8. 출장결과보고서
  if (bundle.report.status !== 'completed') {
    missing.push({
      id: 'report',
      label: '출장결과보고서',
      severity: 'missing',
      target: { mainTab: 'report', reportSub: 'report' },
    });
  }

  const completedCount = Math.max(0, totalCount - missing.length);
  return {
    completedCount,
    totalCount,
    percent: Math.round((completedCount / totalCount) * 100),
    missing,
  };
}

/**
 * 공항 코드(IATA 3자리)로부터 국가·도시·지역등급·기본통화·참고환율을 자동 추론
 * (항공권 예약정보만 먼저 접수됐을 때 출장을 자동 생성하기 위함)
 */
export function inferDestinationFromAirport(codeRaw: string): {
  country: string;
  city: string;
  regionGrade: RegionGrade;
  currency: string;
  exchangeRate: number;
} | null {
  const code = (codeRaw || '').toUpperCase().match(/\b([A-Z]{3})\b/)?.[1];
  if (!code) return null;

  const map: Record<string, { country: string; city: string; regionGrade: RegionGrade; currency: string; exchangeRate: number }> = {
    HND: { country: '일본', city: '도쿄', regionGrade: 'overseas_a', currency: 'JPY', exchangeRate: 9.5 },
    NRT: { country: '일본', city: '도쿄', regionGrade: 'overseas_a', currency: 'JPY', exchangeRate: 9.5 },
    KIX: { country: '일본', city: '오사카', regionGrade: 'overseas_a', currency: 'JPY', exchangeRate: 9.5 },
    FUK: { country: '일본', city: '후쿠오카', regionGrade: 'overseas_b', currency: 'JPY', exchangeRate: 9.5 },
    CTS: { country: '일본', city: '삿포로', regionGrade: 'overseas_b', currency: 'JPY', exchangeRate: 9.5 },
    JFK: { country: '미국', city: '뉴욕', regionGrade: 'overseas_a', currency: 'USD', exchangeRate: 1380 },
    EWR: { country: '미국', city: '뉴욕', regionGrade: 'overseas_a', currency: 'USD', exchangeRate: 1380 },
    LAX: { country: '미국', city: '로스앤젤레스', regionGrade: 'overseas_a', currency: 'USD', exchangeRate: 1380 },
    SFO: { country: '미국', city: '샌프란시스코', regionGrade: 'overseas_a', currency: 'USD', exchangeRate: 1380 },
    ORD: { country: '미국', city: '시카고', regionGrade: 'overseas_a', currency: 'USD', exchangeRate: 1380 },
    SEA: { country: '미국', city: '시애틀', regionGrade: 'overseas_a', currency: 'USD', exchangeRate: 1380 },
    LHR: { country: '영국', city: '런던', regionGrade: 'overseas_a', currency: 'GBP', exchangeRate: 1750 },
    CDG: { country: '프랑스', city: '파리', regionGrade: 'overseas_a', currency: 'EUR', exchangeRate: 1500 },
    FRA: { country: '독일', city: '프랑크푸르트', regionGrade: 'overseas_a', currency: 'EUR', exchangeRate: 1500 },
    MUC: { country: '독일', city: '뮌헨', regionGrade: 'overseas_a', currency: 'EUR', exchangeRate: 1500 },
    AMS: { country: '네덜란드', city: '암스테르담', regionGrade: 'overseas_a', currency: 'EUR', exchangeRate: 1500 },
    OSL: { country: '노르웨이', city: '오슬로', regionGrade: 'overseas_a', currency: 'NOK', exchangeRate: 130 },
    SIN: { country: '싱가포르', city: '싱가포르', regionGrade: 'overseas_a', currency: 'SGD', exchangeRate: 1030 },
    HKG: { country: '홍콩', city: '홍콩', regionGrade: 'overseas_a', currency: 'HKD', exchangeRate: 178 },
    TPE: { country: '대만', city: '타이베이', regionGrade: 'overseas_b', currency: 'TWD', exchangeRate: 43 },
    PVG: { country: '중국', city: '상하이', regionGrade: 'overseas_b', currency: 'CNY', exchangeRate: 192 },
    PEK: { country: '중국', city: '베이징', regionGrade: 'overseas_b', currency: 'CNY', exchangeRate: 192 },
    HAN: { country: '베트남', city: '하노이', regionGrade: 'overseas_b', currency: 'VND', exchangeRate: 0.055 },
    SGN: { country: '베트남', city: '호치민', regionGrade: 'overseas_b', currency: 'VND', exchangeRate: 0.055 },
    BKK: { country: '태국', city: '방콕', regionGrade: 'overseas_b', currency: 'THB', exchangeRate: 40 },
    SYD: { country: '호주', city: '시드니', regionGrade: 'overseas_a', currency: 'AUD', exchangeRate: 900 },
    DXB: { country: '아랍에미리트', city: '두바이', regionGrade: 'overseas_a', currency: 'AED', exchangeRate: 375 },
    DEL: { country: '인도', city: '뉴델리', regionGrade: 'overseas_b', currency: 'INR', exchangeRate: 16.5 },
    PUS: { country: '대한민국', city: '부산', regionGrade: 'domestic', currency: 'KRW', exchangeRate: 1 },
    CJU: { country: '대한민국', city: '제주', regionGrade: 'domestic', currency: 'KRW', exchangeRate: 1 },
    GMP: { country: '대한민국', city: '서울', regionGrade: 'domestic', currency: 'KRW', exchangeRate: 1 },
    ICN: { country: '대한민국', city: '인천', regionGrade: 'domestic', currency: 'KRW', exchangeRate: 1 },
  };
  return map[code] || null;
}
