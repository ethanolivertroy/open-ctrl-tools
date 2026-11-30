import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { hasMyCtrlDatabase } from '@/lib/storage/local-cache';

/**
 * /assess used to be a full workbench that saved assessments in IndexedDB.
 * The demo that replaced it never reads or writes them, so this surfaces any
 * that are still in the browser and exports them in the backup format selfgap
 * imports. Renders nothing for visitors who never used the workbench.
 */
export function LegacyAssessmentExport() {
  const [count, setCount] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    hasMyCtrlDatabase()
      .then(async (exists) => {
        if (!exists || cancelled) return 0;
        const [{ getDb }, { countStoredAssessments }] = await Promise.all([
          import('@/lib/db'),
          import('@/lib/storage/backup'),
        ]);
        if (cancelled) return 0;
        return countStoredAssessments(await getDb());
      })
      .then((stored) => {
        if (!cancelled && stored > 0) setCount(stored);
      })
      .catch(() => {
        // No IndexedDB (private mode, blocked storage): nothing to export.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (count === 0) return null;

  async function handleExport() {
    try {
      const [{ getDb }, { exportAssessmentBackup }] = await Promise.all([
        import('@/lib/db'),
        import('@/lib/storage/backup'),
      ]);
      const backup = await exportAssessmentBackup(await getDb());
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `myctrl-assessments-${backup.exportedAt.slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setMessage('Downloaded. In selfgap, open Preferences → Storage and choose Import JSON.');
    } catch {
      setMessage('Export failed. Try Preferences → Storage → Export instead.');
    }
  }

  return (
    <div className="mt-4 pt-4 border-t border-border/60 space-y-2">
      <p className="text-sm text-foreground">
        <span className="font-semibold">{count}</span>{' '}
        {count === 1 ? 'assessment' : 'assessments'} from the earlier workbench{' '}
        {count === 1 ? 'is' : 'are'} still saved in this browser.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" size="sm" className="pointer-coarse:min-h-11" onClick={handleExport}>
          Export for selfgap
        </Button>
        {message && (
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {message}
          </span>
        )}
      </div>
    </div>
  );
}
