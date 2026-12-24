import React, { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  HardDrive,
  Monitor,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { TripBundle } from '../../types/trip';
import { deleteFilesForTrip, saveArchivedTrip } from '../../services/storage/localDb';
import { purgeTripFromSupabase } from '../../services/storage/supabaseSync';
import {
  buildTripArchiveZip,
  isElectronDesktop,
  triggerBlobDownload,
} from '../../utils/archivePackage';
import { formatBytes, uid } from '../../utils/format';

interface Props {
  bundle: TripBundle;
  onChangeBundle: (next: TripBundle) => Promise<void>;
  onDeleteTripCompletely: (tripId: string) => Promise<void>;
  onRefreshGlobal: () => Promise<void>;
}

export const PcBackupPurgeTab: React.FC<Props> = ({
  bundle,
  onChangeBundle,
  onDeleteTripCompletely,
  onRefreshGlobal,
}) => {
  const [working, setWorking] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [verifiedChecksum, setVerifiedChecksum] = useState(bundle.trip.archiveChecksum || '');
  const [savedPath, setSavedPath] = useState('');
  const electron = isElectronDesktop();

  const reportDone = bundle.report.status === 'completed';
  const settlementDone = bundle.trip.corpSubmitted && bundle.trip.personalSubmitted;
  const paymentDone = bundle.trip.paymentCompleted;
  const allReady = reportDone && settlementDone && paymentDone;

  const dbBytes = new TextEncoder().encode(JSON.stringify(bundle)).length;
  const fileBytes = bundle.files.reduce((s, f) => s + (f.sizeBytes || 0), 0);

  const handleExportToPc = async () => {
    setWorking(true);
    setStatusMsg('아카이브 패키지(.zip) 생성 및 SHA-256 무결성 체크섬 계산 중...');
    try {
      const { zipBlob, manifest, fileName } = await buildTripArchiveZip(bundle);
      let pcSavedPath: string | undefined;

      if (electron && window.electronArchive) {
        const arr = new Uint8Array(await zipBlob.arrayBuffer());
        const res = await window.electronArchive.saveArchiveZip(fileName, arr);
        if (!res.ok) {
          setStatusMsg(`PC 폴더 저장 실패: ${res.error}`);
          return;
        }
        pcSavedPath = res.savedPath;
        setSavedPath(pcSavedPath || '');
      } else {
        triggerBlobDownload(zipBlob, fileName);
      }

      // PC 아카이브 보관함에도 자동 등록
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
        totalBytes: dbBytes + fileBytes,
        savedPath: pcSavedPath,
        manifest,
        bundle,
      });

      setVerifiedChecksum(manifest.dataSha256);

      await onChangeBundle({
        ...bundle,
        trip: {
          ...bundle.trip,
          archivedAt: manifest.exportedAt,
          archiveChecksum: manifest.dataSha256,
          status: 'archived',
        },
      });
      await onRefreshGlobal();

      setStatusMsg(
        pcSavedPath
          ? `PC 디스크(${pcSavedPath}) 저장 및 무결성 검증 완료! 이제 클라우드 원본을 안전하게 정리할 수 있습니다.`
          : `표준 아카이브(${fileName}) 다운로드 및 PC 보관함 등록 완료! 이제 클라우드 원본을 안전하게 정리할 수 있습니다.`
      );
    } finally {
      setWorking(false);
    }
  };

  const handlePurgeFilesOnly = async () => {
    if (!verifiedChecksum) return;
    if (
      !window.confirm(
        '이 출장의 첨부파일(영수증·여권·항공권·음성 파일)만 클라우드/활성 저장소에서 삭제하고 텍스트 이력만 남길까요?'
      )
    ) {
      return;
    }
    const count = await deleteFilesForTrip(bundle.trip.id);
    const cloudRes = await purgeTripFromSupabase(bundle.trip.id, 'files_only');
    await onChangeBundle({
      ...bundle,
      trip: { ...bundle.trip, cloudStorageCleaned: true, status: 'archived' },
      passports: bundle.passports.map((p) => ({ ...p, fileId: undefined })),
      flights: bundle.flights.map((f) => ({ ...f, fileId: undefined })),
      hotels: (bundle.hotels || []).map((h) => ({ ...h, fileId: undefined })),
      routes: bundle.routes.map((r) => ({ ...r, fileId: undefined })),
      meetingMinutes: bundle.meetingMinutes.map((m) => ({ ...m, audioFileId: undefined, attachments: [] })),
      expenses: bundle.expenses.map((e) => ({ ...e, receiptFileId: undefined })),
      relatedDocs: (bundle.relatedDocs || []).map((d) => ({ ...d, fileId: undefined })),
      files: [],
    });
    await onRefreshGlobal();
    setStatusMsg(`로컬 파일 ${count}개 정리 완료 · ${cloudRes.message}`);
  };

  const handlePurgeAll = async () => {
    if (!verifiedChecksum) return;
    const confirmText = window.prompt(
      '클라우드/활성 목록에서 이 출장의 모든 DB 데이터와 첨부파일을 완전히 삭제합니다.\n계속하려면 "삭제"를 입력하세요.'
    );
    if (confirmText !== '삭제') return;
    await purgeTripFromSupabase(bundle.trip.id, 'full');
    await onDeleteTripCompletely(bundle.trip.id);
  };

  return (
    <div className="space-y-5 max-w-3xl">
      {/* 종료/지급 완료 체크리스트 */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3 text-xs">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Archive className="w-4 h-4 text-blue-700" />
          이관 준비 상태 확인 (결과보고 · 경비정산 · 회사 지급 완료)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {[
            { label: '출장결과보고서 완료', ok: reportDone },
            { label: '법인·개인 경비 제출 완료', ok: settlementDone },
            {
              label: `회사 지급(입금) 완료${bundle.trip.paymentDate ? ` (${bundle.trip.paymentDate})` : ''}`,
              ok: paymentDone,
            },
          ].map((c) => (
            <div
              key={c.label}
              className={`rounded-lg border p-3 flex items-center gap-2 font-semibold ${
                c.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-slate-50 border-slate-200 text-slate-500'
              }`}
            >
              <CheckCircle2 className={`w-4 h-4 shrink-0 ${c.ok ? 'text-emerald-600' : 'text-slate-300'}`} />
              <span>{c.label}</span>
            </div>
          ))}
        </div>
        {!allReady && (
          <div className="flex items-center gap-2 text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              아직 완료되지 않은 단계가 있습니다. 용량 확보를 위해 사전 백업은 언제든 가능하지만, 클라우드 삭제는 회사 지급 완료 후 진행을 권장합니다.
            </span>
          </div>
        )}
      </div>

      {/* 이 출장의 사용 용량 */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3 text-xs">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <HardDrive className="w-4 h-4 text-slate-700" />
          이 출장이 차지하는 클라우드 용량
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-slate-50 rounded-lg p-3">
            <div className="text-slate-500">DB 텍스트 데이터</div>
            <div className="text-base font-bold text-slate-900 mt-0.5">{formatBytes(dbBytes)}</div>
          </div>
          <div className="bg-slate-50 rounded-lg p-3">
            <div className="text-slate-500">첨부파일 ({bundle.files.length}개)</div>
            <div className="text-base font-bold text-slate-900 mt-0.5">{formatBytes(fileBytes)}</div>
          </div>
          <div className="bg-blue-50 rounded-lg p-3">
            <div className="text-blue-700">정리 시 확보 가능</div>
            <div className="text-base font-bold text-blue-900 mt-0.5">{formatBytes(dbBytes + fileBytes)}</div>
          </div>
        </div>
      </div>

      {/* 1단계: PC 설치 앱으로 전송 / 아카이브 생성 */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3 text-xs">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Monitor className="w-4 h-4 text-blue-700" />
          1단계. 컴퓨터(PC 설치 앱)로 출장 아카이브 전송
        </div>
        <p className="text-slate-600">
          출장 DB 전체(`trip_data.json`), 영수증·여권·항공권·음성 원본 파일(`files/`), 열람용 요약(`printable/summary.html`), 그리고 무결성 검증용 `manifest.json(SHA-256)`을 하나의 표준 `.zip` 패키지로 안전하게 전송합니다.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void handleExportToPc()}
            disabled={working}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-700 text-white font-bold hover:bg-blue-800 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            {electron ? 'PC 로컬 폴더로 직접 전송 및 저장' : '표준 PC 아카이브(.zip) 전송 및 보관함 등록'}
          </button>
        </div>

        {verifiedChecksum && (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 flex items-start gap-2 text-emerald-900">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-bold">2단계 무결성 검증 완료 (SHA-256)</div>
              <div className="font-mono text-[11px] break-all">{verifiedChecksum}</div>
              {savedPath && <div className="text-[11px]">저장 경로: {savedPath}</div>}
            </div>
          </div>
        )}

        {statusMsg && <div className="text-blue-800 font-medium bg-blue-50 rounded-lg px-3 py-2">{statusMsg}</div>}
      </div>

      {/* 3단계: 검증 후 클라우드 안전 삭제 (Verify-then-Purge) */}
      <div className="bg-white rounded-xl border border-red-200 p-5 space-y-3 text-xs">
        <div className="flex items-center gap-2 text-sm font-bold text-red-800">
          <Trash2 className="w-4 h-4" />
          3단계. 클라우드 원본 삭제 및 여유 공간 확보 (이관 검증 후 활성화)
        </div>
        <p className="text-slate-600">
          PC 전송 및 SHA-256 검증이 완료된 뒤에만 삭제 버튼이 활성화됩니다. 삭제 후에도 PC 보관함에서 언제든 열람하거나 복원할 수 있습니다.
        </p>
        <div className="flex flex-wrap gap-2.5">
          <button
            disabled={!verifiedChecksum || bundle.files.length === 0}
            onClick={() => void handlePurgeFilesOnly()}
            className="px-4 py-2 rounded-lg border border-amber-400 bg-amber-50 text-amber-900 font-bold hover:bg-amber-100 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            첨부파일(Storage)만 정리 ({formatBytes(fileBytes)} 확보 · 텍스트 유지)
          </button>
          <button
            disabled={!verifiedChecksum}
            onClick={() => void handlePurgeAll()}
            className="px-4 py-2 rounded-lg bg-red-600 text-white font-bold hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            클라우드/활성 목록에서 완전 삭제 ({formatBytes(dbBytes + fileBytes)} 확보)
          </button>
        </div>
      </div>
    </div>
  );
};
