/**
 * 클라이언트 측 이미지 자동 리사이징·압축 및 회전 보정 (Supabase Free 1GB 용량 절약)
 * 목표: 최대 폭/높이 1400px, 파일 크기 150~300KB 이하
 */
export async function compressImageFile(
  file: Blob,
  options?: { maxDimension?: number; quality?: number; rotateDeg?: number }
): Promise<{ blob: Blob; width: number; height: number; mimeType: string }> {
  const maxDimension = options?.maxDimension ?? 1400;
  let quality = options?.quality ?? 0.78;
  const rotateDeg = ((options?.rotateDeg ?? 0) % 360 + 360) % 360;

  if (!file.type.startsWith('image/')) {
    return { blob: file, width: 0, height: 0, mimeType: file.type || 'application/octet-stream' };
  }

  const img = await loadImageFromBlob(file);
  let targetW = img.naturalWidth;
  let targetH = img.naturalHeight;

  if (targetW > maxDimension || targetH > maxDimension) {
    const ratio = Math.min(maxDimension / targetW, maxDimension / targetH);
    targetW = Math.round(targetW * ratio);
    targetH = Math.round(targetH * ratio);
  }

  const swapAxes = rotateDeg === 90 || rotateDeg === 270;
  const canvas = document.createElement('canvas');
  canvas.width = swapAxes ? targetH : targetW;
  canvas.height = swapAxes ? targetW : targetH;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { blob: file, width: targetW, height: targetH, mimeType: file.type };
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotateDeg * Math.PI) / 180);
  ctx.drawImage(img, -targetW / 2, -targetH / 2, targetW, targetH);
  ctx.restore();

  const mimeType = 'image/jpeg';
  let resultBlob = await canvasToBlob(canvas, mimeType, quality);

  // 300KB 초과 시 단계적 품질 하향
  while (resultBlob.size > 300 * 1024 && quality > 0.45) {
    quality = Number((quality - 0.1).toFixed(2));
    resultBlob = await canvasToBlob(canvas, mimeType, quality);
  }

  return {
    blob: resultBlob,
    width: canvas.width,
    height: canvas.height,
    mimeType,
  };
}

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('이미지 압축 변환에 실패했습니다.'));
      },
      mimeType,
      quality
    );
  });
}
