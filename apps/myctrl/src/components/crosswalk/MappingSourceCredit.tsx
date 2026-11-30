import type { MappingSource } from '@/lib/compliance-explorer/mapping-sources';

export function MappingSourceCredit({
  source,
  derived,
}: {
  source: MappingSource;
  derived?: boolean;
}) {
  return (
    <p className="text-xs text-muted-foreground">
      {derived ? 'Indirect mapping · ' : 'Source · '}
      {source.url ? (
        <a href={source.url} className="underline underline-offset-2 hover:text-foreground">
          {source.name}
        </a>
      ) : (
        source.name
      )}
    </p>
  );
}
