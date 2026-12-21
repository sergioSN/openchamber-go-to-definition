import { analyzeSource } from './navigation/analyze.ts'

self.addEventListener('message', (event: MessageEvent<{ id: number; source: string; path: string }>) => {
  const { id, source, path } = event.data
  try {
    self.postMessage({ id, index: analyzeSource(source, path) })
  } catch {
    self.postMessage({ id, index: null })
  }
})
