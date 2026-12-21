// File suffixes are intentionally explicit. A source editor must only claim
// files it can handle, so data files and unrelated previews stay with the host.
export const languages = {
  php: ['php', 'PHP'],
  js: ['javascript', 'JavaScript'],
  cjs: ['javascript', 'JavaScript'],
  mjs: ['javascript', 'JavaScript'],
  ts: ['typescript', 'TypeScript'],
  mts: ['typescript', 'TypeScript'],
  cts: ['typescript', 'TypeScript'],
  jsx: ['javascriptreact', 'JSX'],
  tsx: ['typescriptreact', 'TSX'],
  vue: ['vue', 'Vue'],
  py: ['python', 'Python'],
  pyi: ['python', 'Python'],
  java: ['java', 'Java'],
  cs: ['csharp', 'C#'],
  go: ['go', 'Go'],
  rs: ['rust', 'Rust'],
} as const
export type Language = (typeof languages)[keyof typeof languages][0]

function entry(path: string) {
  const suffix = /\.([a-z]+)$/i.exec(path)?.[1]?.toLowerCase()
  if (suffix && Object.hasOwn(languages, suffix)) return languages[suffix as keyof typeof languages]
}
export const languageFor = (path: string) => entry(path)?.[0]
export const displayName = (path: string) => entry(path)?.[1] ?? ''
export const isWeb = (lang: Language) =>
  lang === 'javascript' ||
  lang === 'javascriptreact' ||
  lang === 'typescript' ||
  lang === 'typescriptreact' ||
  lang === 'vue'
