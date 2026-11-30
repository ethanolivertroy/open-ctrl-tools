import { useState, useEffect } from 'react';
import { applyTheme, type Theme } from '@/lib/theme';
import { getDb } from '@/lib/db';
import {
  mergeProviderConfigsForRestore,
  sanitizeProviderConfigForBackup,
} from '@/lib/storage-backup';

interface TableInfo {
  name: string;
  label: string;
  count: number;
}

interface PreferencesExport {
  version: 2;
  exportedAt: string;
  data: Record<string, unknown[]>;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const TABLE_LABELS: Record<string, string> = {
  projects: 'Projects',
  assessments: 'Assessments',
  controlStatuses: 'Assessment Control Statuses',
  assessmentCryptoModules: 'Assessment Crypto Modules',
  agentConversations: 'Assessment AI Conversations',
  favorites: 'Favorites',
  controlNotes: 'Control Notes',
  recentlyViewed: 'Recently Viewed',
  savedViews: 'Saved Views',
  filterPresets: 'Filter Presets',
  settings: 'Settings',
  providerConfigs: 'AI Provider Settings',
  whiteboards: 'Whiteboards',
  whiteboardSnapshots: 'Whiteboard Data',
};

export function StorageSection() {
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [storageUsage, setStorageUsage] = useState<number>(0);
  const [storageQuota, setStorageQuota] = useState<number>(0);
  const [confirmClear, setConfirmClear] = useState(false);
  const [includeApiKey, setIncludeApiKey] = useState(false);

  const refresh = async () => {
    const db = await getDb();
    const tableNames = Object.keys(TABLE_LABELS);
    const infos: TableInfo[] = [];
    for (const name of tableNames) {
      try {
        const table = (db as unknown as Record<string, unknown>)[name] as { count: () => Promise<number> };
        if (table && typeof table.count === 'function') {
          const count = await table.count();
          infos.push({ name, label: TABLE_LABELS[name], count });
        }
      } catch {
        infos.push({ name, label: TABLE_LABELS[name], count: 0 });
      }
    }
    setTables(infos);

    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      setStorageUsage(est.usage ?? 0);
      setStorageQuota(est.quota ?? 0);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const totalRecords = tables.reduce((a, b) => a + b.count, 0);

  const handleExport = async () => {
    const db = await getDb();
    const data: Record<string, unknown[]> = {};
    const tableNames = Object.keys(TABLE_LABELS);
    for (const name of tableNames) {
      if (name === 'settings' && !includeApiKey) {
        try {
          const table = (db as unknown as Record<string, unknown>)[name] as { toArray: () => Promise<unknown[]> };
          const all = await table.toArray() as Array<{ key: string }>;
          data[name] = all.filter(setting => !setting.key.toLowerCase().includes('api-key'));
        } catch { /* skip */ }
        continue;
      }
      if (name === 'providerConfigs' && !includeApiKey) {
        try {
          const table = (db as unknown as Record<string, unknown>)[name] as { toArray: () => Promise<unknown[]> };
          const all = await table.toArray();
          data[name] = all.map(sanitizeProviderConfigForBackup);
        } catch { /* skip */ }
        continue;
      }
      try {
        const table = (db as unknown as Record<string, unknown>)[name] as { toArray: () => Promise<unknown[]> };
        if (table && typeof table.toArray === 'function') {
          data[name] = await table.toArray();
        }
      } catch { /* skip */ }
    }

    const exportData: PreferencesExport & { theme?: string | null } = {
      version: 2,
      exportedAt: new Date().toISOString(),
      data,
    };

    const theme = localStorage.getItem('theme');
    if (theme) {
      exportData.theme = theme;
    }

    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `selfgap-data-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;

      try {
        const text = await file.text();
        const parsed = JSON.parse(text);

        if (parsed.version === 2 && parsed.data && typeof parsed.data === 'object') {
          const db = await getDb();
          // v2 format: Dexie tables
          for (const [tableName, records] of Object.entries(parsed.data)) {
            if (!TABLE_LABELS[tableName]) continue;
            const table = (db as unknown as Record<string, unknown>)[tableName] as {
              get?: (key: string) => Promise<unknown>;
              bulkPut: (items: unknown[]) => Promise<unknown>;
            };
            if (table && typeof table.bulkPut === 'function' && Array.isArray(records)) {
              const recordsToRestore = tableName === 'providerConfigs' && typeof table.get === 'function'
                ? await mergeProviderConfigsForRestore(records, providerId => table.get!(providerId))
                : records;
              await table.bulkPut(recordsToRestore);
            }
          }
        } else if (parsed.version === 1 && parsed.data) {
          // v1 format: localStorage keys — import into Dexie via migration-style logic
          alert('Legacy v1 export detected. Please use the migration feature instead.');
          return;
        } else {
          alert('Invalid preferences file format.');
          return;
        }

        // Apply imported theme if present in settings
        const settings = parsed.data?.settings as Array<{ key: string; value: string }> | undefined;
        const themeSetting = settings?.find((s: { key: string }) => s.key === 'theme');
        if (themeSetting) {
          localStorage.setItem('theme', themeSetting.value);
          applyTheme(themeSetting.value as Theme);
        }

        await refresh();
        window.location.reload();
      } catch {
        alert('Failed to import preferences. Check the file format.');
      }
    };
    input.click();
  };

  const handleClearAll = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }

    const db = await getDb();
    const database = db as unknown as { delete: () => Promise<void>; open: () => Promise<unknown> };
    await database.delete();
    await database.open();

    // Reapply default theme
    const defaultTheme: Theme = 'dracula';
    localStorage.setItem('theme', defaultTheme);
    applyTheme(defaultTheme);

    // Clear migration flag so re-migration doesn't happen from empty localStorage
    localStorage.removeItem('selfgap-dexie-migrated');

    // Remove old localStorage keys to prevent re-migration
    const keysToRemove = ['selfgap-favorites', 'selfgap-control-notes', 'selfgap-recently-viewed', 'selfgap-saved-views', 'selfgap-filter-presets', 'selfgap-api-key', 'selfgap-nav-scope', 'selfgap-ai-data-pref'];
    keysToRemove.forEach(k => localStorage.removeItem(k));

    setConfirmClear(false);
    await refresh();
    window.location.reload();
  };

  return (
    <section id="storage" className="space-y-4">
      <h2 className="text-xl font-semibold flex items-center gap-2">
        <span className="text-primary">{'>'}</span> Storage & Data
      </h2>
      <p className="text-sm text-muted-foreground">
        All data is stored locally in your browser using IndexedDB. Export to back up, import to restore.
      </p>

      {/* Record counts table */}
      <div className="rounded-lg border border-border overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/30">
              <th className="text-left px-4 py-2 font-medium text-muted-foreground">Table</th>
              <th className="text-right px-4 py-2 font-medium text-muted-foreground">Records</th>
            </tr>
          </thead>
          <tbody>
            {tables.map(({ name, label, count }) => (
              <tr key={name} className="border-b border-border/50 last:border-0">
                <td className="px-4 py-2">{label}</td>
                <td className="px-4 py-2 text-right font-mono text-muted-foreground">
                  {count}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-border bg-muted/30">
              <td className="px-4 py-2 font-medium">Total</td>
              <td className="px-4 py-2 text-right font-mono font-medium">{totalRecords}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Usage bar */}
      {storageQuota > 0 && (
        <div className="space-y-1">
          <div className="h-2 rounded-full bg-muted overflow-hidden">
            <div
              className="h-full bg-primary rounded-full transition-all"
              style={{ width: `${Math.min((storageUsage / storageQuota) * 100, 100)}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground text-right">
            {formatBytes(storageUsage)} of {formatBytes(storageQuota)} IndexedDB quota
          </p>
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={handleExport}
          className="px-4 py-2 text-sm rounded-md border border-border hover:bg-muted transition-colors"
        >
          Export All Data
        </button>
        <button
          type="button"
          onClick={handleImport}
          className="px-4 py-2 text-sm rounded-md border border-border hover:bg-muted transition-colors"
        >
          Import JSON
        </button>
        <button
          type="button"
          onClick={handleClearAll}
          className={`px-4 py-2 text-sm rounded-md transition-colors ${
            confirmClear
              ? 'bg-destructive text-destructive-foreground'
              : 'text-destructive border border-destructive/30 hover:bg-destructive/10'
          }`}
        >
          {confirmClear ? 'Confirm Clear All' : 'Clear All Data'}
        </button>
      </div>

      {/* Export options */}
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <input
          type="checkbox"
          checked={includeApiKey}
          onChange={e => setIncludeApiKey(e.target.checked)}
          className="accent-[var(--color-primary)]"
        />
        Include API/provider keys in export
        <span className="text-yellow-500">(sensitive)</span>
      </label>
    </section>
  );
}
