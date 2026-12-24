import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  Car,
  CheckCircle2,
  Coins,
  CreditCard,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  AllowancePolicy,
  EXPENSE_CATEGORY_LABELS,
  ExpenseCategory,
  ExpenseItem,
  MemberDistributionStatus,
  REGION_GRADE_LABELS,
  SETTLEMENT_TYPE_LABELS,
  SettlementStatus,
  SettlementType,
  TripAllowanceItem,
  TripBundle,
  TripSettlementMeta,
} from '../../types/trip';
import { parseReceiptWithAi } from '../../services/ai/aiParseService';
import { getFileBlob, saveFileBlob } from '../../services/storage/localDb';
import {
  DEFAULT_USD_RATE_KRW,
  buildAutoAllowanceForMember,
  computeAllowanceTotalKrw,
  findMatchingPolicy,
} from '../../utils/allowanceCalc';
import { fetchFreeExchangeRateToKrw } from '../../utils/exchangeRate';
import { calcTripDaysNights, formatBytes, formatCurrency, formatKrw, uid } from '../../utils/format';
import { compressImageFile } from '../../utils/imageCompress';
import { getSavedMileageRateKrw } from '../settings/PoliciesAndDirectoryView';
import { ErpSettlementForm } from './ErpSettlementForm';

export type ExpenseSubTab = 'all' | 'corp' | 'personal' | 'allowances' | 'consolidated' | 'erp' | 'print';

interface Props {
  bundle: TripBundle;
  policies: AllowancePolicy[];
  forcedSub?: ExpenseSubTab;
  openFormSignal?: number;
  onChangeBundle: (next: TripBundle) => Promise<void>;
  onPreviewFile: (fileId: string) => void;
}

const SETTLEMENT_STATUS_LABELS: Record<SettlementStatus, string> = {
  draft: '작성중',
  submitted: '제출완료',
  settled: '정산완료',
};

export const ExpensesAndAllowanceTab: React.FC<Props> = ({
  bundle,
  policies,
  forcedSub,
  openFormSignal,
  onChangeBundle,
  onPreviewFile,
}) => {
  const [sub, setSub] = useState<ExpenseSubTab>(forcedSub || 'all');
  const [mobileFormOpen, setMobileFormOpen] = useState(false);

  useEffect(() => {
    if (forcedSub) setSub(forcedSub);
  }, [forcedSub]);

  useEffect(() => {
    if (openFormSignal && openFormSignal > 0) {
      setSub('all');
      setMobileFormOpen(true);
    }
  }, [openFormSignal]);
  const [memberFilter, setMemberFilter] = useState<string>('all');
  const [printMode, setPrintMode] = useState<'corp' | 'personal' | 'all' | 'receipts'>('all');
  const [gridCols, setGridCols] = useState<2 | 4 | 6>(4);
  const [receiptPageMode, setReceiptPageMode] = useState<'continuous' | 'by_date'>('by_date');
  const [receiptOnlyAttached, setReceiptOnlyAttached] = useState(false);
  const [rateMsg, setRateMsg] = useState('');
  const [aiParsingReceipt, setAiParsingReceipt] = useState(false);
  const [aiReceiptMsg, setAiReceiptMsg] = useState('');
  const [receiptUrls, setReceiptUrls] = useState<Record<string, string>>({});

  const isOverseasTrip = bundle.trip.regionGrade !== 'domestic';
  const localCurrency =
    isOverseasTrip && bundle.trip.defaultCurrency && bundle.trip.defaultCurrency !== 'KRW'
      ? bundle.trip.defaultCurrency
      : isOverseasTrip
        ? 'USD'
        : 'KRW';
  const localExchangeRate =
    localCurrency === 'KRW' ? 1 : bundle.trip.defaultExchangeRate > 1 ? bundle.trip.defaultExchangeRate : DEFAULT_USD_RATE_KRW;

  // 국내 자차 마일리지 계산기 (QHSEI-030 첨부 2)
  const [showMileageCalc, setShowMileageCalc] = useState(false);
  const [mileageDate, setMileageDate] = useState(bundle.trip.startDate);
  const [mileageRoute, setMileageRoute] = useState('');
  const [mileageKm, setMileageKm] = useState<number>(0);
  const [mileageRate, setMileageRate] = useState<number>(getSavedMileageRateKrw());
  const [mileageTollKrw, setMileageTollKrw] = useState<number>(0);

  // 신규/수정 경비 입력 폼
  const [editingExpId, setEditingExpId] = useState<string | null>(null);
  const [form, setForm] = useState({
    date: bundle.trip.startDate,
    settlementType: 'corporate_card' as SettlementType,
    tripMemberId: bundle.members[0]?.id || '',
    category: 'meal' as ExpenseCategory,
    merchant: '',
    currency: localCurrency,
    amountOriginal: 0,
    exchangeRate: localExchangeRate,
    krwManualOverride: false,
    manualAmountKrw: 0,
    cardLabel: '',
    approvalNo: '',
    attendees: '',
    purpose: '',
    settlementStatus: 'draft' as SettlementStatus,
    pendingFile: null as File | null,
  });

  // 증빙서류 출력 시 영수증 이미지 URL 로드
  useEffect(() => {
    if (sub !== 'print') return;
    let active = true;
    const urls: Record<string, string> = {};
    const loadAll = async () => {
      for (const exp of bundle.expenses) {
        if (!exp.receiptFileId) continue;
        const row = await getFileBlob(exp.receiptFileId);
        if (row && active && row.mimeType.startsWith('image/')) {
          urls[exp.receiptFileId] = URL.createObjectURL(row.blob);
        }
      }
      if (active) setReceiptUrls(urls);
    };
    void loadAll();
    return () => {
      active = false;
      Object.values(urls).forEach((u) => URL.revokeObjectURL(u));
    };
  }, [sub, bundle.expenses, bundle.trip.updatedAt]);

  const sortedAllExpenses = [...bundle.expenses].sort((a, b) => a.date.localeCompare(b.date));
  const corpExpenses = sortedAllExpenses.filter((e) => e.settlementType === 'corporate_card');
  const personalExpenses = sortedAllExpenses.filter(
    (e) => e.settlementType === 'personal_card' || e.settlementType === 'personal_cash'
  );
  const companyDirectExpenses = sortedAllExpenses.filter((e) => e.settlementType === 'company_direct');
  const settleableExpenses = sortedAllExpenses.filter((e) => e.settlementType !== 'company_direct');

  const formatCurrencyBreakdown = (items: ExpenseItem[]): string => {
    if (items.length === 0) return '';
    const map = new Map<string, number>();
    for (const ex of items) {
      const cur = ex.currency || 'KRW';
      const amt = cur === 'KRW' ? ex.amountKrw : ex.amountOriginal;
      map.set(cur, (map.get(cur) || 0) + amt);
    }
    return Array.from(map.entries())
      .map(([cur, amt]) => formatCurrency(amt, cur))
      .join(' + ');
  };

  const corpTotal = corpExpenses.reduce((s, e) => s + e.amountKrw, 0);
  const personalTotal = personalExpenses.reduce((s, e) => s + e.amountKrw, 0);
  const companyDirectTotal = companyDirectExpenses.reduce((s, e) => s + e.amountKrw, 0);
  const allowanceTotal = bundle.allowances.reduce((s, a) => s + a.totalKrw, 0);
  const grandTotal = corpTotal + personalTotal + allowanceTotal;
  const netCompanyPayout = Math.max(0, personalTotal + allowanceTotal - (bundle.trip.advancePaymentKrw || 0));

  const corpMissingReceipts = corpExpenses.filter((e) => e.receiptStatus === 'missing').length;
  const personalMissingReceipts = personalExpenses.filter((e) => e.receiptStatus === 'missing').length;

  // 대표자 일괄 정산·수령 후 배분 메타데이터
  const settlementMeta: TripSettlementMeta = bundle.trip.settlementMeta || {};
  const payoutMode: 'individual' | 'consolidated' = settlementMeta.payoutMode || 'individual';
  const defaultLeader = bundle.members.find((m) => m.role === 'leader') || bundle.members[0];
  const repMember =
    bundle.members.find((m) => m.id === settlementMeta.representativeMemberId) || defaultLeader || null;
  const repDisplayName =
    settlementMeta.representativeName ||
    (repMember ? `${repMember.nameKr}${repMember.rank ? ` ${repMember.rank}` : ''}` : '대표 수령인 미지정');

  const updateSettlementMeta = async (patch: Partial<TripSettlementMeta>) => {
    const nextMeta: TripSettlementMeta = {
      ...settlementMeta,
      ...patch,
    };
    await onChangeBundle({
      ...bundle,
      trip: {
        ...bundle.trip,
        settlementMeta: nextMeta,
      },
    });
  };

  const updateMemberDistribution = async (memberId: string, patch: Partial<MemberDistributionStatus>) => {
    const prevMap = settlementMeta.distributions || {};
    const prevRow = prevMap[memberId] || { distributed: false };
    await updateSettlementMeta({
      distributions: {
        ...prevMap,
        [memberId]: {
          ...prevRow,
          ...patch,
        },
      },
    });
  };

  // 법인카드별 소계
  const corpByCard = Object.entries(
    corpExpenses.reduce<Record<string, { count: number; totalKrw: number }>>((acc, ex) => {
      const key = ex.cardLabel?.trim() || '카드 미지정';
      if (!acc[key]) acc[key] = { count: 0, totalKrw: 0 };
      acc[key].count += 1;
      acc[key].totalKrw += ex.amountKrw;
      return acc;
    }, {})
  );

  // 경비 분류별 소계 (정산 대상만 집계 — 회사 직접결제 항공권 등 제외)
  const byCategory = (Object.keys(EXPENSE_CATEGORY_LABELS) as ExpenseCategory[])
    .map((cat) => {
      const rows = settleableExpenses.filter((e) => e.category === cat);
      return {
        category: cat,
        label: EXPENSE_CATEGORY_LABELS[cat],
        count: rows.length,
        corpKrw: rows.filter((r) => r.settlementType === 'corporate_card').reduce((s, r) => s + r.amountKrw, 0),
        personalKrw: rows
          .filter((r) => r.settlementType === 'personal_card' || r.settlementType === 'personal_cash')
          .reduce((s, r) => s + r.amountKrw, 0),
        totalKrw: rows.reduce((s, r) => s + r.amountKrw, 0),
      };
    })
    .filter((x) => x.count > 0);

  // 출장자별 지급액 및 대표 일괄배분 현황 산출
  // (제수당은 본인분만 계산 · 동행자는 개인카드·현금 실비만 대표가 일괄 정산·수령 후 배분)
  const perMemberPayouts = bundle.members.map((m) => {
    const isRep = repMember?.id === m.id;
    const pReal = personalExpenses.filter((e) => e.tripMemberId === m.id).reduce((s, e) => s + e.amountKrw, 0);
    const allow = bundle.allowances.filter((a) => a.tripMemberId === m.id).reduce((s, a) => s + a.totalKrw, 0);
    const dist = settlementMeta.distributions?.[m.id] || { distributed: false };
    const calculatedTotal = payoutMode === 'consolidated' && !isRep ? pReal : pReal + allow;
    const payoutAmount = dist.distributedAmountKrw !== undefined ? dist.distributedAmountKrw : calculatedTotal;
    return {
      member: m,
      isRep,
      personalRealKrw: pReal,
      allowanceKrw: allow,
      totalPayoutKrw: calculatedTotal,
      payoutAmountKrw: payoutAmount,
      distribution: dist,
    };
  });

  const unassignedPersonalKrw = personalExpenses
    .filter((e) => !e.tripMemberId || !bundle.members.some((m) => m.id === e.tripMemberId))
    .reduce((s, e) => s + e.amountKrw, 0);

  // 대표 배분 현황 집계 (동행자의 개인카드·현금 실비 기준)
  const companionPayouts = perMemberPayouts.filter((p) => !p.isRep);
  const companionTotalToDistribute = companionPayouts.reduce((s, p) => s + p.payoutAmountKrw, 0);
  const companionDistributedTotal = companionPayouts
    .filter((p) => p.distribution.distributed)
    .reduce((s, p) => s + p.payoutAmountKrw, 0);
  const companionPendingCount = companionPayouts.filter((p) => !p.distribution.distributed && p.payoutAmountKrw > 0).length;
  const companionRemainingKrw = Math.max(0, companionTotalToDistribute - companionDistributedTotal);

  // 숙박비 & 식비 한도 초과 여부 체크 (QHSEI-030 기준, 임원 한도 0 = 무제한 실비)
  const { days, nights } = calcTripDaysNights(bundle.trip.startDate, bundle.trip.endDate);
  const totalLodgingExpenseKrw = settleableExpenses
    .filter((e) => e.category === 'lodging')
    .reduce((s, e) => s + e.amountKrw, 0);
  const totalMealExpenseKrw = settleableExpenses
    .filter((e) => e.category === 'meal')
    .reduce((s, e) => s + e.amountKrw, 0);

  const hasUnlimitedExec = bundle.members.some((m) => {
    const pol = findMatchingPolicy(policies, m.rank, bundle.trip.regionGrade);
    return pol && pol.lodgingAllowance === 0 && pol.mealAllowance === 0;
  });

  const totalLodgingCapKrw = hasUnlimitedExec
    ? 0
    : bundle.members.reduce((sum, m) => {
        const pol = findMatchingPolicy(policies, m.rank, bundle.trip.regionGrade);
        if (!pol || pol.lodgingAllowance <= 0) return sum;
        const rate =
          pol.currency === 'KRW'
            ? 1
            : pol.currency === bundle.trip.defaultCurrency
              ? bundle.trip.defaultExchangeRate
              : DEFAULT_USD_RATE_KRW;
        return sum + pol.lodgingAllowance * Math.max(1, nights) * rate;
      }, 0);

  const totalMealCapKrw = hasUnlimitedExec
    ? 0
    : bundle.members.reduce((sum, m) => {
        const pol = findMatchingPolicy(policies, m.rank, bundle.trip.regionGrade);
        if (!pol || pol.mealAllowance <= 0 || pol.mealType === 'fixed') return sum;
        const rate =
          pol.currency === 'KRW'
            ? 1
            : pol.currency === bundle.trip.defaultCurrency
              ? bundle.trip.defaultExchangeRate
              : DEFAULT_USD_RATE_KRW;
        return sum + pol.mealAllowance * Math.max(1, days) * rate;
      }, 0);

  const lodgingCapExceeded = totalLodgingCapKrw > 0 && totalLodgingExpenseKrw > totalLodgingCapKrw;
  const mealCapExceeded = totalMealCapKrw > 0 && totalMealExpenseKrw > totalMealCapKrw;

  const handleFetchRate = async () => {
    setRateMsg('무료 환율 조회 중...');
    const res = await fetchFreeExchangeRateToKrw(form.currency);
    if (res) {
      setForm((prev) => ({ ...prev, exchangeRate: res.rate }));
      setRateMsg(`${form.currency} 기준 환율 ${res.rate}원 (${res.date}, ECB) 반영됨`);
    } else {
      setRateMsg('환율 조회 실패 — 수동으로 입력해 주세요.');
    }
  };

  const handleAiParseReceipt = async (targetFile?: File | null) => {
    const file = targetFile ?? form.pendingFile;
    if (!file) {
      setAiReceiptMsg('먼저 영수증 사진을 촬영하거나 파일을 선택해 주세요.');
      return;
    }
    setAiParsingReceipt(true);
    setAiReceiptMsg('✨ AI가 영수증 날짜·가맹점·통화·금액을 판독 중입니다...');
    try {
      const parsed = await parseReceiptWithAi({ file, trip: bundle.trip });
      const cur = (parsed.currency || localCurrency || 'KRW').toUpperCase();
      let rate = cur === 'KRW' ? 1 : cur === localCurrency ? localExchangeRate : form.exchangeRate || 1400;
      if (cur !== 'KRW') {
        const fetched = await fetchFreeExchangeRateToKrw(cur);
        if (fetched) rate = fetched.rate;
      }
      setForm((prev) => ({
        ...prev,
        pendingFile: file,
        date: parsed.date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : prev.date,
        merchant: parsed.merchant || prev.merchant,
        currency: cur,
        amountOriginal: typeof parsed.amountOriginal === 'number' && parsed.amountOriginal > 0 ? parsed.amountOriginal : prev.amountOriginal,
        exchangeRate: rate,
        category: parsed.category || prev.category,
        settlementType: parsed.settlementType || prev.settlementType,
        cardLabel: parsed.cardLabel || prev.cardLabel,
        purpose: parsed.purpose || prev.purpose,
      }));
      setAiReceiptMsg(
        `✅ AI 판독 완료! [${parsed.merchant || '가맹점'}] ${formatCurrency(parsed.amountOriginal || 0, cur)} · 내용 확인 후 [경비 등록]을 누르세요.`
      );
    } catch (err) {
      setAiReceiptMsg(`AI 판독 실패: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setAiParsingReceipt(false);
    }
  };

  const handleFetchAllowanceUsdRate = async () => {
    setRateMsg('USD 기준 환율 조회 중...');
    const res = await fetchFreeExchangeRateToKrw('USD');
    if (res) {
      const updated = bundle.allowances.map((a) => {
        if (a.currency !== 'USD') return a;
        const merged = { ...a, exchangeRate: res.rate };
        merged.totalKrw = computeAllowanceTotalKrw(merged);
        return merged;
      });
      await onChangeBundle({
        ...bundle,
        trip: {
          ...bundle.trip,
          settlementMeta: {
            ...settlementMeta,
            returnExchangeRateDate: res.date,
          },
        },
        allowances: updated,
      });
      setRateMsg(`USD 환율 ${res.rate}원 (${res.date}, ECB) 제수당 전체 반영 완료`);
    } else {
      setRateMsg('USD 환율 조회 실패 — 수동으로 입력해 주세요.');
    }
  };

  const handleAddMileageExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mileageKm <= 0 && mileageTollKrw <= 0) return;
    const distanceFee = Math.round(mileageKm * mileageRate);
    const total = distanceFee + Math.round(mileageTollKrw || 0);
    const item: ExpenseItem = {
      id: uid(),
      tripId: bundle.trip.id,
      date: mileageDate || bundle.trip.startDate,
      settlementType: 'personal_cash',
      tripMemberId: repMember?.id || bundle.members[0]?.id,
      category: 'transport',
      merchant: `자차 마일리지 (${mileageRoute.trim() || '국내 출장 운행'})`,
      currency: 'KRW',
      amountOriginal: total,
      exchangeRate: 1,
      amountKrw: total,
      purpose: `QHSEI-030 자차 마일리지: ${mileageKm}km × ${mileageRate.toLocaleString()}원 = ${distanceFee.toLocaleString()}원${
        mileageTollKrw > 0 ? ` + 통행료 ${mileageTollKrw.toLocaleString()}원` : ''
      }`,
      receiptStatus: mileageTollKrw > 0 ? 'missing' : 'not_required',
      settlementStatus: 'draft',
    };
    await onChangeBundle({
      ...bundle,
      expenses: [...bundle.expenses, item],
    });
    setMileageRoute('');
    setMileageKm(0);
    setMileageTollKrw(0);
    setShowMileageCalc(false);
  };

  const handleBulkApplyLocalRate = async () => {
    if (!isOverseasTrip || localCurrency === 'KRW') return;
    setRateMsg(`${localCurrency} 최신 환율 조회 중...`);
    const res = await fetchFreeExchangeRateToKrw(localCurrency);
    if (!res) {
      setRateMsg('환율 조회 실패 — 각 항목에서 환율을 직접 입력해 주세요.');
      return;
    }
    const nextExpenses = bundle.expenses.map((ex) => {
      if (ex.currency !== localCurrency || ex.krwManualOverride) return ex;
      return {
        ...ex,
        exchangeRate: res.rate,
        amountKrw: Math.round((ex.amountOriginal || 0) * res.rate),
      };
    });
    await onChangeBundle({
      ...bundle,
      trip: { ...bundle.trip, defaultExchangeRate: res.rate },
      expenses: nextExpenses,
    });
    setForm((prev) => (prev.currency === localCurrency ? { ...prev, exchangeRate: res.rate } : prev));
    setRateMsg(`${localCurrency} 환율 ${res.rate}원 (${res.date}, ECB)을 현지 영수증 추정액에 일괄 반영했습니다.`);
  };

  const resetForm = () => {
    setEditingExpId(null);
    setMobileFormOpen(false);
    setForm({
      date: bundle.trip.startDate,
      settlementType: 'corporate_card',
      tripMemberId: bundle.members[0]?.id || '',
      category: 'meal',
      merchant: '',
      currency: localCurrency,
      amountOriginal: 0,
      exchangeRate: localExchangeRate,
      krwManualOverride: false,
      manualAmountKrw: 0,
      cardLabel: '',
      approvalNo: '',
      attendees: '',
      purpose: '',
      settlementStatus: 'draft',
      pendingFile: null,
    });
  };

  const startEditExpense = (ex: ExpenseItem) => {
    setEditingExpId(ex.id);
    setMobileFormOpen(true);
    setForm({
      date: ex.date,
      settlementType: ex.settlementType,
      tripMemberId: ex.tripMemberId || '',
      category: ex.category,
      merchant: ex.merchant,
      currency: ex.currency,
      amountOriginal: ex.amountOriginal,
      exchangeRate: ex.exchangeRate,
      krwManualOverride: Boolean(ex.krwManualOverride),
      manualAmountKrw: ex.amountKrw,
      cardLabel: ex.cardLabel || '',
      approvalNo: ex.approvalNo || '',
      attendees: ex.attendees || '',
      purpose: ex.purpose,
      settlementStatus: ex.settlementStatus,
      pendingFile: null,
    });
  };

  const handleSubmitExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.merchant.trim()) return;

    const existing = editingExpId ? bundle.expenses.find((x) => x.id === editingExpId) : undefined;
    let receiptFileId = existing?.receiptFileId;
    let receiptFileName = existing?.receiptFileName;
    let nextFiles = [...bundle.files];

    if (form.pendingFile) {
      const processed = form.pendingFile.type.startsWith('image/')
        ? await compressImageFile(form.pendingFile)
        : { blob: form.pendingFile, mimeType: form.pendingFile.type };
      const meta = await saveFileBlob(bundle.trip.id, 'receipts', form.pendingFile.name, processed.blob);
      receiptFileId = meta.id;
      receiptFileName = `${form.pendingFile.name} (${formatBytes(meta.sizeBytes)})`;
      nextFiles = [...nextFiles, meta];
    }

    const computedKrw = form.krwManualOverride
      ? Math.round(form.manualAmountKrw || 0)
      : Math.round((form.amountOriginal || 0) * (form.exchangeRate || 1));

    const item: ExpenseItem = {
      id: editingExpId || uid(),
      tripId: bundle.trip.id,
      date: form.date,
      settlementType: form.settlementType,
      tripMemberId: form.tripMemberId || undefined,
      category: form.category,
      merchant: form.merchant.trim(),
      currency: form.currency,
      amountOriginal: form.amountOriginal,
      exchangeRate: form.exchangeRate,
      amountKrw: computedKrw,
      krwManualOverride: form.krwManualOverride,
      cardLabel: form.settlementType === 'corporate_card' ? form.cardLabel : undefined,
      approvalNo: form.settlementType === 'corporate_card' ? form.approvalNo : undefined,
      attendees: form.attendees,
      purpose: form.purpose,
      receiptStatus: receiptFileId
        ? 'attached'
        : form.settlementType === 'company_direct'
          ? 'not_required'
          : existing?.receiptStatus || 'missing',
      receiptFileId,
      receiptFileName,
      settlementStatus: form.settlementStatus,
    };

    await onChangeBundle({
      ...bundle,
      expenses: editingExpId
        ? bundle.expenses.map((x) => (x.id === editingExpId ? item : x))
        : [...bundle.expenses, item],
      files: nextFiles,
    });

    resetForm();
  };

  const handleAttachReceiptToRow = async (expenseId: string, file: File) => {
    const processed = file.type.startsWith('image/')
      ? await compressImageFile(file)
      : { blob: file, mimeType: file.type };
    const meta = await saveFileBlob(bundle.trip.id, 'receipts', file.name, processed.blob);
    await onChangeBundle({
      ...bundle,
      expenses: bundle.expenses.map((ex) =>
        ex.id === expenseId
          ? {
              ...ex,
              receiptStatus: 'attached',
              receiptFileId: meta.id,
              receiptFileName: `${file.name} (${formatBytes(meta.sizeBytes)})`,
            }
          : ex
      ),
      files: [...bundle.files, meta],
    });
  };

  const handleRecalcAllowances = async () => {
    // 제수당은 본인(대표 출장자) 1명분만 산정
    const targetMember = repMember || defaultLeader;
    if (!targetMember) return;
    const existing = bundle.allowances.find((a) => a.tripMemberId === targetMember.id);
    const rebuilt = [buildAutoAllowanceForMember(bundle.trip, targetMember, policies, existing)];
    await onChangeBundle({ ...bundle, allowances: rebuilt });
  };

  const handleDeleteAllowance = async (id: string) => {
    await onChangeBundle({
      ...bundle,
      allowances: bundle.allowances.filter((a) => a.id !== id),
    });
  };

  const handleUpdateAllowance = async (id: string, patch: Partial<TripAllowanceItem>) => {
    await onChangeBundle({
      ...bundle,
      allowances: bundle.allowances.map((a) => {
        if (a.id !== id) return a;
        const merged = { ...a, ...patch };
        merged.totalKrw = computeAllowanceTotalKrw(merged);
        return merged;
      }),
    });
  };

  const updateSettlementTracking = async (patch: Partial<TripBundle['trip']>) => {
    const nextTrip = { ...bundle.trip, ...patch };
    if (nextTrip.paymentCompleted && nextTrip.status !== 'archived') {
      nextTrip.status = 'paid_ready_archive';
    } else if (!nextTrip.paymentCompleted && (nextTrip.corpSubmitted || nextTrip.personalSubmitted)) {
      if (nextTrip.status === 'paid_ready_archive' || nextTrip.status === 'settling') {
        nextTrip.status = 'waiting_payment';
      }
    }
    await onChangeBundle({ ...bundle, trip: nextTrip });
  };

  const displayedExpenses = (sub === 'corp' ? corpExpenses : sub === 'personal' ? personalExpenses : sortedAllExpenses).filter(
    (e) => memberFilter === 'all' || e.tripMemberId === memberFilter
  );

  const memberName = (id?: string) => {
    if (!id) return '-';
    const m = bundle.members.find((x) => x.id === id);
    return m ? `${m.nameKr} (${m.rank})` : '-';
  };

  const previewKrw = form.krwManualOverride
    ? form.manualAmountKrw
    : Math.round((form.amountOriginal || 0) * (form.exchangeRate || 1));

  const corpCurrencySummary = formatCurrencyBreakdown(corpExpenses);
  const personalCurrencySummary = formatCurrencyBreakdown(personalExpenses);

  return (
    <div className="space-y-4">
      {/* 상단 요약 카드 5종 */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 no-print">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-[11px] text-slate-500 font-semibold flex items-center gap-1">
            <CreditCard className="w-3.5 h-3.5 text-slate-600" /> 법인카드 정산분
          </div>
          <div className="text-lg font-bold text-slate-900 mt-1">{formatKrw(corpTotal)}</div>
          {corpCurrencySummary && isOverseasTrip && (
            <div className="text-[10px] font-semibold text-blue-800 mt-0.5 truncate" title={corpCurrencySummary}>
              원통화: {corpCurrencySummary}
            </div>
          )}
          <div className="text-[11px] text-slate-500 mt-0.5">
            {corpExpenses.length}건 ·{' '}
            <span className={corpMissingReceipts > 0 ? 'text-amber-700 font-semibold' : 'text-emerald-700'}>
              미첨부 {corpMissingReceipts}건
            </span>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-blue-200 p-3.5">
          <div className="text-[11px] text-blue-700 font-semibold flex items-center gap-1">
            <Wallet className="w-3.5 h-3.5" /> 개인카드·현금 실비
          </div>
          <div className="text-lg font-bold text-blue-900 mt-1">{formatKrw(personalTotal)}</div>
          {personalCurrencySummary && isOverseasTrip && (
            <div className="text-[10px] font-semibold text-blue-700 mt-0.5 truncate" title={personalCurrencySummary}>
              원통화: {personalCurrencySummary}
            </div>
          )}
          <div className="text-[11px] text-slate-500 mt-0.5">
            {personalExpenses.length}건 ·{' '}
            <span className={personalMissingReceipts > 0 ? 'text-amber-700 font-semibold' : 'text-emerald-700'}>
              미첨부 {personalMissingReceipts}건
            </span>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-indigo-200 p-3.5">
          <div className="text-[11px] text-indigo-700 font-semibold flex items-center gap-1">
            <Coins className="w-3.5 h-3.5" /> 본인 제수당
          </div>
          <div className="text-lg font-bold text-indigo-900 mt-1">{formatKrw(allowanceTotal)}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {bundle.allowances.length === 1 ? '본인분 산정됨' : `${bundle.allowances.length}명 산정됨`}
          </div>
        </div>
        <div className="bg-emerald-50 rounded-xl border border-emerald-200 p-3.5">
          <div className="text-[11px] text-emerald-800 font-bold">
            {payoutMode === 'consolidated' ? `대표 일괄 수령 (${repDisplayName})` : '회사 지급 예정 (실비+제수당)'}
          </div>
          <div className="text-lg font-extrabold text-emerald-900 mt-1">{formatKrw(netCompanyPayout)}</div>
          <div className="text-[11px] text-emerald-700 mt-0.5">
            {payoutMode === 'consolidated'
              ? companionPendingCount > 0
                ? `동행자 개인실비 미배분 ${companionPendingCount}명 (${formatKrw(companionRemainingKrw)})`
                : companionTotalToDistribute > 0
                  ? '동행자 개인실비 배분 완료'
                  : '개인실비 일괄정산 + 본인 제수당'
              : bundle.trip.advancePaymentKrw > 0
                ? `가지급금 ${formatKrw(bundle.trip.advancePaymentKrw)} 차감`
                : '개인 환급 + 제수당 합계'}
          </div>
        </div>
        <div className="col-span-2 lg:col-span-1 bg-slate-900 text-white rounded-xl p-3.5">
          <div className="text-[11px] text-slate-300 font-semibold">출장 정산 총 경비</div>
          <div className="text-lg font-extrabold mt-1">{formatKrw(grandTotal)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">법인 + 개인실비 + 제수당</div>
          {companyDirectTotal > 0 && (
            <div className="text-[10px] text-purple-300 mt-0.5">
              회사 직접결제(제외): {formatKrw(companyDirectTotal)}
            </div>
          )}
        </div>
      </div>

      {/* 숙박비 · 식비 한도 초과 경고 (QHSEI-030 기준) */}
      {lodgingCapExceeded && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-2.5 flex items-center gap-2 text-xs text-amber-900 no-print">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
          <span>
            숙박비 실비 합계(<strong>{formatKrw(totalLodgingExpenseKrw)}</strong>)가 QHSEI-030 직급·지역별 상한액 추정치(
            <strong>{formatKrw(totalLodgingCapKrw)}</strong>)를 초과했습니다. (식사 포함 숙박 시 숙박+식비 합산 한도 적용 가능 · 사유서 기재)
          </span>
        </div>
      )}
      {mealCapExceeded && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-2.5 flex items-center gap-2 text-xs text-amber-900 no-print">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
          <span>
            식비 실비 합계(<strong>{formatKrw(totalMealExpenseKrw)}</strong>)가 QHSEI-030 1일 3식 기준 상한액 추정치(
            <strong>{formatKrw(totalMealCapKrw)}</strong>)를 초과했습니다.
          </span>
        </div>
      )}

      {/* 정산 및 회사 지급 완료 추적 바 */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs no-print">
        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={bundle.trip.corpSubmitted}
              onChange={(e) => void updateSettlementTracking({ corpSubmitted: e.target.checked })}
              className="w-4 h-4 accent-blue-700"
            />
            법인카드 증빙 제출 완료
          </label>
          <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={bundle.trip.personalSubmitted}
              onChange={(e) => void updateSettlementTracking({ personalSubmitted: e.target.checked })}
              className="w-4 h-4 accent-blue-700"
            />
            개인 실비·제수당 청구 완료
          </label>
          <label className="inline-flex items-center gap-1.5 font-bold text-emerald-800 cursor-pointer">
            <input
              type="checkbox"
              checked={bundle.trip.paymentCompleted}
              onChange={(e) =>
                void updateSettlementTracking({
                  paymentCompleted: e.target.checked,
                  paymentDate: e.target.checked ? bundle.trip.paymentDate || new Date().toISOString().slice(0, 10) : '',
                  paymentAmountKrw: e.target.checked ? bundle.trip.paymentAmountKrw || netCompanyPayout : 0,
                })
              }
              className="w-4 h-4 accent-emerald-700"
            />
            회사 지급(입금) 완료 → PC 이관 가능
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-slate-500">가지급금 차감:</span>
          <input
            type="number"
            value={bundle.trip.advancePaymentKrw}
            onChange={(e) => void updateSettlementTracking({ advancePaymentKrw: Number(e.target.value) || 0 })}
            className="w-24 px-2 py-1 border border-slate-300 rounded text-right"
          />
          {bundle.trip.paymentCompleted && (
            <>
              <span className="text-slate-500 ml-1">지급일:</span>
              <input
                type="date"
                value={bundle.trip.paymentDate}
                onChange={(e) => void updateSettlementTracking({ paymentDate: e.target.value })}
                className="px-2 py-1 border border-emerald-300 rounded bg-emerald-50"
              />
            </>
          )}
        </div>
      </div>

      {/* 서브 탭 + 지출자 필터 (모바일 1줄 가로 스크롤) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 no-print">
        <div className="flex flex-nowrap sm:flex-wrap gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 pb-0.5">
          {[
            {
              id: 'all',
              label:
                companyDirectExpenses.length > 0
                  ? `전체 (${settleableExpenses.length}·제외${companyDirectExpenses.length})`
                  : `전체 실비 (${settleableExpenses.length})`,
            },
            { id: 'corp', label: `법인카드 (${corpExpenses.length})` },
            { id: 'personal', label: `개인환급 (${personalExpenses.length})` },
            { id: 'allowances', label: `제수당 (${bundle.allowances.length}명)` },
            {
              id: 'consolidated',
              label:
                payoutMode === 'consolidated'
                  ? `일괄배분 (${bundle.members.length}명)`
                  : `일괄배분`,
            },
            { id: 'erp', label: 'ERP (hiair)' },
            { id: 'print', label: 'A4 출력 (AD-023)' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setSub(t.id as typeof sub)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                sub === t.id
                  ? t.id === 'print'
                    ? 'bg-slate-900 text-white'
                    : t.id === 'consolidated'
                      ? 'bg-emerald-700 text-white'
                      : t.id === 'erp'
                        ? 'bg-indigo-700 text-white'
                        : 'bg-blue-700 text-white'
                  : t.id === 'consolidated' && payoutMode === 'consolidated'
                    ? 'bg-emerald-50 border border-emerald-300 text-emerald-900 hover:bg-emerald-100'
                    : t.id === 'erp'
                      ? 'bg-indigo-50 border border-indigo-200 text-indigo-900 hover:bg-indigo-100'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {(sub === 'all' || sub === 'corp' || sub === 'personal') && bundle.members.length > 0 && (
          <select
            value={memberFilter}
            onChange={(e) => setMemberFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white self-start sm:self-auto"
          >
            <option value="all">전체 지출자</option>
            {bundle.members.map((m) => (
              <option key={m.id} value={m.id}>
                지출자: {m.nameKr} ({m.rank})
              </option>
            ))}
          </select>
        )}
      </div>

      {/* 1~3. 실비 영수증 등록/수정 및 목록 + 소계 표 */}
      {(sub === 'all' || sub === 'corp' || sub === 'personal') && (
        <div className="space-y-3 sm:space-y-4 no-print">
          {/* 모바일 전용 원탭 영수증 촬영 · 경비 입력 펼치기 버튼 */}
          {!mobileFormOpen && !editingExpId && (
            <button
              type="button"
              onClick={() => setMobileFormOpen(true)}
              className="sm:hidden w-full py-3 px-4 rounded-xl bg-indigo-700 text-white text-xs font-extrabold shadow-sm flex items-center justify-center gap-2 active:scale-[0.99] transition"
            >
              <Camera className="w-4 h-4" />
              영수증 촬영 · 새 경비 등록하기
            </button>
          )}

          {/* 국내 자차 마일리지 계산기 (QHSEI-030 첨부 2) */}
          {showMileageCalc && (
            <form
              onSubmit={handleAddMileageExpense}
              className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 space-y-3 text-xs"
            >
              <div className="flex items-center justify-between">
                <div className="font-bold text-amber-950 flex items-center gap-1.5">
                  <Car className="w-4 h-4 text-amber-700" />
                  국내 자차 마일리지 교통비 자동 계산 (QHSEI-030 첨부 2)
                </div>
                <button
                  type="button"
                  onClick={() => setShowMileageCalc(false)}
                  className="text-slate-500 hover:text-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                <input
                  type="date"
                  value={mileageDate}
                  onChange={(e) => setMileageDate(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
                <input
                  placeholder="운행 구간 (예: 김해 본사 ↔ 창원)"
                  value={mileageRoute}
                  onChange={(e) => setMileageRoute(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
                <input
                  type="number"
                  placeholder="운행거리 (km)"
                  value={mileageKm || ''}
                  onChange={(e) => setMileageKm(Number(e.target.value) || 0)}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
                <input
                  type="number"
                  placeholder="km당 단가 (원)"
                  value={mileageRate}
                  onChange={(e) => setMileageRate(Number(e.target.value) || 0)}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
                <input
                  type="number"
                  placeholder="통행료 실비 (원)"
                  value={mileageTollKrw || ''}
                  onChange={(e) => setMileageTollKrw(Number(e.target.value) || 0)}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-amber-900">
                  계산 금액:{' '}
                  <strong>
                    {formatKrw(Math.round(mileageKm * mileageRate) + Math.round(mileageTollKrw || 0))}
                  </strong>{' '}
                  ({mileageKm}km × {mileageRate.toLocaleString()}원 + 통행료 {(mileageTollKrw || 0).toLocaleString()}원)
                </div>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-amber-700 text-white font-bold hover:bg-amber-800"
                >
                  개인 교통비로 등록
                </button>
              </div>
            </form>
          )}

          <form
            onSubmit={handleSubmitExpense}
            className={`bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4 space-y-3 text-xs ${
              mobileFormOpen || editingExpId ? 'block' : 'hidden sm:block'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  {editingExpId ? '경비·영수증 항목 수정 중' : '영수증 촬영 · 경비 등록 (자동 압축)'}
                </h3>
                {editingExpId ? (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 text-slate-600"
                  >
                    <X className="w-3 h-3" /> 수정 취소
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setMobileFormOpen(false)}
                    className="sm:hidden inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 text-slate-600"
                  >
                    <X className="w-3 h-3" /> 접기
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-700 text-white font-bold cursor-pointer hover:bg-indigo-800 shadow-xs ${
                    aiParsingReceipt ? 'opacity-60 pointer-events-none' : ''
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {aiParsingReceipt ? 'AI 판독 중...' : 'AI 영수증 촬영·자동입력'}
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      if (f) {
                        setForm((prev) => ({ ...prev, pendingFile: f }));
                        void handleAiParseReceipt(f);
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
                {form.pendingFile && (
                  <button
                    type="button"
                    disabled={aiParsingReceipt}
                    onClick={() => void handleAiParseReceipt(form.pendingFile)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 font-bold hover:bg-indigo-100 disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> 선택파일 AI 판독
                  </button>
                )}
                <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-semibold cursor-pointer hover:bg-blue-100">
                  <Camera className="w-3.5 h-3.5" />
                  {form.pendingFile ? `선택됨: ${form.pendingFile.name.slice(0, 14)}` : '영수증만 첨부'}
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => setForm({ ...form, pendingFile: e.target.files?.[0] || null })}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setShowMileageCalc((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 font-semibold hover:bg-amber-100"
                >
                  <Car className="w-3.5 h-3.5" /> 자차 마일리지 ({mileageRate}원/km)
                </button>
              </div>
            </div>

            {aiReceiptMsg && (
              <div
                className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                  aiReceiptMsg.startsWith('AI 판독 실패')
                    ? 'bg-rose-50 border border-rose-200 text-rose-800'
                    : 'bg-indigo-50 border border-indigo-200 text-indigo-900'
                }`}
              >
                {aiReceiptMsg}
              </div>
            )}

            {isOverseasTrip && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-sky-50/70 border border-sky-200 rounded-lg px-3 py-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-sky-950 mr-1">결제 통화 빠른 전환:</span>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        currency: localCurrency,
                        exchangeRate: localExchangeRate,
                      }))
                    }
                    className={`px-2.5 py-1 rounded-md font-bold transition ${
                      form.currency !== 'KRW'
                        ? 'bg-blue-700 text-white'
                        : 'bg-white border border-sky-300 text-sky-900 hover:bg-sky-100'
                    }`}
                  >
                    현지 영수증 ({localCurrency} · 환율 {localExchangeRate}원)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        currency: 'KRW',
                        exchangeRate: 1,
                      }))
                    }
                    className={`px-2.5 py-1 rounded-md font-bold transition ${
                      form.currency === 'KRW'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    국내 결제 · 탑승 전/귀국 후 (KRW 한화)
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void handleBulkApplyLocalRate()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-sky-300 text-sky-900 font-semibold hover:bg-sky-100"
                >
                  <RefreshCw className="w-3 h-3" /> {localCurrency} 최신 환율 일괄 반영
                </button>
                {(form.date === bundle.trip.startDate || form.date === bundle.trip.endDate) && (
                  <div className="w-full text-[11px] text-sky-900">
                    ※ 출국·귀국일 안내: 공항 이동·탑승 전 한국에서 사용한 비용은 <strong>[국내 결제 (KRW 한화)]</strong>를,
                    현지 영수증은 <strong>[현지 영수증 ({localCurrency})]</strong>을 선택하면 환율 기반 원화 추정액이 함께 표기됩니다.
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
              <select
                value={form.settlementType}
                onChange={(e) => setForm({ ...form, settlementType: e.target.value as SettlementType })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
              >
                <option value="corporate_card">법인카드 정산분</option>
                <option value="personal_card">개인카드 (환급용)</option>
                <option value="personal_cash">개인현금 (환급용)</option>
                <option value="company_direct">회사 직접결제 (항공권 등 · 정산 제외)</option>
              </select>
              <input
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as ExpenseCategory })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                {(Object.keys(EXPENSE_CATEGORY_LABELS) as ExpenseCategory[]).map((k) => (
                  <option key={k} value={k}>
                    {EXPENSE_CATEGORY_LABELS[k]}
                  </option>
                ))}
              </select>
              <select
                value={form.tripMemberId}
                onChange={(e) => setForm({ ...form, tripMemberId: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                <option value="">지출자 선택</option>
                {bundle.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nameKr} ({m.rank})
                  </option>
                ))}
              </select>

              <input
                required
                placeholder="가맹점 / 사용처 *"
                value={form.merchant}
                onChange={(e) => setForm({ ...form, merchant: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <div className="flex gap-1">
                <select
                  value={form.currency}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      currency: e.target.value,
                      exchangeRate: e.target.value === 'KRW' ? 1 : localExchangeRate,
                    })
                  }
                  className="px-2 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
                >
                  <option value="KRW">KRW</option>
                  <option value="USD">USD</option>
                  <option value="CNY">CNY</option>
                  <option value="NOK">NOK</option>
                  <option value="EUR">EUR</option>
                  <option value="JPY">JPY</option>
                  <option value="GBP">GBP</option>
                  <option value="SGD">SGD</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder={form.currency === 'KRW' ? '결제 금액 (원)' : `현지 금액 (${form.currency})`}
                  value={form.amountOriginal || ''}
                  onChange={(e) => setForm({ ...form, amountOriginal: Number(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex gap-1">
                <input
                  type="number"
                  step="0.01"
                  placeholder="환율"
                  value={form.exchangeRate}
                  onChange={(e) => setForm({ ...form, exchangeRate: Number(e.target.value) || 1 })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
                {form.currency !== 'KRW' && (
                  <button
                    type="button"
                    onClick={() => void handleFetchRate()}
                    className="px-2 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 shrink-0"
                    title="무료 환율 조회"
                  >
                    조회
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-50 rounded-lg border border-slate-200">
                <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.krwManualOverride}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        krwManualOverride: e.target.checked,
                        manualAmountKrw: Math.round((form.amountOriginal || 0) * (form.exchangeRate || 1)),
                      })
                    }
                  />
                  청구액확정
                </label>
                {form.krwManualOverride ? (
                  <input
                    type="number"
                    value={form.manualAmountKrw}
                    onChange={(e) => setForm({ ...form, manualAmountKrw: Number(e.target.value) || 0 })}
                    className="w-full px-1.5 py-0.5 border border-blue-400 rounded bg-white font-bold text-right"
                  />
                ) : (
                  <span className="font-bold text-slate-800 ml-auto text-[11px]">
                    {form.currency !== 'KRW' ? `추정 ${formatKrw(previewKrw)}` : formatKrw(previewKrw)}
                  </span>
                )}
              </div>
            </div>

            {form.settlementType === 'corporate_card' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-slate-50 p-2.5 rounded-lg">
                <input
                  placeholder="법인카드 번호/별칭 (ERP 카드번호 연동 · 개인결제는 자동 미사용)"
                  value={form.cardLabel}
                  onChange={(e) => setForm({ ...form, cardLabel: e.target.value })}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
                <input
                  placeholder="승인번호 (선택)"
                  value={form.approvalNo}
                  onChange={(e) => setForm({ ...form, approvalNo: e.target.value })}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
                <input
                  placeholder="접대/식대 참석자 (예: 김민수 외 4명)"
                  value={form.attendees}
                  onChange={(e) => setForm({ ...form, attendees: e.target.value })}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                placeholder="사용 목적 / 적요"
                value={form.purpose}
                onChange={(e) => setForm({ ...form, purpose: e.target.value })}
                className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <select
                value={form.settlementStatus}
                onChange={(e) => setForm({ ...form, settlementStatus: e.target.value as SettlementStatus })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                <option value="draft">작성중</option>
                <option value="submitted">제출완료</option>
                <option value="settled">정산완료</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 px-5 py-1.5 font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
              >
                {editingExpId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                {editingExpId ? '수정 저장' : '경비 등록'}
              </button>
            </div>
            {rateMsg && <div className="text-[11px] text-blue-700">{rateMsg}</div>}
          </form>

          {/* 모바일 전용 실비 카드 리스트 (가로 스크롤 없이 한눈에 확인·영수증 촬영) */}
          <div className="md:hidden space-y-2.5">
            {displayedExpenses.length === 0 ? (
              <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
                등록된 경비 내역이 없습니다.
                <br />
                위의 <strong>[영수증 촬영 · 새 경비 등록하기]</strong>를 눌러 추가해 보세요.
              </div>
            ) : (
              displayedExpenses.map((ex) => {
                const isCompanyDirect = ex.settlementType === 'company_direct';
                return (
                  <div
                    key={ex.id}
                    className={`rounded-xl border p-3.5 space-y-2 shadow-xs ${
                      editingExpId === ex.id
                        ? 'bg-blue-50/70 border-blue-400'
                        : isCompanyDirect
                          ? 'bg-purple-50/40 border-purple-200'
                          : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono font-semibold text-slate-600">{ex.date}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold truncate ${
                            ex.settlementType === 'corporate_card'
                              ? 'bg-slate-100 text-slate-800'
                              : isCompanyDirect
                                ? 'bg-purple-100 text-purple-800 border border-purple-200'
                                : 'bg-blue-100 text-blue-800'
                          }`}
                        >
                          {SETTLEMENT_TYPE_LABELS[ex.settlementType]}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditExpense(ex)}
                          className="p-1.5 text-slate-500 hover:text-blue-700 rounded-lg active:bg-slate-100"
                          title="수정"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void onChangeBundle({
                              ...bundle,
                              expenses: bundle.expenses.filter((x) => x.id !== ex.id),
                            })
                          }
                          className="p-1.5 text-slate-500 hover:text-red-600 rounded-lg active:bg-slate-100"
                          title="삭제"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900 leading-snug">
                          <span className="text-slate-500 font-semibold mr-1">
                            [{EXPENSE_CATEGORY_LABELS[ex.category]}]
                          </span>
                          {ex.merchant}
                        </div>
                        {(ex.purpose || ex.attendees) && (
                          <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                            {ex.purpose} {ex.attendees && `· 참석: ${ex.attendees}`}
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        {ex.currency !== 'KRW' ? (
                          <>
                            <div className={`text-sm font-extrabold ${isCompanyDirect ? 'text-purple-800' : 'text-blue-900'}`}>
                              {formatCurrency(ex.amountOriginal, ex.currency)}
                            </div>
                            <div className="text-[10px] text-slate-600">
                              {ex.krwManualOverride
                                ? `확정 ${formatKrw(ex.amountKrw)}`
                                : `추정 ${formatKrw(ex.amountKrw)}`}
                            </div>
                          </>
                        ) : (
                          <>
                            <div className={`text-sm font-extrabold ${isCompanyDirect ? 'text-purple-800' : 'text-slate-900'}`}>
                              {formatKrw(ex.amountKrw)}
                            </div>
                            {isCompanyDirect && (
                              <span className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 font-medium">
                                정산 제외
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-500 truncate">
                        {memberName(ex.tripMemberId)}
                        {ex.cardLabel ? ` · ${ex.cardLabel}` : ''}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {ex.receiptFileId ? (
                          <button
                            type="button"
                            onClick={() => onPreviewFile(ex.receiptFileId!)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-bold"
                          >
                            <Paperclip className="w-3 h-3" /> 영수증 보기
                          </button>
                        ) : isCompanyDirect || ex.receiptStatus === 'not_required' ? (
                          <span className="text-slate-400 font-medium">증빙 불필요</span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-amber-700 font-semibold">
                            <AlertCircle className="w-3 h-3" /> 미첨부
                          </span>
                        )}
                        <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-semibold cursor-pointer active:bg-slate-100">
                          <Camera className="w-3 h-3" /> {ex.receiptFileId ? '교체' : '촬영'}
                          <input
                            type="file"
                            accept="image/*,application/pdf"
                            capture="environment"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) void handleAttachReceiptToRow(ex.id, f);
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* 데스크톱 실비 내역 테이블 */}
          <div className="hidden md:block bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2.5">결제일</th>
                  <th className="px-3 py-2.5">정산 구분</th>
                  <th className="px-3 py-2.5">분류 / 가맹점</th>
                  <th className="px-3 py-2.5">지출자</th>
                  <th className="px-3 py-2.5 text-right">결제액 (현지통화 / 추정 KRW)</th>
                  <th className="px-3 py-2.5">상태</th>
                  <th className="px-3 py-2.5">영수증 증빙</th>
                  <th className="px-3 py-2.5 text-right">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedExpenses.map((ex) => {
                  const isCompanyDirect = ex.settlementType === 'company_direct';
                  return (
                  <tr
                    key={ex.id}
                    className={
                      editingExpId === ex.id
                        ? 'bg-blue-50/70'
                        : isCompanyDirect
                          ? 'bg-purple-50/35 hover:bg-purple-50/60'
                          : 'hover:bg-slate-50'
                    }
                  >
                    <td className="px-3 py-2.5 whitespace-nowrap font-mono">{ex.date}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full font-semibold ${
                          ex.settlementType === 'corporate_card'
                            ? 'bg-slate-100 text-slate-800'
                            : isCompanyDirect
                              ? 'bg-purple-100 text-purple-800 border border-purple-200'
                              : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        {SETTLEMENT_TYPE_LABELS[ex.settlementType]}
                      </span>
                      {ex.cardLabel && <div className="text-[10px] text-slate-500 mt-0.5">{ex.cardLabel}</div>}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-bold text-slate-900">
                        [{EXPENSE_CATEGORY_LABELS[ex.category]}] {ex.merchant}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {ex.purpose} {ex.attendees && `· 참석: ${ex.attendees}`}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{memberName(ex.tripMemberId)}</td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      {ex.currency !== 'KRW' ? (
                        <>
                          <div className={`font-extrabold ${isCompanyDirect ? 'text-purple-800' : 'text-blue-900'}`}>
                            {formatCurrency(ex.amountOriginal, ex.currency)}
                          </div>
                          <div className="text-[10px] text-slate-600">
                            {ex.krwManualOverride ? (
                              <span className="text-blue-700 font-semibold">확정 {formatKrw(ex.amountKrw)}</span>
                            ) : (
                              <span>
                                추정 {formatKrw(ex.amountKrw)} (×{ex.exchangeRate})
                              </span>
                            )}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className={`font-bold ${isCompanyDirect ? 'text-purple-800' : 'text-slate-900'}`}>
                            {formatKrw(ex.amountKrw)}
                          </div>
                          {isCompanyDirect ? (
                            <span className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 font-medium">
                              정산 제외(참고)
                            </span>
                          ) : (
                            isOverseasTrip && (
                              <span className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                                국내 KRW
                              </span>
                            )
                          )}
                        </>
                      )}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <select
                        value={ex.settlementStatus}
                        onChange={(e) =>
                          void onChangeBundle({
                            ...bundle,
                            expenses: bundle.expenses.map((x) =>
                              x.id === ex.id ? { ...x, settlementStatus: e.target.value as SettlementStatus } : x
                            ),
                          })
                        }
                        className="text-[11px] px-1.5 py-0.5 border border-slate-200 rounded bg-white"
                      >
                        {(Object.keys(SETTLEMENT_STATUS_LABELS) as SettlementStatus[]).map((st) => (
                          <option key={st} value={st}>
                            {SETTLEMENT_STATUS_LABELS[st]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        {ex.receiptFileId ? (
                          <button
                            onClick={() => onPreviewFile(ex.receiptFileId!)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-50 text-emerald-800 font-semibold hover:bg-emerald-100"
                          >
                            <Paperclip className="w-3 h-3" /> 보기
                          </button>
                        ) : isCompanyDirect || ex.receiptStatus === 'not_required' ? (
                          <span className="text-slate-500 text-[11px] font-medium">증빙 불필요</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                            <AlertCircle className="w-3.5 h-3.5" /> 미첨부
                          </span>
                        )}
                        <label className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white cursor-pointer hover:bg-slate-50">
                          <Upload className="w-3 h-3" /> {ex.receiptFileId ? '교체' : '첨부'}
                          <input
                            type="file"
                            accept="image/*,application/pdf"
                            capture="environment"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) void handleAttachReceiptToRow(ex.id, f);
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <button
                        onClick={() => startEditExpense(ex)}
                        className="p-1 text-slate-400 hover:text-blue-700 mr-1"
                        title="수정 (확정 원화 청구액 입력 포함)"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() =>
                          void onChangeBundle({
                            ...bundle,
                            expenses: bundle.expenses.filter((x) => x.id !== ex.id),
                          })
                        }
                        className="p-1 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* 분류별 · 법인카드별 · 출장자별 지급 소계 요약 */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
            <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2">
              <div className="font-bold text-slate-800">법인카드별 소계</div>
              {corpByCard.length === 0 ? (
                <div className="text-slate-400">법인카드 사용 내역 없음</div>
              ) : (
                corpByCard.map(([card, info]) => (
                  <div key={card} className="flex justify-between border-b border-slate-100 pb-1">
                    <span>
                      {card} ({info.count}건)
                    </span>
                    <strong className="text-slate-900">{formatKrw(info.totalKrw)}</strong>
                  </div>
                ))
              )}
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2">
              <div className="font-bold text-slate-800">경비 분류별 소계</div>
              {byCategory.length === 0 ? (
                <div className="text-slate-400">지출 내역 없음</div>
              ) : (
                byCategory.map((c) => (
                  <div key={c.category} className="flex justify-between border-b border-slate-100 pb-1">
                    <span>
                      {c.label} ({c.count}건)
                    </span>
                    <strong className="text-slate-900">{formatKrw(c.totalKrw)}</strong>
                  </div>
                ))
              )}
            </div>
            <div className="bg-white rounded-xl border border-emerald-200 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-emerald-900">
                  {payoutMode === 'consolidated' ? `대표 일괄 수령·배분 (${repDisplayName})` : '출장자별 회사 지급액 (실비+제수당)'}
                </div>
                <button
                  type="button"
                  onClick={() => setSub('consolidated')}
                  className="text-[11px] font-bold text-emerald-700 hover:underline"
                >
                  일괄 배분 설정 →
                </button>
              </div>
              {perMemberPayouts.length === 0 ? (
                <div className="text-slate-400">출장자 미등록</div>
              ) : (
                perMemberPayouts.map((p) => (
                  <div key={p.member.id} className="flex justify-between items-center border-b border-slate-100 pb-1">
                    <span>
                      {p.member.nameKr} ({p.member.rank})
                      {payoutMode === 'consolidated' && p.isRep && (
                        <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                          대표수령
                        </span>
                      )}
                      {payoutMode === 'consolidated' && !p.isRep && (
                        <span
                          className={`ml-1 text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                            p.distribution.distributed
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {p.distribution.distributed ? '배분완료' : '배분대기'}
                        </span>
                      )}
                    </span>
                    <strong className="text-emerald-800">{formatKrw(p.payoutAmountKrw)}</strong>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4. 본인 직급별 제수당 산정표 (QHSEI-030) */}
      {sub === 'allowances' && (
        <div className="space-y-4 no-print">
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                본인 제수당 자동 산정 · {REGION_GRADE_LABELS[bundle.trip.regionGrade]}
              </h3>
              <p className="text-slate-500 mt-0.5">
                QHSEI-030 기준표에 따라 <strong>본인(대표 출장자)분 제수당만</strong> 산정됩니다. 동행자 제수당은 각자 별도 정산하며, 동행자가 지출한 개인카드·현금 실비만 [일괄배분] 탭에서 정산·나눠줄 수 있습니다.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {bundle.trip.regionGrade !== 'domestic' && (
                <button
                  type="button"
                  onClick={() => void handleFetchAllowanceUsdRate()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 font-semibold hover:bg-blue-100"
                >
                  USD 최신 환율 적용
                </button>
              )}
              <button
                onClick={() => void handleRecalcAllowances()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-700 text-white font-semibold hover:bg-indigo-800"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                본인 제수당 재계산
              </button>
            </div>
          </div>
          {rateMsg && (
            <div className="text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
              {rateMsg}
            </div>
          )}

          <div className="space-y-3">
            {bundle.allowances.map((a) => {
              const member = bundle.members.find((m) => m.id === a.tripMemberId);
              const pol = member ? findMatchingPolicy(policies, member.rank, bundle.trip.regionGrade) : undefined;
              return (
                <div key={a.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{memberName(a.tripMemberId)}</span>
                      <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 font-semibold">
                        {a.nightsCount}박 {a.daysCount}일 · {a.currency} (환율 {a.exchangeRate})
                      </span>
                      {pol && (
                        <span className="text-[11px] text-slate-500">
                          실비 한도: 숙박{' '}
                          {pol.lodgingAllowance > 0 ? `${formatCurrency(pol.lodgingAllowance, pol.currency)}/박` : '무제한'} · 식비{' '}
                          {pol.mealAllowance > 0 ? `${formatCurrency(pol.mealAllowance, pol.currency)}/일` : '무제한'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="text-base font-extrabold text-indigo-900">{formatKrw(a.totalKrw)}</div>
                      {bundle.allowances.length > 1 && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteAllowance(a.id)}
                          className="p-1 text-slate-400 hover:text-red-600 rounded"
                          title="제수당 항목 삭제"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5">
                    <div>
                      <label className="text-[11px] text-slate-500">제수당/일비 ({a.currency}/일)</label>
                      <input
                        type="number"
                        value={a.dailyUnit}
                        onChange={(e) => void handleUpdateAllowance(a.id, { dailyUnit: Number(e.target.value) || 0 })}
                        className="w-full px-2 py-1 border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500">식비 정액 ({a.currency}/일)</label>
                      <input
                        type="number"
                        value={a.mealUnit}
                        onChange={(e) => void handleUpdateAllowance(a.id, { mealUnit: Number(e.target.value) || 0 })}
                        className="w-full px-2 py-1 border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500">숙박 정액 ({a.currency}/박)</label>
                      <input
                        type="number"
                        value={a.lodgingUnit}
                        onChange={(e) => void handleUpdateAllowance(a.id, { lodgingUnit: Number(e.target.value) || 0 })}
                        className="w-full px-2 py-1 border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500">준비금 ({a.currency})</label>
                      <input
                        type="number"
                        value={a.prepAmount}
                        onChange={(e) => void handleUpdateAllowance(a.id, { prepAmount: Number(e.target.value) || 0 })}
                        className="w-full px-2 py-1 border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500">식비 차감일수</label>
                      <input
                        type="number"
                        min={0}
                        max={a.daysCount}
                        value={a.deductedMealDays}
                        onChange={(e) => void handleUpdateAllowance(a.id, { deductedMealDays: Number(e.target.value) || 0 })}
                        className="w-full px-2 py-1 border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500">적용 환율 (KRW)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={a.exchangeRate}
                        onChange={(e) => void handleUpdateAllowance(a.id, { exchangeRate: Number(e.target.value) || 1 })}
                        className="w-full px-2 py-1 border border-slate-300 rounded"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="text-[11px] text-slate-500">수동 가감액 (KRW, 음수 가능)</label>
                      <input
                        type="number"
                        value={a.manualAdjustmentKrw}
                        onChange={(e) =>
                          void handleUpdateAllowance(a.id, { manualAdjustmentKrw: Number(e.target.value) || 0 })
                        }
                        className="w-full px-2 py-1 border border-slate-300 rounded"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[11px] text-slate-500">조정/규정 사유 메모</label>
                      <input
                        value={a.adjustmentReason}
                        onChange={(e) => void handleUpdateAllowance(a.id, { adjustmentReason: e.target.value })}
                        className="w-full px-2 py-1 border border-slate-300 rounded"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4.5. 개인카드·현금 실비 대표 일괄 정산 · 수령 후 배분 관리 */}
      {sub === 'consolidated' && (
        <div className="space-y-4 no-print text-xs">
          {/* 수령 방식 선택 카드 */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-700" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">개인카드·현금 경비 일괄 정산 및 배분 방식</h3>
                  <p className="text-[11px] text-slate-500">
                    제수당은 본인분만 계산하며, 동행자가 개인카드·현금으로 지출한 실비만 대표자가 일괄 정산·수령한 뒤 나눠주는 흐름을 관리합니다.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => void updateSettlementMeta({ payoutMode: 'individual' })}
                className={`p-3 rounded-xl border text-left transition ${
                  payoutMode === 'individual'
                    ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-200'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="font-bold text-slate-900">① 개별 정산 · 각자 수령</div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  회사가 출장자 개인 계좌로 개인카드 실비와 제수당을 각각 직접 지급하는 방식
                </p>
              </button>
              <button
                type="button"
                onClick={() =>
                  void updateSettlementMeta({
                    payoutMode: 'consolidated',
                    representativeMemberId: settlementMeta.representativeMemberId || repMember?.id || '',
                  })
                }
                className={`p-3 rounded-xl border text-left transition ${
                  payoutMode === 'consolidated'
                    ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-200'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="font-bold text-emerald-950">② 개인카드·현금 실비 대표 일괄 수령 후 배분</div>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  제수당은 본인분만 산정하고, 동행자 개인카드·현금 실비만 대표자가 일괄 수령해 각자에게 송금
                </p>
              </button>
            </div>

            {payoutMode === 'consolidated' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">대표 수령인 (본인 선택)</label>
                  <select
                    value={repMember?.id || ''}
                    onChange={(e) => {
                      const picked = bundle.members.find((m) => m.id === e.target.value);
                      void updateSettlementMeta({
                        representativeMemberId: e.target.value,
                        representativeName: picked ? `${picked.nameKr}${picked.rank ? ` ${picked.rank}` : ''}` : '',
                      });
                    }}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
                  >
                    {bundle.members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nameKr} ({m.rank || '직급 미지정'})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">정산서(AD-023) 수령인 표기명</label>
                  <input
                    value={settlementMeta.representativeName ?? repDisplayName}
                    onChange={(e) => void updateSettlementMeta({ representativeName: e.target.value })}
                    placeholder="예: 홍길동 부장"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">복귀일 환율 기준일 (AD-023)</label>
                  <input
                    type="date"
                    value={settlementMeta.returnExchangeRateDate || bundle.trip.endDate}
                    onChange={(e) => void updateSettlementMeta({ returnExchangeRateDate: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 1단계: 회사 → 대표 수령인 일괄 수령 현황 */}
          {payoutMode === 'consolidated' && (
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-emerald-950 text-sm">
                  1단계 · 회사 → 대표 수령인({repDisplayName}) 일괄 수령 현황 (개인카드 실비 + 본인 제수당)
                </div>
                <label className="inline-flex items-center gap-1.5 font-bold text-emerald-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(settlementMeta.companyReceived)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      void updateSettlementMeta({
                        companyReceived: checked,
                        companyReceivedDate: checked
                          ? settlementMeta.companyReceivedDate || new Date().toISOString().slice(0, 10)
                          : '',
                        companyReceivedAmountKrw: checked
                          ? settlementMeta.companyReceivedAmountKrw || netCompanyPayout
                          : undefined,
                      });
                    }}
                    className="w-4 h-4 accent-emerald-700"
                  />
                  회사 일괄 수령(입금) 완료
                </label>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="bg-white rounded-lg border border-emerald-200 p-2.5">
                  <div className="text-[11px] text-slate-500">① 경비정산 총액</div>
                  <div className="text-sm font-extrabold text-slate-900 mt-0.5">{formatKrw(grandTotal)}</div>
                </div>
                <div className="bg-white rounded-lg border border-emerald-200 p-2.5">
                  <div className="text-[11px] text-slate-500">② 법인카드 + ③ 가지급금</div>
                  <div className="text-sm font-bold text-slate-700 mt-0.5">
                    -{formatKrw(corpTotal + (bundle.trip.advancePaymentKrw || 0))}
                  </div>
                </div>
                <div className="bg-white rounded-lg border border-emerald-300 p-2.5">
                  <div className="text-[11px] text-emerald-800 font-semibold">대표 수령 예정액 (개인실비+본인제수당)</div>
                  <div className="text-base font-extrabold text-emerald-900 mt-0.5">{formatKrw(netCompanyPayout)}</div>
                </div>
                <div className="bg-white rounded-lg border border-emerald-200 p-2.5">
                  <div className="text-[11px] text-slate-500">실제 일괄 수령액 (환율차액 반영)</div>
                  <input
                    type="number"
                    value={settlementMeta.companyReceivedAmountKrw ?? netCompanyPayout}
                    onChange={(e) =>
                      void updateSettlementMeta({ companyReceivedAmountKrw: Number(e.target.value) || 0 })
                    }
                    className="w-full mt-0.5 px-2 py-0.5 border border-slate-300 rounded font-bold text-right text-emerald-900"
                  />
                </div>
              </div>

              {settlementMeta.companyReceived && (
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-emerald-900">
                  <span className="inline-flex items-center gap-1 font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" /> 회사 일괄 수령일:
                  </span>
                  <input
                    type="date"
                    value={settlementMeta.companyReceivedDate || ''}
                    onChange={(e) => void updateSettlementMeta({ companyReceivedDate: e.target.value })}
                    className="px-2 py-1 border border-emerald-300 rounded bg-white"
                  />
                  {settlementMeta.companyReceivedAmountKrw !== undefined &&
                    settlementMeta.companyReceivedAmountKrw !== netCompanyPayout && (
                      <span className="text-amber-800 font-semibold">
                        예정액 대비 차액: {formatKrw(settlementMeta.companyReceivedAmountKrw - netCompanyPayout)}
                      </span>
                    )}
                </div>
              )}
            </div>
          )}

          {/* 2단계: 출장자별 배분 명세표 (동행자 개인카드·현금 실비 나눠주기 체크리스트) */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {payoutMode === 'consolidated'
                    ? `2단계 · 대표(${repDisplayName}) → 동행자 개인카드·현금 실비 배분 내역`
                    : '출장자별 개인 지급 명세 (개인 실비 + 본인 제수당)'}
                </h3>
                {payoutMode === 'consolidated' && (
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    동행자 개인실비 배분 총액 <strong>{formatKrw(companionTotalToDistribute)}</strong> · 배분 완료{' '}
                    <strong className="text-emerald-700">{formatKrw(companionDistributedTotal)}</strong> · 미배분 잔액{' '}
                    <strong className={companionRemainingKrw > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                      {formatKrw(companionRemainingKrw)} ({companionPendingCount}명)
                    </strong>
                  </p>
                )}
              </div>
            </div>

            {unassignedPersonalKrw > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-[11px] text-amber-900">
                지출자가 지정되지 않은 개인 실비 <strong>{formatKrw(unassignedPersonalKrw)}</strong>이 있습니다. [개인환급] 탭에서 지출자를 선택해 주세요.
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2">출장자 (직급)</th>
                    <th className="px-3 py-2 text-right">개인카드·현금 실비</th>
                    <th className="px-3 py-2 text-right">본인 제수당</th>
                    <th className="px-3 py-2 text-right">배분/수령액 (KRW)</th>
                    {payoutMode === 'consolidated' && (
                      <>
                        <th className="px-3 py-2 text-center">배분 완료</th>
                        <th className="px-3 py-2">배분일 / 메모 (계좌이체·현금 등)</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {perMemberPayouts.map((p) => (
                    <tr key={p.member.id} className={p.isRep && payoutMode === 'consolidated' ? 'bg-emerald-50/40' : ''}>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                        {p.member.nameKr} ({p.member.rank || '미지정'})
                        {payoutMode === 'consolidated' && p.isRep && (
                          <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                            대표 수령인 (본인)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">{formatKrw(p.personalRealKrw)}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {p.isRep || p.allowanceKrw > 0 ? (
                          formatKrw(p.allowanceKrw)
                        ) : (
                          <span className="text-[11px] text-slate-400">각자 별도</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {payoutMode === 'consolidated' ? (
                          <input
                            type="number"
                            value={p.payoutAmountKrw}
                            onChange={(e) =>
                              void updateMemberDistribution(p.member.id, {
                                distributedAmountKrw: Number(e.target.value) || 0,
                              })
                            }
                            className="w-28 px-2 py-1 border border-slate-300 rounded text-right font-bold text-emerald-900"
                          />
                        ) : (
                          <strong className="text-emerald-800">{formatKrw(p.totalPayoutKrw)}</strong>
                        )}
                      </td>
                      {payoutMode === 'consolidated' && (
                        <>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            {p.isRep ? (
                              <span className="text-[11px] font-semibold text-emerald-700">본인 수령</span>
                            ) : (
                              <label className="inline-flex items-center gap-1 cursor-pointer font-semibold">
                                <input
                                  type="checkbox"
                                  checked={Boolean(p.distribution.distributed)}
                                  onChange={(e) =>
                                    void updateMemberDistribution(p.member.id, {
                                      distributed: e.target.checked,
                                      distributedDate: e.target.checked
                                        ? p.distribution.distributedDate || new Date().toISOString().slice(0, 10)
                                        : '',
                                    })
                                  }
                                  className="w-4 h-4 accent-emerald-700"
                                />
                                {p.distribution.distributed ? '완료' : '대기'}
                              </label>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-1.5">
                              {!p.isRep && (
                                <input
                                  type="date"
                                  value={p.distribution.distributedDate || ''}
                                  onChange={(e) =>
                                    void updateMemberDistribution(p.member.id, { distributedDate: e.target.value })
                                  }
                                  className="px-2 py-1 border border-slate-300 rounded text-[11px]"
                                />
                              )}
                              <input
                                value={p.distribution.note || ''}
                                onChange={(e) =>
                                  void updateMemberDistribution(p.member.id, { note: e.target.value })
                                }
                                placeholder={p.isRep ? '본인 몫 보유 메모' : '예: 계좌이체 완료, 현금 전달'}
                                className="flex-1 min-w-[140px] px-2 py-1 border border-slate-300 rounded text-[11px]"
                              />
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 5. 회사 ERP (출장경비정산서_hiair) 49개 컬럼 · 4구분 요약 · 세부내역 연동 */}
      {sub === 'erp' && (
        <ErpSettlementForm
          bundle={bundle}
          onChangeBundle={onChangeBundle}
          onGoAddExpense={() => setSub('all')}
        />
      )}

      {/* 6. A4 증빙서류 출력 (법인카드 / 개인+제수당 / 통합 · AD-023 기준 반영) */}
      {sub === 'print' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 no-print">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-slate-700">출력 양식:</span>
                {[
                  { id: 'all', label: '① 통합 정산서 (AD-023) + 영수증' },
                  { id: 'corp', label: '② 법인카드 정산서 + 영수증' },
                  { id: 'personal', label: '③ 개인 실비·제수당 + 영수증' },
                  { id: 'receipts', label: '④ 영수증 대지 전용 (날짜별 A4)' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => setPrintMode(opt.id as typeof printMode)}
                    className={`px-3 py-1.5 rounded-lg font-semibold ${
                      printMode === opt.id ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
              >
                <Printer className="w-4 h-4" />
                A4 인쇄 / PDF 저장 (0원)
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100 text-xs">
              <span className="font-bold text-slate-700">A4 영수증 배분:</span>
              <select
                value={gridCols}
                onChange={(e) => setGridCols(Number(e.target.value) as 2 | 4 | 6)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
              >
                <option value={4}>A4당 4장 (2×2 표준)</option>
                <option value={2}>A4당 2장 (1×2 크게)</option>
                <option value={6}>A4당 6장 (2×3 콤팩트)</option>
              </select>
              <select
                value={receiptPageMode}
                onChange={(e) => setReceiptPageMode(e.target.value as 'continuous' | 'by_date')}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
              >
                <option value="by_date">날짜별 A4 페이지 분리 (일자마다 새 장)</option>
                <option value="continuous">날짜순 연속 배분 (빈공간 최소화)</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-slate-700 font-semibold cursor-pointer ml-1">
                <input
                  type="checkbox"
                  checked={receiptOnlyAttached}
                  onChange={(e) => setReceiptOnlyAttached(e.target.checked)}
                  className="accent-blue-700"
                />
                사진 첨부된 영수증만 출력
              </label>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-6 print-container space-y-6 text-xs">
            {printMode !== 'receipts' && (
              <>
                <div className="border-b-2 border-slate-900 pb-3 flex justify-between items-end">
                  <div>
                    <h2 className="text-xl font-extrabold text-slate-900">
                      {printMode === 'corp'
                        ? '출장 법인카드 사용내역 정산서'
                        : printMode === 'personal'
                          ? '출장 개인경비(실비) 및 제수당 지급 신청서'
                          : '출 장 경 비 정 산 서 (AD-023)'}
                    </h2>
                    <p className="text-slate-600 mt-1">
                      출장명: <strong>{bundle.trip.title}</strong> ({bundle.trip.startDate} ~ {bundle.trip.endDate}) · 인원 {bundle.members.length}명
                    </p>
                    {payoutMode === 'consolidated' && (printMode === 'personal' || printMode === 'all') && (
                      <p className="text-emerald-900 font-bold mt-1">
                        ■ 수령인 (대표 일괄 수령 후 배분): {repDisplayName}
                        {settlementMeta.returnExchangeRateDate ? ` · 환율 기준일: ${settlementMeta.returnExchangeRateDate}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="text-right text-[11px] text-slate-500">
                    <div>출력일: {new Date().toISOString().slice(0, 10)}</div>
                    <div className="font-semibold text-slate-700">HI AIR KOREA · QHSEI-030</div>
                  </div>
                </div>

                {/* AD-023 요약 총괄표 (①경비정산 총액 / ②법인카드 / ③가지급금 / ①-②-③ = 실 수령액) */}
                <table className="w-full border-collapse border border-slate-300">
                  <thead className="bg-slate-100">
                    <tr>
                      {printMode === 'all' && <th className="border border-slate-300 px-3 py-2 bg-slate-200">① 경비정산 총액</th>}
                      {(printMode === 'corp' || printMode === 'all') && (
                        <th className="border border-slate-300 px-3 py-2">② 법인카드 사용액</th>
                      )}
                      {(printMode === 'personal' || printMode === 'all') && (
                        <>
                          <th className="border border-slate-300 px-3 py-2">개인 실비(카드/현금)</th>
                          <th className="border border-slate-300 px-3 py-2">직급별 제수당 합계</th>
                          <th className="border border-slate-300 px-3 py-2">③ 가지급금 차감</th>
                          <th className="border border-slate-300 px-3 py-2 bg-emerald-50">
                            {payoutMode === 'consolidated' ? '①-②-③ 대표 일괄 수령액' : '①-②-③ 실 지급(수령)액'}
                          </th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="text-center font-bold text-sm">
                    <tr>
                      {printMode === 'all' && (
                        <td className="border border-slate-300 px-3 py-2 bg-slate-100">{formatKrw(grandTotal)}</td>
                      )}
                      {(printMode === 'corp' || printMode === 'all') && (
                        <td className="border border-slate-300 px-3 py-2">{formatKrw(corpTotal)}</td>
                      )}
                      {(printMode === 'personal' || printMode === 'all') && (
                        <>
                          <td className="border border-slate-300 px-3 py-2">{formatKrw(personalTotal)}</td>
                          <td className="border border-slate-300 px-3 py-2">{formatKrw(allowanceTotal)}</td>
                          <td className="border border-slate-300 px-3 py-2">-{formatKrw(bundle.trip.advancePaymentKrw)}</td>
                          <td className="border border-slate-300 px-3 py-2 bg-emerald-50 text-emerald-900">
                            {formatKrw(netCompanyPayout)}
                          </td>
                        </>
                      )}
                    </tr>
                  </tbody>
                </table>
              </>
            )}

            {/* 출장자별 지급/배분 요약 (개인/통합 모드) */}
            {(printMode === 'personal' || printMode === 'all') && perMemberPayouts.length > 0 && (
              <div className="print-avoid-break">
                <h3 className="font-bold text-slate-900 mb-1.5">
                  {payoutMode === 'consolidated'
                    ? `■ 출장자별 배분 명세표 (일괄 수령인: ${repDisplayName} → 각 출장자 배분)`
                    : '■ 출장자별 개인 지급(환급+제수당) 합계'}
                </h3>
                <table className="w-full border-collapse border border-slate-300 text-[11px]">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="border border-slate-300 px-2 py-1.5">성명 (직급)</th>
                      <th className="border border-slate-300 px-2 py-1.5">소속</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">개인 실비 환급</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">직급별 제수당</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right bg-emerald-50">
                        {payoutMode === 'consolidated' ? '배분 금액' : '개인 지급 총액'}
                      </th>
                      {payoutMode === 'consolidated' && (
                        <th className="border border-slate-300 px-2 py-1.5 text-center">배분 상태 / 수령 확인</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {perMemberPayouts.map((p) => (
                      <tr key={p.member.id}>
                        <td className="border border-slate-300 px-2 py-1.5 font-semibold">
                          {p.member.nameKr} ({p.member.rank})
                          {payoutMode === 'consolidated' && p.isRep ? ' [대표 수령인]' : ''}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5">{p.member.department}</td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right">{formatKrw(p.personalRealKrw)}</td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right">{formatKrw(p.allowanceKrw)}</td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right font-bold bg-emerald-50">
                          {formatKrw(p.payoutAmountKrw)}
                        </td>
                        {payoutMode === 'consolidated' && (
                          <td className="border border-slate-300 px-2 py-1.5 text-center">
                            {p.isRep
                              ? '대표 본인 수령'
                              : p.distribution.distributed
                                ? `배분완료 (${p.distribution.distributedDate || '-'}) ${p.distribution.note || ''}`
                                : '미배분 (인)'}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="mt-2 text-[10px] text-slate-500">
                  ※ QHSEI-030 / AD-023 위임전결 기준: 해외출장 회장님 결재(복귀 후 5일 이내 출장보고서 첨부) · 국내출장 50만원 이하 사장님 / 50만원 초과 회장님 · 경비정산 총액은 출장 복귀일 환율 일괄적용
                </div>
              </div>
            )}

            {/* 법인카드별 소계 (법인/통합 모드) */}
            {(printMode === 'corp' || printMode === 'all') && corpByCard.length > 0 && (
              <div className="print-avoid-break">
                <h3 className="font-bold text-slate-900 mb-1.5">■ 법인카드별 사용 소계</h3>
                <table className="w-full border-collapse border border-slate-300 text-[11px]">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="border border-slate-300 px-2 py-1.5 text-left">법인카드 별칭/번호</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-center">건수</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">사용 합계 (KRW)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {corpByCard.map(([card, info]) => (
                      <tr key={card}>
                        <td className="border border-slate-300 px-2 py-1.5 font-semibold">{card}</td>
                        <td className="border border-slate-300 px-2 py-1.5 text-center">{info.count}건</td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right font-bold">{formatKrw(info.totalKrw)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* 직급별 제수당 산정 내역표 */}
            {(printMode === 'personal' || printMode === 'all') && (
              <div className="print-avoid-break">
                <h3 className="font-bold text-slate-900 mb-1.5">■ 출장자별 직급 제수당 산정 내역 ({REGION_GRADE_LABELS[bundle.trip.regionGrade]})</h3>
                <table className="w-full border-collapse border border-slate-300 text-[11px]">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="border border-slate-300 px-2 py-1.5">출장자 (직급)</th>
                      <th className="border border-slate-300 px-2 py-1.5">기간</th>
                      <th className="border border-slate-300 px-2 py-1.5">일비</th>
                      <th className="border border-slate-300 px-2 py-1.5">식비 (차감)</th>
                      <th className="border border-slate-300 px-2 py-1.5">숙박/준비금</th>
                      <th className="border border-slate-300 px-2 py-1.5">환율/조정</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">지급액 (KRW)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bundle.allowances.map((a) => (
                      <tr key={a.id}>
                        <td className="border border-slate-300 px-2 py-1.5 font-semibold">{memberName(a.tripMemberId)}</td>
                        <td className="border border-slate-300 px-2 py-1.5 text-center">
                          {a.nightsCount}박 {a.daysCount}일
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5">
                          {formatCurrency(a.dailyUnit, a.currency)} × {a.daysCount}일
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5">
                          {formatCurrency(a.mealUnit, a.currency)} × {Math.max(0, a.daysCount - a.deductedMealDays)}일
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5">
                          숙박 {formatCurrency(a.lodgingUnit, a.currency)} / 준비 {formatCurrency(a.prepAmount, a.currency)}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5">
                          ×{a.exchangeRate} {a.manualAdjustmentKrw !== 0 && `/ 조정 ${formatKrw(a.manualAdjustmentKrw)}`}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right font-bold">{formatKrw(a.totalKrw)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* 법인카드 상세 명세표 */}
            {(printMode === 'corp' || printMode === 'all') && (
              <div className="print-avoid-break">
                <h3 className="font-bold text-slate-900 mb-1.5">■ 법인카드 사용 상세 내역 ({corpExpenses.length}건)</h3>
                <table className="w-full border-collapse border border-slate-300 text-[11px]">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="border border-slate-300 px-2 py-1.5">증빙번호</th>
                      <th className="border border-slate-300 px-2 py-1.5">결제일</th>
                      <th className="border border-slate-300 px-2 py-1.5">카드 / 분류</th>
                      <th className="border border-slate-300 px-2 py-1.5">가맹점 / 용도·참석자</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">현지액</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">원화 (KRW)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {corpExpenses.map((ex, idx) => (
                      <tr key={ex.id}>
                        <td className="border border-slate-300 px-2 py-1.5 text-center font-mono font-bold">
                          법인-{String(idx + 1).padStart(2, '0')}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-center">{ex.date}</td>
                        <td className="border border-slate-300 px-2 py-1.5">
                          {ex.cardLabel} / {EXPENSE_CATEGORY_LABELS[ex.category]}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5">
                          <strong>{ex.merchant}</strong> · {ex.purpose} {ex.attendees && `(${ex.attendees})`}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right">
                          {formatCurrency(ex.amountOriginal, ex.currency)}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right font-bold">
                          {formatKrw(ex.amountKrw)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* 개인 실비 상세 명세표 */}
            {(printMode === 'personal' || printMode === 'all') && (
              <div className="print-avoid-break">
                <h3 className="font-bold text-slate-900 mb-1.5">■ 개인카드·현금 실비 지출 내역 ({personalExpenses.length}건)</h3>
                <table className="w-full border-collapse border border-slate-300 text-[11px]">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="border border-slate-300 px-2 py-1.5">증빙번호</th>
                      <th className="border border-slate-300 px-2 py-1.5">결제일</th>
                      <th className="border border-slate-300 px-2 py-1.5">구분 / 지출자</th>
                      <th className="border border-slate-300 px-2 py-1.5">가맹점 / 사용 목적</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">현지액 (환율)</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">환급액 (KRW)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {personalExpenses.map((ex, idx) => (
                      <tr key={ex.id}>
                        <td className="border border-slate-300 px-2 py-1.5 text-center font-mono font-bold">
                          개인-{String(idx + 1).padStart(2, '0')}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-center">{ex.date}</td>
                        <td className="border border-slate-300 px-2 py-1.5">
                          {SETTLEMENT_TYPE_LABELS[ex.settlementType]} / {memberName(ex.tripMemberId)}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5">
                          <strong>{ex.merchant}</strong> · {ex.purpose}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right">
                          {formatCurrency(ex.amountOriginal, ex.currency)} (×{ex.exchangeRate})
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right font-bold">
                          {formatKrw(ex.amountKrw)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* 영수증 증빙 부착 대지 (날짜별 A4 자동 배분) */}
            {(() => {
              const rawRows =
                printMode === 'corp'
                  ? corpExpenses.map((ex, i) => ({ ex, code: `법인-${String(i + 1).padStart(2, '0')}` }))
                  : printMode === 'personal'
                    ? personalExpenses.map((ex, i) => ({ ex, code: `개인-${String(i + 1).padStart(2, '0')}` }))
                    : [
                        ...corpExpenses.map((ex, i) => ({ ex, code: `법인-${String(i + 1).padStart(2, '0')}` })),
                        ...personalExpenses.map((ex, i) => ({ ex, code: `개인-${String(i + 1).padStart(2, '0')}` })),
                      ];

              // 날짜 오름차순 정렬 + 선택 시 사진 첨부된 건만 필터
              const targetRows = rawRows
                .filter(({ ex }) => (!receiptOnlyAttached ? true : Boolean(ex.receiptFileId && receiptUrls[ex.receiptFileId])))
                .sort((a, b) => a.ex.date.localeCompare(b.ex.date) || a.code.localeCompare(b.code));

              interface ReceiptPage {
                pageKey: string;
                dateLabel: string;
                subPageLabel: string;
                rows: typeof targetRows;
              }

              const pages: ReceiptPage[] = [];
              if (receiptPageMode === 'by_date') {
                // 날짜별로 그룹화한 뒤 각 날짜 내에서 A4당 gridCols장씩 자동 배분
                const byDateMap = new Map<string, typeof targetRows>();
                for (const r of targetRows) {
                  const key = r.ex.date || '날짜 미지정';
                  const list = byDateMap.get(key) || [];
                  list.push(r);
                  byDateMap.set(key, list);
                }
                const uniqueDates = Array.from(byDateMap.keys()).sort();
                uniqueDates.forEach((dateKey, dateIdx) => {
                  const dayRows = byDateMap.get(dateKey) || [];
                  const dayTotalPages = Math.max(1, Math.ceil(dayRows.length / gridCols));
                  for (let p = 0; p < dayTotalPages; p++) {
                    pages.push({
                      pageKey: `${dateKey}-p${p + 1}`,
                      dateLabel: `${dateKey} (${dateIdx + 1}일차 · ${dayRows.length}건)`,
                      subPageLabel: dayTotalPages > 1 ? `일자 내 ${p + 1}/${dayTotalPages}` : '',
                      rows: dayRows.slice(p * gridCols, (p + 1) * gridCols),
                    });
                  }
                });
              } else {
                // 날짜순 연속 배분 (A4당 gridCols장씩 빈공간 최소화)
                const totalP = Math.ceil(targetRows.length / gridCols);
                for (let p = 0; p < totalP; p++) {
                  const slice = targetRows.slice(p * gridCols, (p + 1) * gridCols);
                  const firstDate = slice[0]?.ex.date || '';
                  const lastDate = slice[slice.length - 1]?.ex.date || '';
                  const dateRange =
                    firstDate && lastDate && firstDate !== lastDate
                      ? `${firstDate} ~ ${lastDate}`
                      : firstDate || '날짜 미지정';
                  pages.push({
                    pageKey: `cont-p${p + 1}`,
                    dateLabel: `날짜순 영수증 (${dateRange})`,
                    subPageLabel: `${slice.length}건`,
                    rows: slice,
                  });
                }
              }

              const gridClass =
                gridCols === 2
                  ? 'grid-cols-1 gap-4'
                  : gridCols === 6
                    ? 'grid-cols-2 gap-2.5'
                    : 'grid-cols-2 gap-3.5';

              const imgBoxClass =
                gridCols === 2
                  ? 'h-[340px]'
                  : gridCols === 6
                    ? 'h-[155px]'
                    : 'h-[235px]';

              const imgMaxClass =
                gridCols === 2
                  ? 'max-h-[330px]'
                  : gridCols === 6
                    ? 'max-h-[148px]'
                    : 'max-h-[225px]';

              if (pages.length === 0) {
                return (
                  <div className={printMode === 'receipts' ? 'py-10 text-center text-slate-500' : 'print-break-before py-10 text-center text-slate-500'}>
                    출력할 영수증 항목이 없습니다. 경비를 등록하거나 영수증 사진을 첨부해 주세요.
                  </div>
                );
              }

              return (
                <div className="space-y-6">
                  {pages.map((page, pageIdx) => {
                    const pageNeedsBreak = !(printMode === 'receipts' && pageIdx === 0);
                    const pageCurrencyText = formatCurrencyBreakdown(page.rows.map((r) => r.ex));
                    const pageKrwSum = page.rows.reduce((s, r) => s + r.ex.amountKrw, 0);

                    return (
                      <div
                        key={page.pageKey}
                        className={`receipt-a4-page border border-slate-200 rounded-xl p-4 bg-white space-y-3 ${
                          pageNeedsBreak ? 'print-break-before' : ''
                        }`}
                      >
                        {/* A4 각 페이지 상단 헤더 */}
                        <div className="border-b-2 border-slate-800 pb-2 flex flex-wrap items-end justify-between gap-2">
                          <div>
                            <div className="text-sm font-extrabold text-slate-900">
                              증빙 영수증 부착 대지 — {page.dateLabel}
                            </div>
                            <div className="text-[11px] text-slate-600 mt-0.5">
                              {bundle.trip.title} ({bundle.trip.startDate} ~ {bundle.trip.endDate})
                              {pageCurrencyText ? ` · 이 페이지 원통화: ${pageCurrencyText}` : ''} · 추정 합계{' '}
                              <strong>{formatKrw(pageKrwSum)}</strong>
                            </div>
                          </div>
                          <div className="text-right text-[11px] font-bold text-slate-700">
                            A4 Page {pageIdx + 1} / {pages.length}
                            {page.subPageLabel && <span className="ml-1.5 text-slate-500 font-normal">({page.subPageLabel})</span>}
                          </div>
                        </div>

                        {/* A4 영수증 카드 그리드 */}
                        <div className={`grid ${gridClass}`}>
                          {page.rows.map(({ ex, code }) => {
                            const imgUrl = ex.receiptFileId ? receiptUrls[ex.receiptFileId] : undefined;
                            const isForeign = ex.currency !== 'KRW';
                            return (
                              <div
                                key={ex.id}
                                className="border border-slate-300 rounded-lg p-2 flex flex-col justify-between print-avoid-break bg-white"
                              >
                                {/* 카드 최상단: 날짜 뱃지 + 증빙코드 + 현지/국내 태그 */}
                                <div className="flex items-center justify-between gap-1 mb-1.5 text-[10px]">
                                  <div className="flex items-center gap-1">
                                    <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white font-mono font-bold">
                                      {ex.date}
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 font-mono font-bold">
                                      {code}
                                    </span>
                                  </div>
                                  <span
                                    className={`px-1.5 py-0.5 rounded font-bold ${
                                      isForeign
                                        ? 'bg-blue-50 text-blue-800 border border-blue-200'
                                        : 'bg-slate-100 text-slate-700'
                                    }`}
                                  >
                                    {isForeign ? `현지 ${ex.currency}` : '국내 KRW'}
                                  </span>
                                </div>

                                {/* 영수증 이미지 */}
                                <div
                                  className={`bg-slate-50 border border-dashed border-slate-200 rounded flex items-center justify-center overflow-hidden p-1 ${imgBoxClass}`}
                                >
                                  {imgUrl ? (
                                    <img src={imgUrl} alt={code} className={`${imgMaxClass} max-w-full object-contain`} />
                                  ) : (
                                    <div className="text-center text-slate-400 text-[11px] p-3">
                                      {ex.receiptFileId ? 'PDF/문서 첨부됨 (별도 인쇄)' : '영수증 이미지 미첨부'}
                                    </div>
                                  )}
                                </div>

                                {/* 영수증 하단 요약: 현지통화 우선 + 환율 추정 원화 병기 */}
                                <div className="mt-1.5 pt-1.5 border-t border-slate-200 text-[10.5px] space-y-0.5">
                                  <div className="flex justify-between items-baseline gap-2 font-bold text-slate-900">
                                    <span className="truncate">{ex.merchant}</span>
                                    <span className={`shrink-0 ${isForeign ? 'text-blue-900' : 'text-slate-900'}`}>
                                      {isForeign
                                        ? formatCurrency(ex.amountOriginal, ex.currency)
                                        : formatKrw(ex.amountKrw)}
                                    </span>
                                  </div>
                                  {isForeign && (
                                    <div className="flex justify-between text-[10px] text-slate-600">
                                      <span>환율 ×{ex.exchangeRate}</span>
                                      <span className="font-semibold">
                                        {ex.krwManualOverride
                                          ? `확정 ${formatKrw(ex.amountKrw)}`
                                          : `추정 ${formatKrw(ex.amountKrw)}`}
                                      </span>
                                    </div>
                                  )}
                                  <div className="text-[10px] text-slate-600 truncate">
                                    {EXPENSE_CATEGORY_LABELS[ex.category]} · {SETTLEMENT_TYPE_LABELS[ex.settlementType]}
                                    {ex.cardLabel ? ` (${ex.cardLabel})` : ''}
                                  </div>
                                  <div className="text-[10px] text-slate-500 truncate">
                                    지출자: {memberName(ex.tripMemberId)}
                                    {ex.purpose ? ` · ${ex.purpose}` : ''}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};
