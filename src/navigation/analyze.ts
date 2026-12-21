import { languageFor } from '../languages.ts'
import { analyzePhp } from '../php.ts'
import type { Index } from '../symbols.ts'
import { Indexer } from './indexer.ts'
import { web } from './web.ts'
import { python } from './python.ts'
import { java } from './java.ts'
import { csharp } from './csharp.ts'
import { rust } from './rust.ts'
import { go } from './go.ts'

export function analyzeSource(source: string, path: string): Index {
  const language = languageFor(path)
  if (!language) return { definitions: [], links: [] }
  if (language === 'php') return analyzePhp(source)
  const indexer = new Indexer(source, language)
  switch (language) {
    case 'python':
      python(indexer)
      break
    case 'go':
      go(indexer)
      break
    case 'rust':
      rust(indexer)
      break
    case 'java':
      java(indexer)
      break
    case 'csharp':
      csharp(indexer)
      break
    default:
      web(indexer)
  }
  return indexer.finish()
}
