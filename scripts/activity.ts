/**
 * Per-tenant activity from the `ucp_activity` Analytics Engine dataset (written by
 * src/worker.ts). Tenants with no row here had no traffic in the window: dormant.
 *
 *   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... npm run activity [days=30]
 *
 * The token needs Account > Account Analytics > Read.
 */

const days = Number(process.argv[2] ?? 30);
const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
if (!account || !token || !Number.isInteger(days) || days < 1) {
  console.error('usage: CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... npm run activity [days]');
  process.exit(1);
}

const count = (cond: string) => `SUM(if(${cond}, _sample_interval, 0))`;
const sql = `
  SELECT blob1 AS tenant,
         MAX(timestamp) AS last_seen,
         ${count("blob2 = 'wix/dashboard' OR blob2 LIKE 'bigcommerce/%'")} AS dashboard,
         ${count("blob2 LIKE '.well-known/%'")} AS discovery,
         ${count("blob2 IN ('ucp/checkout-sessions', 'acp/checkout_sessions') AND blob3 = 'POST'")} AS sessions,
         ${count("blob2 IN ('ucp/checkout-sessions/:id/complete', 'acp/checkout_sessions/:id/complete') AND double1 < 400")} AS orders,
         ${count('double1 >= 500')} AS errors_5xx
  FROM ucp_activity
  WHERE timestamp > NOW() - INTERVAL '${days}' DAY
  GROUP BY tenant
  ORDER BY last_seen DESC
  FORMAT JSON`;

const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/analytics_engine/sql`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
  body: sql,
});
if (!res.ok) {
  console.error(`${res.status} ${await res.text()}`);
  process.exit(1);
}
const { data } = (await res.json()) as { data: Record<string, unknown>[] };
console.log(`${data.length} active tenants in the last ${days} days`);
console.table(data);
