import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Mic,
  MicOff,
  Paperclip,
  Pause,
  Play,
  Plus,
  Printer,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { MeetingMinute, TripBundle } from '../../types/trip';
import { deleteFileBlob, getFileBlob, saveFileBlob } from '../../services/storage/localDb';
import { buildMeetingAiPrompt } from '../../utils/aiPromptCopy';
import { formatBytes, formatDurationSec, uid } from '../../utils/format';
import { compressImageFile } from '../../utils/imageCompress';

interface Props {
  bundle: TripBundle;
  initialMinuteId?: string | null;
  onChangeBundle: (next: TripBundle) => Promise<void>;
  onPreviewFile: (fileId: string) => void;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const MeetingMinutesTab: React.FC<Props> = ({
  bundle,
  initialMinuteId,
  onChangeBundle,
  onPreviewFile,
}) => {
  const [selectedId, setSelectedId] = useState<string>(initialMinuteId || bundle.meetingMinutes[0]?.id || '');
  const [copied, setCopied] = useState(false);

  // 오디오 녹음 & 무료 Web Speech STT 상태
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [sttActive, setSttActive] = useState(false);
  const [sttLang, setSttLang] = useState<'ko-KR' | 'en-US' | 'ja-JP'>('ko-KR');
  const [sttStatus, setSttStatus] = useState('');
  const [audioUrl, setAudioUrl] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const speechRef = useRef<SpeechRecognitionLike | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  // 최신 bundle / current 참조 (실시간 STT 다문장 누락 방지)
  const bundleRef = useRef(bundle);
  bundleRef.current = bundle;

  const [newAction, setNewAction] = useState({ text: '', assignee: '', dueDate: '' });

  useEffect(() => {
    if (initialMinuteId) setSelectedId(initialMinuteId);
  }, [initialMinuteId]);

  const current = bundle.meetingMinutes.find((m) => m.id === selectedId) || bundle.meetingMinutes[0] || null;
  const currentIdRef = useRef(current?.id || '');
  currentIdRef.current = current?.id || '';

  useEffect(() => {
    let active = true;
    const loadAudio = async () => {
      if (!current?.audioFileId) {
        setAudioUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return '';
        });
        return;
      }
      const row = await getFileBlob(current.audioFileId);
      if (!row || !active) return;
      const url = URL.createObjectURL(row.blob);
      setAudioUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    };
    void loadAudio();
    return () => {
      active = false;
    };
  }, [current?.audioFileId]);

  const updateCurrent = async (patch: Partial<MeetingMinute>) => {
    const latest = bundleRef.current;
    const cid = currentIdRef.current;
    if (!cid) return;
    await onChangeBundle({
      ...latest,
      meetingMinutes: latest.meetingMinutes.map((m) =>
        m.id === cid ? { ...m, ...patch, updatedAt: new Date().toISOString() } : m
      ),
    });
  };

  const handleCreateManual = async () => {
    const nm: MeetingMinute = {
      id: uid(),
      tripId: bundle.trip.id,
      title: `새 회의록 (${bundle.meetingMinutes.length + 1})`,
      date: bundle.trip.startDate,
      startTime: '10:00',
      location: '',
      internalAttendeeIds: bundle.members.map((m) => m.id),
      externalAttendees: '',
      agenda: '',
      discussion: '',
      decisions: '',
      actionItems: [],
      transcript: '',
      audioBookmarks: [],
      attachments: [],
      updatedAt: new Date().toISOString(),
    };
    await onChangeBundle({ ...bundle, meetingMinutes: [...bundle.meetingMinutes, nm] });
    setSelectedId(nm.id);
  };

  const handleCreateFromSchedule = async (schedId: string) => {
    const sched = bundle.schedules.find((s) => s.id === schedId);
    if (!sched) return;
    const nm: MeetingMinute = {
      id: uid(),
      tripId: bundle.trip.id,
      scheduleId: sched.id,
      title: sched.title,
      date: sched.date,
      startTime: sched.startTime,
      location: sched.location,
      internalAttendeeIds: sched.participantIds.length ? sched.participantIds : bundle.members.map((m) => m.id),
      externalAttendees: '',
      agenda: sched.notes || '',
      discussion: '',
      decisions: '',
      actionItems: [],
      transcript: '',
      audioBookmarks: [],
      attachments: [],
      updatedAt: new Date().toISOString(),
    };
    await onChangeBundle({ ...bundle, meetingMinutes: [...bundle.meetingMinutes, nm] });
    setSelectedId(nm.id);
  };

  // 저용량 Opus 음성 녹음 시작
  const startRecording = async () => {
    if (!current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      const mr = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 24000 });
      audioChunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        const latest = bundleRef.current;
        const cid = currentIdRef.current;
        const target = latest.meetingMinutes.find((m) => m.id === cid);
        if (!target) return;
        const fileName = `meeting_${target.date}_${Date.now()}.webm`;
        const meta = await saveFileBlob(latest.trip.id, 'meetings', fileName, blob);
        await onChangeBundle({
          ...latest,
          meetingMinutes: latest.meetingMinutes.map((m) =>
            m.id === cid
              ? {
                  ...m,
                  audioFileId: meta.id,
                  audioFileName: `${fileName} (${formatBytes(meta.sizeBytes)})`,
                  audioDurationSec: elapsedSec,
                  updatedAt: new Date().toISOString(),
                }
              : m
          ),
          files: [...latest.files, meta],
        });
      };
      mr.start(1000);
      mediaRecorderRef.current = mr;
      setRecording(true);
      setPaused(false);
      setElapsedSec(0);
      timerRef.current = window.setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    } catch {
      alert('마이크 권한을 허용해 주세요. (브라우저 보안 정책상 localhost 또는 HTTPS 환경에서 지원됩니다)');
    }
  };

  const togglePauseRecording = () => {
    const mr = mediaRecorderRef.current;
    if (!mr) return;
    if (paused) {
      mr.resume();
      setPaused(false);
      timerRef.current = window.setInterval(() => setElapsedSec((p) => p + 1), 1000);
    } else {
      mr.pause();
      setPaused(true);
      if (timerRef.current) clearInterval(timerRef.current);
    }
  };

  const stopRecording = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    mediaRecorderRef.current?.stop();
    setRecording(false);
    setPaused(false);
  };

  const addBookmark = async () => {
    if (!current) return;
    const note = window.prompt(`${formatDurationSec(elapsedSec)} 시점 메모를 입력하세요`, '핵심 합의 시점');
    if (note === null) return;
    await updateCurrent({
      audioBookmarks: [...current.audioBookmarks, { id: uid(), timeSec: elapsedSec, note }],
    });
  };

  const seekAudio = (sec: number) => {
    if (audioElRef.current) {
      audioElRef.current.currentTime = sec;
      void audioElRef.current.play();
    }
  };

  // 브라우저 내장 무료 Web Speech API 실시간 받아쓰기 (다국어 + 최신 Ref 기반 누적)
  const toggleLiveStt = () => {
    if (!current) return;
    if (sttActive) {
      speechRef.current?.stop();
      setSttActive(false);
      setSttStatus('받아쓰기 중지됨');
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      setSttStatus('이 브라우저는 무료 Web Speech STT를 지원하지 않습니다. (Chrome/Edge 권장)');
      return;
    }
    const rec = new SR();
    rec.lang = sttLang;
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      let appended = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        if (ev.results[i].isFinal) {
          appended += `${ev.results[i][0].transcript.trim()}\n`;
        }
      }
      if (appended) {
        const latest = bundleRef.current;
        const cid = currentIdRef.current;
        const curMin = latest.meetingMinutes.find((m) => m.id === cid);
        if (!curMin) return;
        const nextText = `${curMin.transcript ? `${curMin.transcript}\n` : ''}${appended.trim()}`;
        void updateCurrent({ transcript: nextText });
      }
    };
    rec.onerror = (ev) => {
      setSttStatus(`음성 인식 알림: ${ev.error}`);
      setSttActive(false);
    };
    rec.onend = () => {
      setSttActive(false);
    };
    rec.start();
    speechRef.current = rec;
    setSttActive(true);
    setSttStatus(`무료 실시간 받아쓰기 진행 중 (${sttLang})...`);
  };

  const handleUploadAudio = async (file: File) => {
    if (!current) return;
    const meta = await saveFileBlob(bundle.trip.id, 'meetings', file.name, file);
    await onChangeBundle({
      ...bundle,
      meetingMinutes: bundle.meetingMinutes.map((m) =>
        m.id === current.id
          ? { ...m, audioFileId: meta.id, audioFileName: `${file.name} (${formatBytes(meta.sizeBytes)})` }
          : m
      ),
      files: [...bundle.files, meta],
    });
  };

  const handleDeleteAudioOnly = async () => {
    if (!current?.audioFileId) return;
    if (!window.confirm('텍스트 회의록은 유지하고 원본 음성 파일만 삭제해 용량을 절약할까요?')) return;
    const targetId = current.audioFileId;
    await deleteFileBlob(targetId);
    await onChangeBundle({
      ...bundle,
      meetingMinutes: bundle.meetingMinutes.map((m) =>
        m.id === current.id ? { ...m, audioFileId: undefined, audioFileName: undefined, audioDurationSec: undefined } : m
      ),
      files: bundle.files.filter((f) => f.id !== targetId),
    });
  };

  const handleUploadAttachment = async (file: File) => {
    if (!current) return;
    const processed = file.type.startsWith('image/')
      ? await compressImageFile(file)
      : { blob: file, mimeType: file.type };
    const meta = await saveFileBlob(bundle.trip.id, 'meetings', file.name, processed.blob);
    await onChangeBundle({
      ...bundle,
      meetingMinutes: bundle.meetingMinutes.map((m) =>
        m.id === current.id
          ? {
              ...m,
              attachments: [...m.attachments, { fileId: meta.id, fileName: `${file.name} (${formatBytes(meta.sizeBytes)})` }],
            }
          : m
      ),
      files: [...bundle.files, meta],
    });
  };

  const handleCopyAiPrompt = async () => {
    if (!current) return;
    const prompt = buildMeetingAiPrompt(current, bundle.members);
    await navigator.clipboard.writeText(prompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const unlinkedMeetingSchedules = bundle.schedules.filter(
    (s) => s.type === 'meeting' && !bundle.meetingMinutes.some((m) => m.scheduleId === s.id)
  );

  const internalNamesText = current
    ? current.internalAttendeeIds
        .map((id) => bundle.members.find((m) => m.id === id))
        .filter(Boolean)
        .map((m) => `${m!.nameKr}(${m!.rank})`)
        .join(', ')
    : '';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* 좌측 회의록 목록 */}
      <div className="lg:col-span-4 space-y-3 no-print">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">회의별 회의록 ({bundle.meetingMinutes.length})</h3>
          <button
            onClick={() => void handleCreateManual()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
          >
            <Plus className="w-3.5 h-3.5" /> 새 회의록
          </button>
        </div>

        {unlinkedMeetingSchedules.length > 0 && (
          <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 space-y-1.5 text-xs">
            <div className="font-bold text-indigo-900">일정 연동 가능 회의 ({unlinkedMeetingSchedules.length})</div>
            {unlinkedMeetingSchedules.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-2 bg-white rounded-lg p-2">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800 truncate">{s.title}</div>
                  <div className="text-[11px] text-slate-500">
                    {s.date} {s.startTime}
                  </div>
                </div>
                <button
                  onClick={() => void handleCreateFromSchedule(s.id)}
                  className="px-2 py-1 rounded bg-indigo-600 text-white font-semibold shrink-0"
                >
                  생성
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2">
          {bundle.meetingMinutes.map((m) => (
            <div
              key={m.id}
              onClick={() => setSelectedId(m.id)}
              className={`rounded-xl border p-3 cursor-pointer transition text-xs ${
                current?.id === m.id
                  ? 'bg-blue-50 border-blue-500'
                  : 'bg-white border-slate-200 hover:border-blue-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="font-bold text-slate-900 text-sm">{m.title}</div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (window.confirm('이 회의록을 삭제할까요?')) {
                      void onChangeBundle({
                        ...bundle,
                        meetingMinutes: bundle.meetingMinutes.filter((x) => x.id !== m.id),
                      });
                    }
                  }}
                  className="p-1 text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="text-slate-500 mt-1">
                {m.date} {m.startTime} · {m.location || '장소 미기재'}
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {m.audioFileId && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                    음성첨부
                  </span>
                )}
                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px]">
                  후속조치 {m.actionItems.length}건
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 우측 회의록 편집기 (음성 + 문자 + A4 인쇄) */}
      <div className="lg:col-span-8">
        {!current ? (
          <div className="bg-white rounded-xl border border-dashed border-slate-300 p-12 text-center text-sm text-slate-500 no-print">
            좌측에서 회의록을 선택하거나 [새 회의록]을 생성해 주세요.
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 p-5 print-container space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-slate-900 pb-3">
              <div className="flex-1 min-w-[200px]">
                <div className="hidden print-only text-[11px] text-slate-500 mb-0.5">출장 회의록 · {bundle.trip.title}</div>
                <input
                  value={current.title}
                  onChange={(e) => void updateCurrent({ title: e.target.value })}
                  className="no-print text-lg font-bold text-slate-900 w-full focus:outline-none border-b border-transparent focus:border-blue-500"
                />
                <h2 className="hidden print-only text-lg font-extrabold text-slate-900">{current.title}</h2>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 no-print">
                <button
                  onClick={() => void handleCopyAiPrompt()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-50 text-purple-800 border border-purple-200 font-semibold hover:bg-purple-100"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
                  {copied ? '복사됨!' : 'AI 요약 프롬프트'}
                </button>
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800"
                >
                  <Printer className="w-3.5 h-3.5" /> A4 인쇄/PDF
                </button>
              </div>
            </div>

            {/* 인쇄용 메타 요약 표 */}
            <table className="hidden print-only w-full border-collapse border border-slate-300 text-xs">
              <tbody>
                <tr>
                  <th className="bg-slate-50 border border-slate-300 px-2.5 py-1.5 w-24 text-left">일시</th>
                  <td className="border border-slate-300 px-2.5 py-1.5">{current.date} {current.startTime}</td>
                  <th className="bg-slate-50 border border-slate-300 px-2.5 py-1.5 w-24 text-left">장소</th>
                  <td className="border border-slate-300 px-2.5 py-1.5">{current.location || '-'}</td>
                </tr>
                <tr>
                  <th className="bg-slate-50 border border-slate-300 px-2.5 py-1.5 text-left">내부 참석자</th>
                  <td className="border border-slate-300 px-2.5 py-1.5">{internalNamesText || '-'}</td>
                  <th className="bg-slate-50 border border-slate-300 px-2.5 py-1.5 text-left">외부 참석자</th>
                  <td className="border border-slate-300 px-2.5 py-1.5">{current.externalAttendees || '-'}</td>
                </tr>
              </tbody>
            </table>

            {/* 화면용 메타데이터 */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 no-print">
              <input
                type="date"
                value={current.date}
                onChange={(e) => void updateCurrent({ date: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                type="time"
                value={current.startTime}
                onChange={(e) => void updateCurrent({ startTime: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="회의 장소"
                value={current.location}
                onChange={(e) => void updateCurrent({ location: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>

            {/* 참석자 (화면용) */}
            <div className="space-y-2 no-print">
              <div className="font-semibold text-slate-700">내부 참석자 (출장자 명단)</div>
              <div className="flex flex-wrap gap-2">
                {bundle.members.map((mem) => {
                  const checked = current.internalAttendeeIds.includes(mem.id);
                  return (
                    <label
                      key={mem.id}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border cursor-pointer ${
                        checked ? 'bg-blue-50 border-blue-400 text-blue-900 font-semibold' : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = checked
                            ? current.internalAttendeeIds.filter((id) => id !== mem.id)
                            : [...current.internalAttendeeIds, mem.id];
                          void updateCurrent({ internalAttendeeIds: next });
                        }}
                      />
                      {mem.nameKr} ({mem.rank})
                    </label>
                  );
                })}
              </div>
              <input
                placeholder="외부 참석자 (예: 타나카 CTO, 사토 아키텍트)"
                value={current.externalAttendees}
                onChange={(e) => void updateCurrent({ externalAttendees: e.target.value })}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>

            {/* 음성 기록 모드 (무료 저용량 Opus + 다국어 Web Speech STT) */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3 no-print">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Mic className="w-4 h-4 text-rose-600" />
                  음성 회의록 (저용량 Opus 녹음 + 무료 실시간 STT)
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {!recording ? (
                    <button
                      onClick={() => void startRecording()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700"
                    >
                      <Mic className="w-3.5 h-3.5" /> 녹음 시작
                    </button>
                  ) : (
                    <>
                      <span className="font-mono font-bold text-rose-700 px-2">{formatDurationSec(elapsedSec)}</span>
                      <button
                        onClick={togglePauseRecording}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500 text-white font-semibold"
                      >
                        {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                        {paused ? '재개' : '일시정지'}
                      </button>
                      <button
                        onClick={() => void addBookmark()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300"
                      >
                        <Bookmark className="w-3.5 h-3.5" /> 북마크
                      </button>
                      <button
                        onClick={stopRecording}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white font-semibold"
                      >
                        <Square className="w-3.5 h-3.5" /> 저장
                      </button>
                    </>
                  )}
                  <select
                    value={sttLang}
                    onChange={(e) => setSttLang(e.target.value as 'ko-KR' | 'en-US' | 'ja-JP')}
                    className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white"
                    title="실시간 받아쓰기 언어"
                  >
                    <option value="ko-KR">한국어</option>
                    <option value="en-US">English</option>
                    <option value="ja-JP">日本語</option>
                  </select>
                  <button
                    onClick={toggleLiveStt}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-semibold ${
                      sttActive
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {sttActive ? <MicOff className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {sttActive ? 'STT 중지' : '무료 STT'}
                  </button>
                  <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 cursor-pointer hover:bg-slate-100">
                    <Upload className="w-3.5 h-3.5" /> 음성 업로드
                    <input
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadAudio(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>
              {sttStatus && <div className="text-[11px] text-emerald-700 font-medium">{sttStatus}</div>}

              {audioUrl && (
                <div className="bg-white rounded-lg border border-slate-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex-1 space-y-1">
                    <div className="text-[11px] text-slate-500">{current.audioFileName}</div>
                    <audio ref={audioElRef} controls src={audioUrl} className="w-full h-8" />
                  </div>
                  <button
                    onClick={() => void handleDeleteAudioOnly()}
                    className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 font-semibold shrink-0"
                  >
                    음성만 삭제 (용량 절약)
                  </button>
                </div>
              )}

              {current.audioBookmarks.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {current.audioBookmarks.map((bm) => (
                    <button
                      key={bm.id}
                      type="button"
                      onClick={() => seekAudio(bm.timeSec)}
                      className="px-2 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 text-[11px]"
                      title="클릭하여 해당 시점 재생"
                    >
                      ⏱ {formatDurationSec(bm.timeSec)} {bm.note}
                    </button>
                  ))}
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">음성 받아쓰기(STT) / 녹취 텍스트</label>
                <textarea
                  rows={3}
                  value={current.transcript}
                  onChange={(e) => void updateCurrent({ transcript: e.target.value })}
                  placeholder="무료 실시간 STT를 켜거나 직접 음성 녹취 내용을 입력/붙여넣기 하세요"
                  className="w-full p-2.5 border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>

            {/* 문자 작성 모드 (화면 편집 + 인쇄 전용 비잘림 뷰) */}
            <div className="space-y-3">
              <div>
                <label className="block font-bold text-slate-800 mb-1">1. 회의 안건</label>
                <textarea
                  rows={2}
                  value={current.agenda}
                  onChange={(e) => void updateCurrent({ agenda: e.target.value })}
                  className="no-print w-full p-2.5 border border-slate-300 rounded-lg"
                />
                <div className="hidden print-only whitespace-pre-wrap border border-slate-300 p-2.5 rounded">
                  {current.agenda || '-'}
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1">2. 주요 논의 내용</label>
                <textarea
                  rows={4}
                  value={current.discussion}
                  onChange={(e) => void updateCurrent({ discussion: e.target.value })}
                  className="no-print w-full p-2.5 border border-slate-300 rounded-lg"
                />
                <div className="hidden print-only whitespace-pre-wrap border border-slate-300 p-2.5 rounded">
                  {current.discussion || '-'}
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1">3. 결정 사항 (결과보고서에 자동 취합)</label>
                <textarea
                  rows={3}
                  value={current.decisions}
                  onChange={(e) => void updateCurrent({ decisions: e.target.value })}
                  className="no-print w-full p-2.5 border border-slate-300 rounded-lg"
                />
                <div className="hidden print-only whitespace-pre-wrap border border-slate-300 p-2.5 rounded">
                  {current.decisions || '-'}
                </div>
              </div>
            </div>

            {/* Action Items */}
            <div className="space-y-2">
              <div className="font-bold text-slate-800">4. 후속 조치 (Action Items)</div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 no-print">
                <input
                  placeholder="후속 조치 내용"
                  value={newAction.text}
                  onChange={(e) => setNewAction({ ...newAction, text: e.target.value })}
                  className="sm:col-span-6 px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
                <input
                  list="minute-assignees"
                  placeholder="담당자"
                  value={newAction.assignee}
                  onChange={(e) => setNewAction({ ...newAction, assignee: e.target.value })}
                  className="sm:col-span-3 px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
                <datalist id="minute-assignees">
                  {bundle.members.map((m) => (
                    <option key={m.id} value={`${m.nameKr} ${m.rank}`} />
                  ))}
                </datalist>
                <input
                  type="date"
                  value={newAction.dueDate}
                  onChange={(e) => setNewAction({ ...newAction, dueDate: e.target.value })}
                  className="sm:col-span-2 px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newAction.text.trim()) return;
                    void updateCurrent({
                      actionItems: [...current.actionItems, { id: uid(), ...newAction, done: false }],
                    });
                    setNewAction({ text: '', assignee: '', dueDate: '' });
                  }}
                  className="sm:col-span-1 py-1.5 rounded-lg bg-blue-700 text-white font-semibold"
                >
                  추가
                </button>
              </div>
              <div className="space-y-1.5">
                {current.actionItems.map((ai) => (
                  <div key={ai.id} className="flex items-center justify-between gap-2 bg-slate-50 rounded-lg px-3 py-2 border border-slate-200">
                    <label className="flex items-center gap-2 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={ai.done}
                        onChange={() =>
                          void updateCurrent({
                            actionItems: current.actionItems.map((x) => (x.id === ai.id ? { ...x, done: !x.done } : x)),
                          })
                        }
                      />
                      <span className={ai.done ? 'line-through text-slate-400' : 'text-slate-800 font-medium'}>
                        {ai.text}
                      </span>
                    </label>
                    <span className="text-slate-500">
                      {ai.assignee || '담당미정'} {ai.dueDate && `(~${ai.dueDate})`}
                    </span>
                    <button
                      onClick={() =>
                        void updateCurrent({ actionItems: current.actionItems.filter((x) => x.id !== ai.id) })
                      }
                      className="text-slate-400 hover:text-red-600 no-print"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* 회의 자료 / 명함 / 화이트보드 사진 첨부 */}
            <div className="pt-2 border-t border-slate-100 space-y-2 no-print">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800">회의 자료 · 화이트보드 · 명함 첨부 (자동 압축)</span>
                <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 cursor-pointer hover:bg-slate-50">
                  <Upload className="w-3.5 h-3.5" /> 파일/사진 추가
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadAttachment(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                {current.attachments.map((att) => (
                  <button
                    key={att.fileId}
                    onClick={() => onPreviewFile(att.fileId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-medium"
                  >
                    <Paperclip className="w-3.5 h-3.5" />
                    {att.fileName}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
