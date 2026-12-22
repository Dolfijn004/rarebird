import { describe, expect, it } from 'vitest';
import {
  EMPTY_USAGE,
  bestStreak,
  buildDayResult,
  computeStreak,
  loadStore,
  progressFor,
  recentDays,
  saveStore,
  type AnswerRecord,
  type DayResult,
  type Store,
} from './history';
import { CROWD_SIZE, type JudgeResult } from './crowd';
import { buildShareText, scoreBar } from './share';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
  };
}

function record(position: number, score: number, valid = true, matches = 0): AnswerRecord {
  const crowd = Array.from({ length: CROWD_SIZE }, (_, i) => ({ persona: `p${i}`, answer: `a${i}` }));
  const judge: JudgeResult = {
    valid,
    group: valid ? 'g' : null,
    reason: valid ? 'Fits the rule.' : 'Does not fit the rule.',
    crowd: crowd.map((_, index) => ({ index, valid: true, group: index < matches ? 'g' : `other${index}` })),
  };
  return {
    qid: `q${position}`,
    position,
    question: `Question ${position + 1}?`,
    category: 'Everyday Life',
    answer: `answer ${position + 1}`,
    valid,
    score,
    matches,
    reason: judge.reason,
    crowd,
    judge,
    usage: { promptTokens: 100, completionTokens: 20, calls: 1 },
  };
}

function day(date: string, score: number): DayResult {
  return buildDayResult(date, [record(0, score)], 'openai/gpt-5.4-nano', 1);
}

describe('store', () => {
  it('returns an empty store for missing or corrupt data', () => {
    expect(loadStore(memoryStorage())).toEqual({ history: {}, progress: null, model: null, includePaid: false });
    expect(loadStore(memoryStorage({ 'rarebird:v1': 'not json' })).history).toEqual({});
    expect(loadStore(memoryStorage({ 'rarebird:v1': '{"history":[1,2]}' })).history).toEqual({});
    expect(loadStore(null).history).toEqual({});
  });

  it('round-trips a store and ignores bad history keys', () => {
    const storage = memoryStorage();
    const store: Store = {
      history: { '2026-12-21': day('2026-12-21', 250) },
      progress: { date: '2026-12-22', index: 1, records: [record(0, 100)], model: 'm', usage: EMPTY_USAGE },
      model: 'm',
      includePaid: true,
    };
    saveStore(store, storage);
    expect(loadStore(storage)).toEqual(store);

    saveStore({ ...store, history: { nope: day('2026-12-21', 250), '2026-12-20': day('2026-12-20', 200) } }, storage);
    expect(Object.keys(loadStore(storage).history)).toEqual(['2026-12-20']);
  });

  it('does not throw when storage is blocked', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(loadStore(blocked).history).toEqual({});
    expect(() =>
      saveStore({ history: {}, progress: null, model: null, includePaid: false }, blocked),
    ).not.toThrow();
  });
});

describe('streaks and history', () => {
  const history: Record<string, DayResult> = {
    '2026-12-18': day('2026-12-18', 200),
    '2026-12-19': day('2026-12-19', 210),
    '2026-12-20': day('2026-12-20', 220),
    '2026-12-21': day('2026-12-21', 230),
    '2026-12-10': day('2026-12-10', 100),
  };

  it('counts a streak that ends yesterday when today is not played yet', () => {
    expect(computeStreak(history, '2026-12-22')).toBe(4);
    expect(computeStreak(history, '2026-12-23')).toBe(0);
  });

  it('counts a streak that includes today', () => {
    expect(computeStreak({ ...history, '2026-12-22': day('2026-12-22', 300) }, '2026-12-22')).toBe(5);
    expect(computeStreak({}, '2026-12-22')).toBe(0);
  });

  it('finds the best streak across gaps and year boundaries', () => {
    const withYearEnd = {
      '2026-12-30': day('2026-12-30', 100),
      '2026-12-31': day('2026-12-31', 100),
      '2027-01-01': day('2027-01-01', 100),
      '2027-01-03': day('2027-01-03', 100),
    };
    expect(bestStreak(withYearEnd)).toBe(3);
    expect(bestStreak({})).toBe(0);
    expect(bestStreak(history)).toBe(4);
  });

  it('lists the last seven days, oldest first', () => {
    const days = recentDays(history, '2026-12-22', 7);
    expect(days).toHaveLength(7);
    expect(days[0].date).toBe('2026-12-16');
    expect(days[6]).toMatchObject({ date: '2026-12-22', result: null, isToday: true });
    expect(days[5].result?.score).toBe(230);
  });

  it('builds a day result with totals and sorted records', () => {
    const result = buildDayResult('2026-12-22', [record(1, 80, true, 2), record(0, 100), record(2, 0, false), record(3, 90, true, 1)], 'm', 123);
    expect(result.score).toBe(270);
    expect(result.max).toBe(400);
    expect(result.records.map((r) => r.position)).toEqual([0, 1, 2, 3]);
    expect(result.usage).toEqual({ promptTokens: 400, completionTokens: 80, calls: 4 });
    expect(result.completedAt).toBe(123);
    const withTotal = buildDayResult('2026-12-22', [record(0, 100)], 'm', 123, { promptTokens: 900, completionTokens: 300, calls: 6 });
    expect(withTotal.usage).toEqual({ promptTokens: 900, completionTokens: 300, calls: 6 });
  });

  it('only returns usable progress for the matching date', () => {
    const store: Store = {
      history: {},
      progress: { date: '2026-12-22', index: 2, records: [record(0, 100), record(1, 80)], model: 'm', usage: EMPTY_USAGE },
      model: null,
      includePaid: false,
    };
    expect(progressFor(store, '2026-12-22')?.index).toBe(2);
    expect(progressFor(store, '2026-12-21')).toBeNull();
    const finished = { ...store, progress: { ...store.progress!, index: 4, records: [record(0, 100), record(1, 80), record(2, 70), record(3, 60)] } };
    expect(progressFor(finished, '2026-12-22')).toBeNull();
  });
});

describe('share text', () => {
  it('draws a ten-block score bar', () => {
    expect(scoreBar(100)).toBe('██████████');
    expect(scoreBar(0)).toBe('░░░░░░░░░░');
    expect(scoreBar(90)).toBe('█████████░');
    expect(scoreBar(130)).toBe('██████████');
  });

  it('builds a spoiler-free result with scores and crowd counts', () => {
    const result = buildDayResult('2026-12-22', [record(0, 100), record(1, 80, true, 2), record(2, 0, false), record(3, 90, true, 1)], 'm');
    const text = buildShareText(result);
    expect(text).toContain('🪶 Rarebird · 22 Dec 2026');
    expect(text).toContain('270/400');
    expect(text).toContain('Q1 ██████████ 100 · 0/8 crowd said the same');
    expect(text).toContain('Q2 ████████░░ 80 · 2/8 crowd said the same');
    expect(text).toContain('Q3 ░░░░░░░░░░ 0 · not a valid answer');
    expect(text).toContain('The rarest right answer wins.');
    expect(text).toContain('rarebird');
    expect(text).not.toContain('Question 1?');
  });
});
