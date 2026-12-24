import React, { useState } from 'react';
import {
  AlertTriangle,
  BookUser,
  CalendarPlus,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FileText,
  MessageSquare,
  Paperclip,
  Pencil,
  Phone,
  Pin,
  Plane,
  Plus,
  Printer,
  Save,
  Settings2,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  AllowancePolicy,
  ENTRY_CATEGORY_LABELS,
  EntryNoteCategory,
  EntryNoteItem,
  FlightRecord,
  FlightSegmentType,
  MemberDirectoryEntry,
  MemberRole,
  PassportRecord,
  REGION_GRADE_LABELS,
  RegionGrade,
  TripBundle,
  TripMember,
} from '../../types/trip';
import { saveFileBlob } from '../../services/storage/localDb';
import { buildAutoAllowanceForMember } from '../../utils/allowanceCalc';
import {
  calcTripDaysNights,
  checkPassportExpiryWarning,
  formatBytes,
  formatKrw,
  maskPhone,
  maskSecret,
  uid,
} from '../../utils/format';
import { compressImageFile } from '../../utils/imageCompress';

interface Props {
  bundle: TripBundle;
  policies: AllowancePolicy[];
  directory: MemberDirectoryEntry[];
  section?: 'application' | 'flights';
  forcedSub?: 'members' | 'application' | 'passports' | 'flights' | 'entry';
  onChangeBundle: (next: TripBundle) => Promise<void>;
  onSaveToDirectory: (entry: MemberDirectoryEntry) => Promise<void>;
  onPreviewFile: (fileId: string) => void;
}

const ROLE_LABELS: Record<MemberRole, string> = {
  leader: '대표 출장자',
  companion: '동행자',
  local_join: '현지 합류',
};

const SEGMENT_LABELS: Record<FlightSegmentType, string> = {
  outbound: '출국',
  transit: '경유',
  inbound: '귀국',
};

const ENTRY_TEMPLATES: Record<string, Omit<EntryNoteItem, 'id' | 'tripId'>[]> = {
  japan: [
    { category: 'visa', title: 'Visit Japan Web 사전 등록 (입국·세관 QR)', detail: '출발 24시간 전까지 QR코드 캡처 저장 (한국 여권 무비자 90일)', checked: false, pinned: true },
    { category: 'prohibited', title: '축산물·과일 반입 엄격 금지', detail: '육포·햄·소시지 등 반입 시 벌금. 상비약 영문 성분 확인 권장.', checked: false, pinned: true },
    { category: 'checklist', title: '100V A타입 어댑터 & eSIM/로밍 개통', detail: '일본 100V 멀티어댑터, 교통카드(Suica/PASMO) 준비', checked: false, pinned: false },
    { category: 'emergency', title: '주일 한국 대사관 긴급연락처', detail: '+81-3-3452-7611 / 영사콜센터 +82-2-3210-0404', checked: false, pinned: false },
  ],
  usa: [
    { category: 'visa', title: 'ESTA 전자여행허가 승인 확인 (출발 72시간 전)', detail: '승인서 사본 출력 및 유효기간 확인 (최대 90일 체류)', checked: false, pinned: true },
    { category: 'customs', title: '입국심사 목적·숙소·귀국편 증빙 준비', detail: '초청장/회의 일정표, 호텔 바우처, 귀국 항공권 영문 사본 지참', checked: false, pinned: true },
    { category: 'checklist', title: '110V 어댑터 · 미국 로밍/eSIM · 해외결제 카드 한도', detail: '팁 문화 대비 소액 달러($1/$5) 현금 준비', checked: false, pinned: false },
  ],
  europe: [
    { category: 'visa', title: '솅겐 협약국 입국 요건 및 여권 잔여기간 확인', detail: '출국 예정일 기준 여권 잔여 3~6개월 이상 및 왕복 항공권·숙소 증빙', checked: false, pinned: true },
    { category: 'checklist', title: '여행자보험 영문 증서 & 유로 소액 환전', detail: '소매치기 대비 여권 사본 별도 보관, 유럽 230V/영국 3핀 확인', checked: false, pinned: false },
  ],
  china: [
    { category: 'visa', title: '중국 비자/무비자 요건 및 입국카드 확인', detail: '최신 상용 무비자/초청장 요건 출발 전 재확인 필수', checked: false, pinned: true },
    { category: 'checklist', title: '알리페이/위챗페이 카드 연동 & 로밍(VPN)', detail: '현지 결제는 알리페이/위챗페이 중심, 국내 통신사 로밍 시 해외 앱 접속 원활', checked: false, pinned: true },
  ],
  domestic: [
    { category: 'checklist', title: '신분증 · 법인카드 · 명함 · 노트북 충전기 점검', detail: 'KTX/국내선 탑승권 모바일 발권 및 숙소 예약번호 확인', checked: false, pinned: false },
  ],
};

export const PreTripTab: React.FC<Props> = ({
  bundle,
  policies,
  directory,
  section,
  forcedSub,
  onChangeBundle,
  onSaveToDirectory,
  onPreviewFile,
}) => {
  const defaultSub = forcedSub || (section === 'flights' ? 'flights' : 'application');
  const [sub, setSub] = useState<'members' | 'application' | 'passports' | 'flights' | 'entry'>(defaultSub);
  React.useEffect(() => {
    if (forcedSub) {
      setSub(forcedSub);
      return;
    }
    if (section === 'application' && sub !== 'application' && sub !== 'members') {
      setSub('application');
    } else if (section === 'flights' && sub !== 'flights' && sub !== 'passports' && sub !== 'entry') {
      setSub('flights');
    }
  }, [section, forcedSub]);
  const [showSecrets, setShowSecrets] = useState(false);
  const [showTripEdit, setShowTripEdit] = useState(false);
  const [copiedPnr, setCopiedPnr] = useState('');

  // 출장 기본정보 편집 폼
  const [tripForm, setTripForm] = useState({
    title: bundle.trip.title,
    purpose: bundle.trip.purpose,
    destinationCountry: bundle.trip.destinationCountry,
    destinationCity: bundle.trip.destinationCity,
    regionGrade: bundle.trip.regionGrade,
    organization: bundle.trip.organization,
    startDate: bundle.trip.startDate,
    endDate: bundle.trip.endDate,
    defaultCurrency: bundle.trip.defaultCurrency,
    defaultExchangeRate: bundle.trip.defaultExchangeRate,
  });

  // 출장자 폼 (추가/수정 겸용)
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [mForm, setMForm] = useState<Omit<TripMember, 'id' | 'tripId'>>({
    nameKr: '',
    nameEn: '',
    department: '',
    rank: '과장/선임',
    role: 'companion',
    phone: '',
    email: '',
    emergencyContact: '',
    notes: '',
  });

  // 여권 폼 (추가/수정 겸용)
  const [editingPassId, setEditingPassId] = useState<string | null>(null);
  const [pForm, setPForm] = useState({
    tripMemberId: bundle.members[0]?.id || '',
    passportNumber: '',
    englishName: '',
    issueDate: '',
    expiryDate: '',
    notes: '',
  });

  // 항공권 폼 (추가/수정 겸용)
  const [editingFlightId, setEditingFlightId] = useState<string | null>(null);
  const [fForm, setFForm] = useState({
    tripMemberId: bundle.members[0]?.id || '',
    segmentType: 'outbound' as FlightSegmentType,
    airline: '',
    flightNo: '',
    pnr: '',
    departureAirport: '',
    departureTerminal: '',
    departureTime: `${bundle.trip.startDate}T09:00`,
    arrivalAirport: '',
    arrivalTerminal: '',
    arrivalTime: `${bundle.trip.startDate}T12:00`,
    seatNo: '',
    baggageInfo: '위탁 23kg / 기내 10kg',
  });

  // 입출국 유의사항 폼 (추가/수정 겸용)
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [eForm, setEForm] = useState({
    category: 'checklist' as EntryNoteCategory,
    title: '',
    detail: '',
    pinned: false,
  });

  const uniqueRanks = Array.from(new Set(policies.map((p) => p.rank)));

  const handleSaveTripInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextTrip = { ...bundle.trip, ...tripForm };
    // 기간/지역등급 변경 시 제수당 일수·단가 자동 재계산
    const nextAllowances = bundle.members.map((m) => {
      const existing = bundle.allowances.find((a) => a.tripMemberId === m.id);
      return buildAutoAllowanceForMember(nextTrip, m, policies, existing);
    });
    await onChangeBundle({
      ...bundle,
      trip: nextTrip,
      allowances: nextAllowances,
    });
    setShowTripEdit(false);
  };

  const resetMemberForm = () => {
    setEditingMemberId(null);
    setMForm({
      nameKr: '',
      nameEn: '',
      department: '',
      rank: '과장/선임',
      role: 'companion',
      phone: '',
      email: '',
      emergencyContact: '',
      notes: '',
    });
  };

  const handleSubmitMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mForm.nameKr.trim()) return;

    if (editingMemberId) {
      const updatedMember: TripMember = { id: editingMemberId, tripId: bundle.trip.id, ...mForm };
      const existingAllow = bundle.allowances.find((a) => a.tripMemberId === editingMemberId);
      const rebuiltAllow = buildAutoAllowanceForMember(bundle.trip, updatedMember, policies, existingAllow);
      await onChangeBundle({
        ...bundle,
        members: bundle.members.map((m) => (m.id === editingMemberId ? updatedMember : m)),
        allowances: existingAllow
          ? bundle.allowances.map((a) => (a.tripMemberId === editingMemberId ? rebuiltAllow : a))
          : [...bundle.allowances, rebuiltAllow],
      });
    } else {
      const newMember: TripMember = { id: uid(), tripId: bundle.trip.id, ...mForm };
      const autoAllowance = buildAutoAllowanceForMember(bundle.trip, newMember, policies);
      await onChangeBundle({
        ...bundle,
        members: [...bundle.members, newMember],
        allowances: [...bundle.allowances, autoAllowance],
      });
    }
    resetMemberForm();
  };

  const startEditMember = (m: TripMember) => {
    setEditingMemberId(m.id);
    setMForm({
      directoryId: m.directoryId,
      nameKr: m.nameKr,
      nameEn: m.nameEn,
      department: m.department,
      rank: m.rank,
      role: m.role,
      phone: m.phone,
      email: m.email,
      emergencyContact: m.emergencyContact,
      notes: m.notes,
    });
  };

  const handleImportFromDirectory = async (entry: MemberDirectoryEntry) => {
    const newMember: TripMember = {
      id: uid(),
      tripId: bundle.trip.id,
      directoryId: entry.id,
      nameKr: entry.nameKr,
      nameEn: entry.nameEn,
      department: entry.department,
      rank: entry.rank,
      role: bundle.members.length === 0 ? 'leader' : 'companion',
      phone: entry.phone,
      email: entry.email,
      emergencyContact: entry.emergencyContact,
      notes: entry.notes,
    };
    const autoAllowance = buildAutoAllowanceForMember(bundle.trip, newMember, policies);
    await onChangeBundle({
      ...bundle,
      members: [...bundle.members, newMember],
      allowances: [...bundle.allowances, autoAllowance],
    });
  };

  const handleDeleteMember = async (memberId: string) => {
    await onChangeBundle({
      ...bundle,
      members: bundle.members.filter((m) => m.id !== memberId),
      allowances: bundle.allowances.filter((a) => a.tripMemberId !== memberId),
    });
  };

  const handleSubmitPassport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pForm.passportNumber.trim()) return;
    const member = bundle.members.find((m) => m.id === pForm.tripMemberId);

    if (editingPassId) {
      await onChangeBundle({
        ...bundle,
        passports: bundle.passports.map((p) =>
          p.id === editingPassId
            ? {
                ...p,
                tripMemberId: pForm.tripMemberId,
                passportNumber: pForm.passportNumber.trim(),
                englishName: pForm.englishName || member?.nameEn || '',
                issueDate: pForm.issueDate,
                expiryDate: pForm.expiryDate,
                notes: pForm.notes,
              }
            : p
        ),
      });
    } else {
      await onChangeBundle({
        ...bundle,
        passports: [
          ...bundle.passports,
          {
            id: uid(),
            tripId: bundle.trip.id,
            tripMemberId: pForm.tripMemberId || bundle.members[0]?.id || '',
            passportNumber: pForm.passportNumber.trim(),
            englishName: pForm.englishName || member?.nameEn || '',
            issueDate: pForm.issueDate,
            expiryDate: pForm.expiryDate,
            notes: pForm.notes,
          },
        ],
      });
    }
    setEditingPassId(null);
    setPForm({
      tripMemberId: bundle.members[0]?.id || '',
      passportNumber: '',
      englishName: '',
      issueDate: '',
      expiryDate: '',
      notes: '',
    });
  };

  const startEditPassport = (p: PassportRecord) => {
    setEditingPassId(p.id);
    setPForm({
      tripMemberId: p.tripMemberId,
      passportNumber: p.passportNumber,
      englishName: p.englishName,
      issueDate: p.issueDate,
      expiryDate: p.expiryDate,
      notes: p.notes,
    });
  };

  const handleUploadPassportFile = async (passportId: string, file: File) => {
    const processed = file.type.startsWith('image/')
      ? await compressImageFile(file)
      : { blob: file, mimeType: file.type };
    const meta = await saveFileBlob(bundle.trip.id, 'passports', file.name, processed.blob);
    await onChangeBundle({
      ...bundle,
      passports: bundle.passports.map((p) =>
        p.id === passportId ? { ...p, fileId: meta.id, fileName: `${file.name} (${formatBytes(meta.sizeBytes)})` } : p
      ),
      files: [...bundle.files, meta],
    });
  };

  const handleSubmitFlight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fForm.flightNo.trim()) return;
    if (editingFlightId) {
      await onChangeBundle({
        ...bundle,
        flights: bundle.flights.map((f) => (f.id === editingFlightId ? { ...f, ...fForm } : f)),
      });
    } else {
      await onChangeBundle({
        ...bundle,
        flights: [...bundle.flights, { id: uid(), tripId: bundle.trip.id, ...fForm }],
      });
    }
    setEditingFlightId(null);
    setFForm({ ...fForm, flightNo: '', seatNo: '' });
  };

  const startEditFlight = (f: FlightRecord) => {
    setEditingFlightId(f.id);
    setFForm({
      tripMemberId: f.tripMemberId || '',
      segmentType: f.segmentType,
      airline: f.airline,
      flightNo: f.flightNo,
      pnr: f.pnr,
      departureAirport: f.departureAirport,
      departureTerminal: f.departureTerminal,
      departureTime: f.departureTime,
      arrivalAirport: f.arrivalAirport,
      arrivalTerminal: f.arrivalTerminal,
      arrivalTime: f.arrivalTime,
      seatNo: f.seatNo,
      baggageInfo: f.baggageInfo,
    });
  };

  const handleUploadFlightFile = async (flightId: string, file: File) => {
    const processed = file.type.startsWith('image/')
      ? await compressImageFile(file)
      : { blob: file, mimeType: file.type };
    const meta = await saveFileBlob(bundle.trip.id, 'tickets', file.name, processed.blob);
    await onChangeBundle({
      ...bundle,
      flights: bundle.flights.map((f) =>
        f.id === flightId ? { ...f, fileId: meta.id, fileName: `${file.name} (${formatBytes(meta.sizeBytes)})` } : f
      ),
      files: [...bundle.files, meta],
    });
  };

  const handleSyncFlightToSchedule = async (flightId: string) => {
    const flt = bundle.flights.find((f) => f.id === flightId);
    if (!flt) return;
    const date = flt.departureTime.slice(0, 10) || bundle.trip.startDate;
    const startTime = flt.departureTime.slice(11, 16) || '09:00';
    const endTime = flt.arrivalTime.slice(11, 16) || '12:00';
    const schedId = flt.syncedScheduleId || uid();
    const newSched = {
      id: schedId,
      tripId: bundle.trip.id,
      date,
      startTime,
      endTime,
      type: 'transport' as const,
      title: `${SEGMENT_LABELS[flt.segmentType]} 항공 (${flt.flightNo} ${flt.departureAirport} → ${flt.arrivalAirport})`,
      location: `${flt.departureAirport} ${flt.departureTerminal} → ${flt.arrivalAirport} ${flt.arrivalTerminal}`.trim(),
      address: flt.departureAirport,
      participantIds: flt.tripMemberId ? [flt.tripMemberId] : bundle.members.map((m) => m.id),
      notes: `예약번호: ${flt.pnr} / 좌석: ${flt.seatNo} / ${flt.baggageInfo}`,
      linkedFlightId: flt.id,
    };
    const exists = bundle.schedules.some((s) => s.id === schedId);
    await onChangeBundle({
      ...bundle,
      flights: bundle.flights.map((f) => (f.id === flt.id ? { ...f, syncedScheduleId: schedId } : f)),
      schedules: exists
        ? bundle.schedules.map((s) => (s.id === schedId ? newSched : s))
        : [...bundle.schedules, newSched],
    });
  };

  const handleSubmitEntryNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eForm.title.trim()) return;
    if (editingNoteId) {
      await onChangeBundle({
        ...bundle,
        entryNotes: bundle.entryNotes.map((n) => (n.id === editingNoteId ? { ...n, ...eForm } : n)),
      });
    } else {
      await onChangeBundle({
        ...bundle,
        entryNotes: [
          ...bundle.entryNotes,
          { id: uid(), tripId: bundle.trip.id, ...eForm, checked: false },
        ],
      });
    }
    setEditingNoteId(null);
    setEForm({ category: 'checklist', title: '', detail: '', pinned: false });
  };

  const applyEntryTemplate = async (key: string) => {
    const items = ENTRY_TEMPLATES[key];
    if (!items) return;
    const added: EntryNoteItem[] = items.map((it) => ({ id: uid(), tripId: bundle.trip.id, ...it }));
    await onChangeBundle({ ...bundle, entryNotes: [...bundle.entryNotes, ...added] });
  };

  const { days, nights } = calcTripDaysNights(bundle.trip.startDate, bundle.trip.endDate);
  const estimatedAllowanceTotal = bundle.allowances.reduce((s, a) => s + a.totalKrw, 0);
  const checkedEntryCount = bundle.entryNotes.filter((n) => n.checked).length;

  return (
    <div className="space-y-4">
      {/* 서브 탭 + 출장 기본정보 수정 토글 */}
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'application', label: '출장신청서', icon: FileText, group: 'application' },
            { id: 'members', label: `출장자/인원 (${bundle.members.length}명)`, icon: Users, group: 'application' },
            { id: 'flights', label: `항공권 (${bundle.flights.length})`, icon: Plane, group: 'flights' },
            { id: 'passports', label: `여권 (${bundle.passports.length})`, icon: ShieldAlert, group: 'flights' },
            { id: 'entry', label: `입출국 유의사항 (${checkedEntryCount}/${bundle.entryNotes.length})`, icon: CheckCircle2, group: 'flights' },
          ]
            .filter((t) => !section || t.group === section)
            .map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setSub(t.id as typeof sub)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  sub === t.id
                    ? 'bg-blue-700 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
        <button
          onClick={() => {
            setTripForm({
              title: bundle.trip.title,
              purpose: bundle.trip.purpose,
              destinationCountry: bundle.trip.destinationCountry,
              destinationCity: bundle.trip.destinationCity,
              regionGrade: bundle.trip.regionGrade,
              organization: bundle.trip.organization,
              startDate: bundle.trip.startDate,
              endDate: bundle.trip.endDate,
              defaultCurrency: bundle.trip.defaultCurrency,
              defaultExchangeRate: bundle.trip.defaultExchangeRate,
            });
            setShowTripEdit(!showTripEdit);
          }}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
        >
          <Settings2 className="w-3.5 h-3.5" />
          출장 기본정보 수정
        </button>
      </div>

      {/* 출장 기본정보 편집 패널 */}
      {showTripEdit && (
        <form onSubmit={handleSaveTripInfo} className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 space-y-3 text-xs no-print">
          <div className="flex items-center justify-between">
            <span className="font-bold text-blue-900">출장 기본정보 수정 (기간·지역등급 변경 시 제수당 자동 재계산)</span>
            <button type="button" onClick={() => setShowTripEdit(false)} className="text-slate-500 hover:text-slate-800">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            <input
              required
              placeholder="출장명"
              value={tripForm.title}
              onChange={(e) => setTripForm({ ...tripForm, title: e.target.value })}
              className="col-span-2 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
            <input
              placeholder="방문 국가"
              value={tripForm.destinationCountry}
              onChange={(e) => setTripForm({ ...tripForm, destinationCountry: e.target.value })}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
            <input
              placeholder="방문 도시"
              value={tripForm.destinationCity}
              onChange={(e) => setTripForm({ ...tripForm, destinationCity: e.target.value })}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
            <select
              value={tripForm.regionGrade}
              onChange={(e) => setTripForm({ ...tripForm, regionGrade: e.target.value as RegionGrade })}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            >
              {(Object.keys(REGION_GRADE_LABELS) as RegionGrade[]).map((k) => (
                <option key={k} value={k}>
                  {REGION_GRADE_LABELS[k]}
                </option>
              ))}
            </select>
            <input
              placeholder="방문 기관/거래처"
              value={tripForm.organization}
              onChange={(e) => setTripForm({ ...tripForm, organization: e.target.value })}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
            <input
              type="date"
              required
              value={tripForm.startDate}
              onChange={(e) => setTripForm({ ...tripForm, startDate: e.target.value })}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
            <input
              type="date"
              required
              value={tripForm.endDate}
              onChange={(e) => setTripForm({ ...tripForm, endDate: e.target.value })}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
            <input
              placeholder="출장 목적"
              value={tripForm.purpose}
              onChange={(e) => setTripForm({ ...tripForm, purpose: e.target.value })}
              className="col-span-2 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
            <div className="flex gap-1">
              <select
                value={tripForm.defaultCurrency}
                onChange={(e) => setTripForm({ ...tripForm, defaultCurrency: e.target.value })}
                className="px-2 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                <option value="KRW">KRW</option>
                <option value="USD">USD</option>
                <option value="JPY">JPY</option>
                <option value="EUR">EUR</option>
                <option value="CNY">CNY</option>
              </select>
              <input
                type="number"
                step="0.01"
                value={tripForm.defaultExchangeRate}
                onChange={(e) => setTripForm({ ...tripForm, defaultExchangeRate: Number(e.target.value) || 1 })}
                className="w-full px-2 py-1.5 border border-slate-300 rounded-lg bg-white"
                placeholder="기본환율"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 py-1.5 font-bold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
            >
              <Save className="w-3.5 h-3.5" /> 기본정보 저장
            </button>
          </div>
        </form>
      )}

      {/* 1. 출장자(인원) 관리 */}
      {sub === 'members' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  출장자(인원) 명단 · 총 {bundle.members.length}명
                  {editingMemberId && <span className="ml-2 text-xs text-blue-700">(인원 정보 수정 중)</span>}
                </h3>
                <p className="text-xs text-slate-500">
                  직급 변경 시 [직급별 제수당]에 자동 반영되며, 명단은 출장신청서·여권·항공권·회의록·결과보고서에 연동됩니다.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {editingMemberId && (
                  <button
                    onClick={resetMemberForm}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" /> 수정 취소
                  </button>
                )}
                <button
                  onClick={() => setShowSecrets(!showSecrets)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                >
                  {showSecrets ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showSecrets ? '연락처 마스킹' : '연락처 전체보기'}
                </button>
              </div>
            </div>

            {directory.length > 0 && !editingMemberId && (
              <div className="flex flex-wrap items-center gap-1.5 bg-slate-50 p-2.5 rounded-lg">
                <span className="text-[11px] font-semibold text-slate-600 inline-flex items-center gap-1 mr-1">
                  <BookUser className="w-3.5 h-3.5" /> 주소록에서 빠른 추가:
                </span>
                {directory.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => void handleImportFromDirectory(d)}
                    className="text-xs px-2.5 py-1 rounded-full bg-white border border-slate-200 hover:border-blue-400 text-slate-700"
                  >
                    + {d.nameKr} ({d.rank})
                  </button>
                ))}
              </div>
            )}

            <form onSubmit={handleSubmitMember} className="grid grid-cols-2 md:grid-cols-4 gap-2.5 text-xs pt-1">
              <input
                required
                placeholder="성명 (한글) *"
                value={mForm.nameKr}
                onChange={(e) => setMForm({ ...mForm, nameKr: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="영문 성명 (여권 기준)"
                value={mForm.nameEn}
                onChange={(e) => setMForm({ ...mForm, nameEn: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="소속 / 부서"
                value={mForm.department}
                onChange={(e) => setMForm({ ...mForm, department: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <div>
                <input
                  list="rank-options"
                  placeholder="직급 (예: 차장/책임)"
                  value={mForm.rank}
                  onChange={(e) => setMForm({ ...mForm, rank: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
                <datalist id="rank-options">
                  {uniqueRanks.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </div>
              <select
                value={mForm.role}
                onChange={(e) => setMForm({ ...mForm, role: e.target.value as MemberRole })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                <option value="leader">대표 출장자</option>
                <option value="companion">동행자</option>
                <option value="local_join">현지 합류</option>
              </select>
              <input
                placeholder="개인 연락처 (휴대폰)"
                value={mForm.phone}
                onChange={(e) => setMForm({ ...mForm, phone: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="이메일"
                value={mForm.email}
                onChange={(e) => setMForm({ ...mForm, email: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="비상연락처 (가족/사내)"
                value={mForm.emergencyContact}
                onChange={(e) => setMForm({ ...mForm, emergencyContact: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="특이사항 (식단/좌석/법인카드 등)"
                value={mForm.notes}
                onChange={(e) => setMForm({ ...mForm, notes: e.target.value })}
                className="col-span-2 md:col-span-3 px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 px-3 py-1.5 font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
              >
                {editingMemberId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                {editingMemberId ? '수정 저장' : '출장자 추가'}
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {bundle.members.map((m) => (
              <div
                key={m.id}
                className={`bg-white rounded-xl border p-4 space-y-2 text-xs ${
                  editingMemberId === m.id ? 'border-blue-500 ring-2 ring-blue-100' : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{m.nameKr}</span>
                      <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold">{m.rank}</span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{ROLE_LABELS[m.role]}</span>
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {m.department} {m.nameEn && `· ${m.nameEn}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => startEditMember(m)}
                      className="p-1 text-slate-400 hover:text-blue-700"
                      title="인원 수정"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() =>
                        void onSaveToDirectory({
                          id: m.directoryId || uid(),
                          nameKr: m.nameKr,
                          nameEn: m.nameEn,
                          department: m.department,
                          rank: m.rank,
                          phone: m.phone,
                          email: m.email,
                          emergencyContact: m.emergencyContact,
                          notes: m.notes,
                        })
                      }
                      className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-50 text-[11px]"
                      title="주소록에 저장"
                    >
                      주소록 저장
                    </button>
                    <button
                      onClick={() => void handleDeleteMember(m.id)}
                      className="p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-slate-700 pt-1">
                  {m.phone && (
                    <>
                      <a
                        href={`tel:${m.phone}`}
                        className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                      >
                        <Phone className="w-3 h-3" />
                        {showSecrets ? m.phone : maskPhone(m.phone)}
                      </a>
                      <a
                        href={`sms:${m.phone}`}
                        className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-medium"
                      >
                        <MessageSquare className="w-3 h-3" />
                        문자
                      </a>
                    </>
                  )}
                  {m.email && <span className="text-slate-500">{m.email}</span>}
                </div>
                {m.emergencyContact && (
                  <div className="text-slate-500">비상연락처: {showSecrets ? m.emergencyContact : maskPhone(m.emergencyContact)}</div>
                )}
                {m.notes && <div className="text-slate-500 bg-slate-50 rounded p-2">{m.notes}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. 출장신청서 (A4 인쇄 시 잘림 없는 전용 뷰 지원) */}
      {sub === 'application' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 no-print">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-600">문서 상태:</span>
              <select
                value={bundle.application.status}
                onChange={(e) =>
                  void onChangeBundle({
                    ...bundle,
                    application: {
                      ...bundle.application,
                      status: e.target.value as 'draft' | 'completed',
                      updatedAt: new Date().toISOString(),
                    },
                  })
                }
                className="text-xs px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                <option value="draft">작성중 (임시저장)</option>
                <option value="completed">작성 완료</option>
              </select>
            </div>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800"
            >
              <Printer className="w-3.5 h-3.5" />
              출장신청서 A4 인쇄 / PDF 저장
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-6 print-container space-y-5">
            <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3">
              <div>
                <h2 className="text-xl font-bold text-slate-900">출 장 신 청 서</h2>
                <p className="text-xs text-slate-500 mt-1">
                  문서번호:{' '}
                  <input
                    value={bundle.application.documentNo}
                    onChange={(e) =>
                      void onChangeBundle({
                        ...bundle,
                        application: { ...bundle.application, documentNo: e.target.value },
                      })
                    }
                    className="no-print border-b border-slate-300 px-1 text-slate-800 font-medium focus:outline-none"
                  />
                  <span className="hidden print-only font-medium text-slate-800">{bundle.application.documentNo}</span>
                </p>
              </div>
              <table className="text-[11px] border border-slate-400 text-center">
                <tbody>
                  <tr className="bg-slate-50">
                    <td className="border border-slate-400 px-3 py-1">기안</td>
                    <td className="border border-slate-400 px-3 py-1">검토</td>
                    <td className="border border-slate-400 px-3 py-1">승인</td>
                  </tr>
                  <tr>
                    <td className="border border-slate-400 h-10 w-14" />
                    <td className="border border-slate-400 h-10 w-14" />
                    <td className="border border-slate-400 h-10 w-14" />
                  </tr>
                </tbody>
              </table>
            </div>

            <table className="w-full text-xs border-collapse border border-slate-300">
              <tbody>
                <tr>
                  <th className="bg-slate-50 border border-slate-300 px-3 py-2 w-28 text-left">출장명</th>
                  <td className="border border-slate-300 px-3 py-2 font-semibold" colSpan={3}>
                    {bundle.trip.title}
                  </td>
                </tr>
                <tr>
                  <th className="bg-slate-50 border border-slate-300 px-3 py-2 text-left">출장 기간</th>
                  <td className="border border-slate-300 px-3 py-2">
                    {bundle.trip.startDate} ~ {bundle.trip.endDate} ({nights}박 {days}일)
                  </td>
                  <th className="bg-slate-50 border border-slate-300 px-3 py-2 w-28 text-left">지역 등급</th>
                  <td className="border border-slate-300 px-3 py-2">{REGION_GRADE_LABELS[bundle.trip.regionGrade]}</td>
                </tr>
                <tr>
                  <th className="bg-slate-50 border border-slate-300 px-3 py-2 text-left">방문지</th>
                  <td className="border border-slate-300 px-3 py-2">
                    {bundle.trip.destinationCountry} {bundle.trip.destinationCity}
                  </td>
                  <th className="bg-slate-50 border border-slate-300 px-3 py-2 text-left">방문 기관</th>
                  <td className="border border-slate-300 px-3 py-2">{bundle.trip.organization || '-'}</td>
                </tr>
                <tr>
                  <th className="bg-slate-50 border border-slate-300 px-3 py-2 text-left">출장 인원</th>
                  <td className="border border-slate-300 px-3 py-2 font-semibold">총 {bundle.members.length}명</td>
                  <th className="bg-slate-50 border border-slate-300 px-3 py-2 text-left">예상 제수당</th>
                  <td className="border border-slate-300 px-3 py-2 font-semibold text-blue-800">
                    {formatKrw(estimatedAllowanceTotal)}
                  </td>
                </tr>
              </tbody>
            </table>

            <div>
              <h3 className="text-xs font-bold text-slate-800 mb-1.5">1. 출장자 명단 (총 {bundle.members.length}명)</h3>
              <table className="w-full text-xs border-collapse border border-slate-300">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="border border-slate-300 px-2.5 py-1.5">구분</th>
                    <th className="border border-slate-300 px-2.5 py-1.5">성명</th>
                    <th className="border border-slate-300 px-2.5 py-1.5">소속/부서</th>
                    <th className="border border-slate-300 px-2.5 py-1.5">직급</th>
                    <th className="border border-slate-300 px-2.5 py-1.5">개인연락처</th>
                    <th className="border border-slate-300 px-2.5 py-1.5">비상연락처</th>
                  </tr>
                </thead>
                <tbody>
                  {bundle.members.map((m) => (
                    <tr key={m.id}>
                      <td className="border border-slate-300 px-2.5 py-1.5 text-center">{ROLE_LABELS[m.role]}</td>
                      <td className="border border-slate-300 px-2.5 py-1.5 font-semibold">{m.nameKr}</td>
                      <td className="border border-slate-300 px-2.5 py-1.5">{m.department}</td>
                      <td className="border border-slate-300 px-2.5 py-1.5">{m.rank}</td>
                      <td className="border border-slate-300 px-2.5 py-1.5">{m.phone}</td>
                      <td className="border border-slate-300 px-2.5 py-1.5">{m.emergencyContact}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-800 mb-1">2. 출장 목적 및 상세 업무</label>
                <textarea
                  rows={4}
                  value={bundle.application.purposeDetail}
                  onChange={(e) =>
                    void onChangeBundle({
                      ...bundle,
                      application: { ...bundle.application, purposeDetail: e.target.value },
                    })
                  }
                  className="no-print w-full p-2.5 border border-slate-300 rounded-lg"
                />
                <div className="hidden print-only whitespace-pre-wrap border border-slate-300 p-2.5 rounded">
                  {bundle.application.purposeDetail || '-'}
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1">3. 예상 주요 일정</label>
                <textarea
                  rows={4}
                  value={bundle.application.expectedOutline}
                  onChange={(e) =>
                    void onChangeBundle({
                      ...bundle,
                      application: { ...bundle.application, expectedOutline: e.target.value },
                    })
                  }
                  className="no-print w-full p-2.5 border border-slate-300 rounded-lg"
                />
                <div className="hidden print-only whitespace-pre-wrap border border-slate-300 p-2.5 rounded">
                  {bundle.application.expectedOutline || '-'}
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1">4. 비고 / 특이사항</label>
                <textarea
                  rows={2}
                  value={bundle.application.remarks}
                  onChange={(e) =>
                    void onChangeBundle({
                      ...bundle,
                      application: { ...bundle.application, remarks: e.target.value },
                    })
                  }
                  className="no-print w-full p-2.5 border border-slate-300 rounded-lg"
                />
                <div className="hidden print-only whitespace-pre-wrap border border-slate-300 p-2.5 rounded">
                  {bundle.application.remarks || '-'}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. 여권 관리 */}
      {sub === 'passports' && (
        <div className="space-y-4">
          <form onSubmit={handleSubmitPassport} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800">
                {editingPassId ? '여권 정보 수정 중' : '여권 정보 등록 (출발일 기준 6개월 미만 자동 경고)'}
              </h3>
              <div className="flex items-center gap-2">
                {editingPassId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPassId(null);
                      setPForm({ tripMemberId: bundle.members[0]?.id || '', passportNumber: '', englishName: '', issueDate: '', expiryDate: '', notes: '' });
                    }}
                    className="px-2 py-1 rounded border border-slate-200 text-slate-600"
                  >
                    취소
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowSecrets(!showSecrets)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 text-slate-600"
                >
                  {showSecrets ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showSecrets ? '여권번호 마스킹' : '여권번호 보기'}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
              <select
                value={pForm.tripMemberId}
                onChange={(e) => {
                  const m = bundle.members.find((x) => x.id === e.target.value);
                  setPForm({ ...pForm, tripMemberId: e.target.value, englishName: m?.nameEn || pForm.englishName });
                }}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                <option value="">출장자 선택</option>
                {bundle.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nameKr} ({m.rank})
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="여권번호 *"
                value={pForm.passportNumber}
                onChange={(e) => setPForm({ ...pForm, passportNumber: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="영문 성명 (여권 표기)"
                value={pForm.englishName}
                onChange={(e) => setPForm({ ...pForm, englishName: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <div>
                <label className="text-[11px] text-slate-500">발행일</label>
                <input
                  type="date"
                  value={pForm.issueDate}
                  onChange={(e) => setPForm({ ...pForm, issueDate: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500">만료일 *</label>
                <input
                  type="date"
                  required
                  value={pForm.expiryDate}
                  onChange={(e) => setPForm({ ...pForm, expiryDate: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full py-1.5 font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
                >
                  {editingPassId ? '여권 수정 저장' : '여권 추가'}
                </button>
              </div>
            </div>
          </form>

          <div className="space-y-3">
            {bundle.passports.map((p) => {
              const member = bundle.members.find((m) => m.id === p.tripMemberId);
              const check = checkPassportExpiryWarning(p.expiryDate, bundle.trip.startDate);
              return (
                <div key={p.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-sm font-bold text-slate-900">
                        {member ? `${member.nameKr} (${member.rank})` : '출장자'}
                      </span>
                      <span className="ml-2 text-slate-500">{p.englishName}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => startEditPassport(p)}
                        className="p-1 text-slate-400 hover:text-blue-700"
                        title="여권 수정"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-50 cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        여권 사본 첨부
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleUploadPassportFile(p.id, f);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      {p.fileId && (
                        <button
                          onClick={() => onPreviewFile(p.fileId!)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold"
                        >
                          <Paperclip className="w-3.5 h-3.5" />
                          사본 보기
                        </button>
                      )}
                      <button
                        onClick={() =>
                          void onChangeBundle({
                            ...bundle,
                            passports: bundle.passports.filter((x) => x.id !== p.id),
                          })
                        }
                        className="p-1 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-slate-700">
                    <div>
                      여권번호: <strong className="font-mono">{showSecrets ? p.passportNumber : maskSecret(p.passportNumber)}</strong>
                    </div>
                    <div>발행일: {p.issueDate || '-'}</div>
                    <div>만료일: <strong>{p.expiryDate || '-'}</strong></div>
                  </div>
                  <div
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium ${
                      check.level === 'expired'
                        ? 'bg-red-50 text-red-800 border border-red-200'
                        : check.level === 'warning'
                          ? 'bg-amber-50 text-amber-800 border border-amber-200'
                          : 'bg-emerald-50 text-emerald-800'
                    }`}
                  >
                    {check.level !== 'ok' ? <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> : <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                    {check.message}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. 항공권 관리 */}
      {sub === 'flights' && (
        <div className="space-y-4">
          <form onSubmit={handleSubmitFlight} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800">
                {editingFlightId ? '항공권 수정 중' : '항공권 등록'}
              </h3>
              {editingFlightId && (
                <button
                  type="button"
                  onClick={() => setEditingFlightId(null)}
                  className="text-xs text-slate-500 hover:text-slate-800"
                >
                  수정 취소
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
              <select
                value={fForm.segmentType}
                onChange={(e) => setFForm({ ...fForm, segmentType: e.target.value as FlightSegmentType })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                <option value="outbound">출국</option>
                <option value="transit">경유</option>
                <option value="inbound">귀국</option>
              </select>
              <select
                value={fForm.tripMemberId}
                onChange={(e) => setFForm({ ...fForm, tripMemberId: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                <option value="">전체 / 공통</option>
                {bundle.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nameKr}
                  </option>
                ))}
              </select>
              <input
                placeholder="항공사 (예: 대한항공)"
                value={fForm.airline}
                onChange={(e) => setFForm({ ...fForm, airline: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                required
                placeholder="편명 * (예: KE707)"
                value={fForm.flightNo}
                onChange={(e) => setFForm({ ...fForm, flightNo: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="예약번호 (PNR)"
                value={fForm.pnr}
                onChange={(e) => setFForm({ ...fForm, pnr: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="출발 공항 (예: ICN)"
                value={fForm.departureAirport}
                onChange={(e) => setFForm({ ...fForm, departureAirport: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="출발 터미널 (예: T2)"
                value={fForm.departureTerminal}
                onChange={(e) => setFForm({ ...fForm, departureTerminal: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                type="datetime-local"
                value={fForm.departureTime}
                onChange={(e) => setFForm({ ...fForm, departureTime: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="도착 공항 (예: HND)"
                value={fForm.arrivalAirport}
                onChange={(e) => setFForm({ ...fForm, arrivalAirport: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="도착 터미널 (예: T3)"
                value={fForm.arrivalTerminal}
                onChange={(e) => setFForm({ ...fForm, arrivalTerminal: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                type="datetime-local"
                value={fForm.arrivalTime}
                onChange={(e) => setFForm({ ...fForm, arrivalTime: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="좌석 (예: 32C)"
                value={fForm.seatNo}
                onChange={(e) => setFForm({ ...fForm, seatNo: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="수하물 규정"
                value={fForm.baggageInfo}
                onChange={(e) => setFForm({ ...fForm, baggageInfo: e.target.value })}
                className="col-span-2 md:col-span-3 px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="py-1.5 font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
              >
                {editingFlightId ? '항공권 수정 저장' : '항공권 추가'}
              </button>
            </div>
          </form>

          <div className="space-y-3">
            {bundle.flights.map((f) => {
              const member = bundle.members.find((m) => m.id === f.tripMemberId);
              return (
                <div key={f.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-bold">
                        {SEGMENT_LABELS[f.segmentType]}
                      </span>
                      <span className="text-sm font-bold text-slate-900">
                        {f.airline} {f.flightNo}
                      </span>
                      {f.pnr && (
                        <button
                          onClick={() => {
                            void navigator.clipboard.writeText(f.pnr);
                            setCopiedPnr(f.id);
                            setTimeout(() => setCopiedPnr(''), 1500);
                          }}
                          className="inline-flex items-center gap-1 font-mono bg-slate-100 hover:bg-slate-200 px-2 py-0.5 rounded"
                          title="예약번호 복사"
                        >
                          PNR: {f.pnr} <Copy className="w-3 h-3 text-slate-500" />
                          {copiedPnr === f.id && <span className="text-emerald-700 font-sans">복사됨</span>}
                        </button>
                      )}
                      {member && <span className="text-slate-500">({member.nameKr})</span>}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => startEditFlight(f)}
                        className="p-1 text-slate-400 hover:text-blue-700"
                        title="항공권 수정"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => void handleSyncFlightToSchedule(f.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-semibold hover:bg-emerald-100"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" />
                        {f.syncedScheduleId ? '일정 업데이트' : '일정에 반영'}
                      </button>
                      <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-50 cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        e-티켓
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void handleUploadFlightFile(f.id, file);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      {f.fileId && (
                        <button
                          onClick={() => onPreviewFile(f.fileId!)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold"
                        >
                          <Paperclip className="w-3.5 h-3.5" />
                          보기
                        </button>
                      )}
                      <button
                        onClick={() =>
                          void onChangeBundle({
                            ...bundle,
                            flights: bundle.flights.filter((x) => x.id !== f.id),
                          })
                        }
                        className="p-1 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-slate-50 rounded-lg p-2.5">
                    <div>
                      <div className="text-slate-400 text-[11px]">출발</div>
                      <div className="font-bold text-slate-900">
                        {f.departureAirport} {f.departureTerminal} · {f.departureTime.replace('T', ' ')}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400 text-[11px]">도착</div>
                      <div className="font-bold text-slate-900">
                        {f.arrivalAirport} {f.arrivalTerminal} · {f.arrivalTime.replace('T', ' ')}
                      </div>
                    </div>
                  </div>
                  <div className="text-slate-600">
                    좌석: <strong>{f.seatNo || '-'}</strong> · 수하물: {f.baggageInfo || '-'}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 5. 입출국 유의사항 (국가별 기본 템플릿 포함) */}
      {sub === 'entry' && (
        <div className="space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-slate-700 inline-flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-blue-700" /> 국가별 입출국 유의사항 템플릿 추가:
            </span>
            {[
              { key: 'japan', label: '🇯🇵 일본' },
              { key: 'usa', label: '🇺🇸 미국' },
              { key: 'europe', label: '🇪🇺 유럽' },
              { key: 'china', label: '🇨🇳 중국' },
              { key: 'domestic', label: '🇰🇷 국내 출장' },
            ].map((tpl) => (
              <button
                key={tpl.key}
                type="button"
                onClick={() => void applyEntryTemplate(tpl.key)}
                className="px-2.5 py-1 rounded-full bg-white border border-slate-300 hover:border-blue-500 font-medium text-slate-700"
              >
                + {tpl.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmitEntryNote} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800">
                {editingNoteId ? '유의사항 수정 중' : '입출국 유의사항 · 사전 체크리스트 추가'}
              </h3>
              {editingNoteId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingNoteId(null);
                    setEForm({ category: 'checklist', title: '', detail: '', pinned: false });
                  }}
                  className="text-slate-500 hover:text-slate-800"
                >
                  취소
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
              <select
                value={eForm.category}
                onChange={(e) => setEForm({ ...eForm, category: e.target.value as EntryNoteCategory })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                {(Object.keys(ENTRY_CATEGORY_LABELS) as EntryNoteCategory[]).map((k) => (
                  <option key={k} value={k}>
                    {ENTRY_CATEGORY_LABELS[k]}
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="항목 제목 *"
                value={eForm.title}
                onChange={(e) => setEForm({ ...eForm, title: e.target.value })}
                className="md:col-span-2 px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-slate-200 rounded-lg cursor-pointer">
                <input
                  type="checkbox"
                  checked={eForm.pinned}
                  onChange={(e) => setEForm({ ...eForm, pinned: e.target.checked })}
                />
                상단 중요 고정
              </label>
            </div>
            <div className="flex gap-2">
              <input
                placeholder="상세 안내 (비자 링크, 반입금지 품목, 긴급 전화번호 등)"
                value={eForm.detail}
                onChange={(e) => setEForm({ ...eForm, detail: e.target.value })}
                className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="px-4 py-1.5 font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
              >
                {editingNoteId ? '수정 저장' : '추가'}
              </button>
            </div>
          </form>

          <div className="space-y-2">
            {[...bundle.entryNotes]
              .sort((a, b) => Number(b.pinned) - Number(a.pinned))
              .map((n) => (
                <div
                  key={n.id}
                  className={`bg-white rounded-xl border p-3.5 flex items-start gap-3 text-xs ${
                    n.pinned ? 'border-amber-300 bg-amber-50/30' : 'border-slate-200'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={n.checked}
                    onChange={() =>
                      void onChangeBundle({
                        ...bundle,
                        entryNotes: bundle.entryNotes.map((x) => (x.id === n.id ? { ...x, checked: !x.checked } : x)),
                      })
                    }
                    className="mt-1 w-4 h-4 accent-blue-700"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                        {ENTRY_CATEGORY_LABELS[n.category]}
                      </span>
                      <span className={`font-bold text-sm ${n.checked ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                        {n.title}
                      </span>
                    </div>
                    {n.detail && <p className="text-slate-600 mt-1 whitespace-pre-wrap">{n.detail}</p>}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => {
                        setEditingNoteId(n.id);
                        setEForm({ category: n.category, title: n.title, detail: n.detail, pinned: n.pinned });
                      }}
                      className="p-1 text-slate-400 hover:text-blue-700"
                      title="수정"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() =>
                        void onChangeBundle({
                          ...bundle,
                          entryNotes: bundle.entryNotes.map((x) => (x.id === n.id ? { ...x, pinned: !x.pinned } : x)),
                        })
                      }
                      className={`p-1 rounded ${n.pinned ? 'text-amber-600 bg-amber-100' : 'text-slate-400 hover:text-slate-600'}`}
                      title="상단 고정"
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() =>
                        void onChangeBundle({
                          ...bundle,
                          entryNotes: bundle.entryNotes.filter((x) => x.id !== n.id),
                        })
                      }
                      className="p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
};
