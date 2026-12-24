import {
  ErpExpenseGroup,
  ErpSettlementMeta,
  ExpenseCategory,
  ExpenseItem,
  TripBundle,
} from '../types/trip';
import { calcTripDaysNights } from './format';

export const ERP_EXPENSE_GROUPS: ErpExpenseGroup[] = ['교통비', '식음료대', '숙박비', '기타'];

export const ERP_NO_CORP_CARD_LABEL = '법인카드 미사용';

/**
 * ERP(출장경비정산서_hiair) 전체 49개 헤더 컬럼 (정확한 순서 유지)
 */
export const ERP_MASTER_COLUMNS: string[] = [
  '선택',
  '출장명령서No',
  '전표번호',
  '전표내부코드',
  '작성일',
  '작성자명',
  '작성부서명',
  '출장자명',
  '출장부서명',
  '출장구분명',
  '상세정보명',
  '출장지',
  '출장업체',
  '국내외구분',
  '통화',
  '환율',
  '총금액',
  '총원화금액',
  '계정과목명',
  '부가세계정명',
  '상대계정명',
  '활동센터명',
  '식사제공',
  '숙박제공',
  '차량제공',
  '목적',
  '내용및일정',
  '출장인원',
  '내부코드',
  '상세정보',
  '작성부서',
  '출장자',
  '작성자',
  '국내외구분코드',
  '통화명',
  '출장구분',
  '출장부서',
  '활동센터',
  '상대계정',
  '출장기간(From)',
  '출장기간(To)',
  '박',
  '일',
  '계정과목',
  '부가세계정',
  '관리항목',
  '지급요청일',
  '첨부파일여부',
  '프로젝트번호',
];

const CURRENCY_NAME_MAP: Record<string, string> = {
  KRW: '대한민국 원',
  USD: '미국 달러',
  CNY: '중국 위안',
  NOK: '노르웨이 크로네',
  EUR: '유로',
  JPY: '일본 엔',
  GBP: '영국 파운드',
  SGD: '싱가포르 달러',
};

export function getCurrencyDisplayName(code: string): string {
  const upper = (code || 'KRW').toUpperCase();
  return CURRENCY_NAME_MAP[upper] || upper;
}

/**
 * TripFlow 경비 분류(6종) -> ERP 출장비구분(4종: 교통비/식음료대/숙박비/기타) 매핑
 */
export function mapCategoryToErpGroup(category: ExpenseCategory): ErpExpenseGroup {
  switch (category) {
    case 'transport':
      return '교통비';
    case 'meal':
      return '식음료대';
    case 'lodging':
      return '숙박비';
    case 'entertainment':
    case 'telecom':
    case 'other':
    default:
      return '기타';
  }
}

export interface ErpDetailRow {
  rowKey: string;
  sourceType: 'expense' | 'allowance';
  expenseId?: string;
  useDate: string; // 사용일자
  amountKrw: number; // 금액 (원화)
  amountOriginal: number; // 원래 통화 금액
  currency: string;
  cardNumber: string; // 카드번호 (개인결제는 '법인카드 미사용')
  remark: string; // 비고
  group: ErpExpenseGroup; // 출장비구분
  settlementType: 'corporate_card' | 'personal_card' | 'personal_cash' | 'allowance';
}

export interface ErpSummaryRow {
  group: ErpExpenseGroup;
  amount: number; // 금액 (표시 통화 기준 또는 원화)
  amountKrw: number; // 원화금액
  calcNote: string; // 계산내역
  providedText: string; // 제공항목명
  count: number;
}

export function buildDefaultRemarkForExpense(ex: ExpenseItem, bundle: TripBundle): string {
  const member = bundle.members.find((m) => m.id === ex.tripMemberId);
  const memberTag = member ? `${member.nameKr}${member.rank || ''}` : '';
  const parts = [ex.merchant?.trim(), ex.purpose?.trim()].filter(Boolean);
  const base = parts.join('_') || '출장경비';
  if (memberTag && !base.includes(member?.nameKr || '')) {
    return `${base}_${memberTag}`;
  }
  return base;
}

/**
 * TripBundle과 저장된 ErpSettlementMeta를 결합해 ERP 기본값을 완성
 */
export function resolveErpHeaderValues(bundle: TripBundle): Required<
  Pick<
    ErpSettlementMeta,
    | 'applicationNo'
    | 'orderNo'
    | 'tripTypeCode'
    | 'tripTypeName'
    | 'detailInfoCode'
    | 'detailInfoName'
    | 'authorCode'
    | 'authorName'
    | 'authorDeptCode'
    | 'authorDeptName'
    | 'travelerCode'
    | 'travelerName'
    | 'travelerDeptCode'
    | 'travelerDeptName'
    | 'activityCenterCode'
    | 'activityCenterName'
    | 'destination'
    | 'projectNo'
    | 'visitCompanyCode'
    | 'visitCompany'
    | 'purpose'
    | 'contentAndSchedule'
    | 'useCorpCard'
    | 'mealProvided'
    | 'lodgingProvided'
    | 'vehicleProvided'
    | 'draftDate'
    | 'slipNo'
    | 'slipInternalCode'
    | 'internalCode'
    | 'domesticOverseasCode'
    | 'domesticOverseas'
    | 'currencyCode'
    | 'currencyName'
    | 'exchangeRate'
    | 'accountCode'
    | 'accountName'
    | 'vatAccountCode'
    | 'vatAccountName'
    | 'contraAccountCode'
    | 'contraAccountName'
    | 'managementItem'
    | 'paymentRequestDate'
    | 'hasAttachment'
    | 'includeAllowanceInEtc'
  >
> {
  const erp = bundle.trip.settlementMeta?.erp || {};
  const leader = bundle.members.find((m) => m.role === 'leader') || bundle.members[0];
  const isDomestic = bundle.trip.regionGrade === 'domestic';
  const hasCorpExp = bundle.expenses.some((e) => e.settlementType === 'corporate_card');
  const hasAnyAttachment =
    bundle.files.length > 0 || bundle.expenses.some((e) => Boolean(e.receiptFileId));

  const autoTravelers = bundle.members
    .map((m) => `${m.nameKr}${m.rank ? ` ${m.rank}` : ''}`)
    .join(', ');

  const autoScheduleText =
    bundle.schedules.length > 0
      ? bundle.schedules
          .slice(0, 8)
          .map((s) => `${s.date} ${s.startTime || ''} ${s.title}`.trim())
          .join(' / ')
      : bundle.report.summary || '';

  const defaultCurrency = erp.currencyCode ?? 'KRW';
  const defaultRate =
    erp.exchangeRate !== undefined
      ? erp.exchangeRate
      : defaultCurrency === 'KRW'
        ? 1
        : bundle.trip.defaultExchangeRate || 1;

  const autoDetailInfo =
    bundle.trip.regionGrade === 'overseas_a'
      ? '해외 특별지역'
      : bundle.trip.regionGrade === 'overseas_b'
        ? '해외 일반지역'
        : bundle.trip.regionGrade === 'overseas_c'
          ? '해외 기타지역'
          : '국내 출장';

  return {
    applicationNo: erp.applicationNo ?? bundle.application.documentNo ?? '',
    orderNo: erp.orderNo ?? '',
    tripTypeCode: erp.tripTypeCode ?? '',
    tripTypeName: erp.tripTypeName ?? (isDomestic ? '국내출장' : '해외출장'),
    detailInfoCode: erp.detailInfoCode ?? '',
    detailInfoName: erp.detailInfoName ?? autoDetailInfo,
    authorCode: erp.authorCode ?? '',
    authorName: erp.authorName ?? bundle.application.applicantName ?? leader?.nameKr ?? '',
    authorDeptCode: erp.authorDeptCode ?? '',
    authorDeptName: erp.authorDeptName ?? bundle.application.applicantDept ?? leader?.department ?? '',
    travelerCode: erp.travelerCode ?? '',
    travelerName: erp.travelerName ?? autoTravelers,
    travelerDeptCode: erp.travelerDeptCode ?? '',
    travelerDeptName: erp.travelerDeptName ?? leader?.department ?? bundle.application.applicantDept ?? '',
    activityCenterCode: erp.activityCenterCode ?? '',
    activityCenterName: erp.activityCenterName ?? '',
    destination:
      erp.destination ??
      [bundle.trip.destinationCountry, bundle.trip.destinationCity].filter(Boolean).join(' '),
    projectNo: erp.projectNo ?? '',
    visitCompanyCode: erp.visitCompanyCode ?? '',
    visitCompany: erp.visitCompany ?? bundle.trip.organization ?? '',
    purpose: erp.purpose ?? bundle.application.purposeDetail ?? bundle.trip.purpose ?? '',
    contentAndSchedule: erp.contentAndSchedule ?? autoScheduleText,
    useCorpCard: erp.useCorpCard !== undefined ? erp.useCorpCard : hasCorpExp,
    mealProvided: Boolean(erp.mealProvided),
    lodgingProvided: Boolean(erp.lodgingProvided),
    vehicleProvided: Boolean(erp.vehicleProvided),
    draftDate: erp.draftDate ?? new Date().toISOString().slice(0, 10),
    slipNo: erp.slipNo ?? '',
    slipInternalCode: erp.slipInternalCode ?? '',
    internalCode: erp.internalCode ?? '',
    domesticOverseasCode: erp.domesticOverseasCode ?? (isDomestic ? '1' : '2'),
    domesticOverseas: erp.domesticOverseas ?? (isDomestic ? '국내' : '해외'),
    currencyCode: defaultCurrency,
    currencyName: erp.currencyName ?? getCurrencyDisplayName(defaultCurrency),
    exchangeRate: defaultRate,
    accountCode: erp.accountCode ?? '',
    accountName: erp.accountName ?? '',
    vatAccountCode: erp.vatAccountCode ?? '',
    vatAccountName: erp.vatAccountName ?? '',
    contraAccountCode: erp.contraAccountCode ?? '',
    contraAccountName: erp.contraAccountName ?? '',
    managementItem: erp.managementItem ?? '',
    paymentRequestDate: erp.paymentRequestDate ?? bundle.trip.paymentDate ?? '',
    hasAttachment: erp.hasAttachment !== undefined ? erp.hasAttachment : hasAnyAttachment,
    includeAllowanceInEtc: Boolean(erp.includeAllowanceInEtc),
  };
}

/**
 * ERP 하단 우측 '출장비 세부내역' 행 생성
 */
export function buildErpDetailRows(bundle: TripBundle): ErpDetailRow[] {
  const erp = bundle.trip.settlementMeta?.erp || {};
  const remarkMap = erp.expenseRemarkOverrides || {};
  const groupMap = erp.expenseGroupOverrides || {};

  const sortedExpenses = [...bundle.expenses]
    .filter((ex) => ex.settlementType !== 'company_direct')
    .sort((a, b) => a.date.localeCompare(b.date));

  const expenseRows: ErpDetailRow[] = sortedExpenses.map((ex) => {
    const group: ErpExpenseGroup = groupMap[ex.id] || mapCategoryToErpGroup(ex.category);
    const cardNumber =
      ex.settlementType === 'corporate_card'
        ? ex.cardLabel?.trim() || '(법인카드번호 미입력)'
        : ERP_NO_CORP_CARD_LABEL;
    const remark =
      remarkMap[ex.id] !== undefined ? remarkMap[ex.id] : buildDefaultRemarkForExpense(ex, bundle);

    return {
      rowKey: `exp-${ex.id}`,
      sourceType: 'expense',
      expenseId: ex.id,
      useDate: ex.date || bundle.trip.startDate,
      amountKrw: ex.amountKrw,
      amountOriginal: ex.amountOriginal,
      currency: ex.currency || 'KRW',
      cardNumber,
      remark,
      group,
      settlementType: ex.settlementType as 'corporate_card' | 'personal_card' | 'personal_cash',
    };
  });

  if (erp.includeAllowanceInEtc) {
    for (const a of bundle.allowances) {
      if (a.totalKrw <= 0) continue;
      const m = bundle.members.find((x) => x.id === a.tripMemberId);
      const memberTag = m ? `${m.nameKr}${m.rank || ''}` : a.rank;
      expenseRows.push({
        rowKey: `allow-${a.id}`,
        sourceType: 'allowance',
        useDate: bundle.trip.endDate || bundle.trip.startDate,
        amountKrw: a.totalKrw,
        amountOriginal: a.dailyUnit * a.daysCount,
        currency: a.currency || 'KRW',
        cardNumber: ERP_NO_CORP_CARD_LABEL,
        remark: `제수당(${a.daysCount}일)_${memberTag}`,
        group: '기타',
        settlementType: 'allowance',
      });
    }
  }

  return expenseRows;
}

/**
 * ERP 하단 좌측 '출장비' 4구분 요약 행 생성 (교통비 / 식음료대 / 숙박비 / 기타)
 */
export function buildErpSummaryRows(
  bundle: TripBundle,
  detailRows: ErpDetailRow[],
  header: ReturnType<typeof resolveErpHeaderValues>
): ErpSummaryRow[] {
  const erp = bundle.trip.settlementMeta?.erp || {};
  const rate = header.exchangeRate > 0 ? header.exchangeRate : 1;

  return ERP_EXPENSE_GROUPS.map((group) => {
    const matched = detailRows.filter((r) => r.group === group);
    const amountKrw = matched.reduce((s, r) => s + r.amountKrw, 0);
    const amount =
      header.currencyCode === 'KRW' ? amountKrw : Math.round((amountKrw / rate) * 100) / 100;

    let defaultProvided = '';
    if (group === '교통비' && header.vehicleProvided) defaultProvided = '차량제공';
    if (group === '식음료대' && header.mealProvided) defaultProvided = '식사제공';
    if (group === '숙박비' && header.lodgingProvided) defaultProvided = '숙박제공';

    const providedText =
      erp.categoryProvidedText?.[group] !== undefined
        ? erp.categoryProvidedText[group] || ''
        : defaultProvided;

    const calcNote = erp.categoryCalcNotes?.[group] ?? '';

    return {
      group,
      amount,
      amountKrw,
      calcNote,
      providedText,
      count: matched.length,
    };
  });
}

function escapeCsvCell(val: string | number | boolean): string {
  const str = String(val ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * ERP 전체 49개 컬럼 행 데이터 생성
 */
export function buildErpMasterRowValues(
  bundle: TripBundle,
  header: ReturnType<typeof resolveErpHeaderValues>,
  summaryRows: ErpSummaryRow[]
): (string | number)[] {
  const { days, nights } = calcTripDaysNights(bundle.trip.startDate, bundle.trip.endDate);
  const totalKrw = summaryRows.reduce((s, r) => s + r.amountKrw, 0);
  const totalAmt = summaryRows.reduce((s, r) => s + r.amount, 0);

  return [
    '', // 선택
    header.orderNo, // 출장명령서No
    header.slipNo, // 전표번호
    header.slipInternalCode, // 전표내부코드
    header.draftDate, // 작성일
    header.authorName, // 작성자명
    header.authorDeptName, // 작성부서명
    header.travelerName, // 출장자명
    header.travelerDeptName, // 출장부서명
    header.tripTypeName, // 출장구분명
    header.detailInfoName, // 상세정보명
    header.destination, // 출장지
    header.visitCompany, // 출장업체
    header.domesticOverseas, // 국내외구분
    header.currencyCode, // 통화
    header.exchangeRate, // 환율
    totalAmt, // 총금액
    totalKrw, // 총원화금액
    header.accountName, // 계정과목명
    header.vatAccountName, // 부가세계정명
    header.contraAccountName, // 상대계정명
    header.activityCenterName, // 활동센터명
    header.mealProvided ? 'Y' : 'N', // 식사제공
    header.lodgingProvided ? 'Y' : 'N', // 숙박제공
    header.vehicleProvided ? 'Y' : 'N', // 차량제공
    header.purpose, // 목적
    header.contentAndSchedule, // 내용및일정
    bundle.members.length, // 출장인원
    header.internalCode, // 내부코드
    header.detailInfoCode, // 상세정보
    header.authorDeptCode, // 작성부서
    header.travelerCode, // 출장자
    header.authorCode, // 작성자
    header.domesticOverseasCode, // 국내외구분코드
    header.currencyName, // 통화명
    header.tripTypeCode, // 출장구분
    header.travelerDeptCode, // 출장부서
    header.activityCenterCode, // 활동센터
    header.contraAccountCode, // 상대계정
    bundle.trip.startDate, // 출장기간(From)
    bundle.trip.endDate, // 출장기간(To)
    nights, // 박
    days, // 일
    header.accountCode, // 계정과목
    header.vatAccountCode, // 부가세계정
    header.managementItem, // 관리항목
    header.paymentRequestDate, // 지급요청일
    header.hasAttachment ? 'Y' : 'N', // 첨부파일여부
    header.projectNo, // 프로젝트번호
  ];
}

export function buildErpMasterCsv(
  bundle: TripBundle,
  header: ReturnType<typeof resolveErpHeaderValues>,
  summaryRows: ErpSummaryRow[]
): string {
  const row = buildErpMasterRowValues(bundle, header, summaryRows);
  return [
    ERP_MASTER_COLUMNS.map(escapeCsvCell).join(','),
    row.map(escapeCsvCell).join(','),
  ].join('\r\n');
}

export function buildErpDetailsTsv(detailRows: ErpDetailRow[], includeHeader = false): string {
  const lines: string[] = [];
  if (includeHeader) {
    lines.push(['사용일자', '금액', '카드번호', '비고', '출장비구분'].join('\t'));
  }
  for (const r of detailRows) {
    lines.push(
      [
        r.useDate,
        r.amountKrw,
        r.cardNumber,
        r.remark.replace(/[\t\r\n]+/g, ' '),
        r.group,
      ].join('\t')
    );
  }
  return lines.join('\n');
}

export function buildErpDetailsCsv(detailRows: ErpDetailRow[]): string {
  const headers = ['사용일자', '금액', '카드번호', '비고', '출장비구분'];
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...detailRows.map((r) =>
      [r.useDate, r.amountKrw, r.cardNumber, r.remark, r.group].map(escapeCsvCell).join(',')
    ),
  ];
  return lines.join('\r\n');
}

export function buildErpSummaryTsv(summaryRows: ErpSummaryRow[], includeHeader = false): string {
  const lines: string[] = [];
  if (includeHeader) {
    lines.push(['출장비구분명', '금액', '원화금액', '계산내역', '제공항목명'].join('\t'));
  }
  for (const r of summaryRows) {
    lines.push(
      [
        r.group,
        r.amount,
        r.amountKrw,
        r.calcNote.replace(/[\t\r\n]+/g, ' '),
        r.providedText.replace(/[\t\r\n]+/g, ' '),
      ].join('\t')
    );
  }
  return lines.join('\n');
}

export function downloadUtf8Csv(filename: string, csvContent: string): void {
  const bom = '\uFEFF';
  const blob = new Blob([bom + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
