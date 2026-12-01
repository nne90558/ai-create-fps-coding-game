import React, { useEffect, useState } from 'react';
import { CheckCircle2, Gavel, Loader2, ShieldAlert, X } from 'lucide-react';
import type { EthicsScenario } from '../types/game.ts';
import { soundSynth } from '../utils/sound.ts';

interface TrialVerdictModalProps {
  scenario: EthicsScenario;
  stageNumber: number;
  totalStages: number;
  initialChoiceIndex?: number;
  dronesRemaining: number;
  onClose: () => void;
  onVerdictSolved: (result: {
    selectedIndex: number;
    isCorrectFirstTry: boolean;
    reasoning: string;
    aiFeedback: string;
    pointsEarned: number;
  }) => void;
}

export const TrialVerdictModal: React.FC<TrialVerdictModalProps> = ({
  scenario,
  stageNumber,
  totalStages,
  initialChoiceIndex,
  dronesRemaining,
  onClose,
  onVerdictSolved,
}) => {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(
    typeof initialChoiceIndex === 'number' ? initialChoiceIndex : null,
  );
  const [reasoning, setReasoning] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [hadWrongAttempt, setHadWrongAttempt] = useState(false);
  const [wrongMessage, setWrongMessage] = useState<string | null>(null);
  const [solvedState, setSolvedState] = useState<{
    feedback: string;
    pointsEarned: number;
  } | null>(null);

  useEffect(() => {
    if (typeof initialChoiceIndex === 'number') {
      setSelectedIndex(initialChoiceIndex);
    }
  }, [initialChoiceIndex]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIndex === null || submitting || solvedState) return;

    const isCorrect = selectedIndex === scenario.correctChoiceIndex;
    if (!isCorrect) {
      soundSynth.playVerdictWrong();
      setHadWrongAttempt(true);
      setWrongMessage(
        '아쉬운 판결입니다. 디지털 윤리와 상대방의 권리, 사실 검증 원칙을 다시 떠올리며 다른 선택지를 골라보세요.',
      );
      return;
    }

    setWrongMessage(null);
    setSubmitting(true);

    const trimmedReason = reasoning.trim();
    let finalFeedback = scenario.explanation;
    let bonusPoints = 0;

    if (trimmedReason.length >= 4) {
      try {
        const res = await fetch('/api/judge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            scenarioTitle: scenario.title,
            situation: scenario.situation,
            selectedText: scenario.choices[selectedIndex]?.text ?? '',
            correctText: scenario.choices[scenario.correctChoiceIndex]?.text ?? '',
            isCorrect: true,
            reasoning: trimmedReason,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { feedback?: string; bonusPoints?: number };
          if (data.feedback) {
            finalFeedback = `${data.feedback}\n\n[핵심 해설] ${scenario.explanation}`;
          }
          bonusPoints = typeof data.bonusPoints === 'number' ? data.bonusPoints : 10;
        }
      } catch {
        // Fallback smoothly to built-in explanation if offline or AI key unset
      }
    }

    const basePoints = hadWrongAttempt ? 60 : 100;
    const pointsEarned = basePoints + bonusPoints;

    soundSynth.playVerdictCorrect();
    soundSynth.playGateUnlock();
    setSubmitting(false);
    setSolvedState({ feedback: finalFeedback, pointsEarned });
  };

  const handleProceed = () => {
    if (!solvedState || selectedIndex === null) return;
    onVerdictSolved({
      selectedIndex,
      isCorrectFirstTry: !hadWrongAttempt,
      reasoning: reasoning.trim(),
      aiFeedback: solvedState.feedback,
      pointsEarned: solvedState.pointsEarned,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/80 p-0 sm:p-4">
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 px-5 py-4 sm:px-6">
          <div>
            <div className="flex items-center gap-2 text-xs text-sky-300 font-medium">
              <span>사건 {stageNumber} / {totalStages}</span>
              <span aria-hidden="true">·</span>
              <span>{scenario.category}</span>
            </div>
            <h2 className="mt-1 text-lg sm:text-xl font-bold text-white leading-snug">
              {scenario.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="재판 창 닫기"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {dronesRemaining > 0 && !solvedState && (
            <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/40 bg-amber-950/40 px-4 py-3 text-xs sm:text-sm text-amber-200">
              <ShieldAlert className="h-5 w-5 text-amber-400 shrink-0" />
              <span>
                참고: 법정 내에 아직 <strong>{dronesRemaining}기</strong>의 {scenario.droneLabel}이 남아 있습니다. 드론을 먼저 사격해 처치하면 추가 명중 점수를 얻습니다!
              </span>
            </div>
          )}

          {/* Dilemma Situation */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-sm sm:text-base leading-relaxed text-slate-200">
            {scenario.situation}
          </div>

          {!solvedState ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-slate-400">
                  가장 윤리적이고 올바른 디지털 시민의 선택을 고르세요
                </p>
                {scenario.choices.map((choice, idx) => {
                  const active = selectedIndex === idx;
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      onClick={() => {
                        setSelectedIndex(idx);
                        setWrongMessage(null);
                      }}
                      className={`w-full min-h-[52px] flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                        active
                          ? 'border-sky-400 bg-sky-950/60 text-white'
                          : 'border-slate-800 bg-slate-800/50 text-slate-200 hover:border-slate-700 hover:bg-slate-800'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                          active ? 'bg-sky-500 text-slate-950' : 'bg-slate-700 text-slate-200'
                        }`}
                      >
                        {choice.label}
                      </span>
                      <span className="text-sm leading-relaxed">{choice.text}</span>
                    </button>
                  );
                })}
              </div>

              {wrongMessage && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
                  {wrongMessage}
                </div>
              )}

              <div>
                <label htmlFor="reasoning-input" className="block text-xs font-medium text-slate-400 mb-1.5">
                  판결 이유 한 줄 작성 (선택 · 입력 시 AI 재판관이 최대 +30점 가산)
                </label>
                <input
                  id="reasoning-input"
                  type="text"
                  maxLength={200}
                  value={reasoning}
                  onChange={(e) => setReasoning(e.target.value)}
                  placeholder="예: 친구의 동의 없는 합성은 초상권 침해이기 때문입니다."
                  className="w-full min-h-[44px] rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[48px] flex-1 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-700"
                >
                  돌아가기
                </button>
                <button
                  type="submit"
                  disabled={selectedIndex === null || submitting}
                  className="min-h-[48px] flex-[2] flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>AI 재판관 판결 중...</span>
                    </>
                  ) : (
                    <>
                      <Gavel className="h-4 w-4" />
                      <span>판결 제출하기</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/40 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-emerald-300 font-bold text-base">
                    <CheckCircle2 className="h-5 w-5 shrink-0" />
                    <span>윤리 판결 승인 · 보안 게이트 해제</span>
                  </div>
                  <span className="font-mono-tabular text-sm font-bold text-emerald-300">
                    +{solvedState.pointsEarned}점
                  </span>
                </div>
                <p className="mt-2.5 whitespace-pre-line text-sm leading-relaxed text-slate-200">
                  {solvedState.feedback}
                </p>
              </div>

              <button
                type="button"
                onClick={handleProceed}
                className="min-h-[48px] w-full rounded-xl bg-emerald-500 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-400"
              >
                탈출 보안 게이트 열기
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
