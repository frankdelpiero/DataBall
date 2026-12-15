/**
 * Distribuciones discretas para recuentos (goles, córners, tarjetas).
 * Todo en escala logarítmica para evitar desbordamientos.
 */

const LANCZOS = [
  676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];

/** ln Γ(x) para x > 0 (aproximación de Lanczos, g = 7). */
export function logGamma(x: number): number {
  if (x < 0.5) {
    // Reflexión: Γ(x)Γ(1−x) = π / sin(πx)
    return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - logGamma(1 - x);
  }
  x -= 1;
  let a = 0.99999999999980993;
  const t = x + 7.5;
  for (let i = 0; i < LANCZOS.length; i++) a += LANCZOS[i] / (x + i + 1);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

const LOG_FACT: number[] = [0];
/** ln k! con caché para k pequeños. */
export function logFactorial(k: number): number {
  if (k < 0) return Infinity;
  if (k < 256) {
    for (let i = LOG_FACT.length; i <= k; i++) LOG_FACT[i] = LOG_FACT[i - 1] + Math.log(i);
    return LOG_FACT[k];
  }
  return logGamma(k + 1);
}

/* ------------------------------ Poisson ------------------------------ */

export function poissonPmf(k: number, lambda: number): number {
  if (!Number.isInteger(k) || k < 0) return 0;
  if (lambda <= 0) return k === 0 ? 1 : 0;
  return Math.exp(k * Math.log(lambda) - lambda - logFactorial(k));
}

/** P(X ≤ k). */
export function poissonCdf(k: number, lambda: number): number {
  const kk = Math.floor(k);
  if (kk < 0) return 0;
  if (lambda <= 0) return 1;
  // Recurrencia p(i) = p(i−1)·λ/i partiendo de p(0) en log.
  let p = Math.exp(-lambda);
  if (p === 0) {
    // λ enorme: sumar desde la pmf en log directamente.
    let s = 0;
    for (let i = 0; i <= kk; i++) s += poissonPmf(i, lambda);
    return Math.min(1, s);
  }
  let s = p;
  for (let i = 1; i <= kk; i++) {
    p *= lambda / i;
    s += p;
  }
  return Math.min(1, s);
}

/** P(X > line), p. ej. line = 2.5 → P(X ≥ 3). */
export function pOver(lambda: number, line: number): number {
  return clamp01(1 - poissonCdf(Math.floor(line), lambda));
}

/* ------------------------- Binomial negativa ------------------------- */
/*
 * Parametrización media/dispersión: X ~ NB(μ, r) con
 *   E[X] = μ,  Var[X] = μ + μ²/r.
 * r → ∞ recupera Poisson(μ).
 */

export function negBinPmf(k: number, mean: number, size: number): number {
  if (!Number.isInteger(k) || k < 0) return 0;
  if (!Number.isFinite(size) || size > 1e6) return poissonPmf(k, mean);
  if (mean <= 0) return k === 0 ? 1 : 0;
  const lp = Math.log(size / (size + mean));
  const lq = Math.log(mean / (size + mean));
  return Math.exp(logGamma(k + size) - logGamma(size) - logFactorial(k) + size * lp + k * lq);
}

export function negBinCdf(k: number, mean: number, size: number): number {
  const kk = Math.floor(k);
  if (kk < 0) return 0;
  if (!Number.isFinite(size) || size > 1e6) return poissonCdf(kk, mean);
  if (mean <= 0) return 1;
  // Recurrencia p(i) = p(i−1)·(i−1+r)/i · μ/(r+μ)
  const q = mean / (size + mean);
  let p = negBinPmf(0, mean, size);
  let s = p;
  for (let i = 1; i <= kk; i++) {
    p *= ((i - 1 + size) / i) * q;
    s += p;
  }
  return Math.min(1, s);
}

export function negBinPOver(mean: number, size: number, line: number): number {
  return clamp01(1 - negBinCdf(Math.floor(line), mean, size));
}

/**
 * Parámetro de tamaño r a partir de media y varianza (método de momentos).
 * Devuelve Infinity si no hay sobredispersión (Var ≤ μ).
 */
export function negBinSizeFromMoments(mean: number, variance: number): number {
  if (!(mean > 0) || !(variance > mean)) return Infinity;
  return (mean * mean) / (variance - mean);
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
