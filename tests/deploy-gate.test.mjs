import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
const guard = new URL('../scripts/confirm-deploy.mjs', import.meta.url).pathname
const config = {
  name: 'wishlist',
  account_id: 'account',
  workers_dev: false,
  preview_urls: false,
  routes: [{ pattern: 'wishlist.bridge-work.ai', custom_domain: true }],
  vars: {
    DATA_REPOSITORY: 'blackmath88/wishlist',
    DATA_BRANCH: 'wishlist-data',
    ACCESS_TEAM: 'team',
    ACCESS_AUD: 'aud',
    OWNER_EMAIL: 'owner@example.test',
  },
}
const run = (env = {}, value = config) => {
  const cwd = mkdtempSync(join(tmpdir(), 'wishlist-guard-'))
  writeFileSync(join(cwd, 'wrangler.jsonc'), JSON.stringify(value))
  return spawnSync(process.execPath, [guard], { cwd, env, encoding: 'utf8' })
    .status
}
test('no deployment without approval', () => assert.equal(run(), 1))
test('approved complete config passes local gate only', () =>
  assert.equal(run({ WISHLIST_DEPLOY_APPROVED: 'wishlist.bridge-work.ai' }), 0))
test('CI deployment blocked', () =>
  assert.equal(
    run({ CI: 'true', WISHLIST_DEPLOY_APPROVED: 'wishlist.bridge-work.ai' }),
    1,
  ))
test('missing identity, wrong route and inline credential blocked', () => {
  for (const value of [
    { ...config, account_id: '' },
    { ...config, routes: [] },
    { ...config, vars: { ...config.vars, GITHUB_TOKEN: 'synthetic' } },
  ])
    assert.equal(
      run({ WISHLIST_DEPLOY_APPROVED: 'wishlist.bridge-work.ai' }, value),
      1,
    )
})
