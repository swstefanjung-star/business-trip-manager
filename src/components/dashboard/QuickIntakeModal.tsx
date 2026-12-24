import React, { useState } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  ExternalLink,
  Mail,
  Plane,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  AllowancePolicy,
  MemberDirectoryEntry,
  REGION_GRADE_LABELS,
  RegionGrade,
  TripBundle,
  TripMember,
} from '../../types/trip';
import { saveFileBlob } from '../../services/storage/localDb';
import { buildAutoAllowanceForMember, detectRegionGradeByCountry } from '../../utils/allowanceCalc';
import {
  ParsedEmailExtract,
  buildGmailInboxUrl,
  getCollectionEmail,
  parseBusinessTripEmail,
} from '../../utils/emailParser';
import { formatBytes, formatCurrency, uid } from '../../utils/format';
import { compressImageFile } from '../../utils/imageCompress';
import { inferDestinationFromAirport } from '../../utils/tripCompleteness';

interface Props {
  bundles?: TripBundle[];
  directory?: MemberDirectoryEntry[];
  policies?: AllowancePolicy[];
  onClose: () => void;
  onCreateBundle: (bundle: TripBundle) => Promise<void>;
  onMergeIntoTrip?: (nextBundle: TripBundle) => Promise<void>;
}

export const QuickIntakeModal: React.FC<Props> = ({
  bundles = [],
  directory = [],
  policies = [],
  onClose,
  onCreateBundle,
  onMergeIntoTrip,
}) => {
  // Gmail 접수 임의생성을 기본 탭으로 노출
  const [mode, setMode] = useState<'email' | 'flight' | 'hotel'>('email');
  const today = new Date().toISOString().slice(0, 10);
  const collectionEmail = getCollectionEmail();

  // 1. Gmail 접수 -> 실시간 분석 & 수정 가능한 출장 초안 상태
  const [emailRaw, setEmailRaw] = useState('');
  const [emailFile, setEmailFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedEmailExtract | null>(null);
  const [targetTripId, setTargetTripId] = useState<string>('__new__');
  const [draft, setDraft] = useState({
    title: '',
    country: '해외',
    city: '',
    regionGrade: 'overseas_a' as RegionGrade,
    organization: '',
    purpose: '',
    startDate: today,
    endDate: today,
    currency: 'USD',
    exchangeRate: 1400,
    includeFlight: true,
    includeHotel: true,
    includeExpense: true,
    includeSchedule: true,
    includePrimaryMember: true,
  });

  // 2. 항공권 선등록 폼
  const [flt, setFlt] = useState({
    airline: '대한항공 (KE)',
    flightNo: '',
    pnr: '',
    departureAirport: 'PUS',
    arrivalAirport: 'PVG',
    departureTime: `${today}T09:00`,
    returnDate: today,
    seatNo: '',
    file: null as File | null,
  });

  // 3. 호텔 선등록 폼
  const [htl, setHtl] = useState({
    hotelName: '',
    country: '중국',
    city: '상하이',
    address: '',
    confirmationNo: '',
    checkInDate: today,
    checkOutDate: today,
    file: null as File | null,
  });

  const attachDefaultMemberAndAllowance = (bundle: TripBundle): TripBundle => {
    const primary = directory[0];
    if (!primary) return bundle;
    const memberId = uid();
    const member: TripMember = {
      id: memberId,
      tripId: bundle.trip.id,
      directoryId: primary.id,
      nameKr: primary.nameKr,
      nameEn: primary.nameEn,
      department: primary.department,
      rank: primary.rank || '부장',
      role: 'leader',
      phone: primary.phone,
      email: primary.email,
      emergencyContact: primary.emergencyContact,
      notes: '',
    };
    const nextMembers = [...bundle.members, member];
    const nextAllowances =
      policies.length > 0
        ? [...bundle.allowances, buildAutoAllowanceForMember(bundle.trip, member, policies)]
        : bundle.allowances;
    return {
      ...bundle,
      members: nextMembers,
      allowances: nextAllowances,
      application: {
        ...bundle.application,
        applicantDept: primary.department,
        applicantName: primary.nameKr,
        applicantRank: primary.rank || '부장',
      },
    };
  };

  const buildSkeleton = (opts: {
    id: string;
    title: string;
    purpose?: string;
    organization?: string;
    country: string;
    city: string;
    regionGrade: RegionGrade;
    startDate: string;
    endDate: string;
    currency: string;
    exchangeRate: number;
    note?: string;
  }): TripBundle => {
    const now = new Date().toISOString();
    return {
      trip: {
        id: opts.id,
        title: opts.title,
        purpose: opts.purpose || '',
        destinationCountry: opts.country,
        destinationCity: opts.city,
        regionGrade: opts.regionGrade,
        organization: opts.organization || '',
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
        notes: opts.note || 'Gmail 접수로 임의생성됨 — 체크리스트에서 부족한 항목을 수정·보완하세요.',
        createdAt: now,
        updatedAt: now,
      },
      members: [],
      application: {
        tripId: opts.id,
        documentNo: `BT-${opts.startDate.replace(/-/g, '')}-01`,
        purposeDetail: opts.purpose || '',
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

  // 이메일 텍스트 실시간 분석 -> 수정 가능한 임의생성 초안 자동 세팅
  const analyzeEmailText = (raw: string) => {
    setEmailRaw(raw);
    if (!raw.trim()) {
      setParsed(null);
      return;
    }
    const p = parseBusinessTripEmail(raw, today);
    setParsed(p);

    const airportInferred =
      (p.flight?.arrivalAirport && inferDestinationFromAirport(p.flight.arrivalAirport)) ||
      (p.flight?.departureAirport && inferDestinationFromAirport(p.flight.departureAirport)) ||
      null;

    const place = p.inferredPlace || airportInferred || {
      country: '해외',
      city: '',
      regionGrade: 'overseas_a' as RegionGrade,
      currency: p.expense?.currency || 'USD',
      exchangeRate: p.expense?.currency === 'KRW' ? 1 : 1400,
    };

    const autoTitle = place.city
      ? `${place.country} ${place.city} 출장${p.organization ? ` (${p.organization})` : ''}`
      : p.subject;

    // 날짜 또는 도시가 겹치는 기존 출장이 있으면 자동 후보 추천 (새 생성도 1클릭 선택 가능)
    const matchedExisting = bundles.find((b) => {
      const sameCity = place.city && b.trip.destinationCity.includes(place.city);
      const dateOverlap =
        p.detectedDate >= b.trip.startDate && p.detectedDate <= b.trip.endDate;
      return Boolean(sameCity && dateOverlap);
    });
    setTargetTripId(matchedExisting && onMergeIntoTrip ? matchedExisting.trip.id : '__new__');

    setDraft({
      title: autoTitle,
      country: place.country,
      city: place.city,
      regionGrade: place.regionGrade,
      organization: p.organization || p.hotel?.hotelName || '',
      purpose: p.purpose || p.subject,
      startDate: p.detectedDate,
      endDate: p.detectedEndDate >= p.detectedDate ? p.detectedEndDate : p.detectedDate,
      currency: place.currency,
      exchangeRate: place.exchangeRate,
      includeFlight: Boolean(p.flight),
      includeHotel: Boolean(p.hotel),
      includeExpense: Boolean(p.expense && !p.flight),
      includeSchedule: Boolean(p.schedule),
      includePrimaryMember: true,
    });
  };

  const handleSubmitEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailRaw.trim() || !parsed) return;

    const isMerge = targetTripId !== '__new__' && onMergeIntoTrip;
    const existingTarget = isMerge ? bundles.find((b) => b.trip.id === targetTripId) : undefined;

    let bundle: TripBundle = existingTarget
      ? {
          ...existingTarget,
          flights: [...existingTarget.flights],
          hotels: [...(existingTarget.hotels || [])],
          expenses: [...existingTarget.expenses],
          schedules: [...existingTarget.schedules],
          files: [...existingTarget.files],
        }
      : buildSkeleton({
          id: uid(),
          title: draft.title.trim() || parsed.subject,
          purpose: draft.purpose.trim(),
          organization: draft.organization.trim(),
          country: draft.country.trim() || '해외',
          city: draft.city.trim(),
          regionGrade: draft.regionGrade,
          startDate: draft.startDate || today,
          endDate: draft.endDate >= draft.startDate ? draft.endDate : draft.startDate,
          currency: draft.currency || 'USD',
          exchangeRate: draft.exchangeRate || 1,
        });

    const tripId = bundle.trip.id;

    // 첨부파일(PDF/이미지)이 함께 선택된 경우 저장
    let attachedFileId: string | undefined;
    let attachedFileName: string | undefined;
    if (emailFile) {
      const folder = draft.includeHotel && parsed.hotel ? 'hotels' : draft.includeFlight && parsed.flight ? 'tickets' : 'docs';
      const processed = emailFile.type.startsWith('image/')
        ? await compressImageFile(emailFile)
        : { blob: emailFile };
      const meta = await saveFileBlob(tripId, folder, emailFile.name, processed.blob);
      attachedFileId = meta.id;
      attachedFileName = `${emailFile.name} (${formatBytes(meta.sizeBytes)})`;
      bundle.files.push(meta);
    }

    if (draft.includeFlight && parsed.flight) {
      const segList =
        parsed.flight.allFlightNos.length > 0 ? parsed.flight.allFlightNos : [parsed.flight.flightNo || '미확인'];
      segList.forEach((fno, idx) => {
        bundle.flights.push({
          id: uid(),
          tripId,
          segmentType: idx === 0 ? 'outbound' : idx === segList.length - 1 ? 'inbound' : 'transit',
          airline: parsed.flight!.airline,
          flightNo: fno,
          pnr: parsed.flight!.pnr,
          departureAirport: idx === segList.length - 1 && segList.length > 1 ? parsed.flight!.arrivalAirport : parsed.flight!.departureAirport,
          departureTerminal: '',
          departureTime: `${idx === segList.length - 1 && segList.length > 1 ? draft.endDate : draft.startDate}T${parsed.detectedTime}`,
          arrivalAirport: idx === segList.length - 1 && segList.length > 1 ? parsed.flight!.departureAirport : parsed.flight!.arrivalAirport,
          arrivalTerminal: '',
          arrivalTime: `${idx === segList.length - 1 && segList.length > 1 ? draft.endDate : draft.startDate}T${parsed.detectedTime}`,
          seatNo: '',
          baggageInfo: '',
          fileId: idx === 0 ? attachedFileId : undefined,
          fileName: idx === 0 ? attachedFileName : undefined,
        });
      });
    }

    if (draft.includeHotel && parsed.hotel) {
      bundle.hotels.push({
        id: uid(),
        tripId,
        hotelName: parsed.hotel.hotelName,
        address: draft.city || '',
        phone: '',
        checkInDate: draft.startDate,
        checkInTime: '15:00',
        checkOutDate: draft.endDate,
        checkOutTime: '11:00',
        confirmationNo: parsed.hotel.confirmationNo,
        roomType: '',
        breakfastIncluded: false,
        guestMemberIds: [],
        paymentMethod: 'corporate_card',
        currency: draft.currency,
        totalAmountOriginal: 0,
        exchangeRate: draft.exchangeRate,
        totalAmountKrw: 0,
        fileId: attachedFileId,
        fileName: attachedFileName,
        notes: 'Gmail 접수로 자동 등록됨',
      });
    }

    if (draft.includeExpense && parsed.expense) {
      const rate = parsed.expense.currency === 'KRW' ? 1 : draft.exchangeRate || 1400;
      bundle.expenses.push({
        id: uid(),
        tripId,
        date: draft.startDate,
        settlementType: 'corporate_card',
        category: parsed.flight ? 'transport' : parsed.hotel ? 'lodging' : 'other',
        merchant: parsed.expense.merchant,
        currency: parsed.expense.currency,
        amountOriginal: parsed.expense.amountOriginal,
        exchangeRate: rate,
        amountKrw: Math.round(parsed.expense.amountOriginal * rate),
        purpose: 'Gmail 접수로 등록됨',
        receiptStatus: attachedFileId ? 'attached' : 'missing',
        receiptFileId: attachedFileId,
        receiptFileName: attachedFileName,
        settlementStatus: 'draft',
      });
    }

    if (draft.includeSchedule && parsed.schedule) {
      bundle.schedules.push({
        id: uid(),
        tripId,
        date: draft.startDate,
        startTime: parsed.detectedTime,
        endTime: parsed.detectedTime,
        type: parsed.flight ? 'transport' : parsed.hotel ? 'lodging' : 'other',
        title: parsed.schedule.title,
        location: parsed.schedule.location,
        address: parsed.schedule.location,
        participantIds: [],
        notes: parsed.schedule.notes,
      });
    }

    if (existingTarget && onMergeIntoTrip) {
      await onMergeIntoTrip(bundle);
    } else {
      if (draft.includePrimaryMember) {
        bundle = attachDefaultMemberAndAllowance(bundle);
      }
      await onCreateBundle(bundle);
    }
    onClose();
  };

  const handleSubmitFlight = async (e: React.FormEvent) => {
    e.preventDefault();
    const tripId = uid();
    const inferred = inferDestinationFromAirport(flt.arrivalAirport) || {
      country: '해외',
      city: flt.arrivalAirport.toUpperCase(),
      regionGrade: 'overseas_a' as RegionGrade,
      currency: 'USD',
      exchangeRate: 1400,
    };
    const startDate = flt.departureTime.slice(0, 10) || today;
    const endDate = flt.returnDate >= startDate ? flt.returnDate : startDate;

    let bundle = buildSkeleton({
      id: tripId,
      title: `${inferred.country} ${inferred.city} 출장 (${flt.flightNo || '항공권 접수'})`,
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

    bundle = attachDefaultMemberAndAllowance(bundle);
    await onCreateBundle(bundle);
    onClose();
  };

  const handleSubmitHotel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!htl.hotelName.trim()) return;
    const tripId = uid();
    const regionGrade = detectRegionGradeByCountry(htl.country);
    const isDom = regionGrade === 'domestic';
    let bundle = buildSkeleton({
      id: tripId,
      title: `${htl.city || htl.hotelName} 출장 (호텔 접수)`,
      country: htl.country || '대한민국',
      city: htl.city,
      regionGrade,
      startDate: htl.checkInDate,
      endDate: htl.checkOutDate >= htl.checkInDate ? htl.checkOutDate : htl.checkInDate,
      currency: isDom ? 'KRW' : htl.country.includes('일본') ? 'JPY' : htl.country.includes('중국') ? 'CNY' : htl.country.includes('노르웨이') ? 'NOK' : 'USD',
      exchangeRate: isDom ? 1 : htl.country.includes('일본') ? 9.5 : htl.country.includes('중국') ? 192 : htl.country.includes('노르웨이') ? 130 : 1400,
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

    bundle = attachDefaultMemberAndAllowance(bundle);
    await onCreateBundle(bundle);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 no-print">
      <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-emerald-700" />
              Gmail 접수 → 출장 임의생성 · 수정
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Gmail에 접수된 항공권·호텔·출장신청서 메일을 붙여넣으면 출장 초안을 자동 생성하고, 바로 수정하거나 기존 출장에 합칠 수 있습니다.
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
              { id: 'email', label: '✉ Gmail 접수로 임의생성', icon: Mail },
              { id: 'flight', label: '✈ 항공권만 먼저', icon: Plane },
              { id: 'hotel', label: '🏨 호텔만 먼저', icon: Building2 },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id as typeof mode)}
                className={`py-2 px-2 rounded-lg font-bold border transition ${
                  mode === m.id
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {mode === 'email' && (
            <form onSubmit={handleSubmitEmail} className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-red-50/70 border border-red-200 rounded-lg px-3 py-2">
                <div className="text-red-950 font-semibold">
                  수집 메일: <span className="font-mono">{collectionEmail || '미설정'}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {collectionEmail && (
                    <a
                      href={buildGmailInboxUrl(collectionEmail)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-red-300 text-red-700 font-bold hover:bg-red-50"
                    >
                      Gmail 열기 <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white cursor-pointer font-semibold hover:bg-slate-50">
                    <Calendar className="w-3 h-3" /> .eml 열기
                    <input
                      type="file"
                      accept=".eml,.txt"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) analyzeEmailText(await f.text());
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white cursor-pointer font-semibold hover:bg-slate-50">
                    <Upload className="w-3 h-3" /> {emailFile ? emailFile.name.slice(0, 12) : '첨부 PDF/사진'}
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => setEmailFile(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>
              </div>

              <textarea
                required
                rows={5}
                value={emailRaw}
                onChange={(e) => analyzeEmailText(e.target.value)}
                placeholder="Gmail에서 받은 항공권 e-티켓, 호텔 확약서, 출장신청서 메일 본문을 그대로 복사해서 붙여넣으세요. 붙여넣는 즉시 아래에 수정 가능한 출장 초안이 자동 생성됩니다."
                className="w-full p-2.5 border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />

              {/* 실시간 자동 분석 결과 & 수정 가능한 임의생성 초안 */}
              {parsed && (
                <div className="bg-emerald-50/50 border border-emerald-200 rounded-xl p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-extrabold text-emerald-950 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                      자동 추출 완료 — 아래 초안을 수정한 뒤 저장하세요
                    </div>
                    {bundles.length > 0 && onMergeIntoTrip && (
                      <select
                        value={targetTripId}
                        onChange={(e) => setTargetTripId(e.target.value)}
                        className="px-2.5 py-1 rounded-lg border border-emerald-300 bg-white font-bold text-emerald-950"
                      >
                        <option value="__new__">+ 새 출장으로 임의생성</option>
                        {bundles.map((b) => (
                          <option key={b.trip.id} value={b.trip.id}>
                            기존 출장에 추가: {b.trip.title} ({b.trip.startDate})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {targetTripId === '__new__' && (
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        required
                        value={draft.title}
                        onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                        placeholder="출장명 *"
                        className="col-span-2 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-bold"
                      />
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-0.5">출발일</label>
                        <input
                          type="date"
                          value={draft.startDate}
                          onChange={(e) => setDraft({ ...draft, startDate: e.target.value })}
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-0.5">귀국일</label>
                        <input
                          type="date"
                          value={draft.endDate}
                          onChange={(e) => setDraft({ ...draft, endDate: e.target.value })}
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                      <input
                        value={draft.country}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            country: e.target.value,
                            regionGrade: detectRegionGradeByCountry(e.target.value),
                          })
                        }
                        placeholder="국가"
                        className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                      />
                      <input
                        value={draft.city}
                        onChange={(e) => setDraft({ ...draft, city: e.target.value })}
                        placeholder="도시"
                        className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                      />
                      <select
                        value={draft.regionGrade}
                        onChange={(e) => setDraft({ ...draft, regionGrade: e.target.value as RegionGrade })}
                        className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                      >
                        {(Object.keys(REGION_GRADE_LABELS) as RegionGrade[]).map((g) => (
                          <option key={g} value={g}>
                            {REGION_GRADE_LABELS[g]}
                          </option>
                        ))}
                      </select>
                      <input
                        value={draft.organization}
                        onChange={(e) => setDraft({ ...draft, organization: e.target.value })}
                        placeholder="방문기관 / 출장업체"
                        className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                      />
                      <input
                        value={draft.purpose}
                        onChange={(e) => setDraft({ ...draft, purpose: e.target.value })}
                        placeholder="출장 목적"
                        className="col-span-2 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                  )}

                  {/* 자동 반영할 추출 항목 체크박스 */}
                  <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-slate-800">
                    {parsed.flight && (
                      <label className="inline-flex items-center gap-1 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.includeFlight}
                          onChange={(e) => setDraft({ ...draft, includeFlight: e.target.checked })}
                          className="accent-emerald-700"
                        />
                        항공편 ({parsed.flight.allFlightNos.join(', ') || parsed.flight.flightNo || '추출됨'}
                        {parsed.flight.pnr ? ` · ${parsed.flight.pnr}` : ''})
                      </label>
                    )}
                    {parsed.hotel && (
                      <label className="inline-flex items-center gap-1 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.includeHotel}
                          onChange={(e) => setDraft({ ...draft, includeHotel: e.target.checked })}
                          className="accent-emerald-700"
                        />
                        호텔 ({parsed.hotel.hotelName})
                      </label>
                    )}
                    {parsed.expense && (
                      <label className="inline-flex items-center gap-1 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.includeExpense}
                          onChange={(e) => setDraft({ ...draft, includeExpense: e.target.checked })}
                          className="accent-emerald-700"
                        />
                        결제금액 ({formatCurrency(parsed.expense.amountOriginal, parsed.expense.currency)})
                        {parsed.flight && (
                          <span className="text-[10px] text-purple-700 font-normal">
                            — 항공권 회사 직접정산 기본 제외 (직접 결제 시 체크)
                          </span>
                        )}
                      </label>
                    )}
                    <label className="inline-flex items-center gap-1 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.includeSchedule}
                        onChange={(e) => setDraft({ ...draft, includeSchedule: e.target.checked })}
                        className="accent-emerald-700"
                      />
                      일정표 등록
                    </label>
                    {targetTripId === '__new__' && directory[0] && (
                      <label className="inline-flex items-center gap-1 font-semibold cursor-pointer text-blue-800">
                        <input
                          type="checkbox"
                          checked={draft.includePrimaryMember}
                          onChange={(e) => setDraft({ ...draft, includePrimaryMember: e.target.checked })}
                          className="accent-blue-700"
                        />
                        내 정보({directory[0].nameKr} {directory[0].rank}) + 제수당 자동 생성
                      </label>
                    )}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300">
                  취소
                </button>
                <button
                  type="submit"
                  disabled={!parsed}
                  className="px-4 py-2 rounded-lg bg-emerald-700 text-white font-bold hover:bg-emerald-800 disabled:opacity-40"
                >
                  {targetTripId === '__new__' ? '출장 임의생성 후 바로 열기' : '선택한 기존 출장에 반영'}
                </button>
              </div>
            </form>
          )}

          {mode === 'flight' && (
            <form onSubmit={handleSubmitFlight} className="space-y-3">
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-2.5 text-blue-900">
                도착 공항 코드(예: <strong>PVG, OSL, HND, JFK, FRA, SIN, PUS</strong>)만 입력하면 국가·도시·국기·통화·지역등급·본인 제수당이 자동 설정됩니다.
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
                    placeholder="예: KE2071"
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
                    placeholder="PUS / ICN"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">도착 공항 (IATA) *</label>
                  <input
                    required
                    value={flt.arrivalAirport}
                    onChange={(e) => setFlt({ ...flt, arrivalAirport: e.target.value })}
                    placeholder="PVG / OSL / HND / FRA"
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
                    placeholder="예: ABC123"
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
                  placeholder="국가 (예: 중국, 노르웨이)"
                  value={htl.country}
                  onChange={(e) => setHtl({ ...htl, country: e.target.value })}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
                <input
                  placeholder="도시 (예: 상하이, 오슬로)"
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
        </div>
      </div>
    </div>
  );
};
