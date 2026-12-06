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
input string LedgerlineUrl = "https://YOUR-LEDGERLINE-API/api/metatrader/ingest"; // shown in Settings > MetaTrader
input string Token         = "";   // paste the token from Settings > MetaTrader
input int    DaysBack      = 30;   // how far back to look on start
input int    EverySeconds  = 120;  // safety-net check for newly closed trades

datetime lastSent = 0;
datetime sendAt   = 0;   // set when a deal is added; the timer sends a few seconds later
datetime nextTick = 0;

int OnInit()
{
   if(Token == "") { Print("Ledgerline: paste your token in the inputs."); return INIT_PARAMETERS_INCORRECT; }
   lastSent = TimeCurrent() - DaysBack * 86400;
   EventSetTimer(1);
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

void Send()
{
   if(!HistorySelect(lastSent - 86400, TimeCurrent() + 60)) return;
   // 1. positions that had a closing deal after the last send
   ulong positions[]; int found = 0;
   for(int i = 0; i < HistoryDealsTotal() && found < 150; i++)
   {
      ulong deal = HistoryDealGetTicket(i);
      if(deal == 0) continue;
      long entry = HistoryDealGetInteger(deal, DEAL_ENTRY), type = HistoryDealGetInteger(deal, DEAL_TYPE);
      if((entry != DEAL_ENTRY_OUT && entry != DEAL_ENTRY_INOUT) || (type != DEAL_TYPE_BUY && type != DEAL_TYPE_SELL)) continue;
      if((datetime)HistoryDealGetInteger(deal, DEAL_TIME) <= lastSent) continue;
      ulong pos = (ulong)HistoryDealGetInteger(deal, DEAL_POSITION_ID);
      bool have = false;
      for(int k = 0; k < found; k++) if(positions[k] == pos) { have = true; break; }
      if(!have) { ArrayResize(positions, found + 1); positions[found++] = pos; }
   }
   // 2. add up every deal of each position
   string items = ""; int count = 0; datetime newest = lastSent;
   for(int p = 0; p < found; p++)
   {
      if(!HistorySelectByPosition(positions[p])) continue;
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
         else if(entry == DEAL_ENTRY_OUT) { volOut += v; sumOut += v * price; if(t > closeTime) closeTime = t; }
      }
      if(reversed) { Print("Ledgerline: position ", positions[p], " reversed in one deal and was skipped."); continue; }
      // still open, or only partly closed: it is sent when the last part closes
      if(!gotOpen || volIn <= 0 || MathAbs(volIn - volOut) > 0.0000001) continue;
      if(count > 0) items += ",";
      items += "{\"ticket\":\"" + (string)positions[p] + "\",\"symbol\":\"" + symbol + "\",\"type\":\"" + (buyFirst ? "buy" : "sell") + "\","
            + "\"volume\":" + Num(volIn, 2) + ",\"open_time\":" + (string)(long)openTime + ",\"open_price\":" + Num(sumIn / volIn)
            + ",\"sl\":" + Num(sl) + ",\"tp\":" + Num(tp) + ",\"close_time\":" + (string)(long)closeTime + ",\"close_price\":" + Num(sumOut / volOut)
            + ",\"commission\":" + Num(fees) + ",\"profit\":" + Num(profit)
            + ",\"swap\":" + Num(swap) + ",\"fee\":" + Num(fee) + "}";
      count++; if(closeTime > newest) newest = closeTime;
   }
   // With no new closed trades this still posts an empty list, so Ledgerline can show the link as connected.
   string body = "{\"account\":\"" + (string)AccountInfoInteger(ACCOUNT_LOGIN) + "\",\"currency\":\"" + BrokerCurrency(AccountInfoString(ACCOUNT_CURRENCY)) + "\",\"offset_seconds\":" + (string)ServerOffsetSeconds() + ",\"trades\":[" + items + "]}";
   char post[], result[]; string headers = "Content-Type: application/json\r\nAuthorization: Bearer " + Token + "\r\n", rh;
   StringToCharArray(body, post, 0, StringLen(body));
   int code = WebRequest("POST", LedgerlineUrl, headers, 8000, post, result, rh);
   if(code == 200) { lastSent = newest; if(count > 0) Print("Ledgerline: sent ", count, " closed trades."); }
   else Print("Ledgerline: not sent (", code, "). ", code == -1 ? "Allow the address in Tools > Options > Expert Advisors." : CharArrayToString(result));
}
