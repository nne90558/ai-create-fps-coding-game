import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  KeyRound,
  Lock,
  LogOut,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  UserX,
  Users,
  FileText,
  ArrowLeft,
} from 'lucide-react';
import type {
  DifficultyLevel,
  EthicsScenario,
  GameServer,
  PlayerSession,
  ServerStatus,
  TargetGrade,
} from '../types/game.ts';

interface AdminConsoleProps {
  adminToken: string | null;
  onSetAdminToken: (token: string | null) => void;
  onExitAdmin: () => void;
}

export const AdminConsole: React.FC<AdminConsoleProps> = ({
  adminToken,
  onSetAdminToken,
  onExitAdmin,
}) => {
  const [authStatus, setAuthStatus] = useState<{
    loading: boolean;
    needsFirstRunSetup: boolean;
    envConfigured: boolean;
  }>({ loading: true, needsFirstRunSetup: false, envConfigured: false });
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [servers, setServers] = useState<GameServer[]>([]);
  const [sessions, setSessions] = useState<PlayerSession[]>([]);
  const [selectedServerId, setSelectedServerId] = useState<string>('');
  const [draftServer, setDraftServer] = useState<GameServer | null>(null);
  const [activeTab, setActiveTab] = useState<'scenarios' | 'players'>('scenarios');
  const [loadingData, setLoadingData] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create server form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newGrade, setNewGrade] = useState<TargetGrade>('중1~3');
  const [newDifficulty, setNewDifficulty] = useState<DifficultyLevel>('NORMAL');
  const [newTimeLimit, setNewTimeLimit] = useState(15);

  // AI Scenario generator state
  const [aiTopic, setAiTopic] = useState('');
  const [generatingAi, setGeneratingAi] = useState(false);

  // Inspecting student verdicts
  const [inspectedSession, setInspectedSession] = useState<PlayerSession | null>(null);

  useEffect(() => {
    if (adminToken) return;
    setAuthStatus((prev) => ({ ...prev, loading: true }));
    fetch('/api/admin/auth-status')
      .then((r) => r.json())
      .then((data: { needsFirstRunSetup?: boolean; envConfigured?: boolean }) => {
        setAuthStatus({
          loading: false,
          needsFirstRunSetup: Boolean(data.needsFirstRunSetup),
          envConfigured: Boolean(data.envConfigured),
        });
      })
      .catch(() => {
        setAuthStatus({ loading: false, needsFirstRunSetup: false, envConfigured: false });
      });
  }, [adminToken]);

  const fetchAdminData = useCallback(async () => {
    if (!adminToken) return;
    setLoadingData(true);
    try {
      const res = await fetch('/api/admin/servers', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        setAuthError('관리자 세션이 만료되었습니다. 다시 로그인해 주세요.');
        return;
      }
      const data = (await res.json()) as { servers: GameServer[]; sessions: PlayerSession[] };
      setServers(data.servers || []);
      setSessions(data.sessions || []);
      if (data.servers?.length) {
        setSelectedServerId((prev) => {
          const exists = data.servers.some((s) => s.id === prev);
          return exists ? prev : data.servers[0].id;
        });
      }
    } catch {
      setNotice({ type: 'err', text: '서버 목록을 불러오지 못했습니다.' });
    } finally {
      setLoadingData(false);
    }
  }, [adminToken, onSetAdminToken]);

  useEffect(() => {
    if (adminToken) {
      fetchAdminData();
    }
  }, [adminToken, fetchAdminData]);

  // Keep draftServer synced when selectedServerId changes
  useEffect(() => {
    const found = servers.find((s) => s.id === selectedServerId);
    if (found) {
      setDraftServer(structuredClone(found));
    } else {
      setDraftServer(null);
    }
  }, [selectedServerId, servers]);

  // Poll live student sessions every 5 seconds while viewing players tab
  useEffect(() => {
    if (!adminToken || activeTab !== 'players') return;
    const timer = window.setInterval(() => {
      fetch('/api/admin/servers', {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { sessions?: PlayerSession[] } | null) => {
          if (data?.sessions) setSessions(data.sessions);
        })
        .catch(() => {});
    }, 5000);
    return () => window.clearInterval(timer);
  }, [adminToken, activeTab]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (authStatus.needsFirstRunSetup) {
      if (passwordInput.trim().length < 4) {
        setAuthError('비밀번호는 최소 4자 이상이어야 합니다.');
        return;
      }
      if (passwordInput !== confirmPasswordInput) {
        setAuthError('비밀번호 확인이 일치하지 않습니다.');
        return;
      }
    }
    setAuthSubmitting(true);
    try {
      const endpoint = authStatus.needsFirstRunSetup ? '/api/admin/claim' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || '인증에 실패했습니다.');
      } else {
        setPasswordInput('');
        setConfirmPasswordInput('');
        onSetAdminToken(data.token);
      }
    } catch {
      setAuthError('서버와 연결할 수 없습니다.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleCreateServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setNotice(null);
    try {
      const res = await fetch('/api/admin/servers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: newName,
          code: newCode,
          targetGrade: newGrade,
          difficulty: newDifficulty,
          timeLimitMinutes: newTimeLimit,
          status: 'OPEN',
        }),
      });
      const data = (await res.json()) as { server?: GameServer; error?: string };
      if (!res.ok || !data.server) {
        setNotice({ type: 'err', text: data.error || '서버 생성에 실패했습니다.' });
        return;
      }
      setServers((prev) => [data.server!, ...prev]);
      setSelectedServerId(data.server.id);
      setShowCreateForm(false);
      setNewName('');
      setNewCode('');
      setNotice({ type: 'ok', text: `'${data.server.name}' 서버가 생성되었습니다.` });
    } catch {
      setNotice({ type: 'err', text: '서버 생성 중 오류가 발생했습니다.' });
    }
  };

  const handleSaveServer = async (overrideServer?: GameServer) => {
    const target = overrideServer ?? draftServer;
    if (!adminToken || !target) return;
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/servers/${target.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: target.name,
          code: target.code,
          targetGrade: target.targetGrade,
          status: target.status,
          timeLimitMinutes: target.timeLimitMinutes,
          difficulty: target.difficulty,
          description: target.description,
          scenarios: target.scenarios,
        }),
      });
      const data = (await res.json()) as { server?: GameServer; error?: string };
      if (!res.ok || !data.server) {
        setNotice({ type: 'err', text: data.error || '저장에 실패했습니다.' });
        return;
      }
      setServers((prev) => prev.map((s) => (s.id === data.server!.id ? data.server! : s)));
      setDraftServer(structuredClone(data.server));
      setNotice({ type: 'ok', text: '서버 설정과 시나리오가 저장되었습니다.' });
    } catch {
      setNotice({ type: 'err', text: '저장 요청 중 오류가 발생했습니다.' });
    }
  };

  const handleQuickStatus = (nextStatus: ServerStatus) => {
    if (!draftServer) return;
    const updated = { ...draftServer, status: nextStatus };
    setDraftServer(updated);
    handleSaveServer(updated);
  };

  const handleDeleteServer = async () => {
    if (!adminToken || !draftServer) return;
    if (servers.length <= 1) {
      setNotice({ type: 'err', text: '최소 1개의 기본 서버는 유지해야 합니다.' });
      return;
    }
    try {
      const res = await fetch(`/api/admin/servers/${draftServer.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (!res.ok) {
        setNotice({ type: 'err', text: '서버 삭제에 실패했습니다.' });
        return;
      }
      const nextList = servers.filter((s) => s.id !== draftServer.id);
      setServers(nextList);
      setSelectedServerId(nextList[0]?.id ?? '');
      setNotice({ type: 'ok', text: '서버가 삭제되었습니다.' });
    } catch {
      setNotice({ type: 'err', text: '서버 삭제 중 오류가 발생했습니다.' });
    }
  };

  const handleResetServerLogs = async () => {
    if (!adminToken || !draftServer) return;
    try {
      const res = await fetch(`/api/admin/servers/${draftServer.id}/reset`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.ok) {
        setSessions((prev) => prev.filter((ses) => ses.serverId !== draftServer.id));
        setNotice({ type: 'ok', text: '해당 서버의 학생 참여 기록이 초기화되었습니다.' });
      }
    } catch {
      setNotice({ type: 'err', text: '초기화에 실패했습니다.' });
    }
  };

  const handleKickOrRemoveSession = async (sessionId: string) => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/admin/sessions/${sessionId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.ok) {
        await fetchAdminData();
      }
    } catch {
      setNotice({ type: 'err', text: '세션 처리 중 오류가 발생했습니다.' });
    }
  };

  const handleAddBlankScenario = () => {
    if (!draftServer) return;
    const nextOrder = draftServer.scenarios.length + 1;
    const blank: EthicsScenario = {
      id: `scn-${Date.now().toString(36)}`,
      order: nextOrder,
      category: '디지털 윤리',
      title: `새 윤리 사건 ${nextOrder}`,
      situation: '상황 설명을 입력하세요.',
      choices: [
        { id: 'c1', label: 'A', text: '선택지 A 내용을 입력하세요.' },
        { id: 'c2', label: 'B', text: '선택지 B 내용을 입력하세요.' },
        { id: 'c3', label: 'C', text: '선택지 C 내용을 입력하세요.' },
      ],
      correctChoiceIndex: 1,
      explanation: '이 선택이 올바른 디지털 윤리 기준인 이유를 설명하세요.',
      droneCount: 3,
      droneLabel: '사이버 위협 드론',
    };
    setDraftServer({
      ...draftServer,
      scenarios: [...draftServer.scenarios, blank],
    });
  };

  const handleGenerateAiScenario = async () => {
    if (!adminToken || !draftServer || !aiTopic.trim()) return;
    setGeneratingAi(true);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/generate-scenario', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          topic: aiTopic.trim(),
          targetGrade: draftServer.targetGrade,
        }),
      });
      const data = (await res.json()) as { scenario?: EthicsScenario; error?: string };
      if (!res.ok || !data.scenario) {
        setNotice({ type: 'err', text: data.error || 'AI 시나리오 생성에 실패했습니다.' });
        return;
      }
      const nextOrder = draftServer.scenarios.length + 1;
      setDraftServer({
        ...draftServer,
        scenarios: [...draftServer.scenarios, { ...data.scenario, order: nextOrder }],
      });
      setAiTopic('');
      setNotice({ type: 'ok', text: 'AI 시나리오 초안이 추가되었습니다. 내용을 확인한 뒤 저장을 눌러주세요.' });
    } catch {
      setNotice({ type: 'err', text: 'AI 시나리오 생성 요청에 실패했습니다.' });
    } finally {
      setGeneratingAi(false);
    }
  };

  const updateScenarioField = (idx: number, patch: Partial<EthicsScenario>) => {
    if (!draftServer) return;
    const next = draftServer.scenarios.map((sc, i) => (i === idx ? { ...sc, ...patch } : sc));
    setDraftServer({ ...draftServer, scenarios: next });
  };

  const updateChoiceText = (scIdx: number, chIdx: number, text: string) => {
    if (!draftServer) return;
    const next = draftServer.scenarios.map((sc, i) => {
      if (i !== scIdx) return sc;
      const choices = sc.choices.map((c, j) => (j === chIdx ? { ...c, text } : c));
      return { ...sc, choices };
    });
    setDraftServer({ ...draftServer, scenarios: next });
  };

  const removeScenario = (idx: number) => {
    if (!draftServer || draftServer.scenarios.length <= 1) {
      setNotice({ type: 'err', text: '서버에는 최소 1개의 시나리오가 필요합니다.' });
      return;
    }
    const next = draftServer.scenarios
      .filter((_, i) => i !== idx)
      .map((sc, i) => ({ ...sc, order: i + 1 }));
    setDraftServer({ ...draftServer, scenarios: next });
  };

  // --- Auth Gate Screen ---
  if (!adminToken) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-8 flex flex-col items-center justify-center">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm">
          <button
            type="button"
            onClick={onExitAdmin}
            className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 mb-4"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>로비로 돌아가기</span>
          </button>

          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-50 text-sky-600 border border-sky-200">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                {authStatus.needsFirstRunSetup ? '최초 관리자 비밀번호 설정' : '관리자 서버 콘솔 로그인'}
              </h1>
              <p className="text-xs text-slate-500">
                {authStatus.needsFirstRunSetup
                  ? '서버 생성·시나리오 편집·학생 현황 관리를 위한 관리자 비밀번호를 등록하세요.'
                  : '등록된 관리자 비밀번호를 입력해 서버를 관리하세요.'}
              </p>
            </div>
          </div>

          {authStatus.loading ? (
            <div className="py-8 text-center text-sm text-slate-500">보안 상태를 확인하는 중...</div>
          ) : (
            <form onSubmit={handleAuthSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="admin-pw" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  관리자 비밀번호
                </label>
                <input
                  id="admin-pw"
                  type="password"
                  required
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="4자 이상 입력"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
                />
              </div>

              {authStatus.needsFirstRunSetup && (
                <div>
                  <label htmlFor="admin-pw-confirm" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    비밀번호 확인
                  </label>
                  <input
                    id="admin-pw-confirm"
                    type="password"
                    required
                    value={confirmPasswordInput}
                    onChange={(e) => setConfirmPasswordInput(e.target.value)}
                    placeholder="비밀번호 재입력"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
                  />
                </div>
              )}

              {authError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full min-h-[46px] rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {authSubmitting
                  ? '확인 중...'
                  : authStatus.needsFirstRunSetup
                    ? '비밀번호 등록 및 콘솔 열기'
                    : '관리자 로그인'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const serverSessions = sessions.filter((s) => s.serverId === selectedServerId);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 h-16">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onExitAdmin}
              className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>로비</span>
            </button>
            <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
              AI 윤리 재판소 서버 관리 콘솔
            </h1>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={fetchAdminData}
              className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">새로고침</span>
            </button>
            <button
              type="button"
              onClick={() => onSetAdminToken(null)}
              className="flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>로그아웃</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Server List */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-800">운영 중인 서버 ({servers.length})</h2>
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="flex min-h-[40px] items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>새 서버 생성</span>
            </button>
          </div>

          {showCreateForm && (
            <form
              onSubmit={handleCreateServer}
              className="rounded-xl border border-sky-200 bg-white p-4 space-y-3 shadow-sm"
            >
              <div className="text-sm font-bold text-slate-900">새 방탈출 서버 만들기</div>
              <input
                type="text"
                required
                placeholder="서버 이름 (예: 2학년 4반 윤리 재판)"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  placeholder="입장 코드 (예: CLASS24)"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono-tabular uppercase"
                />
                <select
                  value={newGrade}
                  onChange={(e) => setNewGrade(e.target.value as TargetGrade)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                >
                  <option value="중1">중1</option>
                  <option value="중2">중2</option>
                  <option value="중3">중3</option>
                  <option value="중2~3">중2~3</option>
                  <option value="중1~3">중1~3 전체</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newDifficulty}
                  onChange={(e) => setNewDifficulty(e.target.value as DifficultyLevel)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                >
                  <option value="EASY">난이도: 쉬움</option>
                  <option value="NORMAL">난이도: 보통</option>
                  <option value="HARD">난이도: 도전</option>
                </select>
                <input
                  type="number"
                  min={3}
                  max={90}
                  value={newTimeLimit}
                  onChange={(e) => setNewTimeLimit(Number(e.target.value) || 15)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono-tabular"
                  aria-label="제한 시간(분)"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="min-h-[40px] flex-1 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  취소
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] flex-1 rounded-lg bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  생성하기
                </button>
              </div>
            </form>
          )}

          <div className="space-y-2.5">
            {servers.map((srv) => {
              const selected = srv.id === selectedServerId;
              const srvPlayerCount = sessions.filter((s) => s.serverId === srv.id).length;
              return (
                <button
                  key={srv.id}
                  type="button"
                  onClick={() => setSelectedServerId(srv.id)}
                  className={`w-full rounded-xl border p-4 text-left transition-colors ${
                    selected
                      ? 'border-sky-500 bg-white shadow-sm'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-slate-900 truncate">{srv.name}</span>
                    <span
                      className={`text-xs font-semibold shrink-0 ${
                        srv.status === 'OPEN'
                          ? 'text-emerald-700'
                          : srv.status === 'PAUSED'
                            ? 'text-amber-700'
                            : 'text-rose-700'
                      }`}
                    >
                      {srv.status === 'OPEN' ? '진행 중' : srv.status === 'PAUSED' ? '일시정지' : '잠금'}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-500 font-mono-tabular">
                    <span>코드 {srv.code}</span>
                    <span aria-hidden="true">·</span>
                    <span>{srv.targetGrade}</span>
                    <span aria-hidden="true">·</span>
                    <span>{srv.scenarios.length}문항</span>
                    <span aria-hidden="true">·</span>
                    <span>기록 {srvPlayerCount}명</span>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Selected Server Workspace */}
        <section className="lg:col-span-8 space-y-5">
          {notice && (
            <div
              className={`rounded-xl border px-4 py-3 text-sm font-medium ${
                notice.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {notice.text}
            </div>
          )}

          {draftServer ? (
            <>
              {/* Server Configuration Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">{draftServer.name}</h2>
                    <p className="text-xs text-slate-500">
                      서버 상태, 입장 코드, 난이도 및 제한 시간을 실시간으로 제어합니다.
                    </p>
                  </div>
                  {/* Segmented Server Status Switch */}
                  <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
                    {(
                      [
                        { val: 'OPEN', label: '열림', icon: Play },
                        { val: 'PAUSED', label: '일시정지', icon: Pause },
                        { val: 'LOCKED', label: '잠금', icon: Lock },
                      ] as const
                    ).map(({ val, label, icon: Icon }) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => handleQuickStatus(val)}
                        className={`flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          draftServer.status === val
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">서버 이름</label>
                    <input
                      type="text"
                      value={draftServer.name}
                      onChange={(e) => setDraftServer({ ...draftServer, name: e.target.value })}
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">입장 코드</label>
                    <input
                      type="text"
                      value={draftServer.code}
                      onChange={(e) =>
                        setDraftServer({ ...draftServer, code: e.target.value.toUpperCase() })
                      }
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono-tabular uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">대상 학년</label>
                    <select
                      value={draftServer.targetGrade}
                      onChange={(e) =>
                        setDraftServer({ ...draftServer, targetGrade: e.target.value as TargetGrade })
                      }
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="중1">중1</option>
                      <option value="중2">중2</option>
                      <option value="중3">중3</option>
                      <option value="중2~3">중2~3</option>
                      <option value="중1~3">중1~3</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">FPS 드론 난이도</label>
                    <select
                      value={draftServer.difficulty}
                      onChange={(e) =>
                        setDraftServer({
                          ...draftServer,
                          difficulty: e.target.value as DifficultyLevel,
                        })
                      }
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="EASY">쉬움 (드론 체력 1)</option>
                      <option value="NORMAL">보통 (드론 체력 2)</option>
                      <option value="HARD">도전 (드론 체력 3)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">제한 시간 (분)</label>
                    <input
                      type="number"
                      min={3}
                      max={90}
                      value={draftServer.timeLimitMinutes}
                      onChange={(e) =>
                        setDraftServer({
                          ...draftServer,
                          timeLimitMinutes: Math.max(3, Math.min(90, Number(e.target.value) || 15)),
                        })
                      }
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono-tabular"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">서버 설명</label>
                    <input
                      type="text"
                      value={draftServer.description}
                      onChange={(e) => setDraftServer({ ...draftServer, description: e.target.value })}
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleResetServerLogs}
                      className="min-h-[40px] rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      참여 기록 초기화
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteServer}
                      className="min-h-[40px] flex items-center gap-1.5 rounded-xl border border-rose-200 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>서버 삭제</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSaveServer()}
                    className="min-h-[42px] flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                  >
                    <Save className="h-4 w-4" />
                    <span>변경사항 저장</span>
                  </button>
                </div>
              </div>

              {/* Tabs: Scenarios vs Live Players */}
              <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('scenarios')}
                  className={`flex min-h-[42px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                    activeTab === 'scenarios'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
                  }`}
                >
                  <FileText className="h-4 w-4" />
                  <span>재판 시나리오 ({draftServer.scenarios.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('players')}
                  className={`flex min-h-[42px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                    activeTab === 'players'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
                  }`}
                >
                  <Users className="h-4 w-4" />
                  <span>참여 학생 현황 ({serverSessions.length})</span>
                </button>
              </div>

              {activeTab === 'scenarios' ? (
                <div className="space-y-4">
                  {/* AI Scenario Assistant Bar */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                    <div className="flex items-center gap-2 text-xs font-semibold text-sky-700 shrink-0">
                      <Sparkles className="h-4 w-4" />
                      <span>AI 사건 생성</span>
                    </div>
                    <input
                      type="text"
                      value={aiTopic}
                      onChange={(e) => setAiTopic(e.target.value)}
                      placeholder="주제 입력 (예: 중2 단체방 숏폼 영상 무단 촬영 및 공유)"
                      className="flex-1 min-h-[42px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                    />
                    <button
                      type="button"
                      disabled={generatingAi || !aiTopic.trim()}
                      onClick={handleGenerateAiScenario}
                      className="min-h-[42px] rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50 whitespace-nowrap"
                    >
                      {generatingAi ? '생성 중...' : '시나리오 초안 추가'}
                    </button>
                    <button
                      type="button"
                      onClick={handleAddBlankScenario}
                      className="min-h-[42px] rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                    >
                      직접 추가
                    </button>
                  </div>

                  {/* Scenario List */}
                  {draftServer.scenarios.map((sc, scIdx) => (
                    <div
                      key={sc.id}
                      className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                        <span className="text-sm font-bold text-slate-900">
                          관문 {scIdx + 1} · {sc.title || '제목 없음'}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeScenario(scIdx)}
                          className="min-h-[36px] rounded-lg px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                        >
                          삭제
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">분야</label>
                          <input
                            type="text"
                            value={sc.category}
                            onChange={(e) => updateScenarioField(scIdx, { category: e.target.value })}
                            className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-slate-600 mb-1">사건 제목</label>
                          <input
                            type="text"
                            value={sc.title}
                            onChange={(e) => updateScenarioField(scIdx, { title: e.target.value })}
                            className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">딜레마 상황 지문</label>
                        <textarea
                          rows={3}
                          value={sc.situation}
                          onChange={(e) => updateScenarioField(scIdx, { situation: e.target.value })}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>

                      <div className="space-y-2">
                        <label className="block text-xs font-semibold text-slate-600">
                          선택지 및 정답 지정 (정답 버튼을 눌러 선택하세요)
                        </label>
                        {sc.choices.map((ch, chIdx) => {
                          const isCorrect = sc.correctChoiceIndex === chIdx;
                          return (
                            <div key={ch.id} className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  updateScenarioField(scIdx, { correctChoiceIndex: chIdx })
                                }
                                className={`flex h-10 w-20 shrink-0 items-center justify-center gap-1 rounded-lg border text-xs font-bold ${
                                  isCorrect
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : 'border-slate-300 bg-slate-50 text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                {isCorrect && <Check className="h-3.5 w-3.5" />}
                                <span>{ch.label} {isCorrect ? '정답' : ''}</span>
                              </button>
                              <input
                                type="text"
                                value={ch.text}
                                onChange={(e) => updateChoiceText(scIdx, chIdx, e.target.value)}
                                className="flex-1 min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                              />
                            </div>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-slate-600 mb-1">교육 해설</label>
                          <input
                            type="text"
                            value={sc.explanation}
                            onChange={(e) => updateScenarioField(scIdx, { explanation: e.target.value })}
                            className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1">드론 수</label>
                            <input
                              type="number"
                              min={1}
                              max={8}
                              value={sc.droneCount}
                              onChange={(e) =>
                                updateScenarioField(scIdx, {
                                  droneCount: Math.max(1, Math.min(8, Number(e.target.value) || 3)),
                                })
                              }
                              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-mono-tabular"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1">드론 이름</label>
                            <input
                              type="text"
                              value={sc.droneLabel}
                              onChange={(e) => updateScenarioField(scIdx, { droneLabel: e.target.value })}
                              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleSaveServer()}
                      className="min-h-[46px] flex items-center gap-2 rounded-xl bg-slate-900 px-6 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
                    >
                      <Save className="h-4 w-4" />
                      <span>시나리오 변경사항 저장</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* Live Students Monitor */
                <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                  {serverSessions.length === 0 ? (
                    <div className="p-10 text-center text-sm text-slate-500">
                      아직 이 서버에 참여한 학생이 없습니다. 입장 코드{' '}
                      <strong className="font-mono-tabular text-slate-900">{draftServer.code}</strong>를 학생들에게 공유하세요.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                          <tr>
                            <th className="px-4 py-3">학생</th>
                            <th className="px-4 py-3">진행 관문</th>
                            <th className="px-4 py-3">점수</th>
                            <th className="px-4 py-3">명중률</th>
                            <th className="px-4 py-3">상태</th>
                            <th className="px-4 py-3 text-right">관리</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {serverSessions.map((ses) => {
                            const acc =
                              ses.shotsFired > 0 ? Math.round((ses.hits / ses.shotsFired) * 100) : 0;
                            return (
                              <tr key={ses.id} className="hover:bg-slate-50">
                                <td className="px-4 py-3 font-medium text-slate-900">
                                  {ses.nickname}{' '}
                                  <span className="text-xs text-slate-500">({ses.grade})</span>
                                </td>
                                <td className="px-4 py-3 font-mono-tabular text-slate-700">
                                  {ses.currentStage} / {ses.totalStages}
                                </td>
                                <td className="px-4 py-3 font-mono-tabular font-semibold text-slate-900">
                                  {ses.score}점
                                </td>
                                <td className="px-4 py-3 font-mono-tabular text-slate-600">{acc}%</td>
                                <td className="px-4 py-3 text-xs font-semibold">
                                  {ses.status === 'ESCAPED' ? (
                                    <span className="text-emerald-700">탈출 완료</span>
                                  ) : ses.status === 'KICKED' ? (
                                    <span className="text-rose-700">퇴장됨</span>
                                  ) : (
                                    <span className="text-sky-700">진행 중</span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => setInspectedSession(ses)}
                                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                                  >
                                    판결 기록
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleKickOrRemoveSession(ses.id)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                                  >
                                    <UserX className="h-3.5 w-3.5" />
                                    <span>{ses.status === 'KICKED' ? '삭제' : '퇴장'}</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : null}
        </section>
      </main>

      {/* Student Verdict Inspection Modal */}
      {inspectedSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {inspectedSession.nickname} ({inspectedSession.grade}) 판결 기록
                </h3>
                <p className="text-xs text-slate-500 font-mono-tabular">
                  총점 {inspectedSession.score}점 · 명중 {inspectedSession.hits}/{inspectedSession.shotsFired}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedSession(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                닫기
              </button>
            </div>
            <div className="mt-4 space-y-3">
              {inspectedSession.verdicts.length === 0 ? (
                <p className="text-sm text-slate-500">아직 제출한 판결 기록이 없습니다.</p>
              ) : (
                inspectedSession.verdicts.map((v, idx) => (
                  <div key={idx} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-900">
                      <span>{v.scenarioTitle}</span>
                      <span className="font-mono-tabular text-emerald-700">+{v.pointsEarned}점</span>
                    </div>
                    {v.reasoning && (
                      <p className="text-xs text-slate-700">학생 이유: &ldquo;{v.reasoning}&rdquo;</p>
                    )}
                    {v.aiFeedback && (
                      <p className="text-xs text-slate-500 leading-relaxed">{v.aiFeedback}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
