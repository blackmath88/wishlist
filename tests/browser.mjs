import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'

import { chromium } from '@playwright/test'

import { blank } from '../app/domain.ts'

async function main() {
  const dir = await mkdtemp(join(tmpdir(), 'wishlist-browser-'))
  const file = join(dir, 'wishlist.json')
  await writeFile(
    file,
    JSON.stringify({
      version: 1,
      wishes: [
        {
          ...blank,
          id: 'cup',
          title: 'Espressotässli',
          note: 'Für einen guten Espresso im Alltag.',
          buying: 'Preis und Verfügbarkeit beim Anbieter prüfen.',
          favorite: true,
          archived: false,
        },
        {
          ...blank,
          id: 'yoga',
          title: 'Zeit für Bewegung',
          category: 'Erlebnisse',
          note: 'Ein Gutschein für einen ruhigen Moment.',
          price: '270',
          archived: false,
        },
        {
          ...blank,
          id: 'cloud',
          title: 'Ein bisschen Nerdkram',
          category: 'Digitales',
          note: 'Für kleine Apps und Experimente.',
          price: '5',
          currency: 'USD',
          cadence: 'Monat',
          archived: false,
        },
      ],
    }),
  )
  await mkdir('.local/screenshots', { recursive: true })
  const server = spawn(process.execPath, ['app/dev.mjs'], {
    env: { ...process.env, WISHLIST_PORT: '4337', WISHLIST_FILE: file },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let errors = ''
  server.stderr.on('data', chunk => {
    errors += chunk
  })
  let browser
  let checks = 0
  const check = (value, message) => {
    assert.ok(value, message)
    checks++
  }
  try {
    const origin = 'http://127.0.0.1:4337'
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(origin)).ok) break
      } catch {}
      if (server.exitCode !== null) throw Error(errors)
      await setTimeout(100)
    }
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
      args: ['--no-sandbox'],
    })
    const visitor = await browser.newContext()
    const publicPage = await visitor.newPage()
    const consoleErrors = []
    publicPage.on('pageerror', error => consoleErrors.push(error.message))
    for (const width of [1440, 390, 320]) {
      await publicPage.setViewportSize({ width, height: 1000 })
      const response = await publicPage.goto(origin)
      check(response.status() === 200, 'public root loads without auth')
      check((await publicPage.locator('article').count()) === 3, 'three cards')
      check(
        (await publicPage.locator('form,input,a[href^="/owner"]').count()) ===
          0,
        'no owner controls',
      )
      check(
        await publicPage.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        'public has no horizontal overflow',
      )
      check(
        await publicPage
          .locator('img')
          .evaluateAll(images =>
            images.every(image => image.complete && image.naturalWidth > 0),
          ),
        'illustrations loaded',
      )
      await publicPage.screenshot({
        path: `.local/screenshots/public-${width}.png`,
        fullPage: true,
      })
      await publicPage
        .getByRole('link', { name: 'Erlebnisse', exact: true })
        .click()
      check(
        (await publicPage.locator('article').count()) === 1,
        'category filter',
      )
    }
    await publicPage.goto(origin)
    await publicPage.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async () => {
            throw Error('denied')
          },
        },
      }),
    )
    await publicPage.getByRole('button', { name: 'Link kopieren' }).click()
    check(
      (await publicPage.locator('#copied').textContent()).includes(
        'Browserzeile',
      ),
      'clipboard failure fallback',
    )
    await publicPage.goto(origin)
    await publicPage.keyboard.press('Tab')
    check(
      await publicPage
        .getByRole('button', { name: 'Link kopieren' })
        .evaluate(element => element === document.activeElement),
      'keyboard reaches copy control',
    )
    check(
      (await publicPage.goto(origin + '/owner')).status() === 403,
      'visitor cannot open owner',
    )
    const owner = await browser.newContext()
    const page = await owner.newPage()
    await page.goto((await readFile('.local/owner-link.txt', 'utf8')).trim())
    check(new URL(page.url()).pathname === '/owner', 'local owner signs in')
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto(origin + '/owner')
      check(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        'owner no horizontal overflow',
      )
      await page.screenshot({
        path: `.local/screenshots/owner-${width}.png`,
        fullPage: true,
      })
      await page.getByRole('link', { name: '+ Wunsch hinzufügen' }).click()
      check(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        'editor no horizontal overflow',
      )
      await page.screenshot({
        path: `.local/screenshots/editor-${width}.png`,
        fullPage: true,
      })
    }
    await page.getByLabel('Titel', { exact: true }).fill('Browsergeschenk')
    await page.getByLabel('Preis (optional)').fill('wrong')
    await page.getByRole('button', { name: 'Wunsch speichern' }).click()
    check(
      (await page.getByLabel('Titel', { exact: true }).inputValue()) ===
        'Browsergeschenk',
      'invalid draft preserved',
    )
    await page.getByLabel('Preis (optional)').fill('42')
    await page.getByRole('button', { name: 'Wunsch speichern' }).click()
    check(
      new URL(page.url()).search.includes('gespeichert'),
      'real browser POST succeeds',
    )
    await publicPage.goto(origin)
    check(
      (await publicPage
        .getByRole('heading', { name: 'Browsergeschenk', exact: true })
        .count()) === 1,
      'independent visitor sees save',
    )
    const card = page.locator('article').filter({
      has: page.getByRole('heading', { name: 'Browsergeschenk', exact: true }),
    })
    await card.getByRole('link', { name: 'Bearbeiten' }).click()
    const stale = await owner.newPage()
    await stale.goto(page.url())
    await page.getByLabel('Titel', { exact: true }).fill('Aktueller Wunsch')
    await page.getByRole('button', { name: 'Wunsch speichern' }).click()
    await stale.getByLabel('Titel', { exact: true }).fill('Veralteter Entwurf')
    const conflict = stale.waitForResponse(
      response => response.request().method() === 'POST',
    )
    await stale.getByRole('button', { name: 'Wunsch speichern' }).click()
    check((await conflict).status() === 409, 'browser stale save conflicts')
    check(
      (await stale.getByLabel('Titel', { exact: true }).inputValue()) ===
        'Veralteter Entwurf',
      'conflict draft retained',
    )
    await stale.screenshot({
      path: '.local/screenshots/conflict-320.png',
      fullPage: true,
    })
    await page
      .locator('article')
      .filter({
        has: page.getByRole('heading', {
          name: 'Aktueller Wunsch',
          exact: true,
        }),
      })
      .getByRole('button', { name: 'Archivieren' })
      .click()
    await publicPage.goto(origin)
    check(
      (await publicPage
        .getByRole('heading', { name: 'Aktueller Wunsch', exact: true })
        .count()) === 0,
      'archived wish hidden',
    )
    await page.getByRole('link', { name: 'Archiv', exact: true }).click()
    await page.getByRole('button', { name: 'Wiederherstellen' }).click()
    await publicPage.goto(origin)
    check(
      (await publicPage
        .getByRole('heading', { name: 'Aktueller Wunsch', exact: true })
        .count()) === 1,
      'restored wish public',
    )
    await publicPage.emulateMedia({ reducedMotion: 'reduce' })
    check(
      await publicPage.evaluate(
        () => getComputedStyle(document.body).transitionDuration === '0s',
      ),
      'reduced motion',
    )
    check(consoleErrors.length === 0, 'no public page JavaScript errors')
    console.log(
      `Browser acceptance: ${checks} checks passed; screenshots in .local/screenshots (synthetic data).`,
    )
  } finally {
    await browser?.close()
    server.kill('SIGTERM')
  }
}
await main()
