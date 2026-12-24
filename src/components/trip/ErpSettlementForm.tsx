import React, { useState } from 'react';
import {
  BookmarkCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileSpreadsheet,
  Printer,
  RefreshCw,
} from 'lucide-react';
import { ErpExpenseGroup, ErpSettlementMeta, TripBundle } from '../../types/trip';
import {
  ERP_EXPENSE_GROUPS,
  ERP_NO_CORP_CARD_LABEL,
  buildErpDetailRows,
  buildErpDetailsCsv,
  buildErpDetailsTsv,
  buildErpMasterCsv,
  buildErpSummaryRows,
  buildErpSummaryTsv,
  downloadUtf8Csv,
  getCurrencyDisplayName,
  resolveErpHeaderValues,
} from '../../utils/erpSettlement';
import { calcTripDaysNights, formatKrw } from '../../utils/format';

interface Props {
  bundle: TripBundle;
  onChangeBundle: (next: TripBundle) => Promise<void>;
  onGoAddExpense?: () => void;
}

const ERP_DEFAULTS_STORAGE_KEY = 'tripflow_erp_defaults_v1';

interface SavedErpDefaults {
  authorCode?: string;
  authorName?: string;
  authorDeptCode?: string;
  authorDeptName?: string;
  activityCenterCode?: string;
  activityCenterName?: string;
  accountCode?: string;
  accountName?: string;
  vatAccountCode?: string;
  vatAccountName?: string;
  contraAccountCode?: string;
  contraAccountName?: string;
}

function loadSavedErpDefaults(): SavedErpDefaults | null {
  try {
    const raw = localStorage.getItem(ERP_DEFAULTS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedErpDefaults) : null;
  } catch {
    return null;
  }
}

export const ErpSettlementForm: React.FC<Props> = ({ bundle, onChangeBundle, onGoAddExpense }) => {
  const [showExtended, setShowExtended] = useState(false);
  const [copyMsg, setCopyMsg] = useState('');

  const erp = bundle.trip.settlementMeta?.erp || {};
  const header = resolveErpHeaderValues(bundle);
  const detailRows = buildErpDetailRows(bundle);
  const summaryRows = buildErpSummaryRows(bundle, detailRows, header);
  const { days, nights } = calcTripDaysNights(bundle.trip.startDate, bundle.trip.endDate);

  const totalKrw = summaryRows.reduce((s, r) => s + r.amountKrw, 0);
  const totalAmount = summaryRows.reduce((s, r) => s + r.amount, 0);
  const corpSumKrw = detailRows
    .filter((r) => r.settlementType === 'corporate_card')
    .reduce((s, r) => s + r.amountKrw, 0);
  const personalSumKrw = detailRows
    .filter((r) => r.settlementType !== 'corporate_card')
    .reduce((s, r) => s + r.amountKrw, 0);

  const updateErp = async (patch: Partial<ErpSettlementMeta>) => {
    await onChangeBundle({
      ...bundle,
      trip: {
        ...bundle.trip,
        settlementMeta: {
          ...(bundle.trip.settlementMeta || {}),
          erp: {
            ...erp,
            ...patch,
          },
        },
      },
    });
  };

  const updateAdvanceKrw = async (amount: number) => {
    await onChangeBundle({
      ...bundle,
      trip: {
        ...bundle.trip,
        advancePaymentKrw: Math.max(0, amount),
      },
    });
  };

  const updateExpenseCardNumber = async (expenseId: string, cardLabel: string) => {
    await onChangeBundle({
      ...bundle,
      expenses: bundle.expenses.map((ex) =>
        ex.id === expenseId ? { ...ex, cardLabel } : ex
      ),
    });
  };

  const updateExpenseRemark = async (expenseId: string, remark: string) => {
    await updateErp({
      expenseRemarkOverrides: {
        ...(erp.expenseRemarkOverrides || {}),
        [expenseId]: remark,
      },
    });
  };

  const updateExpenseGroup = async (expenseId: string, group: ErpExpenseGroup) => {
    await updateErp({
      expenseGroupOverrides: {
        ...(erp.expenseGroupOverrides || {}),
        [expenseId]: group,
      },
    });
  };

  const updateCategoryCalcNote = async (group: ErpExpenseGroup, text: string) => {
    await updateErp({
      categoryCalcNotes: {
        ...(erp.categoryCalcNotes || {}),
        [group]: text,
      },
    });
  };

  const updateCategoryProvided = async (group: ErpExpenseGroup, text: string) => {
    await updateErp({
      categoryProvidedText: {
        ...(erp.categoryProvidedText || {}),
        [group]: text,
      },
    });
  };

  const flashMsg = (msg: string) => {
    setCopyMsg(msg);
    setTimeout(() => setCopyMsg(''), 3000);
  };

  const handleAutoFill = async () => {
    const leader = bundle.members.find((m) => m.role === 'leader') || bundle.members[0];
    const isDomestic = bundle.trip.regionGrade === 'domestic';
    const hasCorp = bundle.expenses.some((e) => e.settlementType === 'corporate_card');
    const saved = loadSavedErpDefaults();

    await updateErp({
      applicationNo: bundle.application.documentNo || erp.applicationNo || '',
      tripTypeName: isDomestic ? '국내출장' : '해외출장',
      detailInfoName:
        bundle.trip.regionGrade === 'overseas_a'
          ? '해외 특별지역'
          : bundle.trip.regionGrade === 'overseas_b'
            ? '해외 일반지역'
            : bundle.trip.regionGrade === 'overseas_c'
              ? '해외 기타지역'
              : '국내 출장',
      authorName: leader?.nameKr || saved?.authorName || header.authorName,
      authorDeptName: leader?.department || saved?.authorDeptName || header.authorDeptName,
      authorCode: erp.authorCode || saved?.authorCode || '',
      authorDeptCode: erp.authorDeptCode || saved?.authorDeptCode || '',
      activityCenterCode: erp.activityCenterCode || saved?.activityCenterCode || '',
      activityCenterName: erp.activityCenterName || saved?.activityCenterName || '',
      accountCode: erp.accountCode || saved?.accountCode || '',
      accountName: erp.accountName || saved?.accountName || '',
      vatAccountCode: erp.vatAccountCode || saved?.vatAccountCode || '',
      vatAccountName: erp.vatAccountName || saved?.vatAccountName || '',
      contraAccountCode: erp.contraAccountCode || saved?.contraAccountCode || '',
      contraAccountName: erp.contraAccountName || saved?.contraAccountName || '',
      travelerName: bundle.members.map((m) => `${m.nameKr}${m.rank ? ` ${m.rank}` : ''}`).join(', '),
      travelerDeptName: leader?.department || saved?.authorDeptName || header.travelerDeptName,
      destination: [bundle.trip.destinationCountry, bundle.trip.destinationCity].filter(Boolean).join(' '),
      visitCompany: bundle.trip.organization || header.visitCompany,
      purpose: bundle.application.purposeDetail || bundle.trip.purpose || header.purpose,
      domesticOverseas: isDomestic ? '국내' : '해외',
      domesticOverseasCode: isDomestic ? '1' : '2',
      useCorpCard: hasCorp,
      hasAttachment: bundle.files.length > 0 || bundle.expenses.some((e) => Boolean(e.receiptFileId)),
    });
    flashMsg('출장·임직원·경비 데이터에서 ERP 항목을 자동 채웠습니다.');
  };

  const handleSaveAsMyDefaults = () => {
    const payload: SavedErpDefaults = {
      authorCode: header.authorCode,
      authorName: header.authorName,
      authorDeptCode: header.authorDeptCode,
      authorDeptName: header.authorDeptName,
      activityCenterCode: header.activityCenterCode,
      activityCenterName: header.activityCenterName,
      accountCode: header.accountCode,
      accountName: header.accountName,
      vatAccountCode: header.vatAccountCode,
      vatAccountName: header.vatAccountName,
      contraAccountCode: header.contraAccountCode,
      contraAccountName: header.contraAccountName,
    };
    try {
      localStorage.setItem(ERP_DEFAULTS_STORAGE_KEY, JSON.stringify(payload));
      flashMsg('내 ERP 기본값(작성부서·활동센터·계정과목)이 이 기기에 저장되었습니다.');
    } catch {
      flashMsg('기본값 저장에 실패했습니다.');
    }
  };

  const handleCopyDetailsTsv = async (withHeader: boolean) => {
    const tsv = buildErpDetailsTsv(detailRows, withHeader);
    await navigator.clipboard.writeText(tsv);
    flashMsg(
      withHeader
        ? `세부내역 ${detailRows.length}건(헤더 포함)을 복사했습니다. 엑셀/ERP에 Ctrl+V 하세요.`
        : `세부내역 ${detailRows.length}건을 복사했습니다. ERP 시트 첫 셀에 Ctrl+V 하세요.`
    );
  };

  const handleCopySummaryTsv = async () => {
    const tsv = buildErpSummaryTsv(summaryRows, true);
    await navigator.clipboard.writeText(tsv);
    flashMsg('출장비 4구분 요약표를 복사했습니다.');
  };

  const safeTripSlug = `${bundle.trip.startDate || 'trip'}_${(bundle.trip.destinationCity || bundle.trip.title || 'erp').replace(/[^\w가-힣-]+/g, '_')}`;

  const handleDownloadMasterCsv = () => {
    const csv = buildErpMasterCsv(bundle, header, summaryRows);
    downloadUtf8Csv(`출장경비정산서_hiair_49컬럼_${safeTripSlug}.csv`, csv);
    flashMsg('ERP 49개 전체 컬럼 CSV를 다운로드했습니다.');
  };

  const handleDownloadDetailsCsv = () => {
    const csv = buildErpDetailsCsv(detailRows);
    downloadUtf8Csv(`출장비_세부내역_${safeTripSlug}.csv`, csv);
    flashMsg('출장비 세부내역 CSV를 다운로드했습니다.');
  };

  return (
    <div className="space-y-4 text-xs">
      {/* 상단 ERP 도구 모음 */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2.5 no-print">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-extrabold text-sm text-slate-900 flex items-center gap-1.5">
              <FileSpreadsheet className="w-4 h-4 text-blue-700" />
              ERP 출장경비정산서 (출장경비정산서_hiair 양식)
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              회사 ERP 입력 화면과 동일한 구조(상단 49개 컬럼 · 좌측 4구분 출장비 · 우측 세부내역)로 자동 집계하고 복사·CSV 내보내기를 지원합니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleAutoFill()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-semibold hover:bg-blue-100"
            >
              <RefreshCw className="w-3.5 h-3.5" /> 출장정보 자동 채우기
            </button>
            <button
              type="button"
              onClick={handleSaveAsMyDefaults}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-50 text-slate-700 border border-slate-300 font-semibold hover:bg-slate-100"
              title="작성부서·활동센터·계정과목을 이 기기 기본값으로 기억"
            >
              <BookmarkCheck className="w-3.5 h-3.5" /> 내 ERP 기본값 저장
            </button>
          </div>
        </div>

        {/* 복사 / 엑셀 내보내기 버튼 줄 */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => void handleCopyDetailsTsv(false)}
            disabled={detailRows.length === 0}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-bold hover:bg-emerald-800 disabled:opacity-40"
          >
            <Copy className="w-3.5 h-3.5" /> 세부내역 복사 (ERP 붙여넣기용)
          </button>
          <button
            type="button"
            onClick={() => void handleCopyDetailsTsv(true)}
            disabled={detailRows.length === 0}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-300 font-semibold hover:bg-emerald-100 disabled:opacity-40"
          >
            <Copy className="w-3.5 h-3.5" /> 세부내역 복사 (헤더 포함)
          </button>
          <button
            type="button"
            onClick={() => void handleCopySummaryTsv()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-900 border border-indigo-200 font-semibold hover:bg-indigo-100"
          >
            <Copy className="w-3.5 h-3.5" /> 출장비 4구분 요약 복사
          </button>
          <button
            type="button"
            onClick={handleDownloadDetailsCsv}
            disabled={detailRows.length === 0}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-800 font-semibold hover:bg-slate-50 disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" /> 세부내역 CSV
          </button>
          <button
            type="button"
            onClick={handleDownloadMasterCsv}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-800 font-semibold hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" /> ERP 49컬럼 CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 ml-auto"
          >
            <Printer className="w-3.5 h-3.5" /> 인쇄 / PDF
          </button>
        </div>

        {copyMsg && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-200 font-semibold">
            <Check className="w-3.5 h-3.5" /> {copyMsg}
          </div>
        )}
      </div>

      {/* ERP 본문 영역 (인쇄 지원) */}
      <div className="print-container space-y-4">
        {/* 1. ERP 상단 마스터 입력 폼 (출장경비정산서_hiair 동일 배치) */}
        <div className="bg-white rounded-xl border border-slate-300 overflow-hidden">
          <div className="bg-slate-100 border-b border-slate-300 px-4 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-slate-800">출장경비정산서_hiair — 기본 정보</div>
            <div className="text-[11px] text-slate-600 flex items-center gap-3">
              <span>
                법인카드 합계: <strong className="text-slate-900">{formatKrw(corpSumKrw)}</strong>
              </span>
              <span>
                법인카드 미사용(개인/제수당):{' '}
                <strong className="text-blue-800">{formatKrw(personalSumKrw)}</strong>
              </span>
              <span>
                ERP 총원화금액: <strong className="text-emerald-800">{formatKrw(totalKrw)}</strong>
              </span>
            </div>
          </div>

          <div className="p-4 space-y-2.5">
            {/* Row 1: 신청서No | 출장구분* | 상세정보 */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <label className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-semibold text-slate-600">신청서No</span>
                <input
                  value={header.applicationNo}
                  onChange={(e) => void updateErp({ applicationNo: e.target.value })}
                  placeholder="자동/직접 입력"
                  className="flex-1 min-w-0 px-2.5 py-1.5 border border-slate-300 rounded bg-slate-50"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-bold text-red-700">출장구분</span>
                <input
                  value={header.tripTypeName}
                  onChange={(e) => void updateErp({ tripTypeName: e.target.value })}
                  placeholder="예: 해외출장 / 국내출장"
                  className="flex-1 min-w-0 px-2.5 py-1.5 border border-sky-300 rounded bg-sky-50/60"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-semibold text-slate-600">상세정보</span>
                <input
                  value={header.detailInfoName}
                  onChange={(e) => void updateErp({ detailInfoName: e.target.value })}
                  placeholder="예: 해외 특별지역 / 일반지역"
                  className="flex-1 min-w-0 px-2.5 py-1.5 border border-sky-300 rounded bg-sky-50/60"
                />
              </label>
            </div>

            {/* Row 2: 작성자 | 작성부서 | 활동센터 */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <label className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-semibold text-slate-600">작성자</span>
                <input
                  value={header.authorName}
                  onChange={(e) => void updateErp({ authorName: e.target.value })}
                  placeholder="작성자명"
                  className="flex-1 min-w-0 px-2.5 py-1.5 border border-sky-300 rounded bg-sky-50/60"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-semibold text-slate-600">작성부서</span>
                <input
                  value={header.authorDeptName}
                  onChange={(e) => void updateErp({ authorDeptName: e.target.value })}
                  placeholder="예: 기획팀 기획파트"
                  className="flex-1 min-w-0 px-2.5 py-1.5 border border-sky-300 rounded bg-sky-50/60"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-semibold text-slate-600">활동센터</span>
                <input
                  value={header.activityCenterName}
                  onChange={(e) => void updateErp({ activityCenterName: e.target.value })}
                  placeholder="예: [판관]공통"
                  className="flex-1 min-w-0 px-2.5 py-1.5 border border-sky-300 rounded bg-sky-50/60"
                />
              </label>
            </div>

            {/* Row 3: 출장기간* (박/일) | 출장인원 | 출장명령서No */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <div className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-bold text-red-700">출장기간</span>
                <div className="flex-1 min-w-0 flex items-center gap-1 text-[11px]">
                  <span className="px-2 py-1.5 border border-slate-300 rounded bg-slate-50 font-mono">
                    {bundle.trip.startDate || '-'}
                  </span>
                  <span>~</span>
                  <span className="px-2 py-1.5 border border-slate-300 rounded bg-slate-50 font-mono">
                    {bundle.trip.endDate || '-'}
                  </span>
                  <span className="ml-1 font-bold text-slate-800 whitespace-nowrap">
                    {nights}박 {days}일
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-semibold text-slate-600">출장인원</span>
                <div className="flex-1 flex items-center gap-1.5">
                  <span className="px-3 py-1.5 border border-slate-300 rounded bg-slate-50 font-bold text-right w-20">
                    {bundle.members.length}
                  </span>
                  <span className="text-slate-600">명</span>
                </div>
              </div>
              <label className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-semibold text-slate-600">출장명령서No</span>
                <input
                  value={header.orderNo}
                  onChange={(e) => void updateErp({ orderNo: e.target.value })}
                  placeholder="예: 202611110002"
                  className="flex-1 min-w-0 px-2.5 py-1.5 border border-slate-300 rounded bg-slate-50 font-mono"
                />
              </label>
            </div>

            {/* Row 4: 출장지 | 프로젝트번호* | 출장업체* (코드 + 업체명) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <label className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-semibold text-slate-600">출장지</span>
                <input
                  value={header.destination}
                  onChange={(e) => void updateErp({ destination: e.target.value })}
                  placeholder="국가 / 도시"
                  className="flex-1 min-w-0 px-2.5 py-1.5 border border-sky-300 rounded bg-sky-50/60"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-bold text-red-700">프로젝트번호</span>
                <input
                  value={header.projectNo}
                  onChange={(e) => void updateErp({ projectNo: e.target.value })}
                  placeholder="ERP 프로젝트번호 입력"
                  className="flex-1 min-w-0 px-2.5 py-1.5 border border-sky-300 rounded bg-sky-50/60 font-mono"
                />
              </label>
              <div className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-bold text-red-700">출장업체</span>
                <div className="flex-1 min-w-0 flex gap-1">
                  <input
                    value={header.visitCompanyCode}
                    onChange={(e) => void updateErp({ visitCompanyCode: e.target.value })}
                    placeholder="코드"
                    className="w-20 px-2 py-1.5 border border-sky-300 rounded bg-sky-50/60 font-mono"
                  />
                  <input
                    value={header.visitCompany}
                    onChange={(e) => void updateErp({ visitCompany: e.target.value })}
                    placeholder="출장업체명"
                    className="flex-1 min-w-0 px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                  />
                </div>
              </div>
            </div>

            {/* Row 5: 출장자 */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <label className="md:col-span-2 flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-semibold text-slate-600">출장자</span>
                <input
                  value={header.travelerName}
                  onChange={(e) => void updateErp({ travelerName: e.target.value })}
                  placeholder="출장자 전원 (예: 홍길동 부장, 김철수 과장)"
                  className="flex-1 min-w-0 px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-semibold text-slate-600">출장부서</span>
                <input
                  value={header.travelerDeptName}
                  onChange={(e) => void updateErp({ travelerDeptName: e.target.value })}
                  placeholder="출장부서명"
                  className="flex-1 min-w-0 px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                />
              </label>
            </div>

            {/* Row 6: 출장목적 */}
            <label className="flex items-start gap-2">
              <span className="w-24 shrink-0 text-right font-semibold text-slate-600 pt-1.5">출장목적</span>
              <textarea
                rows={2}
                value={header.purpose}
                onChange={(e) => void updateErp({ purpose: e.target.value })}
                placeholder="출장 목적을 입력하세요."
                className="flex-1 min-w-0 px-2.5 py-1.5 border border-slate-300 rounded bg-white resize-y"
              />
            </label>

            {/* Row 7: 가지급금 | 법인카드사용여부 | 제공항목 (식사/숙박/차량) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 items-center">
              <label className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-semibold text-slate-600">가지급금</span>
                <input
                  type="number"
                  value={bundle.trip.advancePaymentKrw || 0}
                  onChange={(e) => void updateAdvanceKrw(Number(e.target.value) || 0)}
                  className="flex-1 min-w-0 px-2.5 py-1.5 border border-slate-300 rounded bg-white text-right font-mono"
                />
              </label>
              <div className="flex items-center gap-2 pl-2 md:pl-6">
                <label className="inline-flex items-center gap-1.5 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={header.useCorpCard}
                    onChange={(e) => void updateErp({ useCorpCard: e.target.checked })}
                    className="w-4 h-4 accent-blue-700"
                  />
                  법인카드사용여부
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-3 pl-2 md:pl-0">
                <span className="font-semibold text-slate-600">제공항목:</span>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={header.mealProvided}
                    onChange={(e) => void updateErp({ mealProvided: e.target.checked })}
                    className="accent-blue-700"
                  />
                  식사제공
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={header.lodgingProvided}
                    onChange={(e) => void updateErp({ lodgingProvided: e.target.checked })}
                    className="accent-blue-700"
                  />
                  숙박제공
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={header.vehicleProvided}
                    onChange={(e) => void updateErp({ vehicleProvided: e.target.checked })}
                    className="accent-blue-700"
                  />
                  차량제공
                </label>
              </div>
            </div>

            {/* Row 8: 계정과목 | 상대계정 | 지급요청일 */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <label className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-semibold text-slate-600">계정과목</span>
                <input
                  value={header.accountName}
                  onChange={(e) => void updateErp({ accountName: e.target.value })}
                  placeholder="예: 여비교통비(판관)"
                  className="flex-1 min-w-0 px-2.5 py-1.5 border border-slate-300 rounded bg-slate-50"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-semibold text-slate-600">상대계정</span>
                <input
                  value={header.contraAccountName}
                  onChange={(e) => void updateErp({ contraAccountName: e.target.value })}
                  placeholder="예: 미지급금 / 보통예금"
                  className="flex-1 min-w-0 px-2.5 py-1.5 border border-slate-300 rounded bg-slate-50"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-right font-semibold text-slate-600">지급요청일</span>
                <input
                  type="date"
                  value={header.paymentRequestDate}
                  onChange={(e) => void updateErp({ paymentRequestDate: e.target.value })}
                  className="flex-1 min-w-0 px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                />
              </label>
            </div>

            {/* 접기/펼치기: 49개 전체 ERP 회계/전표/코드 확장 컬럼 */}
            <div className="pt-2 border-t border-slate-100 no-print">
              <button
                type="button"
                onClick={() => setShowExtended((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 hover:text-blue-700"
              >
                {showExtended ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                ERP 추가 회계·전표·코드 항목 (49개 전체 컬럼 편집) {showExtended ? '접기' : '펼치기'}
              </button>

              {showExtended && (
                <div className="mt-3 p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">작성일</span>
                      <input
                        type="date"
                        value={header.draftDate}
                        onChange={(e) => void updateErp({ draftDate: e.target.value })}
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">전표번호</span>
                      <input
                        value={header.slipNo}
                        onChange={(e) => void updateErp({ slipNo: e.target.value })}
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">전표내부코드</span>
                      <input
                        value={header.slipInternalCode}
                        onChange={(e) => void updateErp({ slipInternalCode: e.target.value })}
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">내부코드</span>
                      <input
                        value={header.internalCode}
                        onChange={(e) => void updateErp({ internalCode: e.target.value })}
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                      />
                    </label>

                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">국내외구분</span>
                      <select
                        value={header.domesticOverseas}
                        onChange={(e) =>
                          void updateErp({
                            domesticOverseas: e.target.value,
                            domesticOverseasCode: e.target.value === '국내' ? '1' : '2',
                          })
                        }
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white"
                      >
                        <option value="해외">해외</option>
                        <option value="국내">국내</option>
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">국내외구분코드</span>
                      <input
                        value={header.domesticOverseasCode}
                        onChange={(e) => void updateErp({ domesticOverseasCode: e.target.value })}
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">통화 / 통화명</span>
                      <div className="flex gap-1">
                        <select
                          value={header.currencyCode}
                          onChange={(e) => {
                            const code = e.target.value;
                            void updateErp({
                              currencyCode: code,
                              currencyName: getCurrencyDisplayName(code),
                              exchangeRate: code === 'KRW' ? 1 : bundle.trip.defaultExchangeRate || 1400,
                            });
                          }}
                          className="w-20 px-1.5 py-1 border border-slate-300 rounded bg-white"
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
                          value={header.currencyName}
                          onChange={(e) => void updateErp({ currencyName: e.target.value })}
                          className="flex-1 min-w-0 px-2 py-1 border border-slate-300 rounded bg-white"
                        />
                      </div>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">환율</span>
                      <input
                        type="number"
                        step="0.01"
                        value={header.exchangeRate}
                        onChange={(e) => void updateErp({ exchangeRate: Number(e.target.value) || 1 })}
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white text-right font-mono"
                      />
                    </label>

                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">부가세계정명</span>
                      <input
                        value={header.vatAccountName}
                        onChange={(e) => void updateErp({ vatAccountName: e.target.value })}
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">부가세계정 (코드)</span>
                      <input
                        value={header.vatAccountCode}
                        onChange={(e) => void updateErp({ vatAccountCode: e.target.value })}
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">관리항목</span>
                      <input
                        value={header.managementItem}
                        onChange={(e) => void updateErp({ managementItem: e.target.value })}
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white"
                      />
                    </label>
                    <label className="space-y-0.5 flex flex-col justify-end pb-1">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={header.hasAttachment}
                          onChange={(e) => void updateErp({ hasAttachment: e.target.checked })}
                          className="accent-blue-700"
                        />
                        첨부파일여부 ({header.hasAttachment ? 'Y' : 'N'})
                      </span>
                    </label>

                    {/* ERP 코드 매핑 행 */}
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">작성자 코드</span>
                      <input
                        value={header.authorCode}
                        onChange={(e) => void updateErp({ authorCode: e.target.value })}
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">작성부서 코드</span>
                      <input
                        value={header.authorDeptCode}
                        onChange={(e) => void updateErp({ authorDeptCode: e.target.value })}
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">출장자 코드</span>
                      <input
                        value={header.travelerCode}
                        onChange={(e) => void updateErp({ travelerCode: e.target.value })}
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">출장부서 코드</span>
                      <input
                        value={header.travelerDeptCode}
                        onChange={(e) => void updateErp({ travelerDeptCode: e.target.value })}
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                      />
                    </label>

                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">출장구분 코드</span>
                      <input
                        value={header.tripTypeCode}
                        onChange={(e) => void updateErp({ tripTypeCode: e.target.value })}
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">상세정보 코드</span>
                      <input
                        value={header.detailInfoCode}
                        onChange={(e) => void updateErp({ detailInfoCode: e.target.value })}
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">활동센터 코드</span>
                      <input
                        value={header.activityCenterCode}
                        onChange={(e) => void updateErp({ activityCenterCode: e.target.value })}
                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-600">계정과목 / 상대계정 코드</span>
                      <div className="flex gap-1">
                        <input
                          value={header.accountCode}
                          onChange={(e) => void updateErp({ accountCode: e.target.value })}
                          placeholder="계정코드"
                          className="w-1/2 px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                        />
                        <input
                          value={header.contraAccountCode}
                          onChange={(e) => void updateErp({ contraAccountCode: e.target.value })}
                          placeholder="상대코드"
                          className="w-1/2 px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                        />
                      </div>
                    </label>
                  </div>

                  <label className="block space-y-0.5">
                    <span className="text-[11px] text-slate-600">내용및일정</span>
                    <textarea
                      rows={2}
                      value={header.contentAndSchedule}
                      onChange={(e) => void updateErp({ contentAndSchedule: e.target.value })}
                      placeholder="주요 출장 내용 및 일정 요약"
                      className="w-full px-2 py-1 border border-slate-300 rounded bg-white"
                    />
                  </label>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 2. 하단 분할 그리드: 좌측 ○ 출장비 (4구분) | 우측 ○ 출장비 세부내역 */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* 좌측: ○ 출장비 */}
          <div className="lg:col-span-5 bg-white rounded-xl border border-slate-300 overflow-hidden">
            <div className="bg-slate-100 border-b border-slate-300 px-3.5 py-2 flex items-center justify-between">
              <span className="font-bold text-slate-800">○ 출장비 (ERP 4구분 자동 집계)</span>
              <span className="text-[11px] text-slate-500">통화: {header.currencyCode}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead className="bg-slate-50 text-slate-700 border-b border-slate-300">
                  <tr>
                    <th className="border-r border-slate-200 px-2 py-1.5 text-center w-8">#</th>
                    <th className="border-r border-slate-200 px-2 py-1.5 text-left">출장비구분명</th>
                    <th className="border-r border-slate-200 px-2 py-1.5 text-right">금액</th>
                    <th className="border-r border-slate-200 px-2 py-1.5 text-right">원화금액</th>
                    <th className="border-r border-slate-200 px-2 py-1.5 text-left">계산내역</th>
                    <th className="px-2 py-1.5 text-left">제공항목명</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {summaryRows.map((row, idx) => (
                    <tr key={row.group} className="bg-sky-50/40 hover:bg-sky-50/80">
                      <td className="border-r border-slate-200 px-2 py-1.5 text-center text-slate-500 bg-slate-50">
                        {idx + 1}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 font-bold text-slate-900 whitespace-nowrap">
                        {row.group}
                        {row.count > 0 && (
                          <span className="ml-1 text-[10px] font-normal text-slate-500">({row.count})</span>
                        )}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-right font-mono whitespace-nowrap">
                        {row.amount.toLocaleString()}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-right font-mono font-bold whitespace-nowrap">
                        {row.amountKrw.toLocaleString()}
                      </td>
                      <td className="border-r border-slate-200 px-1.5 py-1">
                        <input
                          value={row.calcNote}
                          onChange={(e) => void updateCategoryCalcNote(row.group, e.target.value)}
                          placeholder="메모"
                          className="w-full min-w-[70px] px-1.5 py-0.5 bg-white/80 border border-transparent focus:border-blue-400 rounded text-[11px]"
                        />
                      </td>
                      <td className="px-1.5 py-1">
                        <input
                          value={row.providedText}
                          onChange={(e) => void updateCategoryProvided(row.group, e.target.value)}
                          placeholder="-"
                          className="w-full min-w-[60px] px-1.5 py-0.5 bg-white/80 border border-transparent focus:border-blue-400 rounded text-[11px]"
                        />
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-100 font-extrabold text-slate-900 border-t-2 border-slate-300">
                    <td className="border-r border-slate-200 px-2 py-2 text-center" colSpan={2}>
                      합 계
                    </td>
                    <td className="border-r border-slate-200 px-2 py-2 text-right font-mono">
                      {totalAmount.toLocaleString()}
                    </td>
                    <td className="border-r border-slate-200 px-2 py-2 text-right font-mono text-emerald-900">
                      {totalKrw.toLocaleString()}
                    </td>
                    <td className="px-2 py-2 text-[11px] font-normal text-slate-600" colSpan={2}>
                      {bundle.allowances.length > 0 && !header.includeAllowanceInEtc
                        ? `※ 제수당 ${formatKrw(bundle.allowances.reduce((s, a) => s + a.totalKrw, 0))} 별도`
                        : ''}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* 우측: ○ 출장비 세부내역 */}
          <div className="lg:col-span-7 bg-white rounded-xl border border-slate-300 overflow-hidden">
            <div className="bg-slate-100 border-b border-slate-300 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-800">
                ○ 출장비 세부내역 ({detailRows.length}건)
              </span>
              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer no-print">
                <input
                  type="checkbox"
                  checked={header.includeAllowanceInEtc}
                  onChange={(e) => void updateErp({ includeAllowanceInEtc: e.target.checked })}
                  className="accent-blue-700"
                />
                직급별 제수당을 &apos;기타&apos; 세부내역에 포함
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead className="bg-slate-50 text-slate-700 border-b border-slate-300">
                  <tr>
                    <th className="border-r border-slate-200 px-2 py-1.5 text-center w-8">#</th>
                    <th className="border-r border-slate-200 px-2 py-1.5 text-center whitespace-nowrap">사용일자</th>
                    <th className="border-r border-slate-200 px-2 py-1.5 text-right whitespace-nowrap">금액</th>
                    <th className="border-r border-slate-200 px-2 py-1.5 text-left whitespace-nowrap">카드번호</th>
                    <th className="border-r border-slate-200 px-2 py-1.5 text-left">비고</th>
                    <th className="px-2 py-1.5 text-center whitespace-nowrap">출장비구분</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {detailRows.map((row, idx) => (
                    <tr key={row.rowKey} className="hover:bg-slate-50">
                      <td className="border-r border-slate-200 px-2 py-1.5 text-center text-slate-500 bg-slate-50">
                        {idx + 1}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-center font-mono whitespace-nowrap">
                        {row.useDate}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-right font-mono font-bold whitespace-nowrap">
                        {row.amountKrw.toLocaleString()}
                      </td>
                      <td className="border-r border-slate-200 px-1.5 py-1 whitespace-nowrap">
                        {row.sourceType === 'expense' && row.settlementType === 'corporate_card' && row.expenseId ? (
                          <input
                            value={
                              bundle.expenses.find((e) => e.id === row.expenseId)?.cardLabel || ''
                            }
                            onChange={(e) => void updateExpenseCardNumber(row.expenseId!, e.target.value)}
                            placeholder="법인카드번호 입력"
                            className="w-36 px-1.5 py-0.5 border border-slate-200 focus:border-blue-500 rounded font-mono text-[11px] bg-white"
                          />
                        ) : (
                          <span className="text-[11px] text-slate-600 px-1">{ERP_NO_CORP_CARD_LABEL}</span>
                        )}
                      </td>
                      <td className="border-r border-slate-200 px-1.5 py-1">
                        {row.sourceType === 'expense' && row.expenseId ? (
                          <input
                            value={row.remark}
                            onChange={(e) => void updateExpenseRemark(row.expenseId!, e.target.value)}
                            className="w-full min-w-[140px] px-1.5 py-0.5 border border-transparent focus:border-blue-400 rounded text-[11px] bg-white"
                          />
                        ) : (
                          <span className="text-[11px] text-indigo-800 font-semibold px-1">{row.remark}</span>
                        )}
                      </td>
                      <td className="px-1.5 py-1 text-center whitespace-nowrap">
                        {row.sourceType === 'expense' && row.expenseId ? (
                          <select
                            value={row.group}
                            onChange={(e) =>
                              void updateExpenseGroup(row.expenseId!, e.target.value as ErpExpenseGroup)
                            }
                            className="px-1.5 py-0.5 border border-slate-300 rounded bg-white text-[11px] font-semibold"
                          >
                            {ERP_EXPENSE_GROUPS.map((g) => (
                              <option key={g} value={g}>
                                {g}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[11px] font-semibold">
                            {row.group}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {detailRows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        <div>등록된 출장 경비 내역이 없습니다.</div>
                        {onGoAddExpense && (
                          <button
                            type="button"
                            onClick={onGoAddExpense}
                            className="mt-2 px-3 py-1.5 rounded-lg bg-blue-700 text-white font-semibold hover:bg-blue-800 no-print"
                          >
                            실비 경비 등록하러 가기
                          </button>
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
