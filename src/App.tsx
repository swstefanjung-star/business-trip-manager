import React, { useCallback, useEffect, useState } from 'react';
import { Archive, Briefcase, Calendar, Cloud, Coins, LayoutDashboard, RefreshCw } from 'lucide-react';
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
import { DEMO_DIRECTORY, createDemoTripBundle } from './utils/demoSeed';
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
    const initialized = await getMeta<boolean>('seeded_v1');
    const [existingTrips, existingPolicies, existingDir, existingArchives] = await Promise.all([
      listTripBundles(),
      listAllowancePolicies(),
      listMemberDirectory(),
      listArchivedTrips(),
    ]);

    let finalTrips = existingTrips;
    let finalDir = existingDir;

    if (!initialized && existingTrips.length === 0) {
      const demo = createDemoTripBundle();
      await saveTripBundle(demo);
      for (const d of DEMO_DIRECTORY) {
        await saveMemberDirectoryEntry(d);
      }
      await setMeta('seeded_v1', true);
      finalTrips = await listTripBundles();
      finalDir = await listMemberDirectory();
    }

    const stats = await computeStorageUsage();
    setBundles(finalTrips);
    setPolicies(existingPolicies);
    setDirectory(finalDir);
    setArchives(existingArchives);
    setUsage(stats);
    setSelectedTripId((prev) => {
      if (prev && finalTrips.some((b) => b.trip.id === prev)) return prev;
      return finalTrips[0]?.trip.id || null;
    });
    setReady(true);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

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
    await loadAll();
    setSelectedTripId(id);
    setMobileShowDetail(true);
    setNav('trips');
  };

  const handleChangeBundle = async (next: TripBundle) => {
    await saveTripBundle(next);
    setBundles((prev) => prev.map((b) => (b.trip.id === next.trip.id ? next : b)));
    setUsage(await computeStorageUsage());
  };

  const handleDeleteTrip = async (tripId: string) => {
    await deleteTripBundle(tripId);
    await loadAll();
  };

  const handleCreateQuickBundle = async (bundle: TripBundle) => {
    await saveTripBundle(bundle);
    await loadAll();
    setSelectedTripId(bundle.trip.id);
    setMobileShowDetail(true);
    setNav('trips');
  };

  const handleLoadDemo = async () => {
    const demo = createDemoTripBundle();
    demo.trip.id = uid();
    demo.application.tripId = demo.trip.id;
    demo.report.tripId = demo.trip.id;
    demo.trip.title = `${demo.trip.title} (샘플)`;
    await saveTripBundle(demo);
    await loadAll();
    setSelectedTripId(demo.trip.id);
    setMobileShowDetail(true);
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
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 py-5">
        {!ready ? (
          <div className="text-center py-20 text-sm text-slate-500">출장 데이터를 불러오는 중...</div>
        ) : nav === 'trips' ? (
          /* 좌측 출장 카드 리스트 + 우측 6개 핵심 탭 Split View */
          <div className="flex flex-col lg:flex-row gap-5 items-start">
            <div className={`w-full lg:w-auto ${mobileShowDetail ? 'hidden lg:block' : 'block'}`}>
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
                onLoadDemo={handleLoadDemo}
                onOpenQuickIntake={() => setShowQuickIntake(true)}
              />
            </div>

            <div className={`flex-1 min-w-0 w-full ${mobileShowDetail ? 'block' : 'hidden lg:block'}`}>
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
              setPolicies(await listAllowancePolicies());
            }}
            onDeletePolicy={async (id) => {
              await deleteAllowancePolicy(id);
              setPolicies(await listAllowancePolicies());
            }}
            onSaveDirectory={async (entry) => {
              await saveMemberDirectoryEntry(entry);
              setDirectory(await listMemberDirectory());
            }}
            onDeleteDirectory={async (id) => {
              await deleteMemberDirectoryEntry(id);
              setDirectory(await listMemberDirectory());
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
