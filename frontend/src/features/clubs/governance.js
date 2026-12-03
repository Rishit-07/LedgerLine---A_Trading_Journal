import { communityAvatar } from '../../pages/profile-picture.js';
import { node, button } from '../../pages/workspace-ui.js';
import './governance.css';

const permissionLabels = {
  rules: 'Edit club rules',
  requests: 'Review join requests',
  remove: 'Remove members and posts',
  ban: 'Ban and unban members',
};

const fallback = name => name || 'Ledgerline member';
const sortMembers = roster => [...roster].sort((a,b) => Number(Boolean(b.host))-Number(Boolean(a.host)) ||
  (b.priority ?? 0)-(a.priority ?? 0) || fallback(a.name).localeCompare(fallback(b.name)));
const roleName = member => member.host ? 'Owner' : member.roleName || 'Member';
const labeled = (label, control) => { const host=node('label',label); host.append(control); return host; };
const danger = (label, callback) => { const control=button(label,callback); control.classList.replace('btn-secondary','btn-danger'); return control; };

// Overlapping rings adapted in native DOM/CSS from https://21st.dev/@shadcn/components/avatar/avatar-group.
export function clubAvatarStack({group,roster=[],onOpen}) {
  const section=node('section','','club-member-stack');
  const members=group?.joined ? sortMembers(roster) : [];
  const total=Number.isFinite(Number(group?.members)) ? Math.max(0,Number(group.members)) : members.length;
  section.append(node('h3','Club members'));
  if (!group?.joined) {
    section.append(node('p','Join this club to see its members.'));
    return section;
  }
  const names=members.slice(0,5), more=Math.max(0,total-names.length);
  const avatars=node('span','','club-stacked-avatars');
  avatars.setAttribute('aria-hidden','true');
  for (const member of names) avatars.append(communityAvatar(member.name,member.avatar));
  if (more) avatars.append(node('span','+'+more.toLocaleString('en-IN'),'club-avatar-more'));
  const count=total.toLocaleString('en-IN')+(total===1?' member':' members');
  if (onOpen) {
    const control=button('',onOpen);control.classList.add('club-member-stack-link');
    if (names.length || more) control.append(avatars);
    const caption=node('span','','club-member-stack-label');
    caption.append(node('strong','View members'),node('span',count));
    control.append(caption);section.append(control);
  } else {
    if (names.length || more) section.append(avatars);
    section.append(node('p',count));
  }
  return section;
}

export function clubGovernancePanel({group,roster=[],governance,enabled=true,uid,update,render,status}) {
  const panel=node('section','','club-governance');
  if (!group?.joined) {
    panel.append(node('p','Join this club to see its members.'));
    return panel;
  }
  const members=sortMembers(roster);
  const roles=(governance?.roles ?? []).slice().sort((a,b)=>b.priority-a.priority || a.name.localeCompare(b.name));
  const viewerUid=uid ?? governance?.viewerUid ?? group.viewerUid;
  const viewer=members.find(member=>viewerUid&&member.uid===viewerUid);
  const viewerPriority=governance?.viewerPriority ?? viewer?.priority ?? 0;
  const available=Boolean(enabled && governance && !group.readOnly);
  const owner=Boolean(available && group.owner);
  const can=permission=>Boolean(available && (owner || governance.permissions?.includes(permission)));
  const roleStatus=node('p','','club-governance-status');
  roleStatus.setAttribute('role','status');
  const feedback = (text,target=roleStatus) => { target.textContent=text; };
  const heading=node('h3','Member roster');heading.tabIndex=-1;
  const rosterList=node('ul','','club-roster');
  const openDialogs=new Set();
  let acting=false;

  async function commit(payload, label, control, local=roleStatus, beforeRender) {
    if (acting) return false;
    acting=true;
    if (control) control.disabled=true;
    feedback('Saving…',local);
    try {
      await update({...payload,id:group.id});
      beforeRender?.();
      render?.();
      const current=panel.isConnected?panel:document.querySelector('[data-club-governance="'+CSS.escape(String(group.id))+'"]');
      if (typeof status === 'function') status(label);
      else if (status && 'textContent' in status) status.textContent=label;
      else if (current) feedback(label,current.querySelector('.club-governance-status'));
      if (!panel.isConnected && (document.activeElement===document.body || !document.activeElement)) {
        current?.querySelector('.club-governance-roster h3')?.focus({preventScroll:true});
      }
      return true;
    } catch(error) {
      feedback(error.message || 'That change could not be saved. Try again.',local);
      return false;
    } finally {
      acting=false;
      if (control) control.disabled=false;
    }
  }

  function confirm({trigger,title,description,label,payload,done}) {
    if (openDialogs.size) return;
    const dialog=node('dialog','','n-out club-governance-confirm');
    dialog.setAttribute('aria-label',title);
    const heading=node('h3',title);
    const msg=node('p',description);
    const error=node('p','','club-governance-status');error.setAttribute('role','status');
    let inFlight=false;
    const cancel=button('Cancel',()=>dialog.close());
    const accept=danger(label,async()=>{
      if (inFlight) return;
      inFlight=true;cancel.disabled=true;
      await commit(payload,done,accept,error,()=>dialog.close());
      inFlight=false;cancel.disabled=false;
    });
    const actions=node('div','','ws-actions');actions.append(cancel,accept);
    dialog.append(heading,msg,error,actions);
    dialog.addEventListener('cancel',event=>{ if (inFlight) event.preventDefault(); });
    dialog.addEventListener('close',()=>{
      openDialogs.delete(dialog);dialog.remove();
      if (trigger.isConnected) trigger.focus();
    },{once:true});
    openDialogs.add(dialog);panel.append(dialog);dialog.showModal();cancel.focus();
  }

  function moderatable(member) {
    if (member.host || member.uid===viewerUid) return false;
    return owner || viewerPriority > (member.priority ?? 0);
  }

  for (const member of members) {
    const name=fallback(member.name), item=node('li','','n-in club-roster-row');
    const identity=node('div','','community-byline club-roster-person');
    const copy=node('div','','club-roster-copy');
    copy.append(node('strong',name),node('small',roleName(member),'club-role-badge'));
    identity.append(communityAvatar(member.name,member.avatar),copy);
    item.append(identity);
    if (moderatable(member)) {
      const actions=node('div','','ws-actions club-roster-actions');
      if (owner && roles.length) {
        const role=node('select');
        role.setAttribute('aria-label','Role for '+name);
        role.append(new Option('Member',''),...roles.map(entry=>new Option(entry.name,entry.id)));
        role.value=member.roleId || '';
        const assign=button('Save role',async()=>{
          const wanted=role.value;
          if (wanted===(member.roleId||'')) return;
          await commit({action:'role_assign',member:member.uid,roleId:wanted || null},'Updated the role for '+name+'.',assign);
          if (assign.isConnected) assign.disabled=role.value===(member.roleId||'');
        });
        assign.setAttribute('aria-label','Save role for '+name);
        assign.disabled=true;
        role.addEventListener('change',()=>{assign.disabled=role.value===(member.roleId||'');});
        actions.append(role,assign);
      }
      if (can('remove')) {
        const remove=danger('Remove',()=>confirm({trigger:remove,title:'Remove '+name+'?',
          description:'This ends their membership. They can join again if the club’s access rules allow it.',
          label:'Remove member',payload:{action:'member_remove',member:member.uid},done:'Removed '+name+'.'}));
        remove.setAttribute('aria-label','Remove '+name);actions.append(remove);
      }
      if (can('ban')) {
        const ban=danger('Ban',()=>confirm({trigger:ban,title:'Ban '+name+'?',
          description:'This ends their membership and keeps them from rejoining until the ban is lifted.',
          label:'Ban member',payload:{action:'member_ban',member:member.uid},done:'Banned '+name+'.'}));
        ban.setAttribute('aria-label','Ban '+name);actions.append(ban);
      }
      if (actions.children.length) item.append(actions);
    }
    rosterList.append(item);
  }

  const rosterSection=node('section','','n-out ws-card club-governance-card club-governance-roster');
  rosterSection.append(heading, node('p',members.length===1?'1 member listed':members.length+' members listed','club-governance-note'),rosterList);
  if (!members.length) rosterSection.append(node('p','No members are listed yet.'));
  panel.dataset.clubGovernance=String(group.id);
  panel.append(rosterSection,roleStatus);

  const rulesCard=node('section','','n-out ws-card club-governance-card');
  rulesCard.append(node('h3','Club rules'));
  const rules=governance?.rules ?? [];
  if (rules.length) {
    const list=node('ol','','club-rules-list');
    for (const rule of rules) list.append(node('li',rule));
    rulesCard.append(list);
  } else rulesCard.append(node('p','No additional rules have been set. LedgerLine’s house rules still apply.'));
  if (can('rules')) {
    const details=node('details');
    details.append(node('summary','Edit club rules'));
    const form=node('form','','ws-form club-governance-form');
    const input=node('textarea');
    input.rows=5;input.value=rules.join('\n');
    const hint=node('small','Write one rule per line, up to 20 rules of 300 characters each. Leave all lines blank to clear the club rules.');
    const error=node('p','','club-governance-status');error.setAttribute('role','status');
    const save=node('button','Save rules','btn btn-primary');save.type='submit';
    form.append(labeled('Rules',input),hint,error,save);
    form.addEventListener('submit',event=>{
      event.preventDefault();
      const lines=input.value.split(/\r?\n/u).map(rule=>rule.trim()).filter(Boolean);
      if (lines.length>20 || lines.some(rule=>rule.length>300)) {
        feedback('Use up to 20 rules of 300 characters each.',error);input.focus();return;
      }
      void commit({action:'rules',rules:lines},'Club rules saved.',save,error);
    });
    details.append(form);rulesCard.append(details);
  }
  panel.append(rulesCard);

  if (owner) {
    const roleCard=node('section','','n-out ws-card club-governance-card');
    roleCard.append(node('h3','Roles and permissions'),
      node('p','Higher priority ranks first and can moderate lower-ranked members. Only the owner can create or assign roles.'));
    function roleEditor(role) {
      const details=node('details');
      details.append(node('summary',role?.name || 'Create a role'));
      const form=node('form','','ws-form club-governance-form');
      const name=node('input');name.required=true;name.maxLength=32;name.value=role?.name || '';
      const priority=node('input');priority.type='number';priority.min='1';priority.max='100';priority.step='1';priority.required=true;priority.value=String(role?.priority ?? 10);
      const permissions=node('fieldset','','club-role-permissions');
      permissions.append(node('legend','Permissions'));
      const inputs=Object.entries(permissionLabels).map(([key,label])=>{
        const field=node('input');field.type='checkbox';field.value=key;field.checked=role?.permissions?.includes(key) ?? false;
        const wrapper=node('label');wrapper.append(field,document.createTextNode(label));permissions.append(wrapper);return field;
      });
      const error=node('p','','club-governance-status');error.setAttribute('role','status');
      const save=node('button',role?'Save role':'Create role','btn btn-primary');save.type='submit';
      const actions=node('div','','ws-actions');actions.append(save);
      if (role) {
        const remove=danger('Delete role',()=>confirm({trigger:remove,title:'Delete '+role.name+'?',
          description:'Members with this role return to Member and lose its permissions.',
          label:'Delete role',payload:{action:'role_delete',roleId:role.id},done:'Role deleted.'}));
        actions.append(remove);
      }
      form.append(labeled('Role name',name),labeled('Priority (1–100)',priority),permissions,error,actions);
      form.addEventListener('submit',event=>{
        event.preventDefault();
        if (!name.value.trim() || /^(owner|member)$/iu.test(name.value.trim())) {
          feedback('Use a role name other than Owner or Member.',error);name.focus();return;
        }
        void commit({action:'role_save',...(role?{roleId:role.id}:{}),name:name.value.trim(),priority:Number(priority.value),
          permissions:inputs.filter(input=>input.checked).map(input=>input.value)},role?'Role saved.':'Role created.',save,error);
      });
      details.append(form);return details;
    }
    for (const role of roles) roleCard.append(roleEditor(role));
    if (roles.length<20) roleCard.append(roleEditor());
    else roleCard.append(node('p','This club has 20 roles. Delete a role before creating another.'));
    panel.append(roleCard);
  }

  if (can('ban')) {
    const bans=node('section','','n-out ws-card club-governance-card');
    bans.append(node('h3','Banned members'));
    const entries=governance.bans ?? [];
    if (!entries.length) bans.append(node('p','No banned members.'));
    else {
      const list=node('ul','','club-roster');
      for (const entry of entries) {
        const name=fallback(entry.name),row=node('li','','n-in club-roster-row');
        const unban=button('Unban',()=>confirm({trigger:unban,title:'Unban '+name+'?',
          description:'They can join again if the club’s access rules allow it. This does not restore membership automatically.',
          label:'Unban member',payload:{action:'member_unban',member:entry.uid},done:'Unbanned '+name+'.'}));
        unban.setAttribute('aria-label','Unban '+name);
        row.append(node('strong',name));
        if (entry.canUnban!==false) row.append(unban);
        else row.append(node('small','Only a higher-ranked moderator can lift this ban.'));
        list.append(row);
      }
      bans.append(list);
    }
    panel.append(bans);
  }
  return panel;
}
