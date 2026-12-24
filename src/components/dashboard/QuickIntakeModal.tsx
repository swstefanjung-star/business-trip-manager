import React, { useState } from 'react';
import { Building2, Calendar, Mail, Plane, Sparkles, Upload, X } from 'lucide-react';
import { RegionGrade, TripBundle } from '../../types/trip';
import { saveFileBlob } from '../../services/storage/localDb';
import { parseBusinessTripEmail } from '../../utils/emailParser';
import { formatBytes, uid } from '../../utils/format';
import { compressImageFile } from '../../utils/imageCompress';
import { inferDestinationFromAirport } from '../../utils/tripCompleteness';

interface Props {
  onClose: () => void;
  onCreateBundle: (bundle: TripBundle) => Promise<void>;
}

export const QuickIntakeModal: React.FC<Props> = ({ onClose, onCreateBundle }) => {
  const [mode, setMode] = useState<'flight' | 'hotel' | 'email'>('flight');
  const today = new Date().toISOString().slice(0, 10);

  // 항공권 선등록 폼
  const [flt, setFlt] = useState({
    airline: '대한항공 (KE)',
    flightNo: '',
    pnr: '',
    departureAirport: 'ICN',
    arrivalAirport: 'HND',
    departureTime: `${today}T09:00`,
    returnDate: today,
    seatNo: '',
    file: null as File | null,
  });

  // 호텔 선등록 폼
  const [htl, setHtl] = useState({
    hotelName: '',
    country: '일본',
    city: '도쿄',
    address: '',
    confirmationNo: '',
    checkInDate: today,
    checkOutDate: today,
    file: null as File | null,
  });

  // 이메일 원문 붙여넣기 선등록
  const [emailRaw, setEmailRaw] = useState('');

  const buildSkeleton = (opts: {
    id: string;
    title: string;
    country: string;
    city: string;
    regionGrade: RegionGrade;
    startDate: string;
    endDate: string;
    currency: string;
    exchangeRate: number;
  }): TripBundle => {
    const now = new Date().toISOString();
    return {
      trip: {
        id: opts.id,
        title: opts.title,
        purpose: '',
        destinationCountry: opts.country,
        destinationCity: opts.city,
        regionGrade: opts.regionGrade,
        organization: '',
        startDate: opts.startDate,
        endDate: opts.endDate,
        status: 'preparing',
        defaultCurrency: opts.currency,
        defaultExchangeRate: opts.exchangeRate,
        advancePaymentKrw: 0,
        corpSubmitted: false,
        personalSubmitted: false,
        paymentCompleted: false,
        paymentDate: '',
        paymentAmountKrw: 0,
        archivedAt: '',
        archiveChecksum: '',
        cloudStorageCleaned: false,
        notes: '빠른 접수(부분 정보 선등록)로 생성됨 — 상단 미입력 안내를 눌러 나머지 정보를 채우세요.',
        createdAt: now,
        updatedAt: now,
      },
      members: [],
      application: {
        tripId: opts.id,
        documentNo: `BT-${opts.startDate.replace(/-/g, '')}-01`,
        purposeDetail: '',
        expectedOutline: '',
        remarks: '',
        status: 'draft',
        updatedAt: now,
      },
      passports: [],
      flights: [],
      hotels: [],
      entryNotes: [],
      schedules: [],
      routes: [],
      restaurants: [],
      meetingMinutes: [],
      expenses: [],
      allowances: [],
      report: {
        tripId: opts.id,
        summary: '',
        dailyHighlights: '',
        meetingOutcomes: '',
        followUpPlan: '',
        issuesAndSuggestions: '',
        status: 'draft',
        updatedAt: now,
      },
      relatedDocs: [],
      files: [],
    };
  };

  const handleSubmitFlight = async (e: React.FormEvent) => {
    e.preventDefault();
    const tripId = uid();
    const inferred = inferDestinationFromAirport(flt.arrivalAirport) || {
      country: '해외',
      city: flt.arrivalAirport.toUpperCase(),
      regionGrade: 'overseas_a' as RegionGrade,
      currency: 'USD',
      exchangeRate: 1380,
    };
    const startDate = flt.departureTime.slice(0, 10) || today;
    const endDate = flt.returnDate >= startDate ? flt.returnDate : startDate;

    const bundle = buildSkeleton({
      id: tripId,
      title: `${inferred.city} 출장 (${flt.flightNo || '항공권 접수'})`,
      country: inferred.country,
      city: inferred.city,
      regionGrade: inferred.regionGrade,
      startDate,
      endDate,
      currency: inferred.currency,
      exchangeRate: inferred.exchangeRate,
    });

    let fileId: string | undefined;
    let fileName: string | undefined;
    if (flt.file) {
      const processed = flt.file.type.startsWith('image/') ? await compressImageFile(flt.file) : { blob: flt.file };
      const meta = await saveFileBlob(tripId, 'tickets', flt.file.name, processed.blob);
      fileId = meta.id;
      fileName = `${flt.file.name} (${formatBytes(meta.sizeBytes)})`;
      bundle.files.push(meta);
    }

    const fltId = uid();
    const schedId = uid();
    bundle.flights.push({
      id: fltId,
      tripId,
      segmentType: 'outbound',
      airline: flt.airline,
      flightNo: flt.flightNo || '편명미정',
      pnr: flt.pnr,
      departureAirport: flt.departureAirport.toUpperCase(),
      departureTerminal: '',
      departureTime: flt.departureTime,
      arrivalAirport: flt.arrivalAirport.toUpperCase(),
      arrivalTerminal: '',
      arrivalTime: flt.departureTime,
      seatNo: flt.seatNo,
      baggageInfo: '',
      fileId,
      fileName,
      syncedScheduleId: schedId,
    });

    bundle.schedules.push({
      id: schedId,
      tripId,
      date: startDate,
      startTime: flt.departureTime.slice(11, 16) || '09:00',
      endTime: flt.departureTime.slice(11, 16) || '12:00',
      type: 'transport',
      title: `출국 항공 (${flt.flightNo || flt.airline} ${flt.departureAirport.toUpperCase()} → ${flt.arrivalAirport.toUpperCase()})`,
      location: flt.arrivalAirport.toUpperCase(),
      address: flt.arrivalAirport.toUpperCase(),
      participantIds: [],
      notes: flt.pnr ? `예약번호: ${flt.pnr}` : '',
      linkedFlightId: fltId,
    });

    await onCreateBundle(bundle);
    onClose();
  };

  const handleSubmitHotel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!htl.hotelName.trim()) return;
    const tripId = uid();
    const isDom = htl.country.includes('한국') || htl.country.includes('대한민국');
    const bundle = buildSkeleton({
      id: tripId,
      title: `${htl.city || htl.hotelName} 출장 (호텔 접수)`,
      country: htl.country || '대한민국',
      city: htl.city,
      regionGrade: isDom ? 'domestic' : 'overseas_a',
      startDate: htl.checkInDate,
      endDate: htl.checkOutDate >= htl.checkInDate ? htl.checkOutDate : htl.checkInDate,
      currency: isDom ? 'KRW' : htl.country.includes('일본') ? 'JPY' : 'USD',
      exchangeRate: isDom ? 1 : htl.country.includes('일본') ? 9.5 : 1380,
    });

    let fileId: string | undefined;
    let fileName: string | undefined;
    if (htl.file) {
      const processed = htl.file.type.startsWith('image/') ? await compressImageFile(htl.file) : { blob: htl.file };
      const meta = await saveFileBlob(tripId, 'hotels', htl.file.name, processed.blob);
      fileId = meta.id;
      fileName = `${htl.file.name} (${formatBytes(meta.sizeBytes)})`;
      bundle.files.push(meta);
    }

    bundle.hotels.push({
      id: uid(),
      tripId,
      hotelName: htl.hotelName.trim(),
      address: htl.address.trim(),
      phone: '',
      checkInDate: htl.checkInDate,
      checkInTime: '15:00',
      checkOutDate: htl.checkOutDate,
      checkOutTime: '11:00',
      confirmationNo: htl.confirmationNo.trim(),
      roomType: '',
      breakfastIncluded: false,
      guestMemberIds: [],
      paymentMethod: 'corporate_card',
      currency: bundle.trip.defaultCurrency,
      totalAmountOriginal: 0,
      exchangeRate: bundle.trip.defaultExchangeRate,
      totalAmountKrw: 0,
      fileId,
      fileName,
      notes: '',
    });

    await onCreateBundle(bundle);
    onClose();
  };

  const handleSubmitEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailRaw.trim()) return;
    const parsed = parseBusinessTripEmail(emailRaw, today);
    const inferred =
      (parsed.flight?.arrivalAirport && inferDestinationFromAirport(parsed.flight.arrivalAirport)) ||
      (parsed.flight?.departureAirport && inferDestinationFromAirport(parsed.flight.departureAirport)) || {
        country: '대한민국',
        city: '',
        regionGrade: 'domestic' as RegionGrade,
        currency: parsed.expense?.currency || 'KRW',
        exchangeRate: parsed.expense?.currency === 'JPY' ? 9.5 : parsed.expense?.currency === 'USD' ? 1380 : 1,
      };

    const tripId = uid();
    const bundle = buildSkeleton({
      id: tripId,
      title: parsed.flight?.flightNo
        ? `${inferred.city || '출장'} (${parsed.flight.flightNo} 예약 접수)`
        : `${parsed.subject}`,
      country: inferred.country,
      city: inferred.city,
      regionGrade: inferred.regionGrade,
      startDate: parsed.detectedDate,
      endDate: parsed.detectedDate,
      currency: inferred.currency,
      exchangeRate: inferred.exchangeRate,
    });

    if (parsed.flight) {
      bundle.flights.push({
        id: uid(),
        tripId,
        segmentType: 'outbound',
        airline: parsed.flight.airline,
        flightNo: parsed.flight.flightNo || '미확인',
        pnr: parsed.flight.pnr,
        departureAirport: parsed.flight.departureAirport,
        departureTerminal: '',
        departureTime: `${parsed.detectedDate}T${parsed.detectedTime}`,
        arrivalAirport: parsed.flight.arrivalAirport,
        arrivalTerminal: '',
        arrivalTime: `${parsed.detectedDate}T${parsed.detectedTime}`,
        seatNo: '',
        baggageInfo: '',
      });
    }

    if (parsed.expense) {
      const rate = parsed.expense.currency === 'KRW' ? 1 : inferred.exchangeRate;
      bundle.expenses.push({
        id: uid(),
        tripId,
        date: parsed.detectedDate,
        settlementType: 'corporate_card',
        category: 'other',
        merchant: parsed.expense.merchant,
        currency: parsed.expense.currency,
        amountOriginal: parsed.expense.amountOriginal,
        exchangeRate: rate,
        amountKrw: Math.round(parsed.expense.amountOriginal * rate),
        purpose: '이메일 빠른 접수로 등록',
        receiptStatus: 'missing',
        settlementStatus: 'draft',
      });
    }

    if (parsed.schedule) {
      bundle.schedules.push({
        id: uid(),
        tripId,
        date: parsed.detectedDate,
        startTime: parsed.detectedTime,
        endTime: parsed.detectedTime,
        type: parsed.flight ? 'transport' : 'other',
        title: parsed.schedule.title,
        location: parsed.schedule.location,
        address: parsed.schedule.location,
        participantIds: [],
        notes: parsed.schedule.notes,
      });
    }

    await onCreateBundle(bundle);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 no-print">
      <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-blue-700" />
              순서 무관 빠른 접수 (먼저 도착한 정보부터 등록)
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              항공권·호텔·예약메일 중 먼저 도착한 것부터 등록하면 출장이 자동 생성되고, 부족한 항목을 안내해 드립니다.
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto text-xs">
          {/* 선등록 유형 선택 */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'flight', label: '✈ 항공권만 먼저', icon: Plane },
              { id: 'hotel', label: '🏨 호텔만 먼저', icon: Building2 },
              { id: 'email', label: '✉ 예약메일 붙여넣기', icon: Mail },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id as typeof mode)}
                className={`py-2 px-2 rounded-lg font-bold border transition ${
                  mode === m.id
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {mode === 'flight' && (
            <form onSubmit={handleSubmitFlight} className="space-y-3">
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-2.5 text-blue-900">
                도착 공항 코드(예: <strong>HND, NRT, KIX, JFK, FRA, SIN, PUS</strong>)만 입력하면 국가·도시·국기·통화·지역등급이 자동 설정됩니다!
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">항공사</label>
                  <input
                    value={flt.airline}
                    onChange={(e) => setFlt({ ...flt, airline: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">편명 *</label>
                  <input
                    required
                    placeholder="예: KE707"
                    value={flt.flightNo}
                    onChange={(e) => setFlt({ ...flt, flightNo: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">출발 공항 (IATA)</label>
                  <input
                    value={flt.departureAirport}
                    onChange={(e) => setFlt({ ...flt, departureAirport: e.target.value })}
                    placeholder="ICN"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">도착 공항 (IATA) *</label>
                  <input
                    required
                    value={flt.arrivalAirport}
                    onChange={(e) => setFlt({ ...flt, arrivalAirport: e.target.value })}
                    placeholder="HND / JFK / FRA / PUS"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">출발 일시 *</label>
                  <input
                    type="datetime-local"
                    required
                    value={flt.departureTime}
                    onChange={(e) => setFlt({ ...flt, departureTime: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">귀국 예정일</label>
                  <input
                    type="date"
                    value={flt.returnDate}
                    onChange={(e) => setFlt({ ...flt, returnDate: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">예약번호 (PNR)</label>
                  <input
                    placeholder="예: H8K2P9"
                    value={flt.pnr}
                    onChange={(e) => setFlt({ ...flt, pnr: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">e-티켓 첨부 (선택)</label>
                  <label className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 cursor-pointer hover:bg-slate-100">
                    <Upload className="w-3.5 h-3.5" />
                    <span className="truncate">{flt.file ? flt.file.name : 'PDF/이미지'}</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => setFlt({ ...flt, file: e.target.files?.[0] || null })}
                    />
                  </label>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300">
                  취소
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-blue-700 text-white font-bold hover:bg-blue-800">
                  항공권으로 출장 바로 생성
                </button>
              </div>
            </form>
          )}

          {mode === 'hotel' && (
            <form onSubmit={handleSubmitHotel} className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  required
                  placeholder="호텔명 *"
                  value={htl.hotelName}
                  onChange={(e) => setHtl({ ...htl, hotelName: e.target.value })}
                  className="col-span-2 px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
                <input
                  placeholder="국가 (예: 일본)"
                  value={htl.country}
                  onChange={(e) => setHtl({ ...htl, country: e.target.value })}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
                <input
                  placeholder="도시 (예: 도쿄)"
                  value={htl.city}
                  onChange={(e) => setHtl({ ...htl, city: e.target.value })}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">체크인 *</label>
                  <input
                    type="date"
                    required
                    value={htl.checkInDate}
                    onChange={(e) => setHtl({ ...htl, checkInDate: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">체크아웃 *</label>
                  <input
                    type="date"
                    required
                    value={htl.checkOutDate}
                    onChange={(e) => setHtl({ ...htl, checkOutDate: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <input
                  placeholder="호텔 주소"
                  value={htl.address}
                  onChange={(e) => setHtl({ ...htl, address: e.target.value })}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
                <input
                  placeholder="예약번호"
                  value={htl.confirmationNo}
                  onChange={(e) => setHtl({ ...htl, confirmationNo: e.target.value })}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <label className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-dashed border-blue-300 bg-blue-50/50 text-blue-800 font-semibold cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                {htl.file ? `첨부됨: ${htl.file.name}` : '호텔예약확약서 PDF/이미지 첨부 (선택)'}
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={(e) => setHtl({ ...htl, file: e.target.files?.[0] || null })}
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300">
                  취소
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-blue-700 text-white font-bold hover:bg-blue-800">
                  호텔 확약서로 출장 바로 생성
                </button>
              </div>
            </form>
          )}

          {mode === 'email' && (
            <form onSubmit={handleSubmitEmail} className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">항공권·호텔·미팅 예약 이메일 붙여넣기</span>
                <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 cursor-pointer font-semibold">
                  <Calendar className="w-3 h-3" /> .eml 열기
                  <input
                    type="file"
                    accept=".eml,.txt"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) setEmailRaw(await f.text());
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              <textarea
                required
                rows={7}
                value={emailRaw}
                onChange={(e) => setEmailRaw(e.target.value)}
                placeholder="예: 대한항공 KE707 ICN → HND 2027-01-15 09:00 예약번호 H8K2P9..."
                className="w-full p-2.5 border border-slate-300 rounded-lg"
              />
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300">
                  취소
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-blue-700 text-white font-bold hover:bg-blue-800">
                  자동 분석 후 출장 생성
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
