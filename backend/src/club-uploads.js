import sharp from 'sharp';
import {checkSharedImage} from './image-moderation.js';

const MiB = 1024 * 1024;
export const clubJsonLimit = 4 * MiB + 24_000;
export const clubMediaQuota = 30 * MiB;

function invalid(message, status=400) {
  throw Object.assign(new Error(message), {status});
}

function decode(base64, limit) {
  if (typeof base64 !== 'string' || base64.length > Math.ceil(limit/3)*4) invalid('Choose a supported file within the size limit.',413);
  const bytes=Buffer.from(base64,'base64');
  if (!bytes.length||bytes.length>limit||bytes.toString('base64')!==base64) invalid('Choose a valid file within the size limit.');
  return bytes;
}

async function normalizedImage(base64, variant, uid) {
  const limit=variant==='clubImage'?MiB/2:2*MiB;
  const bytes=decode(base64,limit);
  try {
    const image=sharp(bytes,{limitInputPixels:6000*4000,failOn:'warning'});
    if (!['jpeg','png','webp'].includes((await image.metadata()).format)) invalid('Choose a JPG, PNG or WebP image.');
    image.rotate();
    if(variant==='banner')image.resize(1200,420,{fit:'cover',position:'centre'});
    else if(variant==='clubImage')image.resize(320,320,{fit:'cover',position:'centre'});
    else image.resize(1280,1280,{fit:'inside',withoutEnlargement:true});
    const output=await image.flatten({background:'#f3f2ec'}).jpeg({quality:84}).toBuffer();
    if(output.length>limit)invalid('Choose a smaller image.',413);
    await checkSharedImage(output,uid);
    return {type:'image/jpeg',bytes:output};
  } catch(error) {
    if(error.status)throw error;
    invalid('Choose a valid JPG, PNG or WebP image.');
  }
}

function mp4(bytes) {
  // Check complete top-level boxes, a video-compatible container brand, and the media payload.
  if(bytes.length<24||bytes.toString('ascii',4,8)!=='ftyp')return false;
  if(!/^(?:isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash|hvc1|hev1|vp09)$/.test(bytes.toString('ascii',8,12)))return false;
  let at=0, meta=false, content=false, elements=0;
  while(at<bytes.length&&elements++<4096){
    if(at+8>bytes.length)return false;
    const type=bytes.toString('ascii',at+4,at+8);
    const len=bytes.readUInt32BE(at);
    const end=len===0?bytes.length:at+len;
    if((len!==0&&len<8)||end>bytes.length||end<=at+7)return false;
    if(type==='moov'&&end>at+8)meta=true;
    if(type==='mdat'&&end>at+8)content=true;
    at=end;
  }
  return at===bytes.length&&meta&&content;
}

function vint(buffer, offset) {
  let mask=128,length=1;
  const first=buffer[offset];
  if(!first)return null;
  while(!(first&mask)){mask>>=1;length++;}
  if(length>4||offset+length>buffer.length)return null;
  let value=first&(mask-1);
  for(let i=1;i<length;i++) value=value*256+buffer[offset+i];
  return {value,length};
}

function webm(bytes) {
  if(bytes.length<22||bytes.readUInt32BE(0)!==0x1a45dfa3)return false;
  const header=vint(bytes,4);
  if(!header)return false;
  let at=4+header.length;
  const end=at+header.value;
  if(end+5>=bytes.length||end>4096||bytes.readUInt32BE(end)!==0x18538067)return false;
  let webmType=false;
  while(at<end){
    const key=vint(bytes,at);
    if(!key)return false;
    const id=bytes.subarray(at,at+key.length).toString('hex');
    at+=key.length;
    const size=vint(bytes,at);
    if(!size)return false;
    at+=size.length;
    if(at+size.value>end)return false;
    if(id==='4282')webmType=bytes.toString('ascii',at,at+size.value)==='webm';
    at+=size.value;
  }
  return webmType&&at===end;
}

// Documents are PDF only, stored as-is and only ever offered as a download. Anything that can run or launch something is refused.
function pdf(bytes) {
  if(bytes.length<64||bytes.toString('latin1',0,5)!=='%PDF-')return false;
  const text=bytes.toString('latin1');
  if(!text.slice(-2048).includes('%%EOF'))return false;
  if(/\/(?:JavaScript|JS|Launch|EmbeddedFile|OpenAction|AA|RichMedia|XFA|SubmitForm|ImportData)(?![A-Za-z0-9])/.test(text))return false;
  return !/\/[A-Za-z]*#[0-9A-Fa-f]{2}/.test(text);
}
export function cleanFileName(value) {
  const base=String(value??'').split(/[\\/]/).pop().replace(/[^\w .()+-]/g,'').trim().slice(0,100);
  return /\.pdf$/i.test(base)&&base.length>4?base:'document.pdf';
}

// The server never serves the original image bytes, and only serves videos as allow-listed MIME over authenticated JSON.
export async function prepareClubUploads(input,uid) {
  const {action,format,banner,media}=input;
  if(action==='club_image'||(action==='create'&&input.clubImage!==undefined)){
    if(action==='club_image'&&input.clubImage===undefined)invalid('Choose a club image or remove the current one.');
    input={...input,clubImage:input.clubImage===null?null:await normalizedImage(input.clubImage,'clubImage',uid)};
  }
  if(action==='banner'||(action==='create'&&banner!==undefined)){
    if(action==='banner'&&banner===undefined)invalid('Choose a banner image or remove the current one.');
    return {...input,banner:banner===null?null:await normalizedImage(banner,'banner',uid)};
  }
  if(action==='reply'&&media!=null){
    if(!['photo','document'].includes(input.mediaKind))invalid('Choose an image or a PDF.');
    const prepared=await prepareClubUploads({action:'discussion',format:input.mediaKind,media},uid);
    return {...input,media:prepared.media,fileName:input.mediaKind==='document'?cleanFileName(input.fileName):null};
  }
  if(action==='discussion'&&format==='photo')return {...input,media:await normalizedImage(media,false,uid)};
  if(action==='discussion'&&format==='document'){
    const bytes=decode(media,3*MiB);
    if(!pdf(bytes))invalid('Choose a valid PDF without scripts or embedded files.');
    return {...input,media:{type:'application/pdf',bytes}};
  }
  if(action==='discussion'&&format==='video'){
    const bytes=decode(media,3*MiB);
    const type=mp4(bytes)?'video/mp4':webm(bytes)?'video/webm':null;
    if(!type)invalid('Choose a valid MP4 or WebM video.');
    return {...input,media:{type,bytes}};
  }
  return input;
}
