// MaseniloSemiAutoTool.mq5: reciprocal matrix values avoid growth of the original matrix.
// Decimal odds include the returned stake. A win adds stake * (odds - 1).
export function validSequence(plan) {
  return Number.isFinite(plan.cash) && plan.cash > 0
    && Number.isInteger(plan.trades) && plan.trades >= 1 && plan.trades <= 100
    && Number.isInteger(plan.wins) && plan.wins >= 1 && plan.wins <= plan.trades
    && Number.isFinite(plan.odds) && plan.odds > 1 && plan.odds <= 101;
}

export function sequenceState(plan, outcomes = []) {
  if (!validSequence(plan) || !Array.isArray(outcomes) || outcomes.some(value => !['W', 'L'].includes(value))) {
    throw new Error('Enter valid sequence settings and outcomes.');
  }
  const {trades, wins, odds} = plan;
  const matrix = Array.from({length: trades + 1}, () => new Float64Array(wins + 1));
  matrix[trades][wins] = 1;
  for (let event = trades - 1; event >= 0; event--) {
    matrix[event][wins] = 1;
    for (let won = wins - 1; won >= 0; won--) {
      matrix[event][won] = (matrix[event + 1][won + 1] + (odds - 1) * matrix[event + 1][won]) / odds;
    }
  }
  let start = plan.cash, cash = start, played = 0, won = 0, completed = 0, last = null;
  function nextStake() {
    const remaining = trades - played, needed = wins - won;
    if (needed <= 0 || needed > remaining || remaining <= 0) return 0;
    if (remaining === needed) return cash;
    const winValue = matrix[played + 1][won + 1], lossValue = matrix[played + 1][won];
    return Math.max(0, Math.min(cash, cash * (winValue - lossValue) / (winValue + (odds - 1) * lossValue)));
  }
  for (const outcome of outcomes) {
    const stake = nextStake();
    cash = Math.max(0, cash + (outcome === 'W' ? stake * (odds - 1) : -stake));
    played++;
    if (outcome === 'W') won++;
    if (won >= wins || played >= trades || trades - played < wins - won) {
      completed++;
      last = {start, cash, played, won, reached: won >= wins};
      start = plan.compounding && cash > 0 ? cash : plan.cash;
      cash = start;
      played = won = 0;
    }
  }
  return {start, cash, played, won, completed, last, stake: nextStake(),
    targetCash: start / matrix[0][0]};
}
