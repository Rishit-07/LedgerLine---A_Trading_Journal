// This is one illustrative trade, not market data or a reported account score.
export const sampleTrade = Object.freeze({ entry:100, stop:99, exit:102 });
const risk = sampleTrade.entry - sampleTrade.stop;
export const sampleResult = '+' + (sampleTrade.exit - sampleTrade.entry) / risk + 'R';

const chapters = [
  {
    title:'Plan',
    hook:`You made ${sampleResult}. Was it a good trade?`,
    copy:'Before entering, the trader wrote one rule: wait for the candle to close above 100. Risk and target were set in advance.',
    card:'The written plan',
    rows:[['Entry level','100.00'],['Stop','99.00'],['Target','102.00'],['Entry rule','Wait for the close']],
  },
  {
    title:'Log',
    hook:'The trade won. The entry was early.',
    copy:'Price touched 100, but the candle hadn’t closed. The trader entered anyway, then exited at the target.',
    card:'What actually happened',
    rows:[['Entry','100.00'],['Exit','102.00'],['Result',sampleResult + ' before fees'],['Confirmation','Not yet']],
  },
  {
    title:'Review',
    hook:'Keep the win. Fix the entry.',
    copy:'The target held, but the entry broke the written rule. Tagging it makes it easier to spot if the same mistake keeps happening.',
    card:'Review note',
    rows:[['Mistake','Entered before confirmation'],['Next trade','Wait for the candle to close']],
  },
  {
    title:'Score',
    hook:'The profit counts. So does the rule you broke.',
    copy:'Your journal keeps the result and the rule check separate. Rule-following is part of your Trader Score, so a winning result doesn’t erase the missed rule.',
    card:'The same trade, two signals',
    rows:[['Trade result',sampleResult],['Entry rule','Not followed']],
  },
];

function make(tag, className, content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content) element.textContent = content;
  return element;
}

export function mountLandingSampleTrade(landing) {
  const section = landing.querySelector('#lp-hz');
  const track = section?.querySelector('#lp-hztrack');
  const label = section?.querySelector('.lp-sec > .lp-lab');
  if (!track || !label) return false;

  const title = make('h2', 'lp-lab sample-method-label', 'The method / Sample trade');
  title.id = 'sample-method-title';
  label.replaceWith(title);
  section.setAttribute('aria-labelledby', title.id);
  section.classList.add('sample-method');

  track.replaceChildren(...chapters.map(({title: name, hook, copy, card, rows}, i) => {
    const count = String(i + 1).padStart(2, '0');
    const panel = make('div', 'lp-hzp');
    const number = make('div', 'lp-hzn', count);
    number.setAttribute('aria-hidden', 'true');
    const text = make('div', 'sample-method-copy');
    text.append(make('div', 'lp-lab', 'Step ' + count + ' / 04'), make('h3', '', name),
      make('p', 'sample-method-hook', hook), make('p', 'sample-method-description', copy));
    const exhibit = make('div', 'n-out lp-hzc sample-method-card');
    const list = make('dl');
    for (const [name, value] of rows) {
      const row = make('div');
      row.append(make('dt', '', name), make('dd', '', value));
      list.append(row);
    }
    exhibit.append(make('p', 'sample-method-card-title', card), list);
    if (i === chapters.length - 1) {
      const link = make('a', 'btn btn-primary sample-journal-cta', 'Start your journal');
      link.href = '/auth';
      link.dataset.publicAccount = 'Open your journal';
      link.dataset.accountPath = '/journal';
      exhibit.append(link);
    }
    panel.append(number, text, exhibit);
    return panel;
  }));
  return true;
}
