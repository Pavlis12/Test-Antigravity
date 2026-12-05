import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../server.js';
import { calculateCalculus } from '../src/calculus.js';

describe('Calculus Engine', () => {
  it('computes first derivative and evaluates at a point', () => {
    const res = calculateCalculus({
      mode: 'derivative',
      expression: 'x^3 + 2*x',
      variable: 'x',
      order: 1,
      evalAt: '2',
    });
    assert.equal(res.symbolicResolved, true);
    assert.equal(res.numericValue, 14);
    assert.ok(res.plot.primarySeries.length > 50);
    assert.ok(res.plot.secondarySeries.length > 50);
  });

  it('normalizes ln() and computes higher-order derivatives', () => {
    const res = calculateCalculus({
      mode: 'derivative',
      expression: 'ln(x)',
      variable: 'x',
      order: 2,
      evalAt: '2',
    });
    assert.equal(res.numericValue, -0.25);
  });

  it('computes symbolic indefinite integral', () => {
    const res = calculateCalculus({
      mode: 'indefinite_integral',
      expression: '3*x^2',
      variable: 'x',
    });
    assert.equal(res.symbolicResolved, true);
    assert.match(res.resultText, /\+ C$/);
    assert.match(res.resultText, /x\^3/);
  });

  it('handles non-elementary indefinite integral gracefully', () => {
    const res = calculateCalculus({
      mode: 'indefinite_integral',
      expression: 'sin(x^2)',
      variable: 'x',
    });
    assert.equal(res.symbolicResolved, false);
    assert.ok(res.plot.secondarySeries.length > 50);
  });

  it('computes exact and numerical definite integrals', () => {
    const exact = calculateCalculus({
      mode: 'definite_integral',
      expression: 'sin(x)',
      variable: 'x',
      lowerBound: '0',
      upperBound: 'pi',
    });
    assert.equal(exact.symbolicResolved, true);
    assert.ok(Math.abs(exact.numericValue - 2) < 1e-6);

    const gauss = calculateCalculus({
      mode: 'definite_integral',
      expression: 'exp(-x^2)',
      variable: 'x',
      lowerBound: '-2',
      upperBound: '2',
    });
    assert.ok(Math.abs(gauss.numericValue - 1.76416278) < 1e-4);
  });

  it('rejects reserved constants as differentiation variable', () => {
    assert.throws(
      () =>
        calculateCalculus({
          mode: 'derivative',
          expression: 'e^2',
          variable: 'e',
        }),
      /reserved mathematical constant/i,
    );
  });
});

describe('Auth & Favorites API', () => {
  let tmpDir;
  let server;
  let baseUrl;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'calculus-studio-test-'));
    const app = createApp({ dbFilePath: path.join(tmpDir, 'db.json') });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  function extractCookie(res) {
    const raw = res.headers.get('set-cookie');
    assert.ok(raw, 'Expected Set-Cookie header');
    return raw.split(';')[0];
  }

  it('rejects unauthenticated favorites access', async () => {
    const res = await fetch(`${baseUrl}/api/favorites`);
    assert.equal(res.status, 401);
  });

  it('supports registration, favorites CRUD, logout, login persistence, and user isolation', async () => {
    // Register Alice
    const regA = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', displayName: 'Alice', password: 'password123' }),
    });
    assert.equal(regA.status, 201);
    const cookieA = extractCookie(regA);

    // Calculate via API
    const calcRes = await fetch(`${baseUrl}/api/calculate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'derivative',
        expression: 'x^2 * cos(x)',
        variable: 'x',
        order: 1,
      }),
    });
    assert.equal(calcRes.status, 200);
    const calcData = await calcRes.json();

    // Save favorite as Alice
    const createFav = await fetch(`${baseUrl}/api/favorites`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        title: 'Product Rule Favorite',
        mode: calcData.input.mode,
        expression: calcData.input.expression,
        variable: calcData.input.variable,
        order: calcData.input.order,
        resultText: calcData.resultText,
        resultLatex: calcData.resultLatex,
        notes: 'Test note',
      }),
    });
    assert.equal(createFav.status, 201);
    const { favorite } = await createFav.json();
    assert.equal(favorite.title, 'Product Rule Favorite');

    // Update favorite
    const patchRes = await fetch(`${baseUrl}/api/favorites/${favorite.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ title: 'Updated Favorite', notes: 'Updated note' }),
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.favorite.title, 'Updated Favorite');

    // Register Bob and verify Bob cannot see or delete Alice's favorite
    const regB = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'bob', displayName: 'Bob', password: 'password123' }),
    });
    assert.equal(regB.status, 201);
    const cookieB = extractCookie(regB);

    const bobList = await fetch(`${baseUrl}/api/favorites`, {
      headers: { Cookie: cookieB },
    });
    const bobData = await bobList.json();
    assert.equal(bobData.favorites.length, 0);

    const bobDelete = await fetch(`${baseUrl}/api/favorites/${favorite.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookieB },
    });
    assert.equal(bobDelete.status, 404);

    // Logout Alice and log back in
    await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookieA },
    });
    const afterLogout = await fetch(`${baseUrl}/api/favorites`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(afterLogout.status, 401);

    const loginA = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'password123' }),
    });
    assert.equal(loginA.status, 200);
    const newCookieA = extractCookie(loginA);

    const listA = await fetch(`${baseUrl}/api/favorites`, {
      headers: { Cookie: newCookieA },
    });
    const listAData = await listA.json();
    assert.equal(listAData.favorites.length, 1);
    assert.equal(listAData.favorites[0].title, 'Updated Favorite');

    // Delete favorite
    const delA = await fetch(`${baseUrl}/api/favorites/${favorite.id}`, {
      method: 'DELETE',
      headers: { Cookie: newCookieA },
    });
    assert.equal(delA.status, 200);
  });
});
