import type { Language } from './languages.ts'
import { translations } from './translations.ts'

export const keys = [
  'language', 'hero', 'intro', 'quick', 'context', 'campus', 'travel', 'general',
  'notes', 'notesHint', 'normalize', 'understood', 'normalized', 'confirm', 'skip',
  'rewrite', 'clear', 'tone', 'polite', 'neutral', 'casual', 'formal', 'output',
  'reviewCloud', 'privacy', 'preview', 'mask', 'consent', 'send', 'keep',
  'card', 'awaiting', 'empty', 'reviewCard', 'copy', 'showOriginal', 'tagline',
  'online', 'offline', 'device', 'cloud', 'unavailable', 'loading', 'preparing',
  'ambiguous', 'confirmed', 'complete', 'review', 'cancelled', 'failed', 'detected',
  'copied', 'manualCopy', 'original', 'download', 'unknown', 'mixed',
  'processing', 'detectorUnavailable', 'languageUncertain', 'pairUnavailable', 'badResult',
  'deviceUnavailable',
] as const
export type Message = typeof keys[number]
const positions = new Map(keys.map((key, index) => [key, index]))

export function translate(locale: Language, key: Message): string {
  const index = positions.get(key)!
  return translations[locale]?.[index] || translations.en[index] || key
}
