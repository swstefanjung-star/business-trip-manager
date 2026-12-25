import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudDownload,
  CloudOff,
  CloudUpload,
  Copy,
  ExternalLink,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  checkGoogleOAuthEnabled,
  clearSupabaseConfig,
  getSupabaseClient,
  getSupabaseConfig,
  saveSupabaseConfig,
  signInWithGoogle,
  signInWithMagicLink,
} from '../../services/storage/supabaseClient';
import {
  AiKeyStatus,
  deleteUserGeminiApiKey,
  getAiParseStatus,
  saveUserGeminiApiKey,
} from '../../services/ai/aiParseService';
import {
  GmailSyncStatus,
  buildAppsScriptBridgeCode,
  deleteGmailBridgeConfig,
  generateBridgeSecretToken,
  getGmailSyncStatus,
  saveGmailBridgeConfig,
  triggerGmailSyncNow,
} from '../../services/gmail/gmailSyncService';
import { pullAllFromSupabase, pushAllLocalToSupabase } from '../../services/storage/supabaseSync';
import { buildGmailInboxUrl, getCollectionEmail, saveCollectionEmail } from '../../utils/emailParser';

interface Props {
  onSynced?: () => Promise<void>;
}

export const CloudSettingsView: React.FC<Props> = ({ onSynced }) => {
  const initial = getSupabaseConfig();
  const [url, setUrl] = useState(initial.url);
  const [anonKey, setAnonKey] = useState(initial.anonKey);
  const [showKeyConfig, setShowKeyConfig] = useState(!Boolean(initial.url && initial.anonKey));
  const [statusMsg, setStatusMsg] = useState('');
  const [syncMsg, setSyncMsg] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [email, setEmail] = useState(getCollectionEmail());
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwMsg, setPwMsg] = useState('');
  const [signedInEmail, setSignedInEmail] = useState<string>('');
  const [collectionEmail, setCollectionEmail] = useState(getCollectionEmail());
  const [emailSavedMsg, setEmailSavedMsg] = useState('');
  const [googleEnabled, setGoogleEnabled] = useState<boolean | null>(null);
  const [showGoogleGuide, setShowGoogleGuide] = useState(false);
  const [copiedCb, setCopiedCb] = useState(false);
  const [aiStatus, setAiStatus] = useState<AiKeyStatus | null>(null);
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [aiSaving, setAiSaving] = useState(false);
  const [aiMsg, setAiMsg] = useState('');

  // Gmail 실시간 자동 동기화 (Apps Script 브릿지) 상태
  const [gmailStatus, setGmailStatus] = useState<GmailSyncStatus | null>(null);
  const [bridgeUrlInput, setBridgeUrlInput] = useState('');
  const [bridgeSecretInput, setBridgeSecretInput] = useState(() => {
    try {
      const saved = sessionStorage.getItem('tripflow_pending_bridge_token');
      if (saved && saved.length >= 16) return saved;
      const fresh = generateBridgeSecretToken();
      sessionStorage.setItem('tripflow_pending_bridge_token', fresh);
      return fresh;
    } catch {
      return generateBridgeSecretToken();
    }
  });
  const [showBridgeSetup, setShowBridgeSetup] = useState(false);
  const [showBridgeCode, setShowBridgeCode] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [gmailBusy, setGmailBusy] = useState(false);
  const [gmailMsg, setGmailMsg] = useState('');

  const refreshAuth = async () => {
    const client = getSupabaseClient();
    if (!client) {
      setSignedInEmail('');
      setAiStatus(null);
      setGmailStatus(null);
      return;
    }
    const { data } = await client.auth.getUser();
    const em = data.user?.email || '';
    setSignedInEmail(em);
    if (em) {
      const [st, gSt] = await Promise.all([getAiParseStatus(), getGmailSyncStatus()]);
      setAiStatus(st);
      setGmailStatus(gSt);
    } else {
      setAiStatus(null);
      setGmailStatus(null);
    }
  };

  useEffect(() => {
    void refreshAuth();
    void checkGoogleOAuthEnabled().then((ok) => setGoogleEnabled(ok));
  }, []);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    saveSupabaseConfig({ url, anonKey });
    setStatusMsg('Supabase Free 연결 정보가 저장되었습니다.');
    setShowKeyConfig(false);
    void refreshAuth();
  };

  const handleClear = () => {
    clearSupabaseConfig();
    setUrl('');
    setAnonKey('');
    setSignedInEmail('');
    setShowKeyConfig(true);
    setStatusMsg('로컬(IndexedDB) 단독 모드로 전환되었습니다.');
  };

  const handleSignIn = async (mode: 'login' | 'signup') => {
    const client = getSupabaseClient();
    if (!client) {
      setStatusMsg('먼저 아래 [Supabase 프로젝트 연결 설정]을 저장해 주세요.');
      return;
    }
    if (!email.trim() || password.length < 6) {
      setStatusMsg('이메일과 6자 이상 비밀번호를 입력해 주세요.');
      return;
    }
    setStatusMsg('');
    const fn =
      mode === 'login'
        ? client.auth.signInWithPassword({ email: email.trim(), password })
        : client.auth.signUp({ email: email.trim(), password });
    const { error } = await fn;
    if (error) {
      setStatusMsg(`인증 실패: ${error.message}`);
    } else if (mode === 'login') {
      setPassword('');
      setStatusMsg('로그인 성공! 클라우드에 등록된 출장 데이터를 자동으로 불러오는 중...');
      await refreshAuth();
      setSyncing(true);
      try {
        const res = await pullAllFromSupabase();
        setSyncMsg(res.message);
        if (res.ok && onSynced) await onSynced();
      } finally {
        setSyncing(false);
      }
    } else {
      setStatusMsg('가입 요청 완료! 메일함에서 인증 링크를 1회 누른 뒤 [로그인]을 눌러 주세요.');
      void refreshAuth();
    }
  };

  const handleGoogleLogin = async () => {
    setStatusMsg('');
    if (googleEnabled === false) {
      setShowGoogleGuide(true);
      setStatusMsg(
        'Supabase 프로젝트에서 Google 로그인을 1회 켜야 합니다. 아래 안내대로 설정하거나, 지금 바로 [Gmail 1클릭 로그인 링크]를 사용하세요.'
      );
      return;
    }
    setSyncing(true);
    try {
      const res = await signInWithGoogle();
      if (!res.ok) {
        if (res.error?.toLowerCase().includes('provider') || res.error?.toLowerCase().includes('unsupported')) {
          setShowGoogleGuide(true);
        }
        setStatusMsg(`Google 로그인 실패: ${res.error}`);
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleMagicLinkLogin = async () => {
    const target = (email || collectionEmail).trim();
    if (!target) {
      setStatusMsg('로그인 링크를 받을 이메일 주소를 입력해 주세요.');
      return;
    }
    setSyncing(true);
    setStatusMsg('');
    try {
      const res = await signInWithMagicLink(target);
      if (!res.ok) {
        setStatusMsg(`로그인 링크 발송 실패: ${res.error}`);
      } else {
        setStatusMsg(
          `✅ ${target} 메일함으로 [1클릭 로그인 링크]를 보냈습니다! 메일에서 버튼을 누르면 비밀번호 없이 자동 로그인·유지됩니다.`
        );
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const client = getSupabaseClient();
    if (!client) return;
    if (newPassword.length < 6) {
      setPwMsg('새 비밀번호는 6자 이상으로 입력해 주세요.');
      return;
    }
    const { error } = await client.auth.updateUser({ password: newPassword });
    if (error) {
      setPwMsg(`비밀번호 변경 실패: ${error.message}`);
    } else {
      setNewPassword('');
      setPwMsg('비밀번호가 변경되었습니다.');
      setTimeout(() => setPwMsg(''), 4000);
    }
  };

  const handleSignOut = async () => {
    const client = getSupabaseClient();
    if (client) await client.auth.signOut();
    setSignedInEmail('');
    setStatusMsg('로그아웃되었습니다.');
  };

  const handlePushAll = async () => {
    setSyncing(true);
    setSyncMsg('모든 출장 데이터 및 첨부파일을 클라우드에 업로드하는 중...');
    try {
      const res = await pushAllLocalToSupabase();
      setSyncMsg(res.message);
    } finally {
      setSyncing(false);
    }
  };

  const handlePullAll = async () => {
    setSyncing(true);
    setSyncMsg('클라우드에서 전체 출장 데이터 및 첨부파일을 내려받는 중...');
    try {
      const res = await pullAllFromSupabase();
      setSyncMsg(res.message);
      if (res.ok && onSynced) await onSynced();
    } finally {
      setSyncing(false);
    }
  };

  const connected = Boolean(url && anonKey);

  return (
    <div className="space-y-5 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">클라우드·Gmail 연동</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          처음 1회만 로그인하면 PC·모바일에 유지되며, 등록된 출장·제수당·영수증이 자동 동기화됩니다.
        </p>
      </div>

      {/* 1. 최상단: 클라우드 로그인 & 즉시 양방향 동기화 */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            클라우드 계정 로그인 · 자동 동기화
          </div>
          {signedInEmail ? (
            <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" /> {signedInEmail} 연결됨
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
              로그인 필요
            </span>
          )}
        </div>

        {signedInEmail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => void handlePullAll()}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                <CloudDownload className="w-4 h-4" />
                클라우드 → 이 기기 불러오기 (Pull)
              </button>
              <button
                onClick={() => void handlePushAll()}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-50"
              >
                <CloudUpload className="w-4 h-4" />
                이 기기 → 클라우드 저장 (Push)
              </button>
              <button
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 hover:bg-slate-50 ml-auto"
              >
                <LogOut className="w-3.5 h-3.5" />
                로그아웃
              </button>
            </div>

            {syncMsg && (
              <div className="text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                {syncMsg}
              </div>
            )}

            {/* 비밀번호 변경 */}
            <form
              onSubmit={(e) => void handleChangePassword(e)}
              className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs"
            >
              <Lock className="w-3.5 h-3.5 text-slate-500" />
              <span className="font-semibold text-slate-700">비밀번호 변경:</span>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="새 비밀번호 (6자 이상)"
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg w-48"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-white font-semibold hover:bg-slate-900"
              >
                변경 저장
              </button>
              {pwMsg && <span className="text-emerald-700 font-semibold">{pwMsg}</span>}
            </form>
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* 1) Google 원클릭 로그인 + 비밀번호 없는 Gmail 1클릭 로그인 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => void handleGoogleLogin()}
                disabled={syncing}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs font-bold shadow-xs hover:bg-slate-50 active:scale-[0.99] transition disabled:opacity-50"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                Google 계정으로 간편 로그인
                {googleEnabled === false && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                    설정 필요
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleMagicLinkLogin()}
                disabled={syncing}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-700 text-white text-xs font-bold shadow-xs hover:bg-emerald-800 active:scale-[0.99] transition disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4 shrink-0" />
                비밀번호 없이 Gmail 로그인 링크 받기
              </button>
            </div>

            {showGoogleGuide && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-950 space-y-2">
                <div className="font-bold">Google 1초 로그인 활성화 (최초 1회만 설정)</div>
                <ol className="list-decimal list-inside space-y-1 text-[11px] text-amber-900">
                  <li>Google Cloud Console → API 및 서비스 → OAuth 클라이언트 ID(웹 앱) 생성</li>
                  <li>
                    승인된 리디렉션 URI에 아래 주소 등록:
                    <div className="mt-1 flex items-center gap-1.5">
                      <code className="flex-1 bg-white border border-amber-300 rounded px-2 py-1 font-mono text-[10px] break-all">
                        {url ? `${url.replace(/\/+$/, '')}/auth/v1/callback` : 'https://<PROJECT_REF>.supabase.co/auth/v1/callback'}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          const cb = url ? `${url.replace(/\/+$/, '')}/auth/v1/callback` : '';
                          if (cb) {
                            void navigator.clipboard.writeText(cb);
                            setCopiedCb(true);
                            setTimeout(() => setCopiedCb(false), 2000);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-amber-300 font-bold hover:bg-amber-100 shrink-0"
                      >
                        <Copy className="w-3 h-3" /> {copiedCb ? '복사됨' : '복사'}
                      </button>
                    </div>
                  </li>
                  <li>Supabase Dashboard → Authentication → Providers → Google 켜고 Client ID/Secret 저장</li>
                </ol>
                <div className="text-[11px] text-emerald-900 font-semibold">
                  💡 지금 당장 비밀번호 없이 로그인하려면 위의 <strong>[Gmail 로그인 링크 받기]</strong>를 누르세요! 한 번 누르면 이후 자동 로그인이 유지됩니다.
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <div className="h-px bg-slate-200 flex-1" />
              <span>또는 이메일 · 비밀번호 로그인 (1회 로그인 후 자동 유지)</span>
              <div className="h-px bg-slate-200 flex-1" />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSignIn('login');
              }}
              className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs"
            >
              <input
                type="email"
                name="email"
                autoComplete="email"
                placeholder="이메일"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="px-3 py-2.5 border border-slate-300 rounded-lg"
              />
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                placeholder="비밀번호 (6자 이상)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="px-3 py-2.5 border border-slate-300 rounded-lg"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={syncing}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2.5 font-bold rounded-lg bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  <LogIn className="w-3.5 h-3.5" /> 로그인
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignIn('signup')}
                  disabled={syncing}
                  className="px-3 py-2.5 font-medium rounded-lg border border-slate-300 hover:bg-slate-50"
                >
                  가입
                </button>
              </div>
            </form>
            {statusMsg && (
              <div className="text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                {statusMsg}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 1.5. AI 비정형 영수증·일정표 판독 (Gemini API 키 · Supabase 서버 안전 보관) */}
      <div className="bg-white rounded-xl border border-indigo-200 p-4 sm:p-5 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
            <Sparkles className="w-4 h-4 text-indigo-700" />
            AI 비정형 영수증 · 일정표 판독 (Gemini)
          </div>
          {aiStatus?.configured ? (
            <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              연동됨 ({aiStatus.model || 'gemini-helium'})
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 font-semibold">
              미연동
            </span>
          )}
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          무료 Gemini API 키를 <strong>1회만 저장</strong>하면 Supabase 비공개 서버 금고에 안전하게 보관되며, PC·모바일 어디서든{' '}
          <strong>영수증 사진 자동 판독</strong>과 <strong>비정형 일정표 자동 등록</strong>을 바로 쓸 수 있습니다.
        </p>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 font-bold hover:bg-indigo-100"
          >
            1단계: Google AI Studio 무료 키 발급 열기 <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        {signedInEmail ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!geminiKeyInput.trim()) return;
              setAiSaving(true);
              setAiMsg('');
              try {
                const st = await saveUserGeminiApiKey(geminiKeyInput.trim());
                setAiStatus(st);
                setGeminiKeyInput('');
                setAiMsg('✅ Gemini API 키가 Supabase 서버 금고에 안전하게 저장되었습니다! 이제 영수증·일정표 AI 판독을 바로 사용할 수 있습니다.');
              } catch (err) {
                setAiMsg(`저장 실패: ${err instanceof Error ? err.message : String(err)}`);
              } finally {
                setAiSaving(false);
              }
            }}
            className="space-y-2 text-xs"
          >
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="password"
                value={geminiKeyInput}
                onChange={(e) => setGeminiKeyInput(e.target.value)}
                placeholder={
                  aiStatus?.configured
                    ? '새 Gemini API 키로 교체할 경우에만 입력 (AIza...)'
                    : '2단계: 발급받은 Gemini API 키 붙여넣기 (AIza...)'
                }
                className="flex-1 px-3 py-2 border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                disabled={aiSaving || !geminiKeyInput.trim()}
                className="px-4 py-2 font-bold rounded-lg bg-indigo-700 text-white hover:bg-indigo-800 disabled:opacity-50 whitespace-nowrap"
              >
                {aiSaving ? '저장 중...' : '서버에 안전 저장'}
              </button>
              {aiStatus?.configured && aiStatus.source === 'user_vault' && (
                <button
                  type="button"
                  disabled={aiSaving}
                  onClick={async () => {
                    if (!window.confirm('저장된 Gemini API 키를 삭제할까요?')) return;
                    setAiSaving(true);
                    try {
                      const st = await deleteUserGeminiApiKey();
                      setAiStatus(st);
                      setAiMsg('저장된 API 키가 삭제되었습니다.');
                    } finally {
                      setAiSaving(false);
                    }
                  }}
                  className="px-3 py-2 font-medium rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                >
                  키 삭제
                </button>
              )}
            </div>
            {aiMsg && (
              <div className="text-xs font-medium text-indigo-900 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-2">
                {aiMsg}
              </div>
            )}
          </form>
        ) : (
          <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            위에서 먼저 클라우드 계정에 로그인하시면 Gemini API 키를 안전하게 등록할 수 있습니다.
          </div>
        )}
      </div>

      {/* 2. Gmail 실시간 자동 동기화 (앱 켤 때 · 실행 중 3분마다 자동 확인) */}
      <div className="bg-white rounded-xl border border-red-200 p-4 sm:p-5 space-y-3.5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
            <Mail className="w-4 h-4 text-red-600" />
            Gmail 실시간 자동 동기화 (앱 켤 때 · 실행 중 자동)
          </div>
          {gmailStatus?.configured ? (
            <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" /> 실시간 연동됨
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
              1회 연결 필요
            </span>
          )}
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          앱을 켤 때, 화면으로 돌아올 때, 앱이 켜져 있는 동안(3분 주기) Gmail에서 새 항공권·호텔·출장 메일을 자동으로 읽어 출장에 반영합니다.
          {gmailStatus?.hasGeminiKey
            ? ' (Gemini AI로 PDF 첨부파일까지 자동 분석)'
            : ' (위 Gemini API 키를 등록하면 PDF 첨부파일까지 정확히 분석됩니다)'}
        </p>

        {signedInEmail ? (
          <div className="space-y-3">
            {gmailStatus?.configured && (
              <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-3 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-emerald-950 font-semibold">
                    {gmailStatus.lastSyncSummary || 'Gmail 실시간 브릿지가 연결되어 있습니다.'}
                  </div>
                  {gmailStatus.lastSyncAt && (
                    <span className="text-[11px] text-emerald-700">
                      최근 확인: {new Date(gmailStatus.lastSyncAt).toLocaleString('ko-KR')}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={gmailBusy}
                    onClick={async () => {
                      setGmailBusy(true);
                      setGmailMsg('Gmail 수신함에서 새 출장 메일을 확인하는 중...');
                      try {
                        const res = await triggerGmailSyncNow();
                        const pullRes = await pullAllFromSupabase();
                        if (pullRes.ok && onSynced) await onSynced();
                        const nextSt = await getGmailSyncStatus();
                        setGmailStatus(nextSt);
                        setGmailMsg(`✅ ${res.message}`);
                      } catch (err) {
                        setGmailMsg(`⚠️ 동기화 실패: ${err instanceof Error ? err.message : String(err)}`);
                      } finally {
                        setGmailBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 text-white font-bold hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${gmailBusy ? 'animate-spin' : ''}`} />
                    {gmailBusy ? 'Gmail 확인 중...' : '지금 Gmail 동기화'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBridgeSetup((v) => !v)}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-50"
                  >
                    {showBridgeSetup ? '설정 닫기' : '브릿지 URL 변경'}
                  </button>
                  <button
                    type="button"
                    disabled={gmailBusy}
                    onClick={async () => {
                      if (!window.confirm('Gmail 실시간 브릿지 연결을 해제할까요?')) return;
                      setGmailBusy(true);
                      try {
                        await deleteGmailBridgeConfig();
                        setGmailStatus(await getGmailSyncStatus());
                        setGmailMsg('Gmail 실시간 브릿지 연결이 해제되었습니다.');
                      } finally {
                        setGmailBusy(false);
                      }
                    }}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-500 hover:text-red-700 hover:bg-red-50 ml-auto"
                  >
                    연결 해제
                  </button>
                </div>
              </div>
            )}

            {(!gmailStatus?.configured || showBridgeSetup) && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3 text-xs">
                <div className="font-bold text-slate-900">
                  무료 Gmail 실시간 연결 (Google Apps Script · 최초 1회 / 만료 없음)
                </div>
                <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-[11px] text-amber-950 leading-relaxed">
                  💡 <strong>&ldquo;현재 파일을 열 수 없습니다&rdquo;</strong> 화면이 뜨면 브라우저에 구글 계정이 2개 이상 동시에 로그인된 상태입니다.{' '}
                  <strong>시크릿 창(Ctrl+Shift+N)</strong>을 열어 수집용 Gmail 계정 <strong>1개만 로그인</strong>한 뒤 아래 주소를 열면 바로 해결됩니다.
                </div>

                <ol className="list-decimal list-inside space-y-1.5 text-slate-700 leading-relaxed">
                  <li>
                    수집용 Gmail 계정 1개만 로그인된 창(시크릿 창 권장)에서{' '}
                    <a
                      href="https://script.google.com/home"
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-700 font-bold underline inline-flex items-center gap-0.5"
                    >
                      Google Apps Script 열기 <ExternalLink className="w-3 h-3" />
                    </a>{' '}
                    → 좌측 상단 <strong>[+ 새 프로젝트]</strong> 클릭
                  </li>
                  <li>
                    기본 코드를 모두 지우고 아래 <strong>[Apps Script 코드 복사]</strong> 내용을 붙여넣기 → 저장(Ctrl+S)
                  </li>
                  <li>
                    우측 상단 <strong>[배포] → [새 배포] → 유형 선택(⚙️): 웹 앱 → 액세스 권한: 모든 사용자</strong> → <strong>[배포]</strong>
                    <div className="pl-4 text-[11px] text-slate-500">
                      (권한 승인 창이 뜨면: 계정 선택 → <strong>고급</strong> → <strong>프로젝트(안전하지 않음)로 이동</strong> → <strong>허용</strong>)
                    </div>
                  </li>
                  <li>
                    생성된 <strong>웹 앱 URL</strong>(<code className="text-[10px]">https://script.google.com/macros/s/.../exec</code>)을 아래 칸에 붙여넣고 <strong>[연결 테스트 &amp; 저장]</strong> 클릭
                  </li>
                </ol>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const code = buildAppsScriptBridgeCode(bridgeSecretInput);
                      void navigator.clipboard.writeText(code);
                      setCopiedScript(true);
                      setTimeout(() => setCopiedScript(false), 2500);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white font-bold hover:bg-slate-800"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiedScript ? '스크립트 코드 복사됨!' : 'Apps Script 코드 복사'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBridgeCode((v) => !v)}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-100"
                  >
                    {showBridgeCode ? '코드 숨기기' : '코드 미리보기'}
                  </button>
                </div>

                {showBridgeCode && (
                  <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 text-[10px] leading-relaxed overflow-x-auto max-h-56">
                    {buildAppsScriptBridgeCode(bridgeSecretInput)}
                  </pre>
                )}

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!bridgeUrlInput.trim()) return;
                    setGmailBusy(true);
                    setGmailMsg('Apps Script 연결을 테스트하고 저장하는 중...');
                    try {
                      const saved = await saveGmailBridgeConfig(bridgeUrlInput.trim(), bridgeSecretInput.trim());
                      setBridgeUrlInput('');
                      setShowBridgeSetup(false);
                      setGmailMsg(
                        `✅ 연결 성공${saved.email ? ` (${saved.email})` : ''}! 첫 Gmail 동기화를 실행 중...`
                      );
                      const syncRes = await triggerGmailSyncNow();
                      const pullRes = await pullAllFromSupabase();
                      if (pullRes.ok && onSynced) await onSynced();
                      setGmailStatus(await getGmailSyncStatus());
                      setGmailMsg(`✅ Gmail 실시간 자동 동기화 연결 완료! (${syncRes.message})`);
                    } catch (err) {
                      setGmailMsg(`⚠️ ${err instanceof Error ? err.message : String(err)}`);
                    } finally {
                      setGmailBusy(false);
                    }
                  }}
                  className="space-y-2 pt-1"
                >
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="url"
                      required
                      value={bridgeUrlInput}
                      onChange={(e) => setBridgeUrlInput(e.target.value)}
                      placeholder="https://script.google.com/macros/s/.../exec"
                      className="flex-1 px-3 py-2 border border-slate-300 rounded-lg bg-white"
                    />
                    <button
                      type="submit"
                      disabled={gmailBusy || !bridgeUrlInput.trim()}
                      className="px-4 py-2 rounded-lg bg-red-600 text-white font-bold hover:bg-red-700 disabled:opacity-50 whitespace-nowrap"
                    >
                      {gmailBusy ? '연결 확인 중...' : '연결 테스트 & 저장'}
                    </button>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500">
                    <span>보안 토큰:</span>
                    <input
                      value={bridgeSecretInput}
                      onChange={(e) => {
                        setBridgeSecretInput(e.target.value);
                        try {
                          sessionStorage.setItem('tripflow_pending_bridge_token', e.target.value);
                        } catch {
                          // ignore
                        }
                      }}
                      className="flex-1 px-2 py-1 border border-slate-200 rounded bg-white font-mono text-[10px]"
                    />
                  </div>
                </form>
              </div>
            )}

            {gmailMsg && (
              <div className="text-xs font-medium text-indigo-900 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-2">
                {gmailMsg}
              </div>
            )}

            {gmailStatus && gmailStatus.recentLogs.length > 0 && (
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-50 px-3 py-1.5 text-[11px] font-bold text-slate-600 border-b border-slate-200">
                  최근 Gmail 자동 동기화 기록
                </div>
                <div className="divide-y divide-slate-100 text-[11px]">
                  {gmailStatus.recentLogs.slice(0, 5).map((log) => (
                    <div key={log.gmail_message_id} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 truncate">{log.subject || '(제목 없음)'}</div>
                        <div className="text-slate-500 truncate">{log.summary}</div>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-full font-bold text-[10px] ${
                          log.status === 'imported' || log.status === 'merged'
                            ? 'bg-emerald-50 text-emerald-800'
                            : log.status === 'error'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {log.status === 'imported'
                          ? '신규 반영'
                          : log.status === 'merged'
                            ? '출장 합침'
                            : log.status === 'error'
                              ? '오류'
                              : '제외'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            위에서 먼저 클라우드 계정에 로그인하시면 Gmail 실시간 자동 동기화를 연결할 수 있습니다.
          </div>
        )}

        {/* 수집 전용 Gmail 주소 & 바로가기 */}
        <div className="pt-3 border-t border-slate-100 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-700">출장 정보 수집 전용 Gmail 주소</span>
            <a
              href={buildGmailInboxUrl(collectionEmail)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-red-700 hover:underline"
            >
              Gmail 수집함 열기 <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 text-xs">
            <input
              type="email"
              value={collectionEmail}
              onChange={(e) => setCollectionEmail(e.target.value)}
              placeholder="출장 수집용 Gmail 주소 입력"
              className="flex-1 px-3 py-2 border border-slate-300 rounded-lg"
            />
            <button
              type="button"
              onClick={() => {
                saveCollectionEmail(collectionEmail);
                setEmail(collectionEmail);
                setEmailSavedMsg(`수집 메일(${collectionEmail})이 저장되었습니다.`);
                setTimeout(() => setEmailSavedMsg(''), 3000);
              }}
              className="px-4 py-2 font-semibold rounded-lg bg-slate-800 text-white hover:bg-slate-900"
            >
              수집 메일 저장
            </button>
          </div>
          {emailSavedMsg && <p className="text-xs font-medium text-emerald-700">{emailSavedMsg}</p>}
        </div>
      </div>

      {/* 3. Supabase Free 연결 상태 & 고급 키 설정 (이미 연결된 경우 접힘) */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {connected ? (
              <Cloud className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <CloudOff className="w-4 h-4 text-blue-700 shrink-0" />
            )}
            <span className="text-sm font-bold text-slate-800">
              {connected ? 'Supabase Free 클라우드 연결됨 (0원)' : '로컬 단독 모드 (Supabase 미연결)'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowKeyConfig((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-blue-700"
          >
            <KeyRound className="w-3.5 h-3.5" />
            연결 키 설정 {showKeyConfig ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {showKeyConfig && (
          <form onSubmit={handleSave} className="pt-3 border-t border-slate-100 space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Project URL</label>
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://xxxxxxxxxxxx.supabase.co"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Publishable / Anon Public Key</label>
              <input
                type="password"
                value={anonKey}
                onChange={(e) => setAnonKey(e.target.value)}
                placeholder="sb_publishable_... 또는 eyJhbGci..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
              >
                연결 정보 저장
              </button>
              <button
                type="button"
                onClick={handleClear}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50"
              >
                로컬 단독 모드로 초기화
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
