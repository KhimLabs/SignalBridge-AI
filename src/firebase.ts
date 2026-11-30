import { acceptResponse, canSendCloud, checkCard, InvalidCard, rewritePrompt } from './rewrite.ts'
import type { Context } from './rewrite.ts'
import { detectLocalLanguage, localLanguageOptions, LocalInferenceError, normalizationPrompt, optionalDetection, UnreliableNormalization, verifyNormalization } from './normalize.ts'
import type { NormalizedText } from './normalize.ts'
import { timed, timedSync } from './timing.ts'
import type { Language, Tone } from './languages.ts'
import { localeMatch } from './languages.ts'

// Firebase publishes its modular browser SDK on gstatic. Keep all three modules
// at the same documented release so they share the same Firebase app registry.
const SDK_ROOT = 'https://www.gstatic.com/firebasejs/13.3.0/'
const runtime = (globalThis as typeof globalThis & {
  SIGNALBRIDGE_CONFIG?: Readonly<{
    apiKey: string
    projectId: string
    appId: string
    siteKey: string
    localDebug: boolean
  }>
}).SIGNALBRIDGE_CONFIG
const config = {
  apiKey: runtime?.apiKey,
  projectId: runtime?.projectId,
  appId: runtime?.appId,
}
export const configured = Boolean(config.apiKey && config.projectId && config.appId)
const siteKey = runtime?.siteKey
export const localDebug = runtime?.localDebug === true &&
  ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
export const cloudConfigured = configured && Boolean(siteKey || localDebug)

interface FirebaseResponse {
  readonly inferenceSource?: string
  readonly candidates?: ReadonlyArray<{ finishReason?: string }>
  text(): string
}
interface FirebaseModel {
  initializeDeviceModel(progress: (fraction: number) => void): Promise<unknown>
  generateContent(prompt: string, options?: { signal?: AbortSignal; timeout?: number }): Promise<{
    response: FirebaseResponse
  }>
}

const cloudTimeoutMs = 30_000

interface FirebaseModules {
  app: { initializeApp(options: typeof config): object }
  appCheck: {
    initializeAppCheck(app: object, options: { provider: object; isTokenAutoRefreshEnabled?: boolean }): object
    getToken(instance: object): Promise<{ token: string }>
    ReCaptchaEnterpriseProvider: new (key: string) => object
    CustomProvider: new (options: { getToken(): Promise<never> }) => object
  }
  ai: {
    GoogleAIBackend: new () => object
    InferenceMode: { ONLY_ON_DEVICE: string; ONLY_IN_CLOUD: string }
    getAI(app: object, options: { backend: object }): object
    getGenerativeModel(ai: object, options: {
      mode: string
      onDeviceParams?: { createOptions: Awaited<ReturnType<typeof localLanguageOptions>> }
      inCloudParams?: { model: string; generationConfig: { maxOutputTokens: number } }
    }): FirebaseModel
  }
}

export type CardResult = { text: string; source: 'on_device' | 'in_cloud' }

async function validateCardResponse(response: FirebaseResponse, source: CardResult['source'], notes: string,
  context: Context, output: Language = 'en'): Promise<CardResult> {
  assertComplete(response)
  const text = checkCard(acceptResponse(source, response), notes, context, output)
  if ((text.match(/\p{L}/gu)?.length ?? 0) >= 24) {
    const match = await detectLocalLanguage(text).catch(() => undefined)
    if (match && match.confidence >= 0.95 &&
      (localeMatch(match.detectedLanguage) ?? match.detectedLanguage) !== output) {
      throw new InvalidCard('The card does not appear to be in the requested language.')
    }
  }
  // acceptResponse rejects missing or conflicting provenance for local inference.
  // Only the cloud-only SDK route can omit the source without ambiguity.
  return { text, source: response.inferenceSource === 'on_device' ? 'on_device' : 'in_cloud' }
}

function assertComplete(response: FirebaseResponse) {
  const finish = response.candidates?.[0]?.finishReason
  if (finish && finish !== 'STOP' && finish !== 'FINISH_REASON_UNSPECIFIED') {
    const diagnostic = finish === 'MAX_TOKENS' ? 'output-limit' : finish === 'SAFETY' ? 'model-safety' : 'incomplete-response'
    throw new InvalidCard('The model did not finish the card.', diagnostic)
  }
}

async function inferenceStage<T>(stage: string, run: () => Promise<T>): Promise<T> {
  try { return await timed(stage, run) }
  catch (error) {
    const failure = error as { name?: string; code?: string; customErrorData?: { status?: number } } | null
    const status = failure?.customErrorData?.status
    const diagnostic = error instanceof InvalidCard || error instanceof LocalInferenceError ? error.diagnostic :
      error instanceof UnreliableNormalization ? error.issue :
      failure?.name === 'AbortError' ? 'aborted' :
      failure?.name === 'TimeoutError' ? 'timeout' :
      typeof status === 'number' && Number.isInteger(status) && status >= 400 && status <= 599 ? 'http-' + status :
      failure?.code === 'fetch-error' ? 'network-or-timeout' : 'sdk-error'
    const tag = stage + ':' + diagnostic
    performance.mark('signalbridge:failure:' + tag)
    throw new LocalInferenceError(error instanceof LocalInferenceError ? error.reason :
      error instanceof InvalidCard || error instanceof UnreliableNormalization ? 'badResult' : 'failed', tag)
  }
}

let pending: Promise<InferenceClient> | undefined

export function loadInference(): Promise<InferenceClient> {
  if (!configured) return Promise.reject(new Error('Firebase setup is missing. See the README.'))
  pending ??= initialize().catch((error: unknown) => {
    pending = undefined
    throw error
  })
  return pending
}

async function loadModule<T>(file: string): Promise<T> {
  return import(SDK_ROOT + file) as Promise<T>
}

async function initialize(): Promise<InferenceClient> {
  const [appSdk, appCheck, ai] = await Promise.all([
    loadModule<FirebaseModules['app']>('firebase-app.js'),
    loadModule<FirebaseModules['appCheck']>('firebase-app-check.js'),
    loadModule<FirebaseModules['ai']>('firebase-ai.js'),
  ])
  const app = appSdk.initializeApp(config)
  if (localDebug) {
    Object.assign(globalThis, { FIREBASE_APPCHECK_DEBUG_TOKEN: true })
  }
  const attestation = siteKey || localDebug
    ? appCheck.initializeAppCheck(app, {
      // In debug mode the SDK uses a registered browser token in place of reCAPTCHA.
      provider: localDebug
        ? new appCheck.CustomProvider({
            async getToken() { throw new Error('Use a registered Firebase App Check debug token.') },
          })
        : new appCheck.ReCaptchaEnterpriseProvider(siteKey!),
      isTokenAutoRefreshEnabled: false,
    }) : undefined
  const service = ai.getAI(app, { backend: new ai.GoogleAIBackend() })
  const local = ai.getGenerativeModel(service, { mode: ai.InferenceMode.ONLY_ON_DEVICE })
  const cloud = cloudConfigured ? ai.getGenerativeModel(service, {
    mode: ai.InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: { model: 'gemini-3.5-flash-lite', generationConfig: { maxOutputTokens: 350 } },
  }) : undefined

  let localReady: Promise<unknown> | undefined
  async function generateCloud(preview: string, approved: boolean, prompt: string, task: string, signal?: AbortSignal) {
    if (!cloud || !attestation || !canSendCloud(preview, approved, navigator.onLine)) {
      throw new LocalInferenceError('failed', 'cloud-consent-or-connectivity')
    }
    await inferenceStage(task + ':cloud-app-check', async () => {
      signal?.throwIfAborted()
      try { await appCheck.getToken(attestation) }
      catch { throw new LocalInferenceError('failed', 'attestation-failed') }
    })
    if (signal?.aborted || !navigator.onLine) throw new LocalInferenceError('offline', 'cloud-interrupted-before-send')
    return inferenceStage(task + ':cloud-inference', () => cloud.generateContent(prompt, { signal, timeout: cloudTimeoutMs }))
  }
  let languageModel: { key: string; model: FirebaseModel } | undefined
  async function deviceForLanguage(notes: string, task: 'card' | 'normalize', output?: Language) {
    const createOptions = await timed(task + ':device-language', () => localLanguageOptions(notes, output))
    const key = JSON.stringify(createOptions)
    if (languageModel?.key !== key) {
      const model = ai.getGenerativeModel(service, {
        mode: ai.InferenceMode.ONLY_ON_DEVICE,
        onDeviceParams: { createOptions },
      })
      await timed(task + ':device-initialize', () => model.initializeDeviceModel(() => {}))
      languageModel = { key, model }
    }
    return { model: languageModel.model, outputLanguage: createOptions.expectedOutputs[0]?.languages[0] }
  }
  return {
    async local(notes, context, progress, tone, output, onGenerating) {
      const prompt = timedSync('card:device-prompt', () => rewritePrompt(notes, context, tone, output))
      if (output && output !== 'en') {
        const { model } = await deviceForLanguage(notes, 'card', output)
        onGenerating?.()
        const { response } = await inferenceStage('card:device-inference', () => model.generateContent(prompt))
        return inferenceStage('card:device-validation', () => validateCardResponse(response, 'on_device', notes, context, output))
      }
      // This runs directly inside the click that started the local rewrite.
      localReady ??= inferenceStage('card:device-initialize', () => local.initializeDeviceModel(progress))
      try {
        await localReady
      } catch (error) {
        localReady = undefined
        throw error
      }
      onGenerating?.()
      const { response } = await inferenceStage('card:device-inference', () => local.generateContent(prompt))
      return inferenceStage('card:device-validation', () => validateCardResponse(response, 'on_device', notes, context, output))
    },
    async cloud(preview, context, approved, tone, output, signal) {
      const prompt = timedSync('card:cloud-prompt', () => rewritePrompt(preview, context, tone, output))
      const { response } = await generateCloud(preview, approved, prompt, 'card', signal)
      return inferenceStage('card:cloud-validation', () => validateCardResponse(response, 'in_cloud', preview, context, output))
    },
    async normalizeLocal(notes, tone) {
      let stage = 'initialize'
      try {
        const { model, outputLanguage } = await deviceForLanguage(notes, 'normalize')
        stage = 'prompt'
        const prompt = timedSync('normalize:device-prompt', () => normalizationPrompt(notes, tone, outputLanguage))
        stage = 'inference'
        const { response } = await timed('normalize:device-inference', () => model.generateContent(prompt))
        stage = 'response'
        return await timed('normalize:device-validation', () => {
          assertComplete(response)
          return verifyNormalization(acceptResponse('on_device', response), notes, tone, outputLanguage)
        })
      } catch (error) {
        const reason = stage === 'response' ? 'badResult' : 'failed'
        const diagnosed = error instanceof LocalInferenceError ? error :
          new LocalInferenceError(reason, error instanceof UnreliableNormalization ? error.issue : stage)
        globalThis.performance?.mark('signalbridge:normalize:device-failure:' + diagnosed.diagnostic)
        throw diagnosed
      }
    },
    async normalizeCloud(preview, approved, tone, signal) {
      const prompt = timedSync('normalize:cloud-prompt', () => normalizationPrompt(preview, tone))
      const detected = timed('normalize:cloud-source-language', () => optionalDetection(preview))
      const { response } = await generateCloud(preview, approved, prompt, 'normalize', signal)
      return inferenceStage('normalize:cloud-validation', async () => {
        assertComplete(response)
        return verifyNormalization(acceptResponse('in_cloud', response), preview, tone, undefined, detected)
      })
    },
  }
}

export interface InferenceClient {
  normalizeLocal(notes: string, tone?: Tone): Promise<NormalizedText>
  normalizeCloud(preview: string, approved: boolean, tone?: Tone, signal?: AbortSignal): Promise<NormalizedText>
  local(notes: string, context: Context, progress: (fraction: number) => void, tone?: Tone, output?: Language,
    onGenerating?: () => void): Promise<CardResult>
  cloud(preview: string, context: Context, approved: boolean, tone?: Tone, output?: Language, signal?: AbortSignal): Promise<CardResult>
}
