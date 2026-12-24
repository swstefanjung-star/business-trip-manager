import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  Coins,
  CreditCard,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import {
  AllowancePolicy,
  EXPENSE_CATEGORY_LABELS,
  ExpenseCategory,
  ExpenseItem,
  REGION_GRADE_LABELS,
  SETTLEMENT_TYPE_LABELS,
  SettlementStatus,
  SettlementType,
  TripAllowanceItem,
  TripBundle,
} from '../../types/trip';
import { getFileBlob, saveFileBlob } from '../../services/storage/localDb';
import { buildAutoAllowanceForMember, computeAllowanceTotalKrw, findMatchingPolicy } from '../../utils/allowanceCalc';
import { fetchFreeExchangeRateToKrw } from '../../utils/exchangeRate';
import { calcTripDaysNights, formatBytes, formatCurrency, formatKrw, uid } from '../../utils/format';
import { compressImageFile } from '../../utils/imageCompress';

interface Props {
  bundle: TripBundle;
  policies: AllowancePolicy[];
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
  onChangeBundle,
  onPreviewFile,
}) => {
  const [sub, setSub] = useState<'all' | 'corp' | 'personal' | 'allowances' | 'print'>('all');
  const [memberFilter, setMemberFilter] = useState<string>('all');
  const [printMode, setPrintMode] = useState<'corp' | 'personal' | 'all'>('personal');
  const [gridCols, setGridCols] = useState<2 | 4>(4);
  const [rateMsg, setRateMsg] = useState('');
  const [receiptUrls, setReceiptUrls] = useState<Record<string, string>>({});

  // 신규/수정 경비 입력 폼
  const [editingExpId, setEditingExpId] = useState<string | null>(null);
  const [form, setForm] = useState({
    date: bundle.trip.startDate,
    settlementType: 'corporate_card' as SettlementType,
    tripMemberId: bundle.members[0]?.id || '',
    category: 'meal' as ExpenseCategory,
    merchant: '',
    currency: bundle.trip.defaultCurrency || 'KRW',
    amountOriginal: 0,
    exchangeRate: bundle.trip.defaultExchangeRate || 1,
    krwManualOverride: false,
    manualAmountKrw: 0,
    cardLabel: '법인 #4821',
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

  const corpExpenses = bundle.expenses.filter((e) => e.settlementType === 'corporate_card');
  const personalExpenses = bundle.expenses.filter((e) => e.settlementType !== 'corporate_card');

  const corpTotal = corpExpenses.reduce((s, e) => s + e.amountKrw, 0);
  const personalTotal = personalExpenses.reduce((s, e) => s + e.amountKrw, 0);
  const allowanceTotal = bundle.allowances.reduce((s, a) => s + a.totalKrw, 0);
  const grandTotal = corpTotal + personalTotal + allowanceTotal;
  const netCompanyPayout = Math.max(0, personalTotal + allowanceTotal - (bundle.trip.advancePaymentKrw || 0));

  const corpMissingReceipts = corpExpenses.filter((e) => e.receiptStatus === 'missing').length;
  const personalMissingReceipts = personalExpenses.filter((e) => e.receiptStatus === 'missing').length;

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

  // 경비 분류별 소계
  const byCategory = (Object.keys(EXPENSE_CATEGORY_LABELS) as ExpenseCategory[])
    .map((cat) => {
      const rows = bundle.expenses.filter((e) => e.category === cat);
      return {
        category: cat,
        label: EXPENSE_CATEGORY_LABELS[cat],
        count: rows.length,
        corpKrw: rows.filter((r) => r.settlementType === 'corporate_card').reduce((s, r) => s + r.amountKrw, 0),
        personalKrw: rows.filter((r) => r.settlementType !== 'corporate_card').reduce((s, r) => s + r.amountKrw, 0),
        totalKrw: rows.reduce((s, r) => s + r.amountKrw, 0),
      };
    })
    .filter((x) => x.count > 0);

  // 출장자별(개인별) 최종 지급액 산출
  const perMemberPayouts = bundle.members.map((m) => {
    const pReal = personalExpenses.filter((e) => e.tripMemberId === m.id).reduce((s, e) => s + e.amountKrw, 0);
    const allow = bundle.allowances.filter((a) => a.tripMemberId === m.id).reduce((s, a) => s + a.totalKrw, 0);
    return {
      member: m,
      personalRealKrw: pReal,
      allowanceKrw: allow,
      totalPayoutKrw: pReal + allow,
    };
  });

  // 숙박비 한도 초과 여부 체크
  const { nights } = calcTripDaysNights(bundle.trip.startDate, bundle.trip.endDate);
  const totalLodgingExpenseKrw = bundle.expenses
    .filter((e) => e.category === 'lodging')
    .reduce((s, e) => s + e.amountKrw, 0);
  const totalLodgingCapKrw = bundle.members.reduce((sum, m) => {
    const pol = findMatchingPolicy(policies, m.rank, bundle.trip.regionGrade);
    if (!pol || pol.lodgingAllowance <= 0) return sum;
    const rate = pol.currency === 'KRW' ? 1 : pol.currency === bundle.trip.defaultCurrency ? bundle.trip.defaultExchangeRate : 1380;
    return sum + pol.lodgingAllowance * Math.max(1, nights) * rate;
  }, 0);
  const lodgingCapExceeded = totalLodgingCapKrw > 0 && totalLodgingExpenseKrw > totalLodgingCapKrw;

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

  const resetForm = () => {
    setEditingExpId(null);
    setForm({
      date: bundle.trip.startDate,
      settlementType: 'corporate_card',
      tripMemberId: bundle.members[0]?.id || '',
      category: 'meal',
      merchant: '',
      currency: bundle.trip.defaultCurrency || 'KRW',
      amountOriginal: 0,
      exchangeRate: bundle.trip.defaultExchangeRate || 1,
      krwManualOverride: false,
      manualAmountKrw: 0,
      cardLabel: '법인 #4821',
      approvalNo: '',
      attendees: '',
      purpose: '',
      settlementStatus: 'draft',
      pendingFile: null,
    });
  };

  const startEditExpense = (ex: ExpenseItem) => {
    setEditingExpId(ex.id);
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
      receiptStatus: receiptFileId ? 'attached' : existing?.receiptStatus || 'missing',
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
    const rebuilt = bundle.members.map((m) => {
      const existing = bundle.allowances.find((a) => a.tripMemberId === m.id);
      return buildAutoAllowanceForMember(bundle.trip, m, policies, existing);
    });
    await onChangeBundle({ ...bundle, allowances: rebuilt });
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

  const displayedExpenses = (sub === 'corp' ? corpExpenses : sub === 'personal' ? personalExpenses : bundle.expenses).filter(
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

  return (
    <div className="space-y-4">
      {/* 상단 요약 카드 5종 */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 no-print">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-[11px] text-slate-500 font-semibold flex items-center gap-1">
            <CreditCard className="w-3.5 h-3.5 text-slate-600" /> 법인카드 정산분
          </div>
          <div className="text-lg font-bold text-slate-900 mt-1">{formatKrw(corpTotal)}</div>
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
          <div className="text-[11px] text-slate-500 mt-0.5">
            {personalExpenses.length}건 ·{' '}
            <span className={personalMissingReceipts > 0 ? 'text-amber-700 font-semibold' : 'text-emerald-700'}>
              미첨부 {personalMissingReceipts}건
            </span>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-indigo-200 p-3.5">
          <div className="text-[11px] text-indigo-700 font-semibold flex items-center gap-1">
            <Coins className="w-3.5 h-3.5" /> 직급별 제수당
          </div>
          <div className="text-lg font-bold text-indigo-900 mt-1">{formatKrw(allowanceTotal)}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{bundle.allowances.length}명 산정됨</div>
        </div>
        <div className="bg-emerald-50 rounded-xl border border-emerald-200 p-3.5">
          <div className="text-[11px] text-emerald-800 font-bold">회사 지급 예정 (실비+제수당)</div>
          <div className="text-lg font-extrabold text-emerald-900 mt-1">{formatKrw(netCompanyPayout)}</div>
          <div className="text-[11px] text-emerald-700 mt-0.5">
            {bundle.trip.advancePaymentKrw > 0
              ? `가지급금 ${formatKrw(bundle.trip.advancePaymentKrw)} 차감`
              : '개인 환급 + 제수당 합계'}
          </div>
        </div>
        <div className="col-span-2 lg:col-span-1 bg-slate-900 text-white rounded-xl p-3.5">
          <div className="text-[11px] text-slate-300 font-semibold">출장 총 경비</div>
          <div className="text-lg font-extrabold mt-1">{formatKrw(grandTotal)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">법인 + 개인실비 + 제수당</div>
        </div>
      </div>

      {/* 숙박비 한도 초과 경고 */}
      {lodgingCapExceeded && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-2.5 flex items-center gap-2 text-xs text-amber-900 no-print">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
          <span>
            숙박비 실비 합계(<strong>{formatKrw(totalLodgingExpenseKrw)}</strong>)가 회사 직급별 기준 상한액 추정치(
            <strong>{formatKrw(totalLodgingCapKrw)}</strong>)를 초과했습니다. 사유서를 결과보고서에 기재하세요.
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

      {/* 서브 탭 + 지출자 필터 */}
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'all', label: `전체 실비 (${bundle.expenses.length})` },
            { id: 'corp', label: `법인카드 정산 (${corpExpenses.length})` },
            { id: 'personal', label: `개인 실비·환급 (${personalExpenses.length})` },
            { id: 'allowances', label: `직급별 제수당 (${bundle.allowances.length}명)` },
            { id: 'print', label: '증빙서류 A4 출력 / PDF' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setSub(t.id as typeof sub)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                sub === t.id
                  ? t.id === 'print'
                    ? 'bg-slate-900 text-white'
                    : 'bg-blue-700 text-white'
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
            className="text-xs px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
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
        <div className="space-y-4 no-print">
          <form onSubmit={handleSubmitExpense} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  {editingExpId ? '경비·영수증 항목 수정 중' : '영수증 촬영 · 경비 등록 (자동 압축)'}
                </h3>
                {editingExpId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 text-slate-600"
                  >
                    <X className="w-3 h-3" /> 수정 취소
                  </button>
                )}
              </div>
              <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-semibold cursor-pointer hover:bg-blue-100">
                <Camera className="w-3.5 h-3.5" />
                {form.pendingFile ? `선택됨: ${form.pendingFile.name}` : '영수증 촬영 / 파일 선택'}
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => setForm({ ...form, pendingFile: e.target.files?.[0] || null })}
                />
              </label>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
              <select
                value={form.settlementType}
                onChange={(e) => setForm({ ...form, settlementType: e.target.value as SettlementType })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
              >
                <option value="corporate_card">법인카드 정산분</option>
                <option value="personal_card">개인카드 (환급용)</option>
                <option value="personal_cash">개인현금 (환급용)</option>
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
                      exchangeRate: e.target.value === 'KRW' ? 1 : bundle.trip.defaultExchangeRate,
                    })
                  }
                  className="px-2 py-1.5 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="KRW">KRW</option>
                  <option value="JPY">JPY</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                  <option value="CNY">CNY</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder="결제 금액"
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
                  <span className="font-bold text-slate-800 ml-auto">{formatKrw(previewKrw)}</span>
                )}
              </div>
            </div>

            {form.settlementType === 'corporate_card' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-slate-50 p-2.5 rounded-lg">
                <input
                  placeholder="법인카드 별칭/뒷4자리 (예: 법인 #4821)"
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

          {/* 실비 내역 테이블 */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2.5">결제일</th>
                  <th className="px-3 py-2.5">정산 구분</th>
                  <th className="px-3 py-2.5">분류 / 가맹점</th>
                  <th className="px-3 py-2.5">지출자</th>
                  <th className="px-3 py-2.5 text-right">결제액 / KRW</th>
                  <th className="px-3 py-2.5">상태</th>
                  <th className="px-3 py-2.5">영수증 증빙</th>
                  <th className="px-3 py-2.5 text-right">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedExpenses.map((ex) => (
                  <tr key={ex.id} className={editingExpId === ex.id ? 'bg-blue-50/70' : 'hover:bg-slate-50'}>
                    <td className="px-3 py-2.5 whitespace-nowrap">{ex.date}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full font-semibold ${
                          ex.settlementType === 'corporate_card'
                            ? 'bg-slate-100 text-slate-800'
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
                      <div className="font-bold text-slate-900">
                        {formatKrw(ex.amountKrw)}
                        {ex.krwManualOverride && (
                          <span className="ml-1 text-[10px] text-blue-700 font-normal">(확정)</span>
                        )}
                      </div>
                      {ex.currency !== 'KRW' && (
                        <div className="text-[10px] text-slate-500">
                          {formatCurrency(ex.amountOriginal, ex.currency)} (×{ex.exchangeRate})
                        </div>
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
                ))}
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
              <div className="font-bold text-emerald-900">출장자별 회사 지급액 (실비+제수당)</div>
              {perMemberPayouts.length === 0 ? (
                <div className="text-slate-400">출장자 미등록</div>
              ) : (
                perMemberPayouts.map((p) => (
                  <div key={p.member.id} className="flex justify-between border-b border-slate-100 pb-1">
                    <span>
                      {p.member.nameKr} ({p.member.rank})
                    </span>
                    <strong className="text-emerald-800">{formatKrw(p.totalPayoutKrw)}</strong>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4. 직급별 제수당 산정표 */}
      {sub === 'allowances' && (
        <div className="space-y-4 no-print">
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                직급별 제수당 자동 산정 · 지역등급: {REGION_GRADE_LABELS[bundle.trip.regionGrade]}
              </h3>
              <p className="text-slate-500 mt-0.5">
                [회사 기준표]의 직급별 단가와 출장 기간을 기준으로 자동 산정됩니다. 법인카드 식대/숙박 결제 시 차감 일수를 조정하세요.
              </p>
            </div>
            <button
              onClick={() => void handleRecalcAllowances()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-700 text-white font-semibold hover:bg-indigo-800"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              회사 기준표로 재계산
            </button>
          </div>

          <div className="space-y-3">
            {bundle.allowances.map((a) => (
              <div key={a.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">{memberName(a.tripMemberId)}</span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 font-semibold">
                      {a.nightsCount}박 {a.daysCount}일 · {a.currency} (환율 {a.exchangeRate})
                    </span>
                  </div>
                  <div className="text-base font-extrabold text-indigo-900">{formatKrw(a.totalKrw)}</div>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5">
                  <div>
                    <label className="text-[11px] text-slate-500">일비 단가 ({a.currency}/일)</label>
                    <input
                      type="number"
                      value={a.dailyUnit}
                      onChange={(e) => void handleUpdateAllowance(a.id, { dailyUnit: Number(e.target.value) || 0 })}
                      className="w-full px-2 py-1 border border-slate-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500">식비 단가 ({a.currency}/일)</label>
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
                    <label className="text-[11px] text-slate-500">식비 차감일수 (법인식대 등)</label>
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
            ))}
          </div>
        </div>
      )}

      {/* 5. A4 증빙서류 출력 (법인카드 / 개인+제수당 / 통합) */}
      {sub === 'print' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-slate-700">출력 양식:</span>
              {[
                { id: 'corp', label: '① 법인카드 정산서 + 영수증 철' },
                { id: 'personal', label: '② 개인 실비·제수당 지급 신청서 + 영수증 철' },
                { id: 'all', label: '③ 통합 출장 경비 정산서' },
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
              <select
                value={gridCols}
                onChange={(e) => setGridCols(Number(e.target.value) as 2 | 4)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white ml-2"
              >
                <option value={4}>영수증 대지: A4당 4장 (2×2)</option>
                <option value={2}>영수증 대지: A4당 2장 (크게)</option>
              </select>
            </div>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
            >
              <Printer className="w-4 h-4" />
              A4 인쇄 / PDF 저장 (0원)
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-6 print-container space-y-6 text-xs">
            <div className="border-b-2 border-slate-900 pb-3 flex justify-between items-end">
              <div>
                <h2 className="text-xl font-extrabold text-slate-900">
                  {printMode === 'corp'
                    ? '출장 법인카드 사용내역 정산서'
                    : printMode === 'personal'
                      ? '출장 개인경비(실비) 및 제수당 지급 신청서'
                      : '출장 경비 통합 정산서'}
                </h2>
                <p className="text-slate-600 mt-1">
                  출장명: <strong>{bundle.trip.title}</strong> ({bundle.trip.startDate} ~ {bundle.trip.endDate}) · 인원 {bundle.members.length}명
                </p>
              </div>
              <div className="text-right text-[11px] text-slate-500">출력일: {new Date().toISOString().slice(0, 10)}</div>
            </div>

            {/* 요약 총괄표 */}
            <table className="w-full border-collapse border border-slate-300">
              <thead className="bg-slate-100">
                <tr>
                  {(printMode === 'corp' || printMode === 'all') && (
                    <th className="border border-slate-300 px-3 py-2">법인카드 사용 합계</th>
                  )}
                  {(printMode === 'personal' || printMode === 'all') && (
                    <>
                      <th className="border border-slate-300 px-3 py-2">개인 실비(카드/현금)</th>
                      <th className="border border-slate-300 px-3 py-2">직급별 제수당 합계</th>
                      <th className="border border-slate-300 px-3 py-2">가지급금 차감</th>
                      <th className="border border-slate-300 px-3 py-2 bg-emerald-50">회사 지급(환급) 총액</th>
                    </>
                  )}
                  {printMode === 'all' && <th className="border border-slate-300 px-3 py-2 bg-slate-200">출장 총 경비</th>}
                </tr>
              </thead>
              <tbody className="text-center font-bold text-sm">
                <tr>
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
                  {printMode === 'all' && (
                    <td className="border border-slate-300 px-3 py-2 bg-slate-100">{formatKrw(grandTotal)}</td>
                  )}
                </tr>
              </tbody>
            </table>

            {/* 출장자별 지급 요약 (개인/통합 모드) */}
            {(printMode === 'personal' || printMode === 'all') && perMemberPayouts.length > 0 && (
              <div className="print-avoid-break">
                <h3 className="font-bold text-slate-900 mb-1.5">■ 출장자별 개인 지급(환급+제수당) 합계</h3>
                <table className="w-full border-collapse border border-slate-300 text-[11px]">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="border border-slate-300 px-2 py-1.5">성명 (직급)</th>
                      <th className="border border-slate-300 px-2 py-1.5">소속</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">개인 실비 환급</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">직급별 제수당</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right bg-emerald-50">개인 지급 총액</th>
                    </tr>
                  </thead>
                  <tbody>
                    {perMemberPayouts.map((p) => (
                      <tr key={p.member.id}>
                        <td className="border border-slate-300 px-2 py-1.5 font-semibold">
                          {p.member.nameKr} ({p.member.rank})
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5">{p.member.department}</td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right">{formatKrw(p.personalRealKrw)}</td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right">{formatKrw(p.allowanceKrw)}</td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right font-bold bg-emerald-50">
                          {formatKrw(p.totalPayoutKrw)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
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

            {/* 영수증 증빙 부착 대지 (A4 페이지 분할) */}
            {(() => {
              const targetRows =
                printMode === 'corp'
                  ? corpExpenses.map((ex, i) => ({ ex, code: `법인-${String(i + 1).padStart(2, '0')}` }))
                  : printMode === 'personal'
                    ? personalExpenses.map((ex, i) => ({ ex, code: `개인-${String(i + 1).padStart(2, '0')}` }))
                    : [
                        ...corpExpenses.map((ex, i) => ({ ex, code: `법인-${String(i + 1).padStart(2, '0')}` })),
                        ...personalExpenses.map((ex, i) => ({ ex, code: `개인-${String(i + 1).padStart(2, '0')}` })),
                      ];
              return (
                <div className="print-break-before space-y-3">
                  <h3 className="text-base font-extrabold text-slate-900 border-b border-slate-800 pb-1">
                    증빙 영수증 부착 대지 ({targetRows.length}건)
                  </h3>
                  <div className={`grid gap-4 ${gridCols === 4 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                    {targetRows.map(({ ex, code }) => {
                      const imgUrl = ex.receiptFileId ? receiptUrls[ex.receiptFileId] : undefined;
                      return (
                        <div
                          key={ex.id}
                          className="border border-slate-300 rounded-lg p-2.5 flex flex-col justify-between print-avoid-break bg-white"
                        >
                          <div className="bg-slate-50 border border-dashed border-slate-200 rounded flex items-center justify-center min-h-[210px] max-h-[340px] overflow-hidden p-1">
                            {imgUrl ? (
                              <img src={imgUrl} alt={code} className="max-h-[320px] max-w-full object-contain" />
                            ) : (
                              <div className="text-center text-slate-400 text-[11px] p-4">
                                {ex.receiptFileId ? 'PDF/문서 첨부됨 (별도 인쇄)' : '영수증 이미지 미첨부 (촬영/업로드 필요)'}
                              </div>
                            )}
                          </div>
                          <div className="mt-2 pt-2 border-t border-slate-200 text-[11px] space-y-0.5">
                            <div className="flex justify-between font-bold text-slate-900">
                              <span>
                                [{code}] {ex.merchant}
                              </span>
                              <span>{formatKrw(ex.amountKrw)}</span>
                            </div>
                            <div className="text-slate-600">
                              {ex.date} · {EXPENSE_CATEGORY_LABELS[ex.category]} · {SETTLEMENT_TYPE_LABELS[ex.settlementType]}
                              {ex.cardLabel ? ` (${ex.cardLabel})` : ''}
                            </div>
                            <div className="text-slate-500">
                              지출자: {memberName(ex.tripMemberId)} · 현지액: {formatCurrency(ex.amountOriginal, ex.currency)}
                              {ex.purpose ? ` · ${ex.purpose}` : ''}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};
