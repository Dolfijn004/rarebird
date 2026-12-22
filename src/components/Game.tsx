import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PollinationsError, chatCompletion, describeError } from '../lib/api';
import {
  CROWD_SIZE,
  PERSONAS,
  ReplyFormatError,
  buildCrowdDisplay,
  buildCrowdMessages,
  buildJudgeMessages,
  cleanAnswer,
  parseCrowdBatch,
  parseJudgeReply,
  scoreAnswer,
  type CrowdAnswer,
} from '../lib/crowd';
import {
  EMPTY_USAGE,
  addUsage,
  type AnswerRecord,
  type Progress,
  type UsageTotals,
} from '../lib/history';
import type { DailyQuestion } from '../lib/questions';
import { seedFromString } from '../lib/rng';
import { CrowdDots } from './Brand';

type CrowdStatus = 'loading' | 'ready' | 'error';
type Phase = 'asking' | 'judging' | 'revealed';

interface UiError {
  title: string;
  body: string;
  action: 'reconnect' | 'retry' | 'model' | null;
}

interface GameProps {
  dateKey: string;
  questions: DailyQuestion[];
  apiKey: string;
  model: string;
  initial: Progress | null;
  onProgress: (progress: Progress) => void;
  onComplete: (records: AnswerRecord[], model: string, usage: UsageTotals) => void;
  onExit: () => void;
  onNeedConnect: () => void;
}

function isAbort(error: unknown): boolean {
  return error instanceof PollinationsError && error.kind === 'aborted';
}

/** Turns any failure into a UI error. Format slips from the model become "retry". */
function toUiError(error: unknown): UiError {
  if (error instanceof ReplyFormatError) {
    return {
      title: 'Unclear reply',
      body: 'The AI reply could not be read. Try again, or pick another model on the home page.',
      action: 'retry',
    };
  }
  return describeError(error);
}

export function Game({
  dateKey,
  questions,
  apiKey,
  model,
  initial,
  onProgress,
  onComplete,
  onExit,
  onNeedConnect,
}: GameProps) {
  const [records, setRecords] = useState<AnswerRecord[]>(() => initial?.records ?? []);
  const [index, setIndex] = useState<number>(() => Math.min(initial?.records.length ?? 0, questions.length - 1));
  const [phase, setPhase] = useState<Phase>('asking');
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState<AnswerRecord | null>(null);
  const [crowdStatus, setCrowdStatus] = useState<Record<number, CrowdStatus>>({});
  const [error, setError] = useState<UiError | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const revealHeadingRef = useRef<HTMLHeadingElement>(null);
  const controllersRef = useRef<Set<AbortController>>(new Set());
  const mountedRef = useRef(true);
  const busyRef = useRef(false);

  const apiRef = useRef({ dateKey, questions, apiKey, model });
  apiRef.current = { dateKey, questions, apiKey, model };
  const crowdRef = useRef<Record<number, CrowdAnswer[]>>({});
  const statusRef = useRef<Record<number, CrowdStatus>>({});
  const usageRef = useRef<UsageTotals>(initial?.usage ?? { ...EMPTY_USAGE });
  const recordsRef = useRef<AnswerRecord[]>(records);
  const indexRef = useRef<number>(index);
  const phaseRef = useRef<Phase>(phase);
  const answerRef = useRef(answer);
  indexRef.current = index;
  phaseRef.current = phase;
  answerRef.current = answer;

  const applyStatus = useCallback((positions: number[], status: CrowdStatus) => {
    if (mountedRef.current) {
      setCrowdStatus((prev) => {
        const next = { ...prev };
        positions.forEach((p) => {
          next[p] = status;
        });
        return next;
      });
    }
  }, []);

  /** One batched crowd request for 1..N questions. Never repeats a ready or loading question. */
  const runCrowdBatch = useCallback(
    async (positions: number[]) => {
      const wanted = positions.filter((p) => {
        const s = statusRef.current[p];
        return s !== 'ready' && s !== 'loading';
      });
      if (wanted.length === 0) return;
      wanted.forEach((p) => {
        statusRef.current[p] = 'loading';
      });
      applyStatus(wanted, 'loading');

      const current = apiRef.current;
      const controller = new AbortController();
      controllersRef.current.add(controller);
      const batch = wanted.map((p) => ({ text: current.questions[p].text, rule: current.questions[p].rule }));
      const batchKey = wanted.join(',');
      try {
        const result = await chatCompletion({
          apiKey: current.apiKey,
          model: current.model,
          messages: buildCrowdMessages(batch),
          temperature: 1,
          maxTokens: 1400,
          reasoningEffort: 'none',
          seed: seedFromString(`rarebird:crowd:${current.dateKey}:${batchKey}:${current.model}`),
          signal: controller.signal,
        });
        const parsed = parseCrowdBatch(result.content, wanted.length);
        if (result.usage) {
          usageRef.current = addUsage(usageRef.current, {
            promptTokens: result.usage.promptTokens,
            completionTokens: result.usage.completionTokens,
            calls: 1,
          });
        }
        wanted.forEach((p, i) => {
          crowdRef.current[p] = parsed[i];
          statusRef.current[p] = 'ready';
        });
        applyStatus(wanted, 'ready');
      } catch (caught) {
        if (isAbort(caught)) return;
        wanted.forEach((p) => {
          statusRef.current[p] = 'error';
        });
        applyStatus(wanted, 'error');
      } finally {
        controllersRef.current.delete(controller);
      }
    },
    [applyStatus],
  );

  // Start the crowd as soon as the game opens: question 1 alone (fastest first
  // reveal) and questions 2–4 together in one batched request.
  useEffect(() => {
    mountedRef.current = true;
    const answered = new Set(recordsRef.current.map((r) => r.position));
    const remaining = questions.map((q) => q.position).filter((p) => !answered.has(p));
    if (remaining.length > 0) {
      void runCrowdBatch([remaining[0]]);
      if (remaining.length > 1) void runCrowdBatch(remaining.slice(1));
    }
    return () => {
      mountedRef.current = false;
      controllersRef.current.forEach((c) => c.abort());
      controllersRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Move keyboard focus with the flow.
  useEffect(() => {
    if (phase === 'asking') {
      const id = requestAnimationFrame(() => inputRef.current?.focus());
      return () => cancelAnimationFrame(id);
    }
    if (phase === 'revealed') {
      const id = requestAnimationFrame(() => revealHeadingRef.current?.focus({ preventScroll: false }));
      return () => cancelAnimationFrame(id);
    }
    return undefined;
  }, [phase, index]);

  const submit = useCallback(
    async (raw: string) => {
      if (busyRef.current || phaseRef.current !== 'asking') return;
      const text = cleanAnswer(raw, 60);
      if (!text) {
        setHint('Type an answer first. Even a wild guess counts.');
        inputRef.current?.focus();
        return;
      }
      const pos = indexRef.current;
      const status = statusRef.current[pos];
      if (status !== 'ready' || !crowdRef.current[pos]) {
        if (status === 'error') {
          delete statusRef.current[pos];
          void runCrowdBatch([pos]);
          setHint('The crowd did not arrive. I asked again — try once more in a second.');
        } else {
          setHint('Hold on — the crowd is still answering. Lock in again in a moment.');
        }
        return;
      }

      setHint(null);
      setError(null);
      setAnswer(text);
      setPhase('judging');
      busyRef.current = true;
      const current = apiRef.current;
      const controller = new AbortController();
      controllersRef.current.add(controller);
      try {
        const result = await chatCompletion({
          apiKey: current.apiKey,
          model: current.model,
          messages: buildJudgeMessages(current.questions[pos], text, crowdRef.current[pos]),
          temperature: 0,
          maxTokens: 1100,
          reasoningEffort: 'none',
          seed: seedFromString(`rarebird:judge:${current.dateKey}:${pos}:${current.model}`),
          signal: controller.signal,
        });
        const judge = parseJudgeReply(result.content, CROWD_SIZE);
        const breakdown = scoreAnswer(judge);
        const callUsage: UsageTotals = {
          promptTokens: result.usage?.promptTokens ?? 0,
          completionTokens: result.usage?.completionTokens ?? 0,
          calls: 1,
        };
        usageRef.current = addUsage(usageRef.current, callUsage);
        const record: AnswerRecord = {
          qid: current.questions[pos].id,
          position: pos,
          question: current.questions[pos].text,
          category: current.questions[pos].category,
          answer: text,
          valid: judge.valid,
          score: breakdown.score,
          matches: breakdown.matches,
          reason: judge.reason,
          crowd: crowdRef.current[pos],
          judge,
          usage: callUsage,
        };
        const nextRecords = [...recordsRef.current, record];
        recordsRef.current = nextRecords;
        setRecords(nextRecords);
        setRevealed(record);
        setPhase('revealed');
        onProgress({
          date: current.dateKey,
          index: nextRecords.length,
          records: nextRecords,
          model: current.model,
          usage: { ...usageRef.current },
        });
        // If the next question's crowd failed earlier, try it again in the background.
        const nextPos = nextRecords.length;
        if (nextPos < current.questions.length) {
          const nextStatus = statusRef.current[nextPos];
          if (nextStatus !== 'ready' && nextStatus !== 'loading') void runCrowdBatch([nextPos]);
        }
      } catch (caught) {
        if (!isAbort(caught) && mountedRef.current) {
          setError(toUiError(caught));
          setPhase('asking');
        }
      } finally {
        busyRef.current = false;
        controllersRef.current.delete(controller);
      }
    },
    [onProgress, runCrowdBatch],
  );

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submit(answer);
  };

  const goNext = () => {
    const nextIndex = indexRef.current + 1;
    if (nextIndex >= questions.length) {
      onComplete(recordsRef.current, apiRef.current.model, { ...usageRef.current });
      return;
    }
    setIndex(nextIndex);
    setAnswer('');
    setRevealed(null);
    setError(null);
    setHint(null);
    setPhase('asking');
    const st = statusRef.current[nextIndex];
    if (st !== 'ready' && st !== 'loading') {
      if (st === 'error') delete statusRef.current[nextIndex];
      void runCrowdBatch([nextIndex]);
    }
  };

  const question = questions[index];
  const crowdState: CrowdStatus = crowdStatus[index] ?? 'loading';
  const liveMessage =
    phase === 'judging'
      ? 'Judging your answer.'
      : phase === 'revealed' && revealed
        ? `${revealed.valid ? 'Valid answer' : 'Not a valid answer'}. ${revealed.score} points. ${
            revealed.valid
              ? `${revealed.matches} of ${CROWD_SIZE} crowd members gave the same answer.`
              : revealed.reason
          }`
        : '';

  return (
    <main id="main" className="play">
      <div className="play-top">
        <button type="button" className="btn btn-text" onClick={onExit}>
          <span aria-hidden="true">←</span> Today's page
        </button>
        <ol className="progress-dots" aria-label={`Question ${index + 1} of ${questions.length}`}>
          {questions.map((q, i) => {
            const done = records.some((r) => r.position === i);
            return (
              <li
                key={q.id}
                className={`progress-dot ${done ? 'is-done' : ''} ${i === index ? 'is-current' : ''}`}
                aria-current={i === index ? 'step' : undefined}
              >
                {done ? <span aria-hidden="true">✓</span> : <span aria-hidden="true">{i + 1}</span>}
                <span className="sr-only">{done ? `Question ${i + 1} answered` : `Question ${i + 1}`}</span>
              </li>
            );
          })}
        </ol>
        <p className="play-count">
          Question {index + 1} <span className="muted">of {questions.length}</span>
        </p>
      </div>

      <article className="card question-card">
        <div className="question-meta">
          <span className="chip chip-cat">{question.category}</span>
          <span className="chip chip-crowd">{CROWD_SIZE} simulated AI players</span>
        </div>
        <h1 className="question-text">{question.text}</h1>

        {phase === 'revealed' && revealed ? (
          <RevealPanel
            record={revealed}
            isLast={index + 1 >= questions.length}
            onNext={goNext}
            headingRef={revealHeadingRef}
          />
        ) : (
          <form className="answer-form" onSubmit={handleSubmit} noValidate>
            <label htmlFor="answer-input" className="sr-only">
              Your answer
            </label>
            <div className="answer-row">
              <input
                id="answer-input"
                ref={inputRef}
                className="answer-input"
                type="text"
                value={answer}
                onChange={(event) => {
                  setAnswer(event.target.value);
                  if (hint) setHint(null);
                }}
                placeholder="Type your answer…"
                maxLength={60}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="send"
                disabled={phase === 'judging'}
                aria-describedby="answer-hint"
              />
              <button type="submit" className="btn btn-primary btn-lock" disabled={phase === 'judging'}>
                {phase === 'judging' ? 'Judging…' : 'Lock in'}
              </button>
            </div>

            <div id="answer-hint" className="answer-foot">
              {phase === 'judging' ? (
                <p className="crowd-line">
                  <span className="spinner" aria-hidden="true" /> The judge is reading your answer…
                </p>
              ) : crowdState === 'error' ? (
                <p className="crowd-line crowd-line-error">
                  The crowd did not arrive.{' '}
                  <button
                    type="button"
                    className="btn btn-text btn-inline"
                    onClick={() => {
                      delete statusRef.current[index];
                      void runCrowdBatch([index]);
                    }}
                  >
                    Retry the crowd
                  </button>
                </p>
              ) : (
                <p className="crowd-line">
                  <span
                    className={`crowd-pulse ${crowdState === 'ready' ? 'is-ready' : ''}`}
                    aria-hidden="true"
                  />
                  {crowdState === 'ready'
                    ? `Crowd ready: ${CROWD_SIZE} simulated players answered.`
                    : 'The crowd of 8 is getting ready…'}
                  <span className="answer-foot-sep">·</span> Short answer, press Enter to lock in.
                </p>
              )}
            </div>

            {hint ? (
              <p className="form-hint" role="alert">
                {hint}
              </p>
            ) : null}

            {error ? (
              <div className="error-box" role="alert">
                <p className="error-title">{error.title}</p>
                <p>{error.body}</p>
                <div className="error-actions">
                  {error.action === 'reconnect' ? (
                    <button type="button" className="btn btn-primary" onClick={onNeedConnect}>
                      Reconnect
                    </button>
                  ) : null}
                  {answer.trim() ? (
                    <button type="button" className="btn btn-ghost" onClick={() => void submit(answer)}>
                      Try again
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </form>
        )}
      </article>

      <p className="play-note">
        Answers are judged by Pollinations AI against the question's rule. The crowd is simulated; no live players
        are involved.
      </p>
      <p className="sr-only" role="status" aria-live="polite">
        {liveMessage}
      </p>
    </main>
  );
}

interface RevealPanelProps {
  record: AnswerRecord;
  isLast: boolean;
  onNext: () => void;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}

function RevealPanel({ record, isLast, onNext, headingRef }: RevealPanelProps) {
  const display = useMemo(
    () =>
      buildCrowdDisplay(record.crowd, record.judge, {
        valid: record.valid,
        matches: record.matches,
        matchedIndexes: [],
        score: record.score,
      }),
    [record],
  );
  const crowdTotal = record.crowd.length;

  const headline = record.valid
    ? record.matches === 0
      ? 'Nobody in the crowd said that.'
      : record.matches === 1
        ? 'Only one crowd member said the same.'
        : `${record.matches} crowd members said the same.`
    : 'That one is off the list.';

  return (
    <div className="reveal">
      <div className="reveal-top">
        <span className={`stamp ${record.valid ? 'stamp-ok' : 'stamp-bad'}`}>
          {record.valid ? 'Valid' : 'Off the list'}
        </span>
        <div className="reveal-score">
          <span className="reveal-score-num">+{record.score}</span>
          <span className="reveal-score-label">points</span>
        </div>
      </div>

      <h2 id="reveal-title" className="reveal-title" tabIndex={-1} ref={headingRef}>
        {headline}
      </h2>
      {record.reason ? <p className="reveal-reason">{record.reason}</p> : null}

      {record.valid ? (
        <div className="rarity-meter">
          <CrowdDots matches={record.matches} valid size={12} total={crowdTotal} />
          <p>
            <strong>{record.matches}</strong> of {crowdTotal} crowd members gave the same valid answer.
            {record.matches === 0
              ? ' That is the rarest result: full points.'
              : ` Each one costs ${10} points.`}
          </p>
        </div>
      ) : (
        <div className="rarity-meter rarity-meter-bad">
          <CrowdDots matches={0} valid={false} size={12} total={crowdTotal} />
          <p>Invalid answers earn 0 points. The next question is a fresh chance.</p>
        </div>
      )}

      <div className="crowd-board">
        <h3>The crowd's answers</h3>
        <p className="crowd-board-note">
          {PERSONAS.length} simulated AI characters, grouped by meaning. Not real players.
        </p>
        <ul className="clusters">
          {display.clusters.map((cluster) => (
            <li key={cluster.group} className={`cluster ${cluster.isPlayerGroup ? 'is-yours' : ''}`}>
              <span className="cluster-count" aria-label={`${cluster.answers.length} said`}>
                ×{cluster.answers.length}
              </span>
              <span className="cluster-answers">{cluster.answers.join(' · ')}</span>
              {cluster.isPlayerGroup ? <span className="cluster-tag">your group</span> : null}
            </li>
          ))}
          {display.invalidAnswers.length > 0 ? (
            <li className="cluster cluster-invalid">
              <span className="cluster-count" aria-label={`${display.invalidAnswers.length} not valid`}>
                ✕{display.invalidAnswers.length}
              </span>
              <span className="cluster-answers">{display.invalidAnswers.join(' · ')}</span>
              <span className="cluster-tag">not valid</span>
            </li>
          ) : null}
        </ul>
      </div>

      <div className="reveal-actions">
        <p className="reveal-you">
          <span className="muted">You said</span> <strong>“{record.answer}”</strong>
        </p>
        <button type="button" className="btn btn-primary btn-big" onClick={onNext}>
          {isLast ? 'See my result' : 'Next question'}
          <span aria-hidden="true"> →</span>
        </button>
      </div>
    </div>
  );
}
