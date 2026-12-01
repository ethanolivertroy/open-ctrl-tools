import { applyTheme, normalizeTheme, type Theme } from '@/lib/theme';
import { frameworkLabel } from '@/lib/framework-label';
import { hasMyCtrlDatabase, readCachedFavorites } from '@/lib/storage/local-cache';

declare global {
  interface Window {
    __myctrlHeaderBootstrap?: boolean;
  }
}

export function registerHeaderBootstrap() {
  if (typeof window === 'undefined' || window.__myctrlHeaderBootstrap) return;
  window.__myctrlHeaderBootstrap = true;

  // --- Theme dropdown ---
  const themeWrap = document.getElementById('myctrl-theme-dropdown');
  const themeTrigger = document.getElementById('myctrl-theme-trigger') as HTMLButtonElement | null;
  const themeMenu = document.getElementById('myctrl-theme-menu');
  const themeButtons = themeMenu
    ? Array.from(themeMenu.querySelectorAll<HTMLButtonElement>('[data-theme-option]'))
    : [];

  function syncThemeMenuUI() {
    const active = normalizeTheme(document.documentElement.getAttribute('data-theme'));
    for (const btn of themeButtons) {
      const isActive = btn.dataset.themeOption === active;
      btn.setAttribute('aria-checked', String(isActive));
      btn.classList.toggle('bg-muted/60', isActive);
      btn.classList.toggle('font-medium', isActive);
      btn.classList.toggle('text-foreground', isActive);
      btn.classList.toggle('text-muted-foreground', !isActive);
      const check = btn.querySelector('[data-theme-check]');
      if (check) check.classList.toggle('hidden', !isActive);
    }
  }

  let themeOpen = false;
  function setThemeOpen(next: boolean) {
    if (!themeMenu || !themeTrigger || themeOpen === next) return;
    themeOpen = next;
    themeMenu.hidden = !next;
    themeTrigger.setAttribute('aria-expanded', String(next));
    if (next) {
      syncThemeMenuUI();
      const activeBtn =
        themeButtons.find((b) => b.getAttribute('aria-checked') === 'true') ?? themeButtons[0];
      activeBtn?.focus();
    }
  }

  if (themeTrigger && themeMenu) {
    syncThemeMenuUI();
    new MutationObserver(syncThemeMenuUI).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    themeTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      setThemeOpen(!themeOpen);
    });

    for (const btn of themeButtons) {
      btn.addEventListener('click', () => {
        const next = normalizeTheme(btn.dataset.themeOption) as Theme;
        try {
          localStorage.setItem('theme', next);
        } catch {
          // Ignore storage errors
        }
        applyTheme(next);
        setThemeOpen(false);
        themeTrigger.focus();
      });
    }

    themeMenu.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setThemeOpen(false);
        themeTrigger.focus();
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        const idx = themeButtons.indexOf(document.activeElement as HTMLButtonElement);
        let nextIdx = 0;
        if (e.key === 'ArrowDown') nextIdx = (idx + 1) % themeButtons.length;
        else if (e.key === 'ArrowUp') nextIdx = (idx - 1 + themeButtons.length) % themeButtons.length;
        else if (e.key === 'End') nextIdx = themeButtons.length - 1;
        themeButtons[nextIdx]?.focus();
      }
    });

    document.addEventListener('click', (e) => {
      if (themeOpen && themeWrap && !themeWrap.contains(e.target as Node)) {
        setThemeOpen(false);
      }
    });
  }

  // --- Mobile navigation drawer ---
  const menuTrigger = document.getElementById('myctrl-mobile-menu-trigger') as HTMLButtonElement | null;
  const drawer = document.getElementById('myctrl-mobile-nav-drawer');
  const backdrop = drawer?.querySelector<HTMLElement>('[data-mobile-nav-backdrop]');
  const panel = drawer?.querySelector<HTMLElement>('[data-mobile-nav-panel]');
  const closeBtn = drawer?.querySelector<HTMLButtonElement>('[data-mobile-nav-close]');
  const searchBtn = drawer?.querySelector<HTMLButtonElement>('[data-mobile-nav-search]');
  const favSection = document.getElementById('myctrl-mobile-nav-favorites');
  const favList = document.getElementById('myctrl-mobile-nav-favorites-list');

  let drawerOpen = false;
  let closeTimer: number | undefined;

  function renderFavorites(ids: string[]) {
    if (!favSection || !favList) return;
    if (ids.length === 0) {
      favSection.hidden = true;
      favList.replaceChildren();
      return;
    }
    const frag = document.createDocumentFragment();
    for (const id of ids.slice(0, 6)) {
      const a = document.createElement('a');
      a.href = `/frameworks/${id}`;
      a.className =
        'px-2.5 py-1 text-xs rounded-md border border-border/60 text-muted-foreground hover:text-foreground transition-colors';
      a.textContent = frameworkLabel(id);
      a.addEventListener('click', () => closeDrawer(false));
      frag.appendChild(a);
    }
    favList.replaceChildren(frag);
    favSection.hidden = false;
  }

  async function refreshDrawerFavorites() {
    const cached = readCachedFavorites();
    if (cached !== null) {
      renderFavorites(cached);
      return;
    }
    if (!(await hasMyCtrlDatabase())) {
      renderFavorites([]);
      return;
    }
    try {
      const { getFavorites } = await import('@/lib/storage/favorites-store');
      const list = await getFavorites();
      if (drawerOpen) renderFavorites(list);
    } catch {
      // Ignore storage errors
    }
  }

  const FOCUSABLE_SELECTOR =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  let inertElements: HTMLElement[] = [];

  function setBackgroundInert(makeInert: boolean) {
    if (!drawer) return;
    if (makeInert) {
      inertElements = [];
      const parent = drawer.parentElement;
      if (!parent) return;
      for (const child of Array.from(parent.children)) {
        if (child === drawer || !(child instanceof HTMLElement) || child.inert) continue;
        child.inert = true;
        inertElements.push(child);
      }
      return;
    }
    for (const el of inertElements) {
      el.inert = false;
    }
    inertElements = [];
  }

  function getDrawerFocusables(): HTMLElement[] {
    if (!drawer) return [];
    return Array.from(drawer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      (el) => !el.closest('[hidden]') && el.tabIndex >= 0,
    );
  }

  function openDrawer() {
    if (!drawer || !menuTrigger || drawerOpen) return;
    window.clearTimeout(closeTimer);
    drawerOpen = true;
    drawer.hidden = false;
    menuTrigger.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
    setBackgroundInert(true);
    requestAnimationFrame(() => {
      backdrop?.classList.remove('opacity-0');
      panel?.classList.remove('-translate-x-full');
    });
    closeBtn?.focus();
    void refreshDrawerFavorites();
  }

  function closeDrawer(restoreFocus = true) {
    if (!drawer || !menuTrigger || !drawerOpen) return;
    drawerOpen = false;
    menuTrigger.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
    setBackgroundInert(false);
    backdrop?.classList.add('opacity-0');
    panel?.classList.add('-translate-x-full');
    closeTimer = window.setTimeout(() => {
      if (!drawerOpen && drawer) drawer.hidden = true;
    }, 200);
    if (restoreFocus) menuTrigger.focus();
  }

  if (menuTrigger && drawer) {
    menuTrigger.addEventListener('click', () => {
      if (drawerOpen) closeDrawer();
      else openDrawer();
    });
    backdrop?.addEventListener('click', () => closeDrawer());
    closeBtn?.addEventListener('click', () => closeDrawer());
    searchBtn?.addEventListener('click', () => {
      closeDrawer(false);
      document.dispatchEvent(new CustomEvent('open-search'));
    });
    drawer.querySelectorAll('[data-mobile-nav-link]').forEach((link) => {
      link.addEventListener('click', () => closeDrawer(false));
    });
    document.addEventListener('keydown', (e) => {
      if (!drawerOpen) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeDrawer();
        return;
      }
      if (e.key === 'Tab') {
        const focusables = getDrawerFocusables();
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || active === first || !drawer.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !drawer.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    });
  }
}
