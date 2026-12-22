import { formatDayMonth } from '../lib/date';
import { BirdMark } from './Brand';

interface HeaderProps {
  dateKey: string;
  streak: number;
  pulse: boolean;
  onHome: () => void;
  /** Changes when the <polli-connect> element must be remounted with fresh state. */
  connectKey: number;
}

/**
 * The page header. It holds the one and only <polli-connect> element, so the
 * Connect button stays mounted on every view.
 */
export function Header({ dateKey, streak, pulse, onHome, connectKey }: HeaderProps) {
  return (
    <header className="site-header">
      <a
        className="brand"
        href="./"
        onClick={(event) => {
          event.preventDefault();
          onHome();
        }}
      >
        <BirdMark size={40} />
        <span className="brand-text">
          <span className="brand-name">Rarebird</span>
          <span className="brand-tag">the rare answer wins</span>
        </span>
      </a>

      <div className="header-tools">
        <span className="pill pill-date" title="Today's puzzle date (UTC)">
          {formatDayMonth(dateKey)}
        </span>
        {streak > 0 ? (
          <span className="pill pill-streak" title={`${streak}-day streak`}>
            <svg width="12" height="14" viewBox="0 0 12 14" aria-hidden="true" focusable="false">
              <path d="M6 0c.5 2.6 3.4 4.2 4.6 6.8C12 9.6 10 13 6.6 14 3 14.7 0 12.4 0 9.2c0-2 1-3.4 2.2-4.6.2 1.4.9 2.4 2 2.9C4.4 4.8 5 2.2 6 0Z" fill="#cf4520" />
              <path d="M6 8.3c1 1 1.6 1.8 1.6 2.8 0 1-.8 1.9-1.9 1.9s-1.9-.8-1.9-1.8c0-1 .8-2 2.2-2.9Z" fill="#fbf7ee" />
            </svg>
            {streak}
            <span className="sr-only"> day streak</span>
          </span>
        ) : null}
        <div className={`connect-slot ${pulse ? 'is-pulsing' : ''}`} id="connect-slot">
          <polli-connect key={connectKey} budget="5" expiry="7" models="text"></polli-connect>
        </div>
      </div>
    </header>
  );
}
