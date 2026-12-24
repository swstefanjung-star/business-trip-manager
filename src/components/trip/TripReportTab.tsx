import React, { useState } from 'react';
import { Check, FileCheck2, FileText, Printer, RefreshCw, Sparkles } from 'lucide-react';
import { EXPENSE_CATEGORY_LABELS, ExpenseCategory, REGION_GRADE_LABELS, TripBundle } from '../../types/trip';
import { buildTripReportAiPrompt } from '../../utils/aiPromptCopy';
import { calcTripDaysNights, formatKrw } from '../../utils/format';
import { HiAirReportForm } from './HiAirReportForm';

interface Props {
  bundle: TripBundle;
  onChangeBundle: (next: TripBundle) => Promise<void>;
  onGoMembers?: () => void;
}

export const TripReportTab: React.FC<Props> = ({ bundle, onChangeBundle, onGoMembers }) => {
  const [viewMode, setViewMode] = useState<'official' | 'detailed'>('official');
  const [copied, setCopied] = useState(false);

  const settleableExpenses = bundle.expenses.filter((e) => e.settlementType !== 'company_direct');
  const corpTotal = settleableExpenses
    .filter((e) => e.settlementType === 'corporate_card')
    .reduce((s, e) => s + e.amountKrw, 0);
  const personalTotal = settleableExpenses
    .filter((e) => e.settlementType === 'personal_card' || e.settlementType === 'personal_cash')
    .reduce((s, e) => s + e.amountKrw, 0);
  const allowanceTotal = bundle.allowances.reduce((s, a) => s + a.totalKrw, 0);
  const grandTotal = corpTotal + personalTotal + allowanceTotal;
  const { days, nights } = calcTripDaysNights(bundle.trip.startDate, bundle.trip.endDate);

  const byCategory = (Object.keys(EXPENSE_CATEGORY_LABELS) as ExpenseCategory[])
    .map((cat) => {
      const rows = settleableExpenses.filter((e) => e.category === cat);
      return {
        cat,
        label: EXPENSE_CATEGORY_LABELS[cat],
        count: rows.length,
        totalKrw: rows.reduce((s, r) => s + r.amountKrw, 0),
      };
    })
    .filter((x) => x.count > 0);

  const handleAutoCompile = async () => {
    const dailyHighlights = [...bundle.schedules]
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
      .map((s) => `- ${s.date} ${s.startTime}~${s.endTime} | ${s.title}${s.location ? ` (${s.location})` : ''}`)
      .join('\n');

    const meetingOutcomes = bundle.meetingMinutes
      .map((m) => `■ ${m.title} (${m.date})\n${m.decisions || m.discussion || '(결정사항 미기재)'}`)
      .join('\n\n');

    const followUpPlan = bundle.meetingMinutes
      .flatMap((m) =>
        m.actionItems.map(
          (a) => `- [${a.done ? '완료' : '진행'}] ${a.text} (담당: ${a.assignee || '미정'}, 기한: ${a.dueDate || '미정'})`
        )
      )
      .join('\n');

    await onChangeBundle({
      ...bundle,
      report: {
        ...bundle.report,
        summary:
          bundle.report.summary ||
          `${bundle.trip.destinationCountry} ${bundle.trip.destinationCity} (${bundle.trip.organization}) 출장을 통해 ${bundle.trip.purpose} 업무를 완료하였습니다.`,
        dailyHighlights: dailyHighlights || bundle.report.dailyHighlights,
        meetingOutcomes: meetingOutcomes || bundle.report.meetingOutcomes,
        followUpPlan: followUpPlan || bundle.report.followUpPlan,
        updatedAt: new Date().toISOString(),
      },
    });
  };

  const handleCopyPrompt = async () => {
    await navigator.clipboard.writeText(buildTripReportAiPrompt(bundle));
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const updateReport = async (patch: Partial<TripBundle['report']>) => {
    await onChangeBundle({
      ...bundle,
      report: {
        ...bundle.report,
        ...patch,
        updatedAt: new Date().toISOString(),
      },
    });
  };

  return (
    <div className="space-y-4">
      {/* 양식 모드 전환 바 (AD-018 공식 양식 vs 상세 요약) */}
      <div className="flex flex-wrap items-center gap-2 no-print">
        <button
          type="button"
          onClick={() => setViewMode('official')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
            viewMode === 'official'
              ? 'bg-blue-700 text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <FileCheck2 className="w-3.5 h-3.5" />
          공식 출장보고서 양식 (AD-018)
        </button>
        <button
          type="button"
          onClick={() => setViewMode('detailed')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
            viewMode === 'detailed'
              ? 'bg-blue-700 text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          상세 보고서 (경비 요약 포함)
        </button>
      </div>

      {viewMode === 'official' ? (
        <HiAirReportForm bundle={bundle} onChangeBundle={onChangeBundle} onGoMembers={onGoMembers} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void handleAutoCompile()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            일정·회의록·경비 자동 취합
          </button>
          <button
            onClick={() => void handleCopyPrompt()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-purple-50 text-purple-800 border border-purple-200 hover:bg-purple-100"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
            {copied ? '복사됨! 무료 AI에 붙여넣기' : 'AI 다듬기 프롬프트 복사 (0원)'}
          </button>
          <select
            value={bundle.report.status}
            onChange={(e) => void updateReport({ status: e.target.value as 'draft' | 'completed' })}
            className="text-xs px-2.5 py-2 border border-slate-300 rounded-lg bg-white font-semibold"
          >
            <option value="draft">작성중</option>
            <option value="completed">보고서 작성 완료</option>
          </select>
        </div>
        <button
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-slate-900 text-white hover:bg-slate-800"
        >
          <Printer className="w-3.5 h-3.5" />
          결과보고서 A4 인쇄 / PDF 저장
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-6 print-container space-y-5 text-xs">
        <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900">출 장 결 과 보 고 서</h2>
            <p className="text-slate-500 mt-1">
              작성일: {new Date().toISOString().slice(0, 10)} · 문서번호: {bundle.application.documentNo || '-'}
            </p>
          </div>
          <table className="text-[11px] border border-slate-400 text-center">
            <tbody>
              <tr className="bg-slate-50">
                <td className="border border-slate-400 px-3 py-1">보고자</td>
                <td className="border border-slate-400 px-3 py-1">팀장</td>
                <td className="border border-slate-400 px-3 py-1">본부장</td>
              </tr>
              <tr>
                <td className="border border-slate-400 h-10 w-14" />
                <td className="border border-slate-400 h-10 w-14" />
                <td className="border border-slate-400 h-10 w-14" />
              </tr>
            </tbody>
          </table>
        </div>

        {/* 1. 출장 개요 */}
        <table className="w-full border-collapse border border-slate-300">
          <tbody>
            <tr>
              <th className="bg-slate-50 border border-slate-300 px-3 py-2 w-28 text-left">출장명</th>
              <td className="border border-slate-300 px-3 py-2 font-bold" colSpan={3}>
                {bundle.trip.title}
              </td>
            </tr>
            <tr>
              <th className="bg-slate-50 border border-slate-300 px-3 py-2 text-left">기간</th>
              <td className="border border-slate-300 px-3 py-2">
                {bundle.trip.startDate} ~ {bundle.trip.endDate} ({nights}박 {days}일)
              </td>
              <th className="bg-slate-50 border border-slate-300 px-3 py-2 w-28 text-left">방문지 / 기관</th>
              <td className="border border-slate-300 px-3 py-2">
                {bundle.trip.destinationCountry} {bundle.trip.destinationCity} ({REGION_GRADE_LABELS[bundle.trip.regionGrade]}) ·{' '}
                {bundle.trip.organization}
              </td>
            </tr>
            <tr>
              <th className="bg-slate-50 border border-slate-300 px-3 py-2 text-left">출장자 ({bundle.members.length}명)</th>
              <td className="border border-slate-300 px-3 py-2" colSpan={3}>
                {bundle.members.map((m) => `${m.nameKr} (${m.department} ${m.rank})`).join(', ') || '미등록'}
              </td>
            </tr>
          </tbody>
        </table>

        {/* 2. 경비 집행 요약 (법인/개인실비/제수당 + 분류별) */}
        <div className="print-avoid-break space-y-2">
          <h3 className="font-bold text-slate-900">1. 출장 경비 집행 요약</h3>
          <table className="w-full border-collapse border border-slate-300 text-center">
            <thead className="bg-slate-50">
              <tr>
                <th className="border border-slate-300 px-2.5 py-1.5">법인카드 정산분</th>
                <th className="border border-slate-300 px-2.5 py-1.5">개인 실비 (카드/현금)</th>
                <th className="border border-slate-300 px-2.5 py-1.5">직급별 제수당</th>
                <th className="border border-slate-300 px-2.5 py-1.5 bg-slate-100">총 출장 경비</th>
              </tr>
            </thead>
            <tbody className="font-bold">
              <tr>
                <td className="border border-slate-300 px-2.5 py-2">{formatKrw(corpTotal)}</td>
                <td className="border border-slate-300 px-2.5 py-2">{formatKrw(personalTotal)}</td>
                <td className="border border-slate-300 px-2.5 py-2">{formatKrw(allowanceTotal)}</td>
                <td className="border border-slate-300 px-2.5 py-2 bg-slate-100">{formatKrw(grandTotal)}</td>
              </tr>
            </tbody>
          </table>
          {byCategory.length > 0 && (
            <div className="flex flex-wrap gap-2 text-[11px] text-slate-600">
              <span className="font-semibold text-slate-700">분류별 실비:</span>
              {byCategory.map((c) => (
                <span key={c.cat} className="px-2 py-0.5 rounded bg-slate-100">
                  {c.label} {formatKrw(c.totalKrw)} ({c.count}건)
                </span>
              ))}
            </div>
          )}
        </div>

        {/* 3~6. 서술 섹션 (화면 textarea + 인쇄 시 잘림 없는 div) */}
        <div className="space-y-3">
          {[
            { key: 'summary' as const, label: '2. 출장 종합 요약', rows: 3 },
            { key: 'dailyHighlights' as const, label: '3. 일자별 주요 수행 내역', rows: 5 },
            { key: 'meetingOutcomes' as const, label: '4. 회의별 핵심 성과 및 결정 사항', rows: 5 },
            { key: 'followUpPlan' as const, label: '5. 후속 조치 계획 (Action Items)', rows: 4 },
            { key: 'issuesAndSuggestions' as const, label: '6. 이슈 및 건의사항', rows: 3 },
          ].map((sec) => (
            <div key={sec.key} className="print-avoid-break">
              <label className="block font-bold text-slate-900 mb-1">{sec.label}</label>
              <textarea
                rows={sec.rows}
                value={bundle.report[sec.key]}
                onChange={(e) => void updateReport({ [sec.key]: e.target.value })}
                className="no-print w-full p-2.5 border border-slate-300 rounded-lg"
              />
              <div className="hidden print-only whitespace-pre-wrap border border-slate-300 p-2.5 rounded min-h-[40px]">
                {bundle.report[sec.key] || '-'}
              </div>
            </div>
          ))}
        </div>
          </div>
        </>
      )}
    </div>
  );
};
