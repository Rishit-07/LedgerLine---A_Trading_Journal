import './route-filters.css';
import './workspace-overflow.css';
import { routeFilterIcon } from './route-filters.js';

const dots='<svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="1.75"/><circle cx="12" cy="12" r="1.75"/><circle cx="19" cy="12" r="1.75"/></svg>';

export function workspaceOverflowMarkup(content='', {filter=false}={}) {
  return '<details class="route-filter workspace-overflow"><summary class="btn btn-secondary route-filter-trigger" data-no-icon>' +
    (filter ? routeFilterIcon : dots) + '</summary><div class="route-filter-panel workspace-overflow-panel" role="group">'+content+'</div></details>';
}

export function bindWorkspaceOverflow(details,label) {
  const trigger=details.querySelector('summary');
  const panel=details.lastElementChild;
  panel.setAttribute('aria-label',label);
  const setSelection=(selection='')=>{
    const name=selection ? label+': '+selection : label;
    trigger.setAttribute('aria-label',name);
    trigger.title=name;
  };
  const close=({restore=false}={})=>{
    if(!details.open)return;
    const focused=details.contains(details.ownerDocument.activeElement);
    details.open=false;
    if(restore&&focused)trigger.focus({preventScroll:true});
  };
  details.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||!details.open||event.defaultPrevented)return;
    event.preventDefault();
    event.stopPropagation();
    close({restore:true});
  });
  details.addEventListener('focusout',event=>{
    if(event.relatedTarget&&!details.contains(event.relatedTarget))close();
  });
  details.addEventListener('click',event=>{
    // Some touch browsers don't focus a summary on tap.
    if(!details.open && trigger.contains(event.target))trigger.focus({preventScroll:true});
  });
  setSelection();
  return {details,panel,trigger,close,setSelection};
}

export function createWorkspaceOverflow(label,options) {
  const template=document.createElement('template');
  template.innerHTML=workspaceOverflowMarkup('',options);
  return bindWorkspaceOverflow(template.content.firstElementChild,label);
}
