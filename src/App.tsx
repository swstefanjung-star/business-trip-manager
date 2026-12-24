import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, Briefcase, Calendar, Cloud, Coins, LayoutDashboard, Lock, LogIn, RefreshCw } from 'lucide-react';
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
import { DEFAULT_ALLOWANCE_POLICIES, buildAutoAllowanceForMember } from './utils/allowanceCalc';
import { getCollectionEmail } from './utils/emailParser';
import { isElectronDesktop } from './utils/archivePackage';
import { uid } from './utils/format';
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
  const [quickEmail, setQuickEmail] = useState(getCollectionEmail());
  const [quickPassword, setQuickPassword] = useState('');
  const [quickAuthMsg, setQuickAuthMsg] = useState('');
  const [quickAuthBusy, setQuickAuthBusy] = useState(false);
  const initialPullDoneRef = useRef(false);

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
      if (prev && finalTrips.some((b) => b.trip.id === prev)) return prev;
      return finalTrips[0]?.trip.id || null;
    });
    setReady(true);
  }, []);

  const syncPullIfSignedIn = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) return;
    const { data } = await client.auth.getUser();
    const userEmail = data.user?.email || '';
    setSignedInEmail(userEmail);
    if (!userEmail) return;
    setCloudSyncing(true);
    try {
      const res = await pullAllFromSupabase();
      if (res.ok) {
        await loadAll();
      }
    } finally {
      setCloudSyncing(false);
    }
  }, [loadAll]);

  useEffect(() => {
    void (async () => {
      await loadAll();
      if (!initialPullDoneRef.current) {
        initialPullDoneRef.current = true;
        await syncPullIfSignedIn();
      }
    })();

    const client = getSupabaseClient();
    if (!client) return;
    const { data: sub } = client.auth.onAuthStateChange((_event, session) => {
      const email = session?.user?.email || '';
      setSignedInEmail(email);
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, [loadAll, syncPullIfSignedIn]);

  const handleQuickCloudAuth = async (mode: 'login' | 'signup') => {
    const client = getSupabaseClient();
    if (!client) {
      setQuickAuthMsg('Supabase 연결 설정을 확인해 주세요.');
      return;
    }
    if (!quickEmail.trim() || quickPassword.length < 6) {
      setQuickAuthMsg('이메일과 6자 이상 비밀번호를 입력해 주세요.');
      return;
    }
    setQuickAuthBusy(true);
    setQuickAuthMsg('');
    try {
      const { error } =
        mode === 'login'
          ? await client.auth.signInWithPassword({ email: quickEmail.trim(), password: quickPassword })
          : await client.auth.signUp({ email: quickEmail.trim(), password: quickPassword });
      if (error) {
        setQuickAuthMsg(`인증 실패: ${error.message}`);
        return;
      }
      if (mode === 'login') {
        setQuickPassword('');
        setQuickAuthMsg('로그인 성공! 출장 목록을 불러오는 중...');
        await syncPullIfSignedIn();
        setQuickAuthMsg('');
      } else {
        setQuickAuthMsg(
          `${quickEmail.trim()} 메일함에서 인증 링크를 1회 누른 뒤 [로그인]을 눌러 주세요.`
        );
      }
    } finally {
      setQuickAuthBusy(false);
    }
  };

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
      {/* 상단 글로벌 네비게이션 (모바일에서도 새로고침 버튼 항상 고정 노출) */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 no-print">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-4 py-2 sm:py-0 sm:h-14 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center justify-between w-full sm:w-auto gap-2">
            <button
              onClick={() => {
                setNav('trips');
                setMobileShowDetail(false);
              }}
              className="flex items-center gap-2 font-extrabold text-slate-900 tracking-tight"
            >
              <div className="w-8 h-8 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
                <Briefcase className="w-4 h-4" />
              </div>
              <span className="text-base">TripFlow</span>
              <span className="hidden md:inline text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                출장관리 · 0원 무료
              </span>
            </button>

            {/* 모바일 우측 고정 새로고침 버튼 (홈 화면 PWA 모드에서도 항상 노출) */}
            <button
              onClick={() => void handleRefreshApp()}
              disabled={reloadingApp}
              className="sm:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border border-blue-200 bg-blue-50 text-blue-800 active:bg-blue-100 shrink-0"
              title="최신 버전으로 새로고침"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reloadingApp ? 'animate-spin' : ''}`} />
              새로고침
            </button>
          </div>

          <div className="flex items-center gap-1 w-full sm:w-auto justify-between sm:justify-end">
            <nav className="flex items-center gap-1 overflow-x-auto pb-0.5 sm:pb-0">
              {[
                { id: 'trips', label: '출장 리스트', icon: LayoutDashboard },
                { id: 'calendar', label: '출장 달력', icon: Calendar },
                { id: 'policies', label: '제수당·주소록', icon: Coins },
                { id: 'archive', label: `PC 보관함 (${archives.length})`, icon: Archive },
                { id: 'cloud', label: '클라우드·Gmail', icon: Cloud },
              ].map((item) => {
                const Icon = item.icon;
                const isActive = nav === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setNav(item.id as NavView)}
                    className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                      isActive ? 'bg-blue-50 text-blue-800' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {/* 데스크톱/PC 앱 우측 고정 새로고침 버튼 */}
            <button
              onClick={() => void handleRefreshApp()}
              disabled={reloadingApp}
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 ml-1 rounded-lg text-xs font-bold border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100 whitespace-nowrap transition shrink-0"
              title="최신 버전으로 앱 화면 갱신 (캐시 초기화 후 새로고침)"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reloadingApp ? 'animate-spin' : ''}`} />
              새로고침
            </button>
          </div>
        </div>
      </header>

      {/* 메인 콘텐츠 */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 py-5 space-y-4 print:max-w-none print:px-0 print:py-0">
        {/* 모바일·PC 간편 클라우드 로그인 배너 (미로그인 + Supabase 연결됨) */}
        {ready && isSupabaseConfigured() && !signedInEmail && nav !== 'cloud' && (
          <div className="bg-white rounded-xl border border-blue-200 shadow-xs p-4 space-y-3 no-print">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    등록된 출장 불러오기 (본인 계정 보안 연동)
                  </div>
                  <p className="text-[11px] text-slate-500">
                    처음 1회만 로그인하면 모바일에 유지되며, 클라우드에 등록된 출장이 자동으로 동기화됩니다.
                  </p>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <input
                type="email"
                value={quickEmail}
                onChange={(e) => setQuickEmail(e.target.value)}
                placeholder="이메일"
                className="px-3 py-2 border border-slate-300 rounded-lg"
              />
              <input
                type="password"
                value={quickPassword}
                onChange={(e) => setQuickPassword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleQuickCloudAuth('login');
                }}
                placeholder="비밀번호 (6자 이상)"
                className="px-3 py-2 border border-slate-300 rounded-lg"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={quickAuthBusy}
                  onClick={() => void handleQuickCloudAuth('login')}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 font-bold rounded-lg bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  {quickAuthBusy ? '연결중...' : '로그인'}
                </button>
                <button
                  type="button"
                  disabled={quickAuthBusy}
                  onClick={() => void handleQuickCloudAuth('signup')}
                  className="px-3 py-2 font-semibold rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  최초 설정
                </button>
              </div>
            </div>
            {quickAuthMsg && (
              <div className="text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                {quickAuthMsg}
              </div>
            )}
          </div>
        )}

        {cloudSyncing && (
          <div className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-center gap-2 no-print">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            클라우드에서 최신 출장 데이터를 동기화하는 중...
          </div>
        )}

        {!ready ? (
          <div className="text-center py-20 text-sm text-slate-500">출장 데이터를 불러오는 중...</div>
        ) : nav === 'trips' ? (
          /* 좌측 출장 카드 리스트 + 우측 핵심 탭 Split View */
          <div className="flex flex-col lg:flex-row gap-5 items-start print:block">
            <div className={`w-full lg:w-auto no-print ${mobileShowDetail ? 'hidden lg:block' : 'block'}`}>
              <TripSidebarList
                bundles={bundles}
                selectedTripId={selectedTripId}
                usage={usage}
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
                  const nextAllowances = nextMembers.map((m) => {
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
          onClose={() => setShowQuickIntake(false)}
          onCreateBundle={handleCreateQuickBundle}
        />
      )}
    </div>
  );
}

export default App;
