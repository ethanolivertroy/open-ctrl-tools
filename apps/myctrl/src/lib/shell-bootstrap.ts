import { registerHeaderBootstrap } from '@/components/layout/header-bootstrap';
import { registerGrcLankerBootstrap } from '@/components/ai/grclanker-bootstrap';
import { registerCommandSearchBootstrap } from '@/components/search/command-search-bootstrap';
import { registerKeyboardShortcutsBootstrap } from '@/components/shortcuts/keyboard-shortcuts-bootstrap';
import { initClientStorage } from '@/lib/client-storage-init';

export function initShellBootstrap() {
  registerHeaderBootstrap();
  registerGrcLankerBootstrap();
  registerCommandSearchBootstrap();
  registerKeyboardShortcutsBootstrap();
  void initClientStorage();

  if (typeof navigator !== 'undefined' && 'modelContext' in navigator) {
    void import('@/lib/ui-agent').then(({ initUiAgent }) => initUiAgent());
  }
}
