import QRCode from 'qrcode';
import { clubInviteHash } from './invite-route.js';
import './invite-card.css';

export const clubInviteMarkup = `
  <dialog class="club-share-dialog" data-club-share aria-labelledby="club-share-title">
    <header><h2 id="club-share-title">Share a club invite</h2>
      <form method="dialog"><button class="btn btn-secondary" type="submit" autofocus>Close</button></form>
    </header>
    <canvas width="960" height="960" role="img" data-club-share-canvas></canvas>
    <p class="club-share-help">Anyone with this invite can use your club’s code. Only share it with people you want to invite.</p>
    <label class="club-share-link">Invite link<input class="n-in" type="text" readonly data-club-share-link></label>
    <div class="club-share-actions">
      <button class="btn btn-primary" type="button" data-club-share-native hidden>Share</button>
      <button class="btn btn-secondary" type="button" data-club-share-copy>Copy link</button>
      <button class="btn btn-secondary" type="button" data-club-share-save>Save image</button>
    </div>
    <p role="status" class="club-share-status" data-club-share-status></p>
  </dialog>`;

export function round(ctx,x,y,w,h,r,fill) {
  ctx.fillStyle=fill;
  ctx.beginPath();
  ctx.roundRect(x,y,w,h,r);
  ctx.fill();
}

export function write(ctx, content, x, y, size, color='#fff', weight=700, font='system-ui') {
  ctx.fillStyle=color;
  ctx.font=weight+' '+size+'px '+font;
  ctx.fillText(content,x,y);
}

export function clubTitle(ctx,name) {
  // Wrap at word boundaries when possible and fit long, unbroken club names too.
  const chars=Array.from(name.trim() || 'LedgerLine club');
  let start=0;
  const lines=[];
  for(let i=0;i<chars.length;i++){
    const word=chars.slice(start,i+1).join('');
    if(ctx.measureText(word).width<=820)continue;
    const space=chars.slice(start,i).lastIndexOf(' ');
    const stop=space>0?start+space:Math.max(start+1,i);
    lines.push(chars.slice(start,stop).join('').trim());
    start=stop;
    while(chars[start]===' ')start++;
    i=start-1;
  }
  if(start<chars.length)lines.push(chars.slice(start).join('').trim());
  return lines;
}

export function drawTally(ctx) {
  ctx.save();
  ctx.translate(692,521);
  ctx.rotate(-0.14);
  round(ctx,-125,-104,248,220,78,'#34309f');
  round(ctx,-125,-120,248,220,78,'#c4bdff');
  round(ctx,-89,-81,176,143,52,'#a29bff');
  ctx.strokeStyle='#f0edff';
  ctx.lineWidth=8;
  ctx.lineCap='round';
  for(const [x,y,h] of [[-51,2,26],[0,-21,66],[50,12,38]]){
    ctx.beginPath();ctx.moveTo(x,y-h/2-14);ctx.lineTo(x,y+h/2+14);ctx.stroke();
    round(ctx,x-13,y-h/2,26,h,7,'#382f92');
  }
  ctx.restore();
}

export function drawClubInvite(canvas, {name,code,link}) {
  const ctx=canvas.getContext('2d');
  if(!ctx)throw new Error('Image rendering is unavailable.');
  canvas.width=canvas.height=960;
  const color=ctx.createLinearGradient(0,0,960,960);
  color.addColorStop(0,'#3931aa');
  color.addColorStop(1,'#5442d3');
  ctx.fillStyle=color;
  ctx.fillRect(0,0,960,960);
  round(ctx,62,57,203,58,29,'#29247d');
  write(ctx,'CLUB INVITE',82,96,27);
  write(ctx,'You’re invited to',64,192,44,'#e9e5ff');
  let size=76;
  ctx.font='800 '+size+'px system-ui';
  let lines=clubTitle(ctx,name);
  while(lines.length>2 && size>34){
    size-=4;
    ctx.font='800 '+size+'px system-ui';
    lines=clubTitle(ctx,name);
  }
  lines.forEach((line,i)=>write(ctx,line,60,272+i*(size+3),size,'#fff',800));

  drawTally(ctx);
  const {modules}=QRCode.create(link,{errorCorrectionLevel:'M'});
  const unit=Math.floor(354/(modules.size+8));
  const side=(modules.size+8)*unit;
  const x=64+Math.floor((354-side)/2),y=396+Math.floor((354-side)/2);
  round(ctx,64,396,354,354,32,'#fff');
  // Keep four blank modules around the unmodified matrix. No logos or gradients in the code.
  ctx.fillStyle='#fff';
  ctx.fillRect(x,y,side,side);
  ctx.fillStyle='#191626';
  for(let row=0;row<modules.size;row++)for(let col=0;col<modules.size;col++)
    if(modules.get(row,col))ctx.fillRect(x+(col+4)*unit,y+(row+4)*unit,unit,unit);
  write(ctx,'Scan to open the invite',455,694,29,'#fff');
  write(ctx,'or enter this code in Clubs',455,732,24,'#e9e5ff',550);
  write(ctx,code,64,805,31,'#fff',650,'monospace');
  write(ctx,'LedgerLine',64,905,37,'#e9e5ff',800);
}

export function bindClubInvite(page) {
  const dialog=page.querySelector('[data-club-share]');
  const find=selector=>dialog.querySelector(selector);
  const canvas=find('[data-club-share-canvas]'),linkInput=find('[data-club-share-link]');
  const status=find('[data-club-share-status]'),share=find('[data-club-share-native]');
  const save=find('[data-club-share-save]');
  let state;
  const download=file=>{
    const url=URL.createObjectURL(file);
    const anchor=document.createElement('a');
    anchor.download=file.name;anchor.href=url;
    document.body.append(anchor);anchor.click();anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  find('[data-club-share-copy]').onclick=async()=>{
    if(!state)return;
    try {await navigator.clipboard.writeText(state.link);status.textContent='Invite link copied.';}
    catch {linkInput.focus();linkInput.select();status.textContent='The link is selected. Use your device’s copy command.';}
  };
  save.onclick=()=>{if(state?.file){download(state.file);status.textContent='Invite card downloaded.';}};
  share.onclick=async()=>{
    if(!state)return;
    const {file,link,name}=state;
    const title='Join '+name+' on LedgerLine';
    const linkData={title,text:title,url:link};
    const fileData=file?{...linkData,files:[file]}:null;
    let payload=linkData;
    try {
      if(fileData&&navigator.canShare?.(fileData))payload=fileData;
      else if(file&&navigator.canShare?.({files:[file]}))payload={files:[file],title};
      await navigator.share(payload);
    }catch(error){
      if(error.name!=='AbortError')status.textContent='Could not share here. Copy the link or save the image instead.';
    }
  };
  dialog.addEventListener('close',()=>{
    if(dialog.open)return;
    state=null;
    linkInput.value='';
    canvas.width=canvas.width;
    canvas.removeAttribute('aria-label');
  });
  return ({name,code})=>{
    const hash=clubInviteHash(code);
    if(!hash)return;
    const link=new URL('/clubs'+hash,location.origin).href;
    const current=state={name,link,file:null};
    linkInput.value=link;
    share.hidden=typeof navigator.share!=='function';
    status.textContent='';
    canvas.hidden=false;
    save.disabled=true;
    dialog.showModal();
    try {
      drawClubInvite(canvas,{name,code,link});
      canvas.setAttribute('aria-label','Club invite card for '+name+' with a QR code. The same invite link is available below.');
      canvas.toBlob(blob=>{
        if(state!==current||!dialog.open)return;
        if(blob&&typeof File==='function'){
          current.file=new File([blob],'ledgerline-club-invite.png',{type:'image/png'});save.disabled=false;
        }else status.textContent='Unable to save an image. You can still copy the invite link.';
      },'image/png');
    }catch{
      canvas.hidden=true;
      status.textContent='Could not render the QR card. You can still copy the invite link.';
    }
  };
}
