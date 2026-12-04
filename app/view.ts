import { Effect } from 'effect'
import { renderToString } from 'foldkit/experimental/server'
import type { Html, HtmlBuilder } from 'foldkit/html'

import { type Draft, type Wish, blank, categories } from './domain.ts'

export interface Page {
  mode: 'owner' | 'family' | 'editor' | 'share' | 'error'
  wishes?: readonly Wish[]
  draft?: Draft
  id?: string
  notice?: string
  archive?: boolean
  shareUrl?: string
  hasShare?: boolean
  category?: string
  base?: string
}
export const responseHeaders = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'self'; img-src 'self' data:; script-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
}
// Owner documents submit same-origin forms. Under `no-referrer` Chromium sends
// `Origin: null` on those POSTs and the exact-Origin write check rejects them,
// so owner pages use `same-origin` (no referrer ever leaves the origin). Family
// and error pages keep `no-referrer` because their URL carries the share token.
const ownerModes: ReadonlyArray<Page['mode']> = ['owner', 'editor', 'share']
export const headersFor = (mode: Page['mode']) =>
  ownerModes.includes(mode)
    ? { ...responseHeaders, 'Referrer-Policy': 'same-origin' }
    : responseHeaders
function document(page: Page, h: HtmlBuilder<never>) {
  const a = h.Attribute,
    c = h.Class
  const link = (label: string, path: string, cls = '') =>
    h.a([a('href', path), c(cls)], [label])
  const submit = (title: string, cls = 'button') =>
    h.button([a('type', 'submit'), c(cls)], [title])
  const post = (path: string, label: string) =>
    h.form(
      [a('method', 'post'), a('action', path)],
      [submit(label, 'text-button')],
    )
  const nav = [h.span([c('brand')], ['✳ Wünschki'])]
  if (page.mode === 'owner' || page.mode === 'editor' || page.mode === 'share')
    nav.push(
      h.nav(
        [a('aria-label', 'Verwaltung')],
        [link('Sammlung', '/owner'), link('Teilen ↗', '/owner/share')],
      ),
    )
  const body: Html[] = []
  if (page.notice)
    body.push(h.p([c('notice'), a('role', 'status')], [page.notice]))
  if (page.mode === 'error') {
    body.push(
      h.h1([], ['Dieser Link ist nicht verfügbar.']),
      h.p(
        [],
        ['Bitte die Person, die diese Liste teilt, um einen aktuellen Link.'],
      ),
    )
  } else if (page.mode === 'share') {
    body.push(
      link('← Zur Sammlung', '/owner'),
      h.h1([], ['Liste teilen.']),
      h.p(
        [c('intro')],
        [
          'Wer den Link erhält, kann deine aktuellen Wünsche lesen. Dein Editor bleibt privat.',
        ],
      ),
    )
    if (page.shareUrl)
      body.push(
        h.label(
          [],
          [
            'Familienlink',
            h.input([
              a('readonly', ''),
              a('id', 'family-link'),
              a('value', page.shareUrl),
            ]),
          ],
        ),
        h.button(
          [a('id', 'copy'), a('type', 'button'), c('button')],
          ['Link kopieren'],
        ),
        h.p([a('id', 'copied'), a('role', 'status')]),
      )
    else if (page.hasShare)
      body.push(
        h.p(
          [],
          [
            'Ein Familienlink ist aktiv. Für einen neuen Link kannst du den bisherigen ersetzen.',
          ],
        ),
      )
    body.push(
      post(
        '/owner/share/rotate',
        page.hasShare
          ? 'Neuen Link erstellen (alten ersetzen)'
          : 'Familienlink erstellen',
      ),
    )
    if (page.hasShare)
      body.push(post('/owner/share/revoke', 'Familienlink deaktivieren'))
  } else if (page.mode === 'editor') {
    const d = page.draft ?? blank
    const field = (key: keyof Draft, label: string) =>
      h.label(
        [],
        [
          label,
          h.input([
            a('name', key),
            a('value', String(d[key])),
            a(
              'maxlength',
              key === 'provider' ? '2048' : key === 'title' ? '120' : '600',
            ),
          ]),
        ],
      )
    // Notes allow 600 characters, so they get a multi-line field.
    const area = (key: 'note' | 'buying', label: string) =>
      h.label(
        [],
        [
          label,
          h.textarea([
            a('name', key),
            a('rows', '3'),
            a('maxlength', '600'),
            h.Value(d[key]),
          ]),
        ],
      )
    const options = (
      key: keyof Draft,
      label: string,
      choices: readonly string[],
    ) =>
      h.label(
        [],
        [
          label,
          h.select(
            [a('name', key)],
            choices.map(v =>
              h.option(
                [a('value', v), ...(d[key] === v ? [a('selected', '')] : [])],
                [v],
              ),
            ),
          ),
        ],
      )
    body.push(
      link('← Zur Sammlung', '/owner'),
      h.h1([], [page.id ? 'Wunsch bearbeiten.' : 'Ein neuer Wunsch.']),
      h.form(
        [
          a('method', 'post'),
          a('action', page.id ? '/owner/edit/' + page.id : '/owner/new'),
          c('editor'),
          a('enctype', 'multipart/form-data'),
        ],
        [
          field('title', 'Titel'),
          field('provider', 'Anbieterlink (optional)'),
          area('note', 'Warum ich mir das wünsche'),
          options('category', 'Kategorie', categories),
          h.div(
            [c('money')],
            [
              field('price', 'Preis (optional)'),
              options('currency', 'Währung', ['CHF', 'USD']),
              options('cadence', 'Rhythmus', ['einmalig', 'Monat']),
            ],
          ),
          area('buying', 'Gut zu wissen'),
          h.label(
            [],
            [
              'Eigenes Bild (JPEG oder PNG, bis 96 KB)',
              h.input([
                a('type', 'file'),
                a('accept', 'image/jpeg,image/png'),
                a('name', 'photo'),
              ]),
            ],
          ),
          ...(d.photo
            ? [
                h.label(
                  [c('check')],
                  [
                    h.input([a('type', 'checkbox'), a('name', 'removePhoto')]),
                    'Eigenes Bild entfernen',
                  ],
                ),
              ]
            : []),
          options('image', 'Illustration', [
            'Kategorie',
            'Tasse',
            'Bewegung',
            'Wolke',
            'Keins',
          ]),
          h.label(
            [c('check')],
            [
              h.input([
                a('type', 'checkbox'),
                a('name', 'favorite'),
                ...(d.favorite ? [a('checked', '')] : []),
              ]),
              'Besonders gewünscht',
            ],
          ),
          submit('Wunsch speichern', 'primary'),
        ],
      ),
    )
  } else {
    const isOwner = page.mode === 'owner',
      base = page.base ?? '/owner'
    body.push(
      h.div(
        [c('mast')],
        [
          h.div(
            [],
            [
              h.p(
                [c('kicker')],
                [page.archive ? 'Archiv' : 'Persönliche Wunschliste'],
              ),
              h.h1(
                [],
                [
                  page.archive
                    ? 'Archivierte Wünsche.'
                    : 'Was ich mir wünsche.',
                ],
              ),
              h.p(
                [c('intro')],
                ['Kleine Sachen, gute Erlebnisse und ein bisschen Nerdkram.'],
              ),
            ],
          ),
          ...(isOwner
            ? [link('+ Wunsch hinzufügen', '/owner/new', 'primary')]
            : []),
        ],
      ),
    )
    body.push(
      h.nav(
        [c('filters'), a('aria-label', 'Kategorien')],
        [
          ...['Alle', ...categories].map(category => {
            const q = new URLSearchParams()
            if (category !== 'Alle') q.set('kategorie', category)
            if (page.archive) q.set('archiv', '1')
            return link(
              category,
              base + (q.size ? '?' + q : ''),
              (page.category || 'Alle') === category ? 'selected' : '',
            )
          }),
          ...(isOwner
            ? [
                link(
                  page.archive ? 'Aktive Wünsche' : 'Archiv',
                  page.archive ? '/owner' : '/owner?archiv=1',
                  'archive',
                ),
              ]
            : []),
        ],
      ),
    )
    const wishes = (page.wishes ?? []).filter(
      w => !page.category || w.category === page.category,
    )
    if (!wishes.length)
      body.push(h.p([c('empty')], ['Hier sind gerade keine Wünsche.']))
    body.push(
      h.div(
        [c('cards')],
        wishes.map(w => {
          const name =
            w.image === 'Kategorie'
              ? (
                  {
                    Sachen: 'Tasse',
                    Erlebnisse: 'Bewegung',
                    Digitales: 'Wolke',
                  } as const
                )[w.category]
              : w.image
          return h.keyed('article')(
            w.id,
            [],
            [
              ...(w.photo || name !== 'Keins'
                ? [
                    h.img([
                      a(
                        'src',
                        w.photo || '/art/' + name.toLowerCase() + '.svg',
                      ),
                      a('alt', ''),
                      a('width', '360'),
                      a('height', '200'),
                    ]),
                  ]
                : []),
              h.div(
                [c('card-body')],
                [
                  h.p(
                    [c('meta')],
                    [
                      w.category,
                      ...(w.favorite ? [' · Besonders gewünscht'] : []),
                    ],
                  ),
                  h.h2([], [w.title]),
                  h.p([c('reason')], [w.note]),
                  ...(w.price
                    ? [
                        h.p(
                          [c('price')],
                          [
                            new Intl.NumberFormat('de-CH', {
                              style: 'currency',
                              currency: w.currency,
                            }).format(Number(w.price)) +
                              (w.cadence === 'Monat' ? ' / Monat' : ''),
                          ],
                        ),
                      ]
                    : []),
                  ...(w.buying
                    ? [
                        h.details(
                          [],
                          [
                            h.summary([], ['Gut zu wissen']),
                            h.p([], [w.buying]),
                          ],
                        ),
                      ]
                    : []),
                  ...(w.provider
                    ? [
                        h.a(
                          [
                            a('href', w.provider),
                            a('target', '_blank'),
                            a('rel', 'noreferrer noopener'),
                          ],
                          ['Zum Anbieter ↗'],
                        ),
                      ]
                    : []),
                  ...(isOwner
                    ? [
                        h.div(
                          [c('manage')],
                          [
                            link('Bearbeiten', '/owner/edit/' + w.id),
                            post(
                              '/owner/' +
                                (page.archive ? 'restore' : 'archive') +
                                '/' +
                                w.id,
                              page.archive ? 'Wiederherstellen' : 'Archivieren',
                            ),
                            ...(page.archive
                              ? [
                                  h.details(
                                    [],
                                    [
                                      h.summary([], ['Löschen']),
                                      post(
                                        '/owner/delete/' + w.id,
                                        'Endgültig löschen',
                                      ),
                                    ],
                                  ),
                                ]
                              : []),
                          ],
                        ),
                      ]
                    : []),
                ],
              ),
            ],
          )
        }),
      ),
    )
  }
  return {
    title: 'Wünschki · Was ich mir wünsche',
    lang: 'de-CH',
    body: h.div(
      [],
      [
        h.header([], nav),
        h.main([], body),
        h.footer(
          [],
          ['Wünschki', h.span([], ['Eine persönliche Wunschliste'])],
        ),
      ],
    ),
  }
}
export function render(page: Page, status = 200) {
  return renderToString(
    { init: () => ({ model: page }), view: document },
    { isHydratable: false },
  ).pipe(
    Effect.map(
      r =>
        new Response(
          '<!doctype html><html lang="de-CH"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Wünschki · Was ich mir wünsche</title><link rel="stylesheet" href="/wishlist.css">' +
            (page.mode === 'share'
              ? '<script defer src="/share.js"></script>'
              : '') +
            '</head><body>' +
            r.html +
            '</body></html>',
          { status, headers: headersFor(page.mode) },
        ),
    ),
  )
}
