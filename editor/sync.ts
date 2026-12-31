import { mergeStackJson } from './model'

export { mergeStackJson }

/** The only code that talks to Orca: sends edits, keeps unsaved typing, merges outside writes by ID. */
export function start() {
  const document = orca.document
  if (!document) {
    throw new Error('this file runs as a custom editor')
  }
  return document.session<string>({ merge: mergeStackJson })
}
