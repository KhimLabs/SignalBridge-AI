export function recordTiming(stage: string, start: number) {
  globalThis.performance?.measure('signalbridge:' + stage, { start })
}

export function timedSync<T>(stage: string, run: () => T): T {
  const start = globalThis.performance?.now() ?? 0
  try { return run() }
  finally { recordTiming(stage, start) }
}

export async function timed<T>(stage: string, run: () => Promise<T>): Promise<T> {
  const start = globalThis.performance?.now() ?? 0
  try {
    return await run()
  } finally {
    recordTiming(stage, start)
  }
}
