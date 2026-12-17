const SLOP=10;
const COMMIT=56;
const INTERACTIVE='a,button,input,select,textarea,label,audio,video,summary,[contenteditable],[role="button"]';

// Touch and pen only. Let the browser own vertical scrolling, zoom and selection.
export function bindSwipeReply(card,onReply,visual=card){
 let gesture=null;
 const reset=()=>{
  gesture=null;
  visual.classList.remove('ch-reply-dragging','ch-reply-armed');
  visual.style.removeProperty('--ch-reply-offset');
 };
 card.addEventListener('pointerdown',event=>{
  if(!event.isPrimary){reset();return;}
  if(!['touch','pen'].includes(event.pointerType)||event.button!==0||event.target.closest?.(INTERACTIVE))return;
  gesture={id:event.pointerId,x:event.clientX,y:event.clientY,locked:false};
 });
 const update=event=>{
  if(gesture?.id!==event.pointerId)return false;
  const dx=event.clientX-gesture.x,dy=Math.abs(event.clientY-gesture.y);
  if(!gesture.locked){
   if(Math.max(Math.abs(dx),dy)<SLOP)return false;
   if(dx<=0||dx<dy*1.35){reset();return false;}
   gesture.locked=true;
  }
  if(dy>36&&dy>dx*.75){reset();return false;}
  const offset=Math.min(46,Math.max(0,dx*.7));
  visual.style.setProperty('--ch-reply-offset',offset+'px');
  visual.classList.add('ch-reply-dragging');
  visual.classList.toggle('ch-reply-armed',dx>=COMMIT);
  return dx>=COMMIT;
 };
 card.addEventListener('pointermove',update,{passive:true});
 card.addEventListener('pointerup',event=>{
  if(gesture?.id!==event.pointerId)return;
  const ready=gesture.locked&&update(event);
  reset();
  if(ready&&card.isConnected)onReply();
 });
 for(const type of ['pointercancel','lostpointercapture'])card.addEventListener(type,event=>{
  if(gesture?.id===event.pointerId)reset();
 });
 card.addEventListener('contextmenu',reset);
}
