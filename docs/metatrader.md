# MetaTrader (MT4 and MT5)

Replaces the old Brokers panel in Settings. Two ways in.

**Import reports** (every plan). The user saves a history report (MT5: History > Report, HTML or CSV; MT4: Account History > Save as Detailed Report) and uploads it. Select up to five reports (1.5 MB each), review their account and broker time offset, then confirm the trades are yours. The app reads them one at a time and shows each result. Failed files or files with trades over the monthly limit stay selected for retry. `backend/src/metatrader-parse.js` reads each report. Free accounts can bring in `FREE_MT_IMPORTS_PER_MONTH` (25, in `billing-config.js`) new trades per calendar month (UTC); Pro and Mentor have no cap. Re-importing the same trades does nothing (keyed on account and ticket).

**View report only** reads one selected report without reading or writing the journal. Dates follow the file’s clock. It shows closed positions and cash by currency; when the report explicitly states an account balance or net P&L, it shows those separately. The balance is the amount printed in the file, not a live feed. No trade records, analytics, or live sync settings are changed.

After a complete report import, Dashboard automatically shows the latest file’s explicitly reported net P&L for the full report period. A duplicate-free re-import can save this summary when an older import did not. No file selection is needed on Dashboard. The statement figure is separate from the journal totals shown below it and is not a current balance. Without a saved statement, the headline uses journal cash before charges, R when no cash is available, or a blank amount when neither is known.

**Live sync** (Pro and Mentor). In Settings > MetaTrader choose **Connect MT5** to pair a signed-in MT5 desktop terminal. The bridge uses a short-lived one-time code and saves the connection token automatically. Existing MT4 and MT5 manual-token connections continue to work; there is no need to reconnect them. MT4 still uses the legacy manual setup.

Every bridge sends only closed trades to `POST /api/metatrader/ingest` with `Authorization: Bearer <token>`. Connection tokens are stored as SHA-256 hashes on the server, revocable, and limited to 3 active terminals per LedgerLine account. No bridge asks for a broker or investor password. If a paid plan lapses (after the 3-day grace), the endpoint returns 403 `needs_plan`; previously imported trades stay.

Rules worth knowing
- Closed trades are saved even when their stop is missing or unusable. Their R stays unavailable and is excluded from R-based statistics. A trade must still be fully closed and have valid history data to be imported.
- Before importing, Settings shows each report's account and asks for one ownership confirmation for the selected files. It suggests a saved broker UTC offset where known and otherwise asks for the report server offset. First and last trade times are previewed in the device time zone. Viewing a report on its own still does not save anything. The live bridge still uses its broker-server UTC offset. Journal display time zones can shift the hour or day. Time zone does not determine import eligibility.
- Live sync (MT5) reads the whole account history on first start (DaysBack, default 3650). Both MT5 bridges send batches of up to 25 (30 second timeout, so a long history loads in steps) and retry from the previous window after a failed send; the server deduplicates already saved trades. Close By exits count as closures. Live sync (MT5) groups every deal that shares a `DEAL_POSITION_ID` into one trade: volume-weighted entry and exit, total volume, summed commission, stop and target from the opening order. A position is eligible only when fully closed; resends are deduplicated. A position that reversed in one deal (`DEAL_ENTRY_INOUT`) is skipped and logged in the Experts tab. A closed deal triggers a send within about 3 seconds (`OnTradeTransaction`); a timer every `EverySeconds` is the safety net. MT4 has no positions, so each partial close is its own ticket and its own trade.
- The duplicate key is account plus position (ticket). Named reports and live sync use the same key. For CSV exports with an account or login column, LedgerLine uses the account on that row. If the export includes both MT5 position and order/deal columns, LedgerLine uses the position ID. Files that lack the account cannot be reliably reconciled across sources by timestamps alone; prefer the MT5 HTML report with its account header if you also use live sync. Re-uploading the original report can match and correct the key on an exact older import without deleting a journal row. It does not automatically remove already saved duplicates. It does not include the broker server, so two brokers that reuse an account number would collide; this was kept so trades imported earlier do not import twice.
- The bridges never place, modify or close orders and never touch passwords. The new bridge is distributed as source until a real MetaEditor build has been verified on a demo terminal.
- Import saves closed positions only. When available it keeps the broker-reported profit, commission, swap, fees and taxes with the account currency, separately from R. Trade History and Journal show reported amounts privately; Dashboard lists reported profit before separate charges by currency, only for trades with those figures. Missing values stay blank and unsupported or unspecified currency is not assumed.
- Private Trade History shows the recorded source and exports it with the close and import times. It does not export broker account numbers, connection tokens, or ticket references. 'Not recorded' means the source cannot be established from the saved trade.
- After migration 084, re-upload an earlier report to fill missing broker details on matching saved trades without creating duplicates or using a new monthly import slot. Older bridge builds still work; recompile the updated source to send broker amounts on future syncs. The new source has not been compiled in MetaEditor here.

Monthly limits on the analysis tools (server side, `workspace.js` `spend()` and `usage()`; numbers in `billing-config.js` `FEATURE_LIMITS`, `AI_TOKENS` and `FREE_MT_IMPORTS_PER_MONTH`). Nothing is locked: every account can open Trade replay, Mistake lab and Ask your journal. Per calendar month (UTC):

| Tool | Free | Pro | Mentor |
|---|---|---|---|
| Trade replay (replays opened) | 5 | 150 | 1,000 |
| Mistake lab (new tags; editing a tag is free) | 5 | 300 | 2,000 |
| Ask your journal (questions) | 5 | 300 | 2,000 |
| AI trade review | 2 | 60 | 400 |
| AI habit insight | 2 | 60 | 400 |
| MetaTrader report import | 25 trades | no cap | no cap |
| MetaTrader live sync | not included | included | included |

AI token wallet (shared by Ask your journal, AI trade review and AI habit insight; `usage-limits.js` `tokenState()`):
- Free: 20,000 tokens a day, refilling at midnight IST.
- Pro: 600,000 tokens a month, and no more than 40,000 in any rolling hour (the cooldown; the message says how many minutes until it frees up).
- Mentor: 3,000,000 tokens a month, 150,000 an hour.

Past a limit the API answers 403 with `reason: 'limit'` (tool count) or 429 with `reason: 'tokens'` (wallet). A failed AI call is never charged. The billing page shows every meter, and its comparison table is built from the same config, so copy and enforcement cannot drift apart (a test checks the landing page and `plans.ts` too).

## Connect MT5: install, allow, pair

1. **Install.** Download `LedgerlineMT5.mq5`. In MT5 desktop go to **File > Open Data Folder**, open `MQL5/Experts`, and put the file there. Open it in MetaEditor and compile (F7). In MT5 refresh **Navigator > Expert Advisors** and attach **LedgerlineMT5** to a chart. Keep live trading disabled for this Expert Advisor. If another LedgerLine bridge is attached for the same account, keep just the bridge you want to use.
2. **Allow once.** In MT5 open **Tools > Options > Expert Advisors**, check **Allow WebRequest for listed URL**, and add `https://ledgerline.ledgerline-team.workers.dev`. This is a manual permission inside MT5; LedgerLine cannot enable it for you. Select **OK**. Do not paste an API path into the allowlist or change this bridge's destination. Leave global Algo Trading and other permission settings as they are for any other EAs.
3. **Pair.** Generate a code in Settings > MetaTrader. In MT5, attach **LedgerlineMT5** from **Navigator > Expert Advisors** to a chart, or open its properties if already attached. In this EA’s **Common** tab, leave **Allow Algo Trading**, **Allow modification of Signals settings**, and **Allow DLL imports** off if shown. Paste the code into **Inputs > PairingCode** and select **OK** within 10 minutes. The code works once. The bridge exchanges it via HTTPS for a normal connection token, stores it in the per-terminal `MQL5/Files/LedgerLine` folder for this account and broker server, then sends an empty check-in before sending trades. Keep this folder private; the local credential is not encrypted, is not shared between terminals, and should not be sent to support or backed up in a shared folder. Revoke a lost credential in LedgerLine, not just by deleting its local file.

Keep MT5 desktop open and signed in. The MT5 mobile app does not support this bridge. `Terminal connected` means an authenticated check-in arrived, not that a trade was imported. `First trade imported` means a new closed trade from this terminal was actually saved, even if R is unavailable. A duplicate does not count. The bridge reads the whole account history on start using the existing closed-position import rules; the first newly saved trade may be historical.

If setup stalls, verify the chart still has the Expert Advisor attached, that MT5 is signed in, and that the address and WebRequest checkbox match step 2. Check MT5's **Experts** tab for a short diagnostic (no token or response body is logged). Get a fresh pairing code if the old one expired, was consumed, or the connection was revoked. If the terminal was offline when you revoked it, let the bridge attempt one check-in and acknowledge the invalid connection before pasting a fresh code. If LedgerLine shows a connection but the terminal could not save it, check local file access or revoke that connection to free its slot and pair again. Do not turn on order permissions to troubleshoot this read-only bridge.

For **legacy MT4/MT5 manual setup**, download `LedgerlineBridge.mq4` or `LedgerlineBridge.mq5`. Compile the source in MetaEditor, add the same site origin to the WebRequest list, and use the full ingest address `https://ledgerline.ledgerline-team.workers.dev/api/metatrader/ingest` in `LedgerlineUrl`. Put the separately issued connection token into `Token`. The new `LedgerlineMT5` bridge does not require either of those inputs.

## Compile and publish the desktop bridge

- Source: `frontend/public/metatrader/LedgerlineMT5.mq5`. Build with MetaEditor on Windows (open the file and press F7); the real build produces `LedgerlineMT5.ex5` beside the source. Linux CI does not build it.
- Reserved release path: `frontend/public/metatrader/LedgerlineMT5.ex5`. Do not create an empty file, rename source as a binary, or add a compiled download control before the verified artifact exists. Publish the exact corresponding `.mq5` beside any binary, and link both so users can inspect the source. The current setup offers the source and requires compilation.
- On a clean MT5 desktop demo installation: compile without errors, attach to a chart, keep trading disabled for the EA, allow only the LedgerLine origin, enter a current code, and confirm the initial **Terminal connected** state. Close a demo position that had a stop loss at entry and confirm **First trade imported** and the actual record in Journal, Calendar and Dashboard. Restart MT5 to check the credential persists, confirm a duplicate import does not add a record, then revoke it and confirm sync stops. Also exercise a partly closed position, a scale-in, a non-UTC broker time zone, and a changed account login before offering an `.ex5` download.

## Video guide
Open **Watch the MT5 setup guide** in Settings > MetaTrader for a 45-second illustrated walkthrough with on-screen captions. It demonstrates the current steps, not a recording of a live terminal.

For MT5 report imports, use a History export with the Positions view and a date range that includes closed positions. Standalone orders, deals, pending orders and open positions are not complete journal trades. The results appear in Import reports, not Linked terminals.

Migration 083 allows a MetaTrader trade to be closed with an unavailable R. Apply it before enabling this importer version. The rollback will refuse to tighten the constraint if doing so would invalidate imported trades.

### Historical Calendar corrections

An audited report copy can be linked to its original with `trades.calendar_duplicate_of`. Calendar omits the copy from its counts and trade rows, and the opening screen also excludes it from its Journal and MetaTrader counters; Trade History, the original report record and journal notes remain available. This is reversible by clearing the link, and deleting the original automatically makes the copy eligible for Calendar again. This is not account filtering or an automatic merge: timing alone, uncertain account/ticket matches and conflicting execution details are not enough to mark a copy.

Calendar shows all journal trades together, including CSV, live-synced and manual trades. Its cash view uses recorded broker profit and subtracts or adds signed charges when supplied. It never converts R to money or sums across currencies. Missing cash values stay unavailable; coverage and totals before charges are labeled. Calendar dates continue to use the journal time zone, which can differ from the broker platform's clock.

A manually closed trade can record its actual net cash and currency instead of, or alongside, R. This is labeled as manual, never overwrites broker amounts, and rolls up with imported trades using the same cash basis. An owner can edit it in Trade History. Verified duplicate copies remain available under Preserved copies, but do not enter the default Journal, Trade History export, Calendar, Dashboard, or Reports counts.

### MT5 deals CSV and the trading calendar

In **Settings → MetaTrader → Import reports**, upload a Positions report or a delimited MT5 deal history CSV. For a deals CSV use one account per file (Account/Login field or Account header), with Deal ID, Position ID, date/time, buy/sell type, entry direction (in, out, out by), symbol, volume and execution price. Column order is not significant; comma, semicolon and tab delimiters are supported. Include the entire history of each position, from its first entry through its last exit. Many standard MT5 Deals tables omit Position ID; use the Positions report if your export cannot include it. No order permissions or terminal connection are required.

A position with multiple executions counts once on the final close date in the journal time zone. Its entry and exit are volume-weighted; the account and position key is shared with live sync. Re-uploading the same file does not add trades or change financial totals. LedgerLine keeps execution IDs, prices, volume and available charges and comments privately. Deposits, withdrawals and other balance events are not trades. Incomplete, canceled, reversing and conflicting histories are reported rather than reconstructed from guesses. Reversals require a Positions report. An explicit UTC offset in the CSV is used as written; otherwise the existing server-offset review applies.

Calendar shows known cash, counts closed positions and manual trades together, and lists each day's executions through its selected-day trade cards. Monthly win/loss outcomes and averages use closed trades with recorded net cash, not R. Break-even trades with recorded net cash are included in the win-rate denominator. Cash coverage is shown; currencies and pre-charge amounts are never added together.
