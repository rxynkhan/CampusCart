-- Apply once, after verified-usernames.sql. Existing listings and pickup receipts stay intact.
create or replace function campuscart.profile(person uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',m.id,'name',m.name,'bio',m.bio,'avatar_version',m.avatar_version,
   'sold',s.sold,'level',case when s.sold>=15 then 'Gold' when s.sold>=5 then 'Silver' else 'Bronze' end)
   || case when c.phone_public and c.phone<>'' then jsonb_build_object('phone',c.phone) else '{}'::jsonb end
 from campuscart.members m left join public.cc_contact_settings c on c.member=m.id
 cross join lateral (select count(*) sold from public.cc_sales where seller=m.id) s
 where m.id=person and m.account_status='active'
$$;

-- Count runs separated by the same whitespace characters as the browser, including nonbreaking spaces.
create function campuscart.description_words(body text) returns integer language sql immutable strict parallel safe set search_path='' as $$
 select regexp_count(body,U&'[^\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+')
$$;
alter table campuscart.listings drop constraint listings_description_check,
 add constraint listings_description_words_check check(campuscart.description_words(description) between 5 and 150);

alter table campuscart.listings add column photo_paths text[] not null default '{}' check(cardinality(photo_paths)<=4),
  add column pickup_custom boolean not null default false;
alter table campuscart.listings alter column price type numeric(12,2);
alter table campuscart.listings drop constraint listings_price_check,
  add constraint listings_price_check check(price between 0.01 and 1000000);
alter table campuscart.listings drop constraint listings_pickup_check,
  add constraint listings_pickup_check check(
  (pickup_custom and length(trim(pickup)) between 1 and 160 and pickup !~ '[[:cntrl:]]')
  or (not pickup_custom and pickup in ('Library entrance','Student centre','Main gate','Lab reception','Public cafe or landmark','Seller''s area')));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('campuscart-listings','campuscart-listings',false,524288,array['image/jpeg']);

-- The Edge Function decodes and re-encodes the bytes before using service credentials to write a file.
-- Each immutable object has one product target. Unpublished uploads are private.
create table campuscart.listing_media (
 id uuid primary key, target text not null, owner_id uuid not null references campuscart.members on delete cascade,
 actor uuid references campuscart.members on delete set null, path text not null unique,
 state text not null default 'pending' check(state in ('pending','ready','attached','discarded')),
 created_at timestamptz not null default now()
);
create index listing_media_target_idx on campuscart.listing_media(target,state);
create index listing_media_owner_idx on campuscart.listing_media(owner_id,state);
create index listing_media_actor_idx on campuscart.listing_media(actor);
create index listing_media_gc_idx on campuscart.listing_media(created_at) where state<>'attached';
alter table campuscart.listing_media enable row level security;
create policy cc_no_clients on campuscart.listing_media as restrictive for all to anon,authenticated using(false) with check(false);
revoke all on campuscart.listing_media from public,anon,authenticated,service_role;

create function campuscart.listing_photo_visible(object_path text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from campuscart.listing_media f join campuscart.listings l on l.id=f.target
  left join campuscart.members m on m.id=l.owner
  where f.path=object_path and f.state='attached' and f.path=any(l.photo_paths) and not l.removed
  and (l.owner is null or m.account_status='active') and
  ((not l.hidden and l.status<>'Inactive') or l.owner=(select campuscart.active_member())
   or exists(select from campuscart.members a where a.id=(select campuscart.active_member()) and a.staff)))
$$;
create policy cc_product_photo_read on storage.objects for select to anon,authenticated
 using(bucket_id='campuscart-listings' and campuscart.listing_photo_visible(name));
create policy cc_product_photo_no_insert on storage.objects as restrictive for insert to anon,authenticated
 with check(bucket_id<>'campuscart-listings');
create policy cc_product_photo_no_update on storage.objects as restrictive for update to anon,authenticated
 using(bucket_id<>'campuscart-listings') with check(bucket_id<>'campuscart-listings');
create policy cc_product_photo_no_delete on storage.objects as restrictive for delete to anon,authenticated
 using(bucket_id<>'campuscart-listings');

create function campuscart.stage_photo(person uuid,target_item text,upload_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m campuscart.members; l campuscart.listings; f campuscart.listing_media; folder uuid;
begin
 select * into m from campuscart.members where id=person and account_status='active' for update;
 if not found then raise exception 'Use an active account to upload a photo.'; end if;
 select * into l from campuscart.listings where id=target_item for share;
 if found then
   if l.removed or l.hold is not null or (l.owner is distinct from person and not m.staff) then raise exception 'You cannot edit this listing.'; end if;
   folder:=coalesce(l.owner,person);
 else
   if target_item is null or target_item !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then raise exception 'Invalid listing reference.'; end if;
   folder:=person;
 end if;
 perform 1 from campuscart.members where id=folder and account_status='active' for share;
 if not found then raise exception 'This seller is unavailable.'; end if;
 select * into f from campuscart.listing_media where id=upload_id;
 if found then
   if f.actor is distinct from person or f.target<>target_item or f.state='discarded' then raise exception 'Choose this photo again.'; end if;
   return jsonb_build_object('path',f.path,'state',f.state);
 end if;
 if (select count(*) from campuscart.listing_media where actor=person and state in ('pending','ready') and created_at>now()-interval '1 day')>=32 then
    raise exception 'Finish an existing listing or remove unused photos before uploading more.'; end if;
 insert into campuscart.listing_media(id,target,owner_id,actor,path) values
 (upload_id,target_item,folder,person,folder::text||'/'||gen_random_uuid()::text||'.jpg') returning * into f;
 return jsonb_build_object('path',f.path,'state',f.state);
end $$;
create function public.cc_stage_photo(person uuid,target_item text,upload_id uuid) returns jsonb
language sql security invoker set search_path='' as $$ select campuscart.stage_photo(person,target_item,upload_id) $$;
create function campuscart.photo_ready(person uuid,object_path text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 update campuscart.listing_media f set state='ready' where f.path=object_path and f.actor=person and f.state in ('pending','ready')
 and exists(select from campuscart.members m where m.id=f.owner_id and m.account_status='active')
 and exists(select from storage.objects o where o.bucket_id='campuscart-listings' and o.name=f.path
   and o.metadata->>'mimetype'='image/jpeg' and (o.metadata->>'size')::bigint between 1 and 524288);
 if found then return true; end if;
 return exists(select from campuscart.listing_media where path=object_path and actor=person and state='attached');
end $$;
create function public.cc_photo_ready(person uuid,object_path text) returns boolean language sql security invoker set search_path='' as $$ select campuscart.photo_ready(person,object_path) $$;

-- Claim discarded paths before removing bytes through Storage. Only that exact retired path can be finalized.
create function campuscart.media_cleanup(person uuid,closing boolean,abandon text[]) returns text[] language plpgsql security definer set search_path='' as $$
declare result text[];
begin
 if closing then
   perform 1 from campuscart.members where id=person and account_status='closing' for update;
   if not found then raise exception 'Account deletion has not been confirmed.'; end if;
   update campuscart.listing_media set state='discarded' where owner_id=person and state<>'discarded';
 else
   update campuscart.listing_media set state='discarded' where actor=person and path=any(abandon) and state in ('pending','ready');
   with expired as (select id from campuscart.listing_media where state in ('pending','ready')
      and created_at<now()-interval '24 hours' order by created_at limit 100 for update skip locked)
   update campuscart.listing_media f set state='discarded' from expired e where f.id=e.id and f.state in ('pending','ready');
 end if;
 select coalesce(array_agg(path),'{}'::text[]) into result from
   (select path from campuscart.listing_media where state='discarded' and (not closing or owner_id=person)
    order by created_at,path limit 100) abandoned;
 return result;
end $$;
create function public.cc_media_cleanup(person uuid,closing boolean,abandon text[]) returns text[]
language sql security invoker set search_path='' as $$ select campuscart.media_cleanup(person,closing,abandon) $$;
create function campuscart.media_cleaned(paths text[]) returns void language sql security definer set search_path='' as $$
 delete from campuscart.listing_media where state='discarded' and path=any(paths)
$$;
create function public.cc_media_cleaned(paths text[]) returns void language sql security invoker set search_path='' as $$ select campuscart.media_cleaned(paths) $$;

create function campuscart.retire_listing_media() returns trigger language plpgsql security definer set search_path='' as $$
begin update campuscart.listing_media set state='discarded' where target=new.id and state<>'discarded';return new;end $$;
create trigger cc_retire_product_photos after update of removed on campuscart.listings for each row
 when(new.removed and not old.removed) execute function campuscart.retire_listing_media();

create or replace function campuscart.put_listing(me campuscart.members,p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare editing boolean:=p?'id'; item campuscart.listings; item_id text:=coalesce(p->>'id',p->>'new_id');
 point text:=trim(p->>'pickup'); custom boolean:=coalesce((p->>'pickup_custom')::boolean,false);
 title text:=trim(p->>'name'); descr text:=trim(p->>'description'); paths text[]; available_files integer; image_value text;
begin
 if editing then
   select * into item from campuscart.listings where id=item_id for update;
   if not found or item.removed or (item.owner is distinct from me.id and not me.staff) then raise exception 'You cannot edit this listing.'; end if;
   if item.hold is not null then raise exception 'Resolve the outstanding pickup before editing this listing.'; end if;
   if item.revision is distinct from (p->>'revision')::int then raise exception 'The listing changed. Reload before editing.'; end if;
 else
   if item_id is null or item_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then raise exception 'Open the updated listing form and add a product photo.'; end if;
   select * into item from campuscart.listings where id=item_id for update;
   if found then
     if item.owner=me.id and not item.removed then return jsonb_build_object('id',item_id); end if;
     raise exception 'This listing reference is already used.';
   end if;
   if (select count(*) from campuscart.listings where owner=me.id and not removed)>=60 then raise exception 'Close an existing listing before publishing another.'; end if;
 end if;
 if coalesce(campuscart.description_words(title),0)=0 or length(title)>100 then raise exception 'Enter a title of up to 100 characters.'; end if;
 if coalesce(campuscart.description_words(descr),0) not between 5 and 150 then raise exception 'Write a description of 5 to 150 words.'; end if;
 if coalesce(p->>'category','') not in ('Books','Electronics','Lab supplies','Accessories','Stationery') then raise exception 'Choose a category.'; end if;
 if coalesce(p->>'price','') !~ '^[0-9]{1,7}([.][0-9]{1,2})?$' or (p->>'price')::numeric not between 0.01 and 1000000 then raise exception 'Enter a price from Rs 0.01 to Rs 1,000,000, with up to two decimal places.'; end if;
 if coalesce(campuscart.description_words(point),0)=0 or length(point)>160 or point ~ '[[:cntrl:]]' or (not custom and point not in
   ('Library entrance','Student centre','Main gate','Lab reception','Public cafe or landmark','Seller''s area')) then raise exception 'Choose a pickup point or enter custom meeting instructions.'; end if;
 if jsonb_typeof(p->'photos') is distinct from 'array' then raise exception 'Add at least one product photo.'; end if;
 select coalesce(array_agg(value order by pos),'{}'::text[]) into paths from jsonb_array_elements_text(p->'photos') with ordinality f(value,pos);
 if cardinality(paths)>4 or cardinality(paths)<>(select count(distinct x) from unnest(paths) x) then raise exception 'Choose up to four different photos.'; end if;
 -- Keep repository photos on buying guides and classroom listings. Older listings can be taken off sale without a new upload.
 if cardinality(paths)=0 and not (editing and cardinality(item.photo_paths)=0 and
   (item.owner is null or p->>'status'='Inactive' or (p->>'status'='Demo' and item.image='assets/demo/'||item.id||'.webp')))
 then raise exception 'Add at least one product photo.'; end if;
 perform 1 from campuscart.listing_media f where f.path=any(paths) order by f.path for update;
 select count(*) into available_files from campuscart.listing_media f join storage.objects o on o.bucket_id='campuscart-listings' and o.name=f.path
 where f.path=any(paths) and f.target=item_id and ((f.state='ready' and f.actor=me.id and f.owner_id=coalesce(item.owner,me.id))
  or (editing and f.state='attached' and f.path=any(item.photo_paths)));
 if available_files<>cardinality(paths) then raise exception 'A photo is missing. Select and upload it again.'; end if;
 image_value:=case when cardinality(paths)>0 then 'photo' else item.image end;
 if editing then
   update campuscart.listings set name=title,description=descr,category=p->>'category',condition=p->>'condition',campus=p->>'campus',
    course=p->>'course',semester=(p->>'semester')::int,pickup=point,pickup_custom=custom,price=(p->>'price')::numeric,
    status=p->>'status',image=image_value,photo_paths=paths,revision=revision+1 where id=item_id;
 else
   insert into campuscart.listings(id,owner,seller,name,description,category,condition,campus,course,semester,pickup,pickup_custom,price,status,image,photo_paths)
   values(item_id,me.id,me.name,title,descr,p->>'category',p->>'condition',p->>'campus',p->>'course',(p->>'semester')::int,
    point,custom,(p->>'price')::numeric,p->>'status',image_value,paths);
 end if;
 update campuscart.listing_media set state='attached' where path=any(paths) and state='ready';
 update campuscart.listing_media set state='discarded' where target=item_id and state='attached' and not(path=any(paths));
 if cardinality(paths)>0 then delete from campuscart.photos where listing_id=item_id; end if;
 return jsonb_build_object('id',item_id);
end $$;

alter table campuscart.order_lines add column request_note text not null default '' check(length(request_note)<=240);
alter table campuscart.order_lines drop constraint order_lines_status_check,
 add constraint order_lines_status_check check(status in ('Requested','Accepted','Collected','Cancelled','Declined'));
create table public.cc_pickup_notifications (
 id uuid primary key default gen_random_uuid(), seller uuid not null references campuscart.members on delete cascade,
 buyer uuid not null references campuscart.members on delete cascade, sale uuid not null, listing text not null,
 buyer_name text not null, product_name text not null, pickup text not null, request_note text not null default '',
 thread uuid references public.cc_conversations(id) on delete set null,
 status text not null, created_at timestamptz not null default clock_timestamp(), read_at timestamptz,
 unique(sale,listing), foreign key(sale,listing) references campuscart.order_lines on delete cascade
);
create index cc_pickup_inbox_idx on public.cc_pickup_notifications(seller,created_at desc,id);
create index cc_pickup_unread_idx on public.cc_pickup_notifications(seller) where read_at is null;
create index cc_pickup_buyer_idx on public.cc_pickup_notifications(buyer);
create index cc_pickup_thread_idx on public.cc_pickup_notifications(thread);
alter table public.cc_pickup_notifications enable row level security;
revoke all on public.cc_pickup_notifications from public,anon,authenticated;
grant select on public.cc_pickup_notifications to authenticated;
create policy recipient_reads_pickups on public.cc_pickup_notifications for select to authenticated using(seller=(select campuscart.active_member()));
alter publication supabase_realtime add table public.cc_pickup_notifications;

create function campuscart.notify_pickup() returns trigger language plpgsql security definer set search_path='' as $$
declare buyer_id uuid; display_name text; conversation uuid;
begin
 if tg_op='UPDATE' then
   update public.cc_pickup_notifications set status=new.status,
    read_at=case when auth.uid()=seller then coalesce(read_at,now()) else read_at end where sale=new.sale and listing=new.listing;
   return new;
 end if;
 if new.seller_id is null then return new; end if;
 select o.member,m.name into strict buyer_id,display_name from campuscart.orders o join campuscart.members m on m.id=o.member where o.id=new.sale;
 insert into public.cc_conversations(listing,buyer,seller) values(new.listing,buyer_id,new.seller_id)
 on conflict(listing,buyer) do nothing returning id into conversation;
 if conversation is null then select id into strict conversation from public.cc_conversations where listing=new.listing and buyer=buyer_id; end if;
 insert into public.cc_pickup_notifications(seller,buyer,sale,listing,buyer_name,product_name,pickup,request_note,thread,status)
 values(new.seller_id,buyer_id,new.sale,new.listing,display_name,new.name,new.pickup,new.request_note,conversation,new.status);
 return new;
end $$;
create trigger cc_notify_new_pickup after insert on campuscart.order_lines for each row execute function campuscart.notify_pickup();
create trigger cc_notify_pickup_status after update of status on campuscart.order_lines for each row when(old.status<>new.status) execute function campuscart.notify_pickup();

create function campuscart.request_pickup(item text,expected_revision integer,request_key uuid,buyer_note text) returns uuid
language plpgsql security definer set search_path='' as $$
declare me uuid:=campuscart.active_member(); l campuscart.listings; receipt uuid; display_name text; note text:=trim(coalesce(buyer_note,''));
begin
 select name into display_name from campuscart.members where id=me and account_status='active' for update;
 if not found then raise exception 'Log in to request a pickup.'; end if;
 if request_key is null or length(note)>240 then raise exception 'Use a note of up to 240 characters.'; end if;
 select o.id into receipt from campuscart.orders o join campuscart.order_lines line on line.sale=o.id
 where o.member=me and o.nonce=request_key and line.listing=item;
 if found then return receipt; end if;
 select * into l from campuscart.listings where id=item and not removed and not hidden for update;
 if not found or l.owner is null or l.owner=me or not exists(select from campuscart.members where id=l.owner and account_status='active')
 then raise exception 'Choose an available listing from another seller.'; end if;
 if l.hold is not null and exists(select from campuscart.orders where id=l.hold and member=me) then return l.hold; end if;
 if l.status<>'Available' or l.hold is not null or l.revision is distinct from expected_revision then
   raise exception 'The listing changed or is already reserved. Refresh to see its availability.'; end if;
 insert into campuscart.orders(member,buyer,method,nonce) values(me,display_name,'Cash at pickup',request_key) returning id into receipt;
 insert into campuscart.order_lines(sale,listing,seller_id,seller,name,price,campus,pickup,request_note)
 values(receipt,l.id,l.owner,l.seller,l.name,l.price,l.campus,l.pickup,note);
 update campuscart.listings set status='Reserved',hold=receipt,revision=revision+1 where id=l.id;
 delete from campuscart.cart where member=me and listing=l.id;
 return receipt;
end $$;
create function public.cc_request_pickup(item text,expected_revision integer,request_key uuid,buyer_note text default '') returns uuid
language sql security invoker set search_path='' as $$ select campuscart.request_pickup(item,expected_revision,request_key,buyer_note) $$;

create function campuscart.read_pickups(ids uuid[]) returns void language sql security definer set search_path='' as $$
 update public.cc_pickup_notifications set read_at=now() where seller=(select campuscart.active_member()) and id=any(ids[1:100]) and read_at is null
$$;
create function public.cc_read_pickups(ids uuid[]) returns void language sql security invoker set search_path='' as $$ select campuscart.read_pickups(ids) $$;

create function campuscart.decline_pickup(receipt uuid,item text) returns void language plpgsql security definer set search_path='' as $$
declare me uuid:=campuscart.active_member(); l campuscart.listings; line campuscart.order_lines;
begin
 select * into l from campuscart.listings where id=item and owner=me for update;
 if not found then raise exception 'Only the seller can decline this request.'; end if;
 select * into line from campuscart.order_lines where sale=receipt and listing=item and seller_id=me for update;
 if not found then raise exception 'Pickup unavailable.'; end if;
 if line.status='Declined' then return; end if;
 if l.hold is distinct from receipt or line.status<>'Requested' then raise exception 'This pickup is no longer awaiting a response.'; end if;
 update campuscart.order_lines set status='Declined' where sale=receipt and listing=item;
 update campuscart.listings set status='Available',hold=null,revision=revision+1 where id=item;
end $$;
create function public.cc_decline_pickup(receipt uuid,item text) returns void language sql security invoker set search_path='' as $$ select campuscart.decline_pickup(receipt,item) $$;
create or replace function campuscart.line_json(l campuscart.order_lines) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',l.listing,'order',l.sale,'seller',l.seller,'name',l.name,'price',l.price,'campus',l.campus,
 'pickup',l.pickup,'request_note',l.request_note,'status',l.status,'notes',coalesce((
  select jsonb_agg(jsonb_build_object('author',n.author,'body',n.body,'date',n.created_at) order by n.created_at,n.id)
  from campuscart.notes n where n.sale=l.sale and n.listing=l.listing),'[]'::jsonb));
$$;

revoke all on function campuscart.listing_photo_visible(text),campuscart.retire_listing_media(),campuscart.notify_pickup(),
 campuscart.stage_photo(uuid,text,uuid),public.cc_stage_photo(uuid,text,uuid),campuscart.photo_ready(uuid,text),public.cc_photo_ready(uuid,text),
 campuscart.media_cleanup(uuid,boolean,text[]),public.cc_media_cleanup(uuid,boolean,text[]),campuscart.media_cleaned(text[]),public.cc_media_cleaned(text[]),
 campuscart.request_pickup(text,integer,uuid,text),public.cc_request_pickup(text,integer,uuid,text),
 campuscart.read_pickups(uuid[]),public.cc_read_pickups(uuid[]),campuscart.decline_pickup(uuid,text),public.cc_decline_pickup(uuid,text)
 from public,anon,authenticated,service_role;
grant execute on function campuscart.listing_photo_visible(text) to anon,authenticated;
grant execute on function campuscart.stage_photo(uuid,text,uuid),public.cc_stage_photo(uuid,text,uuid),
 campuscart.photo_ready(uuid,text),public.cc_photo_ready(uuid,text),campuscart.media_cleanup(uuid,boolean,text[]),public.cc_media_cleanup(uuid,boolean,text[]),
 campuscart.media_cleaned(text[]),public.cc_media_cleaned(text[]) to service_role;
grant execute on function campuscart.request_pickup(text,integer,uuid,text),public.cc_request_pickup(text,integer,uuid,text),
 campuscart.read_pickups(uuid[]),public.cc_read_pickups(uuid[]),campuscart.decline_pickup(uuid,text),public.cc_decline_pickup(uuid,text) to authenticated;
notify pgrst,'reload schema';
