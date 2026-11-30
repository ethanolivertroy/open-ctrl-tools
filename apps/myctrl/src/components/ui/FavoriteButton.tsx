import { useState, useEffect, useCallback, useRef } from 'react';
import { isFavorite, toggleFavorite } from '@/lib/storage/favorites-store';

const FAVORITES_CHANGED_EVENT = 'myctrl:favorites-changed';
const handledKeyboardToggleEvents = new WeakSet<Event>();

interface FavoriteButtonProps {
  frameworkId: string;
  className?: string;
  /** Show only on parent hover (requires parent to have 'group' class) */
  showOnHover?: boolean;
}

export function FavoriteButton({ frameworkId, className = '', showOnHover = false }: FavoriteButtonProps) {
  const [favorited, setFavorited] = useState(false);
  const togglingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    isFavorite(frameworkId)
      .then((state) => {
        if (!cancelled) setFavorited(state);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [frameworkId]);

  const performToggle = useCallback(async () => {
    if (togglingRef.current) return;
    togglingRef.current = true;
    try {
      const newState = await toggleFavorite(frameworkId);
      if (mountedRef.current) {
        setFavorited(newState);
      }
      document.dispatchEvent(
        new CustomEvent(FAVORITES_CHANGED_EVENT, {
          detail: { frameworkId, favorited: newState },
        }),
      );
    } catch {
      // Preserve existing state on storage error
    } finally {
      togglingRef.current = false;
    }
  }, [frameworkId]);

  // Sync across multiple FavoriteButton instances for the same framework
  useEffect(() => {
    const handleFavoritesChanged = (
      e: CustomEvent<{ frameworkId: string; favorited: boolean }>,
    ) => {
      if (e.detail.frameworkId === frameworkId) {
        setFavorited(e.detail.favorited);
      }
    };
    document.addEventListener(FAVORITES_CHANGED_EVENT, handleFavoritesChanged as EventListener);
    return () => {
      document.removeEventListener(
        FAVORITES_CHANGED_EVENT,
        handleFavoritesChanged as EventListener,
      );
    };
  }, [frameworkId]);

  // Handle keyboard shortcut (F key) — claim the event so duplicate mounted buttons don't double-toggle
  const handleKeyboardToggle = useCallback(
    (e: CustomEvent<{ frameworkId: string }>) => {
      if (e.detail.frameworkId !== frameworkId) return;
      if (handledKeyboardToggleEvents.has(e)) return;
      handledKeyboardToggleEvents.add(e);
      void performToggle();
    },
    [frameworkId, performToggle]
  );

  useEffect(() => {
    document.addEventListener('toggle-favorite', handleKeyboardToggle as EventListener);
    return () => {
      document.removeEventListener('toggle-favorite', handleKeyboardToggle as EventListener);
    };
  }, [handleKeyboardToggle]);

  const handleToggle = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    void performToggle();
  };

  const visibilityClass = showOnHover
    ? favorited
      ? 'opacity-100'
      : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
    : '';

  return (
    <button
      type="button"
      onClick={handleToggle}
      className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center p-1.5 rounded-md hover:bg-muted transition-[transform,background-color,opacity] duration-[160ms] ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-95 cursor-pointer ${visibilityClass} ${className}`}
      title={favorited ? 'Remove from favorites' : 'Add to favorites'}
      aria-label={favorited ? 'Remove from favorites' : 'Add to favorites'}
    >
      <svg
        aria-hidden="true"
        className={`w-5 h-5 transition-colors ${
          favorited
            ? 'text-yellow-500 fill-yellow-500'
            : 'text-muted-foreground hover:text-foreground'
        }`}
        fill={favorited ? 'currentColor' : 'none'}
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"
        />
      </svg>
    </button>
  );
}
