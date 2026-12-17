// Only the empty space animates; message content and acknowledgement update immediately.
export function captureRemovalGap(row, reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches) {
 if(!row || reduced() || !row.animate)return null;
 const height=row.getBoundingClientRect().height+(parseFloat(getComputedStyle(row).marginTop)||0);
 if(height<=0)return null;
 let next=row.nextElementSibling;
 while(next&&!next.dataset.messageId)next=next.nextElementSibling;
 return {height,before:next?.dataset.messageId};
}

export function collapseRemovalGap(log,gap) {
 if(!gap||!log||!log.querySelector('[data-message-id]'))return;
 const atBottom=log.scrollHeight-log.scrollTop-log.clientHeight<4;
 const spacer=log.ownerDocument.createElement('div');
 spacer.setAttribute('aria-hidden','true');
 spacer.style.cssText='pointer-events:none;overflow-anchor:none;flex:none;';
 const next=[...log.querySelectorAll('[data-message-id]')].find(row=>row.dataset.messageId===gap.before);
 log.insertBefore(spacer,next??null);
 const animation=spacer.animate([{height:gap.height+'px'},{height:'0px'}],{duration:175,easing:'cubic-bezier(.2,.72,.27,1)'});
 if(atBottom)log.scrollTop=log.scrollHeight;
 animation.finished.then(()=>spacer.remove(),()=>spacer.remove());
}
