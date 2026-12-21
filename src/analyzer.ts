import type { Index } from './symbols.ts'

// The SDK serves the editor in an opaque sandbox. Embed the bundled worker so
// that it needs neither CORS nor an additional network capability.
declare const ANALYSIS_WORKER: string

type Job = { resolve: (index: Index) => void; reject: (error: Error) => void; timer: number }
export class AnalysisFailed extends Error {}

export class Analyzer {
  private worker?: Worker
  private jobs = new Map<number, Job>()
  private nextId = 0

  private start() {
    const url = URL.createObjectURL(new Blob([ANALYSIS_WORKER], { type: 'text/javascript' }))
    try {
      const worker = new Worker(url)
      worker.onmessage = ({ data }: MessageEvent<{ id: number; index: Index | null }>) => {
        const job = this.jobs.get(data.id)
        if (!job) return
        this.jobs.delete(data.id)
        clearTimeout(job.timer)
        if (data.index) job.resolve(data.index)
        else job.reject(new AnalysisFailed())
      }
      worker.onerror = () => this.dispose()
      return worker
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  analyze = (source: string, path: string): Promise<Index> => {
    if (source.length > 2_000_000) return Promise.reject(new AnalysisFailed())
    return new Promise((resolve, reject) => {
      const worker = (this.worker ??= this.start())
      const id = this.nextId++
      const timer = window.setTimeout(() => this.dispose(), 5000)
      this.jobs.set(id, { resolve, reject, timer })
      worker.postMessage({ id, source, path })
    })
  }

  dispose() {
    this.worker?.terminate()
    this.worker = undefined
    for (const job of this.jobs.values()) {
      clearTimeout(job.timer)
      job.reject(new AnalysisFailed())
    }
    this.jobs.clear()
  }
}
