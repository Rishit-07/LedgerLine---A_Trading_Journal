// Ledger's lines are short, general observations. No live prices, trade calls, or account details.
export const chatter = Object.freeze([
  'I brought coffee. The chart brought more questions.',
  'The chart can wait while you finish that sip.',
  'My favorite setup? A tidy journal and a very untidy desk.',
  'I tried interviewing a candlestick. It gave me a short answer.',
  'A blank trade log is allowed. I checked with the blank trade log.',
  'Spreadsheets don’t get FOMO. I asked one.',
  'A good plan doesn’t need a dramatic soundtrack.',
  'A winning trade and a well-planned trade aren’t always the same thing.',
  'A high win rate alone doesn’t tell you how a strategy performed. The size of wins and losses matters too.',
  'The bid is what buyers are offering. The ask is what sellers are requesting. The gap is the spread.',
  'A limit order controls the price, but it may not fill.',
  'The price you see and the price you get can differ. That difference is called slippage.',
  'A candle’s high and low show its range, not which came first.',
  'An account down 20% needs a 25% gain to get back to even.',
  'What would tell you your setup is no longer valid? Write it down before you enter.',
  'Review one trade for a rule you followed, regardless of the outcome.',
  'Not taking a trade can be part of the plan.',
  'Try writing what you saw and what you expected as two separate notes.',
  'When did you change your mind, and what new information changed it?',
  'A few trades make a small sample. Keep the conclusion just as small.',
]);

/** Choose from every line except the previously displayed one. A new picker can resume by index. */
export function nextChatterIndex(previous = -1, random = Math.random) {
  const hasPrevious = Number.isInteger(previous) && previous >= 0 && previous < chatter.length;
  const choice = Math.floor(random() * (chatter.length - Number(hasPrevious)));
  return hasPrevious && choice >= previous ? choice + 1 : choice;
}
