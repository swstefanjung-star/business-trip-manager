import React, { useEffect, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  CloudDownload,
  FolderOpen,
  Monitor,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { ArchivedTripRecord, SETTLEMENT_TYPE_LABELS, TripBundle } from '../../types/trip';
import { deleteTripBundle, listTripBundles, saveArchivedTrip } from '../../services/storage/localDb';
import { isSupabaseConfigured } from '../../services/storage/supabaseClient';
import { pullAllFromSupabase, purgeTripFromSupabase } from '../../services/storage/supabaseSync';
import {
  buildTripArchiveZip,
  isElectronDesktop,
  triggerBlobDownload,
  verifyAndImportArchiveZip,
} from '../../utils/archivePackage';
import { formatBytes, formatKrw, uid } from '../../utils/format';

interface Props {
  archives: ArchivedTripRecord[];
  onRefresh: () => Promise<void>;
  onDeleteArchive: (id: string) => Promise<void>;
  onRestored: (tripId: string) => Promise<void>;
}

export const PcArchiveVaultView: React.FC<Props> = ({
  archives,
  onRefresh,
  onDeleteArchive,
  onRestored,
}) => {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<ArchivedTripRecord | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [pcDir, setPcDir] = useState('');
  const [diskFiles, setDiskFiles] = useState<{ name: string; fullPath: string; size: number; modifiedAt: string }[]>([]);
  const [readyTrips, setReadyTrips] = useState<TripBundle[]>([]);
  const electron = isElectronDesktop();
  const hasCloud = isSupabaseConfigured();

  const loadElectronDir = async () => {
    if (!electron || !window.electronArchive) return;
    const dir = await window.electronArchive.getArchiveDir();
    setPcDir(dir);
    const list = await window.electronArchive.listArchiveFiles();
    setDiskFiles(list);
  };

  const loadReadyTrips = async () => {
    const all = await listTripBundles();
    setReadyTrips(all.filter((b) => b.trip.status === 'paid_ready_archive' || b.trip.paymentCompleted));
  };

  useEffect(() => {
    void loadElectronDir();
    void loadReadyTrips();
  }, [archives.length]);

  const handleDirectCloudPull = async () => {
    setBusy(true);
    setMsg('클라우드(Supabase)에서 최신 출장 및 첨부파일을 수신하는 중...');
    try {
      const res = await pullAllFromSupabase();
      setMsg(res.message);
      await onRefresh();
      await loadReadyTrips();
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveAndOptionallyPurge = async (bundle: TripBundle, purgeCloudAfter: boolean) => {
    setBusy(true);
    setMsg(`"${bundle.trip.title}" PC 아카이브 패키지 생성 및 무결성 검증 중...`);
    try {
      const { zipBlob, manifest, fileName } = await buildTripArchiveZip(bundle);
      let savedPath: string | undefined;

      if (electron && window.electronArchive) {
        const arr = new Uint8Array(await zipBlob.arrayBuffer());
        const res = await window.electronArchive.saveArchiveZip(fileName, arr);
        if (!res.ok) {
          setMsg(`PC 저장 실패: ${res.error}`);
          return;
        }
        savedPath = res.savedPath;
      } else {
        triggerBlobDownload(zipBlob, fileName);
      }

      await saveArchivedTrip({
        id: uid(),
        tripId: bundle.trip.id,
        tripTitle: bundle.trip.title,
        destination: manifest.destination,
        startDate: bundle.trip.startDate,
        endDate: bundle.trip.endDate,
        archivedAt: manifest.exportedAt,
        checksum: manifest.dataSha256,
        fileCount: manifest.fileCount,
        totalBytes: manifest.totalFileBytes + new TextEncoder().encode(JSON.stringify(bundle)).length,
        savedPath,
        manifest,
        bundle,
      });

      if (purgeCloudAfter) {
        const purgeRes = await purgeTripFromSupabase(bundle.trip.id, 'full');
        await deleteTripBundle(bundle.trip.id);
        setMsg(`PC 이관 + 무결성 검증 완료 후 클라우드·활성 목록에서 정리됨 (${purgeRes.message})`);
      } else {
        setMsg(savedPath ? `PC 디스크(${savedPath}) 저장 완료!` : `PC 아카이브(${fileName}) 저장 완료!`);
      }

      await onRefresh();
      await loadElectronDir();
      await loadReadyTrips();
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>, restoreActive: boolean) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMsg('SHA-256 무결성 검증 및 아카이브 불러오는 중...');
    const res = await verifyAndImportArchiveZip(file, { restoreToActiveTrips: restoreActive });
    if (res.ok && res.record) {
      setMsg(`검증 완료! "${res.record.tripTitle}" 아카이브가 PC 보관함에 저장되었습니다.`);
      await onRefresh();
      if (restoreActive) {
        await onRestored(res.record.tripId);
      }
    } else {
      setMsg(`오류: ${res.error}`);
    }
    e.target.value = '';
  };

  const handlePickPcFolder = async () => {
    if (!window.electronArchive) return;
    const picked = await window.electronArchive.pickArchiveDir();
    if (picked) {
      setPcDir(picked);
      await loadElectronDir();
    }
  };

  const handleLoadFromPcDisk = async (fullPath: string) => {
    if (!window.electronArchive) return;
    const bytes = await window.electronArchive.readArchiveZip(fullPath);
    if (!bytes) return;
    const res = await verifyAndImportArchiveZip(bytes, { restoreToActiveTrips: false, savedPath: fullPath });
    if (res.ok && res.record) {
      setMsg(`PC 디스크에서 불러오기 완료: ${res.record.tripTitle}`);
      await onRefresh();
      setSelected(res.record);
    } else {
      setMsg(`오류: ${res.error}`);
    }
  };

  const filtered = archives.filter((a) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      a.tripTitle.toLowerCase().includes(q) ||
      a.destination.toLowerCase().includes(q) ||
      a.startDate.includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Monitor className="w-6 h-6 text-blue-700" />
            PC 아카이브 보관함
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            지급 완료 후 클라우드에서 이관한 출장 패키지(.zip)를 PC에 영구 보관·열람하고, 클라우드 용량을 확보합니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasCloud && (
            <button
              disabled={busy}
              onClick={() => void handleDirectCloudPull()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <CloudDownload className="w-3.5 h-3.5" />
              클라우드 최신 수신 (Direct Pull)
            </button>
          )}
          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            아카이브(.zip) 가져오기
            <input type="file" accept=".zip" className="hidden" onChange={(e) => void handleImportFile(e, false)} />
          </label>
          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer">
            <RotateCcw className="w-3.5 h-3.5" />
            .zip으로 출장 복원
            <input type="file" accept=".zip" className="hidden" onChange={(e) => void handleImportFile(e, true)} />
          </label>
        </div>
      </div>

      {msg && (
        <div className="rounded-lg bg-blue-50 border border-blue-200 px-3.5 py-2.5 text-xs text-blue-900 font-medium">
          {msg}
        </div>
      )}

      {/* 지급완료(이관 대기) 출장 원클릭 PC 이관 패널 */}
      {readyTrips.length > 0 && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-2.5 text-xs">
          <div className="font-bold text-emerald-900">
            지급완료 · PC 이관 대기 출장 ({readyTrips.length}건) — PC로 옮기고 클라우드 공간을 확보하세요
          </div>
          <div className="space-y-2">
            {readyTrips.map((b) => (
              <div
                key={b.trip.id}
                className="bg-white rounded-lg border border-emerald-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div>
                  <div className="font-bold text-slate-900">{b.trip.title}</div>
                  <div className="text-slate-500">
                    {b.trip.startDate} ~ {b.trip.endDate} · 지급일: {b.trip.paymentDate || '완료'} · 첨부 {b.files.length}개
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    disabled={busy}
                    onClick={() => void handleArchiveAndOptionallyPurge(b, false)}
                    className="px-3 py-1.5 rounded-lg bg-blue-700 text-white font-semibold hover:bg-blue-800 disabled:opacity-50"
                  >
                    PC 백업만 저장
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          `"${b.trip.title}"을(를) PC 아카이브로 검증 저장한 뒤 클라우드/활성 목록에서 삭제하여 공간을 확보할까요?`
                        )
                      ) {
                        void handleArchiveAndOptionallyPurge(b, true);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold hover:bg-red-700 disabled:opacity-50"
                  >
                    PC 이관 + 클라우드 삭제
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Electron PC 앱 전용 로컬 폴더 영역 */}
      {electron && (
        <div className="bg-slate-900 text-white rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs">
              <span className="font-bold text-emerald-400">PC 설치 데스크톱 앱 모드 활성</span>
              <div className="text-slate-300 mt-0.5">로컬 보관 폴더: {pcDir}</div>
            </div>
            <button
              onClick={handlePickPcFolder}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-medium"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              저장 폴더 변경
            </button>
          </div>
          {diskFiles.length > 0 && (
            <div className="border-t border-slate-700 pt-2 space-y-1">
              <div className="text-[11px] text-slate-400">PC 폴더 내 .zip 아카이브 파일 ({diskFiles.length}개)</div>
              {diskFiles.map((df) => (
                <div key={df.fullPath} className="flex items-center justify-between text-xs bg-slate-800 rounded px-2.5 py-1.5">
                  <span className="truncate">
                    {df.name} ({formatBytes(df.size)})
                  </span>
                  <button
                    onClick={() => void handleLoadFromPcDisk(df.fullPath)}
                    className="text-emerald-400 hover:underline font-medium shrink-0 ml-2"
                  >
                    열기
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 검색 */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="아카이브 출장명, 방문지, 연도 검색..."
          className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
        />
      </div>

      {/* 보관 목록 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {filtered.length === 0 ? (
          <div className="lg:col-span-2 bg-white rounded-xl border border-dashed border-slate-300 p-10 text-center">
            <Archive className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-600">보관된 출장 아카이브가 아직 없습니다.</p>
            <p className="text-xs text-slate-400 mt-1">
              출장 상세의 [6. PC 백업·정리] 탭에서 이관하거나, 상단 [아카이브(.zip) 가져오기]로 기존 백업 파일을 불러오세요.
            </p>
          </div>
        ) : (
          filtered.map((a) => (
            <div
              key={a.id}
              onClick={() => setSelected(a)}
              className={`bg-white rounded-xl border p-4 cursor-pointer transition ${
                selected?.id === a.id ? 'border-blue-500 ring-2 ring-blue-100' : 'border-slate-200 hover:border-blue-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-full">
                    <CheckCircle2 className="w-3 h-3" /> SHA-256 무결성 검증됨
                  </div>
                  <h3 className="font-bold text-slate-900 mt-1.5">{a.tripTitle}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {a.destination} · {a.startDate} ~ {a.endDate}
                  </p>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (window.confirm('PC 보관함에서 이 아카이브 기록을 삭제할까요?')) {
                      void onDeleteArchive(a.id);
                      if (selected?.id === a.id) setSelected(null);
                    }
                  }}
                  className="p-1.5 text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <div className="mt-3 pt-2 border-t border-slate-100 flex flex-wrap justify-between text-xs text-slate-500 gap-2">
                <span>
                  인원 {a.manifest.memberCount}명 · 파일 {a.fileCount}개 ({formatBytes(a.totalBytes)})
                </span>
                <span className="font-semibold text-slate-800">총 경비 {formatKrw(a.manifest.totalExpenseKrw)}</span>
              </div>
            </div>
          ))
        )}
      </div>

      {/* 선택된 아카이브 읽기 전용 상세 뷰어 */}
      {selected && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">{selected.tripTitle} (오프라인 아카이브 열람)</h2>
              <p className="text-slate-500">
                이관 일시: {selected.archivedAt.slice(0, 19).replace('T', ' ')} · 체크섬: {selected.checksum.slice(0, 20)}...
                {selected.savedPath && ` · PC 경로: ${selected.savedPath}`}
              </p>
            </div>
            <button
              onClick={() => setSelected(null)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50"
            >
              닫기
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-slate-50 rounded-lg p-3 space-y-1">
              <div className="font-bold text-slate-800">출장자 명단 ({selected.bundle.members.length}명)</div>
              {selected.bundle.members.map((m) => (
                <div key={m.id}>
                  • {m.nameKr} ({m.department} {m.rank}) — {m.phone}
                </div>
              ))}
            </div>
            <div className="bg-slate-50 rounded-lg p-3 space-y-1">
              <div className="font-bold text-slate-800">결과 보고 요약</div>
              <p className="whitespace-pre-wrap text-slate-700">{selected.bundle.report.summary || '미작성'}</p>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="font-bold text-slate-800">경비 정산 및 직급별 제수당 기록 ({selected.bundle.expenses.length}건)</div>
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-2.5 py-1.5">결제일</th>
                    <th className="px-2.5 py-1.5">구분</th>
                    <th className="px-2.5 py-1.5">가맹점 / 용도</th>
                    <th className="px-2.5 py-1.5 text-right">원화 (KRW)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selected.bundle.expenses.map((ex) => (
                    <tr key={ex.id}>
                      <td className="px-2.5 py-1.5">{ex.date}</td>
                      <td className="px-2.5 py-1.5">{SETTLEMENT_TYPE_LABELS[ex.settlementType]}</td>
                      <td className="px-2.5 py-1.5">
                        <strong>{ex.merchant}</strong> · {ex.purpose}
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-semibold">{formatKrw(ex.amountKrw)}</td>
                    </tr>
                  ))}
                  {selected.bundle.allowances.map((a) => (
                    <tr key={a.id} className="bg-indigo-50/40">
                      <td className="px-2.5 py-1.5">제수당</td>
                      <td className="px-2.5 py-1.5">직급별 수당 ({a.rank})</td>
                      <td className="px-2.5 py-1.5">
                        {a.nightsCount}박 {a.daysCount}일 {a.adjustmentReason && `· ${a.adjustmentReason}`}
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-semibold">{formatKrw(a.totalKrw)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <div className="font-bold text-slate-800 mb-1.5">회의록 ({selected.bundle.meetingMinutes.length}건)</div>
            <div className="space-y-2">
              {selected.bundle.meetingMinutes.map((m) => (
                <div key={m.id} className="border border-slate-200 rounded-lg p-3">
                  <div className="font-semibold text-slate-900">
                    {m.title} ({m.date})
                  </div>
                  <div className="text-slate-600 mt-1 whitespace-pre-wrap">{m.decisions || m.discussion}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
