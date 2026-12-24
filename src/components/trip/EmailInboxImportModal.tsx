import React, { useState } from 'react';
import {
  CalendarPlus,
  ExternalLink,
  Mail,
  Plane,
  Receipt,
  Send,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { TripBundle } from '../../types/trip';
import {
  ParsedEmailExtract,
  buildGmailInboxUrl,
  buildMailtoUrl,
  getCollectionEmail,
  parseBusinessTripEmail,
} from '../../utils/emailParser';
import { formatCurrency, formatKrw, uid } from '../../utils/format';

interface Props {
  bundle: TripBundle;
  onClose: () => void;
  onChangeBundle: (next: TripBundle) => Promise<void>;
}

export const EmailInboxImportModal: React.FC<Props> = ({ bundle, onClose, onChangeBundle }) => {
  const collectionEmail = getCollectionEmail();
  const [rawText, setRawText] = useState('');
  const [parsed, setParsed] = useState<ParsedEmailExtract | null>(null);
  const [statusMsg, setStatusMsg] = useState('');

  const runParse = (text: string) => {
    setRawText(text);
    if (!text.trim()) {
      setParsed(null);
      return;
    }
    setParsed(parseBusinessTripEmail(text, bundle.trip.startDate));
  };

  const handleUploadEml = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    runParse(text);
    setStatusMsg(`"${file.name}" 이메일 파일을 분석했습니다.`);
    e.target.value = '';
  };

  const addFlight = async () => {
    if (!parsed?.flight) return;
    const f = parsed.flight;
    await onChangeBundle({
      ...bundle,
      flights: [
        ...bundle.flights,
        {
          id: uid(),
          tripId: bundle.trip.id,
          tripMemberId: bundle.members[0]?.id,
          segmentType: 'outbound',
          airline: f.airline,
          flightNo: f.flightNo || '미확인',
          pnr: f.pnr,
          departureAirport: f.departureAirport,
          departureTerminal: '',
          departureTime: `${parsed.detectedDate}T${parsed.detectedTime}`,
          arrivalAirport: f.arrivalAirport,
          arrivalTerminal: '',
          arrivalTime: `${parsed.detectedDate}T${parsed.detectedTime}`,
          seatNo: '',
          baggageInfo: '',
        },
      ],
    });
    setStatusMsg('이메일에서 추출한 항공권이 [사전 준비 > 항공권]에 등록되었습니다.');
  };

  const addExpense = async () => {
    if (!parsed?.expense) return;
    const ex = parsed.expense;
    const rate = ex.currency === 'KRW' ? 1 : ex.currency === bundle.trip.defaultCurrency ? bundle.trip.defaultExchangeRate : 1380;
    await onChangeBundle({
      ...bundle,
      expenses: [
        ...bundle.expenses,
        {
          id: uid(),
          tripId: bundle.trip.id,
          date: parsed.detectedDate,
          settlementType: 'corporate_card',
          tripMemberId: bundle.members[0]?.id,
          category: 'other',
          merchant: ex.merchant,
          currency: ex.currency,
          amountOriginal: ex.amountOriginal,
          exchangeRate: rate,
          amountKrw: Math.round(ex.amountOriginal * rate),
          purpose: `Gmail(${collectionEmail}) 수집 영수증`,
          receiptStatus: 'missing',
          settlementStatus: 'draft',
        },
      ],
    });
    setStatusMsg('이메일에서 추출한 경비가 [영수증·정산]에 등록되었습니다.');
  };

  const addSchedule = async () => {
    if (!parsed?.schedule) return;
    await onChangeBundle({
      ...bundle,
      schedules: [
        ...bundle.schedules,
        {
          id: uid(),
          tripId: bundle.trip.id,
          date: parsed.detectedDate,
          startTime: parsed.detectedTime,
          endTime: parsed.detectedTime,
          type: 'other',
          title: parsed.schedule.title,
          location: parsed.schedule.location,
          address: parsed.schedule.location,
          participantIds: bundle.members.map((m) => m.id),
          notes: parsed.schedule.notes,
        },
      ],
    });
    setStatusMsg('이메일 일정이 [일정·이동] 타임라인에 등록되었습니다.');
  };

  const backupSummaryBody = [
    `[출장 요약 백업] ${bundle.trip.title}`,
    `기간: ${bundle.trip.startDate} ~ ${bundle.trip.endDate}`,
    `방문지: ${bundle.trip.destinationCountry} ${bundle.trip.destinationCity} (${bundle.trip.organization})`,
    `출장자(${bundle.members.length}명): ${bundle.members.map((m) => `${m.nameKr}(${m.rank})`).join(', ')}`,
    `법인카드 합계: ${formatKrw(bundle.expenses.filter((e) => e.settlementType === 'corporate_card').reduce((s, e) => s + e.amountKrw, 0))}`,
    `개인실비+제수당 합계: ${formatKrw(bundle.expenses.filter((e) => e.settlementType === 'personal_card' || e.settlementType === 'personal_cash').reduce((s, e) => s + e.amountKrw, 0) + bundle.allowances.reduce((s, a) => s + a.totalKrw, 0))}`,
    '',
    '[결과 보고 요약]',
    bundle.report.summary || '(미작성)',
  ].join('\n');

  const cityQuery = bundle.trip.destinationCity || bundle.trip.destinationCountry || bundle.trip.title;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 no-print">
      <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <Mail className="w-5 h-5 text-red-600" />
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Gmail 출장 수집함 연동</h3>
              <p className="text-[11px] text-slate-500">수집 메일: {collectionEmail}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* 1. Gmail 수집함 바로 열기 & 백업 발송 */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
            <div className="font-bold text-slate-800">1. {collectionEmail} 바로 열기</div>
            <div className="flex flex-wrap gap-2">
              <a
                href={buildGmailInboxUrl(collectionEmail)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold hover:bg-red-700"
              >
                Gmail 수집함 열기 <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href={buildGmailInboxUrl(collectionEmail, `${cityQuery} OR 항공 OR 예약 OR 영수증 OR 호텔`)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 font-semibold hover:bg-slate-100"
              >
                "{cityQuery}" 관련 메일 검색 <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href={buildMailtoUrl(collectionEmail, `[TripFlow 백업] ${bundle.trip.title}`, backupSummaryBody)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-semibold hover:bg-blue-100"
              >
                <Send className="w-3 h-3" /> 이 출장 요약 메일로 보관
              </a>
            </div>
          </div>

          {/* 2. 이메일 본문 붙여넣기 / .eml 파일 파싱 */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-800 flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-blue-700" />
                2. 예약확인서 · 전자영수증 메일 자동 추출 (0원 로컬 파서)
              </span>
              <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer font-semibold">
                <Upload className="w-3.5 h-3.5" /> .eml 파일 불러오기
                <input type="file" accept=".eml,.txt" className="hidden" onChange={(e) => void handleUploadEml(e)} />
              </label>
            </div>
            <textarea
              rows={5}
              value={rawText}
              onChange={(e) => runParse(e.target.value)}
              placeholder="Gmail에서 받은 항공권 e-티켓, 호텔 예약확인서, 영수증 메일 본문을 그대로 복사해 붙여넣거나 위 [.eml 파일 불러오기]를 누르세요."
              className="w-full p-2.5 border border-slate-300 rounded-lg"
            />
          </div>

          {/* 3. 자동 추출 결과 및 1클릭 등록 */}
          {parsed && (
            <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 space-y-3">
              <div className="font-bold text-blue-900">
                자동 추출 결과 · 날짜 {parsed.detectedDate} {parsed.detectedTime}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="bg-white rounded-lg border border-slate-200 p-3 flex flex-col justify-between gap-2">
                  <div>
                    <div className="font-bold text-indigo-800 flex items-center gap-1">
                      <Plane className="w-3.5 h-3.5" /> 항공권 인식
                    </div>
                    {parsed.flight ? (
                      <div className="text-slate-600 mt-1 space-y-0.5">
                        <div>편명: <strong>{parsed.flight.flightNo || '-'}</strong></div>
                        <div>PNR: <strong>{parsed.flight.pnr || '-'}</strong></div>
                        <div>
                          구간: {parsed.flight.departureAirport || '?'} → {parsed.flight.arrivalAirport || '?'}
                        </div>
                      </div>
                    ) : (
                      <div className="text-slate-400 mt-1">항공편 정보 없음</div>
                    )}
                  </div>
                  <button
                    disabled={!parsed.flight}
                    onClick={() => void addFlight()}
                    className="w-full py-1.5 rounded-lg bg-indigo-700 text-white font-semibold disabled:opacity-30"
                  >
                    항공권 등록
                  </button>
                </div>

                <div className="bg-white rounded-lg border border-slate-200 p-3 flex flex-col justify-between gap-2">
                  <div>
                    <div className="font-bold text-emerald-800 flex items-center gap-1">
                      <Receipt className="w-3.5 h-3.5" /> 영수증/금액 인식
                    </div>
                    {parsed.expense ? (
                      <div className="text-slate-600 mt-1 space-y-0.5">
                        <div className="truncate">가맹점: <strong>{parsed.expense.merchant}</strong></div>
                        <div>
                          금액: <strong>{formatCurrency(parsed.expense.amountOriginal, parsed.expense.currency)}</strong>
                        </div>
                      </div>
                    ) : (
                      <div className="text-slate-400 mt-1">금액 정보 없음</div>
                    )}
                  </div>
                  <button
                    disabled={!parsed.expense}
                    onClick={() => void addExpense()}
                    className="w-full py-1.5 rounded-lg bg-emerald-700 text-white font-semibold disabled:opacity-30"
                  >
                    경비 등록
                  </button>
                </div>

                <div className="bg-white rounded-lg border border-slate-200 p-3 flex flex-col justify-between gap-2">
                  <div>
                    <div className="font-bold text-amber-800 flex items-center gap-1">
                      <CalendarPlus className="w-3.5 h-3.5" /> 일정 등록
                    </div>
                    <div className="text-slate-600 mt-1 space-y-0.5">
                      <div className="truncate">제목: <strong>{parsed.schedule?.title}</strong></div>
                      <div className="truncate">장소: {parsed.schedule?.location || '-'}</div>
                    </div>
                  </div>
                  <button
                    onClick={() => void addSchedule()}
                    className="w-full py-1.5 rounded-lg bg-amber-600 text-white font-semibold"
                  >
                    일정에 추가
                  </button>
                </div>
              </div>
            </div>
          )}

          {statusMsg && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-900 font-semibold">
              {statusMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
