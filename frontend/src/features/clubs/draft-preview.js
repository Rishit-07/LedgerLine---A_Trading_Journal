import { appendFormattedText } from '../community/formatted-text.js';
import './draft-preview.css';

export function bindPostDraftPreview(form,{hashtags=true}={}) {
  const field=form.elements.body;
  const details=form.querySelector('[data-post-draft-preview]');
  if(!field||!details)return;
  const preview=details.querySelector('[data-post-draft-body]');
  function paint() {
    const value=field.value.trim();
    details.hidden=!value;
    if(!value)details.open=false;
    preview.replaceChildren();
    if(details.open&&value)appendFormattedText(preview,value,{hashtags:typeof hashtags==='function'?hashtags():hashtags});
  }
  field.addEventListener('input',paint);
  details.addEventListener('toggle',paint);
  form.addEventListener('reset',()=>queueMicrotask(paint));
  return paint;
}

export const postDraftPreviewMarkup='<details class="post-draft-preview" data-post-draft-preview hidden><summary>Preview formatting</summary><div data-post-draft-body></div></details>';
