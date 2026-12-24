import React from 'react';
import { Check, Download, Printer, RefreshCw, Sparkles, Users } from 'lucide-react';
import { TripBundle, TripReport } from '../../types/trip';
import { buildTripReportAiPrompt } from '../../utils/aiPromptCopy';
import { calcTripDaysNights } from '../../utils/format';

interface Props {
  bundle: TripBundle;
  onChangeBundle: (next: TripBundle) => Promise<void>;
  onGoMembers?: () => void;
}

function formatKoreanYmd(ymd: string): string {
  if (!ymd) return '20   년   월   일';
  const [y, m, d] = ymd.split('-');
  if (!y || !m || !d) return ymd;
  return `${y} 년 ${Number(m)} 월 ${Number(d)} 일`;
}

function spaceKoreanName(name: string): string {
  const trimmed = (name || '').trim();
  if (/^[가-힣]{2,4}$/.test(trimmed)) {
    return trimmed.split('').join(' ');
  }
  return trimmed;
}

function escapeHtml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '<br/>');
}

export function buildOfficialAd018Body(bundle: TripBundle): string {
  const sections: string[] = [];

  // 1. 출장 배경 및 목적
  const bgLines: string[] = [];
  if (bundle.trip.purpose?.trim()) {
    bgLines.push(bundle.trip.purpose.trim());
  } else if (bundle.report.summary?.trim()) {
    bgLines.push(bundle.report.summary.trim());
  } else {
    bgLines.push(`${bundle.trip.destinationCountry} ${bundle.trip.destinationCity} 출장 업무 수행`);
  }
  sections.push(`1. 출장 배경 및 목적\n${bgLines.join('\n')}`);

  // 2. 주요 내용 (회의록·일정·기존 요약 자동 취합)
  const mainLines: string[] = [];
  if (bundle.report.meetingOutcomes?.trim()) {
    mainLines.push(bundle.report.meetingOutcomes.trim());
  } else if (bundle.meetingMinutes.length > 0) {
    for (const m of bundle.meetingMinutes) {
      const detail = m.decisions?.trim() || m.discussion?.trim() || m.agenda?.trim() || '';
      mainLines.push(`- ${m.title}${m.date ? ` (${m.date})` : ''}${detail ? `\n  ${detail}` : ''}`);
    }
  }
  if (bundle.report.dailyHighlights?.trim()) {
    mainLines.push(bundle.report.dailyHighlights.trim());
  } else if (bundle.schedules.length > 0 && mainLines.length === 0) {
    const sorted = [...bundle.schedules].sort((a, b) =>
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`)
    );
    for (const s of sorted) {
      mainLines.push(`- ${s.date} ${s.startTime || ''} ${s.title}${s.location ? ` (${s.location})` : ''}`.trim());
    }
  }
  sections.push(`2. 주요 내용\n${mainLines.length > 0 ? mainLines.join('\n') : '(주요 수행 및 협의 내용을 입력하세요)'}`);

  // 3. 후속 조치 및 차기 일정
  const followLines: string[] = [];
  if (bundle.report.followUpPlan?.trim()) {
    followLines.push(bundle.report.followUpPlan.trim());
  } else {
    const actions = bundle.meetingMinutes.flatMap((m) =>
      m.actionItems.map(
        (a) => `- [${a.done ? '완료' : '진행'}] ${a.text}${a.assignee ? ` (담당: ${a.assignee})` : ''}${a.dueDate ? ` ~${a.dueDate}` : ''}`
      )
    );
    if (actions.length > 0) followLines.push(...actions);
  }
  if (bundle.report.issuesAndSuggestions?.trim()) {
    followLines.push(bundle.report.issuesAndSuggestions.trim());
  }
  sections.push(
    `3. 후속 조치 및 차기 일정\n${followLines.length > 0 ? followLines.join('\n') : '(향후 추진 계획 또는 차기 일정을 입력하세요)'}`
  );

  return sections.join('\n\n');
}

export const HiAirReportForm: React.FC<Props> = ({ bundle, onChangeBundle, onGoMembers }) => {
  const [copiedPrompt, setCopiedPrompt] = React.useState(false);

  const rep = bundle.report;
  const leader = bundle.members.find((m) => m.role === 'leader') || bundle.members[0];
  const { days, nights } = calcTripDaysNights(bundle.trip.startDate, bundle.trip.endDate);

  const destinationDisplay =
    rep.destinationDisplay ??
    (bundle.trip.organization || `${bundle.trip.destinationCountry} ${bundle.trip.destinationCity}`.trim());
  const reportDate = rep.reportDate ?? new Date().toISOString().slice(0, 10);
  const reporterName = rep.reporterName ?? leader?.nameKr ?? '';
  const formCode = rep.formCode || 'AD-018';
  const companyFooter = rep.companyFooter || 'HI AIR Korea Co., Ltd.';
  const officialBody =
    rep.officialBody !== undefined ? rep.officialBody : buildOfficialAd018Body(bundle);

  // 출장자 표 열 개수: 공식 양식 기본 4칸, 4명 초과 시 자동 확장
  const colCount = Math.max(4, bundle.members.length);
  const memberSlots = Array.from({ length: colCount }, (_, idx) => bundle.members[idx] || null);

  const updateReport = async (patch: Partial<TripReport>) => {
    await onChangeBundle({
      ...bundle,
      report: {
        ...rep,
        ...patch,
        updatedAt: new Date().toISOString(),
      },
    });
  };

  const handleAutoCompileOfficial = async () => {
    const compiled = buildOfficialAd018Body(bundle);
    await updateReport({
      destinationDisplay:
        bundle.trip.organization || `${bundle.trip.destinationCountry} ${bundle.trip.destinationCity}`.trim(),
      reporterName: leader?.nameKr || reporterName,
      reportDate: rep.reportDate || new Date().toISOString().slice(0, 10),
      officialBody: compiled,
      summary:
        rep.summary ||
        `${bundle.trip.destinationCountry} ${bundle.trip.destinationCity} (${bundle.trip.organization || ''}) 출장 결과 보고`,
    });
  };

  const handleCopyPrompt = async () => {
    await navigator.clipboard.writeText(buildTripReportAiPrompt(bundle));
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2500);
  };

  // Word(.doc) 파일로 AD-018 양식 그대로 내보내기
  const handleDownloadWordDoc = () => {
    const deptCells = memberSlots
      .map((m) => `<td style="border:1px solid #000;padding:6px;text-align:center;">${escapeHtml(m?.department || '')}</td>`)
      .join('');
    const rankCells = memberSlots
      .map((m) => `<td style="border:1px solid #000;padding:6px;text-align:center;">${escapeHtml(m?.rank || '')}</td>`)
      .join('');
    const nameCells = memberSlots
      .map((m) => `<td style="border:1px solid #000;padding:6px;text-align:center;font-weight:bold;">${escapeHtml(m?.nameKr || '')}</td>`)
      .join('');

    const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="ko">
<head>
<meta charset="utf-8" />
<title>출장보고서_${escapeHtml(bundle.trip.title)}</title>
<style>
  @page { size: A4 portrait; margin: 18mm 16mm; }
  body { font-family: 'Malgun Gothic', '맑은 고딕', sans-serif; color: #000; font-size: 10.5pt; }
  table { border-collapse: collapse; width: 100%; }
</style>
</head>
<body>
<table style="border:1.5px solid #000;width:100%;border-collapse:collapse;">
  <tr>
    <td rowspan="3" colspan="2" style="border-right:1px solid #000;text-align:center;vertical-align:middle;font-size:20pt;font-weight:bold;letter-spacing:8px;padding:12px;">출 장 보 고 서</td>
    <td rowspan="3" style="border-right:1px solid #000;border-bottom:1px solid #000;width:28px;text-align:center;vertical-align:middle;font-weight:bold;font-size:9.5pt;">결<br/><br/>재</td>
    <td style="border:1px solid #000;text-align:center;padding:4px;font-size:9.5pt;">작 &nbsp; 성</td>
    <td style="border:1px solid #000;text-align:center;padding:4px;font-size:9.5pt;">검 &nbsp; 토</td>
    <td style="border:1px solid #000;text-align:center;padding:4px;font-size:9.5pt;">검 &nbsp; 토</td>
    <td style="border:1px solid #000;text-align:center;padding:4px;font-size:9.5pt;">승 &nbsp; 인</td>
  </tr>
  <tr>
    <td style="border:1px solid #000;height:56px;"></td>
    <td style="border:1px solid #000;height:56px;"></td>
    <td style="border:1px solid #000;height:56px;"></td>
    <td style="border:1px solid #000;height:56px;"></td>
  </tr>
  <tr>
    <td style="border:1px solid #000;text-align:center;padding:2px;font-size:9pt;">/</td>
    <td style="border:1px solid #000;text-align:center;padding:2px;font-size:9pt;">/</td>
    <td style="border:1px solid #000;text-align:center;padding:2px;font-size:9pt;">/</td>
    <td style="border:1px solid #000;text-align:center;padding:2px;font-size:9pt;">/</td>
  </tr>
  <tr>
    <td colspan="${3 + colCount}" style="height:28px;border-bottom:1px solid #000;">&nbsp;</td>
  </tr>
  <tr>
    <td rowspan="3" style="border:1px solid #000;width:78px;text-align:center;vertical-align:middle;font-weight:bold;">출 장 지</td>
    <td rowspan="3" style="border:1px solid #000;width:165px;text-align:center;vertical-align:middle;font-weight:bold;padding:8px;">${escapeHtml(destinationDisplay)}</td>
    <td style="border:1px solid #000;width:62px;text-align:center;padding:6px;">부 &nbsp; 서</td>
    ${deptCells}
  </tr>
  <tr>
    <td style="border:1px solid #000;text-align:center;padding:6px;">직 &nbsp; 위</td>
    ${rankCells}
  </tr>
  <tr>
    <td style="border:1px solid #000;text-align:center;padding:6px;">성 &nbsp; 명</td>
    ${nameCells}
  </tr>
  <tr>
    <td style="border:1px solid #000;text-align:center;vertical-align:middle;font-weight:bold;padding:12px 6px;">출장기간</td>
    <td colspan="${2 + colCount}" style="border:1px solid #000;padding:12px 18px;line-height:1.9;">
      ${escapeHtml(formatKoreanYmd(bundle.trip.startDate))} 부터 &nbsp;&nbsp;&nbsp; ( ${nights} ) 박<br/>
      ${escapeHtml(formatKoreanYmd(bundle.trip.endDate))} 까지 &nbsp;&nbsp;&nbsp; ( ${days} ) 일
    </td>
  </tr>
  <tr>
    <td style="border:1px solid #000;text-align:center;vertical-align:middle;font-weight:bold;line-height:2;">출 &nbsp; 장<br/>내 &nbsp; 용</td>
    <td colspan="${2 + colCount}" style="border:1px solid #000;padding:16px 18px;vertical-align:top;height:420px;line-height:1.75;">
      ${escapeHtml(officialBody)}
    </td>
  </tr>
  <tr>
    <td colspan="${3 + colCount}" style="border:1px solid #000;padding:24px 28px;text-align:center;line-height:2.2;">
      <div>위와 같이 출장결과를 보고합니다.</div>
      <div style="margin-top:8px;">${escapeHtml(formatKoreanYmd(reportDate))}</div>
      <div style="text-align:right;margin-top:12px;font-weight:bold;">보고자 : &nbsp; ${escapeHtml(spaceKoreanName(reporterName))} &nbsp;&nbsp; (인)</div>
    </td>
  </tr>
</table>
<table style="width:100%;border:none;margin-top:6px;font-size:9pt;">
  <tr>
    <td style="text-align:left;width:30%;">${escapeHtml(formCode)}</td>
    <td style="text-align:center;width:40%;">${escapeHtml(companyFooter)}</td>
    <td style="width:30%;"></td>
  </tr>
</table>
</body>
</html>`;

    const blob = new Blob(['\uFEFF' + html], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = `${bundle.trip.startDate || 'trip'}_${(bundle.trip.destinationCity || bundle.trip.title || 'report').replace(/[^\w가-힣-]+/g, '_')}`;
    a.download = `출장보고서_${formCode}_${slug}.doc`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* 상단 도구 모음 (인쇄 시 숨김) */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-xl border border-slate-200 p-3 no-print text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-slate-700">보고서 상태:</span>
          <select
            value={rep.status}
            onChange={(e) => void updateReport({ status: e.target.value as 'draft' | 'completed' })}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
          >
            <option value="draft">작성중 (임시저장)</option>
            <option value="completed">보고서 작성 완료 (체크리스트 완성)</option>
          </select>
          <button
            type="button"
            onClick={() => void handleAutoCompileOfficial()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-semibold hover:bg-blue-100"
          >
            <RefreshCw className="w-3.5 h-3.5" /> 일정·회의록 자동 취합
          </button>
          <button
            type="button"
            onClick={() => void handleCopyPrompt()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-purple-50 text-purple-800 border border-purple-200 font-semibold hover:bg-purple-100"
          >
            {copiedPrompt ? <Check className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
            {copiedPrompt ? '복사됨!' : 'AI 다듬기 프롬프트'}
          </button>
          {onGoMembers && (
            <button
              type="button"
              onClick={onGoMembers}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold"
            >
              <Users className="w-3.5 h-3.5" /> 출장자 편집 ({bundle.members.length}명)
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleDownloadWordDoc}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 font-bold hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" /> Word(.doc) 저장
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white font-bold hover:bg-slate-800"
          >
            <Printer className="w-4 h-4" /> 공식 출장보고서 ({formCode}) A4 인쇄 / PDF
          </button>
        </div>
      </div>

      {/* HI AIR Korea AD-018 공식 출장보고서 A4 양식 */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-8 print-container overflow-x-auto">
        <div className="min-w-[680px] max-w-[794px] mx-auto text-slate-950">
          <div className="border-[1.5px] border-slate-900">
            {/* 1. 상단 제목 + 우측 결재란 (결재 | 작성 | 검토 | 검토 | 승인) */}
            <div className="grid grid-cols-12">
              <div className="col-span-7 border-r border-slate-900 flex items-center justify-center py-6">
                <h2 className="text-[26px] font-extrabold tracking-[0.35em] text-slate-950 pl-2">
                  출 장 보 고 서
                </h2>
              </div>
              <div className="col-span-5">
                <table className="w-full h-full border-collapse text-[11px] text-center">
                  <tbody>
                    <tr className="border-b border-slate-900">
                      <td
                        rowSpan={3}
                        className="border-r border-slate-900 border-b border-slate-900 w-8 font-semibold leading-loose py-1 select-none"
                      >
                        결<br />재
                      </td>
                      <td className="border-r border-slate-900 py-1 font-medium tracking-[0.2em]">작 성</td>
                      <td className="border-r border-slate-900 py-1 font-medium tracking-[0.2em]">검 토</td>
                      <td className="border-r border-slate-900 py-1 font-medium tracking-[0.2em]">검 토</td>
                      <td className="py-1 font-medium tracking-[0.2em]">승 인</td>
                    </tr>
                    <tr className="border-b border-slate-900">
                      <td className="border-r border-slate-900 h-16" />
                      <td className="border-r border-slate-900 h-16" />
                      <td className="border-r border-slate-900 h-16" />
                      <td className="h-16" />
                    </tr>
                    <tr className="border-b border-slate-900">
                      <td className="border-r border-slate-900 py-0.5 text-slate-700">/</td>
                      <td className="border-r border-slate-900 py-0.5 text-slate-700">/</td>
                      <td className="border-r border-slate-900 py-0.5 text-slate-700">/</td>
                      <td className="py-0.5 text-slate-700">/</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* 2. 상단 여백 행 (원본 AD-018 Row 3) */}
            <div className="h-8 border-b border-slate-900" />

            {/* 3. 출 장 지 + 출장자 명단 (부서 / 직위 / 성명) */}
            <table className="w-full border-collapse text-[12px] text-center border-b border-slate-900">
              <tbody>
                <tr>
                  <td
                    rowSpan={3}
                    className="border-r border-slate-900 w-[92px] font-medium tracking-[0.25em] py-2"
                  >
                    출 장 지
                  </td>
                  <td rowSpan={3} className="border-r border-slate-900 w-[180px] px-2 py-2">
                    <textarea
                      rows={2}
                      value={destinationDisplay}
                      onChange={(e) => void updateReport({ destinationDisplay: e.target.value })}
                      placeholder="출장지 / 방문기관"
                      className="no-print w-full text-center text-[13px] font-semibold resize-none focus:outline-none bg-slate-50/70 rounded p-1"
                    />
                    <div className="hidden print-only whitespace-pre-wrap text-[13px] font-semibold leading-snug">
                      {destinationDisplay}
                    </div>
                  </td>
                  <td className="border-r border-b border-slate-900 w-[76px] py-2 font-medium tracking-[0.25em]">
                    부 서
                  </td>
                  {memberSlots.map((m, idx) => (
                    <td
                      key={`dept-${idx}`}
                      className={`border-b border-slate-900 py-2 px-1 ${
                        idx < memberSlots.length - 1 ? 'border-r border-slate-900' : ''
                      }`}
                    >
                      {m?.department || '\u00A0'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="border-r border-b border-slate-900 py-2 font-medium tracking-[0.25em]">
                    직 위
                  </td>
                  {memberSlots.map((m, idx) => (
                    <td
                      key={`rank-${idx}`}
                      className={`border-b border-slate-900 py-2 px-1 ${
                        idx < memberSlots.length - 1 ? 'border-r border-slate-900' : ''
                      }`}
                    >
                      {m?.rank || '\u00A0'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="border-r border-slate-900 py-2 font-medium tracking-[0.25em]">
                    성 명
                  </td>
                  {memberSlots.map((m, idx) => (
                    <td
                      key={`name-${idx}`}
                      className={`py-2 px-1 font-semibold ${
                        idx < memberSlots.length - 1 ? 'border-r border-slate-900' : ''
                      }`}
                    >
                      {m?.nameKr || '\u00A0'}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>

            {/* 4. 출장기간 */}
            <div className="flex border-b border-slate-900 text-[13px]">
              <div className="w-[92px] shrink-0 border-r border-slate-900 flex items-center justify-center font-medium py-4">
                출장기간
              </div>
              <div className="flex-1 px-6 py-4 space-y-2 leading-relaxed">
                <div className="flex items-center gap-6">
                  <span>{formatKoreanYmd(bundle.trip.startDate)} 부터</span>
                  <span className="font-medium">( {nights} ) 박</span>
                </div>
                <div className="flex items-center gap-6">
                  <span>{formatKoreanYmd(bundle.trip.endDate)} 까지</span>
                  <span className="font-medium">( {days} ) 일</span>
                </div>
              </div>
            </div>

            {/* 5. 출 장 내 용 (메인 보고서 본문) */}
            <div className="flex border-b border-slate-900 text-[13px] min-h-[430px]">
              <div className="w-[92px] shrink-0 border-r border-slate-900 flex flex-col items-center justify-center font-medium leading-loose tracking-[0.2em]">
                <span>출 장</span>
                <span>내 용</span>
              </div>
              <div className="flex-1 p-5">
                <textarea
                  rows={18}
                  value={officialBody}
                  onChange={(e) => void updateReport({ officialBody: e.target.value })}
                  placeholder={
                    '1. 출장 배경 및 목적\n\n2. 주요 내용\n\n3. 후속 조치 및 차기 일정'
                  }
                  className="no-print w-full h-full min-h-[390px] resize-y focus:outline-none text-[13px] leading-relaxed bg-slate-50/40 focus:bg-white rounded p-2"
                />
                <div className="hidden print-only whitespace-pre-wrap text-[13px] leading-relaxed min-h-[390px]">
                  {officialBody}
                </div>
              </div>
            </div>

            {/* 6. 하단 보고 문구 + 보고일 + 보고자 (인) */}
            <div className="px-8 py-6 text-[13px] space-y-4">
              <div className="text-center font-medium">위와 같이 출장결과를 보고합니다.</div>

              <div className="text-center flex items-center justify-center gap-2">
                <input
                  type="date"
                  value={reportDate}
                  onChange={(e) => void updateReport({ reportDate: e.target.value })}
                  className="no-print text-xs px-2 py-1 border border-slate-300 rounded bg-white"
                  title="보고일자 선택"
                />
                <span className="font-medium tracking-wider">{formatKoreanYmd(reportDate)}</span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <span className="font-medium">보고자 :</span>
                <input
                  value={reporterName}
                  onChange={(e) => void updateReport({ reporterName: e.target.value })}
                  placeholder="보고자 성명"
                  className="no-print w-32 text-center border-b border-slate-300 focus:border-blue-600 focus:outline-none px-1 font-semibold"
                />
                <span className="hidden print-only font-semibold tracking-[0.25em] px-2">
                  {spaceKoreanName(reporterName)}
                </span>
                <span className="font-medium">(인)</span>
              </div>
            </div>
          </div>

          {/* 7. 하단 양식번호 & 회사명 푸터 (AD-018 | HI AIR Korea Co., Ltd.) */}
          <div className="flex items-center justify-between pt-2 text-[11px] font-medium text-slate-900">
            <span>{formCode}</span>
            <span className="mx-auto">{companyFooter}</span>
            <span className="w-12" />
          </div>
        </div>
      </div>
    </div>
  );
};
