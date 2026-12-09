// A local guard, not an authorization system. Review the release and account first.
import { readFileSync } from 'node:fs'
if (process.env.CI || process.env.WISHLIST_DEPLOY_APPROVED !== 'wishlist.bridge-work.ai') {
  console.error('Deployment blocked: review account, owner, public data, credentials and free-tier limits; then set WISHLIST_DEPLOY_APPROVED=wishlist.bridge-work.ai.')
  process.exit(1)
}
try {
  const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'))
  if (config.name !== 'wishlist' || config.workers_dev !== false || config.preview_urls !== false ||
      config.vars.DATA_REPOSITORY !== 'blackmath88/wishlist' || config.vars.DATA_BRANCH !== 'wishlist-data' ||
      !config.routes?.some(r => r.pattern === 'wishlist.bridge-work.ai' && r.custom_domain === true) ||
      ['ACCESS_TEAM', 'ACCESS_AUD', 'OWNER_EMAIL'].some(k => !config.vars[k] || config.vars[k].includes('REPLACE')) ||
      !config.account_id || config.account_id.includes('REPLACE') || 'GITHUB_TOKEN' in config.vars || config.d1_databases)
    throw Error()
} catch {
  console.error('Deployment blocked: complete the reviewed wishlist configuration; credentials belong in Worker secrets.')
  process.exit(1)
}
