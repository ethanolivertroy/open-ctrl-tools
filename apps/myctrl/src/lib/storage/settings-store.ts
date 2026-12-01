import { getDb } from '../db';
import type { MyCtrlDB } from '../db-runtime';
import {
  hasMyCtrlDatabase,
  readCachedNavScope,
  readCachedParamOverride,
  writeCachedNavScope,
  writeCachedParamOverride,
} from './local-cache';

export type NavigationScope = 'all' | 'family';

const DEFAULT_NAVIGATION_SCOPE: NavigationScope = 'all';

async function openDb(): Promise<MyCtrlDB> {
  return getDb();
}

export async function getParameterOverrideEnabled(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const cached = readCachedParamOverride();
  if (cached !== null) return cached;
  if (!(await hasMyCtrlDatabase())) {
    writeCachedParamOverride(false);
    return false;
  }
  try {
    const db = await openDb();
    const enabled = (await db.settings.get('param-override-enabled'))?.value === 'true';
    writeCachedParamOverride(enabled);
    return enabled;
  } catch {
    return false;
  }
}

export async function setParameterOverrideEnabled(enabled: boolean): Promise<void> {
  if (typeof window === 'undefined') return;
  writeCachedParamOverride(enabled);
  const db = await openDb();
  await db.settings.put({ key: 'param-override-enabled', value: enabled ? 'true' : 'false' });
}

export async function getNavigationScope(): Promise<NavigationScope> {
  if (typeof window === 'undefined') return DEFAULT_NAVIGATION_SCOPE;
  const cached = readCachedNavScope();
  if (cached !== null) return cached;
  if (!(await hasMyCtrlDatabase())) {
    writeCachedNavScope(DEFAULT_NAVIGATION_SCOPE);
    return DEFAULT_NAVIGATION_SCOPE;
  }
  try {
    const db = await openDb();
    const scope: NavigationScope =
      (await db.settings.get('nav-scope'))?.value === 'family' ? 'family' : DEFAULT_NAVIGATION_SCOPE;
    writeCachedNavScope(scope);
    return scope;
  } catch {
    return DEFAULT_NAVIGATION_SCOPE;
  }
}

export async function setNavigationScope(scope: NavigationScope): Promise<void> {
  if (typeof window === 'undefined') return;
  writeCachedNavScope(scope);
  const db = await openDb();
  await db.settings.put({ key: 'nav-scope', value: scope });
}
