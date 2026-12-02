import test from 'node:test';
import assert from 'node:assert/strict';
import {sequenceState, validSequence} from '../../frontend/src/pages/sequence.js';

// Direct transcription of the attached MQL5 matrix and CalculateMaseniloBet.
function sourceStake(plan, played, won, cash) {
  const {trades:n,wins:k,odds} = plan;
  const matrix = Array.from({length:n}, () => new Array(k+1).fill(0));
  const get = (i,j) => matrix[i]?.[j] ?? 0;
  for(let i=n-1;i>=0;i--) for(let j=k;j>=0;j--) {
    if(j===k) matrix[i][j]=1;
    else if(i>n-k+j) matrix[i][j]=0;
    else if(i===n-k+j) matrix[i][j]=i===n-1?odds:odds*get(i+1,j+1);
    else {
      const a=get(i+1,j),b=get(i+1,j+1);
      matrix[i][j]=odds*a*b/(a+(odds-1)*b);
    }
  }
  if(played>=n || won===k || n-played<k-won) return 0;
  if(n-played===k-won) return cash;
  const a=get(played+1,won+1), b=get(played+1,won);
  return cash*(1-odds*a/(b+(odds-1)*a));
}
const close = (actual, expected) => assert.ok(Math.abs(actual-expected)<1e-8*Math.max(1,Math.abs(expected)), actual+' vs '+expected);

test('Sequence matches the MQL5 matrix across every reachable state', () => {
  for(const odds of [1.2,2,3.5]) for(let trades=1;trades<=8;trades++) for(let wins=1;wins<=trades;wins++) {
    const plan={cash:1000,trades,wins,odds};
    function check(history,played,won,cash) {
      const stake=sourceStake(plan,played,won,cash);
      close(sequenceState(plan,history).stake,stake);
      if(played===trades-1 || won===wins) return;
      for(const outcome of ['W','L']) {
        const nextWon=won+Number(outcome==='W'),nextPlayed=played+1;
        if(nextWon>=wins || trades-nextPlayed<wins-nextWon) continue;
        check([...history,outcome],nextPlayed,nextWon,cash+(outcome==='W'?stake*(odds-1):-stake));
      }
    }
    check([],0,0,plan.cash);
  }
});

test('completion resets to initial cash or compounds and undo restores the previous state', () => {
  const plan={cash:100,trades:3,wins:2,odds:2};
  close(sequenceState(plan).stake,50);
  const before=sequenceState(plan,['W']);
  close(before.cash,150);
  close(before.stake,50);
  const reset=sequenceState(plan,['W','W']);
  close(reset.last.cash,200);
  close(reset.cash,100);
  assert.equal(reset.played,0);
  close(sequenceState({...plan,compounding:true},['W','W']).cash,200);
  assert.deepEqual(sequenceState(plan,['W','W'].slice(0,-1)),before);
  const failed=sequenceState(plan,['L','L']);
  close(failed.last.cash,0);
  assert.equal(failed.last.reached,false);
  close(failed.cash,100);
});

test('zero Kelly edge still produces a Masenilo stake and inputs are bounded', () => {
  close(sequenceState({cash:100,trades:3,wins:1,odds:2}).stake,100/7);
  for(const patch of [{cash:NaN},{wins:0},{wins:4},{odds:1},{trades:1001}]) {
    assert.equal(validSequence({cash:100,trades:3,wins:2,odds:2,...patch}),false);
  }
  const largest=sequenceState({cash:100,trades:100,wins:100,odds:101});
  assert.equal(largest.stake,100);
});

test('reference plan with two units of reward per unit risked', () => {
  const reward = 2;
  const state = sequenceState({cash:10000,trades:10,wins:4,odds:1+reward});
  assert.equal(state.stake.toFixed(2), '2065.71');
  assert.equal((state.stake * reward).toFixed(2), '4131.41');
  assert.equal((state.targetCash - state.start).toFixed(2), '12689.34');
  assert.equal(((state.targetCash / state.start - 1) * 100).toFixed(2), '126.89');
});
