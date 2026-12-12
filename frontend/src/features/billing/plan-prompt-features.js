// Only tools with a real plan difference. Page visits alone are not a trigger.
export const PLAN_PROMPT_FEATURES={
 'mt5-sync':{
  moment:'import', label:'Trade import', headline:'Sync trades from MT5.',
  detail:'Keep uploading files on Free, or sync new trades directly from MT5 with Pro.',
  rows:[['Upload MT5 reports','Included','Included'],['Live MT5 sync','Not included','Included']],
 },
 'trade-replay':{
  moment:'review',label:'Trade Replay', headline:'See the trade again.',
  detail:'Look back at your entries on the chart. Pro gives you more Trade Replays.',
  rows:[['Trade journal','Included','Included'],['Trade Replay','Limited use','Higher allowance']],
 },
 'mistake-lab':{
  moment:'mistake',label:'Mistake Lab',headline:'Spot the repeat mistakes.',
  detail:'Keep tagging habits on Free. Pro gives you more room to review them.',
  rows:[['Tag a mistake','Limited use','Higher allowance'],['AI habit insight','Limited use','Higher allowance']],
 },
 'ai-coach':{
  moment:'coach',label:'AI Coach',headline:'Ask more of your journal.',
  detail:'Bring more questions to AI Coach with Pro’s higher allowance.',
  rows:[['Ask your journal','Limited use','Higher allowance'],['AI tools','Daily token budget','Monthly budget + hourly cap']],
 },
 'ai-reports':{
  moment:'report',label:'AI Reports',headline:'Review more than a week.',
  detail:'Keep the weekly summary on Free. Pro adds monthly reviews and more report types.',
  rows:[['Weekly summary','Included','Included'],['Monthly reviews','Not included','Included']],
 },
 'replay-review':{
  moment:'replay-review',label:'AI trade review',headline:'Review the trade while it’s fresh.',
  detail:'Get more AI trade reviews on Pro to revisit the setup and the rules you followed.',
  rows:[['Trade Replay','Limited use','Higher allowance'],['AI trade review','Limited use','Higher allowance']],
 },
 'habit-insight':{
  moment:'habit',label:'AI habit insight',headline:'Find one habit to work on.',
  detail:'Use your saved mistake tags to choose what to practice next. Pro includes more AI habit insights.',
  rows:[['Mistake tags','Limited use','Higher allowance'],['AI habit insight','Limited use','Higher allowance']],
 },
};

export const featureForMoment=Object.fromEntries(Object.entries(PLAN_PROMPT_FEATURES).map(([variant,v])=>[v.moment,variant]));
