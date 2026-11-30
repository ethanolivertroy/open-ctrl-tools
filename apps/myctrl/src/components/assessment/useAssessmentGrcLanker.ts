import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type {
  ImplementationStatus,
  ControlStatus,
  AgentConversation,
  AgentMessage,
  AgentThreadMode,
} from '@/lib/db';
import { requestOpenAIChat } from '@/lib/ai-chat-events';
import { slugifyControlId as slugify } from '@/lib/slugify';
import { clipConversationHistory } from '@/lib/ai/conversation';
import {
  buildGrcLankerWorkbenchPrompt,
  buildGrcLankerSystemPrompt,
  getGrcLankerQuickActions,
  type GrcLankerContext,
} from '@/lib/grclanker-prompts';
import {
  getAgentThreadMode,
  saveAgentConversation,
  getAgentConversationsForControl,
} from '@/lib/storage/agent-store';
import { useAIProviderState } from '@/components/ai/useAIProviderState';
import { useAITextGeneration } from '@/components/ai/useAITextGeneration';

export type StreamStatus = 'idle' | 'streaming' | 'complete' | 'error';

export interface AssessmentGrcLankerProps {
  controlId: string;
  controlTitle: string;
  controlDescription: string;
  family: string;
  familyName: string;
  baseline: string;
  status: ImplementationStatus;
  frameworkParameters?: string;
  frameworkParametersLabel?: string;
  assessmentQuestions?: { category: string; questions: string[] }[];
  userNotes?: string;
  controlStatus?: ControlStatus;
  systemName?: string;
  assessmentId?: string;
  frameworkId?: string;
  evidenceItems?: { evidence_id: string; evidence_title: string; control_application: string; typical_evidence: string }[];
  application?: string;
  frequency?: string;
  assessmentName?: string;
  assessorName?: string;
  assessorOrg?: string;
  crosswalkSources?: { frameworkId: string; complianceLevel: 'full' | 'partial' }[];
  onOpenAIView?: (context?: {
    frameworkId?: string;
    controlId?: string;
    family?: string;
    assessmentId?: string;
    baseline?: string;
    systemName?: string;
  }, prompt?: string) => void;
}

export function useAssessmentGrcLanker(props: AssessmentGrcLankerProps) {
  const {
    controlId,
    controlTitle,
    controlDescription,
    family,
    familyName,
    baseline,
    status,
    frameworkParameters,
    frameworkParametersLabel,
    assessmentQuestions,
    userNotes,
    controlStatus,
    systemName,
    assessmentId = '_default',
    frameworkId = 'fedramp-rev5',
    evidenceItems,
    application,
    frequency,
    assessmentName,
    assessorName,
    assessorOrg,
    crosswalkSources,
    onOpenAIView,
  } = props;

  const [customPrompt, setCustomPrompt] = useState('');
  const {
    hasProvider: hasApiKey,
    activeProvider,
    isVaultOpen,
    setIsVaultOpen,
    refreshProviderState,
  } = useAIProviderState({ initialHasProvider: null });

  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [conversationId, setConversationId] = useState<string>(() => crypto.randomUUID());
  const [threadMode, setThreadMode] = useState<AgentThreadMode>('per-session');
  const [history, setHistory] = useState<AgentConversation[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [lastPrompt, setLastPrompt] = useState('');

  const controlKey = `${assessmentId}:${controlId}`;
  const controlKeyRef = useRef(controlKey);
  controlKeyRef.current = controlKey;
  const threadGenRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void getAgentThreadMode()
      .then((mode) => {
        if (!cancelled) setThreadMode(mode);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const grcLankerCtx: GrcLankerContext = useMemo(() => ({
    controlId,
    controlTitle,
    controlDescription,
    family,
    familyName,
    baseline,
    status,
    frameworkParameters,
    frameworkParametersLabel,
    assessmentQuestions,
    userNotes,
    systemName,
    autoSuggestSource: controlStatus?.autoSuggestSource,
    frameworkId,
    evidenceItems,
    application,
    frequency,
    assessmentName,
    assessorName,
    assessorOrg,
    owner: controlStatus?.owner,
    crosswalkSources,
  }), [
    controlId,
    controlTitle,
    controlDescription,
    family,
    familyName,
    baseline,
    status,
    frameworkParameters,
    frameworkParametersLabel,
    assessmentQuestions,
    userNotes,
    systemName,
    controlStatus?.autoSuggestSource,
    controlStatus?.owner,
    frameworkId,
    evidenceItems,
    application,
    frequency,
    assessmentName,
    assessorName,
    assessorOrg,
    crosswalkSources,
  ]);

  const quickActions = useMemo(() => getGrcLankerQuickActions(grcLankerCtx), [grcLankerCtx]);
  const systemPrompt = useMemo(() => buildGrcLankerSystemPrompt(grcLankerCtx), [grcLankerCtx]);
  const {
    streamStatus,
    response,
    error,
    requestText,
    stopStreaming,
    clearOutput,
    hydrateResponse,
  } = useAITextGeneration({
    activeProvider,
    systemPrompt,
    context: { frameworkId, controlId, family, assessmentId, baseline, systemName },
    maxOutputTokens: activeProvider === 'grok' ? 12288 : 4096,
    reasoningEffort: activeProvider === 'grok' ? 'medium' : undefined,
    timeoutMs: activeProvider === 'grok' ? 120000 : 60000,
    getTimeoutMessage: (providerName) => `${providerName} took too long to respond. Try a shorter request or switch providers.`,
  });

  useEffect(() => {
    let cancelled = false;
    threadGenRef.current += 1;
    clearOutput();
    setMessages([]);
    setCustomPrompt('');
    setLastPrompt('');
    setConversationId(crypto.randomUUID());
    setShowHistory(false);
    setHistory([]);

    void getAgentConversationsForControl(assessmentId, controlId)
      .then((items) => {
        if (!cancelled) setHistory(items);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [assessmentId, clearOutput, controlId]);

  const openWorkbench = useCallback(() => {
    const prompt = buildGrcLankerWorkbenchPrompt(grcLankerCtx, lastPrompt || customPrompt);
    if (onOpenAIView) {
      onOpenAIView(
        {
          frameworkId,
          controlId,
          family,
          assessmentId,
          baseline,
          systemName,
        },
        prompt,
      );
      return;
    }
    requestOpenAIChat({
      prompt,
      frameworkId,
      controlSlug: slugify(controlId),
      controlTitle,
      newThread: true,
    });
  }, [
    onOpenAIView,
    frameworkId,
    controlId,
    controlTitle,
    family,
    assessmentId,
    baseline,
    systemName,
    grcLankerCtx,
    lastPrompt,
    customPrompt,
  ]);

  const saveConversationWithId = useCallback(async (
    nextConversationId: string,
    nextMessages: AgentMessage[],
    expectedControlKey: string,
  ) => {
    if (nextMessages.length === 0) return;
    const conversation: AgentConversation = {
      id: nextConversationId,
      assessmentId,
      controlId,
      frameworkId,
      messages: nextMessages,
      createdAt: nextMessages[0].timestamp,
      updatedAt: Date.now(),
    };
    await saveAgentConversation(conversation);
    const updated = await getAgentConversationsForControl(assessmentId, controlId);
    if (controlKeyRef.current === expectedControlKey) {
      setHistory(updated);
    }
  }, [assessmentId, controlId, frameworkId]);

  const generate = useCallback(async (prompt: string, options?: { clearInput?: boolean }) => {
    const trimmed = prompt.trim();
    if (!trimmed || streamStatus === 'streaming') return;

    const expectedKey = controlKeyRef.current;
    const gen = ++threadGenRef.current;

    let nextConversationId = conversationId;
    let priorMessages = messages;

    if (threadMode === 'per-action' && messages.length > 0) {
      nextConversationId = crypto.randomUUID();
      priorMessages = [];
      setMessages([]);
      setConversationId(nextConversationId);
    }

    if (options?.clearInput) {
      setCustomPrompt('');
    }
    setLastPrompt(trimmed);
    setShowHistory(false);

    const userMsg: AgentMessage = { role: 'user', content: trimmed, timestamp: Date.now() };
    const conversation = threadMode === 'per-session'
      ? clipConversationHistory(
        priorMessages.map((message) => ({ role: message.role, content: message.content })),
      )
      : undefined;
    const fullResponse = await requestText(trimmed, { conversation });
    if (!fullResponse) return;
    if (controlKeyRef.current !== expectedKey || threadGenRef.current !== gen) return;

    const assistantMsg: AgentMessage = { role: 'assistant', content: fullResponse, timestamp: Date.now() };
    const nextMessages = [...priorMessages, userMsg, assistantMsg];
    setMessages(nextMessages);
    await saveConversationWithId(nextConversationId, nextMessages, expectedKey);
  }, [
    conversationId,
    messages,
    threadMode,
    streamStatus,
    requestText,
    saveConversationWithId,
  ]);

  const startNewThread = useCallback(() => {
    threadGenRef.current += 1;
    clearOutput();
    setMessages([]);
    setLastPrompt('');
    setConversationId(crypto.randomUUID());
    setShowHistory(false);
  }, [clearOutput]);

  const loadConversation = useCallback((conversation: AgentConversation) => {
    threadGenRef.current += 1;
    setConversationId(conversation.id);
    setMessages(conversation.messages);
    setLastPrompt('');
    const lastAssistant = [...conversation.messages].reverse().find(message => message.role === 'assistant');
    // hydrateResponse aborts any in-flight stream first.
    hydrateResponse(lastAssistant?.content || '');
    setShowHistory(false);
  }, [hydrateResponse]);

  return {
    streamStatus,
    response,
    error,
    customPrompt,
    setCustomPrompt,
    hasApiKey,
    activeProvider,
    isVaultOpen,
    setIsVaultOpen,
    refreshProviderState,
    messages,
    conversationId,
    history,
    showHistory,
    setShowHistory,
    quickActions,
    generate,
    openWorkbench,
    startNewThread,
    loadConversation,
    stopStreaming,
  };
}
