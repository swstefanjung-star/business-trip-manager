import { AllowancePolicy, RegionGrade, Trip, TripAllowanceItem, TripMember } from '../types/trip';
import { calcTripDaysNights, uid } from './format';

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
  const normalizedRank = rank.trim();
  return (
    policies.find((p) => p.rank.trim() === normalizedRank && p.regionGrade === regionGrade) ||
    policies.find((p) => p.regionGrade === regionGrade)
  );
}

export function buildAutoAllowanceForMember(
  trip: Trip,
  member: TripMember,
  policies: AllowancePolicy[],
  existing?: TripAllowanceItem
): TripAllowanceItem {
  const { days, nights } = calcTripDaysNights(trip.startDate, trip.endDate);
  const policy = findMatchingPolicy(policies, member.rank, trip.regionGrade);
  const currency = policy?.currency || 'KRW';
  const exchangeRate = currency === 'KRW' ? 1 : currency === trip.defaultCurrency ? trip.defaultExchangeRate : 1380;

  const dailyUnit = policy?.dailyAllowance ?? 0;
  const mealUnit = policy?.mealAllowance ?? 0;
  const lodgingUnit = policy?.lodgingType === 'fixed' ? policy.lodgingAllowance : 0;
  const prepAmount = policy?.prepAllowance ?? 0;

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
    adjustmentReason: existing?.adjustmentReason ?? (policy?.lodgingType === 'cap' ? '숙박비는 실비 정산(한도 적용)' : ''),
    totalKrw: 0,
    status: existing?.status ?? 'draft',
  };

  base.totalKrw = computeAllowanceTotalKrw(base);
  return base;
}

export const DEFAULT_ALLOWANCE_POLICIES: AllowancePolicy[] = [
  {
    id: 'pol-exec-dom',
    rank: '임원',
    regionGrade: 'domestic',
    currency: 'KRW',
    dailyAllowance: 50000,
    mealAllowance: 50000,
    lodgingAllowance: 180000,
    lodgingType: 'cap',
    prepAllowance: 0,
    notes: '국내 임원 기준 (숙박 실비 한도)',
  },
  {
    id: 'pol-mgr-dom',
    rank: '부장/수석',
    regionGrade: 'domestic',
    currency: 'KRW',
    dailyAllowance: 35000,
    mealAllowance: 35000,
    lodgingAllowance: 120000,
    lodgingType: 'cap',
    prepAllowance: 0,
    notes: '국내 부장/수석 기준',
  },
  {
    id: 'pol-lead-dom',
    rank: '차장/책임',
    regionGrade: 'domestic',
    currency: 'KRW',
    dailyAllowance: 30000,
    mealAllowance: 30000,
    lodgingAllowance: 100000,
    lodgingType: 'cap',
    prepAllowance: 0,
    notes: '국내 차장/책임 기준',
  },
  {
    id: 'pol-staff-dom',
    rank: '과장/선임',
    regionGrade: 'domestic',
    currency: 'KRW',
    dailyAllowance: 25000,
    mealAllowance: 25000,
    lodgingAllowance: 90000,
    lodgingType: 'cap',
    prepAllowance: 0,
    notes: '국내 과장/선임 기준',
  },
  {
    id: 'pol-jr-dom',
    rank: '대리/사원',
    regionGrade: 'domestic',
    currency: 'KRW',
    dailyAllowance: 20000,
    mealAllowance: 25000,
    lodgingAllowance: 80000,
    lodgingType: 'cap',
    prepAllowance: 0,
    notes: '국내 대리/사원 기준',
  },
  {
    id: 'pol-exec-oa',
    rank: '임원',
    regionGrade: 'overseas_a',
    currency: 'USD',
    dailyAllowance: 70,
    mealAllowance: 100,
    lodgingAllowance: 320,
    lodgingType: 'cap',
    prepAllowance: 150,
    notes: '해외 가등급(도쿄·뉴욕·런던 등) 임원 기준',
  },
  {
    id: 'pol-mgr-oa',
    rank: '부장/수석',
    regionGrade: 'overseas_a',
    currency: 'USD',
    dailyAllowance: 55,
    mealAllowance: 80,
    lodgingAllowance: 250,
    lodgingType: 'cap',
    prepAllowance: 100,
    notes: '해외 가등급 부장/수석 기준',
  },
  {
    id: 'pol-lead-oa',
    rank: '차장/책임',
    regionGrade: 'overseas_a',
    currency: 'USD',
    dailyAllowance: 45,
    mealAllowance: 70,
    lodgingAllowance: 220,
    lodgingType: 'cap',
    prepAllowance: 100,
    notes: '해외 가등급 차장/책임 기준',
  },
  {
    id: 'pol-staff-oa',
    rank: '과장/선임',
    regionGrade: 'overseas_a',
    currency: 'USD',
    dailyAllowance: 40,
    mealAllowance: 60,
    lodgingAllowance: 200,
    lodgingType: 'cap',
    prepAllowance: 80,
    notes: '해외 가등급 과장/선임 기준',
  },
  {
    id: 'pol-jr-oa',
    rank: '대리/사원',
    regionGrade: 'overseas_a',
    currency: 'USD',
    dailyAllowance: 35,
    mealAllowance: 55,
    lodgingAllowance: 180,
    lodgingType: 'cap',
    prepAllowance: 80,
    notes: '해외 가등급 대리/사원 기준',
  },
  {
    id: 'pol-lead-ob',
    rank: '차장/책임',
    regionGrade: 'overseas_b',
    currency: 'USD',
    dailyAllowance: 40,
    mealAllowance: 60,
    lodgingAllowance: 180,
    lodgingType: 'cap',
    prepAllowance: 80,
    notes: '해외 나등급 차장/책임 기준',
  },
  {
    id: 'pol-staff-ob',
    rank: '과장/선임',
    regionGrade: 'overseas_b',
    currency: 'USD',
    dailyAllowance: 35,
    mealAllowance: 50,
    lodgingAllowance: 160,
    lodgingType: 'cap',
    prepAllowance: 60,
    notes: '해외 나등급 과장/선임 기준',
  },
];
