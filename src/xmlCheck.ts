import { check_xml } from '../wasm/pkg/xml_comparator'

export type XmlCheck = {
  hasDoctype: boolean
  dtdIncomplete: boolean
}

export function checkXml(text: string): XmlCheck {
  return JSON.parse(check_xml(text))
}
