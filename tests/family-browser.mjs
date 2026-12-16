import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import worker from '../app/worker.ts'

import { createServer } from 'node:http'
const server = createServer()
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
})
const env = {
  FAMILY_PIN: '0123',
  SESSION_SECRET: 'test-only'.repeat(5),
  PIN_LIMIT: { limit: async () => ({ success: true }) },
  DATA_REPOSITORY: 'blackmath88/wishlist',
  DATA_BRANCH: 'wishlist-data',
  GITHUB_TOKEN: 'synthetic',
  ASSETS: {
    fetch: async (req) =>
      new Response(await readFile('public' + new URL(req.url).pathname), {
        headers: { 'content-type': req.url.endsWith('.css') ? 'text/css' : 'text/javascript' },
      }),
  },
}
const original = globalThis.fetch
try {
  globalThis.fetch = async (url) =>
    Response.json(
      url.includes('/contents/')
        ? { sha: 'a'.repeat(40), encoding: 'base64', content: btoa('{"version":1,"wishes":[]}') }
        : { private: true },
    )
  const page = await browser.newPage({ viewport: { width: 320, height: 700 } })
  server.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const origin = 'http://127.0.0.1:' + server.address().port
  server.on('request', async (req, res) => {
    const chunks = []
    for await (const chunk of req) {
      chunks.push(chunk)
    }
    const response = await worker.fetch(
      new Request(origin + req.url, {
        method: req.method,
        headers: req.headers,
        body: chunks.length ? Buffer.concat(chunks) : null,
      }),
      env,
    )
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  })
  await page.goto(origin)
  const pin = page.locator('#pin')
  await pin.waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  for (const code of ['9876', '0123']) {
    await pin.fill(code)
    await Promise.all([
      page.waitForNavigation(),
      page.getByRole('button', { name: 'Liste öffnen' }).click(),
    ])
    if (code === '9876') assert.match(await page.innerText('body'), /stimmt nicht/)
  }
  assert.equal(page.url(), origin + '/')
  assert.equal((await page.reload()).status(), 200)
  assert.equal(await pin.count(), 0)
  assert.equal((await page.goto(origin + '/owner')).status(), 403)
  console.log('Family PIN, mobile width, redirect, reload and owner isolation passed')
} finally {
  server.close()
  globalThis.fetch = original
  await browser.close()
}
