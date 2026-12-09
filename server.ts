import express, { type Request, type Response } from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  authenticateUser,
  type AuthUserSession,
  awardComponentMiniChallenge,
  claimDailyChallenge,
  completeGameLevel,
  getDb,
  getGameState,
  getHardwareFromDb,
  getProgressSummary,
  getQuizQuestionsFromDb,
  getUserSettings,
  markComponentStudied,
  recordAssemblyCompletion,
  recordComponentExploration,
  recordQuizAttempt,
  registerUser,
  setPlayerAvatar,
  signSessionToken,
  unlockBadge,
  updateUserDisplayName,
  updateUserSettings,
  verifySessionToken,
} from './src/server/db.ts';

const COOKIE_NAME = 'ar_explorer_session';

function parseCookieValue(cookieHeader: string | undefined, key: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === key) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

function getSessionFromRequest(req: Request): AuthUserSession | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    const verified = verifySessionToken(bearer);
    if (verified) return verified;
  }
  const cookieToken = parseCookieValue(req.headers.cookie, COOKIE_NAME);
  return verifySessionToken(cookieToken);
}

function verifySameOriginIfCookieAuth(req: Request): boolean {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) return true;
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin || !host) return true;
  try {
    const parsed = new URL(origin);
    return parsed.host === host;
  } catch {
    return false;
  }
}

function setSessionCookie(res: Response, token: string) {
  const isProd = process.env.NODE_ENV === 'production';
  // SameSite=None + Secure allows iframe cookie persistence when HTTPS; fallback cleanly in local HTTP dev
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProd || Boolean(process.env.APP_URL?.startsWith('https://')),
    sameSite: isProd ? 'none' : 'lax',
    maxAge: 7 * 24 * 3600 * 1000,
    path: '/',
  });
}

async function startServer() {
  await getDb();

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', database: 'sqlite' });
  });

  /* ==========================================================================
   * Auth & Profile Routes
   * ======================================================================== */

  app.get('/api/auth/session', async (req, res) => {
    try {
      const session = getSessionFromRequest(req);
      if (!session) {
        return res.json({ authenticated: false, user: null, settings: await getUserSettings('default') });
      }
      const settings = await getUserSettings(session.userKey);
      return res.json({ authenticated: true, user: session, settings });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/register', async (req, res) => {
    try {
      const username = String(req.body?.username ?? '');
      const email = String(req.body?.email ?? '');
      const password = String(req.body?.password ?? '');
      const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName : undefined;
      const rememberMe = Boolean(req.body?.rememberMe);

      const result = await registerUser({ username, email, password, displayName });
      if ('error' in result) {
        return res.status(400).json({ error: result.error });
      }

      const token = signSessionToken(result.user);
      if (rememberMe) {
        setSessionCookie(res, token);
      }
      const settings = await getUserSettings(result.user.userKey);
      return res.status(201).json({ token, user: result.user, settings });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const identifier = String(req.body?.identifier ?? '');
      const password = String(req.body?.password ?? '');
      const rememberMe = Boolean(req.body?.rememberMe);

      const result = await authenticateUser({ identifier, password });
      if ('error' in result) {
        return res.status(401).json({ error: result.error });
      }

      const token = signSessionToken(result.user);
      if (rememberMe) {
        setSessionCookie(res, token);
      }
      const settings = await getUserSettings(result.user.userKey);
      return res.json({ token, user: result.user, settings });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/guest', async (req, res) => {
    try {
      const rawName = String(req.body?.displayName ?? 'Guest Explorer').trim().slice(0, 40) || 'Guest Explorer';
      const guestUser: AuthUserSession = {
        userKey: 'guest',
        username: 'guest',
        email: null,
        displayName: rawName,
        role: 'guest',
      };
      const token = signSessionToken(guestUser, 24 * 3600);
      const settings = await getUserSettings('guest');
      return res.json({ token, user: guestUser, settings });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.clearCookie(COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  });

  app.put('/api/auth/profile', async (req, res) => {
    try {
      if (!verifySameOriginIfCookieAuth(req)) {
        return res.status(403).json({ error: 'Origin mismatch' });
      }
      const session = getSessionFromRequest(req);
      if (!session) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      const displayName = String(req.body?.displayName ?? '').trim().slice(0, 40);
      if (!displayName) {
        return res.status(400).json({ error: 'Display name is required' });
      }

      if (session.role === 'guest') {
        const updatedGuest: AuthUserSession = { ...session, displayName };
        const token = signSessionToken(updatedGuest, 24 * 3600);
        return res.json({ user: updatedGuest, token });
      }

      const updated = await updateUserDisplayName(session.userKey, displayName);
      if (!updated) {
        return res.status(404).json({ error: 'User profile not found' });
      }
      const token = signSessionToken(updated);
      return res.json({ user: updated, token });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  });

  /* ==========================================================================
   * User Preferences & Settings
   * ======================================================================== */

  app.get('/api/settings', async (req, res) => {
    try {
      const session = getSessionFromRequest(req);
      const userKey = session?.userKey ?? 'default';
      const settings = await getUserSettings(userKey);
      res.json({ settings });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.put('/api/settings', async (req, res) => {
    try {
      if (!verifySameOriginIfCookieAuth(req)) {
        return res.status(403).json({ error: 'Origin mismatch' });
      }
      const session = getSessionFromRequest(req);
      const userKey = session?.userKey ?? 'default';
      const settings = await updateUserSettings(userKey, {
        theme: req.body?.theme,
        soundEnabled: typeof req.body?.soundEnabled === 'boolean' ? req.body.soundEnabled : undefined,
        defaultMode: req.body?.defaultMode,
      });
      res.json({ settings });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  /* ==========================================================================
   * Hardware, Quiz & Progress Routes
   * ======================================================================== */

  app.get('/api/hardware', async (_req, res) => {
    try {
      const rows = await getHardwareFromDb();
      res.json({ components: rows });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/quiz/questions', async (req, res) => {
    try {
      const quizType = typeof req.query.type === 'string' ? req.query.type : undefined;
      const difficulty = typeof req.query.difficulty === 'string' ? req.query.difficulty : undefined;
      const questions = await getQuizQuestionsFromDb(quizType, difficulty);
      res.json({ questions });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/progress', async (req, res) => {
    try {
      const session = getSessionFromRequest(req);
      const summary = await getProgressSummary(session?.userKey ?? 'default');
      res.json(summary);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/progress/explore', async (req, res) => {
    try {
      const session = getSessionFromRequest(req);
      const componentId = String(req.body?.componentId ?? '');
      if (!componentId) {
        return res.status(400).json({ error: 'componentId is required' });
      }
      const summary = await recordComponentExploration(componentId, session?.userKey ?? 'default');
      return res.json(summary);
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/progress/study', async (req, res) => {
    try {
      const session = getSessionFromRequest(req);
      const componentId = String(req.body?.componentId ?? '');
      const mode = String(req.body?.mode ?? 'beginner');
      if (!componentId) {
        return res.status(400).json({ error: 'componentId is required' });
      }
      const summary = await markComponentStudied(
        componentId,
        mode,
        session?.userKey ?? 'default',
        session?.displayName
      );
      return res.json(summary);
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/progress/ar-scan', async (req, res) => {
    try {
      const session = getSessionFromRequest(req);
      await unlockBadge('first_ar_scan');
      const summary = await getProgressSummary(session?.userKey ?? 'default');
      res.json(summary);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/progress/assembly', async (req, res) => {
    try {
      const session = getSessionFromRequest(req);
      const stepsCompleted = Number(req.body?.stepsCompleted ?? 7);
      const mistakes = Number(req.body?.mistakes ?? 0);
      const durationSec = Number(req.body?.durationSec ?? 0);
      const summary = await recordAssemblyCompletion(
        { stepsCompleted, mistakes, durationSec },
        session?.userKey ?? 'default',
        session?.displayName
      );
      res.json(summary);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/progress/quiz', async (req, res) => {
    try {
      const session = getSessionFromRequest(req);
      const playerName = String(req.body?.playerName ?? session?.displayName ?? 'Student');
      const quizType = String(req.body?.quizType ?? 'mixed');
      const difficulty = String(req.body?.difficulty ?? 'Beginner');
      const score = Number(req.body?.score ?? 0);
      const totalQuestions = Number(req.body?.totalQuestions ?? 0);
      const timeTakenSec = Number(req.body?.timeTakenSec ?? 0);
      const summary = await recordQuizAttempt(
        {
          playerName,
          quizType,
          difficulty,
          score,
          totalQuestions,
          timeTakenSec,
        },
        session?.userKey ?? 'default'
      );
      res.json(summary);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  /* ==========================================================================
   * Game Campaign, XP, Coins, Daily Challenges & Leaderboard Routes
   * ======================================================================== */

  app.get('/api/game/state', async (req, res) => {
    try {
      const session = getSessionFromRequest(req);
      const gameState = await getGameState(session?.userKey ?? 'default', session?.displayName);
      res.json(gameState);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.put('/api/game/avatar', async (req, res) => {
    try {
      if (!verifySameOriginIfCookieAuth(req)) {
        return res.status(403).json({ error: 'Origin mismatch' });
      }
      const session = getSessionFromRequest(req);
      const avatarId = String(req.body?.avatarId ?? 'architect');
      const gameState = await setPlayerAvatar(
        session?.userKey ?? 'default',
        avatarId,
        session?.displayName
      );
      return res.json(gameState);
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/game/level-complete', async (req, res) => {
    try {
      if (!verifySameOriginIfCookieAuth(req)) {
        return res.status(403).json({ error: 'Origin mismatch' });
      }
      const session = getSessionFromRequest(req);
      const levelNum = Number(req.body?.levelNum ?? 0);
      const accuracy = Number(req.body?.accuracy ?? 0);
      const mistakes = Number(req.body?.mistakes ?? 0);
      const timeTakenSec = Number(req.body?.timeTakenSec ?? 0);
      if (!Number.isInteger(levelNum) || levelNum < 1 || levelNum > 10) {
        return res.status(400).json({ error: 'Invalid levelNum' });
      }
      const result = await completeGameLevel({
        userKey: session?.userKey ?? 'default',
        displayName: session?.displayName,
        levelNum,
        accuracy,
        mistakes,
        timeTakenSec,
      });
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/game/daily-claim', async (req, res) => {
    try {
      if (!verifySameOriginIfCookieAuth(req)) {
        return res.status(403).json({ error: 'Origin mismatch' });
      }
      const session = getSessionFromRequest(req);
      const challengeId = String(req.body?.challengeId ?? '');
      if (!challengeId) {
        return res.status(400).json({ error: 'challengeId is required' });
      }
      const result = await claimDailyChallenge({
        userKey: session?.userKey ?? 'default',
        displayName: session?.displayName,
        challengeId,
      });
      if ('error' in result) {
        return res.status(400).json(result);
      }
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/game/component-bonus', async (req, res) => {
    try {
      if (!verifySameOriginIfCookieAuth(req)) {
        return res.status(403).json({ error: 'Origin mismatch' });
      }
      const session = getSessionFromRequest(req);
      const componentId = String(req.body?.componentId ?? '');
      if (!componentId) {
        return res.status(400).json({ error: 'componentId is required' });
      }
      const result = await awardComponentMiniChallenge({
        userKey: session?.userKey ?? 'default',
        displayName: session?.displayName,
        componentId,
      });
      if ('error' in result) {
        return res.status(400).json(result);
      }
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AR Computer Explorer server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
