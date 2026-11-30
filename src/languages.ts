export const languages = {
  en: 'English', vi: 'Tiếng Việt', zh: '中文', hi: 'हिन्दी', es: 'Español', fr: 'Français',
  ar: 'العربية', bn: 'বাংলা', pt: 'Português', ru: 'Русский', ur: 'اردو', id: 'Bahasa Indonesia',
  de: 'Deutsch', ja: '日本語', ko: '한국어', tr: 'Türkçe', ta: 'தமிழ்', te: 'తెలుగు',
  mr: 'मराठी', th: 'ไทย', fa: 'فارسی', pa: 'ਪੰਜਾਬੀ', sw: 'Kiswahili', it: 'Italiano',
  fil: 'Filipino', ms: 'Bahasa Melayu', nl: 'Nederlands', pl: 'Polski', uk: 'Українська', gu: 'ગુજરાતી',
} as const
export type Language = keyof typeof languages
export const tones = ['Polite', 'Neutral', 'Casual', 'Formal'] as const
export type Tone = typeof tones[number]
export const uiLocaleKey = 'signalbridge.ui-language'

export function localeMatch(tag: string): Language | undefined {
  const primary = tag.toLowerCase().split(/[-_]/)[0]
  const key = primary === 'tl' ? 'fil' : primary
  return key && Object.hasOwn(languages, key) ? key as Language : undefined
}

export function chooseLocale(saved: string | null, preferences: readonly string[]): Language {
  return (saved && localeMatch(saved)) || preferences.map(localeMatch).find(Boolean) || 'en'
}

export function direction(language: Language) {
  return ['ar', 'ur', 'fa'].includes(language) ? 'rtl' : 'ltr'
}

export function loadLocale(preferences: readonly string[]): Language {
  try { return chooseLocale(globalThis.localStorage?.getItem(uiLocaleKey) ?? null, preferences) }
  catch { return chooseLocale(null, preferences) }
}

export function saveLocale(language: Language) {
  try { globalThis.localStorage?.setItem(uiLocaleKey, language) } catch { /* Session selection still works. */ }
}
