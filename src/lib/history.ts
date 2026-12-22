import { addDays } from './date';
import { POINTS_BASE } from './crowd';
import { QUESTIONS_PER_DAY } from './questions';
import type { CrowdAnswer, JudgeResult } from './crowd';

/** Everything Rarebird keeps lives in localStorage on this device. There is no server. */

export const STORAGE_KEY = 'rarebird:v1';
export const MAX_DAILY_SCORE = POINTS_BASE * QUESTIONS_PER_DAY;

export interface UsageTotals {
  promptTokens: number;
  completionTokens: number;
  calls: number;
}

export interface AnswerRecord {
  qid: string;
  position: number;
  question: string;
  category: string;
  answer: string;
  valid: boolean;
  score: number;
  matches: number;
  reason: string;
  crowd: CrowdAnswer[];
  judge: JudgeResult;
  /** Usage of the judge call that scored this answer. */
  usage: UsageTotals;
}

export interface DayResult {
  date: string;
  score: number;
  max: number;
  records: AnswerRecord[];
  completedAt: number;
  model: string;
  usage: UsageTotals;
}

export interface Progress {
  date: string;
  index: number;
  records: AnswerRecord[];
  model: string;
  usage: UsageTotals;
}

export interface Store {
  history: Record<string, DayResult>;
  progress: Progress | null;
  model: string | null;
  includePaid: boolean;
}

export const EMPTY_USAGE: UsageTotals = { promptTokens: 0, completionTokens: 0, calls: 0 };

export function addUsage(a: UsageTotals, b: { promptTokens: number; completionTokens: number; calls?: number }): UsageTotals {
  return {
    promptTokens: a.promptTokens + (b.promptTokens || 0),
    completionTokens: a.completionTokens + (b.completionTokens || 0),
    calls: a.calls + (b.calls ?? 1),
  };
}

export function emptyStore(): Store {
  return { history: {}, progress: null, model: null, includePaid: false };
}

/** Reads the store. Corrupt or missing data falls back to an empty store. */
export function loadStore(storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): Store {
  if (!storage) return emptyStore();
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<Store> | null;
    if (!parsed || typeof parsed !== 'object') return emptyStore();
    const history: Record<string, DayResult> = {};
    if (parsed.history && typeof parsed.history === 'object') {
      for (const [key, value] of Object.entries(parsed.history)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(key) && value && typeof value === 'object' && Array.isArray((value as DayResult).records)) {
          history[key] = value as DayResult;
        }
      }
    }
    return {
      history,
      progress: parsed.progress && typeof parsed.progress === 'object' ? (parsed.progress as Progress) : null,
      model: typeof parsed.model === 'string' && parsed.model ? parsed.model : null,
      includePaid: parsed.includePaid === true,
    };
  } catch {
    return emptyStore();
  }
}

export function saveStore(store: Store, storage: Pick<Storage, 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Storage can be full or blocked (private mode). The game still works for this tab.
  }
}

/**
 * Current streak: consecutive UTC days with a completed puzzle.
 * If today is not played yet, the streak still counts when yesterday is done.
 */
export function computeStreak(history: Record<string, DayResult>, todayKey: string): number {
  let cursor = history[todayKey] ? todayKey : addDays(todayKey, -1);
  let streak = 0;
  while (history[cursor]) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

/** Longest streak of consecutive completed days in the history. */
export function bestStreak(history: Record<string, DayResult>): number {
  const days = Object.keys(history).sort();
  let best = 0;
  let run = 0;
  let previous: string | null = null;
  for (const day of days) {
    if (previous !== null && addDays(previous, 1) === day) {
      run += 1;
    } else {
      run = 1;
    }
    previous = day;
    if (run > best) best = run;
  }
  return best;
}

/** Last `count` days ending today, oldest first, for the field-notes strip. */
export function recentDays(history: Record<string, DayResult>, todayKey: string, count = 7): Array<{ date: string; result: DayResult | null; isToday: boolean }> {
  const out: Array<{ date: string; result: DayResult | null; isToday: boolean }> = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const date = addDays(todayKey, -i);
    out.push({ date, result: history[date] ?? null, isToday: date === todayKey });
  }
  return out;
}

/**
 * Builds the stored day result from the four judged answers.
 * `usageTotal` is the whole day's usage (crowd calls + judge calls). Without it,
 * the judge-call usage of the records is summed.
 */
export function buildDayResult(
  date: string,
  records: AnswerRecord[],
  model: string,
  completedAt = Date.now(),
  usageTotal?: UsageTotals,
): DayResult {
  const sorted = records.slice().sort((a, b) => a.position - b.position);
  const usage = usageTotal
    ? { ...usageTotal }
    : sorted.reduce<UsageTotals>((acc, r) => addUsage(acc, r.usage), { ...EMPTY_USAGE });
  return {
    date,
    score: sorted.reduce((sum, r) => sum + r.score, 0),
    max: MAX_DAILY_SCORE,
    records: sorted,
    completedAt,
    model,
    usage,
  };
}

/** Answers completed so far today, if a saved run matches the given date. */
export function progressFor(store: Store, dateKey: string): Progress | null {
  const p = store.progress;
  if (!p || p.date !== dateKey || !Array.isArray(p.records)) return null;
  if (p.records.length >= QUESTIONS_PER_DAY) return null;
  return p;
}
