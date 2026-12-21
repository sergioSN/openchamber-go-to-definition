import type { Text } from '@codemirror/state'

/** Only the document supplied by onFileOpen can enter a host snapshot.
 * CodeMirror Text values are immutable, so an in-flight save can acknowledge
 * its exact revision even when the user has already made another edit.
 */
export class Draft {
  private saved: Text
  private pending = new Map<string, Text>()
  private revision = 0
  doc: Text

  constructor(doc: Text) {
    this.saved = this.doc = doc
  }

  edit(doc: Text) {
    this.doc = doc
    this.revision++
    return { dirty: !doc.eq(this.saved), edited: true }
  }

  snapshot(save: boolean) {
    const version = String(this.revision)
    if (save) {
      this.pending.set(version, this.doc)
      if (this.pending.size > 12) this.pending.delete(this.pending.keys().next().value!)
    }
    return { version, content: this.doc.toString() }
  }

  savedVersion(version: string) {
    const saved = this.pending.get(version)
    if (saved) this.saved = saved
    this.pending.delete(version)
    return { dirty: !this.doc.eq(this.saved), edited: false }
  }
}
