import React, { useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileAudio,
  Globe,
  List,
  MapPin,
  Navigation,
  Paperclip,
  Pencil,
  Plus,
  Receipt,
  Save,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Utensils,
  X,
} from 'lucide-react';
import {
  RESTAURANT_TAG_LABELS,
  RestaurantItem,
  RestaurantTag,
  RouteSegment,
  SCHEDULE_TYPE_LABELS,
  ScheduleItem,
  ScheduleType,
  TRANSPORT_MODE_LABELS,
  TransportMode,
  TripBundle,
} from '../../types/trip';
import { ParsedScheduleItem, parseScheduleWithAi } from '../../services/ai/aiParseService';
import { saveFileBlob } from '../../services/storage/localDb';
import { formatBytes, formatKrw, listTripDates, uid } from '../../utils/format';
import { compressImageFile } from '../../utils/imageCompress';
import {
  buildGoogleMapDirectionsUrl,
  buildGoogleMapSearchUrl,
  buildKakaoMapSearchUrl,
  buildNaverMapSearchUrl,
} from '../../utils/mapLinks';
import { DestinationGuideAndMap } from './DestinationGuideAndMap';

interface Props {
  bundle: TripBundle;
  initialSub?: 'guide' | 'timeline' | 'routes' | 'restaurants';
  onChangeBundle: (next: TripBundle) => Promise<void>;
  onOpenMeetingForSchedule: (sched: ScheduleItem) => void;
  onPreviewFile: (fileId: string) => void;
}

const TYPE_COLORS: Record<ScheduleType, string> = {
  transport: 'bg-sky-100 text-sky-800 border-sky-200',
  meeting: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  meal: 'bg-amber-100 text-amber-800 border-amber-200',
  lodging: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  other: 'bg-slate-100 text-slate-700 border-slate-200',
};

export const ScheduleAndMobilityTab: React.FC<Props> = ({
  bundle,
  initialSub,
  onChangeBundle,
  onOpenMeetingForSchedule,
  onPreviewFile,
}) => {
  const [sub, setSub] = useState<'guide' | 'timeline' | 'routes' | 'restaurants'>(initialSub || 'guide');
  React.useEffect(() => {
    if (initialSub) setSub(initialSub);
  }, [initialSub]);
  const tripDates = listTripDates(bundle.trip.startDate, bundle.trip.endDate);
  const [selectedDate, setSelectedDate] = useState<string>('all');
  const [timelineMode, setTimelineMode] = useState<'list' | 'calendar'>('list');
  const initCalDate = bundle.trip.startDate ? new Date(`${bundle.trip.startDate}T00:00:00`) : new Date();
  const [calYear, setCalYear] = useState(initCalDate.getFullYear());
  const [calMonth, setCalMonth] = useState(initCalDate.getMonth());
  const [restTagFilter, setRestTagFilter] = useState<'all' | RestaurantTag>('all');
  const [toast, setToast] = useState('');

  // AI 비정형 일정표 판독 상태
  const [showAiSched, setShowAiSched] = useState(false);
  const [aiSchedText, setAiSchedText] = useState('');
  const [aiSchedFile, setAiSchedFile] = useState<File | null>(null);
  const [aiSchedLoading, setAiSchedLoading] = useState(false);
  const [aiSchedErr, setAiSchedErr] = useState('');
  const [aiSchedDrafts, setAiSchedDrafts] = useState<(ParsedScheduleItem & { selected: boolean })[]>([]);

  // 일정 폼 (추가/수정)
  const [editingSchedId, setEditingSchedId] = useState<string | null>(null);
  const [sForm, setSForm] = useState({
    date: bundle.trip.startDate,
    startTime: '09:00',
    endTime: '10:30',
    type: 'meeting' as ScheduleType,
    title: '',
    location: '',
    address: '',
    participantIds: bundle.members.map((m) => m.id),
    notes: '',
  });

  // 이동경로 폼 (추가/수정)
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
  const [rForm, setRForm] = useState({
    date: bundle.trip.startDate,
    origin: '',
    destination: '',
    mode: 'subway_bus' as TransportMode,
    durationMinutes: 30,
    reservationNo: '',
    estimatedCostKrw: 0,
    notes: '',
  });

  // 추천 식당 폼 (추가/수정)
  const [editingRestId, setEditingRestId] = useState<string | null>(null);
  const [dForm, setDForm] = useState({
    name: '',
    cuisine: '',
    address: '',
    priceRange: '',
    tag: 'business' as RestaurantTag,
    recommendedMenu: '',
    openingHours: '',
    reserved: false,
    rating: 4,
    notes: '',
  });

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2500);
  };

  const sortedSchedules = [...bundle.schedules]
    .filter((s) => selectedDate === 'all' || s.date === selectedDate)
    .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));

  const overlappingIds = new Set<string>();
  for (let i = 0; i < sortedSchedules.length - 1; i++) {
    const a = sortedSchedules[i];
    const b = sortedSchedules[i + 1];
    if (a.date === b.date && a.endTime > b.startTime) {
      overlappingIds.add(a.id);
      overlappingIds.add(b.id);
    }
  }

  const handleSubmitSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sForm.title.trim()) return;
    if (editingSchedId) {
      await onChangeBundle({
        ...bundle,
        schedules: bundle.schedules.map((s) => (s.id === editingSchedId ? { ...s, ...sForm } : s)),
      });
      setEditingSchedId(null);
    } else {
      await onChangeBundle({
        ...bundle,
        schedules: [...bundle.schedules, { id: uid(), tripId: bundle.trip.id, ...sForm }],
      });
    }
    setSForm({ ...sForm, title: '', location: '', address: '', notes: '' });
  };

  const startEditSchedule = (s: ScheduleItem) => {
    setEditingSchedId(s.id);
    setSForm({
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      type: s.type,
      title: s.title,
      location: s.location,
      address: s.address,
      participantIds: s.participantIds,
      notes: s.notes,
    });
  };

  const handleSubmitRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rForm.origin.trim() || !rForm.destination.trim()) return;
    if (editingRouteId) {
      await onChangeBundle({
        ...bundle,
        routes: bundle.routes.map((r) => (r.id === editingRouteId ? { ...r, ...rForm } : r)),
      });
      setEditingRouteId(null);
    } else {
      await onChangeBundle({
        ...bundle,
        routes: [...bundle.routes, { id: uid(), tripId: bundle.trip.id, ...rForm }],
      });
    }
    setRForm({ ...rForm, origin: '', destination: '', reservationNo: '', notes: '' });
  };

  const startEditRoute = (r: RouteSegment) => {
    setEditingRouteId(r.id);
    setRForm({
      date: r.date,
      origin: r.origin,
      destination: r.destination,
      mode: r.mode,
      durationMinutes: r.durationMinutes,
      reservationNo: r.reservationNo,
      estimatedCostKrw: r.estimatedCostKrw,
      notes: r.notes,
    });
  };

  const handleRouteToSchedule = async (r: RouteSegment) => {
    await onChangeBundle({
      ...bundle,
      schedules: [
        ...bundle.schedules,
        {
          id: uid(),
          tripId: bundle.trip.id,
          date: r.date || bundle.trip.startDate,
          startTime: '12:00',
          endTime: '13:00',
          type: 'transport',
          title: `[${TRANSPORT_MODE_LABELS[r.mode]}] ${r.origin} → ${r.destination}`,
          location: r.destination,
          address: r.destination,
          participantIds: bundle.members.map((m) => m.id),
          notes: `소요 약 ${r.durationMinutes}분 ${r.reservationNo ? `/ ${r.reservationNo}` : ''} ${r.notes}`.trim(),
        },
      ],
    });
    showToast('이동경로가 시간대별 일정에 추가되었습니다.');
  };

  const handleRouteToExpense = async (r: RouteSegment) => {
    await onChangeBundle({
      ...bundle,
      expenses: [
        ...bundle.expenses,
        {
          id: uid(),
          tripId: bundle.trip.id,
          date: r.date || bundle.trip.startDate,
          settlementType: 'personal_card',
          tripMemberId: bundle.members[0]?.id,
          category: 'transport',
          merchant: `${TRANSPORT_MODE_LABELS[r.mode]} (${r.origin} → ${r.destination})`,
          currency: 'KRW',
          amountOriginal: r.estimatedCostKrw,
          exchangeRate: 1,
          amountKrw: r.estimatedCostKrw,
          purpose: r.notes || '출장 구간 이동 교통비',
          receiptStatus: 'missing',
          settlementStatus: 'draft',
        },
      ],
    });
    showToast('교통비가 [영수증·정산] 탭에 등록되었습니다.');
  };

  const handleUploadRouteFile = async (routeId: string, file: File) => {
    const processed = file.type.startsWith('image/')
      ? await compressImageFile(file)
      : { blob: file, mimeType: file.type };
    const meta = await saveFileBlob(bundle.trip.id, 'tickets', file.name, processed.blob);
    await onChangeBundle({
      ...bundle,
      routes: bundle.routes.map((r) =>
        r.id === routeId ? { ...r, fileId: meta.id, fileName: `${file.name} (${formatBytes(meta.sizeBytes)})` } : r
      ),
      files: [...bundle.files, meta],
    });
  };

  const handleSubmitRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dForm.name.trim()) return;
    if (editingRestId) {
      await onChangeBundle({
        ...bundle,
        restaurants: bundle.restaurants.map((r) => (r.id === editingRestId ? { ...r, ...dForm } : r)),
      });
      setEditingRestId(null);
    } else {
      await onChangeBundle({
        ...bundle,
        restaurants: [...bundle.restaurants, { id: uid(), tripId: bundle.trip.id, ...dForm }],
      });
    }
    setDForm({
      name: '',
      cuisine: '',
      address: '',
      priceRange: '',
      tag: 'business',
      recommendedMenu: '',
      openingHours: '',
      reserved: false,
      rating: 4,
      notes: '',
    });
  };

  const startEditRestaurant = (rest: RestaurantItem) => {
    setEditingRestId(rest.id);
    setDForm({
      name: rest.name,
      cuisine: rest.cuisine,
      address: rest.address,
      priceRange: rest.priceRange,
      tag: rest.tag,
      recommendedMenu: rest.recommendedMenu,
      openingHours: rest.openingHours,
      reserved: rest.reserved,
      rating: rest.rating,
      notes: rest.notes,
    });
  };

  const handleAddRestaurantToSchedule = async (restId: string) => {
    const rest = bundle.restaurants.find((r) => r.id === restId);
    if (!rest) return;
    const date = selectedDate !== 'all' ? selectedDate : bundle.trip.startDate;
    await onChangeBundle({
      ...bundle,
      schedules: [
        ...bundle.schedules,
        {
          id: uid(),
          tripId: bundle.trip.id,
          date,
          startTime: '18:30',
          endTime: '20:00',
          type: 'meal',
          title: `식사: ${rest.name} (${RESTAURANT_TAG_LABELS[rest.tag]})`,
          location: rest.name,
          address: rest.address,
          participantIds: bundle.members.map((m) => m.id),
          notes: `추천메뉴: ${rest.recommendedMenu} / ${rest.notes}`,
          linkedRestaurantId: rest.id,
        },
      ],
    });
    setSub('timeline');
    showToast(`"${rest.name}" 식사 일정이 타임라인에 추가되었습니다.`);
  };

  const filteredRestaurants = bundle.restaurants.filter(
    (r) => restTagFilter === 'all' || r.tag === restTagFilter
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-nowrap sm:flex-wrap gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar max-w-full">
          {[
            { id: 'guide', label: '지도·날씨·현지정보', icon: Globe },
            { id: 'timeline', label: `시간대별 일정 (${bundle.schedules.length})`, icon: Clock },
            { id: 'routes', label: `이동경로·이동수단 (${bundle.routes.length})`, icon: Navigation },
            { id: 'restaurants', label: `방문지 추천 식당 (${bundle.restaurants.length})`, icon: Utensils },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setSub(t.id as typeof sub)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
                  sub === t.id
                    ? 'bg-blue-700 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
        {toast && <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full">{toast}</span>}
      </div>

      {/* 0. 출장지 지도(공항·호텔·이동경로) · 날씨 · 통화/문화 가이드 */}
      {sub === 'guide' && <DestinationGuideAndMap bundle={bundle} />}

      {/* 1. 시간대별 일정관리 (리스트 보기 ↔ 달력 보기 토글) */}
      {sub === 'timeline' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              <button
                onClick={() => setSelectedDate('all')}
                className={`px-3 py-1 rounded-full text-xs font-semibold ${
                  selectedDate === 'all' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'
                }`}
              >
                전체 일차
              </button>
              {tripDates.map((d, idx) => (
                <button
                  key={d}
                  onClick={() => setSelectedDate(d)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold ${
                    selectedDate === d ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'
                  }`}
                >
                  Day {idx + 1} ({d.slice(5)})
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
              <button
                onClick={() => setTimelineMode('list')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold ${
                  timelineMode === 'list' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <List className="w-3.5 h-3.5" /> 리스트
              </button>
              <button
                onClick={() => setTimelineMode('calendar')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold ${
                  timelineMode === 'calendar' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" /> 달력
              </button>
            </div>
          </div>

          {timelineMode === 'calendar' && (() => {
            const firstWd = new Date(calYear, calMonth, 1).getDay();
            const daysInM = new Date(calYear, calMonth + 1, 0).getDate();
            const cells: (number | null)[] = [
              ...Array(firstWd).fill(null),
              ...Array.from({ length: daysInM }, (_, i) => i + 1),
            ];
            while (cells.length % 7 !== 0) cells.push(null);
            return (
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden text-xs">
                <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 border-b border-slate-200">
                  <span className="font-bold text-slate-900">
                    {calYear}년 {calMonth + 1}월 출장 일정 달력
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (calMonth === 0) {
                          setCalYear((y) => y - 1);
                          setCalMonth(11);
                        } else setCalMonth((m) => m - 1);
                      }}
                      className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-100"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (calMonth === 11) {
                          setCalYear((y) => y + 1);
                          setCalMonth(0);
                        } else setCalMonth((m) => m + 1);
                      }}
                      className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-100"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-7 bg-slate-50/70 border-b border-slate-200 text-center font-bold text-[11px]">
                  {['일', '월', '화', '수', '목', '금', '토'].map((w, idx) => (
                    <div key={w} className={`py-1.5 ${idx === 0 ? 'text-rose-600' : idx === 6 ? 'text-blue-700' : 'text-slate-600'}`}>
                      {w}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
                  {cells.map((day, idx) => {
                    if (!day) return <div key={`c-${idx}`} className="min-h-[50px] sm:min-h-[82px] bg-slate-50/40" />;
                    const ymd = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                    const inTrip = bundle.trip.startDate <= ymd && ymd <= bundle.trip.endDate;
                    const dayItems = bundle.schedules
                      .filter((s) => s.date === ymd)
                      .sort((a, b) => a.startTime.localeCompare(b.startTime));
                    return (
                      <div
                        key={ymd}
                        onClick={() => {
                          setSelectedDate(ymd);
                          setSForm((prev) => ({ ...prev, date: ymd }));
                        }}
                        className={`min-h-[50px] sm:min-h-[82px] p-1 sm:p-1.5 cursor-pointer transition space-y-0.5 sm:space-y-1 min-w-0 ${
                          selectedDate === ymd
                            ? 'bg-blue-100/70 ring-2 ring-inset ring-blue-500'
                            : inTrip
                              ? 'bg-sky-50/50 hover:bg-sky-50'
                              : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-0.5">
                          <span className={`text-[11px] sm:text-xs font-bold ${inTrip ? 'text-blue-900' : 'text-slate-500'}`}>{day}</span>
                          {inTrip && (
                            <span className="text-[8px] sm:text-[9px] px-1 rounded bg-blue-600 text-white font-bold whitespace-nowrap">
                              D{tripDates.indexOf(ymd) + 1}
                            </span>
                          )}
                        </div>
                        {/* 모바일: 도트 + 건수 */}
                        {dayItems.length > 0 && (
                          <div className="sm:hidden flex items-center justify-center gap-0.5 pt-0.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-600" />
                            <span className="text-[9px] font-bold text-blue-800">{dayItems.length}</span>
                          </div>
                        )}
                        {/* 데스크톱: 시간 + 제목 */}
                        <div className="hidden sm:block space-y-0.5">
                          {dayItems.slice(0, 3).map((it) => (
                            <div
                              key={it.id}
                              className={`text-[10px] px-1 py-0.5 rounded truncate border ${TYPE_COLORS[it.type]}`}
                              title={`${it.startTime} ${it.title}`}
                            >
                              {it.startTime} {it.title}
                            </div>
                          ))}
                          {dayItems.length > 3 && (
                            <div className="text-[10px] text-slate-500">+{dayItems.length - 3}건</div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* ✨ AI 비정형 일정표 자동 추출 (카톡·메일·이미지·PDF) */}
          <div className="bg-indigo-50/60 border border-indigo-200 rounded-xl p-3.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-extrabold text-indigo-950">
                <Sparkles className="w-4 h-4 text-indigo-700 shrink-0" />
                AI 비정형 일정표 자동 등록 (텍스트 · 사진 · PDF)
              </div>
              <button
                type="button"
                onClick={() => setShowAiSched((v) => !v)}
                className="px-2.5 py-1 rounded-lg bg-indigo-700 text-white font-bold hover:bg-indigo-800 whitespace-nowrap"
              >
                {showAiSched ? '닫기' : 'AI로 일정 추출'}
              </button>
            </div>

            {showAiSched && (
              <div className="space-y-2.5 pt-1">
                <textarea
                  rows={4}
                  value={aiSchedText}
                  onChange={(e) => setAiSchedText(e.target.value)}
                  placeholder="카톡 대화, 이메일 본문, 메모 등 자유 형식의 일정을 그대로 붙여넣거나 아래에서 일정표 사진/PDF를 첨부하세요."
                  className="w-full p-2.5 border border-indigo-200 rounded-lg bg-white focus:outline-none focus:border-indigo-500"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-300 bg-white text-indigo-900 font-semibold cursor-pointer hover:bg-indigo-50">
                    <Upload className="w-3.5 h-3.5" />
                    {aiSchedFile ? `첨부됨: ${aiSchedFile.name.slice(0, 20)}` : '일정표 사진 / PDF 첨부 (선택)'}
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => setAiSchedFile(e.target.files?.[0] || null)}
                    />
                  </label>
                  <div className="flex items-center gap-1.5">
                    {aiSchedFile && (
                      <button
                        type="button"
                        onClick={() => setAiSchedFile(null)}
                        className="p-1.5 rounded border border-slate-300 bg-white text-slate-500"
                        title="첨부 제거"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={aiSchedLoading || (!aiSchedText.trim() && !aiSchedFile)}
                      onClick={async () => {
                        setAiSchedLoading(true);
                        setAiSchedErr('');
                        try {
                          const items = await parseScheduleWithAi({
                            file: aiSchedFile,
                            text: aiSchedText,
                            trip: bundle.trip,
                          });
                          if (items.length === 0) {
                            setAiSchedErr('일정을 찾지 못했습니다. 날짜나 시간이 포함된 내용을 넣어 다시 시도해 주세요.');
                          } else {
                            setAiSchedDrafts(items.map((it) => ({ ...it, selected: true })));
                          }
                        } catch (err) {
                          setAiSchedErr(err instanceof Error ? err.message : String(err));
                        } finally {
                          setAiSchedLoading(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg bg-indigo-700 text-white font-bold hover:bg-indigo-800 disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {aiSchedLoading ? 'AI 판독 중...' : 'AI 일정 분석'}
                    </button>
                  </div>
                </div>

                {aiSchedErr && (
                  <div className="text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 font-medium">
                    {aiSchedErr}
                  </div>
                )}

                {aiSchedDrafts.length > 0 && (
                  <div className="bg-white rounded-lg border border-indigo-200 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-indigo-950">
                        추출된 일정 {aiSchedDrafts.length}건 (등록할 항목 선택)
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          const picked = aiSchedDrafts.filter((d) => d.selected);
                          if (picked.length === 0) return;
                          const created: ScheduleItem[] = picked.map((d) => ({
                            id: uid(),
                            tripId: bundle.trip.id,
                            date: d.date || bundle.trip.startDate,
                            startTime: d.startTime || '09:00',
                            endTime: d.endTime || '10:00',
                            type: d.type || 'other',
                            title: d.title,
                            location: d.location || '',
                            address: d.address || '',
                            participantIds: bundle.members.map((m) => m.id),
                            notes: d.notes || 'AI 비정형 일정판독으로 등록됨',
                          }));
                          await onChangeBundle({
                            ...bundle,
                            schedules: [...bundle.schedules, ...created],
                          });
                          setAiSchedDrafts([]);
                          setAiSchedText('');
                          setAiSchedFile(null);
                          setShowAiSched(false);
                          setToast(`AI가 추출한 일정 ${created.length}건이 일정표에 등록되었습니다.`);
                          setTimeout(() => setToast(''), 4000);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-bold hover:bg-emerald-800"
                      >
                        선택 {aiSchedDrafts.filter((d) => d.selected).length}건 일괄 등록
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                      {aiSchedDrafts.map((d, i) => (
                        <label key={i} className="py-2 flex items-start gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={d.selected}
                            onChange={(e) =>
                              setAiSchedDrafts((prev) =>
                                prev.map((row, idx) => (idx === i ? { ...row, selected: e.target.checked } : row))
                              )
                            }
                            className="mt-0.5 accent-indigo-700"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-bold text-slate-700">{d.date}</span>
                              <span className="font-mono text-blue-700 font-semibold">
                                {d.startTime}~{d.endTime}
                              </span>
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${TYPE_COLORS[d.type]}`}>
                                {SCHEDULE_TYPE_LABELS[d.type]}
                              </span>
                            </div>
                            <div className="font-bold text-slate-900 mt-0.5">{d.title}</div>
                            {(d.location || d.notes) && (
                              <div className="text-[11px] text-slate-500">
                                {d.location}
                                {d.notes ? ` · ${d.notes}` : ''}
                              </div>
                            )}
                          </div>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <form onSubmit={handleSubmitSchedule} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800">
                {editingSchedId ? '일정 수정 중' : '시간대별 일정 추가'}
              </h3>
              {editingSchedId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingSchedId(null);
                    setSForm({ ...sForm, title: '', location: '', address: '', notes: '' });
                  }}
                  className="text-slate-500 hover:text-slate-800"
                >
                  수정 취소
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
              <input
                type="date"
                required
                value={sForm.date}
                onChange={(e) => setSForm({ ...sForm, date: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <div className="flex items-center gap-1">
                <input
                  type="time"
                  value={sForm.startTime}
                  onChange={(e) => setSForm({ ...sForm, startTime: e.target.value })}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded-lg"
                />
                <span>~</span>
                <input
                  type="time"
                  value={sForm.endTime}
                  onChange={(e) => setSForm({ ...sForm, endTime: e.target.value })}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <select
                value={sForm.type}
                onChange={(e) => setSForm({ ...sForm, type: e.target.value as ScheduleType })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                {(Object.keys(SCHEDULE_TYPE_LABELS) as ScheduleType[]).map((k) => (
                  <option key={k} value={k}>
                    {SCHEDULE_TYPE_LABELS[k]}
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="일정 제목 *"
                value={sForm.title}
                onChange={(e) => setSForm({ ...sForm, title: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="장소명"
                value={sForm.location}
                onChange={(e) => setSForm({ ...sForm, location: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="주소 (지도 링크용)"
                value={sForm.address}
                onChange={(e) => setSForm({ ...sForm, address: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="메모"
                value={sForm.notes}
                onChange={(e) => setSForm({ ...sForm, notes: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 py-1.5 font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
              >
                {editingSchedId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                {editingSchedId ? '일정 수정' : '일정 추가'}
              </button>
            </div>
            {bundle.members.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-slate-500 font-semibold">참여 인원:</span>
                {bundle.members.map((m) => {
                  const active = sForm.participantIds.includes(m.id);
                  return (
                    <label key={m.id} className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={() =>
                          setSForm({
                            ...sForm,
                            participantIds: active
                              ? sForm.participantIds.filter((id) => id !== m.id)
                              : [...sForm.participantIds, m.id],
                          })
                        }
                      />
                      <span>{m.nameKr}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </form>

          <div className="space-y-2.5">
            {sortedSchedules.map((s) => {
              const dayIdx = tripDates.indexOf(s.date);
              const overlap = overlappingIds.has(s.id);
              const linkedMinute = bundle.meetingMinutes.find((m) => m.scheduleId === s.id);
              const participantNames = s.participantIds
                .map((id) => bundle.members.find((m) => m.id === id)?.nameKr)
                .filter(Boolean)
                .join(', ');

              return (
                <div
                  key={s.id}
                  className={`bg-white rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                    overlap ? 'border-amber-400 bg-amber-50/30' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="text-center min-w-[78px] bg-slate-50 rounded-lg p-2 border border-slate-200">
                      <div className="text-[10px] font-bold text-blue-700">
                        {dayIdx >= 0 ? `Day ${dayIdx + 1}` : s.date.slice(5)}
                      </div>
                      <div className="font-bold text-slate-900 mt-0.5">{s.startTime}</div>
                      <div className="text-[10px] text-slate-400">~ {s.endTime}</div>
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`px-2 py-0.5 rounded-full border font-semibold ${TYPE_COLORS[s.type]}`}>
                          {SCHEDULE_TYPE_LABELS[s.type]}
                        </span>
                        <span className="text-sm font-bold text-slate-900">{s.title}</span>
                        {overlap && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                            <AlertTriangle className="w-3 h-3" /> 시간 겹침
                          </span>
                        )}
                      </div>
                      {(s.location || s.address) && (
                        <div className="flex flex-wrap items-center gap-2 text-slate-600">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-slate-400" />
                            {s.location} {s.address && `(${s.address})`}
                          </span>
                          <a
                            href={buildGoogleMapSearchUrl(s.address || s.location)}
                            target="_blank"
                            rel="noreferrer"
                            className="text-blue-700 hover:underline inline-flex items-center gap-0.5"
                          >
                            구글맵 <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      )}
                      {participantNames && <div className="text-slate-500">참여: {participantNames}</div>}
                      {s.notes && <p className="text-slate-500">{s.notes}</p>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {s.type === 'meeting' && (
                      <button
                        onClick={() => onOpenMeetingForSchedule(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-800 font-semibold hover:bg-indigo-100"
                      >
                        <FileAudio className="w-3.5 h-3.5" />
                        {linkedMinute ? '회의록 보기' : '회의록 작성'}
                      </button>
                    )}
                    <button
                      onClick={() => startEditSchedule(s)}
                      className="p-1.5 text-slate-400 hover:text-blue-700"
                      title="일정 수정"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() =>
                        void onChangeBundle({
                          ...bundle,
                          schedules: bundle.schedules.filter((x) => x.id !== s.id),
                        })
                      }
                      className="p-1.5 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. 이동경로 및 이동수단 */}
      {sub === 'routes' && (
        <div className="space-y-4">
          <form onSubmit={handleSubmitRoute} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800">
                {editingRouteId ? '이동경로 수정 중' : '구간별 이동경로 · 이동수단 등록 (무료 지도 앱 딥링크 연동)'}
              </h3>
              {editingRouteId && (
                <button type="button" onClick={() => setEditingRouteId(null)} className="text-slate-500 hover:text-slate-800">
                  수정 취소
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
              <input
                type="date"
                value={rForm.date}
                onChange={(e) => setRForm({ ...rForm, date: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                required
                placeholder="출발지 *"
                value={rForm.origin}
                onChange={(e) => setRForm({ ...rForm, origin: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                required
                placeholder="도착지 *"
                value={rForm.destination}
                onChange={(e) => setRForm({ ...rForm, destination: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <select
                value={rForm.mode}
                onChange={(e) => setRForm({ ...rForm, mode: e.target.value as TransportMode })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                {(Object.keys(TRANSPORT_MODE_LABELS) as TransportMode[]).map((k) => (
                  <option key={k} value={k}>
                    {TRANSPORT_MODE_LABELS[k]}
                  </option>
                ))}
              </select>
              <input
                type="number"
                placeholder="예상 소요시간(분)"
                value={rForm.durationMinutes}
                onChange={(e) => setRForm({ ...rForm, durationMinutes: Number(e.target.value) || 0 })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="예약번호 / 승차권 메모"
                value={rForm.reservationNo}
                onChange={(e) => setRForm({ ...rForm, reservationNo: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                placeholder="예상 비용 (KRW)"
                value={rForm.estimatedCostKrw}
                onChange={(e) => setRForm({ ...rForm, estimatedCostKrw: Number(e.target.value) || 0 })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="py-1.5 font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
              >
                {editingRouteId ? '이동경로 수정' : '이동경로 추가'}
              </button>
            </div>
            <input
              placeholder="탑승구 / 환승 안내 / 픽업 위치 메모"
              value={rForm.notes}
              onChange={(e) => setRForm({ ...rForm, notes: e.target.value })}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
            />
          </form>

          <div className="space-y-2.5">
            {bundle.routes.map((r) => (
              <div key={r.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 font-bold">
                      {TRANSPORT_MODE_LABELS[r.mode]}
                    </span>
                    <span className="text-sm font-bold text-slate-900">
                      {r.origin} → {r.destination}
                    </span>
                    <span className="text-slate-500">
                      ({r.date} · 약 {r.durationMinutes}분)
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <a
                      href={buildGoogleMapDirectionsUrl(r.origin, r.destination, r.mode)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold hover:bg-blue-100"
                    >
                      구글맵 길찾기 <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href={buildNaverMapSearchUrl(r.destination)}
                      target="_blank"
                      rel="noreferrer"
                      className="px-2 py-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                    >
                      네이버
                    </a>
                    <a
                      href={buildKakaoMapSearchUrl(r.destination)}
                      target="_blank"
                      rel="noreferrer"
                      className="px-2 py-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                    >
                      카카오
                    </a>
                    <button
                      onClick={() => void handleRouteToSchedule(r)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-semibold hover:bg-emerald-100"
                    >
                      <CalendarPlus className="w-3 h-3" /> 일정추가
                    </button>
                    {r.estimatedCostKrw > 0 && (
                      <button
                        onClick={() => void handleRouteToExpense(r)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 text-amber-800 font-semibold hover:bg-amber-100"
                      >
                        <Receipt className="w-3 h-3" /> 경비등록
                      </button>
                    )}
                    <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-300 cursor-pointer">
                      <Upload className="w-3 h-3" /> 티켓
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadRouteFile(r.id, f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {r.fileId && (
                      <button
                        onClick={() => onPreviewFile(r.fileId!)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 font-semibold"
                      >
                        <Paperclip className="w-3 h-3" /> 보기
                      </button>
                    )}
                    <button onClick={() => startEditRoute(r)} className="p-1 text-slate-400 hover:text-blue-700" title="수정">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() =>
                        void onChangeBundle({ ...bundle, routes: bundle.routes.filter((x) => x.id !== r.id) })
                      }
                      className="p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="text-slate-600 flex flex-wrap gap-3">
                  {r.reservationNo && <span>예약/결제: <strong>{r.reservationNo}</strong></span>}
                  {r.estimatedCostKrw > 0 && <span>예상비용: <strong>{formatKrw(r.estimatedCostKrw)}</strong></span>}
                  {r.notes && <span>· {r.notes}</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. 방문지 추천 식당 */}
      {sub === 'restaurants' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => setRestTagFilter('all')}
              className={`px-3 py-1 rounded-full text-xs font-semibold ${
                restTagFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'
              }`}
            >
              전체 ({bundle.restaurants.length})
            </button>
            {(Object.keys(RESTAURANT_TAG_LABELS) as RestaurantTag[]).map((tag) => (
              <button
                key={tag}
                onClick={() => setRestTagFilter(tag)}
                className={`px-3 py-1 rounded-full text-xs font-semibold ${
                  restTagFilter === tag ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'
                }`}
              >
                {RESTAURANT_TAG_LABELS[tag]}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmitRestaurant} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800">
                {editingRestId ? '추천 식당 수정 중' : '방문지 추천 식당 등록'}
              </h3>
              {editingRestId && (
                <button type="button" onClick={() => setEditingRestId(null)} className="text-slate-500 hover:text-slate-800">
                  수정 취소
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
              <input
                required
                placeholder="식당명 *"
                value={dForm.name}
                onChange={(e) => setDForm({ ...dForm, name: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="음식 종류 (일식/한식 등)"
                value={dForm.cuisine}
                onChange={(e) => setDForm({ ...dForm, cuisine: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <select
                value={dForm.tag}
                onChange={(e) => setDForm({ ...dForm, tag: e.target.value as RestaurantTag })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                {(Object.keys(RESTAURANT_TAG_LABELS) as RestaurantTag[]).map((k) => (
                  <option key={k} value={k}>
                    {RESTAURANT_TAG_LABELS[k]}
                  </option>
                ))}
              </select>
              <input
                placeholder="예산/가격대"
                value={dForm.priceRange}
                onChange={(e) => setDForm({ ...dForm, priceRange: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="주소 / 위치"
                value={dForm.address}
                onChange={(e) => setDForm({ ...dForm, address: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="대표 메뉴"
                value={dForm.recommendedMenu}
                onChange={(e) => setDForm({ ...dForm, recommendedMenu: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="영업시간"
                value={dForm.openingHours}
                onChange={(e) => setDForm({ ...dForm, openingHours: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-slate-200 rounded-lg cursor-pointer">
                <input
                  type="checkbox"
                  checked={dForm.reserved}
                  onChange={(e) => setDForm({ ...dForm, reserved: e.target.checked })}
                />
                예약 완료
              </label>
            </div>
            <div className="flex gap-2">
              <input
                placeholder="추천 사유 / 프라이빗 룸 여부 / 방문 후기"
                value={dForm.notes}
                onChange={(e) => setDForm({ ...dForm, notes: e.target.value })}
                className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="px-4 py-1.5 font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
              >
                {editingRestId ? '식당 수정' : '식당 추가'}
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredRestaurants.map((rest) => (
              <div key={rest.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-slate-900">{rest.name}</span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                        {RESTAURANT_TAG_LABELS[rest.tag]}
                      </span>
                      <button
                        onClick={() =>
                          void onChangeBundle({
                            ...bundle,
                            restaurants: bundle.restaurants.map((x) =>
                              x.id === rest.id ? { ...x, reserved: !x.reserved } : x
                            ),
                          })
                        }
                        className={`px-2 py-0.5 rounded-full font-semibold ${
                          rest.reserved ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {rest.reserved ? '예약완료' : '미예약'}
                      </button>
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {rest.cuisine} · {rest.priceRange} {rest.openingHours && `· ${rest.openingHours}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => startEditRestaurant(rest)}
                      className="p-1 text-slate-400 hover:text-blue-700"
                      title="식당 수정"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() =>
                        void onChangeBundle({
                          ...bundle,
                          restaurants: bundle.restaurants.filter((x) => x.id !== rest.id),
                        })
                      }
                      className="p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {rest.recommendedMenu && (
                  <div className="text-slate-700">
                    추천 메뉴: <strong>{rest.recommendedMenu}</strong>
                  </div>
                )}
                {rest.address && (
                  <div className="text-slate-600 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" />
                    {rest.address}
                  </div>
                )}
                {rest.notes && <p className="text-slate-500 bg-slate-50 p-2 rounded">{rest.notes}</p>}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center gap-0.5">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          onClick={() =>
                            void onChangeBundle({
                              ...bundle,
                              restaurants: bundle.restaurants.map((x) =>
                                x.id === rest.id ? { ...x, rating: star } : x
                              ),
                            })
                          }
                          title={`${star}점`}
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${
                              star <= rest.rating ? 'fill-amber-400 text-amber-500' : 'text-slate-300'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <a
                      href={buildGoogleMapSearchUrl(`${rest.name} ${rest.address}`)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-700 hover:underline inline-flex items-center gap-0.5"
                    >
                      구글맵 <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href={buildNaverMapSearchUrl(rest.name)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-slate-600 hover:underline"
                    >
                      네이버
                    </a>
                  </div>
                  <button
                    onClick={() => void handleAddRestaurantToSchedule(rest.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-semibold hover:bg-emerald-100"
                  >
                    <CalendarPlus className="w-3.5 h-3.5" />
                    일정에 추가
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
