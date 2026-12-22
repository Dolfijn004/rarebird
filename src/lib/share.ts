import { formatShortDate } from './date';
import { CROWD_SIZE, scoreTitle } from './crowd';
import type { DayResult } from './history';

export const APP_URL = 'https://dolfijn004.github.io/rarebird/';

export function shareUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
    return `${window.location.origin}${window.location.pathname}`;
  }
  return APP_URL;
}

/** 10-block bar: one block per 10 points of the 100 available per question. */
export function scoreBar(score: number): string {
  const filled = Math.max(0, Math.min(10, Math.round(score / 10)));
  return '█'.repeat(filled) + '░'.repeat(10 - filled);
}

/** Plain-text result, ready to paste in a chat. No question spoilers. */
export function buildShareText(result: DayResult): string {
  const { title } = scoreTitle(result.score);
  const lines = [
    `🪶 Rarebird · ${formatShortDate(result.date)}`,
    `${result.score}/${result.max} — ${title}`,
    '',
  ];
  result.records.forEach((r, i) => {
    const detail = r.valid
      ? `${r.matches}/${CROWD_SIZE} crowd said the same`
      : 'not a valid answer';
    lines.push(`Q${i + 1} ${scoreBar(r.score)} ${r.score} · ${detail}`);
  });
  lines.push('', 'The rarest right answer wins.', shareUrl());
  return lines.join('\n');
}
