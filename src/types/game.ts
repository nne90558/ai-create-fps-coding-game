export type ServerStatus = 'OPEN' | 'PAUSED' | 'LOCKED';
export type DifficultyLevel = 'EASY' | 'NORMAL' | 'HARD';
export type TargetGrade = '중1' | '중2' | '중3' | '중2~3' | '중1~3';
export type SessionStatus = 'PLAYING' | 'ESCAPED' | 'KICKED';

export interface ScenarioChoice {
  id: string;
  label: 'A' | 'B' | 'C';
  text: string;
}

export interface EthicsScenario {
  id: string;
  order: number;
  category: string;
  title: string;
  situation: string;
  choices: ScenarioChoice[];
  correctChoiceIndex: number;
  explanation: string;
  droneCount: number;
  droneLabel: string;
}

export interface GameServer {
  id: string;
  name: string;
  code: string;
  targetGrade: TargetGrade;
  status: ServerStatus;
  timeLimitMinutes: number;
  difficulty: DifficultyLevel;
  description: string;
  scenarios: EthicsScenario[];
  createdAt: string;
  updatedAt: string;
}

export interface PublicServerSummary {
  id: string;
  name: string;
  code: string;
  targetGrade: TargetGrade;
  status: ServerStatus;
  timeLimitMinutes: number;
  difficulty: DifficultyLevel;
  description: string;
  stageCount: number;
  activePlayerCount: number;
  escapedCount: number;
  categories: string[];
}

export interface VerdictRecord {
  scenarioId: string;
  scenarioTitle: string;
  selectedIndex: number;
  isCorrect: boolean;
  reasoning: string;
  aiFeedback: string;
  pointsEarned: number;
  timestamp: string;
}

export interface PlayerSession {
  id: string;
  serverId: string;
  nickname: string;
  grade: TargetGrade;
  currentStage: number;
  totalStages: number;
  score: number;
  hits: number;
  shotsFired: number;
  status: SessionStatus;
  startedAt: string;
  lastSeenAt: string;
  completedAt: string | null;
  verdicts: VerdictRecord[];
}
