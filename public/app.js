(() => {
  const state = {
    mode: 'derivative',
    user: null,
    favorites: [],
    filter: 'all',
    search: '',
    lastResult: null,
    authMode: 'login',
    pendingSaveAfterAuth: false,
    editingFavoriteId: null,
  };

  // DOM references
  const authGuestControls = document.getElementById('auth-guest-controls');
  const authUserControls = document.getElementById('auth-user-controls');
  const userAvatar = document.getElementById('user-avatar');
  const userDisplayName = document.getElementById('user-display-name');
  const userHandle = document.getElementById('user-handle');
  const openAuthBtn = document.getElementById('open-auth-btn');
  const logoutBtn = document.getElementById('logout-btn');

  const modeTabs = Array.from(document.querySelectorAll('.mode-tab'));
  const calcForm = document.getElementById('calc-form');
  const exprInput = document.getElementById('expression-input');
  const varInput = document.getElementById('variable-input');
  const varLabelInline = document.getElementById('var-label-inline');
  const derivativeParams = document.getElementById('derivative-params');
  const definiteParams = document.getElementById('definite-params');
  const orderSelect = document.getElementById('order-select');
  const evalAtInput = document.getElementById('eval-at-input');
  const lowerBoundInput = document.getElementById('lower-bound-input');
  const upperBoundInput = document.getElementById('upper-bound-input');
  const calcError = document.getElementById('calc-error');

  const resultNote = document.getElementById('result-note');
  const problemKatex = document.getElementById('problem-katex');
  const resultKatex = document.getElementById('result-katex');
  const resultRaw = document.getElementById('result-raw');
  const copyTextBtn = document.getElementById('copy-text-btn');
  const copyLatexBtn = document.getElementById('copy-latex-btn');
  const saveFavoriteTrigger = document.getElementById('save-favorite-trigger');
  const saveFavoriteForm = document.getElementById('save-favorite-form');
  const favTitleInput = document.getElementById('fav-title-input');
  const favNotesInput = document.getElementById('fav-notes-input');
  const cancelSaveFavBtn = document.getElementById('cancel-save-fav');

  const plotSvg = document.getElementById('plot-svg');
  const plotLegend = document.getElementById('plot-legend');
  const plotReadout = document.getElementById('plot-readout');

  const favoritesToggleBtn = document.getElementById('favorites-toggle-btn');
  const favoritesDrawer = document.getElementById('favorites-drawer');
  const closeFavoritesDrawerBtn = document.getElementById('close-favorites-drawer');
  const favoritesCount = document.getElementById('favorites-count');
  const favoritesSignedOut = document.getElementById('favorites-signed-out');
  const favoritesSignedIn = document.getElementById('favorites-signed-in');
  const favoritesSearch = document.getElementById('favorites-search');
  const filterPills = Array.from(document.querySelectorAll('.filter-pill'));
  const favoritesList = document.getElementById('favorites-list');

  const authModal = document.getElementById('auth-modal');
  const authModalTitle = document.getElementById('auth-modal-title');
  const closeAuthModalBtn = document.getElementById('close-auth-modal');
  const authTabs = Array.from(document.querySelectorAll('.auth-tab'));
  const authForm = document.getElementById('auth-form');
  const authUsername = document.getElementById('auth-username');
  const authDisplayNameGroup = document.getElementById('auth-display-name-group');
  const authDisplayName = document.getElementById('auth-display-name');
  const authPassword = document.getElementById('auth-password');
  const authError = document.getElementById('auth-error');
  const authDemoFillBtn = document.getElementById('auth-demo-fill');
  const authSubmitBtn = document.getElementById('auth-submit-btn');

  const toastEl = document.getElementById('toast');
  let toastTimer = null;

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.add('hidden');
    }, 2600);
  }

  function renderMath(el, latex, fallbackText) {
    if (window.katex && typeof window.katex.render === 'function') {
      try {
        window.katex.render(latex, el, {
          throwOnError: false,
          displayMode: false,
        });
        return;
      } catch {
        // Fallback below
      }
    }
    el.textContent = fallbackText || latex;
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      credentials: 'same-origin',
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  // Mode Switching
  function setMode(mode) {
    state.mode = mode;
    for (const tab of modeTabs) {
      const active = tab.dataset.mode === mode;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    derivativeParams.classList.toggle('hidden', mode !== 'derivative');
    definiteParams.classList.toggle('hidden', mode !== 'definite_integral');
  }

  for (const tab of modeTabs) {
    tab.addEventListener('click', () => {
      setMode(tab.dataset.mode);
    });
  }

  varInput.addEventListener('input', () => {
    varLabelInline.textContent = varInput.value.trim() || 'x';
  });

  // Insert palette chips
  for (const chip of document.querySelectorAll('.chip[data-insert]')) {
    chip.addEventListener('click', () => {
      const snippet = chip.dataset.insert;
      const start = exprInput.selectionStart ?? exprInput.value.length;
      const end = exprInput.selectionEnd ?? exprInput.value.length;
      const before = exprInput.value.slice(0, start);
      const after = exprInput.value.slice(end);
      exprInput.value = `${before}${snippet}${after}`;
      const cursorOffset = snippet.endsWith('()') ? snippet.length - 1 : snippet.length;
      exprInput.focus();
      exprInput.setSelectionRange(start + cursorOffset, start + cursorOffset);
    });
  }

  // Quick example buttons
  for (const btn of document.querySelectorAll('.example-btn')) {
    btn.addEventListener('click', () => {
      const { mode, expr, a, b, eval: evalPoint } = btn.dataset;
      setMode(mode);
      exprInput.value = expr;
      varInput.value = 'x';
      varLabelInline.textContent = 'x';
      if (mode === 'derivative') {
        orderSelect.value = '1';
        evalAtInput.value = evalPoint || '';
      } else if (mode === 'definite_integral') {
        lowerBoundInput.value = a ?? '0';
        upperBoundInput.value = b ?? '1';
      }
      runCalculation();
    });
  }

  // Calculation
  async function runCalculation() {
    calcError.classList.add('hidden');
    saveFavoriteForm.classList.add('hidden');

    const payload = {
      mode: state.mode,
      expression: exprInput.value,
      variable: varInput.value || 'x',
      order: Number(orderSelect.value || 1),
      lowerBound: lowerBoundInput.value,
      upperBound: upperBoundInput.value,
      evalAt: evalAtInput.value,
    };

    try {
      const result = await api('/api/calculate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state.lastResult = result;
      renderResult(result);
      renderPlot(result.plot);
    } catch (err) {
      calcError.textContent = err.message;
      calcError.classList.remove('hidden');
    }
  }

  calcForm.addEventListener('submit', (e) => {
    e.preventDefault();
    runCalculation();
  });

  function renderResult(result) {
    resultNote.textContent = result.note || '';
    renderMath(problemKatex, result.inputLatex, result.input.expression);
    renderMath(resultKatex, result.resultLatex, result.resultText);
    resultRaw.textContent = result.resultText;
  }

  // Copy actions
  copyTextBtn.addEventListener('click', async () => {
    if (!state.lastResult) return;
    try {
      await navigator.clipboard.writeText(state.lastResult.resultText);
      showToast('Copied result text to clipboard');
    } catch {
      showToast('Clipboard permission unavailable');
    }
  });

  copyLatexBtn.addEventListener('click', async () => {
    if (!state.lastResult) return;
    try {
      await navigator.clipboard.writeText(state.lastResult.resultLatex);
      showToast('Copied LaTeX to clipboard');
    } catch {
      showToast('Clipboard permission unavailable');
    }
  });

  // Plot rendering (SVG)
  function computeYBounds(seriesList) {
    const ys = [];
    for (const series of seriesList) {
      if (!series) continue;
      for (const pt of series) {
        if (pt.y !== null && Number.isFinite(pt.y)) {
          ys.push(pt.y);
        }
      }
    }
    if (ys.length === 0) return { yMin: -5, yMax: 5 };
    ys.sort((a, b) => a - b);
    // Use 3rd and 97th percentile to avoid vertical asymptote blow-up
    const loIdx = Math.floor(ys.length * 0.03);
    const hiIdx = Math.min(ys.length - 1, Math.ceil(ys.length * 0.97));
    let yMin = ys[loIdx];
    let yMax = ys[hiIdx];

    if (Math.abs(yMax - yMin) < 1e-6) {
      yMin -= 2;
      yMax += 2;
    } else {
      const pad = (yMax - yMin) * 0.14;
      yMin -= pad;
      yMax += pad;
    }
    return { yMin, yMax };
  }

  function buildPolylineSegments(series, xToPx, yToPx, yMin, yMax) {
    const segments = [];
    let current = [];
    const range = yMax - yMin;

    for (let i = 0; i < series.length; i++) {
      const pt = series[i];
      if (pt.y === null || pt.y < yMin - range * 0.5 || pt.y > yMax + range * 0.5) {
        if (current.length > 1) segments.push(current);
        current = [];
        continue;
      }
      if (current.length > 0) {
        const prevPt = series[i - 1];
        if (prevPt && prevPt.y !== null && Math.abs(pt.y - prevPt.y) > range * 0.85) {
          if (current.length > 1) segments.push(current);
          current = [];
        }
      }
      current.push(`${xToPx(pt.x).toFixed(1)},${yToPx(pt.y).toFixed(1)}`);
    }
    if (current.length > 1) segments.push(current);
    return segments;
  }

  function createSvgEl(tag, attrs = {}) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  }

  function renderPlot(plot) {
    plotSvg.innerHTML = '';
    plotLegend.innerHTML = '';
    plotReadout.textContent = 'Hover plot to inspect values';

    if (!plot || !plot.primarySeries || plot.primarySeries.length === 0) return;

    const width = 720;
    const height = 300;
    const pad = { top: 20, right: 24, bottom: 32, left: 48 };
    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;

    const { xMin, xMax, primarySeries, secondarySeries, shadedBounds, markerX, primaryLabel, secondaryLabel } = plot;
    const { yMin, yMax } = computeYBounds([primarySeries, secondarySeries]);

    const xToPx = (x) => pad.left + ((x - xMin) / (xMax - xMin)) * innerW;
    const yToPx = (y) => pad.top + ((yMax - y) / (yMax - yMin)) * innerH;
    const pxToX = (px) => xMin + ((px - pad.left) / innerW) * (xMax - xMin);

    // Legend
    const primLegend = document.createElement('span');
    primLegend.className = 'legend-item';
    primLegend.innerHTML = `<span class="legend-swatch" style="background: var(--primary-curve)"></span>${primaryLabel}`;
    plotLegend.appendChild(primLegend);

    if (secondarySeries && secondaryLabel) {
      const secLegend = document.createElement('span');
      secLegend.className = 'legend-item';
      secLegend.innerHTML = `<span class="legend-swatch" style="background: var(--secondary-curve)"></span>${secondaryLabel}`;
      plotLegend.appendChild(secLegend);
    }

    // Gridlines
    const gridGroup = createSvgEl('g', { stroke: 'var(--border)', 'stroke-width': '1', 'stroke-opacity': '0.55' });
    const labelGroup = createSvgEl('g', {
      fill: 'var(--text-muted)',
      'font-size': '11',
      'font-family': 'var(--font-mono)',
    });

    const ticks = 5;
    for (let i = 0; i <= ticks; i++) {
      const tx = xMin + (i / ticks) * (xMax - xMin);
      const px = xToPx(tx);
      gridGroup.appendChild(createSvgEl('line', { x1: px, y1: pad.top, x2: px, y2: height - pad.bottom }));
      const txt = createSvgEl('text', { x: px, y: height - 10, 'text-anchor': 'middle' });
      txt.textContent = Number(tx.toFixed(2));
      labelGroup.appendChild(txt);

      const ty = yMin + (i / ticks) * (yMax - yMin);
      const py = yToPx(ty);
      gridGroup.appendChild(createSvgEl('line', { x1: pad.left, y1: py, x2: width - pad.right, y2: py }));
      const ytxt = createSvgEl('text', { x: pad.left - 8, y: py + 4, 'text-anchor': 'end' });
      ytxt.textContent = Math.abs(ty) >= 1000 ? ty.toExponential(1) : Number(ty.toFixed(2));
      labelGroup.appendChild(ytxt);
    }
    plotSvg.appendChild(gridGroup);

    // Zero axes
    const axesGroup = createSvgEl('g', { stroke: 'var(--text-muted)', 'stroke-width': '1.2', 'stroke-opacity': '0.75' });
    if (yMin <= 0 && yMax >= 0) {
      const y0 = yToPx(0);
      axesGroup.appendChild(createSvgEl('line', { x1: pad.left, y1: y0, x2: width - pad.right, y2: y0 }));
    }
    if (xMin <= 0 && xMax >= 0) {
      const x0 = xToPx(0);
      axesGroup.appendChild(createSvgEl('line', { x1: x0, y1: pad.top, x2: x0, y2: height - pad.bottom }));
    }
    plotSvg.appendChild(axesGroup);

    // Shaded area for definite integral
    if (shadedBounds) {
      const zeroY = Math.min(height - pad.bottom, Math.max(pad.top, yToPx(0)));
      const inBounds = primarySeries.filter(
        (pt) => pt.x >= shadedBounds.a && pt.x <= shadedBounds.b && pt.y !== null && Number.isFinite(pt.y),
      );
      if (inBounds.length > 1) {
        const areaPoints = [
          `${xToPx(inBounds[0].x).toFixed(1)},${zeroY.toFixed(1)}`,
          ...inBounds.map((pt) => `${xToPx(pt.x).toFixed(1)},${Math.min(height - pad.bottom, Math.max(pad.top, yToPx(pt.y))).toFixed(1)}`),
          `${xToPx(inBounds[inBounds.length - 1].x).toFixed(1)},${zeroY.toFixed(1)}`,
        ];
        plotSvg.appendChild(
          createSvgEl('polygon', {
            points: areaPoints.join(' '),
            fill: shadedBounds.inverted ? 'rgba(255, 255, 255, 0.16)' : 'rgba(239, 68, 68, 0.28)',
          }),
        );
      }
    }

    // Secondary curve
    if (secondarySeries) {
      for (const seg of buildPolylineSegments(secondarySeries, xToPx, yToPx, yMin, yMax)) {
        plotSvg.appendChild(
          createSvgEl('polyline', {
            points: seg.join(' '),
            fill: 'none',
            stroke: 'var(--secondary-curve)',
            'stroke-width': '2.2',
            'stroke-dasharray': '6 4',
          }),
        );
      }
    }

    // Primary curve
    for (const seg of buildPolylineSegments(primarySeries, xToPx, yToPx, yMin, yMax)) {
      plotSvg.appendChild(
        createSvgEl('polyline', {
          points: seg.join(' '),
          fill: 'none',
          stroke: 'var(--primary-curve)',
          'stroke-width': '2.5',
        }),
      );
    }

    // Evaluation marker
    if (markerX !== null && markerX >= xMin && markerX <= xMax && secondarySeries) {
      let closest = null;
      let bestDist = Infinity;
      for (const pt of secondarySeries) {
        if (pt.y === null) continue;
        const dist = Math.abs(pt.x - markerX);
        if (dist < bestDist) {
          bestDist = dist;
          closest = pt;
        }
      }
      if (closest && closest.y >= yMin && closest.y <= yMax) {
        plotSvg.appendChild(
          createSvgEl('rect', {
            x: xToPx(closest.x) - 5,
            y: yToPx(closest.y) - 5,
            width: 10,
            height: 10,
            fill: '#dc2626',
            stroke: '#ffffff',
            'stroke-width': '1.5',
          }),
        );
      }
    }

    plotSvg.appendChild(labelGroup);

    // Crosshair group
    const crosshairLine = createSvgEl('line', {
      x1: 0,
      y1: pad.top,
      x2: 0,
      y2: height - pad.bottom,
      stroke: 'var(--text-muted)',
      'stroke-width': '1',
      'stroke-dasharray': '3 3',
      visibility: 'hidden',
    });
    plotSvg.appendChild(crosshairLine);

    const hitRect = createSvgEl('rect', {
      x: pad.left,
      y: pad.top,
      width: innerW,
      height: innerH,
      fill: 'transparent',
    });
    plotSvg.appendChild(hitRect);

    function findNearest(series, targetX) {
      if (!series || series.length === 0) return null;
      let best = null;
      let minDist = Infinity;
      for (const pt of series) {
        const d = Math.abs(pt.x - targetX);
        if (d < minDist) {
          minDist = d;
          best = pt;
        }
      }
      return best;
    }

    hitRect.addEventListener('mousemove', (evt) => {
      const rect = plotSvg.getBoundingClientRect();
      const scaleX = width / rect.width;
      const svgX = (evt.clientX - rect.left) * scaleX;
      const xVal = pxToX(svgX);
      crosshairLine.setAttribute('x1', svgX);
      crosshairLine.setAttribute('x2', svgX);
      crosshairLine.setAttribute('visibility', 'visible');

      const pPt = findNearest(primarySeries, xVal);
      const sPt = findNearest(secondarySeries, xVal);
      const parts = [`x = ${xVal.toFixed(3)}`];
      if (pPt && pPt.y !== null) parts.push(`${primaryLabel} = ${pPt.y.toFixed(3)}`);
      if (sPt && sPt.y !== null && secondaryLabel) parts.push(`${secondaryLabel} = ${sPt.y.toFixed(3)}`);
      plotReadout.textContent = parts.join('  |  ');
    });

    hitRect.addEventListener('mouseleave', () => {
      crosshairLine.setAttribute('visibility', 'hidden');
      plotReadout.textContent = 'Hover plot to inspect values';
    });
  }

  // Favorites Drawer UI
  function openFavoritesDrawer() {
    favoritesDrawer.classList.remove('hidden');
    favoritesToggleBtn.setAttribute('aria-expanded', 'true');
  }

  function closeFavoritesDrawer() {
    favoritesDrawer.classList.add('hidden');
    favoritesToggleBtn.setAttribute('aria-expanded', 'false');
  }

  favoritesToggleBtn.addEventListener('click', () => {
    if (favoritesDrawer.classList.contains('hidden')) {
      openFavoritesDrawer();
    } else {
      closeFavoritesDrawer();
    }
  });
  closeFavoritesDrawerBtn.addEventListener('click', closeFavoritesDrawer);
  favoritesDrawer.addEventListener('click', (e) => {
    if (e.target === favoritesDrawer) closeFavoritesDrawer();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeFavoritesDrawer();
      closeAuthModal();
    }
  });

  // Auth UI
  function openAuthModal(tab = 'login') {
    state.authMode = tab;
    updateAuthTabs();
    authError.classList.add('hidden');
    authModal.classList.remove('hidden');
    authUsername.focus();
  }

  function closeAuthModal() {
    authModal.classList.add('hidden');
    state.pendingSaveAfterAuth = false;
  }

  function updateAuthTabs() {
    const isRegister = state.authMode === 'register';
    for (const tab of authTabs) {
      tab.classList.toggle('active', tab.dataset.authTab === state.authMode);
    }
    authModalTitle.textContent = isRegister ? 'Create Calculus Studio Account' : 'Sign In to Calculus Studio';
    authDisplayNameGroup.classList.toggle('hidden', !isRegister);
    authSubmitBtn.textContent = isRegister ? 'Create Account' : 'Sign In';
    authPassword.setAttribute('autocomplete', isRegister ? 'new-password' : 'current-password');
  }

  for (const tab of authTabs) {
    tab.addEventListener('click', () => {
      state.authMode = tab.dataset.authTab;
      authError.classList.add('hidden');
      updateAuthTabs();
    });
  }

  openAuthBtn.addEventListener('click', () => openAuthModal('login'));
  closeAuthModalBtn.addEventListener('click', closeAuthModal);
  authModal.addEventListener('click', (e) => {
    if (e.target === authModal) closeAuthModal();
  });

  authDemoFillBtn.addEventListener('click', () => {
    state.authMode = 'login';
    updateAuthTabs();
    authUsername.value = 'demo';
    authPassword.value = 'calculus123';
    authForm.requestSubmit();
  });

  authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    authError.classList.add('hidden');

    const endpoint = state.authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
    const body =
      state.authMode === 'register'
        ? {
            username: authUsername.value,
            displayName: authDisplayName.value,
            password: authPassword.value,
          }
        : {
            username: authUsername.value,
            password: authPassword.value,
          };

    try {
      const { user } = await api(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      authForm.reset();
      const shouldOpenSave = state.pendingSaveAfterAuth;
      closeAuthModal();
      await handleAuthSuccess(user);
      showToast(`Welcome, ${user.displayName}!`);
      if (shouldOpenSave && state.lastResult) {
        openSaveDrawer();
      }
    } catch (err) {
      authError.textContent = err.message;
      authError.classList.remove('hidden');
    }
  });

  logoutBtn.addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    state.user = null;
    state.favorites = [];
    renderAuthAndFavorites();
    showToast('Signed out');
  });

  async function handleAuthSuccess(user) {
    state.user = user;
    if (user) {
      const data = await api('/api/favorites');
      state.favorites = data.favorites || [];
    } else {
      state.favorites = [];
    }
    renderAuthAndFavorites();
  }

  function renderAuthAndFavorites() {
    const signedIn = Boolean(state.user);
    authGuestControls.classList.toggle('hidden', signedIn);
    authUserControls.classList.toggle('hidden', !signedIn);
    favoritesSignedOut.classList.toggle('hidden', signedIn);
    favoritesSignedIn.classList.toggle('hidden', !signedIn);

    if (signedIn) {
      const name = state.user.displayName || state.user.username;
      userDisplayName.textContent = name;
      userHandle.textContent = `@${state.user.username}`;
      userAvatar.textContent = name.charAt(0).toUpperCase();
    }

    favoritesCount.textContent = String(state.favorites.length);
    renderFavoritesList();
  }

  // Save Favorite
  function openSaveDrawer() {
    if (!state.lastResult) {
      showToast('Calculate an equation first before saving.');
      return;
    }
    const modeLabel =
      state.lastResult.input.mode === 'derivative'
        ? 'Derivative of'
        : state.lastResult.input.mode === 'definite_integral'
          ? 'Definite integral of'
          : 'Integral of';
    favTitleInput.value = `${modeLabel} ${state.lastResult.input.expression}`;
    favNotesInput.value = '';
    saveFavoriteForm.classList.remove('hidden');
    favTitleInput.focus();
  }

  saveFavoriteTrigger.addEventListener('click', () => {
    if (!state.user) {
      showToast('Sign in from the header to save favorite equations.');
      return;
    }
    openSaveDrawer();
  });

  cancelSaveFavBtn.addEventListener('click', () => {
    saveFavoriteForm.classList.add('hidden');
  });

  saveFavoriteForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.lastResult) return;

    const payload = {
      title: favTitleInput.value,
      notes: favNotesInput.value,
      mode: state.lastResult.input.mode,
      expression: state.lastResult.input.expression,
      variable: state.lastResult.input.variable,
      order: state.lastResult.input.order,
      lowerBound: state.lastResult.input.lowerBound,
      upperBound: state.lastResult.input.upperBound,
      evalAt: state.lastResult.input.evalAt,
      resultText: state.lastResult.resultText,
      resultLatex: state.lastResult.resultLatex,
    };

    try {
      const { favorite } = await api('/api/favorites', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state.favorites.unshift(favorite);
      saveFavoriteForm.classList.add('hidden');
      renderAuthAndFavorites();
      showToast('Saved to Favorite Equations');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Favorites search & filter
  favoritesSearch.addEventListener('input', () => {
    state.search = favoritesSearch.value.trim().toLowerCase();
    renderFavoritesList();
  });

  for (const pill of filterPills) {
    pill.addEventListener('click', () => {
      state.filter = pill.dataset.filter;
      for (const p of filterPills) {
        p.classList.toggle('active', p === pill);
      }
      renderFavoritesList();
    });
  }

  function formatFavoriteInputLatex(fav) {
    const v = fav.variable || 'x';
    if (fav.mode === 'derivative') {
      const ord = Number(fav.order || 1);
      const prefix = ord === 1 ? `\\frac{d}{d${v}}` : `\\frac{d^{${ord}}}{d${v}^{${ord}}}`;
      return `${prefix}\\left(${fav.expression}\\right)`;
    }
    if (fav.mode === 'definite_integral') {
      return `\\int_{${fav.lowerBound || 'a'}}^{${fav.upperBound || 'b'}} ${fav.expression}\\, d${v}`;
    }
    return `\\int ${fav.expression}\\, d${v}`;
  }

  function renderFavoritesList() {
    favoritesList.innerHTML = '';
    if (!state.user) return;

    const filtered = state.favorites.filter((fav) => {
      if (state.filter === 'derivative' && fav.mode !== 'derivative') return false;
      if (state.filter === 'integral' && fav.mode === 'derivative') return false;
      if (state.search) {
        const haystack = `${fav.title} ${fav.expression} ${fav.notes} ${fav.resultText}`.toLowerCase();
        if (!haystack.includes(state.search)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'result-note';
      empty.style.textAlign = 'center';
      empty.style.padding = '16px 8px';
      empty.textContent =
        state.favorites.length === 0
          ? 'No favorite equations yet. Calculate something and click "★ Save Favorite".'
          : 'No favorites match your current filter.';
      favoritesList.appendChild(empty);
      return;
    }

    for (const fav of filtered) {
      const card = document.createElement('article');
      card.className = 'fav-card';

      const isEditing = state.editingFavoriteId === fav.id;

      const top = document.createElement('div');
      top.className = 'fav-card-top';

      const titleEl = document.createElement('h3');
      titleEl.className = 'fav-title';
      titleEl.textContent = fav.title;

      const badge = document.createElement('span');
      const isIntegral = fav.mode !== 'derivative';
      badge.className = `mode-badge ${isIntegral ? 'integral' : ''}`;
      badge.textContent =
        fav.mode === 'derivative'
          ? `d/d${fav.variable || 'x'}`
          : fav.mode === 'definite_integral'
            ? '∫ₐᵇ'
            : '∫';

      top.append(titleEl, badge);
      card.appendChild(top);

      if (isEditing) {
        const editForm = document.createElement('form');
        editForm.className = 'fav-edit-form';

        const editTitle = document.createElement('input');
        editTitle.type = 'text';
        editTitle.className = 'text-input';
        editTitle.value = fav.title;
        editTitle.required = true;

        const editNotes = document.createElement('input');
        editNotes.type = 'text';
        editNotes.className = 'text-input';
        editNotes.value = fav.notes || '';
        editNotes.placeholder = 'Optional notes';

        const editRow = document.createElement('div');
        editRow.className = 'save-drawer-actions';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-ghost btn-xs';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', () => {
          state.editingFavoriteId = null;
          renderFavoritesList();
        });

        const saveBtn = document.createElement('button');
        saveBtn.type = 'submit';
        saveBtn.className = 'btn btn-primary btn-xs';
        saveBtn.textContent = 'Save';

        editRow.append(cancelBtn, saveBtn);
        editForm.append(editTitle, editNotes, editRow);

        editForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const { favorite } = await api(`/api/favorites/${fav.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ title: editTitle.value, notes: editNotes.value }),
            });
            state.favorites = state.favorites.map((item) => (item.id === fav.id ? favorite : item));
            state.editingFavoriteId = null;
            renderFavoritesList();
            showToast('Favorite updated');
          } catch (err) {
            showToast(err.message);
          }
        });

        card.appendChild(editForm);
      } else {
        const mathEl = document.createElement('div');
        mathEl.className = 'fav-math';
        renderMath(mathEl, formatFavoriteInputLatex(fav), fav.expression);
        card.appendChild(mathEl);

        if (fav.resultText) {
          const resLine = document.createElement('div');
          resLine.className = 'fav-result-line';
          resLine.textContent = `= ${fav.resultText}`;
          card.appendChild(resLine);
        }

        if (fav.notes) {
          const notesEl = document.createElement('p');
          notesEl.className = 'fav-notes';
          notesEl.textContent = fav.notes;
          card.appendChild(notesEl);
        }

        const actions = document.createElement('div');
        actions.className = 'fav-actions';

        const loadBtn = document.createElement('button');
        loadBtn.type = 'button';
        loadBtn.className = 'btn btn-primary btn-xs';
        loadBtn.textContent = 'Load';
        loadBtn.addEventListener('click', () => {
          setMode(fav.mode);
          exprInput.value = fav.expression;
          varInput.value = fav.variable || 'x';
          varLabelInline.textContent = varInput.value;
          orderSelect.value = String(fav.order || 1);
          evalAtInput.value = fav.evalAt || '';
          lowerBoundInput.value = fav.lowerBound || '';
          upperBoundInput.value = fav.upperBound || '';
          runCalculation();
          closeFavoritesDrawer();
          showToast(`Loaded "${fav.title}"`);
        });

        const rightBtns = document.createElement('div');
        rightBtns.style.display = 'flex';
        rightBtns.style.gap = '4px';

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn btn-ghost btn-xs';
        editBtn.textContent = 'Edit';
        editBtn.addEventListener('click', () => {
          state.editingFavoriteId = fav.id;
          renderFavoritesList();
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-danger-ghost btn-xs';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', async () => {
          try {
            await api(`/api/favorites/${fav.id}`, { method: 'DELETE' });
            state.favorites = state.favorites.filter((item) => item.id !== fav.id);
            renderAuthAndFavorites();
            showToast('Removed favorite');
          } catch (err) {
            showToast(err.message);
          }
        });

        rightBtns.append(editBtn, delBtn);
        actions.append(loadBtn, rightBtns);
        card.appendChild(actions);
      }

      favoritesList.appendChild(card);
    }
  }

  // Bootstrap
  async function init() {
    try {
      const { user } = await api('/api/auth/me');
      await handleAuthSuccess(user);
    } catch {
      renderAuthAndFavorites();
    }
    await runCalculation();
  }

  init();
})();
