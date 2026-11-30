import {
  OPEN_AI_CHAT_EVENT,
  OPEN_AI_SETTINGS_EVENT,
  TOGGLE_AI_CHAT_EVENT,
  clearPendingAIRequests,
  hasPendingAIChatRequest,
  hasPendingAISettingsRequest,
  hasPendingAIToggleRequest,
  requestOpenAIChat,
  requestOpenAISettings,
  requestToggleAIChat,
  type OpenAIChatDetail,
} from '@/lib/ai-chat-events';
import { readPendingXaiLogin } from '@/lib/ai/xai-pending-login';

declare global {
  interface Window {
    __myctrlAIChatBootstrap?: boolean;
  }
}

type BootstrapPhase =
  | { status: 'idle' }
  | { status: 'loading'; promise: Promise<typeof import('./grclanker-mount')> }
  | { status: 'mounted'; mod: typeof import('./grclanker-mount') };

let bootstrapState: BootstrapPhase = { status: 'idle' };

function getChatContext() {
  const root = document.getElementById('myctrl-grclanker-root');
  return {
    frameworkId: root?.dataset.frameworkId || undefined,
    controlSlug: root?.dataset.controlSlug || undefined,
    controlTitle: root?.dataset.controlTitle || undefined,
    pageSummary: root?.dataset.pageSummary || undefined,
  };
}

function loadMount(): Promise<typeof import('./grclanker-mount') | null> {
  if (bootstrapState.status === 'mounted') {
    return Promise.resolve(bootstrapState.mod);
  }
  if (bootstrapState.status === 'loading') {
    return bootstrapState.promise.catch(() => null);
  }

  const promise = import('./grclanker-mount').catch((error) => {
    bootstrapState = { status: 'idle' };
    clearPendingAIRequests();
    console.error('GRCLanker failed to load:', error);
    throw error;
  });

  bootstrapState = { status: 'loading', promise };
  return promise.catch(() => null);
}

function mountChat() {
  if (bootstrapState.status === 'mounted') {
    // Already mounted: live listeners inside GrcLankerDockLoader/GrcLankerDock handle events directly.
    return;
  }
  void loadMount().then((mod) => {
    if (!mod) return;
    try {
      mod.mountGrcLankerDock(getChatContext());
      bootstrapState = { status: 'mounted', mod };
    } catch (error) {
      bootstrapState = { status: 'idle' };
      clearPendingAIRequests();
      console.error('GRCLanker failed to mount:', error);
    }
  });
}

function getChatTriggerDetail(trigger: Element): OpenAIChatDetail | undefined {
  const prompt = trigger.getAttribute('data-ai-chat-prompt') || undefined;
  const frameworkId = trigger.getAttribute('data-ai-framework-id') || undefined;
  const controlSlug = trigger.getAttribute('data-ai-control-slug') || undefined;
  const controlTitle = trigger.getAttribute('data-ai-control-title') || undefined;
  const tabAttr = trigger.getAttribute('data-ai-tab');
  const newThreadAttr = trigger.getAttribute('data-ai-new-thread');
  const newThread = newThreadAttr ? newThreadAttr !== 'false' : undefined;
  const tab = tabAttr === 'chat' || tabAttr === 'voice' ? tabAttr : undefined;
  if (
    !prompt &&
    !frameworkId &&
    !controlSlug &&
    !controlTitle &&
    !tab &&
    newThread === undefined
  ) {
    return undefined;
  }

  return {
    prompt,
    frameworkId,
    controlSlug,
    controlTitle,
    tab,
    newThread,
  };
}

export function registerGrcLankerBootstrap() {
  if (window.__myctrlAIChatBootstrap) return;
  window.__myctrlAIChatBootstrap = true;

  // Requests record their pending intent before dispatch (see ai-chat-events),
  // so these listeners only need to mount the React tree once.
  document.addEventListener(OPEN_AI_SETTINGS_EVENT, mountChat);
  document.addEventListener(OPEN_AI_CHAT_EVENT, mountChat);
  document.addEventListener(TOGGLE_AI_CHAT_EVENT, mountChat);

  const url = new URL(window.location.href);
  const resume = url.searchParams.get('myctrl-open');
  if (resume === 'voice' || resume === 'settings') {
    url.searchParams.delete('myctrl-open');
    history.replaceState(history.state, '', url);
    if (resume === 'voice') requestOpenAIChat({ tab: 'voice' });
    else requestOpenAISettings();
  } else if (resume === 'grok' || readPendingXaiLogin()) {
    // The vault opens Grok setup after a callback or a Safari tab reload.
    requestOpenAISettings();
  }

  if (
    hasPendingAIChatRequest() ||
    hasPendingAIToggleRequest() ||
    hasPendingAISettingsRequest()
  ) {
    mountChat();
  }

  document.addEventListener(
    'click',
    (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      const settingsTrigger = target.closest('[data-ai-settings-trigger]');
      if (settingsTrigger) {
        event.preventDefault();
        requestOpenAISettings();
        return;
      }

      const toggle = target.closest('[data-ai-toggle-trigger]');
      if (toggle) {
        event.preventDefault();
        requestToggleAIChat(getChatTriggerDetail(toggle));
        return;
      }
      const chatTrigger = target.closest('[data-ai-chat-trigger]');
      if (!chatTrigger) return;

      event.preventDefault();
      requestOpenAIChat(getChatTriggerDetail(chatTrigger));
    },
    true,
  );

  document.addEventListener(
    'pointerenter',
    (event) => {
      if (event.pointerType !== 'mouse') return;
      if (bootstrapState.status !== 'idle') return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.closest('[data-ai-chat-trigger],[data-ai-toggle-trigger],[data-ai-settings-trigger]')) return;
      void loadMount();
    },
    true,
  );
}
