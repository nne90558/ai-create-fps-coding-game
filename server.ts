import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import { INITIAL_SERVERS } from './src/data/defaultServers.ts';
import type {
  DifficultyLevel,
  EthicsScenario,
  GameServer,
  PlayerSession,
  PublicServerSummary,
  ServerStatus,
  TargetGrade,
  VerdictRecord,
} from './src/types/game.ts';

interface StoreData {
  adminPasswordHash: string | null;
  servers: GameServer[];
  sessions: PlayerSession[];
}

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'tribunal-store.json');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

function getEnvAdminPasscode(): string {
  return (process.env.ADMIN_PASSCODE ?? '').trim();
}

function loadStore(): StoreData {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORE_PATH)) {
    const initial: StoreData = {
      adminPasswordHash: null,
      servers: structuredClone(INITIAL_SERVERS),
      sessions: [],
    };
    saveStore(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    return {
      adminPasswordHash: typeof parsed.adminPasswordHash === 'string' ? parsed.adminPasswordHash : null,
      servers: Array.isArray(parsed.servers) && parsed.servers.length > 0 ? parsed.servers : structuredClone(INITIAL_SERVERS),
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
    };
  } catch {
    const fallback: StoreData = {
      adminPasswordHash: null,
      servers: structuredClone(INITIAL_SERVERS),
      sessions: [],
    };
    saveStore(fallback);
    return fallback;
  }
}

function saveStore(data: StoreData): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = `${STORE_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function safeEqualText(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function signAdminToken(): string {
  const payload = Buffer.from(
    JSON.stringify({
      role: 'admin',
      exp: Date.now() + 12 * 60 * 60 * 1000,
    }),
    'utf8',
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (!safeEqualText(sig, expectedSig)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return decoded.role === 'admin' && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !verifyAdminToken(match[1])) {
    res.status(401).json({ error: '관리자 인증이 필요합니다. 다시 로그인해 주세요.' });
    return;
  }
  next();
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function toPublicSummary(server: GameServer, sessions: PlayerSession[]): PublicServerSummary {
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

function sanitizeScenarios(raw: unknown): EthicsScenario[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 20) return null;
  const clean: EthicsScenario[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Partial<EthicsScenario>;
    if (
      !item ||
      typeof item.title !== 'string' ||
      typeof item.category !== 'string' ||
      typeof item.situation !== 'string' ||
      typeof item.explanation !== 'string' ||
      !Array.isArray(item.choices) ||
      item.choices.length !== 3
    ) {
      return null;
    }
    const labels: Array<'A' | 'B' | 'C'> = ['A', 'B', 'C'];
    const choices = item.choices.map((c, idx) => ({
      id: typeof c?.id === 'string' && c.id ? c.id : `c${idx + 1}`,
      label: labels[idx],
      text: String(c?.text ?? '').trim().slice(0, 300),
    }));
    if (choices.some((c) => !c.text)) return null;
    const correctChoiceIndex =
      typeof item.correctChoiceIndex === 'number' && item.correctChoiceIndex >= 0 && item.correctChoiceIndex <= 2
        ? Math.floor(item.correctChoiceIndex)
        : 0;
    const droneCount =
      typeof item.droneCount === 'number' && item.droneCount >= 1 && item.droneCount <= 8
        ? Math.floor(item.droneCount)
        : 3;

    clean.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 60) : `scn-${crypto.randomUUID().slice(0, 8)}`,
      order: i + 1,
      category: item.category.trim().slice(0, 40) || '디지털 윤리',
      title: item.title.trim().slice(0, 100),
      situation: item.situation.trim().slice(0, 800),
      choices,
      correctChoiceIndex,
      explanation: item.explanation.trim().slice(0, 600),
      droneCount,
      droneLabel: typeof item.droneLabel === 'string' && item.droneLabel.trim() ? item.droneLabel.trim().slice(0, 30) : '오류 데이터 드론',
    });
  }
  return clean;
}

const VALID_STATUSES: ServerStatus[] = ['OPEN', 'PAUSED', 'LOCKED'];
const VALID_DIFFICULTIES: DifficultyLevel[] = ['EASY', 'NORMAL', 'HARD'];
const VALID_GRADES: TargetGrade[] = ['중1', '중2', '중3', '중2~3', '중1~3'];

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  let store = loadStore();

  // --- Public Server & Gameplay Endpoints ---
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/servers', (_req, res) => {
    const summaries = store.servers.map((srv) => toPublicSummary(srv, store.sessions));
    res.json({ servers: summaries });
  });

  app.post('/api/servers/join', (req, res) => {
    const body = req.body as {
      serverId?: unknown;
      code?: unknown;
      nickname?: unknown;
      grade?: unknown;
    };
    const nickname = typeof body.nickname === 'string' ? body.nickname.trim().slice(0, 20) : '';
    if (nickname.length < 1) {
      res.status(400).json({ error: '학생 닉네임(또는 이름)을 입력해 주세요.' });
      return;
    }

    const grade: TargetGrade = VALID_GRADES.includes(body.grade as TargetGrade)
      ? (body.grade as TargetGrade)
      : '중1';

    let targetServer: GameServer | undefined;
    const requestedServerId = typeof body.serverId === 'string' ? body.serverId.trim() : '';
    const requestedCode = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
    if (requestedServerId) {
      targetServer = store.servers.find((s) => s.id === requestedServerId);
    } else if (requestedCode) {
      targetServer = store.servers.find((s) => s.code.toUpperCase() === requestedCode);
    }

    if (!targetServer) {
      res.status(404).json({ error: '해당 입장 코드 또는 서버를 찾을 수 없습니다.' });
      return;
    }

    if (targetServer.status === 'LOCKED') {
      res.status(403).json({ error: '현재 관리자가 서버 입장을 잠가두었습니다.' });
      return;
    }
    if (targetServer.status === 'PAUSED') {
      res.status(403).json({ error: '현재 서버가 일시정지 상태입니다. 관리자에게 문의하세요.' });
      return;
    }
    if (targetServer.scenarios.length === 0) {
      res.status(400).json({ error: '이 서버에는 아직 출제된 윤리 시나리오가 없습니다.' });
      return;
    }

    const now = new Date().toISOString();
    const session: PlayerSession = {
      id: `ses-${crypto.randomUUID().slice(0, 12)}`,
      serverId: targetServer.id,
      nickname,
      grade,
      currentStage: 1,
      totalStages: targetServer.scenarios.length,
      score: 0,
      hits: 0,
      shotsFired: 0,
      status: 'PLAYING',
      startedAt: now,
      lastSeenAt: now,
      completedAt: null,
      verdicts: [],
    };

    store.sessions.unshift(session);
    if (store.sessions.length > 500) {
      store.sessions = store.sessions.slice(0, 500);
    }
    saveStore(store);

    res.json({ session, server: targetServer });
  });

  app.get('/api/sessions/:sessionId/sync', (req, res) => {
    const session = store.sessions.find((s) => s.id === req.params.sessionId);
    if (!session) {
      res.status(404).json({ error: '세션을 찾을 수 없습니다.' });
      return;
    }
    const server = store.servers.find((srv) => srv.id === session.serverId);
    if (!server) {
      res.status(404).json({ error: '서버가 삭제되었습니다.' });
      return;
    }
    session.lastSeenAt = new Date().toISOString();
    res.json({
      sessionStatus: session.status,
      serverStatus: server.status,
      serverName: server.name,
      timeLimitMinutes: server.timeLimitMinutes,
      difficulty: server.difficulty,
      scenarios: server.scenarios,
    });
  });

  app.post('/api/sessions/:sessionId/progress', (req, res) => {
    const session = store.sessions.find((s) => s.id === req.params.sessionId);
    if (!session) {
      res.status(404).json({ error: '세션을 찾을 수 없습니다.' });
      return;
    }
    if (session.status === 'KICKED') {
      res.status(403).json({ error: '관리자에 의해 퇴장 처리된 세션입니다.' });
      return;
    }

    const body = req.body as {
      currentStage?: unknown;
      score?: unknown;
      hits?: unknown;
      shotsFired?: unknown;
      status?: unknown;
      verdict?: unknown;
    };

    if (typeof body.currentStage === 'number' && Number.isFinite(body.currentStage)) {
      session.currentStage = Math.max(1, Math.min(session.totalStages, Math.floor(body.currentStage)));
    }
    if (typeof body.score === 'number' && Number.isFinite(body.score)) {
      session.score = Math.max(0, Math.min(100000, Math.floor(body.score)));
    }
    if (typeof body.hits === 'number' && Number.isFinite(body.hits)) {
      session.hits = Math.max(0, Math.floor(body.hits));
    }
    if (typeof body.shotsFired === 'number' && Number.isFinite(body.shotsFired)) {
      session.shotsFired = Math.max(0, Math.floor(body.shotsFired));
    }
    if (body.status === 'ESCAPED') {
      session.status = 'ESCAPED';
      session.completedAt = session.completedAt || new Date().toISOString();
    }

    if (body.verdict && typeof body.verdict === 'object') {
      const v = body.verdict as Partial<VerdictRecord>;
      if (typeof v.scenarioId === 'string' && typeof v.scenarioTitle === 'string') {
        session.verdicts.push({
          scenarioId: v.scenarioId.slice(0, 60),
          scenarioTitle: v.scenarioTitle.slice(0, 120),
          selectedIndex: typeof v.selectedIndex === 'number' ? v.selectedIndex : 0,
          isCorrect: Boolean(v.isCorrect),
          reasoning: typeof v.reasoning === 'string' ? v.reasoning.slice(0, 400) : '',
          aiFeedback: typeof v.aiFeedback === 'string' ? v.aiFeedback.slice(0, 600) : '',
          pointsEarned: typeof v.pointsEarned === 'number' ? Math.max(0, Math.floor(v.pointsEarned)) : 0,
          timestamp: new Date().toISOString(),
        });
      }
    }

    session.lastSeenAt = new Date().toISOString();
    saveStore(store);
    res.json({ session });
  });

  // --- Server-Side Gemini AI Judge Endpoint ---
  app.post('/api/judge', async (req, res) => {
    const body = req.body as {
      scenarioTitle?: unknown;
      situation?: unknown;
      selectedText?: unknown;
      correctText?: unknown;
      isCorrect?: unknown;
      reasoning?: unknown;
    };

    const reasoning = typeof body.reasoning === 'string' ? body.reasoning.trim().slice(0, 300) : '';
    const scenarioTitle = typeof body.scenarioTitle === 'string' ? body.scenarioTitle.trim().slice(0, 120) : '';
    const situation = typeof body.situation === 'string' ? body.situation.trim().slice(0, 600) : '';
    const selectedText = typeof body.selectedText === 'string' ? body.selectedText.trim().slice(0, 300) : '';
    const correctText = typeof body.correctText === 'string' ? body.correctText.trim().slice(0, 300) : '';
    const isCorrect = Boolean(body.isCorrect);

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini AI 재판관 기능을 사용하려면 Settings > Secrets에서 GEMINI_API_KEY를 설정해 주세요.',
      });
      return;
    }

    try {
      const prompt = [
        `당신은 중학교 1~3학년 학생들을 위한 친절하고 명쾌한 'AI 디지털 윤리 재판관'입니다.`,
        `사건 제목: ${scenarioTitle}`,
        `사건 상황: ${situation}`,
        `학생이 고른 선택지: ${selectedText} (${isCorrect ? '옳은 판결' : '보완이 필요한 판결'})`,
        `모범 윤리 선택지: ${correctText}`,
        `학생이 적은 판결 이유: ${reasoning || '(이유 미입력)'}`,
        `학생 눈높이에 맞게 2~3문장으로 따뜻하면서도 핵심 윤리 원칙(존중, 책임, 팩트체크, 프라이버시 등)이 드러나는 판결문을 한국어로 작성하고, 학생 이유의 성실함과 논리성에 따라 0~30점 사이의 bonusPoints를 부여하세요.`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              feedback: {
                type: Type.STRING,
                description: '중학생 눈높이에 맞춘 2~3문장의 한국어 AI 재판관 판평',
              },
              bonusPoints: {
                type: Type.INTEGER,
                description: '학생 판결 이유에 대한 추가 점수 (0~30)',
              },
            },
            required: ['feedback', 'bonusPoints'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        feedback?: string;
        bonusPoints?: number;
      };
      const bonus = typeof parsed.bonusPoints === 'number' ? Math.max(0, Math.min(30, Math.round(parsed.bonusPoints))) : 10;
      res.json({
        feedback: parsed.feedback || '디지털 시민으로서 신중하게 고민한 점이 훌륭합니다.',
        bonusPoints: reasoning ? bonus : 0,
      });
    } catch (err) {
      console.error('Gemini judge error:', err);
      res.status(502).json({
        error: 'AI 재판관 분석 요청 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
      });
    }
  });

  // --- Admin Auth Endpoints ---
  app.get('/api/admin/auth-status', (_req, res) => {
    const envPass = getEnvAdminPasscode();
    res.json({
      envConfigured: Boolean(envPass),
      needsFirstRunSetup: !envPass && !store.adminPasswordHash,
    });
  });

  app.post('/api/admin/claim', (req, res) => {
    const envPass = getEnvAdminPasscode();
    if (envPass || store.adminPasswordHash) {
      res.status(409).json({ error: '이미 관리자 비밀번호가 설정되어 있습니다.' });
      return;
    }
    const body = req.body as { password?: unknown };
    const password = typeof body.password === 'string' ? body.password.trim() : '';
    if (password.length < 4 || password.length > 64) {
      res.status(400).json({ error: '관리자 비밀번호는 4자 이상 64자 이하로 설정해 주세요.' });
      return;
    }

    store.adminPasswordHash = hashPassword(password);
    saveStore(store);
    res.json({ token: signAdminToken() });
  });

  app.post('/api/admin/login', (req, res) => {
    const body = req.body as { password?: unknown };
    const password = typeof body.password === 'string' ? body.password.trim() : '';
    if (!password) {
      res.status(400).json({ error: '비밀번호를 입력해 주세요.' });
      return;
    }

    const envPass = getEnvAdminPasscode();
    let valid = false;
    if (envPass) {
      valid = safeEqualText(password, envPass);
    } else if (store.adminPasswordHash) {
      valid = verifyPasswordHash(password, store.adminPasswordHash);
    } else {
      res.status(400).json({ error: '최초 관리자 비밀번호 설정이 필요합니다.' });
      return;
    }

    if (!valid) {
      res.status(401).json({ error: '관리자 비밀번호가 일치하지 않습니다.' });
      return;
    }

    res.json({ token: signAdminToken() });
  });

  // --- Admin Server & Scenario Management Endpoints ---
  app.get('/api/admin/servers', requireAdmin, (_req, res) => {
    res.json({
      servers: store.servers,
      sessions: store.sessions,
    });
  });

  app.post('/api/admin/servers', requireAdmin, (req, res) => {
    const body = req.body as {
      name?: unknown;
      code?: unknown;
      targetGrade?: unknown;
      status?: unknown;
      timeLimitMinutes?: unknown;
      difficulty?: unknown;
      description?: unknown;
      scenarios?: unknown;
    };

    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : '';
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 14) : '';
    if (!name || code.length < 3) {
      res.status(400).json({ error: '서버 이름과 3자 이상의 영문·숫자 입장 코드를 입력해 주세요.' });
      return;
    }
    if (store.servers.some((s) => s.code.toUpperCase() === code)) {
      res.status(409).json({ error: '이미 사용 중인 입장 코드입니다.' });
      return;
    }

    const targetGrade: TargetGrade = VALID_GRADES.includes(body.targetGrade as TargetGrade)
      ? (body.targetGrade as TargetGrade)
      : '중1~3';
    const status: ServerStatus = VALID_STATUSES.includes(body.status as ServerStatus)
      ? (body.status as ServerStatus)
      : 'OPEN';
    const difficulty: DifficultyLevel = VALID_DIFFICULTIES.includes(body.difficulty as DifficultyLevel)
      ? (body.difficulty as DifficultyLevel)
      : 'NORMAL';
    const timeLimitMinutes =
      typeof body.timeLimitMinutes === 'number' && body.timeLimitMinutes >= 3 && body.timeLimitMinutes <= 90
        ? Math.floor(body.timeLimitMinutes)
        : 15;
    const description =
      typeof body.description === 'string' && body.description.trim()
        ? body.description.trim().slice(0, 300)
        : `${targetGrade} 대상 AI 윤리 재판소 방탈출 서버입니다.`;

    const customScenarios = sanitizeScenarios(body.scenarios);
    const defaultStarter: EthicsScenario[] = customScenarios ?? [
      {
        id: `scn-${crypto.randomUUID().slice(0, 8)}`,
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
    ];

    const now = new Date().toISOString();
    const newServer: GameServer = {
      id: `srv-${crypto.randomUUID().slice(0, 8)}`,
      name,
      code,
      targetGrade,
      status,
      timeLimitMinutes,
      difficulty,
      description,
      scenarios: defaultStarter,
      createdAt: now,
      updatedAt: now,
    };

    store.servers.unshift(newServer);
    saveStore(store);
    res.status(201).json({ server: newServer });
  });

  app.patch('/api/admin/servers/:id', requireAdmin, (req, res) => {
    const server = store.servers.find((s) => s.id === req.params.id);
    if (!server) {
      res.status(404).json({ error: '서버를 찾을 수 없습니다.' });
      return;
    }

    const body = req.body as {
      name?: unknown;
      code?: unknown;
      targetGrade?: unknown;
      status?: unknown;
      timeLimitMinutes?: unknown;
      difficulty?: unknown;
      description?: unknown;
      scenarios?: unknown;
    };

    if (typeof body.name === 'string' && body.name.trim()) {
      server.name = body.name.trim().slice(0, 60);
    }
    if (typeof body.code === 'string' && body.code.trim()) {
      const nextCode = body.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 14);
      if (nextCode.length < 3) {
        res.status(400).json({ error: '입장 코드는 3자 이상이어야 합니다.' });
        return;
      }
      if (store.servers.some((s) => s.id !== server.id && s.code.toUpperCase() === nextCode)) {
        res.status(409).json({ error: '이미 다른 서버가 사용 중인 코드입니다.' });
        return;
      }
      server.code = nextCode;
    }
    if (VALID_GRADES.includes(body.targetGrade as TargetGrade)) {
      server.targetGrade = body.targetGrade as TargetGrade;
    }
    if (VALID_STATUSES.includes(body.status as ServerStatus)) {
      server.status = body.status as ServerStatus;
    }
    if (VALID_DIFFICULTIES.includes(body.difficulty as DifficultyLevel)) {
      server.difficulty = body.difficulty as DifficultyLevel;
    }
    if (typeof body.timeLimitMinutes === 'number' && body.timeLimitMinutes >= 3 && body.timeLimitMinutes <= 90) {
      server.timeLimitMinutes = Math.floor(body.timeLimitMinutes);
    }
    if (typeof body.description === 'string') {
      server.description = body.description.trim().slice(0, 300);
    }
    if (body.scenarios !== undefined) {
      const cleaned = sanitizeScenarios(body.scenarios);
      if (!cleaned) {
        res.status(400).json({ error: '시나리오 형식이 올바르지 않습니다. 최소 1개 이상의 문제와 3개 선택지가 필요합니다.' });
        return;
      }
      server.scenarios = cleaned;
    }

    server.updatedAt = new Date().toISOString();
    saveStore(store);
    res.json({ server });
  });

  app.delete('/api/admin/servers/:id', requireAdmin, (req, res) => {
    const idx = store.servers.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: '서버를 찾을 수 없습니다.' });
      return;
    }
    const [removed] = store.servers.splice(idx, 1);
    store.sessions = store.sessions.filter((ses) => ses.serverId !== removed.id);
    saveStore(store);
    res.json({ deletedId: removed.id });
  });

  app.post('/api/admin/servers/:id/reset', requireAdmin, (req, res) => {
    const server = store.servers.find((s) => s.id === req.params.id);
    if (!server) {
      res.status(404).json({ error: '서버를 찾을 수 없습니다.' });
      return;
    }
    store.sessions = store.sessions.filter((ses) => ses.serverId !== server.id);
    saveStore(store);
    res.json({ ok: true });
  });

  app.delete('/api/admin/sessions/:sessionId', requireAdmin, (req, res) => {
    const session = store.sessions.find((s) => s.id === req.params.sessionId);
    if (!session) {
      res.status(404).json({ error: '세션을 찾을 수 없습니다.' });
      return;
    }
    if (session.status === 'KICKED') {
      store.sessions = store.sessions.filter((s) => s.id !== session.id);
    } else {
      session.status = 'KICKED';
    }
    saveStore(store);
    res.json({ ok: true });
  });

  // --- Admin Gemini Scenario Generator ---
  app.post('/api/admin/generate-scenario', requireAdmin, async (req, res) => {
    const body = req.body as { topic?: unknown; targetGrade?: unknown };
    const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 100) : '';
    const targetGrade = VALID_GRADES.includes(body.targetGrade as TargetGrade)
      ? (body.targetGrade as TargetGrade)
      : '중1~3';

    if (!topic) {
      res.status(400).json({ error: '생성할 시나리오 주제를 입력해 주세요.' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini AI 시나리오 생성을 사용하려면 Settings > Secrets에서 GEMINI_API_KEY를 설정해 주세요.',
      });
      return;
    }

    try {
      const prompt = [
        `한국 ${targetGrade} 중학생을 위한 디지털 윤리 및 디지털 리터러시 교육 게임 'AI 윤리 재판소'의 새로운 사건 시나리오 1개를 만들어 주세요.`,
        `주제: ${topic}`,
        `학생이 실제로 학교·SNS·게임·AI 사용 중 겪을 만한 생생한 딜레마 상황(2~3문장), 선택지 3개(그중 윤리적이고 디지털 리터러시가 높은 정답 1개), 명확한 교육적 해설, 그리고 이 사건을 지키는 사이버 위협 드론 이름을 작성하세요.`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              category: { type: Type.STRING },
              title: { type: Type.STRING },
              situation: { type: Type.STRING },
              choices: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              correctChoiceIndex: { type: Type.INTEGER },
              explanation: { type: Type.STRING },
              droneLabel: { type: Type.STRING },
            },
            required: ['category', 'title', 'situation', 'choices', 'correctChoiceIndex', 'explanation', 'droneLabel'],
          },
        },
      });

      const raw = JSON.parse((response.text ?? '{}').trim()) as {
        category?: string;
        title?: string;
        situation?: string;
        choices?: string[];
        correctChoiceIndex?: number;
        explanation?: string;
        droneLabel?: string;
      };

      const labels: Array<'A' | 'B' | 'C'> = ['A', 'B', 'C'];
      const choices = (Array.isArray(raw.choices) ? raw.choices : ['선택지 A', '선택지 B', '선택지 C'])
        .slice(0, 3)
        .map((text, idx) => ({
          id: `c${idx + 1}`,
          label: labels[idx],
          text: String(text),
        }));
      while (choices.length < 3) {
        const idx = choices.length;
        choices.push({ id: `c${idx + 1}`, label: labels[idx], text: '추가 선택지' });
      }

      const scenario: EthicsScenario = {
        id: `scn-${crypto.randomUUID().slice(0, 8)}`,
        order: 1,
        category: (raw.category || '디지털 윤리').slice(0, 40),
        title: (raw.title || topic).slice(0, 100),
        situation: (raw.situation || '').slice(0, 800),
        choices,
        correctChoiceIndex:
          typeof raw.correctChoiceIndex === 'number' && raw.correctChoiceIndex >= 0 && raw.correctChoiceIndex <= 2
            ? Math.floor(raw.correctChoiceIndex)
            : 0,
        explanation: (raw.explanation || '').slice(0, 600),
        droneCount: 4,
        droneLabel: (raw.droneLabel || '데이터 오류 드론').slice(0, 30),
      };

      res.json({ scenario });
    } catch (err) {
      console.error('Gemini scenario generation error:', err);
      res.status(502).json({ error: 'AI 시나리오 생성 중 오류가 발생했습니다.' });
    }
  });

  // --- Vite / Static Hosting ---
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AI Ethics Tribunal server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
