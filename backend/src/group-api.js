import {groupStore} from './community.js';
import {readJson,send} from './http.js';
import {clubJsonLimit,prepareClubUploads} from './club-uploads.js';
import {createRateLimiter} from './guard.js';

export function groupHandler(pool,authenticate,kind) {
  const uploadLimit=createRateLimiter({windowMs:60_000,max:8});
  return async function handle(request,response) {
    const claims=await authenticate(request,response);
    if(!claims)return;
    let db;
    try {
      let input;
      if(request.method==='POST'){
        const {error,data}=await readJson(request,kind==='club'?clubJsonLimit:8192);
        if(error||!data||typeof data!=='object'||Array.isArray(data))return send(response,error??400,{error:'Check the form details.'});
        input={action:'create',...data};
        if(kind==='club'&&(input.banner!=null||input.media!=null)&&!uploadLimit(claims.uid).allowed)
          return send(response,429,{error:'Too many uploads. Wait a minute and try again.'});
        if(kind==='club')input=await prepareClubUploads(input);
      }
      db=await pool.connect();
      await db.query('BEGIN');
      const store=groupStore(async(sql,params)=>(await db.query(sql,params)).rows,kind);
      const params=new URL(request.url,'http://localhost').searchParams;
      const id=params.get('id'), banner=params.get('banner'), media=params.get('media');
      const data=input?await store.change(claims.uid,input)
        :kind==='club'&&(banner!==null||media!==null)?await store.getUpload(claims.uid,{banner,media,id})
        :await store.groups(claims.uid,id);
      await db.query('COMMIT');
      send(response,200,data);
    } catch(error){
      if(db)await db.query('ROLLBACK').catch(()=>{});
      send(response,error.status??503,{error:error.status?error.message:'Community unavailable.',reason:error.reason});
    } finally {db?.release();}
  };
}
