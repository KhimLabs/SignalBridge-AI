import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { createContext, SourceTextModule } from 'node:vm'
import { localLanguageOptions, normalizationPrompt, readNormalization, verifyNormalization } from '../src/normalize.ts'
import { chooseLocale, direction, languages, loadLocale, saveLocale } from '../src/languages.ts'
import { keys, translate } from '../src/i18n.ts'
import { translations } from '../src/translations.ts'

test('30 locales contain every UI string and resolve device language and direction', () => {
  assert.equal(Object.keys(languages).length, 30)
  const entries = Object.keys(languages)
  for (const locale of entries) {
    assert.equal(translations[locale].length, keys.length, locale)
    keys.forEach((key, index) => {
      assert.ok(translations[locale][index].trim(), locale + ':' + key)
      assert.equal(translate(locale, key), translations[locale][index])
    })
    assert.match(translate(locale, 'privacy'), /Google/)
    assert.match(translate(locale, 'consent'), /Google Gemini/)
  }
  assert.equal(chooseLocale(null, ['vi-VN', 'en-US']), 'vi')
  assert.equal(chooseLocale(null, ['xx', 'ar-EG']), 'ar')
  assert.equal(chooseLocale(null, ['xx']), 'en')
  assert.equal(chooseLocale('de', ['vi-VN']), 'de')
  assert.deepEqual(entries.filter(lang => direction(lang) === 'rtl').sort(), ['ar', 'fa', 'ur'])
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const memory = new Map()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
  } })
  try { saveLocale('ja'); assert.equal(loadLocale(['en-US']), 'ja') }
  finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  }
})

const vi = 't bị mất thẻ sv, t có vào thư viện dc kh'
const cases = new Map([
  [vi, ['vi', 'Tôi bị mất thẻ sinh viên, tôi có vào thư viện được không?', '']],
  ['can u help me pls', ['en', 'Can you help me, please?', '']],
  ['I lost my student card.', ['en', 'I lost my student card.', '']],
  ['Meet at 08:30 in Room 21. Ask Linh for help asap.', ['en', 'Meet at 08:30 in Room 21. Ask Linh for help as soon as possible.', '']],
  ['need PT', ['en', 'need PT', 'PT could mean more than one thing.']],
])
const result = ([language, text, ambiguity]) => ({ language, text, ambiguity })

test('normalization validates shape, language tags and privacy markers', () => {
  assert.match(normalizationPrompt(vi), /Do not translate/)
  assert.match(normalizationPrompt(vi), /exact numbers/)
  assert.match(normalizationPrompt(vi), /Never swap their roles/)
  assert.match(normalizationPrompt(vi), /Do not flag clear shorthand/)
  assert.ok(normalizationPrompt(vi).endsWith(JSON.stringify(vi)))
  assert.deepEqual(readNormalization(JSON.stringify(result(cases.get(vi))), vi), result(cases.get(vi)))
  assert.throws(() => readNormalization('not JSON', vi))
  assert.throws(() => readNormalization(JSON.stringify(result(['en', 'Hello', ''])), 'Hello [redacted]'))
  assert.throws(() => readNormalization(JSON.stringify(result(['???', 'Hello', ''])), 'Hello'))
  assert.equal(readNormalization(JSON.stringify(result(['und', 'Help, please.', ''])), 'pls help', 'en').language, 'en')
  assert.equal(readNormalization(JSON.stringify(result(['mul', 'Merci, please wait.', ''])), 'merci pls wait', 'en').language, 'mul')
  assert.throws(() => readNormalization(JSON.stringify(result(['fr', 'À [time].', ''])), 'Quand?'))
  assert.match(normalizationPrompt('need a locker pls', 'Polite', 'en'), /plain text/)
  assert.deepEqual(readNormalization('I need a locker, please.', 'need a locker pls', 'en'),
    result(['en', 'I need a locker, please.', '']))
  assert.throws(() => readNormalization('Output: It opens soon.', 'When does it open?', 'en'))
})

test('offline capability checks distinguish missing detector, uncertainty and rejected pair', async () => {
  const savedModel = globalThis.LanguageModel
  const savedDetector = globalThis.LanguageDetector
  const calls = []
  let match = [{ detectedLanguage: 'vi', confidence: 0.96 }]
  let detectorReady = 'downloadable'
  let modelReady = 'available'
  globalThis.LanguageDetector = {
    availability: async () => detectorReady,
    create: async () => {
      calls.push('create')
      return { detect: async () => { if (!match) throw new Error('lost'); return match } }
    },
  }
  globalThis.LanguageModel = { availability: async options => { calls.push(options); return modelReady } }
  try {
    await assert.rejects(localLanguageOptions('mất hộ chiếu'), {reason:'detectorUnavailable'})
    detectorReady = 'available'
    const config = await localLanguageOptions('t cần đổi lịch hẹn')
    assert.deepEqual(config.expectedOutputs[0].languages, ['vi'])
    match = [{ detectedLanguage: 'und', confidence: 0.7 }]
    await assert.rejects(localLanguageOptions('xx'), {reason:'languageUncertain'})
    match = [{ detectedLanguage: 'vi', confidence: 0.96 }]
    modelReady = 'unavailable'
    await assert.rejects(localLanguageOptions('t cần đổi lịch hẹn', 'ja'), {reason:'pairUnavailable'})
    assert.deepEqual(calls.at(-1).expectedOutputs[0].languages, ['ja'])
    modelReady = 'downloadable'
    await assert.rejects(localLanguageOptions('t cần đổi lịch hẹn'), {reason:'pairUnavailable', diagnostic:'model-not-ready'})
    assert.equal(calls.filter(x => x === 'create').length, 1)
    match = null
    await assert.rejects(localLanguageOptions('test'), {reason:'detectorUnavailable'})
  } finally {
    if (savedModel === undefined) delete globalThis.LanguageModel
    else globalThis.LanguageModel = savedModel
    if (savedDetector === undefined) delete globalThis.LanguageDetector
    else globalThis.LanguageDetector = savedDetector
  }
})

test('normalization rejects conflicting language labels, foreign script and mixed polite register', async () => {
  const source = 'I misplaced my keys. Can you help?'
  await assert.rejects(verifyNormalization(JSON.stringify(result(['de', 'Ich habe meine Schlüssel verloren.', ''])),
    source, 'Polite', 'en'), { issue: 'language' })
  await assert.rejects(verifyNormalization(JSON.stringify(result(['en', 'أين أجد حقيبتي الصغيرة اليوم؟', ''])),
    source, 'Polite', 'en'), { issue: 'language' })
  const wording = JSON.stringify(result(['vi', 'Tôi cần mày giúp đóng cửa.', '']))
  await assert.rejects(verifyNormalization(wording, 't cần m giúp đóng cửa', 'Polite', 'vi'), { issue: 'register' })
  assert.equal((await verifyNormalization(wording, 't cần m giúp đóng cửa', 'Casual', 'vi')).language, 'vi')
  assert.equal((await verifyNormalization(JSON.stringify(result(['und', 'Zoe', ''])), 'Zoe')).language, 'und')
  const mixed = 'Merci, please close this door.'
  assert.equal((await verifyNormalization(JSON.stringify(result(['mul', mixed, ''])), mixed)).language, 'mul')
})

test('built normalization and card flows with simulated SDK and DOM', async () => {
  const elements = new Map()
  const windowEvents = new Map()
  const requests = []
  const el = (id) => {
    if (!elements.has(id)) {
      const events = new Map()
      elements.set(id, {
        value: '', textContent: '', dataset: {}, classList: { toggle() {} },
        addEventListener: (name, fn) => events.set(name, fn),
        fire: (name) => events.get(name)({ preventDefault() {} }),
        setCustomValidity() {}, focus() {},
      })
    }
    return elements.get(id)
  }
  const sandbox = createContext({
    document: { getElementById: el, documentElement: {} },
    window: { addEventListener: (name, handler) => windowEvents.set(name, handler) },
    performance, AbortController,
    location: { hostname: '127.0.0.1' }, navigator: { onLine: true },
    FormData: class { get() { return 'Campus' } },
    SIGNALBRIDGE_CONFIG: { apiKey: 'fixture', appId: 'fixture', projectId: 'fixture', localDebug: true },
    pauseCloud: null,
    returnExact: false,
    attest: async () => ({ token: 'fixture' }),
    fixture: (mode, prompt) => {
      const notes = JSON.parse(prompt.split('\n').at(-1).slice(prompt.split('\n').at(-1).indexOf(': ') + 2))
      const normalize = prompt.startsWith('Normalize')
      requests.push({ mode, notes, normalize, prompt })
      if (notes === 'Fail intentionally') throw new Error('Fixture cloud failure')
      if (sandbox.returnExact) return notes
      if (notes === 'How much does the adapter cost?' && mode === 'device') return 'It costs [price].'
      if (notes === 'pls tell Nora I cannot lift more than 4 kg' && mode === 'device') {
        if (normalize) return 'Please tell Nora I cannot lift more than 4 kg.'
        return 'ノラに、4 kg を超える荷物は持てないと伝えてください。'
      }
      if (notes === 'can u tell me where the parcel desk is' && normalize && mode === 'device') {
        return JSON.stringify(result(['en', 'Können Sie mir sagen, wo der Paketschalter ist?', '']))
      }
      const row = cases.get(notes) ?? ['en', notes, '']
      return normalize ? JSON.stringify(result(row)) : 'English card: ' + notes
    },
  })
  const sdk = {
    'firebase-app.js': 'export function initializeApp() { return {} }',
    'firebase-app-check.js': 'export class CustomProvider {}\nexport function initializeAppCheck() { return {} }\nexport function getToken() { return attest() }',
    'firebase-ai.js': `
      export class GoogleAIBackend {}
      export const InferenceMode = {ONLY_IN_CLOUD:'cloud', ONLY_ON_DEVICE:'device'}
      export function getAI() { return {} }
      export function getGenerativeModel(_, { mode }) {
        return { async initializeDeviceModel() {}, async generateContent(prompt, options) {
          if (mode === 'cloud' && globalThis.pauseCloud) await globalThis.pauseCloud(options);
          return { response: { inferenceSource: mode==='device' ? 'on_device' : undefined, text: () => fixture(mode, prompt) } }
        } }
      }`,
  }
  async function load(file) {
    const source = sdk[file] ?? await readFile(new URL('../dist/' + file, import.meta.url), 'utf8')
    return new SourceTextModule(source, {
      context: sandbox,
      importModuleDynamically: async (specifier) => {
        const dependency = await load(specifier.split('/').at(-1))
        await dependency.link(() => { throw new Error('Unexpected dependency') })
        await dependency.evaluate()
        return dependency
      },
    })
  }
  const modules = new Map()
  const entry = await load('main.js')
  await entry.link((specifier) => {
    const name = specifier.split('/').at(-1)
    if (!modules.has(name)) modules.set(name, load(name))
    return modules.get(name)
  })
  await entry.evaluate()
  await setImmediate()

  const draft = (text) => { el('notes').value = text; el('notes').fire('input') }
  const send = () => {
    el('consent').checked = true
    el('consent').fire('change')
    return el('cloud').fire('click')
  }
  for (const [input, [language, output, ambiguity]] of cases) {
    draft(input)
    const previousCalls = requests.length
    await el('normalize').fire('click')
    assert.match(el('normalize-status').textContent, /^On-device AI is unavailable/)
    el('review').fire('click')
    await el('cloud').fire('click')
    el('cancel').fire('click')
    assert.equal(requests.length, previousCalls)
    el('review').fire('click')
    await send()
    assert.equal(el('notes').value, input)
    assert.equal(el('normalized').value, output)
    assert.equal(el('normalization-source').textContent, 'Cloud')
    assert.match(el('normalization-language').textContent, language === 'vi' ? /Vietnamese/ : /English/)
    assert.equal(Boolean(el('normalization-ambiguity').textContent), Boolean(ambiguity))
  }
  el('normalized').value = 'I need physical therapy at 10:30.'
  el('normalized').fire('input')
  el('confirm-normalization').fire('click')
  await el('compose').fire('submit')
  el('review').fire('click')
  assert.equal(el('preview').value, 'I need physical therapy at 10:30.')
  assert.equal(el('consent').checked, false)
  el('consent').checked = true
  el('preview').value += ' Please.'
  el('preview').fire('input')
  assert.equal(el('consent').checked, false)
  await send()
  assert.equal(el('message').textContent, 'English card: I need physical therapy at 10:30. Please.')
  assert.equal(el('source').textContent, 'Cloud')
  assert.equal(el('copy').disabled, false)
  const beforeLocaleChange = requests.length
  el('ui-language').value = 'ar'
  el('ui-language').fire('change')
  assert.equal(sandbox.document.documentElement.dir, 'rtl')
  assert.equal(el('message').textContent, 'English card: I need physical therapy at 10:30. Please.')
  assert.equal(el('notes').value, 'need PT')
  assert.equal(requests.length, beforeLocaleChange)
  el('ui-language').value = 'en'
  el('ui-language').fire('change')
  const beforeUnsupported = requests.length
  el('processing').value = 'device'
  el('processing').fire('change')
  await el('compose').fire('submit')
  assert.equal(el('source').textContent, 'Unavailable')
  assert.match(el('status').textContent, /On-device AI is unavailable/)
  assert.equal(el('gate').hidden, true)
  assert.equal(requests.length, beforeUnsupported)
  el('tone').value = 'Formal'
  el('tone').fire('change')
  assert.equal(el('normalization').hidden, true)
  assert.equal(el('source').textContent, 'Awaiting notes')
  el('output').value = 'ja'
  el('output').fire('change')
  await el('compose').fire('submit')
  el('review').fire('click')
  await send()
  assert.match(requests.at(-1).prompt, /日本語 \(ja\)/)
  assert.match(requests.at(-1).prompt, /Tone: Formal/)
  el('output').value = 'en'
  el('output').fire('change')
  assert.equal(el('source').textContent, 'Awaiting notes')
  draft('I need help today.')
  assert.equal(el('normalization').hidden, true)
  assert.equal(el('normalized').value, '')
  await el('compose').fire('submit')
  el('review').fire('click')
  await send()
  assert.equal(el('message').textContent, 'English card: I need help today.')
  el('processing').value = 'cloud'
  el('processing').fire('change')
  const beforeMode = requests.length
  assert.equal(el('source').textContent, 'Awaiting notes')
  await el('compose').fire('submit')
  assert.equal(el('gate').hidden, false)
  await el('cloud').fire('click')
  assert.equal(requests.length, beforeMode)
  el('cancel').fire('click')
  await el('normalize').fire('click')
  assert.equal(el('gate').hidden, false)
  await send()
  assert.equal(el('normalization-source').textContent, 'Cloud')
  el('confirm-normalization').fire('click')
  el('processing').value = 'device'
  el('processing').fire('change')
  assert.equal(el('normalization-source').textContent, 'Cloud')
  assert.equal(el('normalization').hidden, false)
  assert.equal(requests.length, beforeMode + 1)
  draft('Fail intentionally')
  await el('normalize').fire('click')
  el('review').fire('click')
  await send()
  assert.match(el('normalize-status').textContent, /could not complete/)
  assert.equal(el('normalization').hidden, true)
  sandbox.navigator.onLine = false
  const offlineCalls = requests.length
  await el('compose').fire('submit')
  assert.equal(el('review').hidden, true)
  await el('cloud').fire('click')
  assert.equal(requests.length, offlineCalls)
  assert.ok(requests.every(({ mode }) => mode === 'cloud'))
  sandbox.LanguageModel = { availability: async () => 'available' }
  sandbox.LanguageDetector = { availability: async () => 'available', create: async () => ({
    detect: async text => [{ detectedLanguage: /Paketschalter/u.test(text) ? 'de' : /[\p{Script=Han}\p{Script=Hiragana}]/u.test(text) ? 'ja' : 'en', confidence: 0.99 }],
  }) }
  windowEvents.get('online')()
  await setImmediate()
  draft('pls tell Nora I cannot lift more than 4 kg')
  await el('normalize').fire('click')
  assert.equal(el('normalization-source').textContent, 'On-device')
  assert.match(el('normalization-language').textContent, /English/)
  assert.match(el('normalized').value, /Nora I cannot lift more than 4 kg/)
  el('output').value = 'ja'
  el('output').fire('change')
  await el('compose').fire('submit')
  assert.equal(el('source').textContent, 'On-device')
  assert.match(el('message').textContent, /4 kg/)
  draft('How much does the adapter cost?')
  await el('compose').fire('submit')
  assert.equal(el('source').textContent, 'Unavailable')
  assert.equal(el('copy').disabled, true)
  assert.equal(el('review').hidden, true)
  draft('can u tell me where the parcel desk is')
  await el('normalize').fire('click')
  assert.equal(el('normalization').hidden, true)
  assert.equal(el('notes').value, 'can u tell me where the parcel desk is')
  assert.equal(el('review').hidden, true)
  assert.match(el('normalize-status').textContent, /result that could not be used/)
  assert.ok(performance.getEntriesByName('signalbridge:normalize:device-failure:language').length)
  assert.ok(requests.slice(offlineCalls).every(({ mode }) => mode === 'device'))

  sandbox.navigator.onLine = true
  windowEvents.get('online')()
  el('processing').value = 'cloud'
  el('processing').fire('change')
  draft('Where can I collect my umbrella?')
  await el('compose').fire('submit')
  const beforeFailure = requests.length
  sandbox.attest = async () => { throw new Error('private SDK detail') }
  await send()
  assert.equal(requests.length, beforeFailure)
  assert.match(el('status').textContent, /cloud-app-check:attestation-failed/)
  assert.doesNotMatch(el('status').textContent, /private SDK detail/)
  sandbox.attest = async () => ({ token: 'fixture' })
  sandbox.pauseCloud = async () => { throw { customErrorData: { status: 403 } } }
  await el('compose').fire('submit')
  await send()
  assert.match(el('status').textContent, /cloud-inference:http-403/)

  draft('Can you find the lost coat?')
  await el('compose').fire('submit')
  let release
  let requestOptions
  sandbox.pauseCloud = options => {
    requestOptions = options
    return new Promise(resolve => { release = resolve })
  }
  const inFlight = send()
  await setImmediate()
  assert.equal(el('status').dataset.processing, 'true')
  assert.match(el('status').textContent, /Communication card.*Cloud/i)
  assert.equal(el('cloud').disabled, true)
  assert.equal(requestOptions.timeout, 30000)
  assert.equal(requestOptions.signal.aborted, false)
  el('notes').fire('input')
  el('cancel').fire('click')
  assert.equal(requestOptions.signal.aborted, false)
  const count = requests.length
  await el('cloud').fire('click')
  assert.equal(requests.length, count)
  sandbox.navigator.onLine = false
  windowEvents.get('offline')()
  assert.equal(el('status').dataset.processing, 'false')
  assert.equal(requestOptions.signal.aborted, true)
  draft('This is the replacement draft.')
  sandbox.navigator.onLine = true
  windowEvents.get('online')()
  release()
  await inFlight
  assert.equal(el('consent').checked, false)
  assert.equal(el('source').textContent, 'Awaiting notes')
  assert.equal(el('notes').value, 'This is the replacement draft.')

  sandbox.pauseCloud = null
  draft('Can I return the key tomorrow?')
  await el('compose').fire('submit')
  let attestReady
  sandbox.attest = () => new Promise(resolve => { attestReady = resolve })
  const awaitingAttestation = send()
  const beforeOffline = requests.length
  sandbox.navigator.onLine = false
  windowEvents.get('offline')()
  sandbox.navigator.onLine = true
  windowEvents.get('online')()
  attestReady({ token: 'fixture' })
  await awaitingAttestation
  assert.equal(requests.length, beforeOffline)
  assert.equal(el('status').dataset.processing, 'false')

  el('processing').value = 'device'
  el('processing').fire('change')
  draft('Can you keep the room open?')
  sandbox.returnExact = true
  await el('compose').fire('submit')
  assert.equal(el('message').textContent, el('notes').value)
  assert.equal(el('source').textContent, 'Original notes')
  assert.equal(el('status').textContent, 'Original notes')
  assert.equal(el('status').dataset.processing, 'false')
})
