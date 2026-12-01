import React, { useEffect, useState } from 'react';
import {
  Crosshair,
  Gavel,
  Monitor,
  Play,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Lock,
  Pause,
} from 'lucide-react';
import type { GameServer, PlayerSession, PublicServerSummary, TargetGrade } from '../types/game.ts';

interface LobbyViewProps {
  onJoinedGame: (data: { session: PlayerSession; server: GameServer }) => void;
  onOpenAdmin: () => void;
}

export const LobbyView: React.FC<LobbyViewProps> = ({ onJoinedGame, onOpenAdmin }) => {
  const [servers, setServers] = useState<PublicServerSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [nickname, setNickname] = useState('');
  const [grade, setGrade] = useState<TargetGrade>('중1');
  const [joinCode, setJoinCode] = useState('ETHICS1');
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const loadServers = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/servers');
      if (res.ok) {
        const data = (await res.json()) as { servers: PublicServerSummary[] };
        setServers(data.servers || []);
      }
    } catch {
      // Ignore transient network hiccup
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadServers();
    const timer = window.setInterval(loadServers, 8000);
    return () => window.clearInterval(timer);
  }, []);

  const joinServer = async (params: { serverId?: string; code?: string }) => {
    setErrorMsg(null);
    const trimmedName = nickname.trim();
    if (!trimmedName) {
      setErrorMsg('입장하기 전에 학생 닉네임(또는 이름)을 입력해 주세요.');
      return;
    }

    setJoiningId(params.serverId ?? 'code');
    try {
      const res = await fetch('/api/servers/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serverId: params.serverId,
          code: params.code,
          nickname: trimmedName,
          grade,
        }),
      });
      const data = (await res.json()) as {
        session?: PlayerSession;
        server?: GameServer;
        error?: string;
      };
      if (!res.ok || !data.session || !data.server) {
        setErrorMsg(data.error || '서버 입장에 실패했습니다.');
        return;
      }
      onJoinedGame({ session: data.session, server: data.server });
    } catch {
      setErrorMsg('서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setJoiningId(null);
    }
  };

  const handleQuickJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    joinServer({ code: joinCode });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 h-16">
          <a
            href="#top"
            className="text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            AI 윤리 재판소
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#servers" className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              서버 목록
            </a>
            <a href="#guide" className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              조작 안내
            </a>
            <a href="#curriculum" className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              학습 영역
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onOpenAdmin}
              className="min-h-[40px] rounded-lg bg-slate-900 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              관리자 콘솔
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="mx-auto max-w-7xl px-4 sm:px-6 py-8 sm:py-12 space-y-14">
        {/* Hero Split */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between space-y-6">
            <div>
              <p className="text-xs font-semibold text-sky-700">
                중학교 1~3학년 디지털 윤리 · 리터러시 3D FPS 방탈출
              </p>
              <h1 className="mt-2 text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 leading-tight [text-wrap:balance]">
                사이버 위협 드론을 격추하고 AI 재판소를 탈출하라
              </h1>
              <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl">
                딥페이크, 가짜뉴스, 사이버 폭력, AI 과제 표절까지—법정을 지키는 오류 드론을 팩트체크 펄스건으로 제압하고, 올바른 윤리적 판결을 내려 보안 게이트를 열어보세요. 스마트폰과 컴퓨터 모두에서 바로 플레이할 수 있습니다.
              </p>
            </div>

            {/* Direct Join Form */}
            <form
              onSubmit={handleQuickJoinSubmit}
              className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label htmlFor="student-nick" className="block text-xs font-semibold text-slate-700 mb-1">
                    학생 닉네임 (또는 이름)
                  </label>
                  <input
                    id="student-nick"
                    type="text"
                    maxLength={20}
                    required
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="예: 1학년3반 김윤리"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="student-grade" className="block text-xs font-semibold text-slate-700 mb-1">
                    학년 선택
                  </label>
                  <select
                    id="student-grade"
                    value={grade}
                    onChange={(e) => setGrade(e.target.value as TargetGrade)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
                  >
                    <option value="중1">중학교 1학년</option>
                    <option value="중2">중학교 2학년</option>
                    <option value="중3">중학교 3학년</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                <div className="flex-1">
                  <label htmlFor="server-code" className="block text-xs font-semibold text-slate-700 mb-1">
                    입장 코드로 바로 접속
                  </label>
                  <input
                    id="server-code"
                    type="text"
                    maxLength={14}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="ETHICS1"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-mono-tabular uppercase text-slate-900 focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={joiningId !== null}
                  className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-sky-500 disabled:opacity-50 whitespace-nowrap"
                >
                  <Play className="h-4 w-4" />
                  <span>{joiningId === 'code' ? '입장 중...' : '재판소 입장하기'}</span>
                </button>
              </div>

              {errorMsg && (
                <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                  {errorMsg}
                </p>
              )}
            </form>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-64 sm:h-80 lg:h-full w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-900">
              {!heroImgFailed ? (
                <img
                  src="/src/assets/images/ai_ethics_courtroom_hero_1796114382880.jpg"
                  alt="AI 윤리 재판소 3D 법정 컨셉 일러스트"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-sky-950 p-6 text-center text-white">
                  <Gavel className="h-12 w-12 text-amber-400" />
                  <p className="mt-3 text-lg font-bold">AI 윤리 재판소 3D 방탈출</p>
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-transparent p-5 text-white">
                <p className="text-xs font-medium text-sky-300">
                  1인칭 팩트체크 슈팅 · AI 재판관 판결 · 보안 게이트 탈출
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Server Browser */}
        <section id="servers" className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900">개설된 재판소 서버 목록</h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                관리자가 직접 개설하고 관리하는 서버입니다. 위에서 닉네임을 적은 뒤 원하는 서버를 선택하세요.
              </p>
            </div>
            <button
              type="button"
              onClick={loadServers}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>새로고침</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {servers.map((srv) => {
              const isOpen = srv.status === 'OPEN';
              return (
                <div
                  key={srv.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs font-medium">
                      <span className="font-mono-tabular text-slate-500">
                        코드 {srv.code} · {srv.targetGrade}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          srv.status === 'OPEN'
                            ? 'text-emerald-700'
                            : srv.status === 'PAUSED'
                              ? 'text-amber-700'
                              : 'text-rose-700'
                        }`}
                      >
                        {srv.status === 'PAUSED' && <Pause className="h-3.5 w-3.5" />}
                        {srv.status === 'LOCKED' && <Lock className="h-3.5 w-3.5" />}
                        {srv.status === 'OPEN' ? '입장 가능' : srv.status === 'PAUSED' ? '일시정지' : '잠금됨'}
                      </span>
                    </div>

                    <h3 className="mt-2 text-lg font-bold text-slate-900">{srv.name}</h3>
                    <p className="mt-1.5 text-sm text-slate-600 leading-relaxed line-clamp-2">
                      {srv.description}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 font-mono-tabular">
                      <span>{srv.stageCount}개 관문</span>
                      <span aria-hidden="true">·</span>
                      <span>제한 {srv.timeLimitMinutes}분</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        난이도{' '}
                        {srv.difficulty === 'EASY'
                          ? '쉬움'
                          : srv.difficulty === 'NORMAL'
                            ? '보통'
                            : '도전'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>완료 {srv.escapedCount}명</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!isOpen || joiningId !== null}
                    onClick={() => joinServer({ serverId: srv.id })}
                    className={`min-h-[44px] w-full rounded-xl px-4 py-2.5 text-sm font-bold transition-colors ${
                      isOpen
                        ? 'bg-slate-900 text-white hover:bg-slate-800'
                        : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    {joiningId === srv.id
                      ? '접속 중...'
                      : isOpen
                        ? '이 서버로 방탈출 시작'
                        : srv.status === 'PAUSED'
                          ? '관리자 일시정지 중'
                          : '관리자 잠금 상태'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Controls & Curriculum Guide */}
        <section id="guide" className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
            <div className="flex items-center gap-2.5 text-slate-900 font-bold text-base">
              <Smartphone className="h-5 w-5 text-sky-600" />
              <span>모바일 · 태블릿 터치 조작법</span>
            </div>
            <ul className="space-y-2 text-sm text-slate-600 leading-relaxed">
              <li>1. 왼쪽 하단 가상 조이스틱을 엄지로 밀어 3D 법정 안을 자유롭게 이동합니다.</li>
              <li>2. 화면 오른쪽 빈 영역을 드래그해 시점을 회전하고 드론을 조준합니다.</li>
              <li>3. 오른쪽 하단 &lsquo;발사&rsquo; 버튼으로 팩트체크 펄스건을 쏘아 드론을 처치한 뒤, &lsquo;재판&rsquo; 버튼을 눌러 판결을 내립니다.</li>
            </ul>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
            <div className="flex items-center gap-2.5 text-slate-900 font-bold text-base">
              <Monitor className="h-5 w-5 text-amber-600" />
              <span>컴퓨터 (PC) 마우스 · 키보드 조작법</span>
            </div>
            <ul className="space-y-2 text-sm text-slate-600 leading-relaxed">
              <li>1. 게임 화면을 클릭하면 마우스로 360° 조준할 수 있습니다 (ESC로 해제).</li>
              <li>2. W/A/S/D 또는 방향키로 이동하고, Space로 점프합니다.</li>
              <li>3. 마우스 왼쪽 클릭 또는 F 키로 펄스건을 발사하고, E 키 또는 AI 심판대/선택지 타겟을 쏘아 판결을 진행합니다.</li>
            </ul>
          </div>
        </section>

        {/* Core Learning Domains */}
        <section id="curriculum" className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          <h2 className="text-lg sm:text-xl font-bold text-slate-900">중학교 1~3학년 핵심 디지털 윤리·리터러시 역량</h2>
          <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                <Crosshair className="h-4 w-4 text-sky-600" />
                <span>미디어 리터러시 & 팩트체크</span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                자극적인 숏폼·가짜뉴스와 추천 알고리즘의 필터 버블을 구별하고 공식 출처로 교차 검증하는 힘을 기릅니다.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                <span>사이버 폭력 예방 & 프라이버시</span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                단톡방 2차 가해 방관을 멈추는 방어자 태도와 피싱·개인정보 유출 예방법, 디지털 발자국 관리를 학습합니다.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                <Gavel className="h-4 w-4 text-amber-600" />
                <span>AI 윤리 & 초상권 · 저작권</span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                딥페이크 합성·딥보이스의 위험성과 생성형 AI 과제 활용 시 환각 검증 및 출처 표기 원칙을 익힙니다.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
