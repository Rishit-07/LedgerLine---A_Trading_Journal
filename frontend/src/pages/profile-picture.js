import { profileInitials } from './profile-name.js';
import {node} from './workspace-ui.js';

export const avatarUrl = base64 => base64 ? 'data:image/jpeg;base64,'+base64.replace(/\s/g,'') : '';

export function communityAvatar(name, photo) {
  const initials=profileInitials(name);
  const avatar=node('span',initials,'community-initial n-in');
  avatar.setAttribute('aria-hidden','true');
  if(photo){
    const image=node('img');
    image.alt='';
    image.loading='lazy';
    image.decoding='async';
    image.width=42; image.height=42;
    image.src=avatarUrl(photo);
    image.onerror=()=>image.remove();
    avatar.append(image);
  }
  return avatar;
}
