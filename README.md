# Calculus Studio

A local web application for symbolic and numerical differentiation and integration, featuring interactive function plotting, KaTeX math rendering, local user accounts, and personal favorite equations.

## Features

- **Symbolic & Numerical Calculus** (`nerdamer` + `mathjs`):
  - **Derivatives**: 1st to 5th order symbolic differentiation with optional point evaluation (`evalAt`).
  - **Indefinite Integrals**: Symbolic antiderivatives (`+ C`), with numerical cumulative curve fallback for non-elementary integrands.
  - **Definite Integrals**: Exact symbolic evaluation when available, paired with adaptive Simpson numerical quadrature over `[a, b]`.
- **Interactive SVG Plotter**: Plots `f(x)`, `f'(x)` / `F(x)`, definite integral shaded area, and hover value inspection.
- **Local Accounts & Favorite Equations**:
  - Sign in or register locally (`scrypt` salted password hashes + `HttpOnly` session cookies).
  - Save, search, filter, edit, reload, and delete favorite equations (stored locally in `data/db.json` at runtime).
  - Includes a built-in local demo account (`demo` / `calculus123`) created automatically on first run.

## Getting Started

```bash
npm install
npm start
```

Open `http://localhost:3456` in your browser.

## Tests

```bash
npm test
```
