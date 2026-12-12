import {botSvg} from '../ledger-bot/svg.js';
const svgNS='http://www.w3.org/2000/svg';

export function planPromptMascot(style='free'){
  // Use Ledger's own SVG; the frames mount in the same group as the eyes.
  const {svg,look}=botSvg('calm');
  svg.setAttribute('viewBox','63 43 174 156');
  const glasses=document.createElementNS(svgNS,'g');
  glasses.setAttribute('class','plan-prompt-glasses');
  glasses.innerHTML='<path fill="#172235" d="M-35-20h27c4 0 6 2 6 6h4c0-4 2-6 6-6h27v4l-6 2-2 13c-1 5-5 8-10 8H7C1 7-3 3-4-2l-1-6h-2l-1 6c-1 5-5 9-11 9h-7c-5 0-9-3-10-8l-2-13-5-2v-4z"/><path d="m-31-13 8-5m25 9 10-8" stroke="#bac8f7" stroke-opacity=".8" stroke-width="2" stroke-linecap="round"/>';
  if(style==='free')look?.append(glasses);
  else{
    const pin=document.createElementNS(svgNS,'path');
    pin.setAttribute('d',style==='mentor'?'M-52-46h18l-9 11z':'M-53-46h18v9h-18z');
    pin.setAttribute('fill','#eef4ff');
    pin.setAttribute('stroke','#3348b7');
    pin.setAttribute('stroke-width','1.5');
    look?.append(pin);
  }
  const art=document.createElement('div');art.className='plan-prompt-art';art.setAttribute('aria-hidden','true');
  art.append(svg);return art;
}

