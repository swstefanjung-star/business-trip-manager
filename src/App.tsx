import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, ArrowLeft, Briefcase, Calendar, Cloud, LayoutDashboard, Mail, RefreshCw, Settings, X } from 'lucide-react';
import {
  AllowancePolicy,
  ArchivedTripRecord,
  MemberDirectoryEntry,
  RegionGrade,
  StorageUsageStats,
  TripBundle,
} from './types/trip';
import {
  computeStorageUsage,
  deleteAllowancePolicy,
  deleteArchivedTrip,
  deleteMemberDirectoryEntry,
  deleteTripBundle,
  getMeta,
  listAllowancePolicies,
  listArchivedTrips,
  listMemberDirectory,
  listTripBundles,
  saveAllowancePolicy,
  saveMemberDirectoryEntry,
  saveTripBundle,
  setMeta,
} from './services/storage/localDb';
import { getSupabaseClient, isSupabaseConfigured } from './services/storage/supabaseClient';
import {
  deleteDirectoryFromSupabase,
  deletePolicyFromSupabase,
  pullAllFromSupabase,
  purgeTripFromSupabase,
  pushFullTripToSupabase,
  syncDirectoryToSupabase,
  syncPolicyToSupabase,
} from './services/storage/supabaseSync';
import { triggerGmailSyncNow } from './services/gmail/gmailSyncService';
import { DEFAULT_ALLOWANCE_POLICIES, buildAutoAllowanceForMember } from './utils/allowanceCalc';
import { isElectronDesktop } from './utils/archivePackage';
import { uid } from './utils/format';
import { CountryFlag } from './components/common/CountryFlag';
import { TripSidebarList } from './components/dashboard/TripSidebarList';
import { TripCalendarView } from './components/dashboard/TripCalendarView';
import { QuickIntakeModal } from './components/dashboard/QuickIntakeModal';
import { TripDetailView } from './components/trip/TripDetailView';
import { PoliciesAndDirectoryView } from './components/settings/PoliciesAndDirectoryView';
import { PcArchiveVaultView } from './components/archive/PcArchiveVaultView';
import { CloudSettingsView } from './components/settings/CloudSettingsView';
import { FilePreviewModal } from './components/common/FilePreviewModal';

type NavView = 'trips' | 'calendar' | 'policies' | 'archive' | 'cloud';

const DEMO_DIR_IDS = new Set(['dir-1', 'dir-2', 'dir-3']);
const DEMO_DIR_NAMES = new Set(['김민수', '이지연', '박준호']);
const LEGACY_POLICY_PREFIXES = ['pol-exec-', 'pol-mgr-', 'pol-lead-', 'pol-staff-', 'pol-jr-'];

export function App() {
  const [nav, setNav] = useState<NavView>('trips');
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [mobileShowDetail, setMobileShowDetail] = useState(false);
  const [showQuickIntake, setShowQuickIntake] = useState(false);
  const [bundles, setBundles] = useState<TripBundle[]>([]);
  const [policies, setPolicies] = useState<AllowancePolicy[]>([]);
  const [directory, setDirectory] = useState<MemberDirectoryEntry[]>([]);
  const [archives, setArchives] = useState<ArchivedTripRecord[]>([]);
  const [usage, setUsage] = useState<StorageUsageStats>({
    dbBytes: 0,
    dbLimitBytes: 500 * 1024 * 1024,
    storageBytes: 0,
    storageLimitBytes: 1024 * 1024 * 1024,
    fileCount: 0,
    tripCount: 0,
  });
  const [previewFileId, setPreviewFileId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [reloadingApp, setReloadingApp] = useState(false);
  const [signedInEmail, setSignedInEmail] = useState('');
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [syncLabel, setSyncLabel] = useState('클라우드·Gmail 동기화 중...');
  const [gmailNotice, setGmailNotice] = useState('');
  const initialPullDoneRef = useRef(false);
  const lastSyncTimeRef = useRef(0);
  const lastGmailCheckRef = useRef(0);
  const syncInFlightRef = useRef(false);

  const handleRefreshApp = async () => {
    setReloadingApp(true);
    try {
      if (isElectronDesktop() && window.electronArchive?.reloadLatestApp) {
        await window.electronArchive.reloadLatestApp();
      } else {
        const base = window.location.href.split('?')[0];
        window.location.replace(`${base}?v=${Date.now()}`);
      }
    } finally {
      setTimeout(() => setReloadingApp(false), 1500);
    }
  };

  const loadAll = useCallback(async () => {
    const [demoCleaned, qhseiMigrated] = await Promise.all([
      getMeta<boolean>('demo_cleaned_v2'),
      getMeta<boolean>('qhsei030_r6_v1'),
    ]);
    const [existingTrips, existingPolicies, existingDir, existingArchives] = await Promise.all([
      listTripBundles(),
      listAllowancePolicies(),
      listMemberDirectory(),
      listArchivedTrips(),
    ]);

    let finalTrips = existingTrips;
    let finalPolicies = existingPolicies;
    let finalDir = existingDir;

    // 기존에 자동 생성됐던 도쿄 샘플 출장 및 가상 주소록 1회 자동 삭제
    if (!demoCleaned) {
      let changed = false;
      for (const b of existingTrips) {
        if (
          b.trip.id === 'demo-trip-tokyo-2026' ||
          b.trip.id.startsWith('demo-trip-') ||
          b.trip.title.includes('도쿄 파트너사 기술 협의 및 신규 계약 출장')
        ) {
          await deleteTripBundle(b.trip.id);
          changed = true;
        }
      }
      for (const d of existingDir) {
        if (DEMO_DIR_IDS.has(d.id) && DEMO_DIR_NAMES.has(d.nameKr)) {
          await deleteMemberDirectoryEntry(d.id);
          changed = true;
        }
      }
      await setMeta('demo_cleaned_v2', true);
      if (changed) {
        finalTrips = await listTripBundles();
        finalDir = await listMemberDirectory();
      }
    }

    // 기존 샘플 제수당 기준표 → 하이에어코리아 QHSEI-030(R6) 공식 기준표로 1회 업그레이드
    if (!qhseiMigrated) {
      let polChanged = false;
      for (const p of existingPolicies) {
        if (LEGACY_POLICY_PREFIXES.some((prefix) => p.id.startsWith(prefix))) {
          await deleteAllowancePolicy(p.id);
          polChanged = true;
        }
      }
      const existingIds = new Set(existingPolicies.map((p) => p.id));
      for (const defPol of DEFAULT_ALLOWANCE_POLICIES) {
        if (!existingIds.has(defPol.id)) {
          await saveAllowancePolicy(defPol);
          polChanged = true;
        }
      }
      await setMeta('qhsei030_r6_v1', true);
      if (polChanged) {
        finalPolicies = await listAllowancePolicies();
      }
    }

    const stats = await computeStorageUsage();
    setBundles(finalTrips);
    setPolicies(finalPolicies);
    setDirectory(finalDir);
    setArchives(existingArchives);
    setUsage(stats);
    setSelectedTripId((prev) => {
      const urlTripId = new URLSearchParams(window.location.search).get('trip');
      if (urlTripId && finalTrips.some((b) => b.trip.id === urlTripId)) {
        setMobileShowDetail(true);
        return urlTripId;
      }
      if (prev && finalTrips.some((b) => b.trip.id === prev)) return prev;
      return finalTrips[0]?.trip.id || null;
    });
    setReady(true);
  }, []);

  const syncPullIfSignedIn = useCallback(
    async (opts?: { force?: boolean; showNoChangeNotice?: boolean }) => {
      if (syncInFlightRef.current) return;
      const client = getSupabaseClient();
      if (!client) return;
      const { data } = await client.auth.getUser();
      const userEmail = data.user?.email || '';
      setSignedInEmail(userEmail);
      if (!userEmail) return;

      const now = Date.now();
      const minGapMs = opts?.force ? 2000 : 45_000;
      if (now - lastSyncTimeRef.current < minGapMs) return;

      syncInFlightRef.current = true;
      lastSyncTimeRef.current = now;
      setCloudSyncing(true);
      setSyncLabel('Gmail 새 출장 메일 확인 및 클라우드 동기화 중...');

      try {
        // 1) Gmail 실시간 브릿지 동기화 (연결된 경우에만 실행, 미연결 시 즉시 통과)
        const shouldCheckGmail = opts?.force || now - lastGmailCheckRef.current >= 55_000;
        let gmailImported = 0;
        let gmailSummaries: string[] = [];
        let gmailConfigured = false;
        let gmailErrMsg = '';

        if (shouldCheckGmail) {
          lastGmailCheckRef.current = now;
          try {
            const gRes = await triggerGmailSyncNow();
            gmailConfigured = Boolean(gRes.configured);
            gmailImported = gRes.importedCount || 0;
            gmailSummaries = gRes.summaries || [];
          } catch (gErr) {
            gmailErrMsg = gErr instanceof Error ? gErr.message : String(gErr);
          }
        }

        // 2) Supabase 클라우드 최신 출장·항공권·호텔·영수증 내려받기
        setSyncLabel('클라우드에서 최신 출장 데이터를 불러오는 중...');
        const res = await pullAllFromSupabase();
        if (res.ok) {
          await loadAll();
        }

        if (gmailImported > 0) {
          setGmailNotice(
            `✉️ Gmail 자동 동기화 완료: 새 출장 메일 ${gmailImported}건 반영 (${gmailSummaries.join(', ').slice(0, 80)})`
          );
        } else if (opts?.showNoChangeNotice) {
          if (gmailErrMsg) {
            setGmailNotice(`⚠️ Gmail 확인 오류: ${gmailErrMsg}`);
          } else if (gmailConfigured) {
            setGmailNotice('✅ Gmail · 클라우드 최신 동기화 완료 (새 출장 메일 없음)');
          } else {
            setGmailNotice('✅ 클라우드 최신 동기화 완료 (Gmail 즉시 연동은 [연동] 탭에서 1회 설정)');
          }
          setTimeout(() => setGmailNotice(''), 5000);
        }
      } finally {
        setCloudSyncing(false);
        syncInFlightRef.current = false;
      }
    },
    [loadAll]
  );

  // 앱을 켤 때 + 로그인 완료 시 즉시 Gmail & 클라우드 동기화
  useEffect(() => {
    void (async () => {
      await loadAll();
      if (!initialPullDoneRef.current) {
        initialPullDoneRef.current = true;
        await syncPullIfSignedIn({ force: true });
      }
    })();

    const client = getSupabaseClient();
    if (!client) return;
    const { data: sub } = client.auth.onAuthStateChange((event, session) => {
      const email = session?.user?.email || '';
      setSignedInEmail(email);
      if (event === 'SIGNED_IN' && email) {
        if (window.location.search.includes('code=') || window.location.hash.includes('access_token=')) {
          window.history.replaceState({}, document.title, `${window.location.origin}${window.location.pathname}`);
        }
        void syncPullIfSignedIn({ force: true });
      }
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, [loadAll, syncPullIfSignedIn]);

  // 앱이 켜져 있는 동안(3분 주기) + 다른 앱/화면에서 돌아올 때(visibilitychange/online) 자동 Gmail 동기화
  useEffect(() => {
    if (!signedInEmail) return;

    const handleVisibleOrOnline = () => {
      if (document.visibilityState === 'visible') {
        void syncPullIfSignedIn();
      }
    };

    document.addEventListener('visibilitychange', handleVisibleOrOnline);
    window.addEventListener('online', handleVisibleOrOnline);

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncPullIfSignedIn();
      }
    }, 3 * 60 * 1000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibleOrOnline);
      window.removeEventListener('online', handleVisibleOrOnline);
      window.clearInterval(timer);
    };
  }, [signedInEmail, syncPullIfSignedIn]);

  const syncBundleInBackground = (bundle: TripBundle) => {
    if (!signedInEmail) return;
    void pushFullTripToSupabase(bundle);
  };

  const handleCreateTrip = async (payload: {
    title: string;
    purpose: string;
    destinationCountry: string;
    destinationCity: string;
    regionGrade: RegionGrade;
    organization: string;
    startDate: string;
    endDate: string;
    defaultCurrency: string;
    defaultExchangeRate: number;
  }) => {
    const id = uid();
    const now = new Date().toISOString();
    const bundle: TripBundle = {
      trip: {
        id,
        ...payload,
        status: 'preparing',
        advancePaymentKrw: 0,
        corpSubmitted: false,
        personalSubmitted: false,
        paymentCompleted: false,
        paymentDate: '',
        paymentAmountKrw: 0,
        archivedAt: '',
        archiveChecksum: '',
        cloudStorageCleaned: false,
        notes: '',
        createdAt: now,
        updatedAt: now,
      },
      members: [],
      application: {
        tripId: id,
        documentNo: `BT-${payload.startDate.replace(/-/g, '')}-01`,
        purposeDetail: payload.purpose,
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
        tripId: id,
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
    await saveTripBundle(bundle);
    syncBundleInBackground(bundle);
    await loadAll();
    setSelectedTripId(id);
    setMobileShowDetail(true);
    setNav('trips');
  };

  const handleChangeBundle = async (next: TripBundle) => {
    await saveTripBundle(next);
    setBundles((prev) => prev.map((b) => (b.trip.id === next.trip.id ? next : b)));
    setUsage(await computeStorageUsage());
    syncBundleInBackground(next);
  };

  const handleDeleteTrip = async (tripId: string) => {
    await deleteTripBundle(tripId);
    if (signedInEmail) {
      void purgeTripFromSupabase(tripId, 'full');
    }
    await loadAll();
  };

  const handleCreateQuickBundle = async (bundle: TripBundle) => {
    await saveTripBundle(bundle);
    syncBundleInBackground(bundle);
    await loadAll();
    setSelectedTripId(bundle.trip.id);
    setMobileShowDetail(true);
    setNav('trips');
  };

  const activeBundle = selectedTripId ? bundles.find((b) => b.trip.id === selectedTripId) || null : null;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* 상단 글로벌 네비게이션: 모바일 1줄 슬림 앱바 / 데스크톱 전체 메뉴 */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 no-print">
        {/* 모바일 전용 슬림 1줄 헤더 */}
        <div className="sm:hidden h-12 px-3 flex items-center justify-between gap-2">
          {nav === 'trips' && mobileShowDetail && activeBundle ? (
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <button
                onClick={() => setMobileShowDetail(false)}
                className="inline-flex items-center gap-0.5 px-1.5 py-1 -ml-1 rounded-lg text-xs font-bold text-slate-700 active:bg-slate-100 shrink-0"
                aria-label="출장 목록으로 돌아가기"
              >
                <ArrowLeft className="w-4 h-4" />
                목록
              </button>
              <CountryFlag
                country={activeBundle.trip.destinationCountry}
                city={activeBundle.trip.destinationCity}
                size="sm"
              />
              <span className="text-sm font-extrabold text-slate-900 truncate">{activeBundle.trip.title}</span>
            </div>
          ) : (
            <button
              onClick={() => {
                setNav('trips');
                setMobileShowDetail(false);
              }}
              className="flex items-center gap-2 font-extrabold text-slate-900 tracking-tight min-w-0"
            >
              <div className="w-7 h-7 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
                <Briefcase className="w-3.5 h-3.5" />
              </div>
              <span className="text-sm">TripFlow</span>
              {isSupabaseConfigured() && (
                <span
                  className={`w-2 h-2 rounded-full ${signedInEmail ? 'bg-emerald-500' : 'bg-amber-500'}`}
                  title={signedInEmail ? `${signedInEmail} 연결됨` : '클라우드 로그인 필요'}
                />
              )}
            </button>
          )}

          <div className="flex items-center gap-1.5 shrink-0">
            {isSupabaseConfigured() && !signedInEmail && nav !== 'cloud' && (
              <button
                onClick={() => setNav('cloud')}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 active:bg-amber-100"
              >
                로그인
              </button>
            )}
            {signedInEmail && (
              <button
                onClick={() => void syncPullIfSignedIn({ force: true, showNoChangeNotice: true })}
                disabled={cloudSyncing}
                className="inline-flex items-center gap-1 px-2 h-8 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-[11px] font-bold active:bg-emerald-100 disabled:opacity-60"
                title="Gmail 새 메일 및 클라우드 즉시 동기화"
                aria-label="Gmail 동기화"
              >
                <Mail className={`w-3.5 h-3.5 ${cloudSyncing ? 'animate-pulse' : ''}`} />
                <span>동기화</span>
              </button>
            )}
            <button
              onClick={() => void handleRefreshApp()}
              disabled={reloadingApp}
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 active:bg-blue-100"
              title="최신 버전으로 새로고침"
              aria-label="새로고침"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reloadingApp ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* 데스크톱/태블릿 상단 네비게이션 */}
        <div className="hidden sm:flex max-w-[1440px] mx-auto px-4 h-14 items-center justify-between gap-4">
          <button
            onClick={() => {
              setNav('trips');
              setMobileShowDetail(false);
            }}
            className="flex items-center gap-2 font-extrabold text-slate-900 tracking-tight shrink-0"
          >
            <div className="w-8 h-8 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
              <Briefcase className="w-4 h-4" />
            </div>
            <span className="text-base">TripFlow</span>
            <span className="hidden md:inline text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
              출장관리 · 0원 무료
            </span>
          </button>

          <div className="flex items-center gap-1 justify-end">
            <nav className="flex items-center gap-1">
              {[
                { id: 'trips', label: '출장 리스트', icon: LayoutDashboard },
                { id: 'calendar', label: '출장 달력', icon: Calendar },
                { id: 'policies', label: '설정', icon: Settings },
                { id: 'archive', label: `PC 보관함 (${archives.length})`, icon: Archive },
                { id: 'cloud', label: '클라우드·Gmail', icon: Cloud },
              ].map((item) => {
                const Icon = item.icon;
                const isActive = nav === item.id;
                const isCloudBtn = item.id === 'cloud';
                return (
                  <button
                    key={item.id}
                    onClick={() => setNav(item.id as NavView)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                      isActive ? 'bg-blue-50 text-blue-800' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {item.label}
                    {isCloudBtn && isSupabaseConfigured() && (
                      <span
                        className={`w-2 h-2 rounded-full ${signedInEmail ? 'bg-emerald-500' : 'bg-amber-500'}`}
                        title={signedInEmail ? `${signedInEmail} 로그인됨` : '클라우드 로그인 필요'}
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            {signedInEmail && (
              <button
                onClick={() => void syncPullIfSignedIn({ force: true, showNoChangeNotice: true })}
                disabled={cloudSyncing}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 ml-1 rounded-lg text-xs font-bold border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 whitespace-nowrap transition shrink-0 disabled:opacity-60"
                title="Gmail 새 출장 메일 확인 및 클라우드 동기화"
              >
                <Mail className={`w-3.5 h-3.5 ${cloudSyncing ? 'animate-pulse' : ''}`} />
                Gmail 동기화
              </button>
            )}

            <button
              onClick={() => void handleRefreshApp()}
              disabled={reloadingApp}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 ml-1 rounded-lg text-xs font-bold border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100 whitespace-nowrap transition shrink-0"
              title="최신 버전으로 앱 화면 갱신 (캐시 초기화 후 새로고침)"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reloadingApp ? 'animate-spin' : ''}`} />
              새로고침
            </button>
          </div>
        </div>
      </header>

      {/* 메인 콘텐츠 (모바일은 하단 탭바 여백 확보) */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-4 pt-3 pb-24 sm:py-5 space-y-3 sm:space-y-4 print:max-w-none print:px-0 print:py-0">
        {cloudSyncing && (
          <div className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-center gap-2 no-print">
            <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{syncLabel}</span>
          </div>
        )}
        {gmailNotice && !cloudSyncing && (
          <div className="text-xs font-semibold text-indigo-900 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2 no-print">
            <span>{gmailNotice}</span>
            <button
              type="button"
              onClick={() => setGmailNotice('')}
              className="p-0.5 text-indigo-500 hover:text-indigo-800 shrink-0"
              aria-label="알림 닫기"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {!ready ? (
          <div className="text-center py-20 text-sm text-slate-500">출장 데이터를 불러오는 중...</div>
        ) : nav === 'trips' ? (
          /* 좌측 출장 카드 리스트 + 우측 핵심 탭 Split View */
          <div className="flex flex-col lg:flex-row gap-4 lg:gap-5 items-start print:block">
            <div className={`w-full lg:w-auto no-print ${mobileShowDetail ? 'hidden lg:block' : 'block'}`}>
              <TripSidebarList
                bundles={bundles}
                selectedTripId={selectedTripId}
                usage={usage}
                signedInEmail={signedInEmail}
                onGoLogin={isSupabaseConfigured() ? () => setNav('cloud') : undefined}
                onSelectTrip={(id) => {
                  setSelectedTripId(id);
                  setMobileShowDetail(true);
                }}
                onCreateTrip={handleCreateTrip}
                onDeleteTrip={handleDeleteTrip}
                onOpenQuickIntake={() => setShowQuickIntake(true)}
              />
            </div>

            <div className={`flex-1 min-w-0 w-full ${mobileShowDetail ? 'block' : 'hidden lg:block'} print:block`}>
              {activeBundle ? (
                <TripDetailView
                  bundle={activeBundle}
                  policies={policies}
                  directory={directory}
                  onBack={() => setMobileShowDetail(false)}
                  onChangeBundle={handleChangeBundle}
                  onSaveToDirectory={async (entry) => {
                    await saveMemberDirectoryEntry(entry);
                    setDirectory(await listMemberDirectory());
                    alert(`${entry.nameKr} 님이 사내 출장자 주소록에 저장되었습니다.`);
                  }}
                  onDeleteTripCompletely={handleDeleteTrip}
                  onRefreshGlobal={loadAll}
                  onPreviewFile={(fileId) => setPreviewFileId(fileId)}
                />
              ) : (
                <div className="bg-white rounded-xl border border-dashed border-slate-300 p-16 text-center text-sm text-slate-500">
                  좌측에서 출장 카드를 선택하거나 [새 출장]을 등록해 주세요.
                </div>
              )}
            </div>
          </div>
        ) : nav === 'calendar' ? (
          <TripCalendarView
            bundles={bundles}
            onSelectTrip={(id) => {
              setSelectedTripId(id);
              setNav('trips');
              setMobileShowDetail(true);
            }}
            onOpenQuickIntake={() => setShowQuickIntake(true)}
          />
        ) : nav === 'policies' ? (
          <PoliciesAndDirectoryView
            policies={policies}
            directory={directory}
            onSavePolicy={async (p) => {
              await saveAllowancePolicy(p);
              if (signedInEmail) void syncPolicyToSupabase(p);
              setPolicies(await listAllowancePolicies());
            }}
            onDeletePolicy={async (id) => {
              await deleteAllowancePolicy(id);
              if (signedInEmail) void deletePolicyFromSupabase(id);
              setPolicies(await listAllowancePolicies());
            }}
            onResetPoliciesToOfficial={async () => {
              const cur = await listAllowancePolicies();
              for (const p of cur) {
                await deleteAllowancePolicy(p.id);
                if (signedInEmail) void deletePolicyFromSupabase(p.id);
              }
              for (const p of DEFAULT_ALLOWANCE_POLICIES) {
                await saveAllowancePolicy(p);
                if (signedInEmail) void syncPolicyToSupabase(p);
              }
              setPolicies(await listAllowancePolicies());
            }}
            onSaveDirectory={async (entry) => {
              await saveMemberDirectoryEntry(entry);
              if (signedInEmail) void syncDirectoryToSupabase(entry);
              setDirectory(await listMemberDirectory());
            }}
            onDeleteDirectory={async (id) => {
              await deleteMemberDirectoryEntry(id);
              if (signedInEmail) void deleteDirectoryFromSupabase(id);
              setDirectory(await listMemberDirectory());
            }}
            onPromoteDirectoryMember={async (entry, newRank, updatePreparingTrips) => {
              const updatedEntry: MemberDirectoryEntry = { ...entry, rank: newRank };
              await saveMemberDirectoryEntry(updatedEntry);
              if (signedInEmail) void syncDirectoryToSupabase(updatedEntry);
              setDirectory(await listMemberDirectory());

              let updatedTrips = 0;
              if (updatePreparingTrips) {
                const currentPolicies = await listAllowancePolicies();
                const allBundles = await listTripBundles();
                for (const b of allBundles) {
                  // QHSEI-030 4.3: 출발 전(준비중) 출장에만 새 직급 및 제수당 반영
                  if (b.trip.status !== 'preparing') continue;
                  const hasTarget = b.members.some(
                    (m) => m.directoryId === entry.id || m.nameKr === entry.nameKr
                  );
                  if (!hasTarget) continue;

                  const nextMembers = b.members.map((m) =>
                    m.directoryId === entry.id || m.nameKr === entry.nameKr ? { ...m, rank: newRank } : m
                  );
                  const nextAllowances = nextMembers
                    .filter((m) => b.allowances.some((a) => a.tripMemberId === m.id))
                    .map((m) => {
                      const existingAllow = b.allowances.find((a) => a.tripMemberId === m.id);
                      return buildAutoAllowanceForMember(b.trip, m, currentPolicies, existingAllow);
                    });
                  const isApplicant =
                    !b.application.applicantName || b.application.applicantName === entry.nameKr;
                  const nextBundle: TripBundle = {
                    ...b,
                    members: nextMembers,
                    allowances: nextAllowances,
                    application: isApplicant
                      ? { ...b.application, applicantRank: newRank }
                      : b.application,
                  };
                  await saveTripBundle(nextBundle);
                  if (signedInEmail) void pushFullTripToSupabase(nextBundle);
                  updatedTrips++;
                }
                if (updatedTrips > 0) {
                  await loadAll();
                }
              }
              return updatedTrips;
            }}
          />
        ) : nav === 'archive' ? (
          <PcArchiveVaultView
            archives={archives}
            onRefresh={loadAll}
            onDeleteArchive={async (id) => {
              await deleteArchivedTrip(id);
              setArchives(await listArchivedTrips());
            }}
            onRestored={async (tripId) => {
              await loadAll();
              setSelectedTripId(tripId);
              setNav('trips');
              setMobileShowDetail(true);
            }}
          />
        ) : (
          <CloudSettingsView onSynced={loadAll} />
        )}
      </main>

      <FilePreviewModal
        fileId={previewFileId}
        onClose={() => setPreviewFileId(null)}
        onRotated={() => void loadAll()}
      />

      {showQuickIntake && (
        <QuickIntakeModal
          bundles={bundles}
          directory={directory}
          policies={policies}
          onClose={() => setShowQuickIntake(false)}
          onCreateBundle={handleCreateQuickBundle}
          onMergeIntoTrip={async (nextBundle) => {
            await handleChangeBundle(nextBundle);
            setSelectedTripId(nextBundle.trip.id);
            setMobileShowDetail(true);
            setNav('trips');
          }}
        />
      )}

      {/* 모바일 전용 하단 고정 네비게이션 바 */}
      <nav
        aria-label="모바일 하단 메뉴"
        className="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 pb-safe no-print"
      >
        <div className="grid grid-cols-5 h-14">
          {[
            { id: 'trips', label: '출장', icon: LayoutDashboard },
            { id: 'calendar', label: '달력', icon: Calendar },
            { id: 'policies', label: '설정', icon: Settings },
            { id: 'archive', label: '보관함', icon: Archive },
            { id: 'cloud', label: signedInEmail ? '연동' : '로그인', icon: Cloud },
          ].map((item) => {
            const Icon = item.icon;
            const isActive = nav === item.id;
            const isCloudBtn = item.id === 'cloud';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'trips' && nav === 'trips') {
                    setMobileShowDetail(false);
                  }
                  setNav(item.id as NavView);
                }}
                className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition active:bg-slate-100 ${
                  isActive ? 'text-blue-700' : 'text-slate-500'
                }`}
              >
                <span className="relative">
                  <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
                  {isCloudBtn && isSupabaseConfigured() && (
                    <span
                      className={`absolute -top-0.5 -right-1 w-2 h-2 rounded-full ring-2 ring-white ${
                        signedInEmail ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                  )}
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default App;
