import React, { useState } from 'react';
import {
  Building2,
  CalendarPlus,
  Coffee,
  Copy,
  ExternalLink,
  MapPin,
  Paperclip,
  Pencil,
  Phone,
  Plus,
  Receipt,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { HotelReservation, TripBundle } from '../../types/trip';
import { saveFileBlob } from '../../services/storage/localDb';
import { calcTripDaysNights, formatBytes, formatCurrency, formatKrw, uid } from '../../utils/format';
import { compressImageFile } from '../../utils/imageCompress';
import { buildGoogleMapSearchUrl, buildKakaoMapSearchUrl, buildNaverMapSearchUrl } from '../../utils/mapLinks';

interface Props {
  bundle: TripBundle;
  onChangeBundle: (next: TripBundle) => Promise<void>;
  onPreviewFile: (fileId: string) => void;
}

const PAYMENT_LABELS: Record<HotelReservation['paymentMethod'], string> = {
  corporate_card: '법인카드 결제',
  personal_card: '개인카드 결제',
  company_prepaid: '회사 선결제',
  on_site: '현장 결제',
};

export const HotelReservationTab: React.FC<Props> = ({ bundle, onChangeBundle, onPreviewFile }) => {
  const hotels = bundle.hotels || [];
  const [editingId, setEditingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState('');
  const [toast, setToast] = useState('');

  const emptyForm = () => ({
    hotelName: '',
    address: '',
    phone: '',
    checkInDate: bundle.trip.startDate,
    checkInTime: '15:00',
    checkOutDate: bundle.trip.endDate,
    checkOutTime: '11:00',
    confirmationNo: '',
    roomType: '',
    breakfastIncluded: true,
    guestMemberIds: bundle.members.map((m) => m.id),
    paymentMethod: 'corporate_card' as HotelReservation['paymentMethod'],
    currency: bundle.trip.defaultCurrency || 'KRW',
    totalAmountOriginal: 0,
    exchangeRate: bundle.trip.defaultExchangeRate || 1,
    notes: '',
    pendingFile: null as File | null,
  });

  const [form, setForm] = useState(emptyForm);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2500);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.hotelName.trim()) return;

    const existing = editingId ? hotels.find((h) => h.id === editingId) : undefined;
    let fileId = existing?.fileId;
    let fileName = existing?.fileName;
    let nextFiles = [...bundle.files];

    if (form.pendingFile) {
      const processed = form.pendingFile.type.startsWith('image/')
        ? await compressImageFile(form.pendingFile)
        : { blob: form.pendingFile, mimeType: form.pendingFile.type };
      const meta = await saveFileBlob(bundle.trip.id, 'hotels', form.pendingFile.name, processed.blob);
      fileId = meta.id;
      fileName = `${form.pendingFile.name} (${formatBytes(meta.sizeBytes)})`;
      nextFiles = [...nextFiles, meta];
    }

    const totalAmountKrw = Math.round((form.totalAmountOriginal || 0) * (form.exchangeRate || 1));
    const record: HotelReservation = {
      id: editingId || uid(),
      tripId: bundle.trip.id,
      hotelName: form.hotelName.trim(),
      address: form.address.trim(),
      phone: form.phone.trim(),
      checkInDate: form.checkInDate,
      checkInTime: form.checkInTime,
      checkOutDate: form.checkOutDate,
      checkOutTime: form.checkOutTime,
      confirmationNo: form.confirmationNo.trim(),
      roomType: form.roomType.trim(),
      breakfastIncluded: form.breakfastIncluded,
      guestMemberIds: form.guestMemberIds,
      paymentMethod: form.paymentMethod,
      currency: form.currency,
      totalAmountOriginal: form.totalAmountOriginal,
      exchangeRate: form.exchangeRate,
      totalAmountKrw,
      fileId,
      fileName,
      notes: form.notes,
    };

    await onChangeBundle({
      ...bundle,
      hotels: editingId ? hotels.map((h) => (h.id === editingId ? record : h)) : [...hotels, record],
      files: nextFiles,
    });

    setEditingId(null);
    setForm(emptyForm());
  };

  const startEdit = (h: HotelReservation) => {
    setEditingId(h.id);
    setForm({
      hotelName: h.hotelName,
      address: h.address,
      phone: h.phone,
      checkInDate: h.checkInDate,
      checkInTime: h.checkInTime,
      checkOutDate: h.checkOutDate,
      checkOutTime: h.checkOutTime,
      confirmationNo: h.confirmationNo,
      roomType: h.roomType,
      breakfastIncluded: h.breakfastIncluded,
      guestMemberIds: h.guestMemberIds,
      paymentMethod: h.paymentMethod,
      currency: h.currency,
      totalAmountOriginal: h.totalAmountOriginal,
      exchangeRate: h.exchangeRate,
      notes: h.notes,
      pendingFile: null,
    });
  };

  const handleUploadVoucher = async (hotelId: string, file: File) => {
    const processed = file.type.startsWith('image/')
      ? await compressImageFile(file)
      : { blob: file, mimeType: file.type };
    const meta = await saveFileBlob(bundle.trip.id, 'hotels', file.name, processed.blob);
    await onChangeBundle({
      ...bundle,
      hotels: hotels.map((h) =>
        h.id === hotelId ? { ...h, fileId: meta.id, fileName: `${file.name} (${formatBytes(meta.sizeBytes)})` } : h
      ),
      files: [...bundle.files, meta],
    });
    notify('호텔 예약확약서 파일이 첨부되었습니다.');
  };

  const handleSyncToSchedule = async (h: HotelReservation) => {
    const checkInSched = {
      id: uid(),
      tripId: bundle.trip.id,
      date: h.checkInDate,
      startTime: h.checkInTime || '15:00',
      endTime: h.checkInTime || '15:30',
      type: 'lodging' as const,
      title: `호텔 체크인: ${h.hotelName}`,
      location: h.hotelName,
      address: h.address,
      participantIds: h.guestMemberIds,
      notes: `예약번호: ${h.confirmationNo} / ${h.roomType} / ${h.notes}`,
    };
    const checkOutSched = {
      id: uid(),
      tripId: bundle.trip.id,
      date: h.checkOutDate,
      startTime: h.checkOutTime || '11:00',
      endTime: h.checkOutTime || '11:30',
      type: 'lodging' as const,
      title: `호텔 체크아웃: ${h.hotelName}`,
      location: h.hotelName,
      address: h.address,
      participantIds: h.guestMemberIds,
      notes: `예약번호: ${h.confirmationNo}`,
    };
    await onChangeBundle({
      ...bundle,
      schedules: [...bundle.schedules, checkInSched, checkOutSched],
    });
    notify('체크인·체크아웃 일정이 [일정표]에 반영되었습니다.');
  };

  const handleAddHotelExpense = async (h: HotelReservation) => {
    const { nights } = calcTripDaysNights(h.checkInDate, h.checkOutDate);
    await onChangeBundle({
      ...bundle,
      expenses: [
        ...bundle.expenses,
        {
          id: uid(),
          tripId: bundle.trip.id,
          date: h.checkInDate,
          settlementType:
            h.paymentMethod === 'personal_card'
              ? 'personal_card'
              : h.paymentMethod === 'company_prepaid'
                ? 'company_direct'
                : 'corporate_card',
          tripMemberId: h.guestMemberIds[0] || bundle.members[0]?.id,
          category: 'lodging',
          merchant: `${h.hotelName} (${nights}박)`,
          currency: h.currency,
          amountOriginal: h.totalAmountOriginal,
          exchangeRate: h.exchangeRate,
          amountKrw: h.totalAmountKrw,
          purpose: `출장 숙박 (${h.roomType}) · 예약번호 ${h.confirmationNo}`,
          receiptStatus: h.fileId ? 'attached' : h.paymentMethod === 'company_prepaid' ? 'not_required' : 'missing',
          receiptFileId: h.fileId,
          receiptFileName: h.fileName,
          settlementStatus: 'draft',
        },
      ],
    });
    notify('숙박비가 [출장결과보고서 > 경비 정산]에 등록되었습니다.');
  };

  return (
    <div className="space-y-4">
      {toast && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs font-semibold text-emerald-800">
          {toast}
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              {editingId ? '호텔예약확약서 수정 중' : '호텔예약확약서 등록'}
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setForm(emptyForm());
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 text-slate-600"
              >
                <X className="w-3 h-3" /> 취소
              </button>
            )}
          </div>
          <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-semibold cursor-pointer hover:bg-blue-100">
            <Upload className="w-3.5 h-3.5" />
            {form.pendingFile ? `선택됨: ${form.pendingFile.name}` : '예약확약서(PDF/이미지) 첨부'}
            <input
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(e) => setForm({ ...form, pendingFile: e.target.files?.[0] || null })}
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
          <input
            required
            placeholder="호텔명 *"
            value={form.hotelName}
            onChange={(e) => setForm({ ...form, hotelName: e.target.value })}
            className="sm:col-span-2 w-full min-w-0 px-2.5 py-2 border border-slate-300 rounded-lg"
          />
          <input
            placeholder="예약번호 (Confirmation No.)"
            value={form.confirmationNo}
            onChange={(e) => setForm({ ...form, confirmationNo: e.target.value })}
            className="w-full min-w-0 px-2.5 py-2 border border-slate-300 rounded-lg"
          />
          <input
            placeholder="호텔 전화번호"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            className="w-full min-w-0 px-2.5 py-2 border border-slate-300 rounded-lg"
          />

          <input
            placeholder="호텔 주소 (지도 앱 링크용)"
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
            className="sm:col-span-2 w-full min-w-0 px-2.5 py-2 border border-slate-300 rounded-lg"
          />
          <input
            placeholder="객실 타입 (예: 트윈 금연 2실)"
            value={form.roomType}
            onChange={(e) => setForm({ ...form, roomType: e.target.value })}
            className="w-full min-w-0 px-2.5 py-2 border border-slate-300 rounded-lg"
          />
          <label className="inline-flex items-center gap-1.5 px-2.5 py-2 border border-slate-200 rounded-lg cursor-pointer bg-slate-50/60">
            <input
              type="checkbox"
              checked={form.breakfastIncluded}
              onChange={(e) => setForm({ ...form, breakfastIncluded: e.target.checked })}
            />
            조식 포함
          </label>

          <div className="sm:col-span-1 md:col-span-2 grid grid-cols-2 gap-1.5 min-w-0">
            <div className="min-w-0">
              <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">체크인 날짜</label>
              <input
                type="date"
                value={form.checkInDate}
                onChange={(e) => setForm({ ...form, checkInDate: e.target.value })}
                className="w-full min-w-0 px-2 py-1.5 border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">체크인 시각</label>
              <input
                type="time"
                value={form.checkInTime}
                onChange={(e) => setForm({ ...form, checkInTime: e.target.value })}
                className="w-full min-w-0 px-2 py-1.5 border border-slate-300 rounded-lg bg-white"
              />
            </div>
          </div>

          <div className="sm:col-span-1 md:col-span-2 grid grid-cols-2 gap-1.5 min-w-0">
            <div className="min-w-0">
              <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">체크아웃 날짜</label>
              <input
                type="date"
                value={form.checkOutDate}
                onChange={(e) => setForm({ ...form, checkOutDate: e.target.value })}
                className="w-full min-w-0 px-2 py-1.5 border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">체크아웃 시각</label>
              <input
                type="time"
                value={form.checkOutTime}
                onChange={(e) => setForm({ ...form, checkOutTime: e.target.value })}
                className="w-full min-w-0 px-2 py-1.5 border border-slate-300 rounded-lg bg-white"
              />
            </div>
          </div>

          <select
            value={form.paymentMethod}
            onChange={(e) => setForm({ ...form, paymentMethod: e.target.value as HotelReservation['paymentMethod'] })}
            className="sm:col-span-1 md:col-span-2 w-full min-w-0 px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
          >
            <option value="corporate_card">법인카드 결제</option>
            <option value="personal_card">개인카드 결제</option>
            <option value="company_prepaid">회사 선결제</option>
            <option value="on_site">현장 결제</option>
          </select>
          <div className="sm:col-span-1 md:col-span-2 grid grid-cols-[84px_1fr] gap-1.5 min-w-0">
            <select
              value={form.currency}
              onChange={(e) =>
                setForm({
                  ...form,
                  currency: e.target.value,
                  exchangeRate: e.target.value === 'KRW' ? 1 : bundle.trip.defaultExchangeRate,
                })
              }
              className="w-full min-w-0 px-2 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="KRW">KRW</option>
              <option value="JPY">JPY</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
              <option value="CNY">CNY</option>
              <option value="NOK">NOK</option>
            </select>
            <input
              type="number"
              placeholder="총 숙박비"
              value={form.totalAmountOriginal || ''}
              onChange={(e) => setForm({ ...form, totalAmountOriginal: Number(e.target.value) || 0 })}
              className="w-full min-w-0 px-2.5 py-2 border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            placeholder="체크인 유의사항, 셔틀, 보증금, 취소 기한 등 메모"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            className="flex-1 min-w-0 px-2.5 py-2 border border-slate-300 rounded-lg"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 px-5 py-2 font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800 whitespace-nowrap"
          >
            {editingId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            {editingId ? '확약서 수정 저장' : '호텔예약확약서 추가'}
          </button>
        </div>
      </form>

      {hotels.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-slate-300 p-10 text-center text-xs text-slate-500">
          등록된 호텔예약확약서가 없습니다. 상단에서 숙소 정보와 확약서(PDF/이미지)를 등록하세요.
        </div>
      ) : (
        <div className="space-y-3">
          {hotels.map((h) => {
            const { nights } = calcTripDaysNights(h.checkInDate, h.checkOutDate);
            const guestNames = h.guestMemberIds
              .map((id) => bundle.members.find((m) => m.id === id)?.nameKr)
              .filter(Boolean)
              .join(', ');
            return (
              <div key={h.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Building2 className="w-4 h-4 text-blue-700" />
                      <span className="text-base font-bold text-slate-900">{h.hotelName}</span>
                      <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 font-bold">{nights}박</span>
                      {h.breakfastIncluded && (
                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 font-semibold">
                          <Coffee className="w-3 h-3" /> 조식포함
                        </span>
                      )}
                      {h.confirmationNo && (
                        <button
                          onClick={() => {
                            void navigator.clipboard.writeText(h.confirmationNo);
                            setCopiedId(h.id);
                            setTimeout(() => setCopiedId(''), 1500);
                          }}
                          className="inline-flex items-center gap-1 font-mono bg-slate-100 hover:bg-slate-200 px-2 py-0.5 rounded"
                        >
                          예약번호: {h.confirmationNo} <Copy className="w-3 h-3" />
                          {copiedId === h.id && <span className="text-emerald-700 font-sans">복사됨</span>}
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-slate-600 mt-1">
                      {h.address && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-slate-400" /> {h.address}
                        </span>
                      )}
                      {h.phone && (
                        <a href={`tel:${h.phone}`} className="inline-flex items-center gap-1 text-blue-700 hover:underline">
                          <Phone className="w-3 h-3" /> {h.phone}
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      onClick={() => void handleSyncToSchedule(h)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-semibold hover:bg-emerald-100"
                    >
                      <CalendarPlus className="w-3.5 h-3.5" /> 일정표 반영
                    </button>
                    {h.totalAmountKrw > 0 && (
                      <button
                        onClick={() => void handleAddHotelExpense(h)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 font-semibold hover:bg-amber-100"
                      >
                        <Receipt className="w-3.5 h-3.5" /> 경비 등록
                      </button>
                    )}
                    <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 cursor-pointer hover:bg-slate-50">
                      <Upload className="w-3.5 h-3.5" /> 확약서 첨부
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadVoucher(h.id, f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {h.fileId && (
                      <button
                        onClick={() => onPreviewFile(h.fileId!)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 text-white font-semibold"
                      >
                        <Paperclip className="w-3.5 h-3.5" /> 확약서 보기
                      </button>
                    )}
                    <button onClick={() => startEdit(h)} className="p-1 text-slate-400 hover:text-blue-700">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() =>
                        void onChangeBundle({ ...bundle, hotels: hotels.filter((x) => x.id !== h.id) })
                      }
                      className="p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-slate-50 rounded-lg p-3">
                  <div>
                    <div className="text-[11px] text-slate-400">체크인</div>
                    <div className="font-bold text-slate-900">
                      {h.checkInDate} ({h.checkInTime})
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">체크아웃</div>
                    <div className="font-bold text-slate-900">
                      {h.checkOutDate} ({h.checkOutTime})
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">결제 · 총 숙박비</div>
                    <div className="font-bold text-slate-900">
                      {PAYMENT_LABELS[h.paymentMethod]} · {formatKrw(h.totalAmountKrw)}
                      {h.currency !== 'KRW' && (
                        <span className="text-slate-500 font-normal ml-1">
                          ({formatCurrency(h.totalAmountOriginal, h.currency)})
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600">
                  <div>
                    객실: <strong>{h.roomType || '-'}</strong> · 투숙객: <strong>{guestNames || '-'}</strong>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={buildGoogleMapSearchUrl(`${h.hotelName} ${h.address}`)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-700 hover:underline inline-flex items-center gap-0.5 font-semibold"
                    >
                      구글맵 <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href={buildNaverMapSearchUrl(h.hotelName)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-slate-600 hover:underline"
                    >
                      네이버
                    </a>
                    <a
                      href={buildKakaoMapSearchUrl(h.hotelName)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-slate-600 hover:underline"
                    >
                      카카오
                    </a>
                  </div>
                </div>
                {h.notes && <div className="bg-amber-50/50 border border-amber-100 rounded p-2 text-slate-700">{h.notes}</div>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
