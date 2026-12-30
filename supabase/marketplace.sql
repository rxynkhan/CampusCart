-- Apply after schema.sql and catalogue.sql. This file runs in one transaction.
alter table campuscart.members add column bio text not null default '' check (length(bio)<=450),
  add column avatar_version bigint not null default 0,
  add column account_status text not null default 'active' check (account_status in ('active','inactive','closing'));
alter table campuscart.order_lines alter column price type numeric(12,2);
alter table campuscart.notes add column author_id uuid references campuscart.members(id) on delete set null;
create index notes_author_idx on campuscart.notes(author_id);
create function campuscart.note_author() returns trigger language plpgsql set search_path='' as $$
begin new.author_id:=auth.uid(); return new; end $$;
create trigger assign_note_author before insert on campuscart.notes for each row execute function campuscart.note_author();

-- A live Auth session is required, including for already-issued JWTs after a password reset.
create function campuscart.session_member() returns uuid language sql stable security definer set search_path='' as $$
 select s.user_id from auth.sessions s where s.user_id=(select auth.uid())
 and s.id=nullif(auth.jwt()->>'session_id','')::uuid
$$;
create function campuscart.active_member() returns uuid language sql stable security definer set search_path='' as $$
 select m.id from campuscart.members m where m.id=campuscart.session_member() and m.account_status='active'
$$;
grant execute on function campuscart.session_member(),campuscart.active_member() to authenticated;

create table public.cc_contact_settings (
  member uuid primary key references campuscart.members on delete cascade,
  phone text not null default '' check (length(phone)<=40), phone_public boolean not null default false
);
create table public.cc_sales (
  listing text primary key references campuscart.listings(id) on delete cascade,
  seller uuid not null references campuscart.members(id) on delete cascade,
  asking_price numeric(12,2) not null check(asking_price>0),
  final_price numeric(12,2) not null check(final_price>0 and final_price<=1000000),
  bargained boolean not null, sold_at timestamptz not null default now()
);
create index cc_sales_seller_idx on public.cc_sales(seller);
alter table public.cc_contact_settings enable row level security;
alter table public.cc_sales enable row level security;
revoke all on public.cc_contact_settings,public.cc_sales from public,anon,authenticated;
grant select on public.cc_contact_settings,public.cc_sales to authenticated;
create policy read_own_contact on public.cc_contact_settings for select to authenticated
  using (member=(select campuscart.active_member()));
create policy read_own_earnings on public.cc_sales for select to authenticated
  using (seller=(select campuscart.active_member()));
create function public.cc_my_earnings() returns numeric language sql stable security invoker set search_path='' as $$
 select coalesce(sum(s.final_price),0) from public.cc_sales s where s.seller=(select auth.uid())
$$;

-- Expose an explicit allowlist of public fields. Never return the private sales or contact rows.
create function campuscart.profile(person uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',m.id,'name',m.name,'bio',m.bio,'avatar_version',m.avatar_version,
   'sold',stats.sold,'level',case when stats.sold>=15 and stats.total>=50000 then 'Gold'
    when stats.sold>=5 and stats.total>=10000 then 'Silver' else 'Bronze' end)
   || case when c.phone_public and c.phone<>'' then jsonb_build_object('phone',c.phone) else '{}'::jsonb end
 from campuscart.members m left join public.cc_contact_settings c on c.member=m.id
 cross join lateral (select count(*) sold,coalesce(sum(final_price),0) total from public.cc_sales s where s.seller=m.id) stats
 where m.id=person and m.account_status='active'
$$;
create function public.cc_profile(person uuid) returns jsonb language sql stable security invoker set search_path='' as $$ select campuscart.profile(person) $$;
create function campuscart.save_profile(p_name text,p_bio text,p_phone text,p_public boolean) returns void
language plpgsql security definer set search_path='' as $$
declare me uuid:=campuscart.active_member();
begin
 if me is null then raise exception 'Sign in to change your profile.'; end if;
 if p_name is null or length(trim(p_name)) not between 1 and 60 or trim(p_name) !~ '^[[:alpha:]]+( +[[:alpha:]]+)*$'
 then raise exception 'Enter a display name using letters and spaces only (up to 60 characters).'; end if;
 if p_bio is null or length(p_bio)>450 or
    p_phone is null or (trim(p_phone)<>'' and (trim(p_phone) !~ '^[+0-9() .-]{5,40}$' or length(regexp_replace(p_phone,'[^0-9]','','g'))<5))
 then raise exception 'Check your display name, bio and phone number.'; end if;
 update campuscart.members set name=trim(p_name), bio=trim(p_bio) where id=me and account_status='active';
 if not found then raise exception 'Your profile is inactive.'; end if;
 insert into public.cc_contact_settings values(me,trim(p_phone),coalesce(p_public,false) and trim(p_phone)<>'')
 on conflict(member) do update set phone=excluded.phone,phone_public=excluded.phone_public;
 update campuscart.listings set seller=trim(p_name) where owner=me and seller<>trim(p_name);
end $$;
create function public.cc_save_profile(p_name text,p_bio text,p_phone text,p_public boolean) returns void
language sql security invoker set search_path='' as $$ select campuscart.save_profile(p_name,p_bio,p_phone,p_public) $$;

-- Avatars are a private bucket. Only the published avatar of an active seller is publicly readable.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('campuscart-avatars','campuscart-avatars',false,262144,array['image/jpeg']);
create function campuscart.visible_avatar(path text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from campuscart.members where id::text=split_part(path,'/',1) and path=id::text||'/avatar.jpg'
   and account_status='active' and avatar_version>0)
$$;
grant execute on function campuscart.visible_avatar(text) to anon,authenticated;
create policy cc_avatars_read on storage.objects for select to anon,authenticated
 using(bucket_id='campuscart-avatars' and campuscart.visible_avatar(name));
create policy cc_avatars_own_read on storage.objects for select to authenticated
 using(bucket_id='campuscart-avatars' and name=(select campuscart.active_member())::text||'/avatar.jpg');
create policy cc_avatars_insert on storage.objects for insert to authenticated
 with check(bucket_id='campuscart-avatars' and name=(select campuscart.active_member())::text||'/avatar.jpg');
create policy cc_avatars_replace on storage.objects for update to authenticated
 using(bucket_id='campuscart-avatars' and name=(select campuscart.active_member())::text||'/avatar.jpg')
 with check(bucket_id='campuscart-avatars' and name=(select campuscart.active_member())::text||'/avatar.jpg');
create policy cc_avatars_remove on storage.objects for delete to authenticated
 using(bucket_id='campuscart-avatars' and name=(select campuscart.active_member())::text||'/avatar.jpg');
create function campuscart.set_avatar(present boolean) returns void language plpgsql security definer set search_path='' as $$
declare me uuid:=campuscart.active_member();
begin
 if me is null then raise exception 'Sign in to change your picture.'; end if;
 if present and not exists(select from storage.objects where bucket_id='campuscart-avatars' and name=me::text||'/avatar.jpg')
 then raise exception 'Upload your picture first.'; end if;
 update campuscart.members set avatar_version=case when present then avatar_version+1 else 0 end where id=me and account_status='active';
end $$;
create function public.cc_set_avatar(present boolean) returns void language sql security invoker set search_path='' as $$ select campuscart.set_avatar(present) $$;

create table public.cc_conversations(
  id uuid primary key default gen_random_uuid(),
  listing text not null references campuscart.listings on delete cascade,
  buyer uuid not null references campuscart.members on delete cascade,
  seller uuid not null references campuscart.members on delete cascade,
  updated_at timestamptz not null default now(), unique(listing,buyer), check(buyer<>seller)
);
create index cc_conversations_buyer_idx on public.cc_conversations(buyer,updated_at desc);
create index cc_conversations_seller_idx on public.cc_conversations(seller,updated_at desc);
create table public.cc_messages(
  id uuid primary key default gen_random_uuid(),
  thread uuid not null references public.cc_conversations on delete cascade,
  sender uuid not null references campuscart.members on delete cascade,
  body text not null check(length(trim(body)) between 1 and 1500),
  sent_at timestamptz not null default clock_timestamp()
);
create index cc_messages_thread_idx on public.cc_messages(thread,sent_at desc,id);
create index cc_messages_sender_idx on public.cc_messages(sender,sent_at desc);
alter table public.cc_conversations enable row level security;
alter table public.cc_messages enable row level security;
revoke all on public.cc_conversations,public.cc_messages from public,anon,authenticated;
grant select on public.cc_conversations,public.cc_messages to authenticated;
create policy participants_read_threads on public.cc_conversations for select to authenticated
 using((select campuscart.active_member()) in (buyer,seller));
create policy participants_read_messages on public.cc_messages for select to authenticated
 using(exists(select from public.cc_conversations c where c.id=thread));
alter publication supabase_realtime add table public.cc_messages,public.cc_conversations;
create function campuscart.start_chat(item text) returns uuid language plpgsql security definer set search_path='' as $$
declare me uuid:=campuscart.active_member(); owner_id uuid; result uuid;
begin
 if me is null then raise exception 'Sign in to message a seller.'; end if;
 select l.owner into owner_id from campuscart.listings l join campuscart.members m on m.id=l.owner
 where l.id=item and not l.removed and not l.hidden and l.status in ('Available','Reserved','Demo') and m.account_status='active';
 if owner_id is null or owner_id=me then raise exception 'Choose another seller’s available listing.'; end if;
 insert into public.cc_conversations(listing,buyer,seller) values(item,me,owner_id)
 on conflict(listing,buyer) do nothing returning id into result;
 if result is null then select id into result from public.cc_conversations where listing=item and buyer=me; end if;
 return result;
end $$;
create function public.cc_start_chat(item text) returns uuid language sql security invoker set search_path='' as $$ select campuscart.start_chat(item) $$;
create function campuscart.send_message(conversation uuid,message_id uuid,content text) returns uuid language plpgsql security definer set search_path='' as $$
declare me uuid:=campuscart.active_member(); counterpart uuid;
begin
 if me is null then raise exception 'Sign in to send a message.'; end if;
 select case when seller=me then buyer else seller end into counterpart from public.cc_conversations
 where id=conversation and me in (buyer,seller) for update;
 if not found or not exists(select from campuscart.members where id=counterpart and account_status='active')
 then raise exception 'This conversation is unavailable.'; end if;
 if exists(select from public.cc_messages where id=message_id and sender=me and thread=conversation) then return message_id; end if;
 if (select count(*) from public.cc_messages where sender=me and sent_at>now()-interval '1 minute')>=40
 then raise exception 'You are sending messages quickly. Try again in a minute.'; end if;
 insert into public.cc_messages(id,thread,sender,body) values(message_id,conversation,me,trim(content));
 update public.cc_conversations set updated_at=clock_timestamp() where id=conversation;
 return message_id;
end $$;
create function public.cc_send_message(conversation uuid,message_id uuid,content text) returns uuid
language sql security invoker set search_path='' as $$ select campuscart.send_message(conversation,message_id,content) $$;
create function campuscart.chat_list() returns table(id uuid,listing text,title text,other_name text,updated_at timestamptz)
language sql stable security definer set search_path='' as $$
 select c.id,c.listing,l.name,m.name,c.updated_at from public.cc_conversations c
 join campuscart.listings l on l.id=c.listing join campuscart.members m on m.id=case when c.buyer=auth.uid() then c.seller else c.buyer end
 where (select campuscart.active_member()) in (c.buyer,c.seller) order by c.updated_at desc,c.id
$$;
create function public.cc_chat_list() returns table(id uuid,listing text,title text,other_name text,updated_at timestamptz)
language sql stable security invoker set search_path='' as $$ select * from campuscart.chat_list() $$;

create function campuscart.mark_sold(me uuid,p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare item campuscart.listings; amount numeric; negotiated boolean; open_line campuscart.order_lines;
begin
 select * into item from campuscart.listings where id=p->>'id' and owner=me and not removed and not hidden for update;
 if not found then raise exception 'Only the seller can record this sale.'; end if;
 if item.status='Sold' then raise exception 'This sale has already been recorded.'; end if;
 if item.status not in ('Available','Reserved') or item.revision is distinct from (p->>'revision')::int
 then raise exception 'The listing changed. Refresh before recording the sale.'; end if;
 if p->>'method'='original' then negotiated:=false; amount:=item.price;
 elsif p->>'method'='bargained' then
   negotiated:=true;
   if coalesce(p->>'amount','') !~ '^[0-9]{1,7}([.][0-9]{1,2})?$' then raise exception 'Enter a final price with up to two decimal places.'; end if;
   amount:=(p->>'amount')::numeric;
   if amount<=0 or amount>1000000 then raise exception 'Enter a final price above zero and up to Rs 1,000,000.'; end if;
 else raise exception 'Choose the original price or a bargained price.'; end if;
 if item.hold is not null then
   select * into open_line from campuscart.order_lines where sale=item.hold and listing=item.id for update;
   if not found or open_line.status<>'Accepted' then raise exception 'Accept the pickup before marking it sold, or cancel it first.'; end if;
   update campuscart.order_lines set status='Collected',price=amount where sale=item.hold and listing=item.id;
 end if;
 insert into public.cc_sales(listing,seller,asking_price,final_price,bargained) values(item.id,me,item.price,amount,negotiated);
 update campuscart.listings set status='Sold',hold=null,revision=revision+1 where id=item.id;
 return jsonb_build_object('id',item.id);
end $$;

alter function campuscart.act(text,jsonb) rename to legacy_act;
revoke all on function campuscart.legacy_act(text,jsonb) from public,anon,authenticated,service_role;
create function campuscart.act(op text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=campuscart.active_member(); current_status text;
begin
 perform 1 from campuscart.members where id=me and account_status='active' for update;
 if not found then raise exception 'Log in to an active account to continue.'; end if;
 if op='sold' then return campuscart.mark_sold(me,p); end if;
 if op='complete' then raise exception 'Use Mark as sold to confirm the final price.'; end if;
 if op='sell' then
   select status into current_status from campuscart.listings where id=p->>'id' for update;
   if (p->>'status'='Sold') is distinct from coalesce(current_status='Sold',false) then
     raise exception 'Record sales using Mark as sold. A sold item cannot be reopened.'; end if;
 end if;
 if op in ('accept','cancel','note') then perform 1 from campuscart.listings where id=p->>'id' for update; end if;
 return campuscart.legacy_act(op,p);
end $$;
create or replace function public.cc_act(op text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select campuscart.act(op,p)$$;

-- Lock outstanding transactions before changing availability. Listings remain inactive until the owner relists them.
create function campuscart.account_status(person uuid,choice text) returns void language plpgsql security definer set search_path='' as $$
declare m campuscart.members;
begin
 select * into strict m from campuscart.members where id=person for update;
 if choice='active' and m.account_status<>'closing' then
   update campuscart.members set account_status='active' where id=person; return;
 end if;
 if choice not in ('inactive','closing') or (m.account_status='closing' and choice<>'closing') then raise exception 'Account change unavailable.'; end if;
 perform 1 from campuscart.listings where owner=person order by id for update;
 if exists(select from campuscart.order_lines l join campuscart.orders o on o.id=l.sale
    where l.status in ('Requested','Accepted') and (l.seller_id=person or o.member=person)) then
   raise exception 'Complete or cancel your open pickups first.'; end if;
 update campuscart.members set account_status=choice where id=person;
 update campuscart.listings set status='Inactive',revision=revision+1 where owner=person and status in ('Available','Reserved','Demo') and not removed;
end $$;
create function public.cc_account_status(person uuid,choice text) returns void language sql security invoker set search_path='' as $$ select campuscart.account_status(person,choice) $$;
grant execute on function campuscart.account_status(uuid,text) to service_role;

create function campuscart.erase_authored_notes() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from campuscart.notes where author_id=old.id;
 update campuscart.order_lines set seller='Deleted seller' where seller_id=old.id;
 return old;
end $$;
create trigger erase_authored_notes before delete on campuscart.members for each row execute function campuscart.erase_authored_notes();

-- Block inactive or revoked sessions on the original photo and moderator APIs as well.
alter function campuscart.photo(text) rename to legacy_photo;
revoke all on function campuscart.legacy_photo(text) from public,anon,authenticated,service_role;
create function campuscart.photo(p_id text) returns text language sql stable security definer set search_path='' as $$
 select campuscart.legacy_photo(p_id) where (auth.uid() is null or campuscart.active_member() is not null)
 and exists(select from campuscart.listings l left join campuscart.members m on m.id=l.owner
 where l.id=p_id and (l.owner is null or m.account_status='active'))
$$;
create or replace function public.cc_photo(p_id text) returns text language sql stable security invoker set search_path='' as $$ select campuscart.photo(p_id) $$;
alter function campuscart.review_queue() rename to legacy_queue;
revoke all on function campuscart.legacy_queue() from public,anon,authenticated,service_role;
create function campuscart.review_queue() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin if campuscart.active_member() is null then raise exception 'Sign in to an active account.'; end if; return campuscart.legacy_queue(); end $$;
create or replace function public.cc_review_queue() returns jsonb language sql stable security invoker set search_path='' as $$ select campuscart.review_queue() $$;

create or replace function campuscart.state() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid:=campuscart.session_member(); member_data jsonb; receipts jsonb:='[]'; incoming jsonb:='[]'; staff_member boolean:=false;
begin
 if auth.uid() is not null and me is null then raise exception 'Your session has expired. Log in again.' using errcode='28000'; end if;
 if exists(select from campuscart.members where id=me and account_status<>'active') then
   return jsonb_build_object('user',(select jsonb_build_object('id',id,'name',name,'status',account_status,'quick',quick,'staff',false)
     from campuscart.members where id=me),'items','[]'::jsonb,'saved','[]'::jsonb,'cart','[]'::jsonb,'orders','[]'::jsonb,'sales','[]'::jsonb,'requests','[]'::jsonb);
 end if;
 if me is not null then
  select jsonb_build_object('id',m.id,'name',m.name,'quick',m.quick,'staff',m.staff,'status',m.account_status),m.staff
    into member_data,staff_member from campuscart.members m where m.id=me;
  select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'buyer',o.buyer,'date',o.created_at,'method',o.method,
    'lines',(select jsonb_agg(campuscart.line_json(l) order by l.name,l.listing) from campuscart.order_lines l where l.sale=o.id))
    order by o.created_at desc),'[]') into receipts from campuscart.orders o where o.member=me;
  select coalesce(jsonb_agg(campuscart.line_json(l)||jsonb_build_object('buyer',o.buyer,'date',o.created_at,'method',o.method)
    order by o.created_at desc),'[]') into incoming from campuscart.order_lines l join campuscart.orders o on o.id=l.sale
    where l.seller_id=me or (staff_member and l.seller_id is null);
 end if;
 return jsonb_build_object('user',member_data,'orders',receipts,'sales',incoming,
  'items',coalesce((select jsonb_agg((to_jsonb(l)-'owner'-'hold'-'removed'-'created_at')||
    jsonb_build_object('hidden',l.hidden or l.status='Inactive','seller_id',l.owner,'guide',l.owner is null,'mine',coalesce(l.owner=me,false),'locked',l.hold is not null) order by l.created_at desc,l.id)
    from campuscart.listings l where not l.removed and (l.owner is null or exists(select from campuscart.members active where active.id=l.owner and active.account_status='active')) and ((not l.hidden and l.status<>'Inactive') or l.owner=me or staff_member)),'[]'),
  'saved',coalesce((select jsonb_agg(s.listing) from campuscart.saved s where s.member=me),'[]'),
  'cart',coalesce((select jsonb_agg(c.listing) from campuscart.cart c where c.member=me),'[]'),
  'requests',coalesce((select jsonb_agg(jsonb_build_object('id',w.id,'name',w.name,'campus',w.campus,'seller',m.name,'mine',coalesce(w.member=me,false)) order by w.created_at desc)
    from campuscart.wanted w join campuscart.members m on m.id=w.member where m.account_status='active'),'[]'));
end $$;
-- Only the Edge Function sees recovery verifiers. No credentials are stored in Auth user metadata.
create table campuscart.recovery (
  member uuid primary key references campuscart.members on delete cascade,
  salt text not null, code_hash text not null, q1 text not null, a1 text not null, q2 text not null, a2 text not null,
  version integer not null default 1, lease uuid, lease_until timestamptz, check(q1<>q2)
);
create table campuscart.recovery_limits (
  fingerprint text primary key, started timestamptz not null default now(), attempts integer not null default 1
);
alter table campuscart.recovery enable row level security;
alter table campuscart.recovery_limits enable row level security;
revoke all on campuscart.recovery,campuscart.recovery_limits from public,anon,authenticated,service_role;

create function campuscart.recovery_action(command text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare ident uuid; r campuscart.recovery; count_used integer; max_attempt int; key text;
begin
 case command
 when 'limit' then
   delete from campuscart.recovery_limits where started<now()-interval '1 day';
   key:=p->>'key'; max_attempt:=(p->>'maximum')::int;
   insert into campuscart.recovery_limits as l(fingerprint) values(key)
   on conflict(fingerprint) do update set attempts=case when l.started<now()-interval '15 minutes' then 1 else least(10000,l.attempts+1) end,
   started=case when l.started<now()-interval '15 minutes' then now() else l.started end returning attempts into count_used;
   return to_jsonb(count_used<=max_attempt);
 when 'info' then
   select * into r from campuscart.recovery where member=(p->>'member')::uuid;
   if not found then return jsonb_build_object('enrolled',false); end if;
   return jsonb_build_object('enrolled',true,'q1',r.q1,'q2',r.q2);
 when 'configure' then
   ident:=(p->>'member')::uuid;
   perform 1 from campuscart.members where id=ident and not quick and account_status='active' for update;
   if not found then raise exception 'An active regular account is required.'; end if;
   select * into r from campuscart.recovery where member=ident for update;
   if found and (r.lease_until>now() or r.version is distinct from (p->>'version')::int) then raise exception 'Recovery settings changed. Try again.'; end if;
   if not found then
     insert into campuscart.recovery(member,salt,code_hash,q1,a1,q2,a2) values
     (ident,p->>'salt',p->>'code_hash',p->>'q1',p->>'a1',p->>'q2',p->>'a2');
   else
     update campuscart.recovery set code_hash=coalesce(p->>'code_hash',code_hash),
      q1=coalesce(p->>'q1',q1),a1=coalesce(p->>'a1',a1),q2=coalesce(p->>'q2',q2),a2=coalesce(p->>'a2',a2),
      version=version+1,lease=null,lease_until=null where member=ident;
   end if;
   return 'true';
 when 'claim' then
   update campuscart.recovery set lease=(p->>'lease')::uuid,lease_until=now()+interval '3 minutes',
    code_hash=coalesce(p->>'next_hash',code_hash),version=version+1
    where member=(p->>'member')::uuid and version=(p->>'version')::int and (lease_until is null or lease_until<now());
   return to_jsonb(found);
 when 'finish' then
   update campuscart.recovery set lease=null,lease_until=null,code_hash=coalesce(p->>'restore',code_hash)
    where member=(p->>'member')::uuid and lease=(p->>'lease')::uuid;
   if not found then return 'false'; end if;
   if p->>'success'='true' then delete from auth.sessions where user_id=(p->>'member')::uuid; end if;
   return 'true';
 else raise exception 'Invalid recovery operation.';
 end case;
end $$;
create function public.cc_recovery_service(command text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select campuscart.recovery_action(command,p) $$;

-- Explicit function grants even on projects that automatically grant new routines to browser roles.
revoke all on all functions in schema campuscart from public,anon,authenticated,service_role;
grant execute on function campuscart.state(),campuscart.photo(text),campuscart.profile(uuid),campuscart.visible_avatar(text) to anon,authenticated;
grant execute on function campuscart.act(text,jsonb),campuscart.review_queue(),campuscart.active_member(),campuscart.session_member(),
 campuscart.save_profile(text,text,text,boolean),campuscart.set_avatar(boolean),campuscart.start_chat(text),
 campuscart.send_message(uuid,uuid,text),campuscart.chat_list() to authenticated;
grant execute on function campuscart.recovery_action(text,jsonb),campuscart.account_status(uuid,text),campuscart.registration_slot(text) to service_role;
revoke all on function public.cc_profile(uuid),public.cc_my_earnings(),public.cc_save_profile(text,text,text,boolean),
 public.cc_set_avatar(boolean),public.cc_start_chat(text),public.cc_chat_list(),public.cc_send_message(uuid,uuid,text),
 public.cc_recovery_service(text,jsonb),public.cc_account_status(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.cc_profile(uuid) to anon,authenticated;
grant execute on function public.cc_my_earnings(),public.cc_save_profile(text,text,text,boolean),public.cc_set_avatar(boolean),
 public.cc_start_chat(text),public.cc_send_message(uuid,uuid,text),public.cc_chat_list() to authenticated;
grant execute on function public.cc_recovery_service(text,jsonb),public.cc_account_status(uuid,text) to service_role;
notify pgrst,'reload schema';
create function public.cc_session_ok() returns boolean language sql stable security invoker set search_path=''
 as $$ select campuscart.session_member() is not null $$;
revoke all on function public.cc_session_ok() from public,anon,authenticated,service_role;
grant execute on function public.cc_session_ok() to authenticated;
