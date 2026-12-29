// The choices that shape the numbers, in one place. DECISIONS.md says why.

/** Homes inside, given each square's homes and the share of it that is covered (0 to 1). */
export const homesInside = (squares) => squares.reduce((sum, s) => sum + s.homes * s.share, 0);

// Fitted by scripts/test_partial_squares.py so the range holds about 9 times in 10.
export const SPREAD = 0.46;

/** How far the count could be off. Only partly covered squares add doubt, most at half covered. */
export const doubt = (squares) =>
  SPREAD * Math.sqrt(squares.reduce((sum, s) => sum + s.homes ** 2 * s.share * (1 - s.share), 0));

/** Round to two or three figures, so the page doesn't claim more than it knows. */
export function tidy(n) {
  const step = n < 100 ? 1 : n < 1000 ? 10 : n < 100000 ? 100 : 1000;
  return Math.round(n / step) * step;
}
