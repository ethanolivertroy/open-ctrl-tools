import { agentTools, createAgent, registerTools, type AgentAction, type AgentComponent, type AgentStep } from '@ui-sdk/react/agent';

type UiAgentInstance = ReturnType<typeof createAgent>;

type UiAgentLifecycle =
  | { phase: 'uninitialized' }
  | { phase: 'created'; agent: UiAgentInstance }
  | { phase: 'registered'; agent: UiAgentInstance; unregister: () => void; refCount: number };

let lifecycle: UiAgentLifecycle = { phase: 'uninitialized' };

function defaultAllow(step: AgentAction): boolean {
  if (!step.confirm) return true;
  if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
    return window.confirm(step.confirm);
  }
  return false;
}

export function getUiAgent(): UiAgentInstance {
  if (lifecycle.phase === 'uninitialized') {
    const agent = createAgent({
      allow: (step) => defaultAllow(step),
    });
    lifecycle = { phase: 'created', agent };
  }
  return lifecycle.agent;
}

export function initUiAgent(): UiAgentInstance {
  const agent = getUiAgent();
  if (typeof document === 'undefined') {
    return agent;
  }

  if (lifecycle.phase === 'registered') {
    lifecycle = { ...lifecycle, refCount: lifecycle.refCount + 1 };
    return lifecycle.agent;
  }

  try {
    const unregister = registerTools(agent, { allow: (step) => defaultAllow(step) });
    lifecycle = { phase: 'registered', agent, unregister, refCount: 1 };
  } catch {
    lifecycle = { phase: 'created', agent };
  }
  return agent;
}

export function teardownUiAgent() {
  if (lifecycle.phase !== 'registered') return;
  if (lifecycle.refCount > 1) {
    lifecycle = { ...lifecycle, refCount: lifecycle.refCount - 1 };
    return;
  }
  const { agent, unregister } = lifecycle;
  lifecycle = { phase: 'created', agent };
  unregister();
}

export { agentTools, type AgentAction, type AgentComponent, type AgentStep };
