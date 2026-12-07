// LedgerLine MT5 pairing bridge. Read-only: sends fully closed trades; it
// never places, changes or closes orders and never asks for broker credentials.
// Leave MT5 desktop open and signed in. Keep algo trading for this EA off.
// See Settings > MetaTrader > Connect MT5 for setup.
#property strict
#property version "1.01"
#property description "Read-only closed-trade sync for LedgerLine."
input string PairingCode = ""; // One-time code from LedgerLine Settings

const string Origin = "https://ledgerline.ledgerline-team.workers.dev";
const string PairPath = "/api/metatrader/pair";
const string IngestPath = "/api/metatrader/ingest";
const string CodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const int DaysBack = 3650; // first sync reads the whole account history
const int EverySeconds = 120;
const int RetrySeconds = 30;

string token = "", codeValue = "", loginServer = "", credentialPath = "";
long loginNumber = 0;
bool credentialSaved = false, heartbeat = false, stopped = false;
datetime lastSent = 0;
datetime sendAt = 0;
datetime nextTick = 0;
datetime pairingUntil = 0;
string lastStatus = "";

void Say(const string message)
{
   if(message != lastStatus) Print("LedgerLine: ", message);
   lastStatus = message;
}

bool SessionMatches()
{
   return TerminalInfoInteger(TERMINAL_CONNECTED)
          && loginNumber > 0
          && loginNumber == AccountInfoInteger(ACCOUNT_LOGIN)
          && loginServer == AccountInfoString(ACCOUNT_SERVER);
}

bool SafeToken(const string value)
{
   const int length = StringLen(value);
   if(length < 25 || length > 85 || StringFind(value, "llmt_") != 0) return false;
   for(int i = 5; i < length; ++i)
   {
      ushort c = StringGetCharacter(value, i);
      if(!((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c == 45 || c == 95))
         return false;
   }
   return true;
}

// A secret is stored only under this terminal instance's MQL5/Files.
// Never make credentials shared with FILE_COMMON or terminal input presets.
string CredentialPath()
{
   uchar identity[], key[], digest[];
   string scope = Origin + "|" + (string)loginNumber + "|" + loginServer;
   int n = StringToCharArray(scope, identity, 0, WHOLE_ARRAY, CP_UTF8);
   if(n < 2 || ArrayResize(identity, n - 1) != n - 1) return "";
   if(CryptEncode(CRYPT_HASH_SHA256, identity, key, digest) != 32) return "";
   string digestName = "";
   for(int i = 0; i < ArraySize(digest); ++i) digestName += StringFormat("%02x", (uint)digest[i]);
   return "LedgerLine\\MT5-" + digestName + ".key";
}

string ReadCredential()
{
   int h = FileOpen(credentialPath, FILE_READ|FILE_BIN|FILE_SHARE_READ);
   if(h == INVALID_HANDLE) return "";
   ulong size = FileSize(h);
   if(size < 25 || size > 85) { FileClose(h); return ""; }
   uchar bytes[];
   uint count = FileReadArray(h, bytes, 0, (int)size);
   FileClose(h);
   if((ulong)count != size) return "";
   string value = CharArrayToString(bytes, 0, (int)count, CP_UTF8);
   return SafeToken(value) ? value : "";
}

bool StoreCredential()
{
   // Unique temporary name keeps simultaneous chart attachments from sharing
   // a write handle. Replace only after the whole credential reached disk.
   string temporary = credentialPath + "." + (string)ChartID() + ".tmp";
   uchar bytes[];
   int n = StringToCharArray(token, bytes, 0, WHOLE_ARRAY, CP_UTF8) - 1;
   if(n < 25) return false;
   int h = FileOpen(temporary, FILE_WRITE|FILE_BIN);
   if(h == INVALID_HANDLE) return false;
   uint count = FileWriteArray(h, bytes, 0, n);
   FileFlush(h);
   FileClose(h);
   if(count == (uint)n && FileMove(temporary, 0, credentialPath, FILE_REWRITE)) return true;
   FileDelete(temporary);
   return false;
}

string NormalizeCode(const string raw)
{
   string normalized = raw;
   StringReplace(normalized, "-", "");
   StringReplace(normalized, " ", "");
   StringReplace(normalized, "\t", "");
   StringReplace(normalized, "\r", "");
   StringReplace(normalized, "\n", "");
   StringToUpper(normalized);
   if(StringLen(normalized) != 8) return "";
   for(int i = 0; i < 8; ++i)
      if(StringFind(CodeAlphabet, StringSubstr(normalized, i, 1)) < 0) return "";
   return normalized;
}

string ReadToken(const string body)
{
   // The endpoint returns a small JSON object with a base64url bearer token.
   // Only accept that token shape; never display response bodies or headers.
   int key = StringFind(body, "\"token\"");
   if(key < 0) return "";
   int colon = StringFind(body, ":", key + 7);
   if(colon < 0) return "";
   string value = StringSubstr(body, colon + 1);
   StringTrimLeft(value);
   if(StringSubstr(value, 0, 1) != "\"") return "";
   int close = StringFind(value, "\"", 1);
   if(close < 0) return "";
   value = StringSubstr(value, 1, close - 1);
   return SafeToken(value) ? value : "";
}

int Post(const string path, const string body, const string bearer, char &result[])
{
   char data[];
   // Account, code and tokens are ASCII; encoded symbols may be multibyte.
   // Remove just the trailing NUL added by StringToCharArray.
   int n = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(n < 2 || ArrayResize(data, n - 1) != n - 1) return -1;
   string headers = "Content-Type: application/json\r\n", responseHeaders;
   if(bearer != "") headers += "Authorization: Bearer " + bearer + "\r\n";
   ResetLastError();
   return WebRequest("POST", Origin + path, headers, 30000, data, result, responseHeaders);
}

bool PairTerminal()
{
   char result[];
   int status = Post(PairPath, "{\"code\":\"" + codeValue + "\"}", "", result);
   if(status == 200 || status == 201)
   {
      token = ReadToken(CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8));
      codeValue = "";
      if(token == "")
      {
         Say("This URL did not return a LedgerLine connection. Check LedgerLine Settings before requesting another code.");
         stopped = true;
         return false;
      }
      return true;
   }
   if(status == -1)
      Say("WebRequest failed (MT5 error " + (string)GetLastError() + "). Check the network and the allowed LedgerLine address under Tools > Options > Expert Advisors.");
   else if(status >= 300 && status < 400)
      Say("The LedgerLine address redirected. Check that the bridge is the latest download.");
   else if(status == 429)
      Say("Too many pairing attempts. Wait and start a new pairing code in LedgerLine Settings if this one expires.");
   else if(status >= 500)
      Say("LedgerLine is temporarily unavailable. The bridge will try again.");
   else
   {
      codeValue = "";
      stopped = true;
      if(status == 403) Say("Live sync needs an active Pro or Mentor plan.");
      else if(status == 409) Say("No free terminal slots. Disconnect one in LedgerLine Settings and make a new code.");
      else Say("The pairing code is invalid, used or expired. Make a new code in LedgerLine Settings and update the bridge Inputs.");
   }
   return false;
}

int OnInit()
{
   if(MQLInfoInteger(MQL_TESTER))
   {
      Say("Attach the bridge to a signed-in desktop chart, not to the Strategy Tester.");
      return INIT_FAILED;
   }
   // Only claim the one-time code after the terminal is signed into an account.
   loginNumber = 0;
   loginServer = "";
   credentialPath = "";
   token = "";
   credentialSaved = heartbeat = stopped = false;
   lastSent = sendAt = 0;
   codeValue = NormalizeCode(PairingCode);
   nextTick = TimeLocal();
   pairingUntil = 0;
   if(!EventSetTimer(1)) { Say("Could not start the timer. Reattach the bridge."); return INIT_FAILED; }
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason) { EventKillTimer(); }

void OnTradeTransaction(const MqlTradeTransaction &trans, const MqlTradeRequest &request, const MqlTradeResult &result)
{
   if(heartbeat && trans.type == TRADE_TRANSACTION_DEAL_ADD) sendAt = TimeLocal() + 3;
}

void OnTimer()
{
   if(stopped) return;
   datetime now = TimeLocal();
   if(now < nextTick && !(sendAt > 0 && now >= sendAt)) return;
   sendAt = 0;
   nextTick = now + RetrySeconds;
   if(!TerminalInfoInteger(TERMINAL_CONNECTED))
   {
      Say("Waiting for MT5 desktop to sign in to the trading account.");
      return;
   }
   if(loginNumber == 0)
   {
      loginNumber = AccountInfoInteger(ACCOUNT_LOGIN);
      loginServer = AccountInfoString(ACCOUNT_SERVER);
      if(loginNumber <= 0 || loginServer == "") { loginNumber = 0; return; }
      credentialPath = CredentialPath();
      if(credentialPath == "") { Say("Could not identify this terminal account. Reattach the bridge."); stopped = true; return; }
      token = ReadCredential();
      credentialSaved = token != "";
      pairingUntil = now + 600;
   }
   if(!SessionMatches())
   {
      Say("The MT5 trading account changed. Reattach the bridge to connect this account.");
      stopped = true;
      return;
   }
   if(token == "")
   {
      if(codeValue == "" || now >= pairingUntil)
      {
         Say("Enter a fresh eight-character pairing code in the bridge Inputs.");
         stopped = true;
         return;
      }
      if(!PairTerminal()) return;
   }
   if(!credentialSaved)
   {
      credentialSaved = StoreCredential();
      if(!credentialSaved) { Say("Could not save this connection in MT5's local Files folder. Check folder access."); return; }
   }
   if(!heartbeat)
   {
      if(!Ingest("[]", 0)) return;
      heartbeat = true; // distinguish the first successful check-in from the first import
      lastSent = TimeCurrent() - DaysBack * 86400;
      nextTick = TimeLocal() + 3;
      return;
   }
   nextTick = now + EverySeconds;
   Send();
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

bool Ingest(const string items, const int count)
{
   if(!SessionMatches()) return false;
   string body = "{\"account\":\"" + (string)loginNumber + "\",\"currency\":\"" + BrokerCurrency(AccountInfoString(ACCOUNT_CURRENCY)) + "\",\"offset_seconds\":"
                 + (string)ServerOffsetSeconds() + ",\"trades\":" + items + "}";
   char result[];
   int status = Post(IngestPath, body, token, result);
   if(status == 200)
   {
      const string reply = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
      if(!ReportSyncResult(reply, count))
      {
         Say("The sync URL did not return a LedgerLine import result. History will retry.");
         return false;
      }
      if(count == 0) Say("Terminal checked in. Waiting for fully closed trades.");
      return true;
   }
   if(status == 401)
   {
      // Do not erase a newer credential created by another chart.
      if(ReadCredential() == token) FileDelete(credentialPath);
      token = "";
      credentialSaved = false;
      heartbeat = false;
      // An explicitly entered code can replace a stale saved token. A code
      // consumed by this run was cleared by PairTerminal and cannot be reused.
      if(codeValue != "" && TimeLocal() < pairingUntil)
      {
         Say("Saved connection is no longer valid. Trying the entered pairing code.");
         return false;
      }
      stopped = true;
      Say("The connection was revoked or is invalid. Make a new code in LedgerLine Settings and update the bridge Inputs.");
   }
   else if(status == 403) Say("Sync paused. Check that your LedgerLine Pro or Mentor plan is active.");
   else if(status == -1) Say("WebRequest failed (MT5 error " + (string)GetLastError() + "). Check the network and the allowed LedgerLine address.");
   else Say("LedgerLine did not accept the sync. It will retry.");
   return false;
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

string Num(double v, int digits = 8) { return DoubleToString(v, digits); }

int ServerOffsetSeconds()
{
   long off = (long)(TimeTradeServer() - TimeGMT());
   return (int)(((off + (off >= 0 ? 450 : -450)) / 900) * 900);   // round to a quarter hour so clock jitter does not matter
}

void Send()
{
   if(!SessionMatches() || token == "") return;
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
      if(reversed) { Say("A position reversed in one deal and was skipped."); continue; }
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
