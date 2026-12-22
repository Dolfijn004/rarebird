import { CROWD_SIZE } from '../lib/crowd';
import type { DayResult } from '../lib/history';
import { CrowdDots } from './Brand';

interface BreakdownProps {
  result: DayResult;
  headingLevel?: 'h2' | 'h3';
}

/** Per-question summary of a finished day. */
export function Breakdown({ result, headingLevel = 'h3' }: BreakdownProps) {
  const Heading = headingLevel;
  return (
    <ol className="breakdown">
      {result.records.map((record, index) => (
        <li key={record.qid} className={`break-row ${record.valid ? '' : 'is-invalid'}`}>
          <div className="break-head">
            <span className="break-num">Q{index + 1}</span>
            <span className="chip chip-cat">{record.category}</span>
            <span className="break-score">
              <span className="sr-only">Score: </span>+{record.score}
            </span>
          </div>
          <Heading className="break-question">{record.question}</Heading>
          <p className="break-answer">
            <span className="muted">You said</span> <strong>“{record.answer}”</strong>{' '}
            {record.valid ? (
              <span className="verdict verdict-ok">valid</span>
            ) : (
              <span className="verdict verdict-bad">off the list</span>
            )}
          </p>
          <div className="break-foot">
            <CrowdDots matches={record.matches} valid={record.valid} />
            <p className="break-note">
              {record.valid
                ? record.matches === 0
                  ? `Nobody in the crowd said the same. Full 100 points.`
                  : `${record.matches} of ${CROWD_SIZE} crowd members said the same (${record.score} points).`
                : record.reason || 'This answer did not fit the question today.'}
            </p>
          </div>
          {record.valid && record.reason ? <p className="break-reason">{record.reason}</p> : null}
        </li>
      ))}
    </ol>
  );
}
