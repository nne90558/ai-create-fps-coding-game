import { useEffect, useRef, useState } from 'react';
import { LogOut, Pause, ShieldAlert } from 'lucide-react';
import { AdminConsole } from './components/AdminConsole.tsx';
import { CourtroomFPSCanvas } from './components/CourtroomFPSCanvas.tsx';
import { EscapeCertificateModal } from './components/EscapeCertificateModal.tsx';
import { LobbyView } from './components/LobbyView.tsx';
import { TrialVerdictModal } from './components/TrialVerdictModal.tsx';
import type { GameServer, PlayerSession, ServerStatus, VerdictRecord } from './types/game.ts';

type AppScreen = 'lobby' | 'game' | 'admin';

export default function App() {
  const [screen, setScreen] = useState<AppScreen>('lobby');
  const [adminToken, setAdminToken] = useState<string | null>(null);

  const [activeServer, setActiveServer] = useState<GameServer | null>(null);
  const [session, setSession] = useState<PlayerSession | null>(null);
  const [stageIndex, setStageIndex] = useState(0);
  const [stageSolved, setStageSolved] = useState(false);
  const [dronesRemaining, setDronesRemaining] = useState(0);
  const [trialModalOpen, setTrialModalOpen] = useState(false);
  const [preselectedChoice, setPreselectedChoice] = useState<number | undefined>(undefined);
  const [serverLiveStatus, setServerLiveStatus] = useState<ServerStatus>('OPEN');
  const [kickedNotice, setKickedNotice] = useState(false);
  const [escapedDone, setEscapedDone] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const statsRef = useRef({ score: 0, hits: 0, shotsFired: 0 });

  // Game timer
  useEffect(() => {
    if (screen !== 'game' || escapedDone || kickedNotice || serverLiveStatus !== 'OPEN') return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [screen, escapedDone, kickedNotice, serverLiveStatus]);

  // Sync server status & kick state every 4s while playing
  useEffect(() => {
    if (screen !== 'game' || !session) return;
    const syncTimer = window.setInterval(() => {
      fetch(`/api/sessions/${session.id}/sync`)
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (
            data: {
              sessionStatus?: string;
              serverStatus?: ServerStatus;
              scenarios?: GameServer['scenarios'];
            } | null,
          ) => {
            if (!data) return;
            if (data.sessionStatus === 'KICKED') {
              setKickedNotice(true);
            }
            if (data.serverStatus) {
              setServerLiveStatus(data.serverStatus);
            }
          },
        )
        .catch(() => {});
    }, 4000);
    return () => window.clearInterval(syncTimer);
  }, [screen, session?.id]);

  const handleJoinedGame = ({ session: newSes, server: srv }: { session: PlayerSession; server: GameServer }) => {
    setActiveServer(srv);
    setSession(newSes);
    statsRef.current = { score: 0, hits: 0, shotsFired: 0 };
    setStageIndex(0);
    setStageSolved(false);
    setDronesRemaining(srv.scenarios[0]?.droneCount ?? 3);
    setTrialModalOpen(false);
    setPreselectedChoice(undefined);
    setServerLiveStatus(srv.status);
    setKickedNotice(false);
    setEscapedDone(false);
    setElapsedSeconds(0);
    setScreen('game');
  };

  const syncProgressToServer = async (
    patch: {
      currentStage?: number;
      score?: number;
      hits?: number;
      shotsFired?: number;
      status?: 'ESCAPED';
      verdict?: VerdictRecord;
    },
    sesId: string,
  ) => {
    try {
      const res = await fetch(`/api/sessions/${sesId}/progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = (await res.json()) as { session: PlayerSession };
        setSession(data.session);
      }
    } catch {
      // Non-blocking background progress sync
    }
  };

  const handleShootStats = (hit: boolean) => {
    statsRef.current.shotsFired += 1;
    if (hit) {
      statsRef.current.hits += 1;
      statsRef.current.score += 10;
    }
    setSession((prev) =>
      prev
        ? {
            ...prev,
            shotsFired: statsRef.current.shotsFired,
            hits: statsRef.current.hits,
            score: statsRef.current.score,
          }
        : null,
    );
  };

  const handleDroneDestroyed = (remaining: number) => {
    setDronesRemaining(remaining);
    statsRef.current.score += 20;
    setSession((prev) =>
      prev
        ? {
            ...prev,
            score: statsRef.current.score,
          }
        : null,
    );
  };

  const handleOpenTrial = (choiceIndex?: number) => {
    if (stageSolved || escapedDone) return;
    setPreselectedChoice(choiceIndex);
    setTrialModalOpen(true);
  };

  const handleVerdictSolved = (result: {
    selectedIndex: number;
    isCorrectFirstTry: boolean;
    reasoning: string;
    aiFeedback: string;
    pointsEarned: number;
  }) => {
    if (!activeServer || !session) return;
    const currentScenario = activeServer.scenarios[stageIndex];
    statsRef.current.score += result.pointsEarned;

    const newVerdict: VerdictRecord = {
      scenarioId: currentScenario.id,
      scenarioTitle: currentScenario.title,
      selectedIndex: result.selectedIndex,
      isCorrect: result.isCorrectFirstTry,
      reasoning: result.reasoning,
      aiFeedback: result.aiFeedback,
      pointsEarned: result.pointsEarned,
      timestamp: new Date().toISOString(),
    };

    setSession((prev) =>
      prev
        ? {
            ...prev,
            score: statsRef.current.score,
            verdicts: [...prev.verdicts, newVerdict],
          }
        : null,
    );

    setTrialModalOpen(false);
    setStageSolved(true);

    syncProgressToServer(
      {
        currentStage: stageIndex + 1,
        score: statsRef.current.score,
        hits: statsRef.current.hits,
        shotsFired: statsRef.current.shotsFired,
        verdict: newVerdict,
      },
      session.id,
    );
  };

  const handleEnterEscapeGate = () => {
    if (!activeServer || !session) return;
    const nextIdx = stageIndex + 1;
    if (nextIdx >= activeServer.scenarios.length) {
      setEscapedDone(true);
      syncProgressToServer(
        {
          currentStage: activeServer.scenarios.length,
          score: statsRef.current.score,
          hits: statsRef.current.hits,
          shotsFired: statsRef.current.shotsFired,
          status: 'ESCAPED',
        },
        session.id,
      );
    } else {
      setStageIndex(nextIdx);
      setStageSolved(false);
      setDronesRemaining(activeServer.scenarios[nextIdx].droneCount);
      setPreselectedChoice(undefined);
      syncProgressToServer(
        {
          currentStage: nextIdx + 1,
          score: statsRef.current.score,
          hits: statsRef.current.hits,
          shotsFired: statsRef.current.shotsFired,
        },
        session.id,
      );
    }
  };

  const handleReplay = async () => {
    if (!activeServer || !session) return;
    try {
      const res = await fetch('/api/servers/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serverId: activeServer.id,
          nickname: session.nickname,
          grade: session.grade,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { session: PlayerSession; server: GameServer };
        handleJoinedGame(data);
        return;
      }
    } catch {
      // Fallback reset locally
    }
    setStageIndex(0);
    setStageSolved(false);
    setEscapedDone(false);
    setElapsedSeconds(0);
  };

  if (screen === 'admin') {
    return (
      <AdminConsole
        adminToken={adminToken}
        onSetAdminToken={setAdminToken}
        onExitAdmin={() => setScreen('lobby')}
      />
    );
  }

  if (screen === 'game' && activeServer && session) {
    const currentScenario = activeServer.scenarios[stageIndex] ?? activeServer.scenarios[0];
    const totalStages = activeServer.scenarios.length;
    const mins = Math.floor(elapsedSeconds / 60);
    const secs = elapsedSeconds % 60;
    const isPaused = serverLiveStatus !== 'OPEN' || kickedNotice || escapedDone;

    return (
      <div className="relative h-screen w-screen overflow-hidden bg-slate-950">
        {/* Compact Top Game HUD Bar (<= 52px high) */}
        <header className="absolute top-0 left-0 right-0 z-30 flex h-12 items-center justify-between gap-4 border-b border-white/10 bg-slate-950/90 px-3 sm:px-5 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="truncate text-xs sm:text-sm font-bold text-white">
              {activeServer.name}
            </span>
            <span className="hidden sm:inline text-xs text-slate-400" aria-hidden="true">·</span>
            <span className="hidden sm:inline text-xs text-sky-300 font-medium whitespace-nowrap">
              관문 {stageIndex + 1}/{totalStages}
            </span>
          </div>

          <div className="flex items-center gap-3 sm:gap-5 text-xs font-mono-tabular shrink-0">
            <span className="text-amber-400 font-bold">{session.score}점</span>
            <span className="text-slate-300">
              {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
            </span>
            <button
              type="button"
              onClick={() => setScreen('lobby')}
              className="flex min-h-[34px] items-center gap-1 rounded-lg border border-white/15 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">나가기</span>
            </button>
          </div>
        </header>

        {/* 3D FPS Courtroom Viewport */}
        <CourtroomFPSCanvas
          scenario={currentScenario}
          stageIndex={stageIndex}
          totalStages={totalStages}
          difficulty={activeServer.difficulty}
          stageSolved={stageSolved}
          isModalOpen={trialModalOpen}
          isPaused={isPaused}
          onShootStats={handleShootStats}
          onDroneDestroyed={handleDroneDestroyed}
          onOpenTrial={handleOpenTrial}
          onEnterEscapeGate={handleEnterEscapeGate}
        />

        {/* AI Trial Dilemma Modal */}
        {trialModalOpen && !stageSolved && (
          <TrialVerdictModal
            scenario={currentScenario}
            stageNumber={stageIndex + 1}
            totalStages={totalStages}
            initialChoiceIndex={preselectedChoice}
            dronesRemaining={dronesRemaining}
            onClose={() => setTrialModalOpen(false)}
            onVerdictSolved={handleVerdictSolved}
          />
        )}

        {/* Admin Paused / Locked / Kicked Overlay */}
        {(serverLiveStatus !== 'OPEN' || kickedNotice) && !escapedDone && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4">
            <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-6 text-center text-white">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                {kickedNotice ? <ShieldAlert className="h-6 w-6" /> : <Pause className="h-6 w-6" />}
              </div>
              <h2 className="mt-3 text-lg font-bold">
                {kickedNotice
                  ? '관리자에 의해 퇴장 처리되었습니다'
                  : serverLiveStatus === 'PAUSED'
                    ? '서버가 일시정지되었습니다'
                    : '서버가 잠금 상태로 전환되었습니다'}
              </h2>
              <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                {kickedNotice
                  ? '로비로 돌아가 다른 서버에 참여하거나 선생님께 문의하세요.'
                  : '관리자가 서버를 다시 열면 자동으로 이어서 진행할 수 있습니다.'}
              </p>
              <button
                type="button"
                onClick={() => setScreen('lobby')}
                className="mt-5 min-h-[44px] w-full rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700"
              >
                로비로 돌아가기
              </button>
            </div>
          </div>
        )}

        {/* Final Escape Certificate */}
        {escapedDone && (
          <EscapeCertificateModal
            serverName={activeServer.name}
            session={session}
            elapsedSeconds={elapsedSeconds}
            onReturnLobby={() => setScreen('lobby')}
            onReplay={handleReplay}
          />
        )}
      </div>
    );
  }

  return (
    <LobbyView
      onJoinedGame={handleJoinedGame}
      onOpenAdmin={() => setScreen('admin')}
    />
  );
}
