import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { calculateCalculus } from './src/calculus.js';
import { createStore } from './src/store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SESSION_COOKIE = 'cs_session';

function parseCookies(headerValue) {
  const cookies = {};
  if (!headerValue) return cookies;
  for (const part of String(headerValue).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function setSessionCookie(res, token) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 7}`,
  );
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
}

export function createApp({ dbFilePath = path.join(__dirname, 'data', 'db.json') } = {}) {
  const app = express();
  const store = createStore(dbFilePath);

  app.use(express.json({ limit: '256kb' }));

  // Attach authenticated user if session cookie is valid
  app.use((req, _res, next) => {
    const cookies = parseCookies(req.headers.cookie);
    req.sessionToken = cookies[SESSION_COOKIE] || null;
    req.user = store.getUserBySession(req.sessionToken);
    next();
  });

  function requireAuth(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: 'Please sign in to manage favorite equations.' });
    }
    return next();
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Symbolic & numerical calculus endpoint
  app.post('/api/calculate', (req, res) => {
    try {
      const result = calculateCalculus(req.body || {});
      return res.json(result);
    } catch (err) {
      return res.status(400).json({ error: err.message || 'Calculation failed.' });
    }
  });

  // Authentication endpoints
  app.get('/api/auth/me', (req, res) => {
    res.json({ user: req.user || null });
  });

  app.post('/api/auth/register', (req, res) => {
    try {
      const { user, token } = store.registerUser(req.body || {});
      setSessionCookie(res, token);
      return res.status(201).json({ user });
    } catch (err) {
      return res.status(400).json({ error: err.message || 'Registration failed.' });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    try {
      const { user, token } = store.loginUser(req.body || {});
      setSessionCookie(res, token);
      return res.json({ user });
    } catch (err) {
      return res.status(401).json({ error: err.message || 'Sign in failed.' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    store.logoutSession(req.sessionToken);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // Favorite equations CRUD (scoped to authenticated user)
  app.get('/api/favorites', requireAuth, (req, res) => {
    const favorites = store.listFavorites(req.user.id);
    res.json({ favorites });
  });

  app.post('/api/favorites', requireAuth, (req, res) => {
    try {
      const favorite = store.addFavorite(req.user.id, req.body || {});
      return res.status(201).json({ favorite });
    } catch (err) {
      return res.status(400).json({ error: err.message || 'Could not save favorite.' });
    }
  });

  app.patch('/api/favorites/:id', requireAuth, (req, res) => {
    const updated = store.updateFavorite(req.user.id, req.params.id, req.body || {});
    if (!updated) {
      return res.status(404).json({ error: 'Favorite equation not found.' });
    }
    return res.json({ favorite: updated });
  });

  app.delete('/api/favorites/:id', requireAuth, (req, res) => {
    const deleted = store.deleteFavorite(req.user.id, req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Favorite equation not found.' });
    }
    return res.json({ deleted: true });
  });

  // Local KaTeX static assets + frontend
  app.use('/vendor/katex', express.static(path.join(__dirname, 'node_modules', 'katex', 'dist')));
  app.use(express.static(path.join(__dirname, 'public')));

  app.get('*', (_req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const port = Number(process.env.PORT || 3456);
  const app = createApp();
  app.listen(port, () => {
    console.log(`Calculus Studio listening on http://localhost:${port}`);
  });
}
