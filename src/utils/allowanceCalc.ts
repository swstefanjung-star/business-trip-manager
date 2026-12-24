import { AllowancePolicy, RegionGrade, Trip, TripAllowanceItem, TripMember } from '../types/trip';
import { calcTripDaysNights, uid } from './format';

/**
 * 하이에어코리아(주) 출장경비관리지침서 QHSEI-030 (개정 6, 2019.05.21) 공식 기준
 * - 모든 항목은 [회사 기준표] 화면에서 언제든 수정·추가·삭제할 수 있습니다.
 */
export const COMPANY_RANKS = [
  '회장',
  '사장',
  '전무',
  '상무',
  '이사',
  '부장',
  '차장',
  '과장',
  '대리',
  '사원',
  '현장직',
] as const;

export const EXECUTIVE_RANKS = new Set(['회장', '사장', '전무', '상무', '이사', '임원']);

/** QHSEI-030 제6.2.2조 특별지역 대상국가 (22개국) */
export const SPECIAL_OVERSEAS_COUNTRIES = [
  '일본',
  '홍콩',
  '싱가포르',
  '호주',
  '뉴질랜드',
  '사우디아라비아',
  '아랍에미리트',
  '인도',
  '영국',
  '프랑스',
  '독일',
  '이탈리아',
  '그리스',
  '스위스',
  '네덜란드',
  '벨기에',
  '스웨덴',
  '노르웨이',
  '핀란드',
  '미국',
  '캐나다',
  '브라질',
] as const;

/** QHSEI-030 첨부 2 개인차량 마일리지 기본 단가 (km당 240원 + 통행료 실비) */
export const DEFAULT_MILEAGE_RATE_KRW = 240;

export const DEFAULT_USD_RATE_KRW = 1400;

export function detectRegionGradeByCountry(country: string, city?: string): RegionGrade {
  const text = `${country || ''} ${city || ''}`.trim().toLowerCase();
  if (!text) return 'domestic';
  if (
    ['대한민국', '한국', 'korea', '서울', '부산', '인천', '대구', '대전', '광주', '울산', '제주', '창원', '김해'].some(
      (k) => text.includes(k)
    )
  ) {
    return 'domestic';
  }
  const specialAliases = [
    ...SPECIAL_OVERSEAS_COUNTRIES,
    'japan',
    'hong kong',
    'singapore',
    'australia',
    'new zealand',
    'saudi',
    'uae',
    'dubai',
    'india',
    'uk',
    'united kingdom',
    'london',
    'france',
    'paris',
    'germany',
    'italy',
    'greece',
    'switzerland',
    'netherlands',
    'amsterdam',
    'belgium',
    'sweden',
    'norway',
    'oslo',
    'finland',
    'usa',
    'united states',
    'america',
    'canada',
    'brazil',
    '도쿄',
    '오사카',
    '오슬로',
    '암스테르담',
    '런던',
    '파리',
    '뉴욕',
  ];
  if (specialAliases.some((a) => text.includes(a.toLowerCase()))) {
    return 'overseas_a';
  }
  return 'overseas_b';
}

export function computeAllowanceTotalKrw(item: {
  daysCount: number;
  nightsCount: number;
  exchangeRate: number;
  dailyUnit: number;
  mealUnit: number;
  lodgingUnit: number;
  prepAmount: number;
  deductedMealDays: number;
  deductedLodgingNights: number;
  manualAdjustmentKrw: number;
}): number {
  const rate = item.exchangeRate > 0 ? item.exchangeRate : 1;
  const effMealDays = Math.max(0, item.daysCount - (item.deductedMealDays || 0));
  const effLodgingNights = Math.max(0, item.nightsCount - (item.deductedLodgingNights || 0));
  const foreignSubtotal =
    item.dailyUnit * item.daysCount +
    item.mealUnit * effMealDays +
    item.lodgingUnit * effLodgingNights +
    item.prepAmount;
  return Math.round(foreignSubtotal * rate + (item.manualAdjustmentKrw || 0));
}

export function findMatchingPolicy(
  policies: AllowancePolicy[],
  rank: string,
  regionGrade: RegionGrade
): AllowancePolicy | undefined {
  const normalizedRank = (rank || '').trim();
  const exact = policies.find((p) => p.rank.trim() === normalizedRank && p.regionGrade === regionGrade);
  if (exact) return exact;
  // '부장/수석' 등 복합 직급명 호환 매칭
  if (normalizedRank) {
    const partial = policies.find(
      (p) =>
        p.regionGrade === regionGrade &&
        (normalizedRank.includes(p.rank.trim()) || p.rank.trim().includes(normalizedRank))
    );
    if (partial) return partial;
  }
  return policies.find((p) => p.regionGrade === regionGrade);
}

export function buildAutoAllowanceForMember(
  trip: Trip,
  member: TripMember,
  policies: AllowancePolicy[],
  existing?: TripAllowanceItem
): TripAllowanceItem {
  const { days, nights } = calcTripDaysNights(trip.startDate, trip.endDate);
  const policy = findMatchingPolicy(policies, member.rank, trip.regionGrade);
  const currency = policy?.currency || (trip.regionGrade === 'domestic' ? 'KRW' : 'USD');
  const exchangeRate =
    currency === 'KRW'
      ? 1
      : currency === trip.defaultCurrency && trip.defaultExchangeRate > 0
        ? trip.defaultExchangeRate
        : existing?.currency === currency && existing.exchangeRate > 1
          ? existing.exchangeRate
          : DEFAULT_USD_RATE_KRW;

  const dailyUnit = policy?.dailyAllowance ?? 0;
  // QHSEI-030 기본: 식비·숙박비는 한도 내 실비('cap')이므로 정액 수당 합산에서 제외, 'fixed'로 변경 시 자동 합산
  const mealUnit = policy?.mealType === 'fixed' ? policy.mealAllowance : 0;
  const lodgingUnit = policy?.lodgingType === 'fixed' ? policy.lodgingAllowance : 0;
  const prepAmount = policy?.prepAllowance ?? 0;

  const isExec = EXECUTIVE_RANKS.has((member.rank || '').trim());
  const defaultReason =
    policy?.notes ||
    (isExec
      ? 'QHSEI-030 임원 기준: 숙박·식비 실비 정산 (한도 제한 없음)'
      : trip.regionGrade === 'domestic'
        ? `QHSEI-030 국내 기준: 숙박 ${policy?.lodgingAllowance?.toLocaleString() || '70,000'}원/박·식비 ${policy?.mealAllowance?.toLocaleString() || '30,000'}원/일 한도 내 실비`
        : `QHSEI-030 해외 기준: 숙박 $${policy?.lodgingAllowance || 0}/박·식비 $${policy?.mealAllowance || 0}/일 한도 내 실비, 제수당 $${dailyUnit}/일 정액`);

  const base: TripAllowanceItem = {
    id: existing?.id || uid(),
    tripId: trip.id,
    tripMemberId: member.id,
    rank: member.rank,
    regionGrade: trip.regionGrade,
    daysCount: days,
    nightsCount: nights,
    currency,
    exchangeRate,
    dailyUnit,
    mealUnit,
    lodgingUnit,
    prepAmount,
    deductedMealDays: existing?.deductedMealDays ?? 0,
    deductedLodgingNights: existing?.deductedLodgingNights ?? 0,
    manualAdjustmentKrw: existing?.manualAdjustmentKrw ?? 0,
    adjustmentReason: existing?.adjustmentReason || defaultReason,
    totalKrw: 0,
    status: existing?.status ?? 'draft',
  };

  base.totalKrw = computeAllowanceTotalKrw(base);
  return base;
}

function buildQhsei030Policies(): AllowancePolicy[] {
  const rows: AllowancePolicy[] = [];

  // 1. 국내 출장 (QHSEI-030 제6.1.1조)
  for (const rank of COMPANY_RANKS) {
    const isExec = EXECUTIVE_RANKS.has(rank);
    rows.push({
      id: `pol-qhsei-dom-${rank}`,
      rank,
      regionGrade: 'domestic',
      currency: 'KRW',
      dailyAllowance: 0,
      mealAllowance: isExec ? 0 : 30000,
      mealType: 'cap',
      lodgingAllowance: isExec ? 0 : 70000,
      lodgingType: 'cap',
      prepAllowance: 0,
      notes: isExec
        ? 'QHSEI-030 국내 임원: 교통·숙박·식비 실비정산'
        : 'QHSEI-030 국내: 숙박 70,000원/박 · 식비(3식) 30,000원/일 한도 내 실비 (자차 240원/km)',
    });
  }

  // 2. 해외 특별지역 (QHSEI-030 제6.2.1~6.2.2조: 유럽·미주·일본·노르웨이 등 22개국)
  const overseasAllowanceByRank: Record<string, number> = {
    회장: 170,
    사장: 140,
    전무: 110,
    상무: 110,
    이사: 110,
    부장: 90,
    차장: 90,
    과장: 80,
    대리: 80,
    사원: 80,
    현장직: 80,
  };

  for (const rank of COMPANY_RANKS) {
    const isExec = EXECUTIVE_RANKS.has(rank);
    const dailyUsd = overseasAllowanceByRank[rank] ?? 80;
    const airNote = rank === '회장' || rank === '사장' ? '항공 실비' : '항공 E-class 실비';
    rows.push({
      id: `pol-qhsei-oa-${rank}`,
      rank,
      regionGrade: 'overseas_a',
      currency: 'USD',
      dailyAllowance: dailyUsd,
      mealAllowance: isExec ? 0 : 60,
      mealType: 'cap',
      lodgingAllowance: isExec ? 0 : 200,
      lodgingType: 'cap',
      prepAllowance: 0,
      notes: isExec
        ? `QHSEI-030 특지 임원: ${airNote}, 숙박·식비·기타 실비, 제수당 $${dailyUsd}/일`
        : `QHSEI-030 특지: ${airNote}, 숙박 $200·식비(3식) $60 이내 실비, 제수당 $${dailyUsd}/일`,
    });
  }

  // 3. 해외 일반지역 (QHSEI-030 제6.2.1~6.2.2조: 중국·동남아 등 그 외 국가)
  for (const rank of COMPANY_RANKS) {
    const isExec = EXECUTIVE_RANKS.has(rank);
    const dailyUsd = overseasAllowanceByRank[rank] ?? 80;
    const airNote = rank === '회장' || rank === '사장' ? '항공 실비' : '항공 E-class 실비';
    rows.push({
      id: `pol-qhsei-ob-${rank}`,
      rank,
      regionGrade: 'overseas_b',
      currency: 'USD',
      dailyAllowance: dailyUsd,
      mealAllowance: isExec ? 0 : 50,
      mealType: 'cap',
      lodgingAllowance: isExec ? 0 : 150,
      lodgingType: 'cap',
      prepAllowance: 0,
      notes: isExec
        ? `QHSEI-030 일반 임원: ${airNote}, 숙박·식비·기타 실비, 제수당 $${dailyUsd}/일`
        : `QHSEI-030 일반: ${airNote}, 숙박 $150·식비(3식) $50 이내 실비, 제수당 $${dailyUsd}/일`,
    });
  }

  return rows;
}

export const DEFAULT_ALLOWANCE_POLICIES: AllowancePolicy[] = buildQhsei030Policies();
