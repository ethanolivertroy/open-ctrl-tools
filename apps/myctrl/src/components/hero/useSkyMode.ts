import { useSyncExternalStore } from 'react';
import { getSkyMode, subscribeSkyMode, type SkyMode } from '@/lib/cosmos/sky-mode';

const getServerSnapshot = () => null;

/** The visitor's sky preference, kept in sync across islands and tabs. */
export function useSkyMode(): SkyMode | null {
  return useSyncExternalStore<SkyMode | null>(subscribeSkyMode, getSkyMode, getServerSnapshot);
}
