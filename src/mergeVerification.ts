import type { Change } from './report'

const withoutPredicates = (path: string) => path.replace(/\[[^\]]*\]/g, '')

function pathsMatch(actual: Change, expected: Change): boolean {
  const actualPaths = [actual.path, actual.after_path].filter((path): path is string => Boolean(path))
  const expectedPaths = [expected.path, expected.after_path].filter((path): path is string => Boolean(path))
  return actualPaths.some(path => expectedPaths.some(other =>
    path === other || withoutPredicates(path) === withoutPredicates(other)
  ))
}

function valueMatches(actual: string | null, expected: string | null): boolean {
  return expected === null || actual === expected
}

function nonElementContent(value: string | null): string | null {
  return value?.split(' | ').filter(part => !/^<Q\{[^}]*\}[^>]+>$|^<[^!/?][^>]*>$/.test(part)).join(' | ') ?? null
}

function changesMatch(actual: Change, expected: Change): boolean {
  if (actual.kind !== expected.kind || actual.detail !== expected.detail || !pathsMatch(actual, expected)) return false
  if (actual.matched_by !== expected.matched_by) return false
  if (expected.kind === 'moved') return true
  if (expected.path.endsWith('/node()')) {
    return valueMatches(nonElementContent(actual.before), nonElementContent(expected.before))
      && valueMatches(nonElementContent(actual.after), nonElementContent(expected.after))
  }
  return valueMatches(actual.before, expected.before) && valueMatches(actual.after, expected.after)
}

export function verifyMergedChanges(original: Change[], selected: number[], remaining: Change[]): void {
  const selection = new Set(selected)
  const unmatched = original.filter((_, index) => !selection.has(index))
  for (const change of remaining) {
    const index = unmatched.findIndex(expected => changesMatch(change, expected))
    if (index === -1) {
      throw new Error(`La copie fusionnée contient un écart inattendu : ${change.path} (${change.kind}). Vérifiez la sélection.`)
    }
    unmatched.splice(index, 1)
  }
  if (unmatched.length) {
    const missing = unmatched[0]
    throw new Error(`La copie fusionnée ne conserve pas un changement non sélectionné : ${missing.path} (${missing.kind}). Vérifiez la sélection.`)
  }
}
