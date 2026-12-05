# MetaTrader (MT4 and MT5)

Replaces the old Brokers panel in Settings. Two ways in.

**Import a report** (every plan). The user saves a history report (MT5: History > Report, HTML or CSV; MT4: Account History > Save as Detailed Report) and uploads it. `backend/src/metatrader-parse.js` reads it. Free accounts can bring in `FREE_MT_IMPORTS_PER_MONTH` (25, in `billing-config.js`) new trades per calendar month (UTC); Pro and Mentor have no cap. Re-importing the same trades does nothing (keyed on account and ticket).

**Live sync** (Pro and Mentor). The user creates a connection in Settings, installs `LedgerlineBridge.mq5` or `.mq4` (served from `frontend/public/metatrader/`), allows the site address under Tools > Options > Expert Advisors, then pastes the full bridge URL into `LedgerlineUrl` and the token into `Token` in the bridge’s Inputs tab. The script sends closed trades to `POST /api/metatrader/ingest` with `Authorization: Bearer <token>`. Tokens are stored as SHA-256 hashes, shown once, revocable, and at most 3 per account. If Pro lapses (after the 3-day grace) the endpoint returns 403 `needs_plan`; trades already imported stay.

Rules worth knowing
- A trade needs a stop loss so R can be computed. Trades without one, or with the stop moved past entry, are skipped and listed, never guessed.
- Report times are the platform's server time. The import form asks for the broker's time zone (UTC offset) and takes it off, so times are stored as real UTC; with no zone chosen they are stored as shown. The live scripts send the server's UTC offset with each batch and the server takes it off. The offset is the one in force when the script runs, so a trade from before a daylight-saving change can be an hour out.
- Live sync (MT5) groups every deal that shares a `DEAL_POSITION_ID` into one trade: volume-weighted entry and exit, total volume, summed commission, stop and target from the opening order. A position is sent once, when fully closed. A position that reversed in one deal (`DEAL_ENTRY_INOUT`) is skipped and logged in the Experts tab. A closed deal triggers a send within about 3 seconds (`OnTradeTransaction`); a timer every `EverySeconds` is the safety net. MT4 has no positions, so each partial close is its own ticket and its own trade.
- The duplicate key is account plus position (ticket). It does not include the broker server, so two brokers that reuse an account number would collide; this was kept so trades imported earlier do not import twice.
- The scripts never place, modify or close orders and never touch passwords. They have not been compiled in MetaEditor here (no MetaTrader in this environment): compile and test both on a demo account before sharing, including a partly closed position, a scale-in, and a broker that is not on UTC.
- Everything is closed-trade, process-only; no currency amounts are stored from MetaTrader.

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

## Guided setup and connection check
The Live sync card walks through four steps (add the script, allow the address in WebRequest, create a connection, check it) with separate copy buttons for the allowlisted site address, the full bridge URL and the token. The script also posts an empty list when no trade has closed, so a new connection shows as **Connected** within a few minutes even before its first trade. A link counts as connected if it was seen in the last 10 minutes. While a link is waiting, the card re-checks every 8 seconds for up to 10 minutes; "Check now" does it on demand and resumes automatic checks if the terminal has connected. The bridge scripts are still uncompiled, so confirm the heartbeat on a demo account.

## Video guide
Settings > MetaTrader opens with a short captioned video (`frontend/public/metatrader/how-it-works.mp4`, poster `how-it-works.jpg`) and a written summary, FAQ included. The video is an explainer drawn with generic windows, not a recording of MetaTrader, so it should be re-checked if the menus on a new MT5 build differ.
