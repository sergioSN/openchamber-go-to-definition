import { Text } from '@codemirror/state'
import { Draft } from '../src/draft.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

test('save acknowledges the exact snapshot and preserves edits made during the write', () => {
  const draft = new Draft(Text.of(['start', '']))
  assert.deepEqual(draft.edit(Text.of(['first', ''])), { dirty: true, edited: true })
  const save = draft.snapshot(true)
  draft.edit(Text.of(['later', '']))
  assert.deepEqual(draft.savedVersion(save.version), { dirty: true, edited: false })
  assert.equal(save.content, 'first\n')
  assert.equal(draft.snapshot(false).content, 'later\n')
  assert.deepEqual(draft.edit(Text.of(['first', ''])), { dirty: false, edited: true })
})

test('switching to source does not mark the draft as saved', () => {
  const draft = new Draft(Text.of(['<?php']))
  draft.edit(Text.of(['<?php', '// test']))
  const snapshot = draft.snapshot(false)
  assert.equal(draft.savedVersion(snapshot.version).dirty, true)
  const save = draft.snapshot(true)
  assert.equal(draft.savedVersion(save.version).dirty, false)
})
