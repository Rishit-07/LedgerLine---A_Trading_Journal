import {readJson,send} from './http.js';
import {createRateLimiter} from './guard.js';

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const clubPresenceTtl=55_000;
const validId=id=>typeof id==='string'&&uuid.test(id);
const validUid=uid=>typeof uid==='string'&&uid.length>0&&uid.length<=128&&!/[\x00-\x1f\x7f]/.test(uid);

export function createClubPresenceStore({now=Date.now,limit=5000}={}) {
  // One short-lived marker per user, in memory only. A new club/tab replaces their old marker.
  const markers=new Map();
  return {
    clear(uid,room,visit) {
      const marker=markers.get(uid);
      if(marker?.room===room&&marker.visit===visit)markers.delete(uid);
    },
    heartbeat(uid,room,visit) {
      const time=now();
      if(markers.size>=limit) {
        for(const [key,marker] of markers)if(marker.until<=time)markers.delete(key);
        if(markers.size>=limit&&!markers.has(uid))markers.delete(markers.keys().next().value);
      }
      markers.delete(uid);
      markers.set(uid,{room,visit,until:time+clubPresenceTtl});
    },
    online(room,ids) {
      const time=now();
      return ids.filter(uid=>{
        const marker=markers.get(uid);
        if(marker&&marker.until<=time){markers.delete(uid);return false;}
        return marker?.room===room;
      });
    }
  };
}

export function createClubPresenceHandler(pool,authenticate,{now=Date.now}={}) {
  const markers=createClubPresenceStore({now});
  const rate=createRateLimiter({windowMs:60_000,max:24,now});
  return async (req,res)=>{
    const claims=await authenticate(req,res);
    if(!claims)return;
    const {data,error}=await readJson(req,12_000);
    if(error)return send(res,error,{error:'Invalid Clubs presence request.'});
    const {club,visit,action,ids=[]}=data??{};
    if(!validId(club)||!validId(visit)||!['read','online','clear'].includes(action)||
        !Array.isArray(ids)||ids.length>80||!ids.every(validUid))return send(res,400,{error:'Invalid Clubs presence request.'});
    const room=club.toLowerCase();
    // A user can always clear their own marker, even after membership was revoked.
    if(action==='clear'){markers.clear(claims.uid,room,visit);return send(res,200,{online:[]});}
    if(!rate(claims.uid).allowed)return send(res,429,{error:'Please wait before checking Clubs presence again.'});
    try{
      // Probe membership and only the requested, current roster entries in one snapshot.
      // No list of online identities, join times or device/session identifiers is disclosed.
      const {rows:[row]}=await pool.query(`WITH viewer AS MATERIALIZED (
        SELECT club_id FROM club_members WHERE club_id=$1 AND user_id=$2
      )
      SELECT EXISTS(SELECT 1 FROM viewer) AS allowed, ARRAY(
        SELECT m.user_id FROM club_members m JOIN viewer v USING(club_id)
        WHERE m.user_id=ANY($3::text[])
      ) AS ids`,[room,claims.uid,[...new Set(ids)]]);
      if(!row?.allowed){
        markers.clear(claims.uid,room,visit);
        return send(res,403,{error:'Join this club to view presence.'});
      }
      if(action==='online')markers.heartbeat(claims.uid,room,visit);
      return send(res,200,{online:markers.online(room,row.ids)});
    }catch{return send(res,503,{error:'Clubs presence is temporarily unavailable.'});}
  };
}
