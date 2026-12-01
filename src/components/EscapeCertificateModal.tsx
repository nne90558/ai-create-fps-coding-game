import React from 'react';
import { Award, CheckCircle2, RotateCcw, Home } from 'lucide-react';
import type { PlayerSession } from '../types/game.ts';

interface EscapeCertificateModalProps {
  serverName: string;
  session: PlayerSession;
  elapsedSeconds: number;
  onReturnLobby: () => void;
  onReplay: () => void;
}

export const EscapeCertificateModal: React.FC<EscapeCertificateModalProps> = ({
  serverName,
  session,
  elapsedSeconds,
  onReturnLobby,
  onReplay,
}) => {
  const accuracy =
    session.shotsFired > 0 ? Math.round((session.hits / session.shotsFired) * 100) : 100;
  const mins = Math.floor(elapsedSeconds / 60);
  const secs = elapsedSeconds % 60;
  const timeFormatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  const rankTitle =
    session.score >= session.totalStages * 120
      ? '수석 디지털 윤리 재판관'
      : session.score >= session.totalStages * 90
        ? '명예 팩트체크 수호자'
        : '성실한 디지털 시민';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-6 sm:p-8 text-slate-100 shadow-2xl my-auto">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 border border-amber-400/40 text-amber-400">
            <Award className="h-8 w-8" />
          </div>
          <p className="mt-3 text-xs font-semibold text-sky-400">
            {serverName} · 방탈출 완료 인증서
          </p>
          <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold text-white">
            {rankTitle}
          </h2>
          <p className="mt-1.5 text-sm text-slate-300">
            {session.nickname} ({session.grade}) 학생이 모든 AI 윤리 재판소 관문을 통과했습니다.
          </p>
        </div>

        {/* Metrics Strip */}
        <div className="mt-6 grid grid-cols-3 gap-3 border-y border-slate-800 py-4 text-center">
          <div>
            <div className="text-xs text-slate-400">총 윤리 점수</div>
            <div className="mt-1 font-mono-tabular text-xl sm:text-2xl font-bold text-amber-400">
              {session.score}점
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">소요 시간</div>
            <div className="mt-1 font-mono-tabular text-xl sm:text-2xl font-bold text-white">
              {timeFormatted}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">블래스터 명중률</div>
            <div className="mt-1 font-mono-tabular text-xl sm:text-2xl font-bold text-sky-400">
              {accuracy}%
            </div>
          </div>
        </div>

        {/* Case Breakdown */}
        <div className="mt-5 space-y-2.5 max-h-56 overflow-y-auto pr-1">
          {session.verdicts.map((v, idx) => (
            <div
              key={`${v.scenarioId}-${idx}`}
              className="flex items-start justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span className="truncate">{idx + 1}. {v.scenarioTitle}</span>
                </div>
                {v.reasoning && (
                  <p className="mt-1 text-xs text-slate-400 line-clamp-2">
                    내 판결 이유: &ldquo;{v.reasoning}&rdquo;
                  </p>
                )}
              </div>
              <span className="font-mono-tabular text-xs font-bold text-emerald-400 shrink-0">
                +{v.pointsEarned}점
              </span>
            </div>
          ))}
        </div>

        {/* Actions */}
        <div className="mt-6 flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={onReplay}
            className="min-h-[48px] flex-1 flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700"
          >
            <RotateCcw className="h-4 w-4" />
            <span>다시 도전하기</span>
          </button>
          <button
            type="button"
            onClick={onReturnLobby}
            className="min-h-[48px] flex-1 flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-400"
          >
            <Home className="h-4 w-4" />
            <span>서버 로비로 돌아가기</span>
          </button>
        </div>
      </div>
    </div>
  );
};
