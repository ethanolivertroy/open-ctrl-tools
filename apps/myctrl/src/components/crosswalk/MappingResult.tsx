import { useEffect, useState, lazy, Suspense } from 'react';
import {
  answerMappingQuestion,
  frameworkName,
  loadMappingCatalog,
  mappingSummary,
  type MappingAnswer,
  type MappingControl,
  type MappingRef,
} from '@/lib/compliance-explorer/mapping-query';
import { MappingSourceCredit } from './MappingSourceCredit';

const MappingPair = lazy(() =>
  import('./MappingBrowser').then((m) => ({ default: m.MappingPair })),
);

export interface MappingRequest {
  question: string;
  hints?: MappingRef[];
  answer?: MappingAnswer;
}

function ControlLink({ control }: { control: MappingControl }) {
  return (
    <a href={control.href} className="font-mono text-primary hover:underline">
      {control.controlId}
    </a>
  );
}

export function MappingResult({ request }: { request: MappingRequest }) {
  const [answer, setAnswer] = useState<MappingAnswer | undefined>(request.answer);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (request.answer) {
      setAnswer(request.answer);
      return;
    }
    let active = true;
    setFailed(false);
    setAnswer(undefined);
    loadMappingCatalog()
      .then((catalog) => {
        if (active) setAnswer(answerMappingQuestion(request.question, catalog, request.hints));
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [request, attempt]);
  if (failed)
    return (
      <p role="alert">
        Couldn’t load crosswalk data.{' '}
        <button
          type="button"
          className="text-primary underline"
          onClick={() => setAttempt((n) => n + 1)}
        >
          Retry
        </button>
      </p>
    );
  if (!answer)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Looking up mappings…
      </p>
    );
  if (answer.kind === 'frameworks')
    return (
      <Suspense fallback={<p role="status">Loading mappings…</p>}>
        <MappingPair from={answer.from} to={answer.to} />
      </Suspense>
    );
  return (
    <section
      aria-label="Mapping answer"
      aria-live="polite"
      className="space-y-3 rounded-xl border bg-card p-4 text-sm sm:p-5"
    >
      {answer.kind === 'notice' ? (
        <p>{answer.message}</p>
      ) : answer.kind === 'pair' ? (
        <>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              {frameworkName(answer.left.frameworkId)} <ControlLink control={answer.left} />
            </span>
            <span aria-hidden="true">↔</span>
            <span>
              {frameworkName(answer.right.frameworkId)} <ControlLink control={answer.right} />
            </span>
          </div>
          <h2 className="text-base font-semibold">{mappingSummary(answer)}</h2>
          {answer.source && (
            <MappingSourceCredit
              source={answer.source}
              derived={answer.relationship === 'derived'}
            />
          )}
        </>
      ) : (
        <>
          <h2 className="text-base font-semibold">
            Mappings for {frameworkName(answer.control.frameworkId)}{' '}
            <ControlLink control={answer.control} />
          </h2>
          {!answer.groups.length && <p>{mappingSummary(answer)}</p>}
          {answer.groups.map((group) => (
            <div key={group.frameworkId} className="space-y-2 border-t border-border/60 pt-3">
              <h3 className="font-medium">{frameworkName(group.frameworkId)}</h3>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {group.controls.map((c) => (
                  <ControlLink key={c.controlId} control={c} />
                ))}
              </div>
              <MappingSourceCredit source={group.source} derived={group.derived} />
            </div>
          ))}
        </>
      )}
    </section>
  );
}
