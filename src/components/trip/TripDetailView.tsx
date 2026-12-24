import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  CloudUpload,
  FileAudio,
  FileCheck2,
  FileText,
  FolderOpen,
  Globe,
  Mail,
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

type MainTabId = 'checklist' | 'application' | 'flights' | 'hotels' | 'schedule' | 'report' | 'docs';
type ReportSubId = 'report' | 'meetings' | 'expenses';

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
  const [scheduleInitialSub, setScheduleInitialSub] = useState<'guide' | 'timeline' | 'routes' | 'restaurants'>('guide');
  const [focusedMinuteId, setFocusedMinuteId] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState('');
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [headerWeather, setHeaderWeather] = useState<DestinationWeather | null>(null);

  const guide = resolveCountryGuide(bundle.trip.destinationCountry, bundle.trip.destinationCity);
  const completeness = evaluateTripCompleteness(bundle);
  const checklistEval = evaluateTripChecklists(bundle);

  const handleJumpMissing = (target: JumpTarget) => {
    setTab(target.mainTab);
    if (target.preTripSub) setPreTripSub(target.preTripSub);
    if (target.scheduleSub) setScheduleInitialSub(target.scheduleSub);
    if (target.reportSub) setReportSub(target.reportSub);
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
    <div className="space-y-4">
      {/* 상단 출장 헤더 & 6개 핵심 탭 */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 no-print shadow-xs">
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

        {syncMsg && <div className="text-xs text-blue-700 font-medium">{syncMsg}</div>}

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

        {/* 핵심 탭 바 (출장 전·후 체크리스트 최우선 배치) */}
        <div className="flex flex-wrap gap-1.5 pt-2.5 border-t border-slate-100">
          {[
            {
              id: 'checklist',
              label: `체크리스트 (전 ${checklistEval.pre.completedCount}/${checklistEval.pre.totalCount} · 후 ${checklistEval.post.completedCount}/${checklistEval.post.totalCount})`,
              icon: ClipboardCheck,
            },
            { id: 'application', label: '출장신청서 (AD-022)', icon: FileText },
            { id: 'flights', label: `항공권 (${bundle.flights.length})`, icon: Plane },
            { id: 'hotels', label: `호텔예약확약서 (${(bundle.hotels || []).length})`, icon: Building2 },
            { id: 'schedule', label: `일정표 (${bundle.schedules.length})`, icon: Calendar },
            { id: 'report', label: '출장결과보고서 (AD-018)', icon: FileCheck2 },
            { id: 'docs', label: `관련자료 (${(bundle.relatedDocs || []).length + bundle.files.length})`, icon: FolderOpen },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => {
                  setPreTripSub(undefined);
                  setExpenseSub(undefined);
                  setTab(t.id as MainTabId);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition ${
                  tab === t.id
                    ? t.id === 'checklist'
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : 'bg-blue-700 text-white shadow-xs'
                    : t.id === 'checklist'
                      ? 'bg-emerald-50 text-emerald-900 hover:bg-emerald-100 border border-emerald-200'
                      : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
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

      {/* 1. 출장신청서 (신청서 + 출장자/인원 + 출장 기본정보 수정) */}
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

      {/* 2. 항공권 (항공권 + 여권 + 입출국 유의사항) */}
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

      {/* 3. 호텔예약확약서 */}
      {tab === 'hotels' && (
        <HotelReservationTab
          bundle={bundle}
          onChangeBundle={onChangeBundle}
          onPreviewFile={onPreviewFile}
        />
      )}

      {/* 4. 일정표 (지도·날씨·현지정보 + 시간대별 일정 + 이동경로/수단 + 추천 식당) */}
      {tab === 'schedule' && (
        <ScheduleAndMobilityTab
          bundle={bundle}
          initialSub={scheduleInitialSub}
          onChangeBundle={onChangeBundle}
          onOpenMeetingForSchedule={(s) => void handleOpenMeetingForSchedule(s)}
          onPreviewFile={onPreviewFile}
        />
      )}

      {/* 5. 출장결과보고서 (결과보고서 + 회의별 회의록 + 경비 정산·제수당·증빙 A4 출력) */}
      {tab === 'report' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 no-print">
            <button
              onClick={() => setReportSub('report')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                reportSub === 'report'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <FileCheck2 className="w-3.5 h-3.5" />
              출장결과보고서
            </button>
            <button
              onClick={() => setReportSub('meetings')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                reportSub === 'meetings'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <FileAudio className="w-3.5 h-3.5" />
              회의별 회의록·음성 ({bundle.meetingMinutes.length})
            </button>
            <button
              onClick={() => setReportSub('expenses')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                reportSub === 'expenses'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              경비 정산·제수당·ERP·영수증 ({bundle.expenses.length})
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
          {reportSub === 'expenses' && (
            <ExpensesAndAllowanceTab
              bundle={bundle}
              policies={policies}
              forcedSub={expenseSub}
              onChangeBundle={onChangeBundle}
              onPreviewFile={onPreviewFile}
            />
          )}
        </div>
      )}

      {/* 6. 관련자료 (초청장/발표자료 + 전체 첨부파일 통합함 + Gmail + PC 백업/클라우드 정리) */}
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
