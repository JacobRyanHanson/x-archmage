import { createContext, type ReactNode } from 'react';

export interface TermHint {
  term: ReactNode;
  help: string;
}

/**
 * Where hovered glossary terms report to. The card preview provides one and shows the explanation in its own
 * panel; without a provider a term falls back to a regular tooltip.
 */
export const TermHintContext = createContext<((hint: TermHint | null) => void) | null>(null);
