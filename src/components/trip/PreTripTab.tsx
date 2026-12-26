import React, { useState } from 'react';
import {
  AlertTriangle,
  Armchair,
  BookUser,
  CalendarPlus,
  CheckCircle2,
  Copy,
  ExternalLink,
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
  Radio,
  RefreshCw,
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
  FlightLiveStatus,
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
import { checkFlightsLiveStatusWithAi } from '../../services/ai/aiParseService';
import { saveFileBlob } from '../../services/storage/localDb';
import { buildAutoAllowanceForMember } from '../../utils/allowanceCalc';
import {
  checkPassportExpiryWarning,
  formatBytes,
  maskPhone,
  maskSecret,
  uid,
} from '../../utils/format';
import { compressImageFile } from '../../utils/imageCompress';
import { HiAirApplicationForm } from './HiAirApplicationForm';
import { FlightSeatMap } from './FlightSeatMap';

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
    rank: '부장',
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

  // 항공권 실시간 운항·연착·게이트 조회 상태 & 기존 항공권 부가정보(좌석·게이트·수하물) 편집
  const [editingFlightId, setEditingFlightId] = useState<string | null>(null);
  const [fForm, setFForm] = useState({
    tripMemberId: bundle.members[0]?.id || '',
    segmentType: 'outbound' as FlightSegmentType,
    airline: '',
    flightNo: '',
    pnr: '',
    departureAirport: '',
    departureTerminal: '',
    departureGate: '',
    departureTime: `${bundle.trip.startDate}T09:00`,
    arrivalAirport: '',
    arrivalTerminal: '',
    arrivalGate: '',
    arrivalTime: `${bundle.trip.startDate}T12:00`,
    seatNo: '',
    aircraftType: '',
    seatLayout: '',
    baggageInfo: '위탁 23kg / 기내 10kg',
  });
  const [flightStatusLoading, setFlightStatusLoading] = useState(false);
  const [flightStatusMsg, setFlightStatusMsg] = useState('');
  const [flightStatusErr, setFlightStatusErr] = useState('');
  const [openSeatMapIds, setOpenSeatMapIds] = useState<Record<string, boolean>>({});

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
    // 기간/지역등급 변경 시 기존 제수당 대상(기본: 본인/대표 출장자)만 일수·단가 재계산
    const targetMembers =
      bundle.allowances.length > 0
        ? bundle.members.filter((m) => bundle.allowances.some((a) => a.tripMemberId === m.id))
        : bundle.members.filter((m, idx) => m.role === 'leader' || idx === 0).slice(0, 1);
    const nextAllowances = targetMembers.map((m) => {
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
      rank: '부장',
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
      const nextAllowances = existingAllow
        ? bundle.allowances.map((a) =>
            a.tripMemberId === editingMemberId
              ? buildAutoAllowanceForMember(bundle.trip, updatedMember, policies, existingAllow)
              : a
          )
        : updatedMember.role === 'leader' && bundle.allowances.length === 0
          ? [buildAutoAllowanceForMember(bundle.trip, updatedMember, policies)]
          : bundle.allowances;
      await onChangeBundle({
        ...bundle,
        members: bundle.members.map((m) => (m.id === editingMemberId ? updatedMember : m)),
        allowances: nextAllowances,
      });
    } else {
      const newMember: TripMember = { id: uid(), tripId: bundle.trip.id, ...mForm };
      // 제수당은 본인(대표 출장자)만 자동 산정 — 동행자는 자동 생성하지 않음
      const shouldCreateAllowance =
        newMember.role === 'leader' || (bundle.members.length === 0 && bundle.allowances.length === 0);
      await onChangeBundle({
        ...bundle,
        members: [...bundle.members, newMember],
        allowances: shouldCreateAllowance
          ? [...bundle.allowances, buildAutoAllowanceForMember(bundle.trip, newMember, policies)]
          : bundle.allowances,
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
    const isFirstLeader = bundle.members.length === 0;
    const newMember: TripMember = {
      id: uid(),
      tripId: bundle.trip.id,
      directoryId: entry.id,
      nameKr: entry.nameKr,
      nameEn: entry.nameEn,
      department: entry.department,
      rank: entry.rank,
      role: isFirstLeader ? 'leader' : 'companion',
      phone: entry.phone,
      email: entry.email,
      emergencyContact: entry.emergencyContact,
      notes: entry.notes,
    };
    const nextAllowances =
      isFirstLeader && bundle.allowances.length === 0
        ? [buildAutoAllowanceForMember(bundle.trip, newMember, policies)]
        : bundle.allowances;
    await onChangeBundle({
      ...bundle,
      members: [...bundle.members, newMember],
      allowances: nextAllowances,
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

  const handleSubmitFlightEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFlightId || !fForm.flightNo.trim()) return;
    await onChangeBundle({
      ...bundle,
      flights: bundle.flights.map((f) => (f.id === editingFlightId ? { ...f, ...fForm } : f)),
    });
    setEditingFlightId(null);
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
      departureGate: f.departureGate || '',
      departureTime: f.departureTime,
      arrivalAirport: f.arrivalAirport,
      arrivalTerminal: f.arrivalTerminal,
      arrivalGate: f.arrivalGate || '',
      arrivalTime: f.arrivalTime,
      seatNo: f.seatNo,
      aircraftType: f.aircraftType || '',
      seatLayout: f.seatLayout || '',
      baggageInfo: f.baggageInfo,
    });
  };

  const liveStatusesMap: Record<string, FlightLiveStatus> = bundle.trip.settlementMeta?.flightLiveStatuses || {};

  const handleRefreshFlightLiveStatus = async (targetFlights?: FlightRecord[]) => {
    const list = targetFlights && targetFlights.length > 0 ? targetFlights : bundle.flights;
    if (list.length === 0 || flightStatusLoading) return;
    setFlightStatusLoading(true);
    setFlightStatusErr('');
    setFlightStatusMsg('실시간 항공 운항·연착·게이트·기종 정보를 조회하는 중...');
    try {
      const updates = await checkFlightsLiveStatusWithAi(list);
      const merged: Record<string, FlightLiveStatus> = { ...liveStatusesMap };

      for (const [flightId, st] of Object.entries(updates)) {
        const prevFlight = bundle.flights.find((x) => x.id === flightId);
        const prevLive = liveStatusesMap[flightId];
        const prevGate = (prevFlight?.departureGate || prevLive?.departureGate || '').trim();
        const newGate = (st.departureGate || '').trim();
        const gateChanged = Boolean(
          st.gateChanged || (prevGate && newGate && prevGate.toUpperCase() !== newGate.toUpperCase())
        );
        merged[flightId] = {
          ...st,
          previousDepartureGate: gateChanged ? prevGate || st.previousDepartureGate : st.previousDepartureGate,
          gateChanged,
        };
      }

      // 터미널·기종·좌석배열·최초 배정 게이트(기존 게이트가 비어있던 경우) 자동 보강
      const nextFlights = bundle.flights.map((f) => {
        const st = merged[f.id];
        if (!st) return f;
        return {
          ...f,
          departureTerminal: f.departureTerminal || st.departureTerminal || '',
          arrivalTerminal: f.arrivalTerminal || st.arrivalTerminal || '',
          departureGate: f.departureGate || st.departureGate || '',
          arrivalGate: f.arrivalGate || st.arrivalGate || '',
          aircraftType: f.aircraftType || st.aircraftType || '',
          seatLayout: f.seatLayout || st.seatLayout || '',
        };
      });

      await onChangeBundle({
        ...bundle,
        trip: {
          ...bundle.trip,
          settlementMeta: {
            ...(bundle.trip.settlementMeta || {}),
            flightLiveStatuses: merged,
          },
        },
        flights: nextFlights,
      });

      const delayedCnt = Object.keys(updates).filter((id) => {
        const u = merged[id];
        return u && (u.status === 'delayed' || u.delayMinutes > 0);
      }).length;
      const gateChangedCnt = Object.keys(updates).filter((id) => merged[id]?.gateChanged).length;

      if (delayedCnt > 0 || gateChangedCnt > 0) {
        const parts = [];
        if (delayedCnt > 0) parts.push(`연착 ${delayedCnt}건`);
        if (gateChangedCnt > 0) parts.push(`탑승구(Gate) 변경 ${gateChangedCnt}건`);
        setFlightStatusMsg(`⚠️ ${parts.join(' · ')} 감지! 아래에서 변경 내용을 확인하고 일정에 반영하세요.`);
      } else {
        setFlightStatusMsg(`✅ 항공편 ${Object.keys(updates).length}건 실시간 운항·게이트·기종 정보 업데이트 완료`);
      }
      setTimeout(() => setFlightStatusMsg(''), 7000);
    } catch (err) {
      setFlightStatusMsg('');
      setFlightStatusErr(err instanceof Error ? err.message : String(err));
    } finally {
      setFlightStatusLoading(false);
    }
  };

  // 불필요한 AI 토큰 소모 방지를 위해 탭 진입 시 자동 조회하지 않고 버튼 클릭 시에만 실행합니다.

  const normalizeEstimatedDateTime = (baseDateTime: string, estimated?: string): string => {
    if (!estimated || !estimated.trim()) return baseDateTime;
    const trimmed = estimated.trim();
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed)) return trimmed.slice(0, 16);
    const hm = trimmed.match(/(\d{2}:\d{2})/);
    if (hm) return `${baseDateTime.slice(0, 10)}T${hm[1]}`;
    return baseDateTime;
  };

  const handleApplyLiveFlightChanges = async (flt: FlightRecord, live: FlightLiveStatus) => {
    const nextDep = normalizeEstimatedDateTime(flt.departureTime, live.estimatedDeparture);
    const nextArr = normalizeEstimatedDateTime(flt.arrivalTime, live.estimatedArrival);
    const nextDepTerm = live.departureTerminal || flt.departureTerminal;
    const nextArrTerm = live.arrivalTerminal || flt.arrivalTerminal;
    const nextDepGate = live.departureGate || flt.departureGate || '';
    const nextArrGate = live.arrivalGate || flt.arrivalGate || '';
    const nextAircraft = live.aircraftType || flt.aircraftType || '';
    const nextLayout = live.seatLayout || flt.seatLayout || '';

    const updatedFlight: FlightRecord = {
      ...flt,
      departureTime: nextDep,
      arrivalTime: nextArr,
      departureTerminal: nextDepTerm,
      arrivalTerminal: nextArrTerm,
      departureGate: nextDepGate,
      arrivalGate: nextArrGate,
      aircraftType: nextAircraft,
      seatLayout: nextLayout,
    };

    const nextSchedules = flt.syncedScheduleId
      ? bundle.schedules.map((s) =>
          s.id === flt.syncedScheduleId
            ? {
                ...s,
                date: nextDep.slice(0, 10) || s.date,
                startTime: nextDep.slice(11, 16) || s.startTime,
                endTime: nextArr.slice(11, 16) || s.endTime,
                location: `${updatedFlight.departureAirport} ${nextDepTerm}${nextDepGate ? ` G${nextDepGate}` : ''} → ${updatedFlight.arrivalAirport} ${nextArrTerm}`.trim(),
                notes: `${s.notes ? `${s.notes} · ` : ''}[실시간반영] ${live.statusLabel}${nextDepGate ? ` / Gate ${nextDepGate}` : ''}`,
              }
            : s
        )
      : bundle.schedules;

    const nextLiveStatuses: Record<string, FlightLiveStatus> = {
      ...liveStatusesMap,
      [flt.id]: {
        ...live,
        gateChanged: false,
      },
    };

    await onChangeBundle({
      ...bundle,
      trip: {
        ...bundle.trip,
        settlementMeta: {
          ...(bundle.trip.settlementMeta || {}),
          flightLiveStatuses: nextLiveStatuses,
        },
      },
      flights: bundle.flights.map((f) => (f.id === flt.id ? updatedFlight : f)),
      schedules: nextSchedules,
    });
    setFlightStatusMsg(`${flt.flightNo} 변경 시각·터미널·탑승구 정보가 항공권과 일정표에 반영되었습니다.`);
    setTimeout(() => setFlightStatusMsg(''), 4000);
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

  const checkedEntryCount = bundle.entryNotes.filter((n) => n.checked).length;

  return (
    <div className="space-y-4">
      {/* 서브 탭 + 출장 기본정보 수정 토글 */}
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div className="flex flex-nowrap sm:flex-wrap gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar max-w-full">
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
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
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

      {/* 2. 출장신청서 (HI AIR KOREA AD-022 공식 양식) */}
      {sub === 'application' && (
        <HiAirApplicationForm
          bundle={bundle}
          onChangeBundle={onChangeBundle}
          onGoMembers={() => setSub('members')}
        />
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

      {/* 4. 항공권 관리 (수동 등록칸 제거 · Gmail 자동 수집 + 실시간 운항/연착 조회) */}
      {sub === 'flights' && (
        <div className="space-y-4">
          {/* 상단 실시간 운항·연착·게이트 업데이트 헤더 */}
          <div className="bg-white rounded-xl border border-indigo-200 p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                <Radio className="w-4 h-4" />
              </div>
              <div>
                <div className="font-bold text-slate-900 text-sm">
                  항공기 실시간 운항 · 연착 · 게이트 변경 · 기내 좌석
                </div>
                <p className="text-slate-500 mt-0.5">
                  토큰 절약을 위해 버튼을 누를 때만 연착·탑승구(Gate) 변경·터미널·기종을 조회합니다.
                </p>
              </div>
            </div>
            {bundle.flights.length > 0 && (
              <button
                type="button"
                disabled={flightStatusLoading}
                onClick={() => void handleRefreshFlightLiveStatus()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-700 text-white font-bold hover:bg-indigo-800 disabled:opacity-50 shadow-xs whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${flightStatusLoading ? 'animate-spin' : ''}`} />
                {flightStatusLoading ? '실시간 운항 조회 중...' : '실시간 운항·게이트 업데이트'}
              </button>
            )}
          </div>

          {flightStatusMsg && (
            <div className="text-xs font-semibold text-indigo-950 bg-indigo-50 border border-indigo-200 rounded-xl px-3.5 py-2.5">
              {flightStatusMsg}
            </div>
          )}
          {flightStatusErr && (
            <div className="text-xs font-semibold text-rose-900 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
              실시간 운항 조회 실패: {flightStatusErr}
            </div>
          )}

          {/* 기존 등록된 항공권의 좌석·수하물 수정 시에만 열리는 인라인 수정창 */}
          {editingFlightId && (
            <form onSubmit={handleSubmitFlightEdit} className="bg-blue-50/60 rounded-xl border border-blue-300 p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-blue-950">
                  선택한 항공권 세부정보 수정 ({fForm.airline} {fForm.flightNo})
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingFlightId(null)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  <X className="w-3.5 h-3.5" /> 닫기
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
                <input
                  placeholder="출발 터미널 (예: T2)"
                  value={fForm.departureTerminal}
                  onChange={(e) => setFForm({ ...fForm, departureTerminal: e.target.value })}
                  className="w-full min-w-0 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
                <input
                  placeholder="출발 탑승구(Gate, 예: 248)"
                  value={fForm.departureGate}
                  onChange={(e) => setFForm({ ...fForm, departureGate: e.target.value })}
                  className="w-full min-w-0 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
                <input
                  type="datetime-local"
                  value={fForm.departureTime}
                  onChange={(e) => setFForm({ ...fForm, departureTime: e.target.value })}
                  className="w-full min-w-0 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
                <input
                  placeholder="도착 터미널 (예: T1)"
                  value={fForm.arrivalTerminal}
                  onChange={(e) => setFForm({ ...fForm, arrivalTerminal: e.target.value })}
                  className="w-full min-w-0 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
                <input
                  type="datetime-local"
                  value={fForm.arrivalTime}
                  onChange={(e) => setFForm({ ...fForm, arrivalTime: e.target.value })}
                  className="w-full min-w-0 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
                <input
                  placeholder="좌석 (예: 32C)"
                  value={fForm.seatNo}
                  onChange={(e) => setFForm({ ...fForm, seatNo: e.target.value })}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
                <input
                  placeholder="기종 (예: B787-9, A321)"
                  value={fForm.aircraftType}
                  onChange={(e) => setFForm({ ...fForm, aircraftType: e.target.value })}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
                <select
                  value={fForm.seatLayout}
                  onChange={(e) => setFForm({ ...fForm, seatLayout: e.target.value })}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">좌석 배열 (자동 추정)</option>
                  <option value="2-2">2-2 (소형기)</option>
                  <option value="2-3">2-3 (A220 등)</option>
                  <option value="3-3">3-3 (B737 / A321)</option>
                  <option value="2-3-2">2-3-2 (B767)</option>
                  <option value="2-4-2">2-4-2 (A330)</option>
                  <option value="3-3-3">3-3-3 (B787 / A350)</option>
                  <option value="3-4-3">3-4-3 (B777 / A380)</option>
                </select>
                <input
                  placeholder="수하물 규정"
                  value={fForm.baggageInfo}
                  onChange={(e) => setFForm({ ...fForm, baggageInfo: e.target.value })}
                  className="col-span-2 md:col-span-3 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
                <button
                  type="submit"
                  className="py-1.5 font-bold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
                >
                  수정 저장
                </button>
              </div>
            </form>
          )}

          {bundle.flights.length === 0 ? (
            <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center space-y-1.5 text-xs text-slate-500">
              <Plane className="w-6 h-6 text-slate-400 mx-auto" />
              <div className="font-bold text-slate-700 text-sm">자동 등록된 항공권이 아직 없습니다</div>
              <p>수집용 Gmail로 전자항공권(e-Ticket)이나 항공 예약 메일이 수신되면 자동으로 여기에 등록됩니다.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {bundle.flights.map((f) => {
                const member = bundle.members.find((m) => m.id === f.tripMemberId);
                const live = liveStatusesMap[f.id];
                const cleanFlightCode = f.flightNo.replace(/\s+/g, '').toUpperCase();
                const googleStatusUrl = `https://www.google.com/search?q=${encodeURIComponent(`${cleanFlightCode} flight status`)}`;
                const fr24Url = `https://www.flightradar24.com/data/flights/${encodeURIComponent(cleanFlightCode.toLowerCase())}`;

                const badgeClass = !live
                  ? 'bg-slate-100 text-slate-600'
                  : live.status === 'delayed' || live.delayMinutes > 0
                    ? 'bg-amber-100 text-amber-900 border border-amber-300'
                    : live.status === 'cancelled'
                      ? 'bg-rose-100 text-rose-900 border border-rose-300'
                      : live.status === 'on_time' || live.status === 'landed'
                        ? 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                        : live.status === 'boarding' || live.status === 'in_air'
                          ? 'bg-sky-100 text-sky-900 border border-sky-200'
                          : 'bg-indigo-50 text-indigo-800 border border-indigo-200';

                const hasActionableChange = Boolean(
                  live &&
                    ((live.estimatedDeparture &&
                      normalizeEstimatedDateTime(f.departureTime, live.estimatedDeparture) !== f.departureTime) ||
                      (live.estimatedArrival &&
                        normalizeEstimatedDateTime(f.arrivalTime, live.estimatedArrival) !== f.arrivalTime) ||
                      Boolean(live.gateChanged) ||
                      (live.departureTerminal && live.departureTerminal !== f.departureTerminal) ||
                      (live.arrivalTerminal && live.arrivalTerminal !== f.arrivalTerminal))
                );

                const effectiveDepGate = live?.departureGate || f.departureGate || '';
                const effectiveArrGate = live?.arrivalGate || f.arrivalGate || '';
                const effectiveAircraft = f.aircraftType || live?.aircraftType || '';
                const effectiveLayout = f.seatLayout || live?.seatLayout || '';
                const isSeatMapOpen = openSeatMapIds[f.id] ?? Boolean(f.seatNo?.trim());

                const companionSeats = bundle.flights
                  .filter(
                    (other) =>
                      other.id !== f.id &&
                      other.seatNo?.trim() &&
                      other.flightNo.replace(/\s+/g, '').toUpperCase() === cleanFlightCode &&
                      other.departureTime.slice(0, 10) === f.departureTime.slice(0, 10)
                  )
                  .map((other) => {
                    const m = bundle.members.find((x) => x.id === other.tripMemberId);
                    return {
                      seatNo: other.seatNo,
                      label: m ? `${m.nameKr} ${m.rank}` : '동행자',
                    };
                  });

                return (
                  <div
                    key={f.id}
                    className={`bg-white rounded-xl border p-4 space-y-2.5 text-xs ${
                      live?.gateChanged
                        ? 'border-rose-400 ring-1 ring-rose-200'
                        : live && (live.status === 'delayed' || live.delayMinutes > 0)
                          ? 'border-amber-300 ring-1 ring-amber-100'
                          : live?.status === 'cancelled'
                            ? 'border-rose-300 ring-1 ring-rose-100'
                            : 'border-slate-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-bold">
                          {SEGMENT_LABELS[f.segmentType]}
                        </span>
                        <span className="text-sm font-bold text-slate-900">
                          {f.airline} {f.flightNo}
                        </span>
                        {live && (
                          <span className={`px-2.5 py-0.5 rounded-full font-extrabold ${badgeClass}`}>
                            {live.status === 'delayed' || live.delayMinutes > 0
                              ? `⚠️ ${live.statusLabel || '지연'}${live.delayMinutes > 0 ? ` (+${live.delayMinutes}분)` : ''}`
                              : live.statusLabel}
                          </span>
                        )}
                        {live?.gateChanged && (
                          <span className="px-2.5 py-0.5 rounded-full bg-rose-600 text-white font-extrabold animate-pulse">
                            🚨 탑승구 변경: {live.previousDepartureGate || f.departureGate || '미정'} → {live.departureGate || '확인필요'}
                          </span>
                        )}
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
                          type="button"
                          disabled={flightStatusLoading}
                          onClick={() => void handleRefreshFlightLiveStatus([f])}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 font-semibold hover:bg-indigo-100 disabled:opacity-50"
                          title="이 항공편 실시간 운항·연착·게이트 확인"
                        >
                          <RefreshCw className={`w-3 h-3 ${flightStatusLoading ? 'animate-spin' : ''}`} />
                          운항조회
                        </button>
                        <button
                          onClick={() => void handleSyncFlightToSchedule(f.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-semibold hover:bg-emerald-100"
                        >
                          <CalendarPlus className="w-3.5 h-3.5" />
                          {f.syncedScheduleId ? '일정 업데이트' : '일정에 반영'}
                        </button>
                        {f.fileId ? (
                          <button
                            onClick={() => onPreviewFile(f.fileId!)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold"
                          >
                            <Paperclip className="w-3.5 h-3.5" />
                            e-티켓 보기
                          </button>
                        ) : (
                          <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-50 cursor-pointer">
                            <Upload className="w-3.5 h-3.5" />
                            e-티켓 첨부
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
                        )}
                        <button
                          onClick={() => startEditFlight(f)}
                          className="p-1 text-slate-400 hover:text-blue-700"
                          title="좌석·게이트·기종 수정"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() =>
                            void onChangeBundle({
                              ...bundle,
                              flights: bundle.flights.filter((x) => x.id !== f.id),
                            })
                          }
                          className="p-1 text-slate-400 hover:text-red-600"
                          title="항공권 삭제"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-slate-50 rounded-lg p-2.5">
                      <div>
                        <div className="text-slate-400 text-[11px]">출발</div>
                        <div className="font-bold text-slate-900">
                          {f.departureAirport} {f.departureTerminal || live?.departureTerminal || ''} ·{' '}
                          {f.departureTime.replace('T', ' ')}
                        </div>
                        {live?.estimatedDeparture && (
                          <div className="text-[11px] font-bold text-amber-800 mt-0.5">
                            예상/변경 출발: {live.estimatedDeparture.replace('T', ' ')}
                          </div>
                        )}
                        {effectiveDepGate && (
                          <div
                            className={`text-[11px] font-bold mt-0.5 ${
                              live?.gateChanged ? 'text-rose-700' : 'text-indigo-800'
                            }`}
                          >
                            탑승구(Gate):{' '}
                            {live?.gateChanged && live.previousDepartureGate ? (
                              <span>
                                <span className="line-through text-slate-400 mr-1">{live.previousDepartureGate}</span>→{' '}
                                {effectiveDepGate}
                              </span>
                            ) : (
                              effectiveDepGate
                            )}
                          </div>
                        )}
                      </div>
                      <div>
                        <div className="text-slate-400 text-[11px]">도착</div>
                        <div className="font-bold text-slate-900">
                          {f.arrivalAirport} {f.arrivalTerminal || live?.arrivalTerminal || ''} ·{' '}
                          {f.arrivalTime.replace('T', ' ')}
                        </div>
                        {live?.estimatedArrival && (
                          <div className="text-[11px] font-bold text-amber-800 mt-0.5">
                            예상/변경 도착: {live.estimatedArrival.replace('T', ' ')}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                          {effectiveArrGate && (
                            <span className="text-[11px] font-semibold text-indigo-800">
                              도착 게이트: {effectiveArrGate}
                            </span>
                          )}
                          {live?.baggageClaim && (
                            <span className="text-[11px] font-semibold text-emerald-800">
                              수하물 벨트: {live.baggageClaim}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* 실시간 운항 상세 요약 박스 */}
                    {live && (
                      <div
                        className={`rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${
                          live.gateChanged
                            ? 'bg-rose-50 border border-rose-200 text-rose-950'
                            : live.status === 'delayed' || live.delayMinutes > 0
                              ? 'bg-amber-50 border border-amber-200 text-amber-950'
                              : live.status === 'cancelled'
                                ? 'bg-rose-50 border border-rose-200 text-rose-950'
                                : 'bg-indigo-50/60 border border-indigo-100 text-slate-800'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="font-semibold">{live.summary}</div>
                          <div className="text-[10px] text-slate-500">
                            실시간 조회: {new Date(live.checkedAt).toLocaleString('ko-KR')}
                            {effectiveAircraft ? ` · 기종: ${effectiveAircraft}` : ''}
                          </div>
                        </div>
                        {hasActionableChange && (
                          <button
                            type="button"
                            onClick={() => void handleApplyLiveFlightChanges(f, live)}
                            className={`px-3 py-1.5 rounded-lg text-white font-bold whitespace-nowrap ${
                              live.gateChanged
                                ? 'bg-rose-700 hover:bg-rose-800'
                                : 'bg-amber-700 hover:bg-amber-800'
                            }`}
                          >
                            변경 시각·터미널·게이트 반영
                          </button>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-slate-600">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>
                          좌석: <strong>{f.seatNo || '-'}</strong> · 수하물: {f.baggageInfo || '-'}
                          {effectiveAircraft && (
                            <span className="text-slate-500"> · {effectiveAircraft}</span>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setOpenSeatMapIds((prev) => ({ ...prev, [f.id]: !isSeatMapOpen }))
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-indigo-50 hover:text-indigo-800 text-slate-700 font-semibold text-[11px] transition"
                        >
                          <Armchair className="w-3 h-3" />
                          {isSeatMapOpen ? '좌석 배치도 접기' : '기내 좌석 위치 보기'}
                        </button>
                      </div>
                      <div className="flex items-center gap-2 text-[11px]">
                        <a
                          href={googleStatusUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-blue-700 font-semibold hover:underline inline-flex items-center gap-0.5"
                        >
                          Google 실시간 운항 <ExternalLink className="w-3 h-3" />
                        </a>
                        <span className="text-slate-300">|</span>
                        <a
                          href={fr24Url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-slate-600 font-semibold hover:underline inline-flex items-center gap-0.5"
                        >
                          Flightradar24 <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>

                    {isSeatMapOpen && (
                      <FlightSeatMap
                        flightNo={f.flightNo}
                        seatNo={f.seatNo}
                        aircraftType={effectiveAircraft}
                        seatLayout={effectiveLayout}
                        companionSeats={companionSeats}
                        checkingAircraft={flightStatusLoading}
                        onCheckAircraft={() => void handleRefreshFlightLiveStatus([f])}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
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
