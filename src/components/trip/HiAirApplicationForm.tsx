import React from 'react';
import { Download, Plus, Printer, RefreshCw, Trash2, Users } from 'lucide-react';
import { ApplicationItineraryRow, TripApplication, TripBundle } from '../../types/trip';
import { calcTripDaysNights, formatKrw, uid } from '../../utils/format';

interface Props {
  bundle: TripBundle;
  onChangeBundle: (next: TripBundle) => Promise<void>;
  onGoMembers: () => void;
}

function formatKoreanDateParts(ymd: string): string {
  if (!ymd) return '20   년   월   일';
  const [y, m, d] = ymd.split('-');
  if (!y || !m || !d) return ymd;
  return `${y} 년 ${Number(m)} 월 ${Number(d)} 일`;
}

function escapeHtml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '<br/>');
}

export const HiAirApplicationForm: React.FC<Props> = ({ bundle, onChangeBundle, onGoMembers }) => {
  const app = bundle.application;
  const leader = bundle.members.find((m) => m.role === 'leader') || bundle.members[0];
  const { days, nights } = calcTripDaysNights(bundle.trip.startDate, bundle.trip.endDate);

  const tripScope: '해외' | '국내' =
    app.tripScope || (bundle.trip.regionGrade === 'domestic' ? '국내' : '해외');
  const applicantDept = app.applicantDept ?? leader?.department ?? '';
  const applicantName = app.applicantName ?? leader?.nameKr ?? '';
  const applicantRank = app.applicantRank ?? leader?.rank ?? '';
  const regionDisplay =
    app.regionDisplay ?? (bundle.trip.organization || `${bundle.trip.destinationCountry} ${bundle.trip.destinationCity}`.trim());
  const purposeText = app.purposeDetail || bundle.trip.purpose || '';
  const languageGrade = app.languageGrade ?? '';
  const advanceDetail = app.advanceDetail ?? '';
  const advanceAmountText =
    app.advanceAmountText ?? (bundle.trip.advancePaymentKrw > 0 ? formatKrw(bundle.trip.advancePaymentKrw) : '-');
  const cardCheckText = app.cardCheckText ?? '-';
  const cashierDate = app.cashierDate ?? '';
  const cashierName = app.cashierName ?? '';
  const formCode = app.formCode || 'AD-022';
  const companyFooter = app.companyFooter || 'HI AIR KOREA Co., Ltd';

  // 출장지(월/일/출발지/도착지/주요방문처/연락처) 기본 행 생성
  const defaultRows = (): ApplicationItineraryRow[] => {
    if (bundle.flights.length > 0) {
      return bundle.flights.map((f, idx) => {
        const dt = f.departureTime.slice(0, 10) || bundle.trip.startDate;
        const parts = dt.split('-');
        return {
          id: `auto-${f.id}`,
          month: parts[1] ? String(Number(parts[1])) : '',
          day: parts[2] ? String(Number(parts[2])) : '',
          origin: f.departureAirport.replace(/\s*\([^)]*\)/g, '').trim() || f.departureAirport,
          destination: f.arrivalAirport.replace(/\s*\([^)]*\)/g, '').trim() || f.arrivalAirport,
          visitOrg: idx === 0 ? bundle.trip.organization || bundle.trip.destinationCity : '',
          contact: idx === 0 ? leader?.phone || '' : '',
        };
      });
    }
    const sParts = (bundle.trip.startDate || '').split('-');
    const eParts = (bundle.trip.endDate || '').split('-');
    return [
      {
        id: 'row-1',
        month: sParts[1] ? String(Number(sParts[1])) : '',
        day: sParts[2] ? String(Number(sParts[2])) : '',
        origin: '김해/인천',
        destination: bundle.trip.destinationCity || bundle.trip.destinationCountry,
        visitOrg: bundle.trip.organization || bundle.trip.destinationCity,
        contact: leader?.phone || '',
      },
      {
        id: 'row-2',
        month: eParts[1] ? String(Number(eParts[1])) : '',
        day: eParts[2] ? String(Number(eParts[2])) : '',
        origin: bundle.trip.destinationCity || bundle.trip.destinationCountry,
        destination: '김해/인천',
        visitOrg: '',
        contact: '',
      },
    ];
  };

  const itineraryRows: ApplicationItineraryRow[] =
    app.itineraryRows && app.itineraryRows.length > 0 ? app.itineraryRows : defaultRows();

  const updateApp = async (patch: Partial<TripApplication>) => {
    await onChangeBundle({
      ...bundle,
      application: {
        ...app,
        ...patch,
        updatedAt: new Date().toISOString(),
      },
    });
  };

  const updateRow = async (rowId: string, patch: Partial<ApplicationItineraryRow>) => {
    const nextRows = itineraryRows.map((r) => (r.id === rowId ? { ...r, ...patch } : r));
    await updateApp({ itineraryRows: nextRows });
  };

  const addRow = async () => {
    await updateApp({
      itineraryRows: [
        ...itineraryRows,
        { id: uid(), month: '', day: '', origin: '', destination: '', visitOrg: '', contact: '' },
      ],
    });
  };

  const deleteRow = async (rowId: string) => {
    await updateApp({
      itineraryRows: itineraryRows.filter((r) => r.id !== rowId),
    });
  };

  const fillFromFlightsAndTrip = async () => {
    const generated = defaultRows();
    await updateApp({
      tripScope: bundle.trip.regionGrade === 'domestic' ? '국내' : '해외',
      applicantDept: leader?.department || applicantDept,
      applicantName: leader?.nameKr || applicantName,
      applicantRank: leader?.rank || applicantRank,
      regionDisplay: bundle.trip.organization || `${bundle.trip.destinationCountry} ${bundle.trip.destinationCity}`.trim(),
      purposeDetail: bundle.trip.purpose || purposeText,
      itineraryRows: generated,
    });
  };

  const fillAdvanceFromAllowances = async () => {
    const allowanceTotal = bundle.allowances.reduce((s, a) => s + a.totalKrw, 0);
    const lines = bundle.allowances.map((a) => {
      const m = bundle.members.find((x) => x.id === a.tripMemberId);
      return `- ${m?.nameKr || ''} (${a.rank}): ${a.nightsCount}박 ${a.daysCount}일 제수당 ${formatKrw(a.totalKrw)}`;
    });
    const text =
      lines.length > 0
        ? `예상 직급별 제수당 합계: ${formatKrw(allowanceTotal)}\n${lines.join('\n')}`
        : '제수당 산정 내역 없음';
    await updateApp({
      advanceDetail: text,
      advanceAmountText: bundle.trip.advancePaymentKrw > 0 ? formatKrw(bundle.trip.advancePaymentKrw) : formatKrw(allowanceTotal),
    });
  };

  // 출장자 표 열 개수: 최소 4칸 (공식 양식 기준), 4명 초과 시 인원수만큼 확장
  const colCount = Math.max(4, bundle.members.length);
  const memberSlots = Array.from({ length: colCount }, (_, idx) => bundle.members[idx] || null);

  // Word(.doc) 파일로 AD-022 출장신청서 내보내기
  const handleDownloadWordDoc = () => {
    const deptCells = memberSlots
      .map((m) => `<td style="border:1px solid #000;padding:5px;text-align:center;">${escapeHtml(m?.department || '')}</td>`)
      .join('');
    const rankCells = memberSlots
      .map((m) => `<td style="border:1px solid #000;padding:5px;text-align:center;">${escapeHtml(m?.rank || '')}</td>`)
      .join('');
    const nameCells = memberSlots
      .map((m) => `<td style="border:1px solid #000;padding:5px;text-align:center;font-weight:bold;">${escapeHtml(m?.nameKr || '')}</td>`)
      .join('');
    const itinHtml = itineraryRows
      .map(
        (r) => `<tr>
          <td style="border:1px solid #000;padding:5px;text-align:center;">${escapeHtml(r.month)}</td>
          <td style="border:1px solid #000;padding:5px;text-align:center;">${escapeHtml(r.day)}</td>
          <td style="border:1px solid #000;padding:5px;text-align:center;">${escapeHtml(r.origin)}</td>
          <td style="border:1px solid #000;padding:5px;text-align:center;">${escapeHtml(r.destination)}</td>
          <td style="border:1px solid #000;padding:5px;text-align:center;">${escapeHtml(r.visitOrg)}</td>
          <td style="border:1px solid #000;padding:5px;text-align:center;">${escapeHtml(r.contact)}</td>
        </tr>`
      )
      .join('');

    const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="ko">
<head>
<meta charset="utf-8" />
<title>출장신청서_${escapeHtml(bundle.trip.title)}</title>
<style>
  @page { size: A4 portrait; margin: 15mm 14mm; }
  body { font-family: 'Malgun Gothic', '맑은 고딕', sans-serif; color: #000; font-size: 9.5pt; }
  table { border-collapse: collapse; width: 100%; }
</style>
</head>
<body>
<div style="border:1.5px solid #000;">
  <table>
    <tr>
      <td style="width:42%;border-right:1px solid #000;border-bottom:1px solid #000;padding:0;vertical-align:top;">
        <table>
          <tr>
            <td rowspan="3" style="width:24px;border-right:1px solid #000;text-align:center;font-size:8.5pt;font-weight:bold;">신<br/>청<br/>부<br/>서</td>
            <td style="border-right:1px solid #000;border-bottom:1px solid #000;text-align:center;padding:3px;">작성</td>
            <td style="border-right:1px solid #000;border-bottom:1px solid #000;text-align:center;padding:3px;">검토</td>
            <td style="border-right:1px solid #000;border-bottom:1px solid #000;text-align:center;padding:3px;">검토</td>
            <td style="border-bottom:1px solid #000;text-align:center;padding:3px;">승인</td>
          </tr>
          <tr>
            <td style="border-right:1px solid #000;border-bottom:1px solid #000;height:48px;"></td>
            <td style="border-right:1px solid #000;border-bottom:1px solid #000;height:48px;"></td>
            <td style="border-right:1px solid #000;border-bottom:1px solid #000;height:48px;"></td>
            <td style="border-bottom:1px solid #000;height:48px;"></td>
          </tr>
          <tr>
            <td style="border-right:1px solid #000;text-align:center;padding:2px;">/</td>
            <td style="border-right:1px solid #000;text-align:center;padding:2px;">/</td>
            <td style="border-right:1px solid #000;text-align:center;padding:2px;">/</td>
            <td style="text-align:center;padding:2px;">/</td>
          </tr>
        </table>
      </td>
      <td style="width:33%;border-right:1px solid #000;border-bottom:1px solid #000;text-align:center;vertical-align:middle;font-size:18pt;font-weight:bold;letter-spacing:6px;">출장신청서</td>
      <td style="width:25%;border-bottom:1px solid #000;padding:0;vertical-align:top;">
        <table>
          <tr>
            <td rowspan="3" style="width:24px;border-right:1px solid #000;text-align:center;font-size:8.5pt;font-weight:bold;">재<br/>경<br/>팀</td>
            <td style="border-right:1px solid #000;border-bottom:1px solid #000;text-align:center;padding:3px;">검토</td>
            <td style="border-bottom:1px solid #000;text-align:center;padding:3px;">승인</td>
          </tr>
          <tr>
            <td style="border-right:1px solid #000;border-bottom:1px solid #000;height:48px;"></td>
            <td style="border-bottom:1px solid #000;height:48px;"></td>
          </tr>
          <tr>
            <td style="border-right:1px solid #000;text-align:center;padding:2px;">/</td>
            <td style="text-align:center;padding:2px;">/</td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
  <div style="padding:14px 16px;border-bottom:1px solid #000;line-height:2;">
    <div>아래와 같은 사유로 ( <strong>${escapeHtml(tripScope)}</strong> ) 출장을 신청하고자 하오니 허가하여 주시기 바랍니다.</div>
    <table style="margin-top:8px;">
      <tr>
        <td style="width:42%;">신청부서 : ${escapeHtml(applicantDept)}</td>
        <td style="width:33%;">신청자 : ${escapeHtml(applicantName)}</td>
        <td style="width:25%;">직 급 : ${escapeHtml(applicantRank)}</td>
      </tr>
    </table>
  </div>
  <table>
    <tr>
      <td rowspan="3" style="width:86px;border-right:1px solid #000;border-bottom:1px solid #000;text-align:center;font-weight:bold;">출장지역</td>
      <td rowspan="3" style="width:125px;border-right:1px solid #000;border-bottom:1px solid #000;text-align:center;font-weight:bold;padding:6px;">${escapeHtml(regionDisplay)}</td>
      ${deptCells}
    </tr>
    <tr>${rankCells}</tr>
    <tr>${nameCells}</tr>
  </table>
  <table>
    <tr>
      <td style="width:50%;border-right:1px solid #000;border-bottom:1px solid #000;padding:8px 10px;font-size:8.5pt;line-height:1.5;">
        ※단독 출장자는 어학등급 3등급 이상.<br/>&nbsp;&nbsp;(단, 특별한 사정에 있을 시, 4등급에 한 해 사장님 승인 후 허용)
      </td>
      <td style="width:16%;border-right:1px solid #000;border-bottom:1px solid #000;text-align:center;font-weight:bold;">어학등급</td>
      <td style="width:17%;border-right:1px solid #000;border-bottom:1px solid #000;text-align:center;">${escapeHtml(languageGrade)}</td>
      <td style="width:17%;border-bottom:1px solid #000;padding:0;">
        <table>
          <tr>
            <td rowspan="2" style="width:22px;border-right:1px solid #000;text-align:center;font-size:8pt;">경<br/>영<br/>지<br/>원<br/>팀</td>
            <td style="border-bottom:1px solid #000;text-align:center;padding:3px;font-size:8.5pt;">검 토</td>
          </tr>
          <tr><td style="height:44px;"></td></tr>
        </table>
      </td>
    </tr>
  </table>
  <table>
    <tr>
      <td style="width:86px;border-right:1px solid #000;border-bottom:1px solid #000;text-align:center;font-weight:bold;padding:12px 4px;">출장목적</td>
      <td style="border-bottom:1px solid #000;padding:10px 12px;">${escapeHtml(purposeText)}</td>
    </tr>
    <tr>
      <td style="width:86px;border-right:1px solid #000;border-bottom:1px solid #000;text-align:center;font-weight:bold;padding:10px 4px;">기 &nbsp; 간</td>
      <td style="border-bottom:1px solid #000;padding:10px 12px;">${escapeHtml(formatKoreanDateParts(bundle.trip.startDate))} &nbsp;~&nbsp; ${escapeHtml(formatKoreanDateParts(bundle.trip.endDate))}까지 &nbsp;&nbsp;( ${nights} 박 ${days} 일간)</td>
    </tr>
  </table>
  <table>
    <tr>
      <td style="width:86px;border-right:1px solid #000;border-bottom:1px solid #000;text-align:center;font-weight:bold;">출 장 지</td>
      <td style="border-bottom:1px solid #000;padding:0;">
        <table>
          <tr>
            <th style="border-right:1px solid #000;border-bottom:1px solid #000;padding:5px;width:8%;">월</th>
            <th style="border-right:1px solid #000;border-bottom:1px solid #000;padding:5px;width:8%;">일</th>
            <th style="border-right:1px solid #000;border-bottom:1px solid #000;padding:5px;width:16%;">출 발 지</th>
            <th style="border-right:1px solid #000;border-bottom:1px solid #000;padding:5px;width:16%;">도 착 지</th>
            <th style="border-right:1px solid #000;border-bottom:1px solid #000;padding:5px;">주요방문처</th>
            <th style="border-bottom:1px solid #000;padding:5px;width:22%;">연락처</th>
          </tr>
          ${itinHtml}
        </table>
      </td>
    </tr>
  </table>
  <table>
    <tr>
      <td style="width:86px;border-right:1px solid #000;border-bottom:1px solid #000;text-align:center;font-weight:bold;background:#f1f5f9;padding:12px 4px;">가지급할<br/>내 &nbsp; 역</td>
      <td style="border-bottom:1px solid #000;padding:10px 12px;height:80px;vertical-align:top;">${escapeHtml(advanceDetail)}</td>
    </tr>
  </table>
  <table>
    <tr>
      <td style="width:33.3%;border-right:1px solid #000;border-bottom:1px solid #000;text-align:center;padding:5px;font-weight:bold;">가 지 급 금</td>
      <td style="width:33.3%;border-right:1px solid #000;border-bottom:1px solid #000;text-align:center;padding:5px;font-weight:bold;">카 드 확 인</td>
      <td style="width:33.4%;border-bottom:1px solid #000;text-align:center;padding:5px;font-weight:bold;">출 납 확 인</td>
    </tr>
    <tr>
      <td style="border-right:1px solid #000;padding:12px;height:56px;vertical-align:middle;">${escapeHtml(advanceAmountText)}</td>
      <td style="border-right:1px solid #000;padding:12px;height:56px;vertical-align:middle;">${escapeHtml(cardCheckText)}</td>
      <td style="padding:8px 14px;height:56px;vertical-align:middle;line-height:1.8;">일 자 : ${escapeHtml(cashierDate)}<br/>성 명 : ${escapeHtml(cashierName)} &nbsp;&nbsp;(인)</td>
    </tr>
  </table>
</div>
<table style="margin-top:6px;font-size:8.5pt;">
  <tr>
    <td style="width:30%;">${escapeHtml(formCode)}</td>
    <td style="width:40%;text-align:center;">${escapeHtml(companyFooter)}</td>
    <td style="width:30%;"></td>
  </tr>
</table>
</body>
</html>`;

    const blob = new Blob(['\uFEFF' + html], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = `${bundle.trip.startDate || 'trip'}_${(bundle.trip.destinationCity || bundle.trip.title || 'application').replace(/[^\w가-힣-]+/g, '_')}`;
    a.download = `출장신청서_${formCode}_${slug}.doc`;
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
          <span className="font-bold text-slate-700">양식 상태:</span>
          <select
            value={app.status}
            onChange={(e) => void updateApp({ status: e.target.value as 'draft' | 'completed' })}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
          >
            <option value="draft">작성중 (임시저장)</option>
            <option value="completed">작성 완료 (체크리스트 완성)</option>
          </select>
          <button
            type="button"
            onClick={() => void fillFromFlightsAndTrip()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-semibold hover:bg-blue-100"
          >
            <RefreshCw className="w-3.5 h-3.5" /> 항공권·출장정보 자동 채우기
          </button>
          <button
            type="button"
            onClick={() => void fillAdvanceFromAllowances()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 font-semibold hover:bg-indigo-100"
          >
            예상 제수당 내역 불러오기
          </button>
          <button
            type="button"
            onClick={onGoMembers}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold"
          >
            <Users className="w-3.5 h-3.5" /> 출장자 명단 편집 ({bundle.members.length}명)
          </button>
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
            <Printer className="w-4 h-4" />
            공식 출장신청서 ({formCode}) A4 인쇄 / PDF
          </button>
        </div>
      </div>

      {/* HI AIR KOREA AD-022 공식 출장신청서 A4 양식 */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-8 print-container overflow-x-auto">
        <div className="min-w-[680px] max-w-[794px] mx-auto text-slate-950">
          <div className="border-[1.5px] border-slate-900">
            {/* 1. 상단 결재란 + 제목 (신청부서 4칸 | 출장신청서 | 재경팀 2칸) */}
            <div className="grid grid-cols-12 border-b border-slate-900">
              {/* 좌측 신청부서 결재란 */}
              <div className="col-span-5 border-r border-slate-900">
                <table className="w-full h-full border-collapse text-[11px] text-center">
                  <tbody>
                    <tr className="border-b border-slate-900">
                      <td
                        rowSpan={3}
                        className="border-r border-slate-900 w-7 font-semibold leading-tight py-1 select-none"
                      >
                        신<br />청<br />부<br />서
                      </td>
                      <td className="border-r border-slate-900 py-1 font-medium">작성</td>
                      <td className="border-r border-slate-900 py-1 font-medium">검토</td>
                      <td className="border-r border-slate-900 py-1 font-medium">검토</td>
                      <td className="py-1 font-medium">승인</td>
                    </tr>
                    <tr className="border-b border-slate-900">
                      <td className="border-r border-slate-900 h-14" />
                      <td className="border-r border-slate-900 h-14" />
                      <td className="border-r border-slate-900 h-14" />
                      <td className="h-14" />
                    </tr>
                    <tr>
                      <td className="border-r border-slate-900 py-0.5 text-slate-700">/</td>
                      <td className="border-r border-slate-900 py-0.5 text-slate-700">/</td>
                      <td className="border-r border-slate-900 py-0.5 text-slate-700">/</td>
                      <td className="py-0.5 text-slate-700">/</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* 중앙 제목 */}
              <div className="col-span-4 flex items-center justify-center">
                <h2 className="text-2xl font-extrabold tracking-[0.25em] text-slate-950">출장신청서</h2>
              </div>

              {/* 우측 재경팀 결재란 */}
              <div className="col-span-3 border-l border-slate-900">
                <table className="w-full h-full border-collapse text-[11px] text-center">
                  <tbody>
                    <tr className="border-b border-slate-900">
                      <td
                        rowSpan={3}
                        className="border-r border-slate-900 w-7 font-semibold leading-tight py-1 select-none"
                      >
                        재<br />경<br />팀
                      </td>
                      <td className="border-r border-slate-900 py-1 font-medium">검토</td>
                      <td className="py-1 font-medium">승인</td>
                    </tr>
                    <tr className="border-b border-slate-900">
                      <td className="border-r border-slate-900 h-14" />
                      <td className="h-14" />
                    </tr>
                    <tr>
                      <td className="border-r border-slate-900 py-0.5 text-slate-700">/</td>
                      <td className="py-0.5 text-slate-700">/</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* 2. 신청 문구 + 신청부서 / 신청자 / 직급 */}
            <div className="border-b border-slate-900 px-4 py-5 space-y-4 text-[13px]">
              <div className="flex items-center flex-wrap gap-1">
                <span>아래와 같은 사유로 (</span>
                <button
                  type="button"
                  onClick={() => void updateApp({ tripScope: tripScope === '해외' ? '국내' : '해외' })}
                  className="no-print font-bold text-blue-700 underline decoration-dotted px-0.5"
                  title="클릭하여 해외/국내 전환"
                >
                  {tripScope}
                </button>
                <span className="hidden print-only font-medium">{tripScope}</span>
                <span>) 출장을 신청하고자 하오니 허가하여 주시기 바랍니다.</span>
              </div>

              <div className="grid grid-cols-12 gap-2 items-center text-[13px]">
                <div className="col-span-5 flex items-center gap-1">
                  <span className="shrink-0">신청부서 :</span>
                  <input
                    value={applicantDept}
                    onChange={(e) => void updateApp({ applicantDept: e.target.value })}
                    placeholder="기획팀 기획파트"
                    className="no-print flex-1 border-b border-slate-300 focus:border-blue-600 focus:outline-none px-1"
                  />
                  <span className="hidden print-only">{applicantDept}</span>
                </div>
                <div className="col-span-4 flex items-center gap-1">
                  <span className="shrink-0">신청자 :</span>
                  <input
                    value={applicantName}
                    onChange={(e) => void updateApp({ applicantName: e.target.value })}
                    placeholder="성명"
                    className="no-print flex-1 border-b border-slate-300 focus:border-blue-600 focus:outline-none px-1"
                  />
                  <span className="hidden print-only">{applicantName}</span>
                </div>
                <div className="col-span-3 flex items-center gap-1">
                  <span className="shrink-0">직 급 :</span>
                  <input
                    value={applicantRank}
                    onChange={(e) => void updateApp({ applicantRank: e.target.value })}
                    placeholder="부장"
                    className="no-print flex-1 border-b border-slate-300 focus:border-blue-600 focus:outline-none px-1"
                  />
                  <span className="hidden print-only">{applicantRank}</span>
                </div>
              </div>
            </div>

            {/* 3. 출장지역 + 출장자 명단 (부서/직급/성명) */}
            <table className="w-full border-collapse text-[12px] text-center border-b border-slate-900">
              <tbody>
                <tr>
                  <td rowSpan={3} className="border-r border-slate-900 w-[96px] font-medium py-2">
                    출장지역
                  </td>
                  <td rowSpan={3} className="border-r border-slate-900 w-[135px] px-2 py-2">
                    <textarea
                      rows={2}
                      value={regionDisplay}
                      onChange={(e) => void updateApp({ regionDisplay: e.target.value })}
                      className="no-print w-full text-center text-[13px] font-semibold resize-none focus:outline-none bg-slate-50/70 rounded p-1"
                    />
                    <div className="hidden print-only whitespace-pre-wrap text-[13px] font-semibold leading-snug">
                      {regionDisplay}
                    </div>
                  </td>
                  {memberSlots.map((m, idx) => (
                    <td
                      key={`dept-${idx}`}
                      className={`border-b border-slate-900 py-1.5 px-1 ${
                        idx < memberSlots.length - 1 ? 'border-r border-slate-900' : ''
                      }`}
                    >
                      {m?.department || '\u00A0'}
                    </td>
                  ))}
                </tr>
                <tr>
                  {memberSlots.map((m, idx) => (
                    <td
                      key={`rank-${idx}`}
                      className={`border-b border-slate-900 py-1.5 px-1 ${
                        idx < memberSlots.length - 1 ? 'border-r border-slate-900' : ''
                      }`}
                    >
                      {m?.rank || '\u00A0'}
                    </td>
                  ))}
                </tr>
                <tr>
                  {memberSlots.map((m, idx) => (
                    <td
                      key={`name-${idx}`}
                      className={`py-1.5 px-1 font-medium ${
                        idx < memberSlots.length - 1 ? 'border-r border-slate-900' : ''
                      }`}
                    >
                      {m?.nameKr || '\u00A0'}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>

            {/* 4. 어학등급 안내 + 어학등급 + 경영지원팀 검토 */}
            <div className="grid grid-cols-12 border-b border-slate-900 text-[12px]">
              <div className="col-span-6 border-r border-slate-900 px-3 py-3 text-[11px] leading-relaxed flex flex-col justify-center">
                <div>※단독 출장자는 어학등급 3등급 이상.</div>
                <div className="pl-2">(단, 특별한 사정에 있을 시, 4등급에 한 해</div>
                <div className="pl-2">사장님 승인 후 허용)</div>
              </div>
              <div className="col-span-2 border-r border-slate-900 flex items-center justify-center font-medium">
                어학등급
              </div>
              <div className="col-span-2 border-r border-slate-900 flex items-center justify-center px-2">
                <input
                  value={languageGrade}
                  onChange={(e) => void updateApp({ languageGrade: e.target.value })}
                  placeholder="예: 3등급"
                  className="no-print w-full text-center border-b border-slate-300 focus:border-blue-600 focus:outline-none py-1"
                />
                <span className="hidden print-only font-medium">{languageGrade}</span>
              </div>
              <div className="col-span-2">
                <table className="w-full h-full border-collapse text-[11px] text-center">
                  <tbody>
                    <tr className="border-b border-slate-900">
                      <td
                        rowSpan={2}
                        className="border-r border-slate-900 w-7 py-1 leading-tight font-medium select-none"
                      >
                        경<br />영<br />지<br />원<br />팀
                      </td>
                      <td className="py-1 font-medium">검 토</td>
                    </tr>
                    <tr>
                      <td className="h-14" />
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* 5. 출장목적 */}
            <div className="flex border-b border-slate-900 text-[13px] min-h-[56px]">
              <div className="w-[96px] shrink-0 border-r border-slate-900 flex items-center justify-center font-medium">
                출장목적
              </div>
              <div className="flex-1 px-3 py-2 flex items-center">
                <input
                  value={purposeText}
                  onChange={(e) => void updateApp({ purposeDetail: e.target.value })}
                  placeholder="예: Novenco China 경쟁력 검토"
                  className="no-print w-full border-b border-transparent focus:border-blue-600 focus:outline-none py-1"
                />
                <div className="hidden print-only whitespace-pre-wrap">{purposeText}</div>
              </div>
            </div>

            {/* 6. 기간 */}
            <div className="flex border-b border-slate-900 text-[13px] min-h-[42px]">
              <div className="w-[96px] shrink-0 border-r border-slate-900 flex items-center justify-center font-medium tracking-[0.4em]">
                기간
              </div>
              <div className="flex-1 px-3 py-2 flex items-center">
                {formatKoreanDateParts(bundle.trip.startDate)} &nbsp;&nbsp;~&nbsp;&nbsp;{' '}
                {formatKoreanDateParts(bundle.trip.endDate)}까지 &nbsp;&nbsp;( {nights} 박 {days} 일간)
              </div>
            </div>

            {/* 7. 출장지 (월 / 일 / 출발지 / 도착지 / 주요방문처 / 연락처) */}
            <div className="flex border-b border-slate-900 text-[12px]">
              <div className="w-[96px] shrink-0 border-r border-slate-900 flex flex-col items-center justify-center gap-1 font-medium">
                <span className="tracking-[0.2em]">출장지</span>
                <button
                  type="button"
                  onClick={() => void addRow()}
                  className="no-print inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100"
                >
                  <Plus className="w-2.5 h-2.5" /> 행 추가
                </button>
              </div>
              <div className="flex-1">
                <table className="w-full border-collapse text-center">
                  <thead>
                    <tr className="border-b border-slate-900">
                      <th className="border-r border-slate-900 py-1.5 w-12 font-medium">월</th>
                      <th className="border-r border-slate-900 py-1.5 w-12 font-medium">일</th>
                      <th className="border-r border-slate-900 py-1.5 w-24 font-medium">출 발 지</th>
                      <th className="border-r border-slate-900 py-1.5 w-24 font-medium">도 착 지</th>
                      <th className="border-r border-slate-900 py-1.5 font-medium">주요방문처</th>
                      <th className="py-1.5 w-36 font-medium">연락처</th>
                    </tr>
                  </thead>
                  <tbody>
                    {itineraryRows.map((row) => (
                      <tr key={row.id} className="border-b border-slate-200 last:border-b-0">
                        <td className="border-r border-slate-900 py-1.5 px-1">
                          <input
                            value={row.month}
                            onChange={(e) => void updateRow(row.id, { month: e.target.value })}
                            className="no-print w-full text-center focus:outline-none"
                            placeholder="1"
                          />
                          <span className="hidden print-only">{row.month}</span>
                        </td>
                        <td className="border-r border-slate-900 py-1.5 px-1">
                          <input
                            value={row.day}
                            onChange={(e) => void updateRow(row.id, { day: e.target.value })}
                            className="no-print w-full text-center focus:outline-none"
                            placeholder="11"
                          />
                          <span className="hidden print-only">{row.day}</span>
                        </td>
                        <td className="border-r border-slate-900 py-1.5 px-1">
                          <input
                            value={row.origin}
                            onChange={(e) => void updateRow(row.id, { origin: e.target.value })}
                            className="no-print w-full text-center focus:outline-none"
                            placeholder="김해"
                          />
                          <span className="hidden print-only">{row.origin}</span>
                        </td>
                        <td className="border-r border-slate-900 py-1.5 px-1">
                          <input
                            value={row.destination}
                            onChange={(e) => void updateRow(row.id, { destination: e.target.value })}
                            className="no-print w-full text-center focus:outline-none"
                            placeholder="상하이"
                          />
                          <span className="hidden print-only">{row.destination}</span>
                        </td>
                        <td className="border-r border-slate-900 py-1.5 px-1">
                          <input
                            value={row.visitOrg}
                            onChange={(e) => void updateRow(row.id, { visitOrg: e.target.value })}
                            className="no-print w-full text-center focus:outline-none"
                            placeholder="주요방문처"
                          />
                          <span className="hidden print-only">{row.visitOrg}</span>
                        </td>
                        <td className="py-1.5 px-1">
                          <div className="flex items-center justify-center gap-1">
                            <input
                              value={row.contact}
                              onChange={(e) => void updateRow(row.id, { contact: e.target.value })}
                              className="no-print w-full text-center focus:outline-none"
                              placeholder="010-0000-0000"
                            />
                            <span className="hidden print-only">{row.contact}</span>
                            {itineraryRows.length > 1 && (
                              <button
                                type="button"
                                onClick={() => void deleteRow(row.id)}
                                className="no-print text-slate-300 hover:text-red-600 shrink-0"
                                title="행 삭제"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 8. 가지급할 내역 */}
            <div className="flex border-b border-slate-900 text-[12px] min-h-[110px]">
              <div className="w-[96px] shrink-0 border-r border-slate-900 bg-slate-100/80 flex flex-col items-center justify-center font-bold leading-relaxed">
                <span>가지급할</span>
                <span className="tracking-[0.35em]">내역</span>
              </div>
              <div className="flex-1 p-3">
                <textarea
                  rows={4}
                  value={advanceDetail}
                  onChange={(e) => void updateApp({ advanceDetail: e.target.value })}
                  placeholder="가지급 신청 내역 또는 예상 제수당·경비 내역을 입력하세요."
                  className="no-print w-full h-full resize-none focus:outline-none text-[12px]"
                />
                <div className="hidden print-only whitespace-pre-wrap text-[12px] min-h-[84px]">
                  {advanceDetail}
                </div>
              </div>
            </div>

            {/* 9. 하단 3열: 가지급금 | 카드 확인 | 출납 확인 */}
            <div className="grid grid-cols-12 text-[12px]">
              <div className="col-span-4 border-r border-slate-900 flex flex-col">
                <div className="border-b border-slate-900 py-1.5 text-center font-medium tracking-[0.25em]">
                  가지급금
                </div>
                <div className="flex-1 p-3 flex items-center min-h-[68px]">
                  <input
                    value={advanceAmountText}
                    onChange={(e) => void updateApp({ advanceAmountText: e.target.value })}
                    className="no-print w-full focus:outline-none"
                  />
                  <span className="hidden print-only">{advanceAmountText}</span>
                </div>
              </div>

              <div className="col-span-4 border-r border-slate-900 flex flex-col">
                <div className="border-b border-slate-900 py-1.5 text-center font-medium tracking-[0.2em]">
                  카드 확인
                </div>
                <div className="flex-1 p-3 flex items-center min-h-[68px]">
                  <input
                    value={cardCheckText}
                    onChange={(e) => void updateApp({ cardCheckText: e.target.value })}
                    className="no-print w-full focus:outline-none"
                  />
                  <span className="hidden print-only">{cardCheckText}</span>
                </div>
              </div>

              <div className="col-span-4 flex flex-col">
                <div className="border-b border-slate-900 py-1.5 text-center font-medium tracking-[0.25em]">
                  출납 확인
                </div>
                <div className="flex-1 px-4 py-2.5 flex flex-col justify-center gap-1.5 min-h-[68px]">
                  <div className="flex items-center gap-1">
                    <span className="shrink-0">일 자 :</span>
                    <input
                      value={cashierDate}
                      onChange={(e) => void updateApp({ cashierDate: e.target.value })}
                      placeholder="2027-01-10"
                      className="no-print flex-1 border-b border-slate-200 focus:border-blue-600 focus:outline-none px-1"
                    />
                    <span className="hidden print-only">{cashierDate}</span>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1 flex-1">
                      <span className="shrink-0">성 명 :</span>
                      <input
                        value={cashierName}
                        onChange={(e) => void updateApp({ cashierName: e.target.value })}
                        className="no-print flex-1 border-b border-slate-200 focus:border-blue-600 focus:outline-none px-1"
                      />
                      <span className="hidden print-only">{cashierName}</span>
                    </div>
                    <span className="shrink-0">(인)</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 10. 하단 양식번호 & 회사명 푸터 */}
          <div className="flex items-center justify-between pt-1.5 text-[11px] font-medium text-slate-900">
            <span>{formCode}</span>
            <span className="mx-auto">{companyFooter}</span>
            <span className="w-12" />
          </div>
        </div>
      </div>
    </div>
  );
};
