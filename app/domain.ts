import { Schema } from 'effect'

export const categories = ['Sachen', 'Erlebnisse', 'Digitales'] as const
export const contents = Schema.Struct({
  title: Schema.String,
  category: Schema.Literals(categories),
  note: Schema.String,
  provider: Schema.String,
  price: Schema.String,
  currency: Schema.Literals(['CHF', 'USD']),
  cadence: Schema.Literals(['einmalig', 'Monat']),
  buying: Schema.String,
  favorite: Schema.Boolean,
  image: Schema.Literals(['Kategorie', 'Tasse', 'Bewegung', 'Wolke', 'Keins']),
})
export type Draft = typeof contents.Type
export type Wish = Draft & { id: string; archived: boolean }
export const blank: Draft = {
  title: '',
  category: 'Sachen',
  note: '',
  provider: '',
  price: '',
  currency: 'CHF',
  cadence: 'einmalig',
  buying: '',
  favorite: false,
  image: 'Kategorie',
}
export function validate(value: unknown): Draft {
  const draft = Schema.decodeUnknownSync(contents)(value, {
    onExcessProperty: 'error',
  })
  const { provider } = draft
  let url: URL | undefined
  if (provider) {
    try {
      url = new URL(provider)
    } catch {
      throw Error('Bitte eine vollständige Anbieteradresse eingeben.')
    }
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.hash ||
      /(cart|checkout|login|session|token|password|auth)/i.test(
        url.pathname + url.search,
      )
    )
      throw Error(
        'Bitte einen öffentlichen Produktlink ohne Einkaufswagen oder Anmeldung verwenden.',
      )
  }
  const title = draft.title.trim() || url?.hostname || ''
  if (!title || title.length > 120)
    throw Error(
      'Bitte Titel oder Anbieterlink eingeben (Titel max. 120 Zeichen).',
    )
  if (
    draft.note.length > 600 ||
    draft.buying.length > 600 ||
    provider.length > 2048
  )
    throw Error('Notiz oder Link ist zu lang.')
  if (draft.price && !/^\d{1,7}([.,]\d{1,2})?$/.test(draft.price))
    throw Error('Bitte einen gültigen Preis eingeben.')
  return { ...draft, title, price: draft.price.replace(',', '.') }
}
