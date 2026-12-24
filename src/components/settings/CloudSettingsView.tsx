import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudDownload,
  CloudOff,
  CloudUpload,
  ExternalLink,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import {
  clearSupabaseConfig,
  getSupabaseClient,
  getSupabaseConfig,
  saveSupabaseConfig,
} from '../../services/storage/supabaseClient';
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

  const refreshAuth = async () => {
    const client = getSupabaseClient();
    if (!client) {
      setSignedInEmail('');
      return;
    }
    const { data } = await client.auth.getUser();
    setSignedInEmail(data.user?.email || '');
  };

  useEffect(() => {
    void refreshAuth();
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
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <input
                type="email"
                placeholder="이메일"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg"
              />
              <input
                type="password"
                placeholder="비밀번호 (6자 이상)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSignIn('login');
                }}
                className="px-3 py-2 border border-slate-300 rounded-lg"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleSignIn('login')}
                  disabled={syncing}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 font-bold rounded-lg bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  <LogIn className="w-3.5 h-3.5" /> 로그인
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignIn('signup')}
                  disabled={syncing}
                  className="px-3 py-2 font-medium rounded-lg border border-slate-300 hover:bg-slate-50"
                >
                  가입
                </button>
              </div>
            </div>
            {statusMsg && (
              <div className="text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                {statusMsg}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. 출장 정보 수집 전용 Gmail 설정 */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-slate-800 text-sm">
            <Mail className="w-4 h-4 text-red-600" />
            출장 정보 수집 전용 Gmail 계정
          </div>
          <a
            href={buildGmailInboxUrl(collectionEmail)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:underline"
          >
            Gmail 수집함 열기 <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
        <p className="text-xs text-slate-500">
          항공권 e-티켓, 호텔 바우처, 전자영수증 등을 모아두는 전용 메일입니다. 출장 상세 화면의 [Gmail 수집함] 버튼과 백업 발송 대상에 자동 연동됩니다.
        </p>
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
            className="px-4 py-2 font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700"
          >
            수집 메일 저장
          </button>
        </div>
        {emailSavedMsg && <p className="text-xs font-medium text-emerald-700">{emailSavedMsg}</p>}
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
