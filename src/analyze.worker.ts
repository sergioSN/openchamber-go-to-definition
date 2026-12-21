import { analyzePhp } from './php.ts'

self.addEventListener('message', (event: MessageEvent<{ id: number; source: string }>) => {
  const { id, source } = event.data
  try {
    self.postMessage({ id, index: analyzePhp(source) })
  } catch {
    self.postMessage({ id, index: null })
  }
})
