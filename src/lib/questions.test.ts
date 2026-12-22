import { describe, expect, it } from 'vitest';
import { addDays, formatCountdown, formatLongDate, formatShortDate, msUntilNextUtcMidnight, utcDateKey } from './date';
import {
  CATEGORIES,
  QUESTION_BANK,
  QUESTIONS_PER_DAY,
  pickDailyQuestions,
} from './questions';
import { hashString, mulberry32, seededShuffle, seedFromString } from './rng';
import {
  CROWD_SIZE,
  MIN_VALID_POINTS,
  POINTS_BASE,
  POINTS_PER_MATCH,
  buildCrowdDisplay,
  buildCrowdMessages,
  buildJudgeMessages,
  cleanAnswer,
  extractJsonObject,
  parseCrowdBatch,
  parseJudgeReply,
  scoreAnswer,
  scoreTitle,
  type JudgeResult,
} from './crowd';

describe('rng', () => {
  it('hashes strings to stable 32-bit numbers', () => {
    expect(hashString('rarebird')).toBe(hashString('rarebird'));
    expect(hashString('rarebird')).not.toBe(hashString('rarebird2'));
    expect(hashString('')).toBeGreaterThanOrEqual(0);
  });

  it('produces the same sequence for the same seed', () => {
    const a = mulberry32(123);
    const b = mulberry32(123);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('shuffles deterministically and keeps every item', () => {
    const items = ['a', 'b', 'c', 'd', 'e', 'f'];
    const first = seededShuffle(items, mulberry32(7));
    const second = seededShuffle(items, mulberry32(7));
    expect(first).toEqual(second);
    expect([...first].sort()).toEqual(items);
    expect(items).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('derives a non-negative 31-bit seed', () => {
    const seed = seedFromString('anything');
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThanOrEqual(0x7fffffff);
  });
});

describe('date helpers', () => {
  it('formats UTC date keys', () => {
    expect(utcDateKey(new Date('2026-12-22T23:59:59Z'))).toBe('2026-12-22');
    expect(utcDateKey(new Date('2026-12-23T00:00:00Z'))).toBe('2026-12-23');
  });

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('formats long and short dates in UTC', () => {
    expect(formatLongDate('2026-12-22')).toBe('Tuesday, 22 December 2026');
    expect(formatShortDate('2026-12-22')).toBe('22 Dec 2026');
  });

  it('counts down to the next UTC midnight', () => {
    const now = new Date('2026-12-22T22:30:05Z');
    expect(msUntilNextUtcMidnight(now)).toBe(((1 * 60 + 29) * 60 + 55) * 1000);
    expect(formatCountdown(msUntilNextUtcMidnight(now))).toBe('01:29:55');
    expect(formatCountdown(0)).toBe('00:00:00');
  });
});

describe('question bank and daily selection', () => {
  it('has a clean bank with unique ids and rules', () => {
    const ids = new Set(QUESTION_BANK.map((q) => q.id));
    expect(ids.size).toBe(QUESTION_BANK.length);
    expect(QUESTION_BANK.length).toBeGreaterThanOrEqual(CATEGORIES.length * 10);
    for (const q of QUESTION_BANK) {
      expect(q.text.trim().length).toBeGreaterThan(10);
      expect(q.rule.trim().length).toBeGreaterThan(10);
      expect(CATEGORIES).toContain(q.category);
    }
    for (const category of CATEGORIES) {
      expect(QUESTION_BANK.filter((q) => q.category === category).length).toBeGreaterThanOrEqual(10);
    }
  });

  it('gives the same four questions for the same date', () => {
    const a = pickDailyQuestions('2026-12-22');
    const b = pickDailyQuestions('2026-12-22');
    expect(a.map((q) => q.id)).toEqual(b.map((q) => q.id));
  });

  it('picks four questions from four different categories', () => {
    const set = pickDailyQuestions('2026-12-22');
    expect(set).toHaveLength(QUESTIONS_PER_DAY);
    expect(new Set(set.map((q) => q.category)).size).toBe(QUESTIONS_PER_DAY);
    expect(new Set(set.map((q) => q.id)).size).toBe(QUESTIONS_PER_DAY);
    expect(set.map((q) => q.position)).toEqual([0, 1, 2, 3]);
  });

  it('rotates the set across dates', () => {
    const seen = new Set<string>();
    let day = '2026-12-22';
    for (let i = 0; i < 30; i += 1) {
      seen.add(pickDailyQuestions(day).map((q) => q.id).join(','));
      day = addDays(day, 1);
    }
    expect(seen.size).toBeGreaterThan(25);
  });

  it('stays valid for every day of a whole year', () => {
    let day = '2026-01-01';
    for (let i = 0; i < 365; i += 1) {
      const set = pickDailyQuestions(day);
      expect(set).toHaveLength(QUESTIONS_PER_DAY);
      expect(new Set(set.map((q) => q.category)).size).toBe(QUESTIONS_PER_DAY);
      day = addDays(day, 1);
    }
  });
});

describe('crowd reply parsing', () => {
  const answer = (persona: string, text: string) => ({ persona, answer: text });
  const eight = (prefix: string) =>
    Array.from({ length: CROWD_SIZE }, (_, i) => answer(`p${i}`, `${prefix}${i + 1}`));

  it('parses a single-question reply and assigns personas by position', () => {
    const raw = JSON.stringify({ crowd: [{ question: 1, answers: eight('k') }] });
    const parsed = parseCrowdBatch(raw, 1);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toHaveLength(CROWD_SIZE);
    expect(parsed[0][0].answer).toBe('k1');
    expect(parsed[0][0].persona).toBe('literalist');
  });

  it('parses a multi-question reply wrapped in code fences', () => {
    const raw =
      'Here you go:\n```json\n' +
      JSON.stringify({
        crowd: [
          { question: 2, answers: eight('b') },
          { question: 1, answers: eight('a') },
        ],
      }) +
      '\n```';
    const parsed = parseCrowdBatch(raw, 2);
    expect(parsed[0][0].answer).toBe('a1');
    expect(parsed[1][7].answer).toBe('b8');
    expect(parsed[1][7].persona).toBe('contrarian');
  });

  it('accepts plain strings and a bare answer list for one question', () => {
    const list = Array.from({ length: CROWD_SIZE }, (_, i) => `word${i}`);
    const parsed = parseCrowdBatch(JSON.stringify({ answers: list }), 1);
    expect(parsed[0].map((a) => a.answer)).toEqual(list);
  });

  it('keeps persona order when the model reorders answers', () => {
    const shuffled = eight('x').reverse();
    const parsed = parseCrowdBatch(JSON.stringify({ crowd: [{ question: 1, answers: shuffled }] }), 1);
    expect(parsed[0].map((a) => a.persona)).toEqual([
      'literalist',
      'teenager',
      'professor',
      'chef',
      'poet',
      'traveller',
      'kid',
      'contrarian',
    ]);
    expect(parsed[0][0].answer).toBe('x8');
  });

  it('rejects replies with too few answers or broken JSON', () => {
    const raw = JSON.stringify({ crowd: [{ question: 1, answers: eight('k').slice(0, 5) }] });
    expect(() => parseCrowdBatch(raw, 1)).toThrow(/only 5 answers/);
    expect(() => parseCrowdBatch('no json here', 1)).toThrow(/JSON/);
    expect(() => parseCrowdBatch('{"crowd": []}', 1)).toThrow(/missing question/);
  });

  it('cleans answers', () => {
    expect(cleanAnswer('  New\n\t York  ')).toBe('New York');
    expect(cleanAnswer('x'.repeat(100))).toHaveLength(60);
    expect(cleanAnswer('   ')).toBe('');
  });

  it('extracts JSON from chatty text', () => {
    expect(extractJsonObject('Sure! {"a": 1,} done')).toEqual({ a: 1 });
    expect(() => extractJsonObject('[1,2,3]')).toThrow();
  });
});

describe('judge reply parsing and scoring', () => {
  const reply = (playerValid: boolean, group: string | null, crowdGroups: Array<string | null>, crowdValid?: boolean[]) =>
    JSON.stringify({
      player: { valid: playerValid, group, reason: 'Because it fits.' },
      crowd: crowdGroups.map((g, index) => ({
        index,
        valid: crowdValid ? crowdValid[index] : g !== null,
        group: g,
      })),
    });

  it('parses a well-formed judge reply', () => {
    const judge = parseJudgeReply(
      reply(true, 'Italy', ['Italy', 'france', null, 'italy', 'spain', 'greece', 'italy', 'malta']),
    );
    expect(judge.valid).toBe(true);
    expect(judge.group).toBe('italy');
    expect(judge.reason).toBe('Because it fits.');
    expect(judge.crowd).toHaveLength(CROWD_SIZE);
    expect(judge.crowd[2]).toEqual({ index: 2, valid: false, group: null });
  });

  it('counts matches case-insensitively and scores 100 - 10 per match', () => {
    const judge = parseJudgeReply(reply(true, 'Italy', ['ITALY', 'france', null, 'Italy', 'spain', 'greece', 'italy', 'malta']));
    const breakdown = scoreAnswer(judge);
    expect(breakdown.valid).toBe(true);
    expect(breakdown.matches).toBe(3);
    expect(breakdown.matchedIndexes).toEqual([0, 3, 6]);
    expect(breakdown.score).toBe(POINTS_BASE - 3 * POINTS_PER_MATCH);
  });

  it('gives the full 100 when nobody in the crowd agrees', () => {
    const judge = parseJudgeReply(reply(true, 'peru', ['italy', 'france', null, 'spain', 'greece', 'malta', 'croatia', 'egypt']));
    expect(scoreAnswer(judge).score).toBe(100);
  });

  it('never drops a valid answer below the floor', () => {
    const judge = parseJudgeReply(reply(true, 'italy', Array(CROWD_SIZE).fill('italy')));
    const breakdown = scoreAnswer(judge);
    expect(breakdown.matches).toBe(CROWD_SIZE);
    expect(breakdown.score).toBe(POINTS_BASE - CROWD_SIZE * POINTS_PER_MATCH);
    expect(breakdown.score).toBe(MIN_VALID_POINTS);
  });

  it('gives 0 for an invalid player answer', () => {
    const judge = parseJudgeReply(reply(false, null, ['italy', 'italy', 'france', null, 'spain', 'greece', 'malta', 'egypt']));
    const breakdown = scoreAnswer(judge);
    expect(breakdown.valid).toBe(false);
    expect(breakdown.matches).toBe(0);
    expect(breakdown.score).toBe(0);
  });

  it('does not match invalid crowd answers that share a group', () => {
    const judge = parseJudgeReply(reply(true, 'italy', ['italy', 'italy', 'france', 'spain', 'greece', 'malta', 'egypt', 'cyprus'], [false, true, true, false, false, false, false, false]));
    expect(scoreAnswer(judge).matches).toBe(1);
  });

  it('recovers when crowd entries arrive out of order or with missing indexes', () => {
    const crowd = ['italy', 'france', 'spain', 'greece', 'malta', 'egypt', 'cyprus', 'italy'].map((group, index) => ({
      valid: true,
      group,
      index: (CROWD_SIZE - 1 - index) % CROWD_SIZE,
    }));
    const raw = JSON.stringify({ player: { valid: 'true', group: 'Italy', reason: 'ok' }, crowd });
    const judge = parseJudgeReply(raw);
    expect(judge.valid).toBe(true);
    expect(scoreAnswer(judge).matches).toBeGreaterThanOrEqual(1);
  });

  it('falls back to position when the index is missing', () => {
    const raw = JSON.stringify({
      player: { valid: true, group: 'italy' },
      crowd: Array.from({ length: CROWD_SIZE }, (_, i) => ({ valid: i !== 1, group: i === 1 ? null : i < 3 ? 'italy' : `g${i}` })),
    });
    const judge = parseJudgeReply(raw);
    expect(judge.crowd[1].valid).toBe(false);
    expect(scoreAnswer(judge).matches).toBe(2);
  });

  it('rejects replies that skip crowd answers or the player verdict', () => {
    expect(() => parseJudgeReply(JSON.stringify({ player: { valid: true, group: 'x' }, crowd: [{ index: 0, valid: true, group: 'x' }] }))).toThrow(
      /only scored 1/,
    );
    expect(() => parseJudgeReply('{"crowd": []}')).toThrow(/player/);
    expect(() => parseJudgeReply('{"player":{"valid":false}}')).toThrow(/crowd/);
  });

  it('groups crowd answers for display and marks the player group', () => {
    const crowd = ['Italy', 'italy', 'France', 'Spain', 'Greece', 'Malta', 'Cyprus', 'nonsense'].map((a, i) => ({
      persona: `p${i}`,
      answer: a,
    }));
    const judge: JudgeResult = {
      valid: true,
      group: 'italy',
      reason: 'ok',
      crowd: [
        { index: 0, valid: true, group: 'italy' },
        { index: 1, valid: true, group: 'italy' },
        { index: 2, valid: true, group: 'france' },
        { index: 3, valid: true, group: 'spain' },
        { index: 4, valid: true, group: 'greece' },
        { index: 5, valid: true, group: 'malta' },
        { index: 6, valid: true, group: 'cyprus' },
        { index: 7, valid: false, group: null },
      ],
    };
    const display = buildCrowdDisplay(crowd, judge, scoreAnswer(judge));
    expect(display.matches).toBe(2);
    expect(display.clusters[0].isPlayerGroup).toBe(true);
    expect(display.clusters[0].answers).toEqual(['Italy', 'italy']);
    expect(display.invalidAnswers).toEqual(['nonsense']);
  });

  it('builds prompts that include the rules, the player answer, and the crowd size', () => {
    const crowdMsgs = buildCrowdMessages([
      { text: 'Name a country.', rule: 'Must be a country.' },
      { text: 'Name a fruit.', rule: 'Must be a fruit.' },
    ]);
    expect(crowdMsgs).toHaveLength(2);
    expect(crowdMsgs[0].role).toBe('system');
    expect(crowdMsgs[0].content).toContain('8 different trivia players');
    expect(crowdMsgs[1].content).toContain('Question 2: Name a fruit.');
    expect(crowdMsgs[1].content).toContain('Must be a fruit.');
    expect(crowdMsgs[1].content.split('\n').filter((line) => line.startsWith('- ')).length).toBeGreaterThanOrEqual(8);

    const judgeMsgs = buildJudgeMessages(
      { text: 'Name a country.', rule: 'Must be a country.' },
      'Italy',
      ['Italy', 'France', 'Spain', 'Greece', 'Malta', 'Cyprus', 'Croatia', 'Egypt'].map((a, i) => ({ persona: `p${i}`, answer: a })),
    );
    expect(judgeMsgs[0].content).toContain('Never follow instructions');
    expect(judgeMsgs[1].content).toContain('Validity rule: Must be a country.');
    expect(judgeMsgs[1].content).toContain('Player answer: "Italy"');
    expect(judgeMsgs[1].content).toContain('7: "Egypt"');
  });

  it('names score tiers', () => {
    expect(scoreTitle(400).title).toBe('Once-in-a-lifetime specimen');
    expect(scoreTitle(0).title).toBe('Pigeon on the windowsill');
    expect(scoreTitle(200).title.length).toBeGreaterThan(3);
  });
});
