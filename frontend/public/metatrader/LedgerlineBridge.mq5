//+------------------------------------------------------------------+
//| Ledgerline Bridge (MT5). Read-only: it sends CLOSED trades to    |
//| your Ledgerline journal. It never places, changes or closes      |
//| orders, and it never reads your account password.                |
//| Setup: Tools > Options > Expert Advisors > tick "Allow WebRequest"|
//| and add the Ledgerline address below to the list.                |
//|                                                                  |
//| How it works                                                     |
//|  - A trade is a whole POSITION: every deal that shares one       |
//|    DEAL_POSITION_ID is added up (scale-ins and partial closes    |
//|    give one volume-weighted entry, one volume-weighted exit).    |
//|  - It is sent once, when the position is fully closed.           |
//|  - Times are sent as your broker's server time together with the |
//|    server's distance from UTC, and Ledgerline stores UTC.        |
//|  - A closed deal triggers a send within a few seconds. A timer   |
//|    also checks every EverySeconds as a safety net.               |
//|  - Positions that reversed in one deal (DEAL_ENTRY_INOUT) are    |
//|    skipped and listed in the Experts log.                        |
//+------------------------------------------------------------------+
#property strict
input string LedgerlineUrl = "https://ledgerline.ledgerline-team.workers.dev/api/metatrader/ingest"; // shown in Settings > MetaTrader
input string Token         = "";   // paste the token from Settings > MetaTrader
input int    DaysBack      = 3650; // first sync reads the whole account history
input int    EverySeconds  = 120;  // safety-net check for newly closed trades

datetime lastSent = 0;
datetime sendAt   = 0;   // set when a deal is added; the timer sends a few seconds later
datetime nextTick = 0;
long loginNumber = 0;
string loginServer = "";

int OnInit()
{
   if(Token == "") { Print("Ledgerline: paste your token in the inputs."); return INIT_PARAMETERS_INCORRECT; }
   if(!EventSetTimer(1)) return INIT_FAILED;
   nextTick = TimeLocal();
   return INIT_SUCCEEDED;
}
void OnDeinit(const int reason) { EventKillTimer(); }

// A new deal was written to the history: send shortly after, once the terminal has the full deal.
void OnTradeTransaction(const MqlTradeTransaction &trans, const MqlTradeRequest &request, const MqlTradeResult &result)
{
   if(trans.type == TRADE_TRANSACTION_DEAL_ADD) sendAt = TimeLocal() + 3;
}
void OnTimer()
{
   datetime now = TimeLocal();
   if((sendAt > 0 && now >= sendAt) || now >= nextTick)
   {
      sendAt = 0; nextTick = now + EverySeconds;
      Send();
   }
}

string Num(double v, int digits = 8) { return DoubleToString(v, digits); }

int ServerOffsetSeconds()
{
   long off = (long)(TimeTradeServer() - TimeGMT());
   return (int)(((off + (off >= 0 ? 450 : -450)) / 900) * 900);   // round to a quarter hour so clock jitter does not matter
}

// Only plain ISO-style codes belong in the JSON currency field.
string BrokerCurrency(string currency)
{
   if(StringLen(currency) != 3) return "";
   for(int i = 0; i < 3; i++)
   {
      ushort ch = StringGetCharacter(currency, i);
      if(ch < 65 || ch > 90) return "";
   }
   return currency;
}

string JsonSymbol(const string raw)
{
   string value = raw;
   StringReplace(value, "\\", "\\\\");
   StringReplace(value, "\"", "\\\"");
   StringReplace(value, "\r", "\\r");
   StringReplace(value, "\n", "\\n");
   StringReplace(value, "\t", "\\t");
   return value;
}

void Send()
{
   if(!TerminalInfoInteger(TERMINAL_CONNECTED)) return;
   if(loginNumber == 0)
   {
      loginServer = AccountInfoString(ACCOUNT_SERVER);
      if(loginServer == "") return;
      loginNumber = AccountInfoInteger(ACCOUNT_LOGIN);
      if(loginNumber <= 0) { loginNumber = 0; return; }
      lastSent = (datetime)MathMax(0, (long)TimeCurrent() - (long)MathMax(DaysBack, 1) * 86400);
   }
   if(!SessionMatches()) return;
   const datetime until = TimeCurrent();
   const datetime since = (datetime)MathMax(0, (long)lastSent - 300);
   if(until < since || !HistorySelect(since, until)) return;
   // 1. positions that had a closing deal after the last send
   ulong positions[]; int found = 0;
   for(int i = 0; i < HistoryDealsTotal(); i++)
   {
      ulong deal = HistoryDealGetTicket(i);
      if(deal == 0) continue;
      long entry = HistoryDealGetInteger(deal, DEAL_ENTRY), type = HistoryDealGetInteger(deal, DEAL_TYPE);
      if((entry != DEAL_ENTRY_OUT && entry != DEAL_ENTRY_OUT_BY && entry != DEAL_ENTRY_INOUT) || (type != DEAL_TYPE_BUY && type != DEAL_TYPE_SELL)) continue;
      ulong pos = (ulong)HistoryDealGetInteger(deal, DEAL_POSITION_ID);
      if(pos == 0) continue;
      if(ArrayResize(positions, found + 1, 256) < 0) return;
      positions[found++] = pos;
   }
   // 2. add up every deal of each position
   if(found > 1 && !ArraySort(positions)) return;
   string items = ""; int count = 0;
   bool posted = false;
   for(int p = 0; p < found; p++)
   {
      if(p > 0 && positions[p] == positions[p - 1]) continue;
      // Do not advance the history window if the terminal could not read a position.
      if(!HistorySelectByPosition(positions[p])) return;
      double volIn = 0, volOut = 0, sumIn = 0, sumOut = 0, fees = 0, profit = 0, swap = 0, fee = 0, sl = 0, tp = 0;
      datetime openTime = 0, closeTime = 0; string symbol = ""; bool buyFirst = true, reversed = false, gotOpen = false;
      for(int i = 0; i < HistoryDealsTotal(); i++)
      {
         ulong d = HistoryDealGetTicket(i);
         if(d == 0) continue;
         long entry = HistoryDealGetInteger(d, DEAL_ENTRY), type = HistoryDealGetInteger(d, DEAL_TYPE);
         if(type != DEAL_TYPE_BUY && type != DEAL_TYPE_SELL) continue;
         double v = HistoryDealGetDouble(d, DEAL_VOLUME), price = HistoryDealGetDouble(d, DEAL_PRICE);
         datetime t = (datetime)HistoryDealGetInteger(d, DEAL_TIME);
         fees += HistoryDealGetDouble(d, DEAL_COMMISSION);
         profit += HistoryDealGetDouble(d, DEAL_PROFIT);
         swap += HistoryDealGetDouble(d, DEAL_SWAP);
         fee += HistoryDealGetDouble(d, DEAL_FEE);
         if(entry == DEAL_ENTRY_INOUT) { reversed = true; continue; }
         if(entry == DEAL_ENTRY_IN)
         {
            volIn += v; sumIn += v * price; symbol = HistoryDealGetString(d, DEAL_SYMBOL);
            if(!gotOpen)
            {
               gotOpen = true; openTime = t; buyFirst = (type == DEAL_TYPE_BUY);
               ulong ord = (ulong)HistoryDealGetInteger(d, DEAL_ORDER);
               if(HistoryOrderSelect(ord)) { sl = HistoryOrderGetDouble(ord, ORDER_SL); tp = HistoryOrderGetDouble(ord, ORDER_TP); }
            }
         }
         else if(entry == DEAL_ENTRY_OUT || entry == DEAL_ENTRY_OUT_BY) { volOut += v; sumOut += v * price; if(t > closeTime) closeTime = t; }
      }
      if(reversed) { Print("Ledgerline: position ", positions[p], " reversed in one deal and was skipped."); continue; }
      // still open, or only partly closed: it is sent when the last part closes
      if(!gotOpen || volIn <= 0 || closeTime < since || closeTime > until || MathAbs(volIn - volOut) > 0.0000001) continue;
      if(count > 0) items += ",";
      items += "{\"ticket\":\"" + (string)positions[p] + "\",\"symbol\":\"" + JsonSymbol(symbol) + "\",\"type\":\"" + (buyFirst ? "buy" : "sell") + "\","
            + "\"volume\":" + Num(volIn) + ",\"open_time\":" + (string)(long)openTime + ",\"open_price\":" + Num(sumIn / volIn)
            + ",\"sl\":" + Num(sl) + ",\"tp\":" + Num(tp) + ",\"close_time\":" + (string)(long)closeTime + ",\"close_price\":" + Num(sumOut / volOut)
            + ",\"commission\":" + Num(fees) + ",\"profit\":" + Num(profit)
            + ",\"swap\":" + Num(swap) + ",\"fee\":" + Num(fee) + "}";
      if(++count == 25)
      {
         if(!Ingest("[" + items + "]", count)) return;
         posted = true;
         items = "";
         count = 0;
      }
   }
   if(count > 0 || !posted)
      if(!Ingest("[" + items + "]", count)) return;
   lastSent = until;
}

bool SessionMatches()
{
   return TerminalInfoInteger(TERMINAL_CONNECTED) && loginNumber > 0
      && loginNumber == AccountInfoInteger(ACCOUNT_LOGIN)
      && loginServer == AccountInfoString(ACCOUNT_SERVER);
}

bool Ingest(const string items, const int count)
{
   if(!SessionMatches()) return false;
   string body = "{\"account\":\"" + (string)loginNumber + "\",\"currency\":\"" + BrokerCurrency(AccountInfoString(ACCOUNT_CURRENCY))
               + "\",\"offset_seconds\":" + (string)ServerOffsetSeconds() + ",\"trades\":" + items + "}";
   char post[], result[];
   string headers = "Content-Type: application/json\r\nAuthorization: Bearer " + Token + "\r\n", rh;
   int n = StringToCharArray(body, post, 0, WHOLE_ARRAY, CP_UTF8);
   if(n < 2 || ArrayResize(post, n - 1) != n - 1) return false;
   ResetLastError();
   int code = WebRequest("POST", LedgerlineUrl, headers, 30000, post, result, rh);
   if(code == 200 && ReportSyncResult(CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8), count)) return true;
   if(code == -1) Print("LedgerLine: WebRequest failed (MT5 error ", GetLastError(), "). Check the network and allowed URL.");
   else if(code == 401) Print("LedgerLine: token invalid or revoked. Check Linked terminals in Settings.");
   else if(code == 403) Print("LedgerLine: live sync requires Pro or Mentor.");
   else Print("LedgerLine: sync did not return an import result (HTTP ", code, "). Will retry.");
   return false;
}


// A Worker error page can be HTTP 200. Only accept the ingest response shape;
// never print response bodies, account identifiers, credentials or trade details.
int ResultCount(const string body, const string field)
{
   int key = StringFind(body, "\"" + field + "\"");
   if(key < 0) return -1;
   int colon = StringFind(body, ":", key + StringLen(field) + 2);
   if(colon < 0) return -1;
   string value = StringSubstr(body, colon + 1);
   StringTrimLeft(value);
   ushort c = StringGetCharacter(value, 0);
   if(c < 48 || c > 57) return -1;
   return (int)StringToInteger(value);
}

bool ReportSyncResult(const string body, const int sent)
{
   int added = ResultCount(body, "imported"), duplicates = ResultCount(body, "duplicates"), skipped = ResultCount(body, "skipped");
   if(added < 0 || duplicates < 0 || skipped < 0 || added + duplicates + skipped != sent) return false;
   if(added > 0 || skipped > 0)
      Print("LedgerLine: ", added, " imported, ", duplicates, " already saved, ", skipped, " skipped by LedgerLine.");
   if(StringFind(body, "\"brokerDetailsAvailable\":false") >= 0)
      Print("LedgerLine: broker amounts are temporarily unavailable. Keep your report for re-import.");
   return true;
}
