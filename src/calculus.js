import { createRequire } from 'node:module';
import * as math from 'mathjs';

const require = createRequire(import.meta.url);
const nerdamer = require('nerdamer/all.min.js');

const RESERVED_VARS = new Set(['e', 'pi', 'i', 'inf', 'infinity']);

export function normalizeExpression(raw) {
  let expr = String(raw || '').trim();
  if (!expr) {
    throw new Error('Please enter a mathematical expression.');
  }
  expr = expr
    .replaceAll('−', '-')
    .replaceAll('×', '*')
    .replaceAll('÷', '/')
    .replaceAll('π', 'pi')
    .replace(/\bln\s*\(/gi, 'log(')
    .replace(/\barcsin\s*\(/gi, 'asin(')
    .replace(/\barccos\s*\(/gi, 'acos(')
    .replace(/\barctan\s*\(/gi, 'atan(');
  return expr;
}

export function validateVariable(rawVar) {
  const variable = String(rawVar || 'x').trim();
  if (!/^[a-zA-Z][a-zA-Z0-9_]{0,11}$/.test(variable)) {
    throw new Error('Variable must start with a letter and contain at most 12 alphanumeric characters.');
  }
  if (RESERVED_VARS.has(variable.toLowerCase())) {
    throw new Error(`"${variable}" is a reserved mathematical constant. Please choose another variable such as x or t.`);
  }
  return variable;
}

export function compileEvaluator(expr, variable) {
  const compiled = math.compile(expr);
  return (xVal) => {
    try {
      const res = compiled.evaluate({ [variable]: xVal });
      if (typeof res === 'number' && Number.isFinite(res)) {
        return res;
      }
      if (res && typeof res === 'object' && typeof res.re === 'number' && Math.abs(res.im || 0) < 1e-10) {
        return Number.isFinite(res.re) ? res.re : null;
      }
      return null;
    } catch {
      return null;
    }
  };
}

function parseNumericInput(raw, label) {
  const text = String(raw ?? '').trim();
  if (!text) {
    throw new Error(`${label} is required.`);
  }
  const normalized = normalizeExpression(text);
  const val = math.evaluate(normalized);
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new Error(`${label} must evaluate to a finite real number.`);
  }
  return { text: normalized, value: val };
}

function simpsonStep(fn, a, b) {
  const c = (a + b) / 2;
  const fa = fn(a);
  const fc = fn(c);
  const fb = fn(b);
  if (fa === null || fc === null || fb === null) {
    return null;
  }
  return ((b - a) / 6) * (fa + 4 * fc + fb);
}

function adaptiveSimpsonRecursive(fn, a, b, eps, whole, fa, fb, fc, depth) {
  const c = (a + b) / 2;
  const d = (a + c) / 2;
  const e = (c + b) / 2;
  const fd = fn(d);
  const fe = fn(e);

  if (fd === null || fe === null) {
    // Fallback to small midpoint sample if endpoint/subpoint hits removable singularity
    const mid = fn(c);
    return mid === null ? 0 : (b - a) * mid;
  }

  const left = ((c - a) / 6) * (fa + 4 * fd + fc);
  const right = ((b - c) / 6) * (fc + 4 * fe + fb);
  const delta = left + right - whole;

  if (depth <= 0 || Math.abs(delta) <= 15 * eps) {
    return left + right + delta / 15;
  }
  return (
    adaptiveSimpsonRecursive(fn, a, c, eps / 2, left, fa, fd, fc, depth - 1) +
    adaptiveSimpsonRecursive(fn, c, b, eps / 2, right, fc, fe, fb, depth - 1)
  );
}

export function numericalIntegral(fn, a, b) {
  if (a === b) return 0;
  const sign = a > b ? -1 : 1;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);

  // Split into initial segments so oscillatory functions don't fool coarse Simpson
  const segments = 16;
  const h = (hi - lo) / segments;
  let total = 0;

  for (let i = 0; i < segments; i++) {
    const segA = lo + i * h;
    const segB = segA + h;
    const mid = (segA + segB) / 2;
    const fa = fn(segA);
    const fb = fn(segB);
    const fc = fn(mid);
    if (fa === null || fb === null || fc === null) {
      // Midpoint Riemann fallback on segment if endpoint is singular (e.g. sqrt(x) at 0 or log(x) near 0)
      const subN = 64;
      const subH = (segB - segA) / subN;
      let segSum = 0;
      let validCount = 0;
      for (let k = 0; k < subN; k++) {
        const sample = fn(segA + (k + 0.5) * subH);
        if (sample !== null) {
          segSum += sample * subH;
          validCount++;
        }
      }
      if (validCount === 0) {
        throw new Error('Function is undefined across the requested integration interval.');
      }
      total += segSum;
      continue;
    }
    const whole = ((segB - segA) / 6) * (fa + 4 * fc + fb);
    total += adaptiveSimpsonRecursive(fn, segA, segB, 1e-8, whole, fa, fb, fc, 10);
  }

  return sign * total;
}

function safeToTeX(exprStr) {
  try {
    return nerdamer(exprStr).toTeX();
  } catch {
    return exprStr;
  }
}

function formatNumber(num) {
  if (Math.abs(num) < 1e-12) return '0';
  const rounded = Number(num.toFixed(10));
  return String(rounded);
}

function sampleSeries(fn, xMin, xMax, points = 220) {
  const series = [];
  const step = (xMax - xMin) / points;
  for (let i = 0; i <= points; i++) {
    const x = xMin + i * step;
    const y = fn(x);
    series.push({
      x: Number(x.toFixed(6)),
      y: y !== null && Math.abs(y) < 1e6 ? Number(y.toFixed(6)) : null,
    });
  }
  return series;
}

function sampleCumulativeIntegral(fn, xMin, xMax, points = 120) {
  const series = [];
  const step = (xMax - xMin) / points;
  let running = 0;
  // Center constant of integration at x = 0 if 0 is in range, else at xMin
  for (let i = 0; i <= points; i++) {
    const x = xMin + i * step;
    if (i > 0) {
      const prevX = x - step;
      const chunk = simpsonStep(fn, prevX, x);
      if (chunk !== null) {
        running += chunk;
      }
    }
    series.push({
      x: Number(x.toFixed(6)),
      y: Number(running.toFixed(6)),
    });
  }
  return series;
}

export function calculateCalculus({
  mode = 'derivative',
  expression,
  variable = 'x',
  order = 1,
  lowerBound = '',
  upperBound = '',
  evalAt = '',
}) {
  const cleanVar = validateVariable(variable);
  const normalizedExpr = normalizeExpression(expression);

  // Verify the expression parses and is valid in mathjs
  let primaryFn;
  try {
    primaryFn = compileEvaluator(normalizedExpr, cleanVar);
    // Probe one point to ensure syntax is valid
    math.parse(normalizedExpr);
  } catch (err) {
    throw new Error(`Could not parse expression: ${err.message}`);
  }

  const exprLatex = safeToTeX(normalizedExpr);

  if (mode === 'derivative') {
    const diffOrder = Number.parseInt(order, 10);
    if (!Number.isInteger(diffOrder) || diffOrder < 1 || diffOrder > 5) {
      throw new Error('Derivative order must be an integer between 1 and 5.');
    }

    let current = nerdamer(normalizedExpr);
    for (let i = 0; i < diffOrder; i++) {
      current = nerdamer.diff(current, cleanVar);
    }

    const resultText = current.toString();
    const resultLatex = current.toTeX();
    const derivativeFn = compileEvaluator(resultText, cleanVar);

    let numericValue = null;
    let evalPoint = null;
    if (String(evalAt ?? '').trim() !== '') {
      const parsedEval = parseNumericInput(evalAt, 'Evaluation point');
      evalPoint = parsedEval.value;
      const evaluated = derivativeFn(evalPoint);
      if (evaluated === null) {
        throw new Error(`Derivative is undefined at ${cleanVar} = ${parsedEval.text}.`);
      }
      numericValue = Number(formatNumber(evaluated));
    }

    const center = evalPoint !== null ? evalPoint : 0;
    const xMin = center - 5;
    const xMax = center + 5;

    const orderPrefix = diffOrder === 1 ? `\\frac{d}{d${cleanVar}}` : `\\frac{d^{${diffOrder}}}{d${cleanVar}^{${diffOrder}}}`;
    const inputLatex = `${orderPrefix}\\left(${exprLatex}\\right)`;

    return {
      input: {
        mode,
        expression: String(expression).trim(),
        normalizedExpression: normalizedExpr,
        variable: cleanVar,
        order: diffOrder,
        lowerBound: '',
        upperBound: '',
        evalAt: evalPoint !== null ? String(evalAt).trim() : '',
      },
      inputLatex,
      resultText,
      resultLatex,
      numericValue,
      symbolicResolved: true,
      note:
        numericValue !== null
          ? `Evaluated at ${cleanVar} = ${evalPoint}: ${numericValue}`
          : `Symbolic ${diffOrder === 1 ? 'first' : `order-${diffOrder}`} derivative with respect to ${cleanVar}.`,
      plot: {
        xMin,
        xMax,
        primaryLabel: `f(${cleanVar})`,
        secondaryLabel: diffOrder === 1 ? `f'(${cleanVar})` : `f^(${diffOrder})(${cleanVar})`,
        primarySeries: sampleSeries(primaryFn, xMin, xMax),
        secondarySeries: sampleSeries(derivativeFn, xMin, xMax),
        shadedBounds: null,
        markerX: evalPoint,
      },
    };
  }

  if (mode === 'indefinite_integral') {
    const integrated = nerdamer.integrate(normalizedExpr, cleanVar);
    const rawResult = integrated.toString();
    const unresolved = /\bintegrate\s*\(/i.test(rawResult) || /\berf\s*\(/i.test(rawResult);
    const inputLatex = `\\int \\left(${exprLatex}\\right)\\, d${cleanVar}`;

    const xMin = -5;
    const xMax = 5;

    if (unresolved) {
      return {
        input: {
          mode,
          expression: String(expression).trim(),
          normalizedExpression: normalizedExpr,
          variable: cleanVar,
          order: 1,
          lowerBound: '',
          upperBound: '',
          evalAt: '',
        },
        inputLatex,
        resultText: `No elementary closed-form antiderivative (numerical curve shown)`,
        resultLatex: `\\text{Non-elementary antiderivative (use Definite Integral for numeric value)}`,
        numericValue: null,
        symbolicResolved: false,
        note: 'This integrand does not have a standard elementary closed-form antiderivative; showing numerical antiderivative curve F(x) = ∫₋₅ˣ f(t) dt.',
        plot: {
          xMin,
          xMax,
          primaryLabel: `f(${cleanVar})`,
          secondaryLabel: `F(${cleanVar}) [numeric]`,
          primarySeries: sampleSeries(primaryFn, xMin, xMax),
          secondarySeries: sampleCumulativeIntegral(primaryFn, xMin, xMax),
          shadedBounds: null,
          markerX: null,
        },
      };
    }

    const resultLatex = `${integrated.toTeX()} + C`;
    const antiderivativeFn = compileEvaluator(rawResult, cleanVar);

    return {
      input: {
        mode,
        expression: String(expression).trim(),
        normalizedExpression: normalizedExpr,
        variable: cleanVar,
        order: 1,
        lowerBound: '',
        upperBound: '',
        evalAt: '',
      },
      inputLatex,
      resultText: `${rawResult} + C`,
      resultLatex,
      numericValue: null,
      symbolicResolved: true,
      note: `Symbolic antiderivative with constant of integration + C.`,
      plot: {
        xMin,
        xMax,
        primaryLabel: `f(${cleanVar})`,
        secondaryLabel: `F(${cleanVar})`,
        primarySeries: sampleSeries(primaryFn, xMin, xMax),
        secondarySeries: sampleSeries(antiderivativeFn, xMin, xMax),
        shadedBounds: null,
        markerX: null,
      },
    };
  }

  if (mode === 'definite_integral') {
    const parsedLower = parseNumericInput(lowerBound, 'Lower bound (a)');
    const parsedUpper = parseNumericInput(upperBound, 'Upper bound (b)');
    const a = parsedLower.value;
    const b = parsedUpper.value;

    const lowerLatex = safeToTeX(parsedLower.text);
    const upperLatex = safeToTeX(parsedUpper.text);
    const inputLatex = `\\int_{${lowerLatex}}^{${upperLatex}} \\left(${exprLatex}\\right)\\, d${cleanVar}`;

    const numericVal = numericalIntegral(primaryFn, a, b);
    const formattedNumeric = formatNumber(numericVal);

    // Attempt symbolic definite integral as well
    let symbolicText = null;
    let symbolicLatex = null;
    let symbolicResolved = false;

    try {
      const antideriv = nerdamer.integrate(normalizedExpr, cleanVar);
      const rawAnti = antideriv.toString();
      if (!/\bintegrate\s*\(/i.test(rawAnti) && !/\berf\s*\(/i.test(rawAnti)) {
        const upperSub = antideriv.sub(cleanVar, parsedUpper.text);
        const lowerSub = antideriv.sub(cleanVar, parsedLower.text);
        const symExpr = upperSub.subtract(lowerSub).evaluate();
        const symStr = symExpr.toString();
        if (!/\b(defint|erf|integrate|infinity|NaN)\b/i.test(symStr)) {
          const symNumeric = math.evaluate(symStr);
          if (
            typeof symNumeric === 'number' &&
            Number.isFinite(symNumeric) &&
            Math.abs(symNumeric - numericVal) < 1e-4 * (1 + Math.abs(numericVal))
          ) {
            symbolicText = symStr;
            symbolicLatex = symExpr.toTeX();
            symbolicResolved = true;
          }
        }
      }
    } catch {
      symbolicResolved = false;
    }

    const span = Math.max(Math.abs(b - a), 2);
    const pad = Math.max(1.5, span * 0.45);
    const xMin = Math.min(a, b) - pad;
    const xMax = Math.max(a, b) + pad;

    const resultText =
      symbolicResolved && symbolicText !== formattedNumeric
        ? `${symbolicText} (≈ ${formattedNumeric})`
        : formattedNumeric;

    const resultLatex =
      symbolicResolved && symbolicLatex && symbolicLatex !== formattedNumeric
        ? `${symbolicLatex} \\approx ${formattedNumeric}`
        : formattedNumeric;

    return {
      input: {
        mode,
        expression: String(expression).trim(),
        normalizedExpression: normalizedExpr,
        variable: cleanVar,
        order: 1,
        lowerBound: String(lowerBound).trim(),
        upperBound: String(upperBound).trim(),
        evalAt: '',
      },
      inputLatex,
      resultText,
      resultLatex,
      numericValue: Number(formattedNumeric),
      symbolicResolved,
      note: symbolicResolved
        ? `Exact symbolic value with high-precision numerical verification.`
        : `Computed using adaptive Simpson numerical quadrature over [${a}, ${b}].`,
      plot: {
        xMin,
        xMax,
        primaryLabel: `f(${cleanVar})`,
        secondaryLabel: null,
        primarySeries: sampleSeries(primaryFn, xMin, xMax),
        secondarySeries: null,
        shadedBounds: { a: Math.min(a, b), b: Math.max(a, b), inverted: a > b },
        markerX: null,
      },
    };
  }

  throw new Error(`Unsupported calculation mode: ${mode}`);
}
