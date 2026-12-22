import { useEffect, useRef, useState } from 'react';
import { downloadResultCard } from '../lib/card';
import type { DayResult } from '../lib/history';
import { buildShareText } from '../lib/share';

interface ShareBarProps {
  result: DayResult;
}

/** Copy the text result, download the PNG card, or use the native share sheet. */
export function ShareBar({ result }: ShareBarProps) {
  const [copied, setCopied] = useState(false);
  const [cardBusy, setCardBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  const shareText = buildShareText(result);

  const copy = async () => {
    setMessage(null);
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const area = document.createElement('textarea');
        area.value = shareText;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        ok = document.execCommand('copy');
        area.remove();
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 2200);
    } else {
      setMessage('Copy failed. Select the text below and copy it by hand.');
    }
  };

  const download = async () => {
    setMessage(null);
    setCardBusy(true);
    try {
      await downloadResultCard(result);
    } catch {
      setMessage('Could not make the card image in this browser.');
    } finally {
      setCardBusy(false);
    }
  };

  const nativeShare = async () => {
    setMessage(null);
    try {
      await navigator.share({ title: `Rarebird · ${result.date}`, text: shareText });
    } catch {
      // The user closed the share sheet. Nothing to do.
    }
  };

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div className="share-bar">
      <div className="share-actions">
        <button type="button" className="btn btn-primary" onClick={copy}>
          {copied ? 'Copied!' : 'Copy result'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={download} disabled={cardBusy}>
          {cardBusy ? 'Making card…' : 'Download card'}
        </button>
        {canNativeShare ? (
          <button type="button" className="btn btn-ghost" onClick={nativeShare}>
            Share…
          </button>
        ) : null}
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {copied ? 'Result copied to the clipboard.' : ''}
      </p>
      {message ? (
        <div className="share-fallback">
          <p role="alert">{message}</p>
          <textarea readOnly value={shareText} rows={9} aria-label="Shareable result text" />
        </div>
      ) : null}
    </div>
  );
}
