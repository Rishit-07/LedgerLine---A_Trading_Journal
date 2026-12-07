import {clubMyPosts,myPostsOptions} from './club-my-posts.js';
import {clubLeaderboard} from './club-leaderboard.js';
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
      const params=new URL(request.url,'http://localhost').searchParams;
      const replyMedia=params.get('replyMedia'),clubImage=params.get('clubImage');
      const id=params.get('id'), banner=params.get('banner'), media=params.get('media'), memberPreview=params.get('memberPreview');
      if(kind==='club'&&request.method==='GET'&&params.get('myPosts')==='1'){
        const options=myPostsOptions(params);
        const query=async(sql,values)=>(await pool.query(sql,values)).rows;
        return send(response,200,await clubMyPosts(query,claims.uid,options));
      }
      if(kind==='club'&&request.method==='GET'&&memberPreview!==null){
        const query=async(sql,values)=>(await pool.query(sql,values)).rows;
        return send(response,200,await groupStore(query,kind).memberPreview(memberPreview));
      }
      if(kind==='club'&&request.method==='GET'&&params.get('leaderboard')==='1'){
        const query=async(sql,values)=>(await pool.query(sql,values)).rows;
        return send(response,200,await clubLeaderboard(query,claims.uid,id,params.get('days')??'30'));
      }
      let input;
      if(request.method==='POST'){
        const {error,data}=await readJson(request,kind==='club'?clubJsonLimit:8192);
        if(error||!data||typeof data!=='object'||Array.isArray(data))return send(response,error??400,{error:'Check the form details.'});
        input={action:'create',...data};
        if(kind==='club'&&(input.banner!=null||input.media!=null||input.clubImage!=null)&&!uploadLimit(claims.uid).allowed)
          return send(response,429,{error:'Too many uploads. Wait a minute and try again.'});
        if(kind==='club')input=await prepareClubUploads(input,claims.uid);
      }
      db=await pool.connect();
      await db.query('BEGIN');
      const store=groupStore(async(sql,values)=>(await db.query(sql,values)).rows,kind);
      const data=input?await store.change(claims.uid,input)
        :kind==='club'&&(banner!==null||media!==null||replyMedia!==null||clubImage!==null)?await store.getUpload(claims.uid,{banner,media,replyMedia,clubImage,id})
        :await store.groups(claims.uid,id);
      await db.query('COMMIT');
      send(response,200,data);
    } catch(error){
      if(db)await db.query('ROLLBACK').catch(()=>{});
      send(response,error.status??503,{error:error.status?error.message:'Community unavailable.',reason:error.reason});
    } finally {db?.release();}
  };
}
