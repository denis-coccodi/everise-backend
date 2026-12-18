---
title: Market History
parent: Features
nav_order: 4
---

# Market History

Frontend: [Market History](/docs/frontend/features/market-history.html). Players' guide: [site guide](/guide/).

One item's price over time on every world of a region, a line per world, so a player can see where it sells for least. Reading prices costs Universalis and XIVAPI requests and storage writes, so the history and the item search are for members; the regions and icons are open.

## Items (XIVAPI)

- `GET /api/market/items?search=` searches the items that have a market board category.
- `GET /api/market/items/:id` reads one back, for a shared link.
- `GET /api/market/icons/:id` serves the high-resolution icon, edge-cached.

## Prices (Universalis)

`GET /api/market/history?item=<id>&region=<europe|north-america|japan|oceania>&quality=all|nq|hq&from=<YYYY-MM-DD>` answers each world's days with sales: `{day, median, min, max, sales, quantity}`.

- `from` defaults to 30 days ago, and never goes before late October 2022, where Universalis' data starts.
- `median` is the middle price per unit, so a few sales at silly prices don't sway it.

## MarketHistoryHub

One Durable Object per item and region (`MARKET`, named `<region>:<item id>`).

**Storage:**

- **A row per world and month** in `history_months`, holding every day of that month as JSON (all/NQ/HQ median, min, max, sales, units).
- The free plan counts rows, not size, so a busy item's whole European history (about 22,000 world-days) is about 770 rows.
- What's still to read is in `history_gaps` and `history_state`. Kept days are never deleted.

**Reading:**

- **Only the days asked for are read.** The first request reads every world's last 30 days. An earlier `from` reads only the older days. Once the newest days are 15 minutes old, the next request reads the days since then.
- **World by world.** Universalis merges a region slowly and often times out (504); a single world answers in well under a second.
  - Each read is one world's window: at most 10,000 sales, whole days only.
  - The window starts at 90 days, doubles while reads come back under a quarter full, and halves when one fills up.
- **Alarms read the rest.** The object's own alarm reads 8 worlds at a time (Universalis allows 8 connections), 4 steps per alarm.
  - Meanwhile the answer says `complete: false` and `readBackTo`, and the page asks again every 2 seconds.
  - An alarm fires only while there's work, which the cron can't do.
- **Failures:**
  - a world Universalis fails for keeps its gap and is retried on the next step, while the other worlds are answered;
  - an alarm retries 15 seconds later;
  - a first request where nothing could be read answers 502.

## Free-plan budget

The tightest limit is 100,000 SQLite rows written per day, account-wide.

- A first look at an item writes about one row per world.
- A repeat look reads each world at most every 15 minutes.
- Only widening the range writes more.

## Cheapest listings now

`GET /api/market/listings?item=&region=&quality=` answers the region's 5 cheapest current listings, from one quick Universalis request. Nothing is stored; the browser caches the answer for a minute.

## Market alerts (being built)

Behind the `market-alerts` flag: on staging only; in production nothing answers and nothing is checked yet. The site has no page for them yet.

An alert is an item, the most the member would pay per unit (1 to 999,999,999 gil), a quality (`all`, `nq` or `hq`; `hq` only for items that come in it), the places to look and whether to email too.

- **Places:** any mix of regions (by id, `europe`), data centres (`Light`) and worlds (`Odin`), at most 10, since members can travel between data centres and regions. Each place counts once.
- **At most 5 a member.** The ids are kept in a capped list (`marketAlertSlots`, one per member), taken before the alert is written, so alerts added at the same moment can't pass the limit.
- **Paused:** an alert that went off waits for the price to go back above its amount (`paused`, with the listing that set it off in `lastHit`). Changing an alert starts it over.

Endpoints (members only):

- `GET /api/market/alerts`: the member's alerts, the oldest first, with `limits` (alerts and places) for the page's form.
- `POST /api/market/alerts` `{alert: {item, maxPrice, quality?, places, email?}}`: 201 with the alert. The item's name and icon are kept with it, read from XIVAPI.
- `PUT /api/market/alerts/:id` `{alert: {maxPrice, quality?, places, email?}}`: changes everything but the item.
- `DELETE /api/market/alerts/:id`: 204. Someone else's alert answers 404, as a missing one does.

Deleting a member deletes their alerts.

### Checking the prices (the cron)

`src/market/market-alert-checks.ts`, on every cron run (every 2 minutes), one run at a time (a lease in `marketAlertChecks`):

- **Reading:** the alerts' places are read per place and quality: one Universalis request (`/api/v2/<place>/<ids>?listings=1`) for every item the alerts look for there, 100 items a request. Each is read again every 10 minutes, the stalest first, at most 8 requests a run, since a run may make 50 outbound requests, shared with the cron's other jobs. The cheapest listing of each item is kept in `marketAlertChecks` (`prices`) between runs.
- **Deciding:** an alert takes the cheapest listing of all its places. At or below its price, it goes off: `paused` and `lastHit` are set, and the member hears. Once every place is read above the price (or nobody lists the item), it's re-armed.
- **Only on fresh prices:** a place whose prices are over 20 minutes old (Universalis failing) decides nothing, so an alert neither goes off nor re-arms on old prices.
- **At most 3 alerts go off a run;** the others go off on the next run, from the same prices.

What the member hears:

- **A notification** (`market-alert`): the item, the listing's price, quantity and world, and the alert's price then. See [Notifications](notifications-and-live.md).
- **An email**, when the alert asks for one and the member's address is confirmed: the same, with a link to the item's prices in the world's region. A failed email is logged, not retried.

