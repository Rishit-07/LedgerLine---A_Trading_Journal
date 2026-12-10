import {lookup} from 'node:dns/promises';
import {get} from 'node:https';
import {BlockList,isIPv4,isIP} from 'node:net';
import {prepareScreenedChatImage} from './image-moderation.js';

const HTML_LIMIT = 128 * 1024, IMAGE_LIMIT = 1024 * 1024;
const IMAGE_MIME = new Set(['image/jpeg','image/png','image/webp','image/gif']);
const RESERVED = new BlockList();
for (const [base,bits] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],
  ['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],
  ['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4],
]) RESERVED.addSubnet(base,bits);

export function safePreviewUrl(href) {
  try {
    const url = new URL(href);
    // Public DNS names, HTTPS on its public default port, no credentials or IP literals.
    if (url.protocol!=='https:' || url.port || url.username || url.password || url.href.length>2000 ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i.test(url.hostname) ||
        isIP(url.hostname) || /\.(?:localhost|local|internal|lan|home|onion|test|invalid|example|arpa)$/i.test(url.hostname)) return null;
    url.hash='';
    return url;
  } catch { return null; }
}

export const publicPreviewAddress = ip => isIPv4(ip) && !RESERVED.check(ip);

function limitedBySignal(promise,signal) {
  if(signal.aborted)return Promise.reject(signal.reason);
  return new Promise((resolve,reject)=>{
    const aborted=()=>reject(signal.reason);
    signal.addEventListener('abort',aborted,{once:true});
    promise.then(resolve,reject).finally(()=>signal.removeEventListener('abort',aborted));
  });
}

async function fetchPinned(url, acceptsHtml, signal) {
  // Force and validate IPv4, then use exactly the validated address for the socket.
  // TLS certificate validation and SNI still use the original DNS name.
  const addresses=await limitedBySignal(lookup(url.hostname+'.',{all:true,family:4}),signal);
  if(!addresses.length || !addresses.every(a=>a.family===4&&publicPreviewAddress(a.address)))return null;
  const ip=addresses[0].address;
  return new Promise((resolve,reject)=>{
    const req=get(url,{
      signal, agent:false, family:4, autoSelectFamily:false, maxHeaderSize:16*1024,
      lookup(host,opts,done){done(null,ip,4);},
      headers:{Accept:acceptsHtml?'text/html,image/jpeg,image/png,image/webp,image/gif':'image/jpeg,image/png,image/webp,image/gif','Accept-Encoding':'identity'},
    },response=>{
      const type=response.headers['content-type']?.split(';')[0].trim().toLowerCase();
      const html=acceptsHtml&&type==='text/html';
      const limit=html?HTML_LIMIT:IMAGE_LIMIT;
      if(response.statusCode!==200||(!html&&!IMAGE_MIME.has(type))||
         (response.headers['content-encoding']&&!/^identity$/i.test(response.headers['content-encoding']))||
         Number(response.headers['content-length'])>limit&&!html){resolve(null);response.destroy();return;}
      const chunks=[];let size=0;
      response.on('data',chunk=>{
        if(size+chunk.length>limit){
          if(html){chunks.push(chunk.subarray(0,limit-size));resolve({type,bytes:Buffer.concat(chunks)});}
          else resolve(null);
          response.destroy();return;
        }
        chunks.push(chunk);size+=chunk.length;
      });
      response.on('end',()=>resolve({type,bytes:Buffer.concat(chunks)}));
      response.on('error',reject);response.on('aborted',()=>reject(new Error('Preview stopped.')));
    });
    req.on('error',reject);
  });
}

export function previewImageUrl(html,base) {
  // Scan just the bounded document head; the result is data, never injected as markup.
  const head=html.split(/<\/head\s*>|<body\b/i,1)[0].replace(/<!--[\s\S]*?(?:-->|$)|<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,'');
  for(const m of head.matchAll(/<meta\s+((?:"[^"]*"|'[^']*'|[^'">]){0,3000})>/gi)){
    const attrs=new Map();
    for(const a of m[1].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+))/g)){
      attrs.set(a[1].toLowerCase(),a[2]??a[3]??a[4]);
    }
    const key=(attrs.get('property')??attrs.get('name'))?.toLowerCase();
    if(!['og:image','og:image:secure_url','twitter:image','twitter:image:src'].includes(key))continue;
    const content=attrs.get('content')?.trim().replace(/&(?:amp|#38|#x26);/gi,'&');
    if(!content)continue;
    try {const image=safePreviewUrl(new URL(content,base).href);if(image)return image;}
    catch{}
  }
  return null;
}

export function createLinkPreview({read=fetchPinned, prepare=prepareScreenedChatImage}={}){
  return async(href,uid)=>{
    const url=safePreviewUrl(href);
    if(!url)return null;
    const signal=AbortSignal.timeout(3700);
    try {
      let result=await read(url,true,signal);
      if(result?.type==='text/html'){
        const image=previewImageUrl(result.bytes.toString('utf8'),url);
        if(!image)return null;
        result=await read(image,false,signal);
      }
      if(!IMAGE_MIME.has(result?.type)||!result.bytes.length)return null;
      // Fail closed if the app’s moderation is unavailable or disabled.
      const safe=await prepare(result.bytes,uid);
      return safe?{data:safe.toString('base64')}:null;
    } catch {return null;}
  };
}

export const getChatLinkPreview=createLinkPreview();
