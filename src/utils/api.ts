import { INITIAL_SERVERS } from '../data/defaultServers';
import type {
  DifficultyLevel,
  EthicsScenario,
  GameServer,
  PlayerSession,
  PublicServerSummary,
  ServerStatus,
  TargetGrade,
  VerdictRecord,
} from '../types/game';

interface StaticStore {
  adminPassHash: string | null;
  servers: GameServer[];
  sessions: PlayerSession[];
}

const STATIC_STORAGE_KEY = 'ai_tribunal_static_store_v1';
let backendAvailableCache: boolean | null = null;

async function isBackendAvailable(): Promise<boolean> {
  if (backendAvailableCache !== null) return backendAvailableCache;
  if (
    import.meta.env.VITE_STATIC_MODE === 'true' ||
    (typeof window !== 'undefined' &&
      (window.location.hostname.endsWith('.github.io') || window.location.protocol === 'file:'))
  ) {
    backendAvailableCache = false;
    return false;
  }
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      const data = (await res.json()) as { ok?: boolean };
      backendAvailableCache = Boolean(data.ok);
      return backendAvailableCache;
    }
  } catch {
    // No backend available (e.g. GitHub Pages static hosting)
  }
  backendAvailableCache = false;
  return false;
}

function loadStaticStore(): StaticStore {
  try {
    const raw = window.localStorage.getItem(STATIC_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StaticStore>;
      if (Array.isArray(parsed.servers) && parsed.servers.length > 0) {
        return {
          adminPassHash: typeof parsed.adminPassHash === 'string' ? parsed.adminPassHash : null,
          servers: parsed.servers,
          sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        };
      }
    }
  } catch {
    // Ignore parse/storage error
  }
  const initial: StaticStore = {
    adminPassHash: null,
    servers: structuredClone(INITIAL_SERVERS),
    sessions: [],
  };
  saveStaticStore(initial);
  return initial;
}

function saveStaticStore(store: StaticStore): void {
  try {
    window.localStorage.setItem(STATIC_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore quota errors
  }
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await window.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function toSummary(server: GameServer, sessions: PlayerSession[]): PublicServerSummary {
  const tenMinsAgo = Date.now() - 10 * 60 * 1000;
  const serverSessions = sessions.filter((s) => s.serverId === server.id);
  const activePlayerCount = serverSessions.filter(
    (s) => s.status === 'PLAYING' && new Date(s.lastSeenAt).getTime() >= tenMinsAgo,
  ).length;
  const escapedCount = serverSessions.filter((s) => s.status === 'ESCAPED').length;
  const categories = Array.from(new Set(server.scenarios.map((sc) => sc.category))).slice(0, 4);
  return {
    id: server.id,
    name: server.name,
    code: server.code,
    targetGrade: server.targetGrade,
    status: server.status,
    timeLimitMinutes: server.timeLimitMinutes,
    difficulty: server.difficulty,
    description: server.description,
    stageCount: server.scenarios.length,
    activePlayerCount,
    escapedCount,
    categories,
  };
}

export async function apiListServers(): Promise<PublicServerSummary[]> {
  if (await isBackendAvailable()) {
    const res = await fetch('/api/servers');
    if (res.ok) {
      const data = (await res.json()) as { servers: PublicServerSummary[] };
      return data.servers || [];
    }
  }
  const st = loadStaticStore();
  return st.servers.map((srv) => toSummary(srv, st.sessions));
}

export async function apiJoinServer(params: {
  serverId?: string;
  code?: string;
  nickname: string;
  grade: TargetGrade;
}): Promise<{ session: PlayerSession; server: GameServer }> {
  if (await isBackendAvailable()) {
    const res = await fetch('/api/servers/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = (await res.json()) as { session?: PlayerSession; server?: GameServer; error?: string };
    if (!res.ok || !data.session || !data.server) {
      throw new Error(data.error || '서버 입장에 실패했습니다.');
    }
    return { session: data.session, server: data.server };
  }

  const st = loadStaticStore();
  const target = params.serverId
    ? st.servers.find((s) => s.id === params.serverId)
    : st.servers.find((s) => s.code.toUpperCase() === (params.code || '').trim().toUpperCase());

  if (!target) throw new Error('해당 입장 코드 또는 서버를 찾을 수 없습니다.');
  if (target.status === 'LOCKED') throw new Error('현재 관리자가 서버 입장을 잠가두었습니다.');
  if (target.status === 'PAUSED') throw new Error('현재 서버가 일시정지 상태입니다.');

  const now = new Date().toISOString();
  const session: PlayerSession = {
    id: `ses-${Math.random().toString(36).slice(2, 12)}`,
    serverId: target.id,
    nickname: params.nickname.trim().slice(0, 20),
    grade: params.grade,
    currentStage: 1,
    totalStages: target.scenarios.length,
    score: 0,
    hits: 0,
    shotsFired: 0,
    status: 'PLAYING',
    startedAt: now,
    lastSeenAt: now,
    completedAt: null,
    verdicts: [],
  };
  st.sessions.unshift(session);
  saveStaticStore(st);
  return { session, server: target };
}

export async function apiSyncSession(sessionId: string): Promise<{
  sessionStatus?: string;
  serverStatus?: ServerStatus;
} | null> {
  if (await isBackendAvailable()) {
    const res = await fetch(`/api/sessions/${sessionId}/sync`);
    return res.ok ? ((await res.json()) as { sessionStatus?: string; serverStatus?: ServerStatus }) : null;
  }
  const st = loadStaticStore();
  const ses = st.sessions.find((s) => s.id === sessionId);
  if (!ses) return null;
  const srv = st.servers.find((s) => s.id === ses.serverId);
  if (!srv) return null;
  ses.lastSeenAt = new Date().toISOString();
  saveStaticStore(st);
  return { sessionStatus: ses.status, serverStatus: srv.status };
}

export async function apiUpdateProgress(
  sessionId: string,
  patch: {
    currentStage?: number;
    score?: number;
    hits?: number;
    shotsFired?: number;
    status?: 'ESCAPED';
    verdict?: VerdictRecord;
  },
): Promise<PlayerSession | null> {
  if (await isBackendAvailable()) {
    const res = await fetch(`/api/sessions/${sessionId}/progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { session: PlayerSession };
    return data.session;
  }

  const st = loadStaticStore();
  const ses = st.sessions.find((s) => s.id === sessionId);
  if (!ses) return null;
  if (typeof patch.currentStage === 'number') ses.currentStage = patch.currentStage;
  if (typeof patch.score === 'number') ses.score = patch.score;
  if (typeof patch.hits === 'number') ses.hits = patch.hits;
  if (typeof patch.shotsFired === 'number') ses.shotsFired = patch.shotsFired;
  if (patch.status === 'ESCAPED') {
    ses.status = 'ESCAPED';
    ses.completedAt = ses.completedAt || new Date().toISOString();
  }
  if (patch.verdict) {
    ses.verdicts.push(patch.verdict);
  }
  ses.lastSeenAt = new Date().toISOString();
  saveStaticStore(st);
  return ses;
}

export async function apiJudgeReasoning(payload: {
  scenarioTitle: string;
  situation: string;
  selectedText: string;
  correctText: string;
  isCorrect: boolean;
  reasoning: string;
}): Promise<{ feedback: string; bonusPoints: number } | null> {
  if (!(await isBackendAvailable())) return null;
  const res = await fetch('/api/judge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) return null;
  return (await res.json()) as { feedback: string; bonusPoints: number };
}

// --- Admin APIs ---
export async function apiAdminAuthStatus(): Promise<{
  needsFirstRunSetup: boolean;
  envConfigured: boolean;
}> {
  if (await isBackendAvailable()) {
    const res = await fetch('/api/admin/auth-status');
    const data = (await res.json()) as { needsFirstRunSetup?: boolean; envConfigured?: boolean };
    return {
      needsFirstRunSetup: Boolean(data.needsFirstRunSetup),
      envConfigured: Boolean(data.envConfigured),
    };
  }
  const st = loadStaticStore();
  return { needsFirstRunSetup: !st.adminPassHash, envConfigured: false };
}

export async function apiAdminAuth(
  mode: 'claim' | 'login',
  password: string,
): Promise<string> {
  if (await isBackendAvailable()) {
    const res = await fetch(mode === 'claim' ? '/api/admin/claim' : '/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const data = (await res.json()) as { token?: string; error?: string };
    if (!res.ok || !data.token) {
      throw new Error(data.error || '인증에 실패했습니다.');
    }
    return data.token;
  }

  const st = loadStaticStore();
  const hash = await sha256Hex(password.trim());
  if (mode === 'claim') {
    if (st.adminPassHash) throw new Error('이미 관리자 비밀번호가 설정되어 있습니다.');
    st.adminPassHash = hash;
    saveStaticStore(st);
    return 'static-admin-session';
  }
  if (!st.adminPassHash || st.adminPassHash !== hash) {
    throw new Error('관리자 비밀번호가 일치하지 않습니다.');
  }
  return 'static-admin-session';
}

export async function apiAdminGetServers(
  token: string,
): Promise<{ servers: GameServer[]; sessions: PlayerSession[]; unauthorized?: boolean }> {
  if (await isBackendAvailable()) {
    const res = await fetch('/api/admin/servers', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) return { servers: [], sessions: [], unauthorized: true };
    const data = (await res.json()) as { servers: GameServer[]; sessions: PlayerSession[] };
    return { servers: data.servers || [], sessions: data.sessions || [] };
  }
  const st = loadStaticStore();
  return { servers: st.servers, sessions: st.sessions };
}

export async function apiAdminCreateServer(
  token: string,
  payload: {
    name: string;
    code: string;
    targetGrade: TargetGrade;
    difficulty: DifficultyLevel;
    timeLimitMinutes: number;
    status: ServerStatus;
  },
): Promise<GameServer> {
  if (await isBackendAvailable()) {
    const res = await fetch('/api/admin/servers', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { server?: GameServer; error?: string };
    if (!res.ok || !data.server) throw new Error(data.error || '서버 생성에 실패했습니다.');
    return data.server;
  }

  const st = loadStaticStore();
  const code = payload.code.trim().toUpperCase();
  if (st.servers.some((s) => s.code.toUpperCase() === code)) {
    throw new Error('이미 사용 중인 입장 코드입니다.');
  }
  const now = new Date().toISOString();
  const newServer: GameServer = {
    id: `srv-${Math.random().toString(36).slice(2, 10)}`,
    name: payload.name.trim(),
    code,
    targetGrade: payload.targetGrade,
    status: payload.status,
    timeLimitMinutes: payload.timeLimitMinutes,
    difficulty: payload.difficulty,
    description: `${payload.targetGrade} 대상 AI 윤리 재판소 방탈출 서버입니다.`,
    scenarios: [
      {
        id: `scn-${Date.now().toString(36)}`,
        order: 1,
        category: '디지털 시민 의식',
        title: 'SNS 사진 업로드와 친구 동의',
        situation: '학교 체험학습에서 찍은 사진에 뒷자리에 앉은 친구의 우스꽝스러운 표정이 찍혔다. 내 SNS에 바로 올려도 될까?',
        choices: [
          { id: 'c1', label: 'A', text: '내 계정이니 친구에게 말하지 않고 그냥 올린다.' },
          { id: 'c2', label: 'B', text: '당사자 동의를 구하거나 얼굴을 모자이크·스티커로 가린 뒤 올린다.' },
          { id: 'c3', label: 'C', text: '친구 얼굴만 확대해서 짤로 만들어 올린다.' },
        ],
        correctChoiceIndex: 1,
        explanation: '타인의 모습이 담긴 사진은 초상권이 있으므로 당사자의 동의를 얻거나 개인을 알아볼 수 없게 배려해야 합니다.',
        droneCount: 3,
        droneLabel: '초상권 침해 드론',
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
  st.servers.unshift(newServer);
  saveStaticStore(st);
  return newServer;
}

export async function apiAdminUpdateServer(token: string, server: GameServer): Promise<GameServer> {
  if (await isBackendAvailable()) {
    const res = await fetch(`/api/admin/servers/${server.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        name: server.name,
        code: server.code,
        targetGrade: server.targetGrade,
        status: server.status,
        timeLimitMinutes: server.timeLimitMinutes,
        difficulty: server.difficulty,
        description: server.description,
        scenarios: server.scenarios,
      }),
    });
    const data = (await res.json()) as { server?: GameServer; error?: string };
    if (!res.ok || !data.server) throw new Error(data.error || '저장에 실패했습니다.');
    return data.server;
  }

  const st = loadStaticStore();
  const idx = st.servers.findIndex((s) => s.id === server.id);
  if (idx === -1) throw new Error('서버를 찾을 수 없습니다.');
  const updated = { ...server, updatedAt: new Date().toISOString() };
  st.servers[idx] = updated;
  saveStaticStore(st);
  return updated;
}

export async function apiAdminDeleteServer(token: string, serverId: string): Promise<void> {
  if (await isBackendAvailable()) {
    const res = await fetch(`/api/admin/servers/${serverId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error('서버 삭제에 실패했습니다.');
    return;
  }
  const st = loadStaticStore();
  st.servers = st.servers.filter((s) => s.id !== serverId);
  st.sessions = st.sessions.filter((ses) => ses.serverId !== serverId);
  saveStaticStore(st);
}

export async function apiAdminResetServerLogs(token: string, serverId: string): Promise<void> {
  if (await isBackendAvailable()) {
    const res = await fetch(`/api/admin/servers/${serverId}/reset`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error('초기화에 실패했습니다.');
    return;
  }
  const st = loadStaticStore();
  st.sessions = st.sessions.filter((ses) => ses.serverId !== serverId);
  saveStaticStore(st);
}

export async function apiAdminKickSession(token: string, sessionId: string): Promise<void> {
  if (await isBackendAvailable()) {
    const res = await fetch(`/api/admin/sessions/${sessionId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error('세션 처리 중 오류가 발생했습니다.');
    return;
  }
  const st = loadStaticStore();
  const ses = st.sessions.find((s) => s.id === sessionId);
  if (ses) {
    if (ses.status === 'KICKED') {
      st.sessions = st.sessions.filter((s) => s.id !== sessionId);
    } else {
      ses.status = 'KICKED';
    }
    saveStaticStore(st);
  }
}

export async function apiAdminGenerateScenario(
  token: string,
  topic: string,
  targetGrade: TargetGrade,
): Promise<EthicsScenario> {
  if (!(await isBackendAvailable())) {
    throw new Error('AI 시나리오 자동 생성은 Node/Express 서버 실행 환경(GEMINI_API_KEY 설정)에서 지원됩니다. GitHub Pages 정적 모드에서는 "직접 추가"를 이용해 주세요.');
  }
  const res = await fetch('/api/admin/generate-scenario', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ topic, targetGrade }),
  });
  const data = (await res.json()) as { scenario?: EthicsScenario; error?: string };
  if (!res.ok || !data.scenario) {
    throw new Error(data.error || 'AI 시나리오 생성에 실패했습니다.');
  }
  return data.scenario;
}
