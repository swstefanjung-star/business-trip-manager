import JSZip from 'jszip';
import {
  ArchiveFileEntry,
  ArchiveManifest,
  ArchivedTripRecord,
  TripBundle,
} from '../types/trip';
import { listFilesForTrip, saveArchivedTrip, saveFileBlob, saveTripBundle } from '../services/storage/localDb';
import { formatKrw, sha256Hex, uid } from './format';

export interface ElectronArchiveBridge {
  isElectron: boolean;
  pickArchiveDir: () => Promise<string | null>;
  getArchiveDir: () => Promise<string>;
  saveArchiveZip: (fileName: string, bytes: Uint8Array) => Promise<{ ok: boolean; savedPath?: string; error?: string }>;
  listArchiveFiles: () => Promise<{ name: string; fullPath: string; size: number; modifiedAt: string }[]>;
  readArchiveZip: (fullPath: string) => Promise<Uint8Array | null>;
  reloadLatestApp?: () => Promise<{ mode: string }>;
}

declare global {
  interface Window {
    electronArchive?: ElectronArchiveBridge;
  }
}

export function isElectronDesktop(): boolean {
  return Boolean(typeof window !== 'undefined' && window.electronArchive?.isElectron);
}

/**
 * 표준 PC 아카이브 패키지(.zip) 생성
 * - manifest.json (SHA-256 무결성 체크섬 포함)
 * - trip_data.json (출장 전체 DB 레코드)
 * - files/{folder}/{fileId}_{fileName} (첨부파일 원본)
 * - printable/summary.html (브라우저로 바로 열람 가능한 요약 문서)
 */
export async function buildTripArchiveZip(bundle: TripBundle): Promise<{
  zipBlob: Blob;
  manifest: ArchiveManifest;
  fileName: string;
}> {
  const zip = new JSZip();
  const storedFiles = await listFilesForTrip(bundle.trip.id);

  const tripDataJson = JSON.stringify(bundle, null, 2);
  const dataSha256 = await sha256Hex(tripDataJson);
  zip.file('trip_data.json', tripDataJson);

  const fileEntries: ArchiveFileEntry[] = [];
  let totalFileBytes = 0;

  for (const f of storedFiles) {
    const arrBuf = await f.blob.arrayBuffer();
    const hash = await sha256Hex(arrBuf);
    const safeName = f.fileName.replace(/[\\/:*?"<>|]/g, '_');
    const zipPath = `files/${f.folder}/${f.id}_${safeName}`;
    zip.file(zipPath, arrBuf);
    totalFileBytes += arrBuf.byteLength;
    fileEntries.push({
      fileId: f.id,
      folder: f.folder,
      fileName: f.fileName,
      mimeType: f.mimeType,
      sizeBytes: arrBuf.byteLength,
      sha256: hash,
      zipPath,
    });
  }

  const totalExpenseKrw =
    bundle.expenses.reduce((s, e) => s + e.amountKrw, 0) +
    bundle.allowances.reduce((s, a) => s + a.totalKrw, 0);

  const manifest: ArchiveManifest = {
    schemaVersion: '1.0.0',
    app: 'TripFlow',
    exportedAt: new Date().toISOString(),
    tripId: bundle.trip.id,
    tripTitle: bundle.trip.title,
    startDate: bundle.trip.startDate,
    endDate: bundle.trip.endDate,
    destination: `${bundle.trip.destinationCountry} ${bundle.trip.destinationCity}`.trim(),
    memberCount: bundle.members.length,
    totalExpenseKrw,
    dataSha256,
    fileCount: fileEntries.length,
    totalFileBytes,
    files: fileEntries,
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('printable/summary.html', buildPrintableSummaryHtml(bundle, manifest));

  const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  const safeTitle = bundle.trip.title.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
  const fileName = `TripFlow_${bundle.trip.startDate}_${safeTitle}.zip`;

  return { zipBlob, manifest, fileName };
}

/**
 * 표준 아카이브(.zip) 무결성 검증 및 파싱 (PC 앱 / 웹 보관함 가져오기)
 */
export async function verifyAndImportArchiveZip(
  zipData: Blob | Uint8Array | ArrayBuffer,
  options?: { restoreToActiveTrips?: boolean; savedPath?: string }
): Promise<{ ok: boolean; record?: ArchivedTripRecord; error?: string }> {
  try {
    const zip = await JSZip.loadAsync(zipData);
    const manifestEntry = zip.file('manifest.json');
    const dataEntry = zip.file('trip_data.json');
    if (!manifestEntry || !dataEntry) {
      return { ok: false, error: '유효한 TripFlow 아카이브 파일이 아닙니다 (manifest.json 또는 trip_data.json 누락).' };
    }

    const manifest = JSON.parse(await manifestEntry.async('string')) as ArchiveManifest;
    const tripDataText = await dataEntry.async('string');
    const actualDataSha = await sha256Hex(tripDataText);
    if (actualDataSha !== manifest.dataSha256) {
      return { ok: false, error: '데이터 무결성(SHA-256) 검증에 실패했습니다.' };
    }

    const bundle = JSON.parse(tripDataText) as TripBundle;

    // 첨부파일 무결성 검증
    const restoredBlobs: { entry: ArchiveFileEntry; blob: Blob }[] = [];
    for (const fe of manifest.files) {
      const f = zip.file(fe.zipPath);
      if (!f) {
        return { ok: false, error: `첨부파일이 누락되었습니다: ${fe.fileName}` };
      }
      const arr = await f.async('arraybuffer');
      const actualHash = await sha256Hex(arr);
      if (actualHash !== fe.sha256) {
        return { ok: false, error: `첨부파일 손상 감지: ${fe.fileName}` };
      }
      restoredBlobs.push({ entry: fe, blob: new Blob([arr], { type: fe.mimeType }) });
    }

    const record: ArchivedTripRecord = {
      id: uid(),
      tripId: bundle.trip.id,
      tripTitle: bundle.trip.title,
      destination: manifest.destination,
      startDate: bundle.trip.startDate,
      endDate: bundle.trip.endDate,
      archivedAt: manifest.exportedAt,
      checksum: manifest.dataSha256,
      fileCount: manifest.fileCount,
      totalBytes: manifest.totalFileBytes + new TextEncoder().encode(tripDataText).length,
      savedPath: options?.savedPath,
      manifest,
      bundle,
    };

    await saveArchivedTrip(record);

    if (options?.restoreToActiveTrips) {
      await saveTripBundle(bundle);
      for (const item of restoredBlobs) {
        await saveFileBlob(
          bundle.trip.id,
          item.entry.folder,
          item.entry.fileName,
          item.blob,
          item.entry.fileId
        );
      }
    }

    return { ok: true, record };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '아카이브 파싱 중 오류가 발생했습니다.' };
  }
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function buildPrintableSummaryHtml(bundle: TripBundle, manifest: ArchiveManifest): string {
  const corp = bundle.expenses.filter((e) => e.settlementType === 'corporate_card').reduce((s, e) => s + e.amountKrw, 0);
  const personal = bundle.expenses
    .filter((e) => e.settlementType === 'personal_card' || e.settlementType === 'personal_cash')
    .reduce((s, e) => s + e.amountKrw, 0);
  const allowance = bundle.allowances.reduce((s, a) => s + a.totalKrw, 0);

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(bundle.trip.title)} — 출장 아카이브 요약</title>
<style>
  body { font-family: 'Malgun Gothic', sans-serif; max-width: 840px; margin: 24px auto; color: #1e293b; line-height: 1.6; }
  h1 { border-bottom: 2px solid #1e3a8a; padding-bottom: 8px; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 13px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background: #f1f5f9; }
  .meta { background: #f8fafc; padding: 12px; border: 1px solid #e2e8f0; border-radius: 6px; font-size: 13px; }
</style>
</head>
<body>
  <h1>${escapeHtml(bundle.trip.title)}</h1>
  <div class="meta">
    <div><strong>기간:</strong> ${escapeHtml(bundle.trip.startDate)} ~ ${escapeHtml(bundle.trip.endDate)}</div>
    <div><strong>방문지/기관:</strong> ${escapeHtml(manifest.destination)} / ${escapeHtml(bundle.trip.organization)}</div>
    <div><strong>출장 인원:</strong> ${bundle.members.length}명 (${bundle.members.map((m) => escapeHtml(`${m.nameKr}(${m.rank})`)).join(', ')})</div>
    <div><strong>아카이브 일시:</strong> ${escapeHtml(manifest.exportedAt)} | <strong>SHA-256:</strong> ${manifest.dataSha256.slice(0, 16)}...</div>
  </div>
  <h2>1. 경비 정산 요약</h2>
  <table>
    <tr><th>법인카드 정산분</th><th>개인 실비(카드/현금)</th><th>직급별 제수당</th><th>출장 총 경비</th></tr>
    <tr><td>${formatKrw(corp)}</td><td>${formatKrw(personal)}</td><td>${formatKrw(allowance)}</td><td><strong>${formatKrw(corp + personal + allowance)}</strong></td></tr>
  </table>
  <h2>2. 출장 결과 보고 요약</h2>
  <p>${escapeHtml(bundle.report.summary || '미작성').replace(/\n/g, '<br/>')}</p>
  <h2>3. 회의별 주요 결과 (${bundle.meetingMinutes.length}건)</h2>
  ${bundle.meetingMinutes
    .map(
      (m) =>
        `<h3>${escapeHtml(m.title)} (${escapeHtml(m.date)})</h3><p><strong>결정사항:</strong> ${escapeHtml(m.decisions || '없음')}</p>`
    )
    .join('')}
</body>
</html>`;
}

function escapeHtml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
