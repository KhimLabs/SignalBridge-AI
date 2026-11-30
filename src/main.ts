import { cloudConfigured, configured, loadInference, localDebug } from './firebase.ts'
import type { CardResult, InferenceClient } from './firebase.ts'
import { MAX_NOTES, canSendCloud, contexts, InvalidCard, redact, validNotes } from './rewrite.ts'
import type { Context } from './rewrite.ts'
import type { NormalizedText } from './normalize.ts'
import { LocalInferenceError } from './normalize.ts'
import { direction, languages, loadLocale, localeMatch, saveLocale, tones } from './languages.ts'
import type { Tone } from './languages.ts'
import { translate } from './i18n.ts'
import type { Message } from './i18n.ts'
import { recordTiming, timedSync } from './timing.ts'

function get<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id)
  if (!element) throw new Error('Missing UI element: ' + id)
  return element as T
}

const languageOptions = Object.entries(languages).map(([value, name]) => `<option value="${value}" lang="${value}" dir="auto">${name}</option>`).join('')
get('app').innerHTML = `
  <header class="topbar">
    <div class="shell topbar-inner">
      <div class="brand"><img src="./mark.svg" alt="" width="38" height="38"> SignalBridge <span>AI</span></div>
      <div class="header-controls"><span id="connection" class="connection" role="status"></span><label class="language-control"><span aria-hidden="true">🌐</span><span class="sr-only" data-text="language"></span><select id="ui-language">${languageOptions}</select></label></div>
    </div>
  </header>
  <div class="shell">
    <section class="intro" aria-labelledby="title">
      <h1 id="title" data-text="hero"></h1>
      <p data-text="intro"></p>
    </section>
    <div class="workspace">
      <article class="panel composer" aria-labelledby="composer-title">
        <h2 id="composer-title" data-text="quick"></h2>
        <form id="compose">
          <fieldset id="context" class="contexts">
            <legend data-text="context"></legend>
            ${contexts.map((value, index) => `<label><input type="radio" name="context" value="${value}" ${index === 0 ? 'checked' : ''}><span data-text="${(['campus', 'travel', 'general'] as const)[index]}"></span></label>`).join('')}
          </fieldset>
          <div class="preferences"><label><span data-text="tone"></span><select id="tone">${tones.map(tone => `<option value="${tone}" data-text="${tone.toLowerCase()}"></option>`).join('')}</select></label><label><span data-text="output"></span><select id="output">${languageOptions}</select></label></div>
          <label class="mode-control"><span data-text="processing"></span>
            <select id="processing"><option value="device" data-text="device"></option><option id="mode-cloud" value="cloud" data-text="cloud"></option></select>
          </label>
          <div class="field-label"><label for="notes" data-text="notes"></label><span id="count">0 / ${MAX_NOTES}</span></div>
          <textarea id="notes" dir="auto" rows="4" maxlength="${MAX_NOTES}" required aria-describedby="notes-help"></textarea>
          <p id="notes-help" class="hint" data-text="notesHint"></p>
          <div class="actions"><button id="normalize" class="secondary" type="button" data-text="normalize"></button></div>
          <p id="normalize-status" class="hint" role="status"></p>
          <section id="normalization" class="gate" aria-labelledby="normalization-title" hidden>
            <div class="card-top"><h3 id="normalization-title" data-text="understood"></h3><span id="normalization-source" class="source"></span></div>
            <p id="normalization-language" class="hint"></p>
            <p id="normalization-ambiguity" class="hint" dir="auto" role="status"></p>
            <label for="normalized" data-text="normalized"></label>
            <textarea id="normalized" dir="auto" rows="3" maxlength="${MAX_NOTES}"></textarea>
            <div class="actions"><button id="confirm-normalization" class="secondary" type="button" data-text="confirm"></button><button id="skip-normalization" class="text-button" type="button" data-text="skip"></button></div>
          </section>
          <div class="actions"><button class="primary" id="local" type="submit" data-text="rewrite"></button><button id="clear" class="text-button" type="button" data-text="clear"></button></div>
        </form>
        <p id="status" class="status" role="status" aria-live="polite"></p>
        <button id="review" class="secondary" type="button" hidden>Review for cloud</button>
        <section id="gate" class="gate" aria-labelledby="gate-title" hidden>
          <h3 id="gate-title">Review before sending</h3>
          <p id="gate-help" class="hint" data-text="privacy"></p>
          <label for="preview" data-text="preview"></label>
          <textarea id="preview" dir="auto" rows="3" maxlength="${MAX_NOTES}" aria-describedby="gate-help"></textarea>
          <button id="mask" class="text-button" type="button" data-text="mask"></button>
          <label class="consent"><input type="checkbox" id="consent"><span data-text="consent"></span></label>
          <div class="actions"><button id="cloud" class="primary" type="button" disabled data-text="send"></button><button id="cancel" class="text-button" type="button" data-text="keep"></button></div>
        </section>
      </article>
      <article class="panel message-panel" aria-labelledby="card-title">
        <div class="card-top"><h2 id="card-title" data-text="card"></h2><span id="source" class="source" role="status">Awaiting notes</span></div>
        <div id="card" class="message" aria-live="polite"><p id="message" dir="auto">Your message will appear here.</p></div>
        <p id="card-help" class="hint" data-text="reviewCard"></p>
        <div class="actions card-actions"><button id="copy" class="secondary" type="button" disabled>Copy message</button><button id="original" class="text-button" type="button" disabled data-text="showOriginal"></button></div>
        <p id="copy-status" class="hint" role="status"></p>
      </article>
    </div>
    <footer>SignalBridge AI <span>·</span> <span data-text="tagline"></span></footer>
  </div>`

const compose = get<HTMLFormElement>('compose')
const contextsField = get<HTMLFieldSetElement>('context')
const notes = get<HTMLTextAreaElement>('notes')
const preview = get<HTMLTextAreaElement>('preview')
const consent = get<HTMLInputElement>('consent')
const localButton = get<HTMLButtonElement>('local')
const cloudButton = get<HTMLButtonElement>('cloud')
const review = get<HTMLButtonElement>('review')
const original = get<HTMLButtonElement>('original')
const copy = get<HTMLButtonElement>('copy')
const gate = get('gate')
const status = get('status')
const source = get('source')
const message = get('message')
const card = get('card')
const copyStatus = get('copy-status')
const normalized = get<HTMLTextAreaElement>('normalized')
const normalization = get('normalization')
const normalizeStatus = get('normalize-status')
const uiLanguage = get<HTMLSelectElement>('ui-language')
const toneControl = get<HTMLSelectElement>('tone')
const outputControl = get<HTMLSelectElement>('output')
const processing = get<HTMLSelectElement>('processing')
const preferences = navigator.languages?.length ? navigator.languages : [navigator.language || 'en']
let locale = loadLocale(preferences)
const dynamic = new Map<HTMLElement, () => string>()
const t = (key: Message) => translate(locale, key)
function say(node: HTMLElement, key?: Message, detail: () => string = () => '', processing = false) {
  const render = () => key ? (t(key) + ' ' + detail()).trim() : ''
  dynamic.set(node, render)
  node.textContent = render()
  if (node === status || node === normalizeStatus) node.dataset.processing = String(processing)
}
function sayProcessing(node: HTMLElement, task: 'normalize' | 'card', route: 'device' | 'cloud', preparing = false) {
  say(node, preparing ? 'preparing' : 'loading', () => '· ' + t(task) + ' · ' + t(route), true)
}
function localize() {
  if (document.documentElement) {
    document.documentElement.lang = locale
    document.documentElement.dir = direction(locale)
  }
  document.querySelectorAll?.<HTMLElement>('[data-text]').forEach(node => {
    node.textContent = t(node.dataset.text as Message)
  })
  for (const [node, render] of dynamic) node.textContent = render()
  updateControls()
}
function selectedTone(): Tone { return tones.find(tone => tone === toneControl.value) ?? 'Polite' }
function selectedOutput() { return localeMatch(outputControl.value) ?? 'en' }
uiLanguage.value = locale
uiLanguage.addEventListener('change', () => {
  locale = localeMatch(uiLanguage.value) ?? 'en'
  saveLocale(locale)
  localize()
})

let confirmedNotes: string | undefined
type CloudPurpose = 'normalize' | 'rewrite'
const isCloudMode = () => processing.value === 'cloud'

let client: InferenceClient | undefined
let loading = false
let loadFailed = false
let busy = false
let offeredCloud: CloudPurpose | undefined
let cardText = ''
let availability = 'unknown'
let activeCloud: { controller: AbortController; draft: string } | undefined

function context(): Context {
  const selected = new FormData(compose).get('context')
  return contexts.find((value) => value === selected) ?? 'Campus'
}

function updateControls() {
  if (!busy) status.dataset.processing = normalizeStatus.dataset.processing = 'false'
  localButton.disabled = busy || loading
  notes.readOnly = busy
  contextsField.disabled = toneControl.disabled = outputControl.disabled = processing.disabled = busy
  get<HTMLOptionElement>('mode-cloud').disabled = !cloudConfigured || !navigator.onLine
  localButton.textContent = t(isCloudMode() ? 'reviewCloud' : 'rewrite')
  get('normalize').textContent = t('normalize') + (isCloudMode() ? ' · ' + t('cloud') : '')
  normalized.readOnly = busy
  get<HTMLButtonElement>('normalize').disabled = busy || loading || !validNotes(notes.value)
  get<HTMLButtonElement>('confirm-normalization').disabled = busy || !validNotes(normalized.value)
  get<HTMLButtonElement>('skip-normalization').disabled = busy
  for (const id of ['clear', 'cancel', 'mask']) get<HTMLButtonElement>(id).disabled = busy
  original.disabled = busy || !validNotes(notes.value)
  review.hidden = !offeredCloud || !cloudConfigured || !navigator.onLine || !gate.hidden
  review.disabled = busy
  const title = t('reviewCloud') + ' · ' + t(offeredCloud === 'normalize' ? 'normalize' : 'card')
  review.textContent = get('gate-title').textContent = title
  consent.disabled = busy
  preview.readOnly = busy
  cloudButton.disabled = busy || !client || gate.hidden || !canSendCloud(preview.value, consent.checked, navigator.onLine)
  copy.disabled = busy || !cardText
  say(get('connection'), navigator.onLine ? 'online' : 'offline')
  get('connection').dataset.online = String(navigator.onLine)
}

function setCard(label: Message, text = '') {
  cardText = text
  say(source, label)
  source.dataset.source = translate('en', label)
  if (text) { dynamic.delete(message); message.textContent = text }
  else say(message, 'empty')
  card.classList.toggle('has-message', Boolean(text))
  say(copyStatus)
  say(copy, 'copy')
  updateControls()
}

function closeGate() {
  gate.hidden = true
  preview.value = ''
  consent.checked = false
}

function resetDraftState() {
  activeCloud?.controller.abort()
  closeGate()
  offeredCloud = undefined
  get('count').textContent = notes.value.length + ' / ' + MAX_NOTES
  setCard('awaiting')
  say(status, readiness())
}

function readiness(): Message | undefined {
  if (!configured || loadFailed) return 'unavailable'
  if (loading) return 'loading'
  if (isCloudMode()) return
  if (availability === 'unavailable') return 'deviceUnavailable'
  if (availability === 'downloadable' || availability === 'downloading') return 'preparing'
}

async function boot() {
  if (!configured || loading || client) return
  loading = true
  loadFailed = false
  say(status, readiness())
  updateControls()
  try {
    client = await loadInference()
  } catch {
    loadFailed = true
  } finally {
    loading = false
    say(status, readiness())
    updateControls()
  }
}

async function checkLocalAvailability() {
  const started = performance.now()
  const api = (globalThis as typeof globalThis & {
    LanguageModel?: { availability(): Promise<string> }
  }).LanguageModel
  try {
    availability = api ? await api.availability() : 'unavailable'
  } catch {
    availability = 'unknown'
  } finally {
    recordTiming('device:availability', started)
  }
  if (!busy && !offeredCloud && source.dataset.source === 'Awaiting notes') say(status, readiness())
}

function discardNormalization() {
  confirmedNotes = undefined
  normalized.value = ''
  normalization.hidden = true
  say(normalizeStatus)
}

function showNormalization(result: NormalizedText, route: 'On-device' | 'Cloud') {
  const started = performance.now()
  normalized.value = result.text
  const badge = get('normalization-source')
  say(badge, route === 'Cloud' ? 'cloud' : 'device')
  badge.dataset.source = route
  say(get('normalization-language'), 'detected', () => result.language === 'und' ? t('unknown') :
    result.language === 'mul' ? t('mixed') :
      new Intl.DisplayNames([locale], { type: 'language' }).of(result.language) ?? result.language)
  say(get('normalization-ambiguity'), result.ambiguity ? 'ambiguous' : undefined, () => result.ambiguity)
  normalization.hidden = false
  say(normalizeStatus, 'review')
  recordTiming('normalize:render', started)
}

notes.addEventListener('input', () => {
  if (activeCloud?.draft === notes.value) return
  notes.setCustomValidity('')
  discardNormalization()
  resetDraftState()
})
contextsField.addEventListener('change', resetDraftState)
toneControl.addEventListener('change', () => { discardNormalization(); resetDraftState() })
outputControl.addEventListener('change', resetDraftState)
processing.addEventListener('change', () => {
  if (busy) return
  if (!confirmedNotes) discardNormalization()
  resetDraftState()
  if (isCloudMode() && (!cloudConfigured || !navigator.onLine)) say(status, offlineOrCloudReason())
})
get('clear').addEventListener('click', () => {
  compose.reset()
  notes.setCustomValidity('')
  discardNormalization()
  resetDraftState()
  notes.focus()
})

function offlineOrCloudReason(): Message { return navigator.onLine ? 'unavailable' : 'offline' }

function responseFailure(error: unknown): Message {
  if (error instanceof LocalInferenceError) return error.reason
  return error instanceof InvalidCard ? 'badResult' : 'failed'
}

function showFailure(node: HTMLElement, error: unknown) {
  const detail = localDebug && error instanceof LocalInferenceError ? ' [' + error.diagnostic + ']' : ''
  say(node, responseFailure(error), () => detail)
}

function showCardResult({ source, text }: CardResult, submitted: string) {
  const unchanged = text.trim() === submitted.trim()
  setCard(unchanged ? 'original' : source === 'on_device' ? 'device' : 'cloud', text)
  say(status, unchanged ? 'original' : 'complete')
}

function openCloudReview(purpose: CloudPurpose) {
  if (busy || !validNotes(notes.value)) return
  if (!client || !cloudConfigured || !navigator.onLine) {
    say(status, offlineOrCloudReason())
    return
  }
  offeredCloud = purpose
  preview.value = redact(purpose === 'rewrite' ? confirmedNotes ?? notes.value : notes.value)
  consent.checked = false
  gate.hidden = false
  updateControls()
  preview.focus()
}

get('normalize').addEventListener('click', async () => {
  if (busy || loading || !validNotes(notes.value)) return
  discardNormalization()
  resetDraftState()
  if (isCloudMode()) { openCloudReview('normalize'); return }
  if (availability === 'unavailable') {
    offeredCloud = 'normalize'
    say(normalizeStatus, 'deviceUnavailable')
    updateControls()
    return
  }
  if (!client) {
    if (configured && loadFailed && navigator.onLine) await boot()
    if (!client) {
      say(normalizeStatus, 'unavailable')
      return
    }
  }
  const originalNotes = notes.value
  const started = performance.now()
  busy = true
  sayProcessing(normalizeStatus, 'normalize', 'device')
  updateControls()
  try {
    const result = await client.normalizeLocal(originalNotes, selectedTone())
    if (notes.value === originalNotes) showNormalization(result, 'On-device')
  } catch (error) {
    if (notes.value === originalNotes) {
      offeredCloud = 'normalize'
      showFailure(normalizeStatus, error)
    }
  } finally {
    busy = false
    updateControls()
    recordTiming('normalize:device-total', started)
  }
})

normalized.addEventListener('input', () => {
  confirmedNotes = undefined
  resetDraftState()
  say(normalizeStatus, 'review')
})
get('confirm-normalization').addEventListener('click', () => {
  if (busy || normalization.hidden || !validNotes(normalized.value)) return
  confirmedNotes = normalized.value
  resetDraftState()
  say(normalizeStatus, 'confirmed')
})
get('skip-normalization').addEventListener('click', () => {
  if (busy) return
  discardNormalization()
  resetDraftState()
  say(normalizeStatus, 'original')
  notes.focus()
})

compose.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (busy || loading) return
  if (!validNotes(notes.value)) {
    notes.setCustomValidity(t('notes'))
    notes.reportValidity()
    return
  }
  if (isCloudMode()) { openCloudReview('rewrite'); return }
  const selectedContext = context()
  const rewriteNotes = confirmedNotes ?? notes.value
  closeGate()
  offeredCloud = undefined
  if (availability === 'unavailable') {
    offeredCloud = 'rewrite'
    setCard('unavailable')
    say(status, 'deviceUnavailable')
    return
  }
  if (!client) {
    if (configured && loadFailed && navigator.onLine) {
      await boot()
      if (client) say(status, 'review')
    } else {
      say(status, readiness())
      setCard('unavailable')
    }
    return
  }
  const output = selectedOutput()
  if (output === 'en' && (availability === 'unknown' ||
    (!navigator.onLine && availability !== 'available'))) {
    offeredCloud = 'rewrite'
    setCard('unavailable')
    say(status, 'unavailable')
    return
  }
  if (output === 'en' && availability === 'downloadable' && !window.confirm(t('download'))) {
    offeredCloud = 'rewrite'
    setCard('unavailable')
    say(status, offlineOrCloudReason())
    return
  }
  const started = performance.now()
  busy = true
  setCard('preparing')
  sayProcessing(status, 'card', 'device', true)
  try {
    const result = await client.local(rewriteNotes, selectedContext, () => {},
      selectedTone(), output, () => sayProcessing(status, 'card', 'device'))
    if (rewriteNotes !== (confirmedNotes ?? notes.value)) return
    if (output === 'en') availability = 'available'
    timedSync('card:device-render', () => showCardResult(result, rewriteNotes))
  } catch (error) {
    if (rewriteNotes !== (confirmedNotes ?? notes.value)) return
    offeredCloud = 'rewrite'
    setCard('unavailable')
    showFailure(status, error)
    void checkLocalAvailability()
  } finally {
    busy = false
    updateControls()
    recordTiming('card:device-total', started)
  }
})

review.addEventListener('click', () => {
  if (offeredCloud) openCloudReview(offeredCloud)
})
preview.addEventListener('input', () => {
  consent.checked = false
  say(status, 'review')
  updateControls()
})
get('mask').addEventListener('click', () => {
  preview.value = redact(preview.value)
  preview.dispatchEvent(new Event('input'))
  preview.focus()
})
consent.addEventListener('change', updateControls)
get('cancel').addEventListener('click', () => {
  if (busy || gate.hidden) return
  closeGate()
  say(status, 'cancelled')
  updateControls()
  if (!review.hidden) review.focus()
  else original.focus()
})
cloudButton.addEventListener('click', async () => {
  if (busy || !client || !offeredCloud || gate.hidden || !canSendCloud(preview.value, consent.checked, navigator.onLine)) return
  const purpose = offeredCloud
  const approvedPreview = preview.value
  const approved = consent.checked
  const selectedContext = context()
  const started = performance.now()
  const controller = new AbortController()
  activeCloud = { controller, draft: notes.value }
  busy = true
  closeGate()
  if (purpose === 'normalize') {
    sayProcessing(normalizeStatus, 'normalize', 'cloud')
    updateControls()
    try {
      const result = await client.normalizeCloud(approvedPreview, approved, selectedTone(), controller.signal)
      if (controller.signal.aborted) return
      showNormalization(result, 'Cloud')
      offeredCloud = undefined
      say(status, 'complete')
    } catch (error) {
      if (!controller.signal.aborted) showFailure(normalizeStatus, error)
    } finally {
      activeCloud = undefined
      busy = false
      updateControls()
      recordTiming(purpose + ':cloud-total', started)
    }
    return
  }
  setCard('loading')
  sayProcessing(status, 'card', 'cloud')
  try {
    const result = await client.cloud(approvedPreview, selectedContext, approved, selectedTone(), selectedOutput(), controller.signal)
    if (controller.signal.aborted) return
    timedSync('card:cloud-render', () => showCardResult(result, approvedPreview))
    offeredCloud = undefined
  } catch (error) {
    if (controller.signal.aborted) return
    setCard('unavailable')
    showFailure(status, error)
  } finally {
    activeCloud = undefined
    busy = false
    updateControls()
    recordTiming(purpose + ':cloud-total', started)
  }
})

original.addEventListener('click', () => {
  if (!busy && validNotes(notes.value)) {
    setCard('original', notes.value.trim())
    say(status, 'original')
  }
})
copy.addEventListener('click', async () => {
  const text = cardText
  try {
    await navigator.clipboard.writeText(text)
    if (cardText === text) {
      say(copy, 'copied')
      say(copyStatus, 'copied')
    }
  } catch {
    if (cardText === text) say(copyStatus, 'manualCopy')
  }
})
window.addEventListener('online', () => {
  updateControls()
  void checkLocalAvailability()
  if (loadFailed) void boot()
})
window.addEventListener('offline', () => {
  closeGate()
  if (activeCloud) {
    activeCloud.controller.abort()
    if (offeredCloud === 'normalize') say(normalizeStatus, 'offline')
    else setCard('unavailable')
    say(status, 'offline')
  }
  updateControls()
  if (!busy && offeredCloud) say(status, offlineOrCloudReason())
})

resetDraftState()
localize()
void checkLocalAvailability()
void boot()
