import React, { useState } from 'react';
import {
  Archive,
  FileText,
  FolderOpen,
  Mail,
  Paperclip,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  FileFolder,
  RELATED_DOC_CATEGORY_LABELS,
  RelatedDocCategory,
  RelatedDocItem,
  TripBundle,
} from '../../types/trip';
import { saveFileBlob } from '../../services/storage/localDb';
import { formatBytes, uid } from '../../utils/format';
import { compressImageFile } from '../../utils/imageCompress';
import { PcBackupPurgeTab } from './PcBackupPurgeTab';

interface Props {
  bundle: TripBundle;
  onChangeBundle: (next: TripBundle) => Promise<void>;
  onDeleteTripCompletely: (tripId: string) => Promise<void>;
  onRefreshGlobal: () => Promise<void>;
  onPreviewFile: (fileId: string) => void;
  onOpenEmailModal: () => void;
}

const FOLDER_LABELS: Record<FileFolder, string> = {
  passports: '여권 사본',
  tickets: '항공권/교통 티켓',
  hotels: '호텔 확약서',
  meetings: '회의 자료/음성',
  receipts: '경비 영수증',
  docs: '기타 관련자료',
};

export const RelatedDocsTab: React.FC<Props> = ({
  bundle,
  onChangeBundle,
  onDeleteTripCompletely,
  onRefreshGlobal,
  onPreviewFile,
  onOpenEmailModal,
}) => {
  const [sub, setSub] = useState<'docs' | 'all_files' | 'pc_backup'>('docs');
  const [folderFilter, setFolderFilter] = useState<'all' | FileFolder>('all');
  const docs = bundle.relatedDocs || [];

  const [form, setForm] = useState({
    category: 'invitation' as RelatedDocCategory,
    title: '',
    description: '',
    pendingFile: null as File | null,
  });

  const handleAddDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;

    let fileId: string | undefined;
    let fileName: string | undefined;
    let nextFiles = [...bundle.files];

    if (form.pendingFile) {
      const processed = form.pendingFile.type.startsWith('image/')
        ? await compressImageFile(form.pendingFile)
        : { blob: form.pendingFile, mimeType: form.pendingFile.type };
      const meta = await saveFileBlob(bundle.trip.id, 'docs', form.pendingFile.name, processed.blob);
      fileId = meta.id;
      fileName = `${form.pendingFile.name} (${formatBytes(meta.sizeBytes)})`;
      nextFiles = [...nextFiles, meta];
    }

    const item: RelatedDocItem = {
      id: uid(),
      tripId: bundle.trip.id,
      category: form.category,
      title: form.title.trim(),
      description: form.description.trim(),
      fileId,
      fileName,
      createdAt: new Date().toISOString(),
    };

    await onChangeBundle({
      ...bundle,
      relatedDocs: [...docs, item],
      files: nextFiles,
    });
    setForm({ category: 'invitation', title: '', description: '', pendingFile: null });
  };

  const handleAttachFileToDoc = async (docId: string, file: File) => {
    const processed = file.type.startsWith('image/')
      ? await compressImageFile(file)
      : { blob: file, mimeType: file.type };
    const meta = await saveFileBlob(bundle.trip.id, 'docs', file.name, processed.blob);
    await onChangeBundle({
      ...bundle,
      relatedDocs: docs.map((d) =>
        d.id === docId ? { ...d, fileId: meta.id, fileName: `${file.name} (${formatBytes(meta.sizeBytes)})` } : d
      ),
      files: [...bundle.files, meta],
    });
  };

  const filteredFiles = bundle.files.filter((f) => folderFilter === 'all' || f.folder === folderFilter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setSub('docs')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
              sub === 'docs' ? 'bg-blue-700 text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            관련자료·문서 ({docs.length})
          </button>
          <button
            onClick={() => setSub('all_files')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
              sub === 'all_files' ? 'bg-blue-700 text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            <FolderOpen className="w-3.5 h-3.5" />
            전체 첨부파일 통합함 ({bundle.files.length})
          </button>
          <button
            onClick={() => setSub('pc_backup')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
              sub === 'pc_backup' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            PC 백업·클라우드 용량 정리
          </button>
        </div>

        <button
          onClick={onOpenEmailModal}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-50 text-red-700 border border-red-200 hover:bg-red-100"
        >
          <Mail className="w-3.5 h-3.5" />
          Gmail 수집함에서 가져오기
        </button>
      </div>

      {/* 1. 관련자료 등록 및 목록 */}
      {sub === 'docs' && (
        <div className="space-y-4">
          <form onSubmit={handleAddDoc} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-800">관련자료 등록 (초청장 · 발표자료 · 계약서 · 명함 등)</h3>
              <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-semibold cursor-pointer hover:bg-blue-100">
                <Upload className="w-3.5 h-3.5" />
                {form.pendingFile ? `선택됨: ${form.pendingFile.name}` : '파일/사진 첨부'}
                <input
                  type="file"
                  accept="image/*,application/pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt"
                  className="hidden"
                  onChange={(e) => setForm({ ...form, pendingFile: e.target.files?.[0] || null })}
                />
              </label>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as RelatedDocCategory })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                {(Object.keys(RELATED_DOC_CATEGORY_LABELS) as RelatedDocCategory[]).map((k) => (
                  <option key={k} value={k}>
                    {RELATED_DOC_CATEGORY_LABELS[k]}
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="자료 제목 *"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="md:col-span-2 px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 py-1.5 font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
              >
                <Plus className="w-3.5 h-3.5" /> 자료 추가
              </button>
            </div>
            <input
              placeholder="자료 설명 / 용도 메모"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
            />
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {docs.map((d) => (
              <div key={d.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                      {RELATED_DOC_CATEGORY_LABELS[d.category]}
                    </span>
                    <h4 className="text-sm font-bold text-slate-900 mt-1.5">{d.title}</h4>
                  </div>
                  <button
                    onClick={() =>
                      void onChangeBundle({ ...bundle, relatedDocs: docs.filter((x) => x.id !== d.id) })
                    }
                    className="p-1 text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                {d.description && <p className="text-slate-600">{d.description}</p>}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {d.fileId && (
                    <button
                      onClick={() => onPreviewFile(d.fileId!)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold"
                    >
                      <Paperclip className="w-3.5 h-3.5" /> {d.fileName || '파일 보기'}
                    </button>
                  )}
                  <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 cursor-pointer hover:bg-slate-50">
                    <Upload className="w-3 h-3" /> {d.fileId ? '파일 교체' : '파일 첨부'}
                    <input
                      type="file"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleAttachFileToDoc(d.id, f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. 출장 전체 첨부파일 통합함 */}
      {sub === 'all_files' && (
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => setFolderFilter('all')}
              className={`px-3 py-1 rounded-full font-semibold ${
                folderFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'
              }`}
            >
              전체 ({bundle.files.length})
            </button>
            {(Object.keys(FOLDER_LABELS) as FileFolder[]).map((folder) => {
              const cnt = bundle.files.filter((f) => f.folder === folder).length;
              return (
                <button
                  key={folder}
                  onClick={() => setFolderFilter(folder)}
                  className={`px-3 py-1 rounded-full font-semibold ${
                    folderFilter === folder ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'
                  }`}
                >
                  {FOLDER_LABELS[folder]} ({cnt})
                </button>
              );
            })}
          </div>

          {filteredFiles.length === 0 ? (
            <div className="bg-white rounded-xl border border-dashed border-slate-300 p-10 text-center text-slate-500">
              첨부된 파일이 없습니다. 여권·항공권·호텔확약서·영수증·회의록·관련자료에 첨부한 모든 파일이 여기에 자동 집계됩니다.
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
              {filteredFiles.map((f) => (
                <div key={f.id} className="p-3 flex items-center justify-between gap-3 hover:bg-slate-50">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 font-semibold">
                        {FOLDER_LABELS[f.folder]}
                      </span>
                      <span className="font-bold text-slate-900 truncate">{f.fileName}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {f.mimeType} · {formatBytes(f.sizeBytes)} · {f.createdAt.slice(0, 16).replace('T', ' ')}
                    </div>
                  </div>
                  <button
                    onClick={() => onPreviewFile(f.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold shrink-0"
                  >
                    <Paperclip className="w-3.5 h-3.5" /> 열기
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. PC 백업 & 클라우드 정리 */}
      {sub === 'pc_backup' && (
        <PcBackupPurgeTab
          bundle={bundle}
          onChangeBundle={onChangeBundle}
          onDeleteTripCompletely={onDeleteTripCompletely}
          onRefreshGlobal={onRefreshGlobal}
        />
      )}
    </div>
  );
};
