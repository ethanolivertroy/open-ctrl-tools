/**
 * AI context type passed to chat/voice endpoints for the active page or assessment.
 */
export interface AIContext {
  frameworkId?: string;
  controlId?: string;
  family?: string;
  assessmentId?: string;
  baseline?: string;
  systemName?: string;
}
