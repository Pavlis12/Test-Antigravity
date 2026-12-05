import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash || '').split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function createStore(dbFilePath) {
  const dir = path.dirname(dbFilePath);
  fs.mkdirSync(dir, { recursive: true });

  function createInitialState() {
    const demoUserId = crypto.randomUUID();
    const now = new Date().toISOString();
    return {
      users: [
        {
          id: demoUserId,
          username: 'demo',
          displayName: 'Euler Explorer',
          passwordHash: hashPassword('calculus123'),
          createdAt: now,
        },
      ],
      sessions: [],
      favorites: [
        {
          id: crypto.randomUUID(),
          userId: demoUserId,
          title: 'Damped Oscillation Derivative',
          mode: 'derivative',
          expression: 'exp(-x) * sin(2*x)',
          variable: 'x',
          order: 1,
          lowerBound: '',
          upperBound: '',
          evalAt: '0',
          resultText: '-exp(-x)*sin(2*x)+2*exp(-x)*cos(2*x)',
          resultLatex: '-e^{-x} \\sin\\left(2x\\right) + 2e^{-x} \\cos\\left(2x\\right)',
          notes: 'Classic underdamped harmonic motion rate of change.',
          createdAt: now,
          updatedAt: now,
        },
        {
          id: crypto.randomUUID(),
          userId: demoUserId,
          title: 'Area Under Parabola',
          mode: 'definite_integral',
          expression: 'x^2 + 1',
          variable: 'x',
          order: 1,
          lowerBound: '0',
          upperBound: '3',
          evalAt: '',
          resultText: '12',
          resultLatex: '12',
          notes: 'Exact definite integral from 0 to 3.',
          createdAt: now,
          updatedAt: now,
        },
        {
          id: crypto.randomUUID(),
          userId: demoUserId,
          title: 'Gaussian Bell Integral',
          mode: 'definite_integral',
          expression: 'exp(-x^2)',
          variable: 'x',
          order: 1,
          lowerBound: '-2',
          upperBound: '2',
          evalAt: '',
          resultText: '1.7641627815',
          resultLatex: '1.7641627815',
          notes: 'Non-elementary antiderivative evaluated numerically.',
          createdAt: now,
          updatedAt: now,
        },
      ],
    };
  }

  function load() {
    if (!fs.existsSync(dbFilePath)) {
      const initial = createInitialState();
      save(initial);
      return initial;
    }
    const raw = fs.readFileSync(dbFilePath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
    };
  }

  function save(data) {
    const tmpPath = `${dbFilePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, dbFilePath);
  }

  function sanitizeUser(user) {
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      createdAt: user.createdAt,
    };
  }

  function registerUser({ username, displayName, password }) {
    const cleanUsername = String(username || '').trim().toLowerCase();
    const cleanDisplayName = String(displayName || username || '').trim();
    const rawPassword = String(password || '');

    if (!/^[a-z0-9_.-]{3,32}$/.test(cleanUsername)) {
      throw new Error('Username must be 3-32 characters (letters, numbers, _, ., -).');
    }
    if (rawPassword.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }

    const db = load();
    if (db.users.some((u) => u.username === cleanUsername)) {
      throw new Error('That username is already taken.');
    }

    const user = {
      id: crypto.randomUUID(),
      username: cleanUsername,
      displayName: cleanDisplayName || cleanUsername,
      passwordHash: hashPassword(rawPassword),
      createdAt: new Date().toISOString(),
    };
    db.users.push(user);

    const token = crypto.randomBytes(32).toString('hex');
    db.sessions.push({
      token,
      userId: user.id,
      expiresAt: Date.now() + SESSION_TTL_MS,
    });

    save(db);
    return { user: sanitizeUser(user), token };
  }

  function loginUser({ username, password }) {
    const cleanUsername = String(username || '').trim().toLowerCase();
    const rawPassword = String(password || '');
    const db = load();
    const user = db.users.find((u) => u.username === cleanUsername);
    if (!user || !verifyPassword(rawPassword, user.passwordHash)) {
      throw new Error('Invalid username or password.');
    }

    // Prune expired sessions
    const now = Date.now();
    db.sessions = db.sessions.filter((s) => s.expiresAt > now);

    const token = crypto.randomBytes(32).toString('hex');
    db.sessions.push({
      token,
      userId: user.id,
      expiresAt: now + SESSION_TTL_MS,
    });
    save(db);
    return { user: sanitizeUser(user), token };
  }

  function getUserBySession(token) {
    if (!token) return null;
    const db = load();
    const now = Date.now();
    const session = db.sessions.find((s) => s.token === token && s.expiresAt > now);
    if (!session) return null;
    const user = db.users.find((u) => u.id === session.userId);
    return user ? sanitizeUser(user) : null;
  }

  function logoutSession(token) {
    if (!token) return;
    const db = load();
    db.sessions = db.sessions.filter((s) => s.token !== token);
    save(db);
  }

  function listFavorites(userId) {
    const db = load();
    return db.favorites
      .filter((f) => f.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  function addFavorite(userId, payload) {
    const expression = String(payload.expression || '').trim();
    if (!expression) {
      throw new Error('Expression is required to save a favorite.');
    }
    const mode = ['derivative', 'indefinite_integral', 'definite_integral'].includes(payload.mode)
      ? payload.mode
      : 'derivative';
    const title = String(payload.title || '').trim() || expression;
    const now = new Date().toISOString();

    const db = load();
    const favorite = {
      id: crypto.randomUUID(),
      userId,
      title: title.slice(0, 120),
      mode,
      expression: expression.slice(0, 300),
      variable: String(payload.variable || 'x').trim() || 'x',
      order: Number.isFinite(Number(payload.order)) ? Math.min(5, Math.max(1, Number(payload.order))) : 1,
      lowerBound: payload.lowerBound !== undefined ? String(payload.lowerBound).trim() : '',
      upperBound: payload.upperBound !== undefined ? String(payload.upperBound).trim() : '',
      evalAt: payload.evalAt !== undefined ? String(payload.evalAt).trim() : '',
      resultText: String(payload.resultText || '').slice(0, 500),
      resultLatex: String(payload.resultLatex || '').slice(0, 800),
      notes: String(payload.notes || '').trim().slice(0, 500),
      createdAt: now,
      updatedAt: now,
    };
    db.favorites.push(favorite);
    save(db);
    return favorite;
  }

  function updateFavorite(userId, favoriteId, updates) {
    const db = load();
    const index = db.favorites.findIndex((f) => f.id === favoriteId && f.userId === userId);
    if (index === -1) {
      return null;
    }
    const current = db.favorites[index];
    const next = {
      ...current,
      title: updates.title !== undefined ? String(updates.title).trim().slice(0, 120) || current.title : current.title,
      notes: updates.notes !== undefined ? String(updates.notes).trim().slice(0, 500) : current.notes,
      updatedAt: new Date().toISOString(),
    };
    db.favorites[index] = next;
    save(db);
    return next;
  }

  function deleteFavorite(userId, favoriteId) {
    const db = load();
    const before = db.favorites.length;
    db.favorites = db.favorites.filter((f) => !(f.id === favoriteId && f.userId === userId));
    if (db.favorites.length === before) return false;
    save(db);
    return true;
  }

  // Ensure initial file exists on startup
  load();

  return {
    registerUser,
    loginUser,
    getUserBySession,
    logoutSession,
    listFavorites,
    addFavorite,
    updateFavorite,
    deleteFavorite,
  };
}
