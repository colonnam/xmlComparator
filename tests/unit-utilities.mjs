import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseXmlDocument } from 'slimdom'
import { exclusionTargets, xpathTargets } from '../src/xpathExclusions.ts'
import { serializeXml } from '../src/serializeXml.ts'
import { renderReport, summarizeChanges } from '../src/report.ts'
import { verifyMergedChanges } from '../src/mergeVerification.ts'

test('XPath exclusions return stable element and attribute positions', () => {
  const xml = "<r xmlns:p='urn:p'><p:a id='one'/><p:a id='two'/></r>"
  assert.deepEqual(xpathTargets(xml, "//*[local-name()='a' and @id='two']/@id"), [
    { path: [1], attribute: 'id' }
  ])
  const document = parseXmlDocument(xml)
  const targets = exclusionTargets([...document.getElementsByTagNameNS('urn:p', 'a')])
  assert.deepEqual(targets, [{ path: [0], attribute: null }, { path: [1], attribute: null }])
})

test('serializeXml preserves the declaration and encodes literal carriage returns', () => {
  const original = '<?xml version="1.0"?>\n<r/>'
  const document = parseXmlDocument(original)
  document.documentElement.appendChild(document.createTextNode('a\rb'))
  assert.equal(serializeXml(document, original), '<?xml version="1.0"?>\n<r>a&#13;b</r>')
})

test('report exports preserve readable values and summaries', () => {
  const change = {
    kind: 'modified', path: '/r/node()', after_path: undefined,
    before: '<!--avant-->', after: '<?job après?>', detail: 'Contenu',
    matched_by: null, before_line: 1, after_line: 1,
    before_context: null, after_context: null, before_position: [0],
    after_position: [0], before_offset: 3, after_offset: 3
  }
  const report = { options: { key: '', ignoreWhitespace: true, ignoreComments: false, ignoreAttributes: '', ignoreElements: '', ignoreXPath: '' }, changes: [change] }
  assert.deepEqual(summarizeChanges(report.changes), { elements: 1, operations: 1, toReview: 0 })
  assert.match(renderReport(report, 'json'), /<!--avant-->/)
  assert.match(renderReport(report, 'xml'), /&lt;!--avant--&gt;/)
  assert.match(renderReport(report, 'html'), /&lt;\?job après\?&gt;/)
})

test('merge verification accepts only unselected residual changes', () => {
  const base = {
    kind: 'modified', path: '/r/a[1]/@v', detail: 'Attribut',
    before: '1', after: '2', matched_by: null
  }
  const selected = { ...base }
  const retained = { ...base, path: '/r/b[1]/@v', before: '3', after: '4' }
  verifyMergedChanges([selected, retained], [0], [retained])
  assert.throws(
    () => verifyMergedChanges([selected, retained], [0], [selected]),
    /écart inattendu/
  )
  assert.throws(
    () => verifyMergedChanges([selected, retained], [0], []),
    /changement non sélectionné/
  )
  const spaces = { ...base, path: '/r/node()', detail: 'Texte, commentaire ou ordre du contenu', before: '  | <a> | <c>', after: '<a> |   | <c>' }
  verifyMergedChanges([base, spaces], [0], [
    { ...spaces, before: '  | <a> | <b> | <c>', after: '<a> | <b> |   | <c>' }
  ])
})
