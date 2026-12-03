const tagToken=/^[\p{L}\p{N}_]{1,50}$/u;
const tokens=/(?<![\p{L}\p{N}_@])(?:https?:\/\/|www\.)[^\s<>"']+|(?<![\p{L}\p{N}_#])#[\p{L}\p{N}_]{1,50}(?![\p{L}\p{N}_])/giu;

export function normalizeHashtag(value) {
  if(typeof value!=='string')return '';
  const n=value.replace(/^#/,'').normalize('NFC').toLowerCase().normalize('NFC');
  return tagToken.test(n)?n:'';
}

function linkParts(raw) {
  const counts=Object.create(null),pairs={')':'(',']':'[','}':'{'};
  for(const char of raw)if('()[]{}'.includes(char))counts[char]=(counts[char]||0)+1;
  let end=raw.length;
  while(end){
    const char=raw[end-1],opening=pairs[char];
    if(/[.,!?;:]/u.test(char)){end--;continue;}
    if(!opening||(counts[char]??0)<=(counts[opening]??0))break;
    counts[char]--;end--;
  }
  const url=raw.slice(0,end);
  if(!url)return null;
  try{
    const parsed=new URL(/^www\./i.test(url)?'https://'+url:url);
    if(!['http:','https:'].includes(parsed.protocol)||!parsed.hostname||parsed.username||parsed.password)return null;
    return {value:url,href:parsed.href,suffix:raw.slice(url.length)};
  }catch{return null;}
}

export function formattedParts(value) {
  const text=String(value??'').normalize('NFC'),parts=[];
  let at=0;
  for(const match of text.matchAll(tokens)){
    const raw=match[0];
    const value=raw[0]==='#'?{tag:normalizeHashtag(raw),value:raw}:linkParts(raw);
    if(!value||(raw[0]==='#'&&!value.tag))continue;
    if(match.index>at)parts.push({value:text.slice(at,match.index)});
    parts.push(value.tag?{tag:value.tag,value:value.value}:{href:value.href,value:value.value});
    if(value.suffix)parts.push({value:value.suffix});
    at=match.index+raw.length;
  }
  if(at<text.length)parts.push({value:text.slice(at)});
  return parts;
}

// Deliberately never use innerHTML: posts, replies and link labels remain text.
export function appendFormattedText(element,value,{onHashtag,hashtags=true}={}) {
  element.classList.add('formatted-copy');
  for(const part of formattedParts(value)){
    if(!part.tag&&!part.href){element.append(part.value);continue;}
    const link=element.ownerDocument.createElement(part.tag&&!hashtags?'span':'a');
    link.textContent=part.value;
    link.className=part.tag?'formatted-hashtag':'formatted-link';
    if(part.tag){
      if(hashtags)link.href='/clubs?tag='+encodeURIComponent(part.tag);
      if(hashtags&&onHashtag)link.onclick=event=>{
        if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
        event.preventDefault();onHashtag(part.tag);
      };
    }else{
      link.href=part.href;link.target='_blank';link.rel='noopener noreferrer ugc';
    }
    element.append(link);
  }
  return element;
}
