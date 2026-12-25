import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  CloudUpload,
  FileAudio,
  FileCheck2,
  FileText,
  FolderOpen,
  Globe,
  Mail,
  Pin,
  Plane,
  Receipt,
} from 'lucide-react';
import {
  AllowancePolicy,
  MemberDirectoryEntry,
  REGION_GRADE_LABELS,
  ScheduleItem,
  TRIP_STATUS_LABELS,
  TripBundle,
  TripStatus,
} from '../../types/trip';
import { isSupabaseConfigured } from '../../services/storage/supabaseClient';
import { pushFullTripToSupabase } from '../../services/storage/supabaseSync';
import { calcTripDaysNights, uid } from '../../utils/format';
import { resolveCountryGuide } from '../../utils/countryGuide';
import { evaluateTripChecklists } from '../../utils/tripChecklist';
import { JumpTarget, evaluateTripCompleteness } from '../../utils/tripCompleteness';
import { DestinationWeather, describeWeatherCode, fetchFreeDestinationWeather } from '../../utils/weatherAndGeo';
import { CountryFlag } from '../common/CountryFlag';
import { PreTripTab } from './PreTripTab';
import { HotelReservationTab } from './HotelReservationTab';
import { ScheduleAndMobilityTab } from './ScheduleAndMobilityTab';
import { MeetingMinutesTab } from './MeetingMinutesTab';
import { ExpenseSubTab, ExpensesAndAllowanceTab } from './ExpensesAndAllowanceTab';
import { TripReportTab } from './TripReportTab';
import { RelatedDocsTab } from './RelatedDocsTab';
import { EmailInboxImportModal } from './EmailInboxImportModal';
import { TripChecklistTab } from './TripChecklistTab';

interface Props {
  bundle: TripBundle;
  policies: AllowancePolicy[];
  directory: MemberDirectoryEntry[];
  onBack?: () => void;
  onChangeBundle: (next: TripBundle) => Promise<void>;
  onSaveToDirectory: (entry: MemberDirectoryEntry) => Promise<void>;
  onDeleteTripCompletely: (tripId: string) => Promise<void>;
  onRefreshGlobal: () => Promise<void>;
  onPreviewFile: (fileId: string) => void;
}

type MainTabId =
  | 'checklist'
  | 'expenses'
  | 'schedule'
  | 'flights'
  | 'hotels'
  | 'application'
  | 'report'
  | 'docs';
type ReportSubId = 'report' | 'meetings';

export const TripDetailView: React.FC<Props> = ({
  bundle,
  policies,
  directory,
  onBack,
  onChangeBundle,
  onSaveToDirectory,
  onDeleteTripCompletely,
  onRefreshGlobal,
  onPreviewFile,
}) => {
  const [tab, setTab] = useState<MainTabId>('checklist');
  const [preTripSub, setPreTripSub] = useState<'members' | 'application' | 'passports' | 'flights' | 'entry' | undefined>(undefined);
  const [reportSub, setReportSub] = useState<ReportSubId>('report');
  const [expenseSub, setExpenseSub] = useState<ExpenseSubTab | undefined>(undefined);
  const [openExpenseFormSignal, setOpenExpenseFormSignal] = useState(0);
  const [scheduleInitialSub, setScheduleInitialSub] = useState<'guide' | 'timeline' | 'routes' | 'restaurants'>('guide');
  const [focusedMinuteId, setFocusedMinuteId] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState('');
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [showMobileMissing, setShowMobileMissing] = useState(false);
  const [showPinGuide, setShowPinGuide] = useState(false);
  const [pinCopied, setPinCopied] = useState(false);
  const [headerWeather, setHeaderWeather] = useState<DestinationWeather | null>(null);

  const handlePinTripShortcut = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('trip', bundle.trip.id);
    window.history.replaceState({}, '', url.toString());
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url.toString()).catch(() => undefined);
      setPinCopied(true);
      setTimeout(() => setPinCopied(false), 3000);
    }
    setShowPinGuide((v) => !v);
  };

  const guide = resolveCountryGuide(bundle.trip.destinationCountry, bundle.trip.destinationCity);
  const completeness = evaluateTripCompleteness(bundle);
  const checklistEval = evaluateTripChecklists(bundle);
  const settleableExpenseCount = bundle.expenses.filter((e) => e.settlementType !== 'company_direct').length;

  const handleJumpMissing = (target: JumpTarget) => {
    if (target.mainTab === 'report' && target.reportSub === 'expenses') {
      setTab('expenses');
      if (target.expenseSub) setExpenseSub(target.expenseSub);
      return;
    }
    setTab(target.mainTab as MainTabId);
    if (target.preTripSub) setPreTripSub(target.preTripSub);
    if (target.scheduleSub) setScheduleInitialSub(target.scheduleSub);
    if (target.reportSub === 'report' || target.reportSub === 'meetings') setReportSub(target.reportSub);
    if (target.expenseSub) setExpenseSub(target.expenseSub);
  };

  useEffect(() => {
    let active = true;
    void fetchFreeDestinationWeather(bundle.trip.destinationCountry, bundle.trip.destinationCity).then((w) => {
      if (active) setHeaderWeather(w);
    });
    return () => {
      active = false;
    };
  }, [bundle.trip.id, bundle.trip.destinationCountry, bundle.trip.destinationCity]);

  const { days, nights } = calcTripDaysNights(bundle.trip.startDate, bundle.trip.endDate);

  const handleOpenMeetingForSchedule = async (sched: ScheduleItem) => {
    const existing = bundle.meetingMinutes.find((m) => m.scheduleId === sched.id);
    if (existing) {
      setFocusedMinuteId(existing.id);
      setTab('report');
      setReportSub('meetings');
      return;
    }
    const nm = {
      id: uid(),
      tripId: bundle.trip.id,
      scheduleId: sched.id,
      title: sched.title,
      date: sched.date,
      startTime: sched.startTime,
      location: sched.location,
      internalAttendeeIds: sched.participantIds.length ? sched.participantIds : bundle.members.map((m) => m.id),
      externalAttendees: '',
      agenda: sched.notes || '',
      discussion: '',
      decisions: '',
      actionItems: [],
      transcript: '',
      audioBookmarks: [],
      attachments: [],
      updatedAt: new Date().toISOString(),
    };
    await onChangeBundle({
      ...bundle,
      meetingMinutes: [...bundle.meetingMinutes, nm],
    });
    setFocusedMinuteId(nm.id);
    setTab('report');
    setReportSub('meetings');
  };

  const handleCloudSync = async () => {
    setSyncMsg('Supabase 전체 데이터 및 첨부파일 동기화 중...');
    const res = await pushFullTripToSupabase(bundle);
    setSyncMsg(res.message);
    setTimeout(() => setSyncMsg(''), 5000);
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* 상단 출장 헤더 & 핵심 탭 (모바일 컴팩트 / 데스크톱 전체 표시) */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 sm:p-4 space-y-2.5 sm:space-y-3 no-print shadow-xs">
        {/* 모바일 컴팩트 요약 스트립 (제목·뒤로가기는 App 상단 앱바에 표시) */}
        <div className="sm:hidden space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
              <span className="font-semibold text-slate-800">
                {bundle.trip.startDate.slice(5)}~{bundle.trip.endDate.slice(5)} ({nights}박{days}일)
              </span>
              <span>· {bundle.members.length}명</span>
              <span>· {guide.currencyCode}</span>
              {headerWeather && (
                <button
                  type="button"
                  onClick={() => {
                    setScheduleInitialSub('guide');
                    setTab('schedule');
                  }}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200 font-semibold"
                >
                  {describeWeatherCode(headerWeather.weatherCode).emoji} {headerWeather.currentTemp}°C
                </button>
              )}
            </div>
            <select
              value={bundle.trip.status}
              onChange={(e) =>
                void onChangeBundle({
                  ...bundle,
                  trip: { ...bundle.trip, status: e.target.value as TripStatus },
                })
              }
              className="text-[11px] font-bold px-2 py-1 rounded-lg border border-slate-300 bg-slate-50 shrink-0"
            >
              {(Object.keys(TRIP_STATUS_LABELS) as TripStatus[]).map((st) => (
                <option key={st} value={st}>
                  {TRIP_STATUS_LABELS[st]}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setShowEmailModal(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-red-50 text-red-700 border border-red-200 whitespace-nowrap shrink-0"
            >
              <Mail className="w-3 h-3" /> Gmail
            </button>
            <button
              type="button"
              onClick={handlePinTripShortcut}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 whitespace-nowrap shrink-0"
            >
              <Pin className="w-3 h-3" /> 바로가기
            </button>
            {isSupabaseConfigured() && (
              <button
                type="button"
                onClick={() => void handleCloudSync()}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap shrink-0"
              >
                <CloudUpload className="w-3 h-3" /> 저장
              </button>
            )}
            {completeness.missing.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowMobileMissing((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-amber-50 text-amber-900 border border-amber-200 whitespace-nowrap shrink-0 ml-auto"
              >
                <AlertCircle className="w-3 h-3 text-amber-700" />
                미입력 {completeness.missing.length}건
                {showMobileMissing ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-emerald-50 text-emerald-800 whitespace-nowrap shrink-0 ml-auto">
                <CheckCircle2 className="w-3 h-3" /> 등록 100%
              </span>
            )}
          </div>

          {showPinGuide && (
            <div className="rounded-lg px-2.5 py-2 bg-indigo-50 border border-indigo-200 text-[11px] text-indigo-950 space-y-1">
              <div className="flex items-center justify-between gap-2 font-bold">
                <span className="inline-flex items-center gap-1">
                  <Pin className="w-3 h-3 text-indigo-700" />
                  이 출장 전용 바로가기 준비됨 {pinCopied && <span className="text-emerald-700">(복사됨)</span>}
                </span>
                <button
                  type="button"
                  onClick={() => setShowPinGuide(false)}
                  className="text-indigo-700 hover:underline"
                >
                  닫기
                </button>
              </div>
              <div className="text-indigo-900 leading-relaxed">
                <strong>Android</strong>: ⋮ → 홈 화면에 추가 · <strong>iOS</strong>: 공유 → 홈 화면에 추가<br />
                아이콘을 누르면 목록 없이 <strong>이 출장으로 바로 열립니다.</strong>
              </div>
            </div>
          )}

          {showMobileMissing && completeness.missing.length > 0 && (
            <div className="rounded-lg px-2.5 py-2 bg-amber-50/80 border border-amber-200 flex flex-wrap gap-1.5 text-[11px]">
              {completeness.missing.map((m) => (
                <button
                  key={m.id}
                  onClick={() => {
                    setShowMobileMissing(false);
                    handleJumpMissing(m.target);
                  }}
                  className={`px-2 py-0.5 rounded-full font-semibold ${
                    m.severity === 'warning'
                      ? 'bg-rose-100 text-rose-800'
                      : 'bg-white border border-amber-300 text-amber-900'
                  }`}
                >
                  + {m.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 데스크톱/태블릿 풀 헤더 */}
        <div className="hidden sm:block space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {onBack && (
                <button
                  onClick={onBack}
                  className="lg:hidden inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 mr-1"
                >
                  <ArrowLeft className="w-4 h-4" /> 목록
                </button>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <CountryFlag country={bundle.trip.destinationCountry} city={bundle.trip.destinationCity} size="md" />
                  <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 truncate">{bundle.trip.title}</h1>
                </div>
                <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    {bundle.trip.destinationCountry} {bundle.trip.destinationCity} ({REGION_GRADE_LABELS[bundle.trip.regionGrade]})
                  </span>
                  <span>
                    {bundle.trip.startDate} ~ {bundle.trip.endDate} ({nights}박 {days}일)
                  </span>
                  <span>인원 {bundle.members.length}명</span>
                  <span>통화: {guide.currencySymbol} {guide.currencyCode}</span>
                  {headerWeather && (
                    <button
                      onClick={() => {
                        setScheduleInitialSub('guide');
                        setTab('schedule');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200 font-semibold hover:bg-sky-100"
                      title="출장지 지도·날씨·현지 문화 보기"
                    >
                      {describeWeatherCode(headerWeather.weatherCode).emoji} {headerWeather.locationLabel}{' '}
                      {headerWeather.currentTemp}°C · 지도/문화
                    </button>
                  )}
                  {!headerWeather && (
                    <button
                      onClick={() => {
                        setScheduleInitialSub('guide');
                        setTab('schedule');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold hover:bg-blue-100"
                    >
                      <Globe className="w-3 h-3" /> 지도·날씨·문화
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => setShowEmailModal(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-red-50 text-red-700 border border-red-200 hover:bg-red-100"
              >
                <Mail className="w-3.5 h-3.5" />
                Gmail 수집함
              </button>
              <button
                type="button"
                onClick={handlePinTripShortcut}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 hover:bg-indigo-100"
                title="이 출장만 바로 열리는 홈 화면 바로가기 주소 설정"
              >
                <Pin className="w-3.5 h-3.5" />
                홈 화면 바로가기
              </button>
              {isSupabaseConfigured() && (
                <button
                  onClick={() => void handleCloudSync()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  클라우드 저장
                </button>
              )}
              <select
                value={bundle.trip.status}
                onChange={(e) =>
                  void onChangeBundle({
                    ...bundle,
                    trip: { ...bundle.trip, status: e.target.value as TripStatus },
                  })
                }
                className="text-xs font-bold px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50"
              >
                {(Object.keys(TRIP_STATUS_LABELS) as TripStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {TRIP_STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {showPinGuide && (
            <div className="rounded-lg px-3 py-2.5 bg-indigo-50 border border-indigo-200 text-xs text-indigo-950 flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <Pin className="w-3.5 h-3.5 text-indigo-700" />
                  이 출장({bundle.trip.title}) 전용 홈 화면 바로가기 준비됨
                  {pinCopied && <span className="text-emerald-700 font-semibold">(주소 복사됨)</span>}
                </div>
                <div className="text-[11px] text-indigo-900 leading-relaxed">
                  • <strong>Android (Chrome)</strong>: 우측 상단 <strong>⋮</strong> → <strong>홈 화면에 추가</strong><br />
                  • <strong>iPhone (Safari)</strong>: 하단 <strong>공유</strong> → <strong>홈 화면에 추가</strong><br />
                  추가된 새 TripFlow 아이콘을 누르면 목록을 거치지 않고 <strong>이 출장으로 바로 열립니다.</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPinGuide(false)}
                className="text-[11px] font-bold text-indigo-700 hover:underline"
              >
                닫기
              </button>
            </div>
          )}

          {/* 부족한 등록정보 자동 안내 & 원클릭 채우기 바 */}
          <div
            className={`rounded-lg px-3 py-2 text-xs flex flex-wrap items-center gap-2 ${
              completeness.missing.length === 0
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                : 'bg-amber-50/80 border border-amber-200 text-amber-900'
            }`}
          >
            {completeness.missing.length === 0 ? (
              <span className="inline-flex items-center gap-1.5 font-bold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                필수 출장 정보가 모두 등록되었습니다! (100%)
              </span>
            ) : (
              <>
                <span className="inline-flex items-center gap-1 font-bold shrink-0">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-700" />
                  부족한 정보 채우기 ({completeness.completedCount}/{completeness.totalCount}):
                </span>
                {completeness.missing.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => handleJumpMissing(m.target)}
                    className={`px-2 py-0.5 rounded-full font-semibold transition ${
                      m.severity === 'warning'
                        ? 'bg-rose-100 text-rose-800 hover:bg-rose-200'
                        : 'bg-white border border-amber-300 text-amber-900 hover:bg-amber-100'
                    }`}
                  >
                    + {m.label}
                  </button>
                ))}
              </>
            )}
          </div>
        </div>

        {syncMsg && <div className="text-xs text-blue-700 font-medium">{syncMsg}</div>}

        {/* 핵심 탭 바: 모바일 1줄 가로 스크롤 / 데스크톱 줄바꿈 */}
        <div className="flex flex-nowrap sm:flex-wrap gap-1.5 pt-2 border-t border-slate-100 overflow-x-auto no-scrollbar -mx-1 px-1">
          {[
            {
              id: 'checklist',
              shortLabel: `체크 (${checklistEval.pre.completedCount + checklistEval.post.completedCount}/${checklistEval.pre.totalCount + checklistEval.post.totalCount})`,
              fullLabel: `체크리스트 (전 ${checklistEval.pre.completedCount}/${checklistEval.pre.totalCount} · 후 ${checklistEval.post.completedCount}/${checklistEval.post.totalCount})`,
              icon: ClipboardCheck,
            },
            {
              id: 'expenses',
              shortLabel: `경비·영수증 (${settleableExpenseCount})`,
              fullLabel: `경비·영수증·ERP (${settleableExpenseCount})`,
              icon: Receipt,
            },
            {
              id: 'schedule',
              shortLabel: `일정 (${bundle.schedules.length})`,
              fullLabel: `일정표 (${bundle.schedules.length})`,
              icon: Calendar,
            },
            {
              id: 'flights',
              shortLabel: `항공 (${bundle.flights.length})`,
              fullLabel: `항공권 (${bundle.flights.length})`,
              icon: Plane,
            },
            {
              id: 'hotels',
              shortLabel: `호텔 (${(bundle.hotels || []).length})`,
              fullLabel: `호텔확약서 (${(bundle.hotels || []).length})`,
              icon: Building2,
            },
            {
              id: 'application',
              shortLabel: '신청서',
              fullLabel: '출장신청서 (AD-022)',
              icon: FileText,
            },
            {
              id: 'report',
              shortLabel: '보고서·회의',
              fullLabel: '출장결과보고서 (AD-018)',
              icon: FileCheck2,
            },
            {
              id: 'docs',
              shortLabel: `자료 (${(bundle.relatedDocs || []).length + bundle.files.length})`,
              fullLabel: `관련자료 (${(bundle.relatedDocs || []).length + bundle.files.length})`,
              icon: FolderOpen,
            },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => {
                  setPreTripSub(undefined);
                  setExpenseSub(undefined);
                  setTab(t.id as MainTabId);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition ${
                  active
                    ? t.id === 'checklist'
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : t.id === 'expenses'
                        ? 'bg-indigo-700 text-white shadow-xs'
                        : 'bg-blue-700 text-white shadow-xs'
                    : t.id === 'checklist'
                      ? 'bg-emerald-50 text-emerald-900 hover:bg-emerald-100 border border-emerald-200'
                      : t.id === 'expenses'
                        ? 'bg-indigo-50 text-indigo-900 hover:bg-indigo-100 border border-indigo-200'
                        : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">{t.shortLabel}</span>
                <span className="hidden sm:inline">{t.fullLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 0. 출장 전·후 자동 연동 체크리스트 */}
      {tab === 'checklist' && (
        <TripChecklistTab
          bundle={bundle}
          onChangeBundle={onChangeBundle}
          onJump={handleJumpMissing}
        />
      )}

      {/* 1. 경비 정산 · 영수증 촬영 · 제수당 · ERP · A4 증빙 */}
      {tab === 'expenses' && (
        <ExpensesAndAllowanceTab
          bundle={bundle}
          policies={policies}
          forcedSub={expenseSub}
          openFormSignal={openExpenseFormSignal}
          onChangeBundle={onChangeBundle}
          onPreviewFile={onPreviewFile}
        />
      )}

      {/* 2. 출장신청서 (신청서 + 출장자/인원 + 출장 기본정보 수정) */}
      {tab === 'application' && (
        <PreTripTab
          bundle={bundle}
          policies={policies}
          directory={directory}
          section="application"
          forcedSub={preTripSub}
          onChangeBundle={onChangeBundle}
          onSaveToDirectory={onSaveToDirectory}
          onPreviewFile={onPreviewFile}
        />
      )}

      {/* 3. 항공권 (항공권 + 여권 + 입출국 유의사항) */}
      {tab === 'flights' && (
        <PreTripTab
          bundle={bundle}
          policies={policies}
          directory={directory}
          section="flights"
          forcedSub={preTripSub}
          onChangeBundle={onChangeBundle}
          onSaveToDirectory={onSaveToDirectory}
          onPreviewFile={onPreviewFile}
        />
      )}

      {/* 4. 호텔예약확약서 */}
      {tab === 'hotels' && (
        <HotelReservationTab
          bundle={bundle}
          onChangeBundle={onChangeBundle}
          onPreviewFile={onPreviewFile}
        />
      )}

      {/* 5. 일정표 (지도·날씨·현지정보 + 시간대별 일정 + 이동경로/수단 + 추천 식당) */}
      {tab === 'schedule' && (
        <ScheduleAndMobilityTab
          bundle={bundle}
          initialSub={scheduleInitialSub}
          onChangeBundle={onChangeBundle}
          onOpenMeetingForSchedule={(s) => void handleOpenMeetingForSchedule(s)}
          onPreviewFile={onPreviewFile}
        />
      )}

      {/* 6. 출장결과보고서 + 회의별 회의록 */}
      {tab === 'report' && (
        <div className="space-y-3 sm:space-y-4">
          <div className="flex flex-nowrap sm:flex-wrap gap-2 overflow-x-auto no-scrollbar no-print">
            <button
              onClick={() => setReportSub('report')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
                reportSub === 'report'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <FileCheck2 className="w-3.5 h-3.5" />
              출장결과보고서 (AD-018)
            </button>
            <button
              onClick={() => setReportSub('meetings')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
                reportSub === 'meetings'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <FileAudio className="w-3.5 h-3.5" />
              회의별 회의록·음성 ({bundle.meetingMinutes.length})
            </button>
            <button
              onClick={() => setTab('expenses')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 bg-indigo-50 border border-indigo-200 text-indigo-800 hover:bg-indigo-100"
            >
              <Receipt className="w-3.5 h-3.5" />
              경비·영수증 바로가기 →
            </button>
          </div>

          {reportSub === 'report' && (
            <TripReportTab
              bundle={bundle}
              onChangeBundle={onChangeBundle}
              onGoMembers={() => {
                setPreTripSub('members');
                setTab('application');
              }}
            />
          )}
          {reportSub === 'meetings' && (
            <MeetingMinutesTab
              bundle={bundle}
              initialMinuteId={focusedMinuteId}
              onChangeBundle={onChangeBundle}
              onPreviewFile={onPreviewFile}
            />
          )}
        </div>
      )}

      {/* 7. 관련자료 (초청장/발표자료 + 전체 첨부파일 통합함 + Gmail + PC 백업/클라우드 정리) */}
      {tab === 'docs' && (
        <RelatedDocsTab
          bundle={bundle}
          onChangeBundle={onChangeBundle}
          onDeleteTripCompletely={onDeleteTripCompletely}
          onRefreshGlobal={onRefreshGlobal}
          onPreviewFile={onPreviewFile}
          onOpenEmailModal={() => setShowEmailModal(true)}
        />
      )}

      {/* 모바일 전용 플로팅 원탭 영수증 촬영·등록 버튼 */}
      {tab !== 'expenses' && (
        <button
          type="button"
          onClick={() => {
            setExpenseSub('all');
            setTab('expenses');
            setOpenExpenseFormSignal((n) => n + 1);
          }}
          className="sm:hidden fixed bottom-[4.4rem] right-3 z-30 inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-indigo-700 text-white text-xs font-extrabold shadow-lg shadow-indigo-900/25 active:scale-95 transition no-print"
        >
          <Camera className="w-4 h-4" />
          영수증 등록
        </button>
      )}

      {showEmailModal && (
        <EmailInboxImportModal
          bundle={bundle}
          onClose={() => setShowEmailModal(false)}
          onChangeBundle={onChangeBundle}
        />
      )}
    </div>
  );
};
