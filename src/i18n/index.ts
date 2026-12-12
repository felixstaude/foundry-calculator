import { useStore } from '../state/store';
import { de } from './de';
import { en } from './en';

export type Lang = 'de' | 'en';
export type Messages = typeof en;
export const messages: Record<Lang, Messages> = { de, en };

/** Returns the message table for the current language. */
export function useT(): Messages {
  const lang = useStore((s) => s.lang);
  return messages[lang];
}
