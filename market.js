'use strict';

const Market = (() => {
  const questionNames = {
    school:'What was the name of your first school?', birthplace:'What city were you born in?',
    book:'Which book would you keep forever?', teacher:'Which teacher do you remember most?',
    street:'What was the name of a street you remember?', keepsake:'What is a keepsake you would never give away?'
  };
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const missingUsername = 'Please enter your username along with your recovery code or security question answers.';
  const raw = (values,key) => String(values.get(key)||'');
  const newPasswordFields = () => passwordField('newPassword','New password',true,'new-password-help')+
    strength('newPassword')+input('confirmPassword','Confirm new password','','type="password" required autocomplete="new-password"');
  const currentField = () => input('current','Current password','','type="password" required autocomplete="current-password"');
  const dialog = Swal.mixin({heightAuto:false,buttonsStyling:false,reverseButtons:true,
    customClass:{popup:'cc-dialog',confirmButton:'btn',cancelButton:'cc-cancel'}});
  let avatarURL = '';
  let chat = null;

  async function edge(name,body,authenticated=false) {
    const headers={apikey:PUBLIC_KEY,'Content-Type':'application/json'};
    if(authenticated){
      const {data,error}=await cloud.auth.getSession();
      if(error||!data.session)throw Error('Log in again to continue.');
      headers.Authorization='Bearer '+data.session.access_token;
    }
    const response=await fetch(PROJECT_URL+'/functions/v1/'+name,{method:'POST',headers,body:JSON.stringify(body),cache:'no-store'});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(result.error||'Could not reach the account service. Try again.');
    return result;
  }
  const accountCall=(action,p={})=>edge('campuscart-account',{action,...p},true);
  function strength(field) {
    return '<div class="strength" data-strength="'+field+'"><meter min="0" max="3" value="0" aria-label="Password strength"></meter><small aria-live="polite">Password strength</small></div>';
  }
  function updateStrength(box) {
    for(const meter of box.querySelectorAll('[data-strength]')){
      const pwd=box.elements[meter.dataset.strength]?.value||'';
      let score=0;
      if(pwd){
        score=1;
        try{validateNewPassword(pwd);score=Array.from(pwd).length>=12?3:2;}catch{}
      }
      meter.dataset.score=score;
      meter.querySelector('meter').value=score;
      meter.querySelector('small').textContent=['Password strength','Weak','Medium','Strong'][score];
    }
    const confirmation=box.elements.confirmPassword;
    if(confirmation)confirmation.setCustomValidity(confirmation.value && confirmation.value!==box.elements.newPassword.value?'Your new passwords do not match.':'');
  }
  document.addEventListener('input',e=>{if(e.target.type==='password' && e.target.form)updateStrength(e.target.form);});

  function questionOptions(selected,excluded) {
    const choices=Object.entries(questionNames)
      .filter(([key])=>key!==excluded)
      .map(([key,label])=>'<option value="'+key+'"'+(key===selected?' selected':'')+'>'+escaped(label)+'</option>');
    return '<option value="">Choose a question</option>'+choices.join('');
  }
  function questionFields(info={},recovering=false) {
    function field(n,selected='',excluded=''){
      return '<label>Security question '+n+'<select name="q'+n+'" data-initial="'+escaped(selected)+'" required>'+questionOptions(selected,excluded)+'</select></label>'+
        input('a'+n,'Answer '+n,'','type="password" minlength="3" maxlength="120" required autocomplete="off"');
    }
    return '<fieldset class="question-set"><legend>Security questions</legend><p>'+(recovering?'Choose the same two questions you set up. You can enter them in either order.':'Choose two different questions. Use private answers you can remember. Each answer needs at least 3 characters.')+'</p>'+field(1,info.q1,info.q2)+field(2,info.q2,info.q1)+'</fieldset>';
  }
  document.addEventListener('change',event=>{
    const select=event.target;
    if(!select.matches('.question-set select'))return;
    const pair=select.closest('fieldset').elements;
    const other=select===pair.q1?pair.q2:pair.q1;
    other.innerHTML=questionOptions(other.value,select.value);
  });
  document.addEventListener('reset',event=>{
    const group=event.target.querySelector('.question-set');
    if(!group)return;
    const {q1,q2}=group.elements;
    q1.innerHTML=questionOptions(q1.dataset.initial,q2.dataset.initial);
    q2.innerHTML=questionOptions(q2.dataset.initial,q1.dataset.initial);
  });
  function readQuestions(values){
    const result=Object.fromEntries(['q1','q2','a1','a2'].map(k=>[k,raw(values,k)]));
    if(!questionNames[result.q1]||!questionNames[result.q2]||result.q1===result.q2)throw Error('Choose two different security questions.');
    if([result.a1,result.a2].some(x=>x.trim().length<3||x.trim().length>120))throw Error('Each answer must be 3 to 120 characters long.');
    return result;
  }
  async function showCode(code){
    await dialog.fire({titleText:'Save your recovery code',html:'<p>Save this code in a password manager or take a screenshot before continuing. Use it with your CampusCart username.</p><p class="recovery-code">'+escaped(code)+'</p>',
      confirmButtonText:'I saved my code',allowOutsideClick:false,allowEscapeKey:false,showCloseButton:false});
  }
  function forgotPage() {
    return '<section class="panel settings-block"><h2>Reset your password</h2><p>Use the username you registered with and one of your backup methods.</p>'+
      '<div class="method-tabs" role="group" aria-label="Recovery method">'+button('recovery-tab','Recover with Secret Code','code','aria-pressed="true"')+
      button('recovery-tab','Recover with Security Questions','questions','aria-pressed="false"')+'</div>'+
      form('recover',input('username','CampusCart username','','autocomplete="username" maxlength="40" autocapitalize="none" required')+
       '<div id="proof">'+input('code','Secret recovery code','','autocomplete="off" spellcheck="false" maxlength="80" required')+'</div>'+
       newPasswordFields(),'Reset password','novalidate data-method="code"')+'<p><a href="login.html">Back to login</a></p></section>';
  }
  function setRecoveryTab(key){
    const box=app.querySelector('[data-form="recover"]');
    if(!box||!['code','questions'].includes(key)||box.dataset.method===key)return;
    box.dataset.method=key;
    app.querySelectorAll('[data-action="recovery-tab"]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.id===key)));
    box.querySelector('#proof').innerHTML=key==='questions'?questionFields({},true):input('code','Secret recovery code','','autocomplete="off" maxlength="80" required');
    Feedback.notice(key==='code'?'Secret code selected.':'Security questions selected.','info');
  }
  async function resetPassword(box,v){
    const username=raw(v,'username').trim(),method=box.dataset.method;
    if(!username){box.elements.username.focus();throw Error(missingUsername);}
    const proof=method==='questions'?readQuestions(v):{code:raw(v,'code').trim()};
    if(method==='code'&&!proof.code)throw Error('Enter your recovery code.');
    const newPassword=raw(v,'newPassword');
    validateNewPassword(newPassword);
    if(newPassword!==raw(v,'confirmPassword'))throw Error('Your new passwords do not match.');
    const result=await edge('campuscart-account',{action:'reset',username,method,newPassword,...proof});
    box.reset();if(result.code)await showCode(result.code);
    await cloud.auth.signOut({scope:'local'}).catch(()=>{});
    Feedback.go('login.html','Password reset. Sign in with your new password.');
  }

  function avatar(profile) {
    const initials=profile.name.trim().split(/\s+/u).slice(0,2).map(n=>Array.from(n)[0]).join('');
    return '<div class="avatar" data-avatar aria-label="Profile picture for '+escaped(profile.name)+'"><span>'+escaped(initials.toUpperCase())+'</span></div>';
  }
  async function hydrateAvatar(profile) {
    const el=app.querySelector('[data-avatar]');
    if(avatarURL){URL.revokeObjectURL(avatarURL);avatarURL='';}
    if(!el||!profile.avatar_version)return;
    const {data,error}=await cloud.storage.from('campuscart-avatars').download(profile.id+'/avatar.jpg');
    if(error||!data||!el.isConnected)return;
    const pic=new Image();avatarURL=URL.createObjectURL(data);pic.src=avatarURL;pic.alt=profile.name+'’s profile picture';el.replaceChildren(pic);
  }
  async function profilePage() {
    const person=id||model.user?.id;
    if(!person||!uuid.test(person)){app.innerHTML=empty('Seller unavailable','Open a seller profile from a student listing.',link('products','Browse listings'));return;}
    const own=model.user?.id===person;
    const [profile,earnings]=await Promise.all([rpc('cc_profile',{person}),own?rpc('cc_my_earnings'):Promise.resolve(null)]);
    if(!profile){app.innerHTML=empty('Seller unavailable','This profile is currently unavailable.',link('products','Browse listings'));return;}
    const items=model.items.filter(p=>p.seller_id===person&&!p.hidden&&!p.guide),phone=profile.phone;
    app.innerHTML='<section class="seller-hero">'+avatar(profile)+'<div class="seller-intro"><span title="Bronze: 0–4 completed sales. Silver: 5–14. Gold: 15 or more." class="badge level-'+profile.level.toLowerCase()+'">'+escaped(profile.level)+' seller</span>'+
      '<h2>'+escaped(profile.name)+'</h2>'+(profile.bio?'<p class="bio">'+escaped(profile.bio)+'</p>':'')+
      (phone?'<p><a href="tel:'+escaped(phone.replace(/[^+0-9]/g,''))+'">'+escaped(phone)+'</a></p>':'')+
      (own?'<a href="settings.html">Edit profile</a>':'')+'</div><div class="seller-numbers"><div><b>'+profile.sold+'</b><span>Products sold</span></div>'+
      (own?'<div><b>'+cash(earnings)+'</b><span>Total earnings · Only you</span></div>':'')+'</div></section>'+
      '<h2>Listed products</h2>'+(items.length?grid(items):empty('No listings yet',own?'Publish an item to start selling.':'This seller has no public listings.',own?link('sell','Sell an item'):''));
    await hydrateAvatar(profile);
  }

  function settingsSection(anchor,title,body) {
    return '<section class="panel settings-section" id="'+anchor+'"><h2>'+title+'</h2>'+body+'</section>';
  }
  async function settingsPage() {
    const person=model.user.id,regular=!model.user.quick;
    const [profile,contactResult,info]=await Promise.all([rpc('cc_profile',{person}),
      cloud.from('cc_contact_settings').select('phone,phone_public').eq('member',person).maybeSingle(),regular?accountCall('info'):Promise.resolve(null)]);
    if(contactResult.error)throw contactResult.error;
    const contact=contactResult.data||{};
    const details=form('profile-save','<div>'+input('displayName','Display name',profile.name,'required maxlength="60" autocomplete="nickname" aria-describedby="profile-name-hint"')+'<small id="profile-name-hint">Letters and spaces only.</small></div>'+
      '<label>Bio<textarea name="bio" rows="3" maxlength="450" placeholder="Tell buyers a little about yourself">'+escaped(profile.bio)+'</textarea></label>'+
      input('phone','Phone number',contact.phone,'type="tel" maxlength="40" autocomplete="tel" placeholder="+92"')+
      '<label class="checkline"><input type="checkbox" name="publicPhone"'+(contact.phone_public?' checked':'')+'> Show my phone number on my public profile</label>','Save profile');
    const picture=form('avatar-save','<label>Choose a profile picture<input type="file" name="avatar" accept="image/jpeg,image/png,image/webp" required></label>'+
      '<small>JPEG, PNG or WebP, up to 6 MB.</small><img class="photo-preview avatar-preview" alt="New profile picture preview" hidden>','Save picture');
    const recovery=regular?(info.enrolled?
      '<p>Your recovery code has been issued. If you need another copy, create a replacement.</p>'+
      button('rotate-code','Generate new recovery code')+'<details><summary>Change my security questions</summary>'+
      form('questions-save',questionFields(info)+currentField(),'Update questions')+'</details>':
      '<p>Add two questions to receive your personal recovery code.</p>'+form('setup-recovery',questionFields()+currentField(),'Set up recovery')):'';
    const anchors=[['details-section','Profile details'],['picture-section','Profile picture'],...(regular?[['password-section','Password'],['recovery-section','Recovery']]:[]),['actions-section','Account actions']];
    app.innerHTML='<div class="settings-layout"><aside class="settings-nav" aria-label="Settings sections">'+avatar(profile)+'<strong>'+escaped(profile.name)+'</strong>'+
      '<a href="'+href('profile',person)+'">View seller profile ↗</a><nav aria-label="Jump to settings">'+anchors.map(([a,t])=>'<a href="#'+a+'">'+t+'</a>').join('')+'</nav></aside><div>'+
      settingsSection('details-section','Profile details',details)+settingsSection('picture-section','Profile picture',picture+(profile.avatar_version?button('remove-avatar','Remove picture'):'') )+
      (regular?settingsSection('password-section','Change password',form('change-password',currentField()+newPasswordFields(),'Save new password'))+
      settingsSection('recovery-section','Password recovery',recovery):'')+
      settingsSection('actions-section','Account actions','<div class="buttons">'+button('logout','Log out')+(regular?button('deactivate','Deactivate account'):'')+button('delete-account','Delete account','','class="danger"')+'</div>')+'</div></div>';
    await hydrateAvatar(profile);
  }
  function inactiveView(){
    const closing=model.user.status==='closing';
    return panel('<h2>'+(closing?'Finish deleting your account':'Your account is deactivated')+'</h2><p>'+(closing?'Your profile is hidden. Finish the deletion below.':'Reactivate your profile to sell or send messages again. You can relist your items from My marketplace.')+'</p><div class="buttons">'+
      (closing?button('delete-account','Finish account deletion'):button('reactivate','Reactivate account'))+button('logout','Log out')+'</div>');
  }
  const soldButton=p=>!p.hidden&&!p.locked&&['Available','Reserved'].includes(p.status)?button('mark-sold','Mark as sold',p.id):'';
  async function markSold(key){
    const p=itemById(key);
    if(!p?.mine)throw Error('Only the seller can mark this item as sold.');
    const result=await dialog.fire({titleText:'Mark as sold',html:'<p>'+escaped(p.name)+'</p><fieldset class="sale-price"><legend>What did the buyer pay?</legend>'+
      '<label><input type="radio" name="sale-method" value="original" checked> Original price · '+cash(p.price)+'</label>'+
      '<label><input type="radio" name="sale-method" value="bargained"> We bargained</label>'+
      '<label id="final-label" hidden>Final agreed price (PKR)<input id="final-price" type="number" min="0.01" max="1000000" step="0.01" inputmode="decimal"></label></fieldset>',
      showCancelButton:true,confirmButtonText:'Record sale',focusConfirm:false,didOpen:el=>{
        el.querySelectorAll('[name="sale-method"]').forEach(r=>r.addEventListener('change',()=>{
          const negotiated=el.querySelector('[value="bargained"]').checked;el.querySelector('#final-label').hidden=!negotiated;
          if(negotiated)el.querySelector('#final-price').focus();
        }));
      },preConfirm:()=>{
        const el=Swal.getPopup(),method=el.querySelector('[name="sale-method"]:checked').value,amount=el.querySelector('#final-price').value;
        if(method==='bargained'&&(!/^\d{1,7}(\.\d{1,2})?$/.test(amount)||Number(amount)<=0||Number(amount)>1000000)){
          Swal.showValidationMessage('Enter the agreed price, using up to two decimal places.');return false;
        }
        return {id:key,method,revision:p.revision,...(method==='bargained'?{amount}:{})};
      }});
    if(!result.isConfirmed)return;
    await change('sold',result.value);await refresh();Feedback.notice('Sale recorded. Your earnings have been updated.');
  }

  async function askPassword(title){
    const result=await dialog.fire({titleText:title,input:'password',inputLabel:'Current password',inputAttributes:{autocomplete:'current-password'},
      showCancelButton:true,confirmButtonText:'Continue',inputValidator:v=>!v?'Enter your current password.':undefined});
    return result.isConfirmed?result.value:null;
  }
  async function accountAction(action){
    const erase=action==='delete-account',restore=action==='reactivate';
    const label=erase?'Delete account':restore?'Reactivate account':'Deactivate account';
    if(!await Feedback.confirm('Are you sure?',erase?'This permanently deletes your profile, listings, earnings, recovery methods and direct chats.':
      restore?'Your seller profile will be visible again.':'Your profile and listings will be hidden. You can reactivate your account by logging in.',label))return;
    const current=model.user.quick?'':await askPassword(label);if(current===null)return;
    await accountCall(erase?'delete':action,{current});
    if(restore){Feedback.go('account.html','Your account is active again.');return;}
    await cloud.auth.signOut({scope:'local'}).catch(()=>{});
    Feedback.go('index.html',erase?'Your account was deleted.':'Your account was deactivated.');
  }
  function stopChat(){
    if(!chat)return;
    clearInterval(chat.poll);clearTimeout(chat.refreshTimer);window.removeEventListener('focus',chat.focus);
    if(chat.channel)cloud.removeChannel(chat.channel);chat=null;
  }
  async function messagesPage(){
    stopChat();
    app.innerHTML='<div class="chat-layout"><aside class="panel chat-sidebar"><h2>Conversations</h2><div id="inbox"></div></aside><section class="panel chat-main" id="chat-main"></section></div>';
    const state={id:uuid.test(id)?id:'',rows:new Map(),older:true,loaded:false,loading:false,again:false,threadList:[],channel:null};
    chat=state;
    const main=app.querySelector('#chat-main'),inbox=app.querySelector('#inbox');
    function sortRows(){return [...state.rows.values()].sort((a,b)=>a.sent_at.localeCompare(b.sent_at)||a.id.localeCompare(b.id));}
    function drawRows(){
      const log=main.querySelector('#chat-log');if(!log)return;
      const nearBottom=log.scrollHeight-log.scrollTop-log.clientHeight<60, ordered=sortRows();
      log.innerHTML=ordered.length?ordered.map(m=>'<article class="bubble '+(m.sender===model.user.id?'mine':'')+'"><p>'+escaped(m.body)+'</p><time datetime="'+escaped(m.sent_at)+'">'+escaped(new Date(m.sent_at).toLocaleString([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}))+'</time></article>').join(''):'<p class="chat-empty">Send the first message about this item.</p>';
      if(nearBottom)log.scrollTop=log.scrollHeight;
      const older=main.querySelector('[data-action="older-messages"]');if(older)older.hidden=!state.older;
    }
    function drawConversation(item){
      if(!item){main.innerHTML=empty('Choose a conversation','Open a student listing and select Message seller to start chatting.',link('products','Browse listings'));return;}
      if(main.dataset.thread===item.id)return;
      main.dataset.thread=item.id;
      main.innerHTML='<div class="chat-heading"><div><h2>'+escaped(item.other_name)+'</h2><a href="'+href('listing',item.listing)+'">'+escaped(item.title)+'</a></div><small id="live-status" role="status">Connecting…</small></div>'+
        button('older-messages','Earlier messages','','hidden')+'<div id="chat-log" class="chat-log" role="log" aria-live="polite" aria-label="Conversation"></div>'+
        form('send-chat','<label>Message<textarea name="message" rows="2" maxlength="1500" required placeholder="Write to '+escaped(item.other_name)+'"></textarea></label>','Send message');
    }
    async function list(){
      const threads=await rpc('cc_chat_list');
      if(chat!==state)return;
      state.threadList=threads;
      inbox.innerHTML=threads.length?threads.map(t=>'<a class="inbox-item" '+(t.id===state.id?'aria-current="page" ':'')+'href="'+href('messages',t.id)+'"><strong>'+escaped(t.other_name)+'</strong><span>'+escaped(t.title)+'</span></a>').join(''):'<p>No conversations yet.</p>';
      const item=threads.find(t=>t.id===state.id);drawConversation(item);
      if(!state.id&&threads[0]){location.replace(href('messages',threads[0].id));}
    }
    async function messages(earlier=false){
      if(!main.dataset.thread||chat!==state)return;
      if(state.loading){state.again=true;return;}state.loading=true;
      try{
        const ordered=sortRows(),cursor=earlier?ordered[0]:ordered.at(-1);
        let batch,mark=cursor,initial=!cursor;
        do {
          let q=cloud.from('cc_messages').select('id,sender,body,sent_at').eq('thread',state.id);
          const asc=!earlier && !initial;
          if(mark){
            const dir=earlier?'lt':'gt';
            q=q.or('sent_at.'+dir+'.'+mark.sent_at+',and(sent_at.eq.'+mark.sent_at+',id.'+dir+'.'+mark.id+')');
          }
          const r=await q.order('sent_at',{ascending:asc}).order('id',{ascending:asc}).limit(40);
          if(r.error)throw r.error;if(chat!==state)return;
          batch=r.data;
          for(const row of batch)state.rows.set(row.id,row);
          if(initial||earlier)state.older=batch.length===40;
          mark=batch.at(-1);
        }while(!initial&&!earlier&&batch.length===40);
        if(initial||earlier||state.rows.size!==ordered.length)drawRows();
        state.loaded=true;
      }finally{state.loading=false;if(state.again){state.again=false;queueMicrotask(()=>sync());}}
    }
    async function sync(){
      if(chat!==state)return;
      try{await list();await messages();}catch(e){if(chat===state){const l=main.querySelector('#live-status');if(l)l.textContent='Connection interrupted';}}
    }
    state.messages=messages;
    const schedule=()=>{clearTimeout(state.refreshTimer);state.refreshTimer=setTimeout(sync,110);};
    await list();
    if(chat!==state)return;
    state.channel=cloud.channel('campuscart-inbox-'+model.user.id+'-'+(state.id||'inbox'))
      .on('postgres_changes',{event:'*',schema:'public',table:'cc_conversations'},schedule);
    if(state.id)state.channel.on('postgres_changes',{event:'INSERT',schema:'public',table:'cc_messages',filter:'thread=eq.'+state.id},schedule);
    state.channel.subscribe(status=>{
      if(chat!==state)return;
      const l=main.querySelector('#live-status');if(l)l.textContent=status==='SUBSCRIBED'?'Live':status==='CLOSED'?'Offline':'Reconnecting…';
      if(status==='SUBSCRIBED')schedule();
    });
    state.focus=sync;window.addEventListener('focus',state.focus);
    state.poll=setInterval(()=>{if(!document.hidden)sync();},20000);
    await messages();
  }
  window.addEventListener('pagehide',()=>{stopChat();if(avatarURL)URL.revokeObjectURL(avatarURL);avatarURL='';});

  async function action(type,key){
    switch(type){
      case 'mark-sold':await markSold(key);break;
      case 'start-chat':{const thread=await rpc('cc_start_chat',{item:key});Feedback.go(href('messages',thread),'Conversation opened.');break;}
      case 'older-messages':if(chat)await chat.messages(true);break;
      case 'deactivate':case 'reactivate':case 'delete-account':await accountAction(type);break;
      case 'rotate-code':{
        if(!await Feedback.confirm('Replace your recovery code?','Your previous code will stop working immediately.','Generate new code'))break;
        const current=await askPassword('Generate a recovery code');if(current===null)break;
        const result=await accountCall('rotate',{current});await showCode(result.code);Feedback.notice('New recovery code saved.');break;
      }
      case 'remove-avatar':{
        if(!await Feedback.confirm('Remove profile picture?','Your initials will appear on your profile.','Remove picture'))break;
        const result=await cloud.storage.from('campuscart-avatars').remove([model.user.id+'/avatar.jpg']);
        if(result.error)throw result.error;await rpc('cc_set_avatar',{present:false});await refresh();Feedback.notice('Profile picture removed.');break;
      }
      default:return false;
    }
    return true;
  }
  async function submit(type,box,v){
    switch(type){
      case 'profile-save':{
        const name=raw(v,'displayName').trim();validateDisplayName(name);
        await rpc('cc_save_profile',{p_name:name,p_bio:raw(v,'bio').trim(),p_phone:raw(v,'phone').trim(),p_public:v.has('publicPhone')});
        await refresh();Feedback.notice('Profile and phone privacy saved.');break;
      }
      case 'avatar-save':{
        const data=await selectedPhoto(v.get('avatar'));if(!data)throw Error('Choose a picture first.');
        const blob=await (await fetch(data)).blob();
        const result=await cloud.storage.from('campuscart-avatars').upload(model.user.id+'/avatar.jpg',blob,{contentType:'image/jpeg',cacheControl:'0',upsert:true});
        if(result.error)throw result.error;
        await rpc('cc_set_avatar',{present:true});await refresh();Feedback.notice('Profile picture updated.');break;
      }
      case 'setup-recovery':case 'questions-save':{
        const proof=readQuestions(v),result=await accountCall(type==='setup-recovery'?'setup':'questions',{current:raw(v,'current'),...proof});
        box.reset();if(result.code)await showCode(result.code);await refresh();Feedback.notice('Recovery settings saved.');break;
      }
      case 'send-chat':{
        const body=raw(v,'message').trim();
        if(!body||!chat?.id)throw Error('Enter a message and choose a conversation.');
        if(box.dataset.draft!==body){box.dataset.draft=body;box.dataset.nonce=crypto.randomUUID();}
        await rpc('cc_send_message',{conversation:chat.id,message_id:box.dataset.nonce,content:body});
        delete box.dataset.draft;delete box.dataset.nonce;box.reset();
        await chat.messages();Feedback.notice('Message sent.');break;
      }
      default:return false;
    }
    return true;
  }
  return {strength,updateStrength,questionFields,readQuestions,showCode,edge,forgotPage,setRecoveryTab,resetPassword,
    profilePage,settingsPage,messagesPage,inactiveView,soldButton,action,submit};
})();
