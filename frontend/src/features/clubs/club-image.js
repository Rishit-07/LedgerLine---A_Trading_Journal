import { node, submit } from '../../pages/workspace-ui.js';
import { encodeUpload, filePreview, showClubImage } from './media.js';

export const clubImageDialog=`
<dialog class="n-out club-dialog" data-club-image-dialog aria-labelledby="club-image-title">
  <header class="club-dialog-head"><div><p class="club-kicker">Club settings</p><h2 id="club-image-title">Club image</h2></div><button class="btn btn-secondary" type="button" data-close-club-image>Close</button></header>
  <form class="ws-form" data-club-image-form>
    <div class="club-dialog-body">
      <div class="club-upload">
        <label>Choose club image<input type="file" data-edit-club-image-file required></label>
        <p>Choose a JPEG, PNG or WebP up to 512 KB. The image is cropped to a square.</p>
        <div class="club-image-preview" data-edit-club-image-preview></div>
        <p class="club-dialog-message" role="status" data-edit-club-image-file-status></p>
      </div>
      <p class="club-dialog-message" role="status" data-club-image-status></p>
    </div>
    <footer class="club-dialog-foot"><button type="button" class="btn btn-secondary" data-remove-club-image>Remove image</button><button class="btn btn-primary">Save image</button></footer>
  </form>
</dialog>`;

export function bindClubImages(page,request){
  const pick=selector=>page.querySelector(selector);
  const dialog=pick('[data-club-image-dialog]'),form=pick('[data-club-image-form]');
  const input=pick('[data-edit-club-image-file]'),status=pick('[data-club-image-status]');
  const remove=pick('[data-remove-club-image]'),edit=pick('[data-edit-club-image]');
  const preview=filePreview(input,pick('[data-edit-club-image-preview]'),pick('[data-edit-club-image-file-status]'),'clubImage','Selected club image preview');
  const cache=new Map(), observed=new WeakMap();
  const busy=()=>form.hasAttribute('aria-busy');
  let state, editing;
  pick('[data-close-club-image]').onclick=()=>{if(!busy())dialog.close();};
  dialog.addEventListener('cancel',event=>{if(busy())event.preventDefault();});
  dialog.addEventListener('close',()=>{form.reset();preview.clear();status.textContent='';editing=null;});
  edit.onclick=()=>{
    if(!state?.group?.owner||!state.data.clubImagesEnabled)return;
    editing={group:state.group,context:state};
    form.reset();status.textContent='';remove.hidden=!editing.group.hasClubImage;
    dialog.showModal();input.focus();
  };
  const save=async value=>{
    if(!editing)throw Error('Open your club to change its image.');
    const {group,context}=editing;
    await context.update({action:'club_image',id:group.id,clubImage:value});
    cache.delete(group.id);
    dialog.close();context.render();
    context.say(value?'Club image updated.':'Club image removed.');
    if(edit.isConnected&&!edit.hidden)edit.focus();
  };
  form.addEventListener('submit',event=>submit(event,status,async()=>save(await encodeUpload(input.files[0],'clubImage'))));
  remove.onclick=async()=>{
    if(busy())return;
    form.setAttribute('aria-busy','true');remove.disabled=true;status.textContent='Removing image…';
    try{await save(null);}catch(error){status.textContent=error.message;}
    finally{form.removeAttribute('aria-busy');remove.disabled=false;}
  };

  function load(layer,group){
    if(!layer.isConnected)return;
    let pending=cache.get(group.id);
    if(!pending){
      if(cache.size>=16)cache.delete(cache.keys().next().value);
      pending=request('/api/clubs?'+new URLSearchParams({clubImage:group.id}),'GET');
      cache.set(group.id,pending);
      pending.catch(()=>{if(cache.get(group.id)===pending)cache.delete(group.id);});
    }
    void pending.then(result=>{if(layer.isConnected)showClubImage(layer,result);}).catch(()=>{});
  }
  const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(!target.isConnected||isIntersecting)observer.unobserve(target);
      if(isIntersecting&&target.isConnected)load(target,observed.get(target));
    }
  },{rootMargin:'80px'}):null;
  if(observer)window.addEventListener('pagehide',()=>observer.disconnect(),{once:true});
  return {
    decorate(fallback,group){
      if(!group?.hasClubImage)return;
      fallback.classList.add('club-image-mark');
      const layer=node('span','','club-image-layer');layer.setAttribute('aria-hidden','true');
      fallback.append(layer);
      if(observer){observed.set(layer,group);observer.observe(layer);}
      else queueMicrotask(()=>load(layer,group));
    },
    paint(next){
      state=next;
      edit.hidden=!(state.group?.owner&&state.data.clubImagesEnabled);
    }
  };
}
