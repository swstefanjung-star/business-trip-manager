import React, { useEffect, useState } from 'react';
import { Download, RotateCw, X } from 'lucide-react';
import { getFileBlob, saveFileBlob } from '../../services/storage/localDb';
import { compressImageFile } from '../../utils/imageCompress';
import { formatBytes } from '../../utils/format';

interface Props {
  fileId: string | null;
  onClose: () => void;
  onRotated?: () => void;
}

export const FilePreviewModal: React.FC<Props> = ({ fileId, onClose, onRotated }) => {
  const [url, setUrl] = useState<string>('');
  const [fileName, setFileName] = useState<string>('');
  const [mimeType, setMimeType] = useState<string>('');
  const [sizeBytes, setSizeBytes] = useState<number>(0);
  const [rotating, setRotating] = useState(false);

  const load = async (id: string) => {
    const row = await getFileBlob(id);
    if (!row) return;
    setFileName(row.fileName);
    setMimeType(row.mimeType);
    setSizeBytes(row.sizeBytes);
    const objUrl = URL.createObjectURL(row.blob);
    setUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return objUrl;
    });
  };

  useEffect(() => {
    if (!fileId) return;
    void load(fileId);
    return () => {
      setUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return '';
      });
    };
  }, [fileId]);

  if (!fileId) return null;

  const handleRotate = async () => {
    if (!fileId || !mimeType.startsWith('image/')) return;
    setRotating(true);
    try {
      const row = await getFileBlob(fileId);
      if (!row) return;
      const rotated = await compressImageFile(row.blob, { rotateDeg: 90 });
      await saveFileBlob(row.tripId, row.folder, row.fileName, rotated.blob, row.id);
      await load(fileId);
      onRotated?.();
    } finally {
      setRotating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4 no-print">
      <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
          <div className="min-w-0">
            <h3 className="font-semibold text-slate-900 truncate">{fileName || '첨부파일 미리보기'}</h3>
            <p className="text-xs text-slate-500">
              {mimeType} · {formatBytes(sizeBytes)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {mimeType.startsWith('image/') && (
              <button
                onClick={handleRotate}
                disabled={rotating}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 hover:bg-slate-50"
              >
                <RotateCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
                90° 회전
              </button>
            )}
            {url && (
              <a
                href={url}
                download={fileName}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700"
              >
                <Download className="w-3.5 h-3.5" />
                저장
              </a>
            )}
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto p-4 bg-slate-100 flex items-center justify-center">
          {!url ? (
            <p className="text-sm text-slate-500">파일을 불러오는 중...</p>
          ) : mimeType.startsWith('image/') ? (
            <img src={url} alt={fileName} className="max-h-[72vh] max-w-full object-contain rounded shadow bg-white" />
          ) : mimeType.startsWith('audio/') ? (
            <audio controls src={url} className="w-full max-w-md" />
          ) : mimeType === 'application/pdf' ? (
            <iframe src={url} title={fileName} className="w-full h-[72vh] rounded border bg-white" />
          ) : (
            <p className="text-sm text-slate-600">미리보기를 지원하지 않는 형식입니다. 상단 저장 버튼으로 다운로드하세요.</p>
          )}
        </div>
      </div>
    </div>
  );
};
