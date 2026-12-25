import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Header } from './components/Header';
import { Game } from './components/Game';
import { Home } from './components/Home';
import { Result } from './components/Result';
import {
  DEFAULT_MODEL,
  FALLBACK_MODELS,
  fetchTextModels,
  type TextModel,
} from './lib/api';
import {
  computeStreak,
  bestStreak,
  buildDayResult,
  loadStore,
  progressFor,
  recentDays,
  saveStore,
  type AnswerRecord,
  type DayResult,
  type Progress,
  type Store,
  type UsageTotals,
} from './lib/history';
import { formatCountdown, msUntilNextUtcMidnight, utcDateKey } from './lib/date';
import { QUESTIONS_PER_DAY, pickDailyQuestions } from './lib/questions';
import { CONNECT_RETURNED_NOTE, authReturnNote } from './lib/connect';

type View = 'home' | 'play' | 'result';

interface PolliConnectElement extends HTMLElement {
  apiKey?: string | null;
}

export default function App() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const dateKey = utcDateKey(now);
  const questions = useMemo(() => pickDailyQuestions(dateKey), [dateKey]);
  const countdown = formatCountdown(msUntilNextUtcMidnight(now));

  const [store, setStore] = useState<Store>(() => loadStore());
  const storeRef = useRef(store);
  storeRef.current = store;

  const [initialView] = useState<View>(() => {
    const loaded = loadStore();
    const today = utcDateKey();
    if (loaded.history[today]) return 'home';
    if (progressFor(loaded, today)) return 'play';
    return 'home';
  });
  const [view, setView] = useState<View>(initialView);

  const [apiKey, setApiKey] = useState<string | null>(null);
  const [pulse, setPulse] = useState(false);
  // Remount counter for <polli-connect>. A new value gives the widget fresh state.
  const [connectMount, setConnectMount] = useState(0);
  // Short status shown when sign-in was cancelled or left unfinished.
  const [connectNote, setConnectNote] = useState<string | null>(() => authReturnNote(window.location.search));

  const [models, setModels] = useState<TextModel[]>([]);
  const [modelsLoading, setModelsLoading] = useState(true);

  // Load the public Pollinations model list once. Only non-paid models are
  // shown by default; the list is also used for the cost estimate.
  useEffect(() => {
    const controller = new AbortController();
    fetchTextModels(fetch, controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) setModels(list);
      })
      .catch(() => {
        if (!controller.signal.aborted) setModels([...FALLBACK_MODELS]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setModelsLoading(false);
      });
    return () => controller.abort();
  }, []);

  // Read the user's key from the drop-in <polli-connect> element.
  // The element keeps the key in sessionStorage and exposes it as `apiKey`.
  // Re-runs when the element is remounted (see the pageshow effect below).
  useEffect(() => {
    let disposed = false;
    let removeListener: (() => void) | null = null;
    let interval = 0;

    const attach = () => {
      if (disposed) return true;
      const el = document.querySelector('polli-connect') as PolliConnectElement | null;
      if (!el) return false;
      const sync = () => {
        const next = el.apiKey ?? null;
        setApiKey(next);
        if (next) setConnectNote(null);
      };
      el.addEventListener('change', sync);
      removeListener = () => el.removeEventListener('change', sync);
      sync();
      // The element hydrates its key after the script upgrades it. Poll briefly
      // so a key restored from sessionStorage shows up without a change event.
      let tries = 0;
      interval = window.setInterval(() => {
        sync();
        tries += 1;
        if (customElements.get('polli-connect') || tries > 100) window.clearInterval(interval);
      }, 100);
      return true;
    };

    if (!attach()) {
      let attempts = 0;
      const wait = window.setInterval(() => {
        attempts += 1;
        if (attach() || attempts > 100) window.clearInterval(wait);
      }, 100);
      return () => {
        disposed = true;
        window.clearInterval(wait);
        window.clearInterval(interval);
        removeListener?.();
      };
    }
    return () => {
      disposed = true;
      window.clearInterval(interval);
      removeListener?.();
    };
  }, [connectMount]);

  // The widget remembers that an authorization redirect has started, and clears
  // that flag only when starting fails. If the player goes to the Pollinations
  // sign-in page and presses Back, the browser can restore this page from the
  // back-forward cache. The flag is then still set and the Connect button does
  // nothing. Remounting the element restores a working button without a reload.
  // The key is always stored in sessionStorage by the widget, so a remount keeps
  // a connected player connected.
  const signInStartedRef = useRef(false);
  useEffect(() => {
    const onConnectClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (target && typeof target.closest === 'function' && target.closest('.connect-slot')) signInStartedRef.current = true;
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      const el = document.querySelector('polli-connect') as PolliConnectElement | null;
      const wasConnected = Boolean(el?.apiKey);
      setConnectMount((count) => count + 1);
      // Only mention sign-in when the player really clicked Connect before leaving.
      if (!wasConnected && signInStartedRef.current) setConnectNote(CONNECT_RETURNED_NOTE);
      signInStartedRef.current = false;
    };
    document.addEventListener('click', onConnectClick, true);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('click', onConnectClick, true);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  const updateStore = useCallback((updater: (prev: Store) => Store) => {
    setStore((prev) => {
      const next = updater(prev);
      saveStore(next);
      return next;
    });
  }, []);

  const completedToday: DayResult | null = store.history[dateKey] ?? null;
  const inProgress: Progress | null = completedToday ? null : progressFor(store, dateKey);
  const streak = computeStreak(store.history, dateKey);
  const best = bestStreak(store.history);
  const recent = recentDays(store.history, dateKey, 7);
  const model = store.model && store.model.trim() ? store.model.trim() : DEFAULT_MODEL;

  const scrollTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });

  const promptConnect = useCallback(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setPulse(true);
    const connectRoot = document.querySelector('polli-connect');
    const button = connectRoot?.querySelector<HTMLElement>('button, a');
    if (button) button.focus({ preventScroll: true });
    window.setTimeout(() => setPulse(false), 2600);
  }, []);

  const startPlay = () => {
    if (!apiKey) {
      promptConnect();
      return;
    }
    if (completedToday) {
      setView('result');
      scrollTop();
      return;
    }
    if (!inProgress) {
      updateStore((prev) => ({
        ...prev,
        progress: {
          date: dateKey,
          index: 0,
          records: [],
          model,
          usage: { promptTokens: 0, completionTokens: 0, calls: 0 },
        },
      }));
    }
    setView('play');
    scrollTop();
  };

  const handleProgress = useCallback(
    (progress: Progress) => {
      updateStore((prev) => {
        if (progress.records.length < QUESTIONS_PER_DAY) return { ...prev, progress };
        // The last answer finishes the day: save it now, so a reload before "next" keeps it.
        const result = buildDayResult(progress.date, progress.records, progress.model, Date.now(), progress.usage);
        return { ...prev, history: { ...prev.history, [result.date]: result }, progress };
      });
    },
    [updateStore],
  );

  const handleComplete = useCallback(
    (records: AnswerRecord[], usedModel: string, usage: UsageTotals) => {
      const result = buildDayResult(dateKey, records, usedModel, Date.now(), usage);
      updateStore((prev) => ({
        ...prev,
        history: { ...prev.history, [result.date]: result },
        progress: null,
      }));
      setView('result');
      scrollTop();
    },
    [dateKey, updateStore],
  );

  const goHome = useCallback(() => {
    setView('home');
    scrollTop();
  }, []);

  const setModel = (next: string) => updateStore((prev) => ({ ...prev, model: next }));
  const setIncludePaid = (include: boolean) => updateStore((prev) => ({ ...prev, includePaid: include }));

  const progressForGame = inProgress ?? store.progress;

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Header dateKey={dateKey} streak={streak} pulse={pulse} onHome={goHome} connectKey={connectMount} />
      {connectNote ? (
        <div className="connect-status-row">
          <p className="connect-status" role="status">
            {connectNote}
          </p>
        </div>
      ) : null}

      <div className="shell">
        {view === 'home' ? (
          <Home
            dateKey={dateKey}
            countdown={countdown}
            apiKey={apiKey}
            completed={completedToday}
            inProgress={inProgress}
            streak={streak}
            best={best}
            recent={recent}
            onPlay={startPlay}
            onViewResult={() => {
              setView('result');
              scrollTop();
            }}
            onPromptConnect={promptConnect}
            model={model}
            onModelChange={setModel}
            includePaid={store.includePaid}
            onIncludePaidChange={setIncludePaid}
            models={models}
            modelsLoading={modelsLoading}
          />
        ) : null}

        {view === 'play' && apiKey ? (
          <Game
            key={`${dateKey}:${model}`}
            dateKey={dateKey}
            questions={questions}
            apiKey={apiKey}
            model={model}
            initial={progressForGame && progressForGame.date === dateKey ? progressForGame : null}
            onProgress={handleProgress}
            onComplete={handleComplete}
            onExit={goHome}
            onNeedConnect={promptConnect}
          />
        ) : null}

        {view === 'play' && !apiKey ? (
          <main id="main" className="play">
            <section className="card gate-card" aria-labelledby="gate-title">
              <p className="eyebrow eyebrow-ink">One step before you play</p>
              <h1 id="gate-title" className="gate-title">
                Connect Pollinations to play.
              </h1>
              <p>
                Rarebird has no server and no API key of its own. You sign in with Pollinations, and the AI calls
                are paid from <strong>your own Pollinations balance or quest credit</strong>.
              </p>
              {progressForGame && progressForGame.date === dateKey && progressForGame.records.length > 0 ? (
                <p className="gate-progress">
                  You already answered <strong>{progressForGame.records.length}</strong> of 4 questions today. Your
                  progress is saved and will continue after you connect.
                </p>
              ) : null}
              <button type="button" className="btn btn-primary btn-big" onClick={promptConnect}>
                Show me the Connect button
              </button>
              <p className="fineprint">
                The Connect button is in the top-right corner. Your key stays in this browser tab and is sent only
                to gen.pollinations.ai.
              </p>
            </section>
          </main>
        ) : null}

        {view === 'result' && completedToday ? (
          <Result
            result={completedToday}
            countdown={countdown}
            streak={streak}
            best={best}
            recent={recent}
            models={models}
            onHome={goHome}
          />
        ) : null}
      </div>

      <footer className="site-footer">
        <div className="footer-inner">
          <div className="footer-brand">
            <a href="https://pollinations.ai/?ref=badge" target="_blank" rel="noreferrer">
              <img
                src="https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg"
                alt="Made with pollinations.ai"
                height={40}
              />
            </a>
            <p className="fineprint">
              Rarebird is a browser-only game. Pollinations is its only backend; sign-in and billing go through
              your own Pollinations account.
            </p>
          </div>
          <nav className="footer-links" aria-label="Footer">
            <a href="https://github.com/Dolfijn004/rarebird" target="_blank" rel="noreferrer">
              Source on GitHub
            </a>
            <a href="https://gen.pollinations.ai/docs" target="_blank" rel="noreferrer">
              Pollinations API docs
            </a>
            <a href="https://enter.pollinations.ai/keys" target="_blank" rel="noreferrer">
              Your Pollinations balance
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
