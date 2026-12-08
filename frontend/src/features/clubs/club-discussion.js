import { captureMotionLayout } from '../../microinteractions.js';
import { node, button, formatDate } from '../../pages/workspace-ui.js';
import { memberAvatar, memberName } from './member-identity.js';
import { appendFormattedText } from '../community/formatted-text.js';
import { inlineReply, replyEditControl } from './inline-reply.js';
import { renderReplyAttachment } from './media.js';
import { clubVotes, clubReactions } from './club-social.js';

const tally=count=>count+' '+(count===1?'reply':'replies');

export function clubDiscussions({request,update,render,say,isCurrent}){
  const open=new Set(), folded=new Set(), sort=new Map(), limits=new Map();
  let editor;
  const control=(label,handler)=>{const item=button(label,handler);item.classList.add('general-feed-action');return item;};

  function paint(card,{topic,group,data,followButton,actions}){
    const {id,replies}=topic, clubId=group.id;
    const canReply=group.joined&&!group.readOnly;
    const social=Boolean(data.socialEnabled&&group.joined);
    const send=async payload=>{await update({...payload,id:clubId});if(isCurrent(clubId))render();};
    const actionRow=node('div','','general-actions');
    if(social)actionRow.append(clubVotes({item:topic,target:'post',send,disabled:group.readOnly}));
    actionRow.append(...actions.filter(Boolean));
    const topSlot=node('div','','inline-reply-slot');
    const replyRegion=node('div','','general-replies club-inline-thread');
    replyRegion.hidden=!open.has(id);
    const summary=control(tally(replies.length),()=>{
      if(open.has(id))open.delete(id);else open.add(id);
      toggle();
    });
    summary.setAttribute('aria-controls','club-discussion-'+id);
    replyRegion.id='club-discussion-'+id;
    const toggle=()=>{
      summary.setAttribute('aria-expanded',String(open.has(id)));
      replyRegion.hidden=!open.has(id);
      if(!replyRegion.hidden)paintReplies();
    };
    function linkReply(slot,parent=null){
      const key=String(parent?.id??'root'), label=group.participated===false?'Join discussion':'Reply';
      const current=()=>editor?.id===id&&editor?.key===key;
      const trigger=control(label,()=>{
        if(!current()){
          if(editor?.form.querySelector('[type=submit]').disabled)return;
          if(editor){
            editor.trigger.setAttribute('aria-expanded','false');editor.form.remove();
          }
          const form=inlineReply({parentName:parent?.author,maxLength:600,canAttach:data.replyMediaEnabled,
            cancel:()=>{
              const active=editor?.trigger;editor=undefined;form.remove();active?.setAttribute('aria-expanded','false');active?.focus();
            },
            publish:payload=>update({action:'reply',id:clubId,topicId:id,...(parent&&data.replyDetailsEnabled?{parentId:parent.id}:{}),...payload}),
            done:()=>{
              if(editor?.form!==form)return;
              editor=undefined;form.remove();
              if(!isCurrent(clubId))return;
              open.add(id);
              if(parent)folded.delete(String(parent.id));
              // Keep the replied-to card in view when the reply list is already expanded.
              render();
              document.querySelector('[data-club-reply-trigger="'+CSS.escape(String(id)+'-'+key)+'"]')?.focus({preventScroll:true});
              say('Reply posted.');
            }
          });
          editor={id,key,trigger,form};slot.append(form);
        }
        trigger.setAttribute('aria-expanded','true');editor.form.elements.body.focus();
      });
      trigger.dataset.clubReplyTrigger=id+'-'+key;
      trigger.setAttribute('aria-expanded',String(current()));
      if(current()){editor.trigger=trigger;slot.append(editor.form);}
      return trigger;
    }
    function paintReplies(){
      const head=node('div','','general-replies-head');
      head.append(node('h3',tally(replies.length)));
      if(replies.length>1){
        const label=node('label','Sort by','general-sort');
        const select=node('select');select.setAttribute('aria-label','Sort club replies');
        for(const [key,title] of [['old','Oldest'],['new','Newest']])select.add(new Option(title,key,false,(sort.get(id)??'old')===key));
        select.onchange=()=>{
          const animate=captureMotionLayout(replyRegion,'[data-motion-reply]',item=>item.dataset.motionReply);
          sort.set(id,select.value);paintReplies();animate();
          replyRegion.querySelector('select')?.focus({preventScroll:true});
        };
        label.append(select);head.append(label);
      }
      replyRegion.replaceChildren(head);
      if(!replies.length){replyRegion.append(node('p','No replies yet.','general-reply-context'));return;}
      const known=new Set(replies.map(i=>String(i.id)));
      const roots=[], branches=new Map();
      const sorted=sort.get(id)==='new'?replies.slice().reverse():replies;
      for(const reply of sorted){
        const parent=String(reply.parentId??'');
        if(!known.has(parent)){roots.push(reply);continue;}
        if(!branches.has(parent))branches.set(parent,[]);
        branches.get(parent).push(reply);
      }
      const seen=new Set();
      const count=limits.get(id)??8;
      function row(reply,depth){
        const key=String(reply.id);
        if(seen.has(key))return null;
        seen.add(key);
        const li=node('li','','general-reply-row');li.dataset.level=String(Math.min(depth,3));
        const item=node('article','','n-out general-reply');
        item.dataset.motionReply=key;
        const header=node('header','','general-byline');
        const details=node('div','','general-author-box');
        const identity=node('div','','club-byline-identity');identity.append(memberName(reply.author,reply.portfolioSlug));
        const follow=followButton(reply);if(follow)identity.append(follow);
        details.append(identity);if(reply.createdAt)details.append(node('small',formatDate(reply.createdAt)));
        header.append(memberAvatar(reply.author,reply.avatar,reply.portfolioSlug,group.joined?reply.authorUid:null),details);
        item.append(header);li.append(item);
        const isFolded=folded.has(key);
        const fold=control(isFolded?'Expand':'Collapse',()=>{
          if(isFolded)folded.delete(key);else folded.add(key);
          paintReplies();replyRegion.querySelector('[data-club-fold="'+CSS.escape(key)+'"]')?.focus();
        });
        fold.dataset.clubFold=key;fold.classList.add('general-fold');fold.setAttribute('aria-expanded',String(!isFolded));
        if(isFolded){item.append(fold);return li;}
        if(reply.parentId)item.append(node('small','Reply to a member','general-reply-context'));
        item.append(appendFormattedText(node('p','','general-post-text'),reply.body,{hashtags:group.visibility==='public'}));
        if(reply.mediaType)item.append(renderReplyAttachment(reply,()=>request('/api/clubs?'+new URLSearchParams({id:clubId,replyMedia:reply.id}),'GET')));
        const buttons=node('div','','general-actions'),slot=node('div','','inline-reply-slot'),editSlot=node('div','','inline-reply-slot');
        if(social)buttons.append(clubVotes({item:reply,target:'reply',send,disabled:group.readOnly}));
        if(canReply&&data.replyDetailsEnabled)buttons.append(linkReply(slot,reply));
        buttons.append(fold);
        if(canReply&&data.replyManagementEnabled&&(reply.you||data.viewer?.uid&&data.viewer.uid===reply.authorUid)){
          const focusAfter=selector=>document.querySelector(selector)?.focus({preventScroll:true});
          const edit=replyEditControl({reply,slot:editSlot,maxLength:600,announce:say,makeButton:control,
            publish:body=>update({action:'edit_reply',id:clubId,topicId:id,replyId:key,body}),
            done:()=>{
              if(!isCurrent(clubId))return;
              render();focusAfter('[data-club-edit="'+CSS.escape(key)+'"]');say('Reply updated.');
            }
          });
          if(edit){edit.dataset.clubEdit=key;buttons.append(edit);}
          const remove=control('Delete reply',async()=>{
            if(!confirm('Delete your reply? Any responses to it will remain.'))return;
            remove.disabled=true;
            try{
              await update({action:'delete_reply',id:clubId,topicId:id,replyId:key});
              if(editor?.id===id&&editor.key===key)editor=undefined;
              folded.delete(key);
              if(!isCurrent(clubId))return;
              render();focusAfter('#club-discussion-'+CSS.escape(String(id))+' button');say('Reply deleted.');
            }catch(error){
              say(error?.message||'Couldn’t delete that reply. Try again.');remove.disabled=false;
            }
          });
          buttons.append(remove);
        }
        if(social)item.append(clubReactions({item:reply,target:'reply',send,disabled:group.readOnly}));
        item.append(buttons,slot,editSlot);
        if(depth<24&&branches.has(key)){
          const list=node('ol','','general-reply-tree');
          for(const child of branches.get(key)){const result=row(child,depth+1);if(result)list.append(result);}
          if(list.children.length)li.append(list);
        }
        return li;
      }
      const list=node('ol','','general-reply-tree');
      for(const root of roots.slice(0,count)){const result=row(root,0);if(result)list.append(result);}
      replyRegion.append(list);
      if(roots.length>count)replyRegion.append(control('Load more replies',()=>{limits.set(id,count+8);paintReplies();list.nextElementSibling?.focus();}));
    }
    if(canReply)actionRow.append(linkReply(topSlot));
    actionRow.append(summary);
    if(social)card.append(clubReactions({item:topic,target:'post',send,disabled:group.readOnly}));
    card.append(actionRow,topSlot,replyRegion);toggle();
  }
  return {paint};
}
