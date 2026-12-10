-- CampusCart database. Public API functions are thin, invoker-rights wrappers.
-- Private tables are never directly granted to the browser roles.
create schema campuscart;
revoke all on schema campuscart from public;
grant usage on schema campuscart to anon, authenticated, service_role;
alter default privileges in schema campuscart revoke execute on functions from public;

create table campuscart.members (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  staff boolean not null default false,
  quick boolean not null default false
);
create function campuscart.new_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into campuscart.members(id,name,quick) values
    (new.id, coalesce(nullif(left(trim(new.raw_user_meta_data->>'display_name'),60),''),'Student'),
     coalesce(new.raw_app_meta_data->>'access_type','') = 'quick');
  return new;
end $$;
create trigger campuscart_member_created after insert on auth.users
for each row execute function campuscart.new_member();

-- GoTrue can finalize app_metadata after inserting the Auth user.
create function campuscart.sync_access_type() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update campuscart.members set quick=coalesce(new.raw_app_meta_data->>'access_type','')='quick' where id=new.id;
  return new;
end $$;
create trigger campuscart_access_type_updated after update of raw_app_meta_data on auth.users
for each row when (old.raw_app_meta_data->>'access_type' is distinct from new.raw_app_meta_data->>'access_type')
execute function campuscart.sync_access_type();

create table campuscart.listings (
  id text primary key default gen_random_uuid()::text,
  owner uuid references campuscart.members(id) on delete cascade,
  seller text not null, name text not null check(length(trim(name)) between 1 and 100),
  description text not null check(length(trim(description)) between 1 and 350),
  category text not null check(category in ('Books','Electronics','Lab supplies','Accessories','Stationery')),
  condition text not null check(condition in ('Good','Like new','New','Fair')),
  campus text not null check(campus in ('M9','Main','North')),
  course text not null check(course in ('General','Computing','Mathematics','Engineering','Science')),
  semester int not null check(semester between 1 and 8),
  pickup text not null check(pickup in ('Library entrance','Student centre','Main gate','Lab reception')),
  price int not null check(price between 1 and 1000000),
  status text not null default 'Available' check(status in ('Available','Reserved','Sold')),
  image text not null check(image='photo' or image ~ '^assets/item-[0-5][.]webp$'),
  hidden boolean not null default false, removed boolean not null default false,
  hold uuid, revision integer not null default 1,
  created_at timestamptz not null default now()
);
create index listings_owner_idx on campuscart.listings(owner);
create index listings_recent_idx on campuscart.listings(created_at desc) where not hidden and not removed;
create table campuscart.photos (
  listing_id text primary key references campuscart.listings(id) on delete cascade,
  content text not null check(length(content) between 32 and 350000 and content ~ '^data:image/jpeg;base64,/9j/[a-zA-Z0-9+/=]+$')
);
create table campuscart.saved (
  member uuid not null references campuscart.members on delete cascade,
  listing text not null references campuscart.listings on delete cascade, primary key(member, listing)
);
create index saved_listing_idx on campuscart.saved(listing);
create table campuscart.cart (
  member uuid not null references campuscart.members on delete cascade,
  listing text not null references campuscart.listings on delete cascade, primary key(member, listing)
);
create index cart_listing_idx on campuscart.cart(listing);
create table campuscart.wanted (
  id uuid primary key default gen_random_uuid(), member uuid not null references campuscart.members on delete cascade,
  name text not null check(length(trim(name)) between 1 and 100),
  campus text not null check(campus in ('M9','Main','North')), created_at timestamptz not null default now()
);
create index wanted_member_idx on campuscart.wanted(member);
create table campuscart.orders (
  id uuid primary key default gen_random_uuid(), member uuid not null references campuscart.members on delete cascade,
  nonce uuid not null, buyer text not null check(length(trim(buyer)) between 1 and 60),
  method text not null check(method in ('Cash at pickup','Transfer at pickup')),
  created_at timestamptz not null default now(), unique(member,nonce)
);
create table campuscart.order_lines (
  sale uuid not null references campuscart.orders(id) on delete cascade, listing text not null,
  seller_id uuid references campuscart.members(id) on delete set null, seller text not null,
  name text not null, price int not null, campus text not null, pickup text not null,
  status text not null default 'Requested' check(status in ('Requested','Accepted','Collected','Cancelled')),
  primary key(sale,listing)
);
create index order_lines_seller_idx on campuscart.order_lines(seller_id);
create table campuscart.notes (
  id uuid primary key default gen_random_uuid(), sale uuid not null, listing text not null,
  author text not null, body text not null check(length(trim(body)) between 1 and 360),
  created_at timestamptz not null default now(),
  foreign key(sale,listing) references campuscart.order_lines on delete cascade
);
create index notes_thread_idx on campuscart.notes(sale,listing,created_at);
create table campuscart.reports (
  id uuid primary key default gen_random_uuid(), member uuid not null references campuscart.members on delete cascade,
  listing text not null references campuscart.listings on delete cascade,
  reason text not null check(reason in ('Misleading listing','Inappropriate item','Duplicate listing')),
  status text not null default 'Pending' check(status in ('Pending','Dismissed','Listing hidden')),
  created_at timestamptz not null default now()
);
create unique index report_open_idx on campuscart.reports(member,listing) where status='Pending';
create index reports_listing_idx on campuscart.reports(listing);
create index reports_member_idx on campuscart.reports(member);
create table campuscart.signup_limits (fingerprint text primary key, since timestamptz not null, attempts int not null);

do $$ declare t text; begin
  foreach t in array array['members','listings','photos','saved','cart','wanted','orders','order_lines','notes','reports','signup_limits'] loop
    execute format('alter table campuscart.%I enable row level security',t);
  end loop;
end $$;
do $$ declare t text; begin
  foreach t in array array['members','listings','photos','saved','cart','wanted','orders','order_lines','notes','reports','signup_limits'] loop
    execute format('create policy no_direct_client_access on campuscart.%I as restrictive for all to anon,authenticated using(false) with check(false)',t);
  end loop;
end $$;
revoke all on all tables in schema campuscart from public, anon, authenticated;

-- These helpers execute inside the guarded functions below.
create function campuscart.line_json(l campuscart.order_lines) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',l.listing,'order',l.sale,'seller',l.seller,'name',l.name,'price',l.price,
   'campus',l.campus,'pickup',l.pickup,'status',l.status,'notes',coalesce((
    select jsonb_agg(jsonb_build_object('author',n.author,'body',n.body,'date',n.created_at) order by n.created_at,n.id)
    from campuscart.notes n where n.sale=l.sale and n.listing=l.listing),'[]'::jsonb));
$$;

create function campuscart.state() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid(); member_data jsonb; receipts jsonb:='[]'; incoming jsonb:='[]'; staff_member boolean:=false;
begin
 if me is not null then
  select jsonb_build_object('id',m.id,'name',m.name,'quick',m.quick,'staff',m.staff),m.staff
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
    jsonb_build_object('guide',l.owner is null,'mine',coalesce(l.owner=me,false),'locked',l.hold is not null) order by l.created_at desc,l.id)
    from campuscart.listings l where not l.removed and (not l.hidden or l.owner=me or staff_member)),'[]'),
  'saved',coalesce((select jsonb_agg(s.listing) from campuscart.saved s where s.member=me),'[]'),
  'cart',coalesce((select jsonb_agg(c.listing) from campuscart.cart c where c.member=me),'[]'),
  'requests',coalesce((select jsonb_agg(jsonb_build_object('id',w.id,'name',w.name,'campus',w.campus,'seller',m.name,'mine',coalesce(w.member=me,false)) order by w.created_at desc)
    from campuscart.wanted w join campuscart.members m on m.id=w.member),'[]'));
end $$;
create function public.cc_state() returns jsonb language sql stable security invoker set search_path=''
as $$ select campuscart.state(); $$;

create function campuscart.photo(p_id text) returns text language sql stable security definer set search_path='' as $$
 select p.content from campuscart.photos p join campuscart.listings l on l.id=p.listing_id
 where l.id=p_id and not l.removed and (not l.hidden or l.owner=(select auth.uid()));
$$;
create function public.cc_photo(p_id text) returns text language sql stable security invoker set search_path=''
as $$ select campuscart.photo(p_id); $$;

create function campuscart.review_queue() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from campuscart.members where id=auth.uid() and staff) then
   raise exception 'Moderator access required.' using errcode='42501';
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',l.name,'reason',r.reason,'status',r.status) order by r.created_at desc)
 from campuscart.reports r join campuscart.listings l on l.id=r.listing),'[]');
end $$;
create function public.cc_review_queue() returns jsonb language sql stable security invoker set search_path=''
as $$ select campuscart.review_queue(); $$;

-- Called only by the registration Edge Function. The database keeps no raw IP addresses.
create function campuscart.registration_slot(p_key text) returns boolean language plpgsql security definer set search_path='' as $$
declare used integer;
begin
 delete from campuscart.signup_limits where since < now()-interval '25 hours';
 insert into campuscart.signup_limits as s values(p_key,now(),1)
 on conflict(fingerprint) do update set since=case when s.since < now()-interval '1 hour' then now() else s.since end,
 attempts=case when s.since < now()-interval '1 hour' then 1 else least(10000,s.attempts+1) end
 returning attempts into used;
 return used<=30;
end $$;
create function public.cc_registration_slot(p_key text) returns boolean language sql security invoker set search_path=''
as $$ select campuscart.registration_slot(p_key); $$;

create function campuscart.put_listing(me campuscart.members, p jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare item campuscart.listings; item_id text:=coalesce(nullif(p->>'id',''),gen_random_uuid()::text);
  picture text:=nullif(p->>'photo',''); fallback text; editing boolean:=p ? 'id';
begin
 if editing then
  select * into item from campuscart.listings where id=item_id for update;
  if not found or item.owner is distinct from me.id or item.removed then raise exception 'You cannot edit this listing.'; end if;
  if item.hold is not null then raise exception 'Resolve the outstanding pickup before editing this listing.'; end if;
  if item.revision is distinct from (p->>'revision')::int then raise exception 'The listing changed. Reload before editing.'; end if;
 elsif (select count(*) from campuscart.listings where owner=me.id and not removed)>=60 then
  raise exception 'Close an existing listing before publishing another.';
 end if;
 fallback:=case p->>'category' when 'Books' then 'assets/item-0.webp' when 'Electronics' then 'assets/item-1.webp'
 when 'Lab supplies' then 'assets/item-2.webp' when 'Accessories' then 'assets/item-3.webp' else 'assets/item-5.webp' end;
 insert into campuscart.listings as l(id,owner,seller,name,description,category,condition,campus,course,semester,pickup,price,status,image)
 values(item_id,me.id,me.name,trim(p->>'name'),trim(p->>'description'),p->>'category',p->>'condition',p->>'campus',p->>'course',
 (p->>'semester')::int,p->>'pickup',(p->>'price')::int,p->>'status',
 case when picture is not null or item.image='photo' then 'photo' else fallback end)
 on conflict(id) do update set name=excluded.name, description=excluded.description, category=excluded.category,
 condition=excluded.condition, campus=excluded.campus, course=excluded.course, semester=excluded.semester, pickup=excluded.pickup,
 price=excluded.price, status=excluded.status, image=excluded.image, revision=l.revision+1
 where l.owner=me.id and editing;
 if not found then raise exception 'This listing could not be saved.'; end if;
 if picture is not null then
  insert into campuscart.photos values(item_id,picture) on conflict(listing_id) do update set content=excluded.content;
 end if;
 return jsonb_build_object('id',item_id);
end $$;

create function campuscart.checkout(me campuscart.members,p jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare basket jsonb; oid uuid; request_key uuid:=(p->>'nonce')::uuid;
begin
 select id into oid from campuscart.orders where member=me.id and nonce=request_key;
 if found then return jsonb_build_object('id',oid); end if;
 -- A stable lock order prevents two carts from reserving the same piece of stock.
 perform l.id from campuscart.listings l join campuscart.cart c on c.listing=l.id where c.member=me.id order by l.id for update of l;
 if exists(select 1 from campuscart.cart c join campuscart.listings l on c.listing=l.id where c.member=me.id
    and (l.owner is null or l.hidden or l.removed or l.status<>'Available' or l.owner=me.id)) then
   raise exception 'An item is no longer available. Review your cart.';
 end if;
 select jsonb_object_agg(l.id,jsonb_build_array(l.revision,l.price)) into basket from campuscart.listings l
 join campuscart.cart c on c.listing=l.id where c.member=me.id;
 if basket is null or basket is distinct from p->'review' then raise exception 'Your cart or a price changed. Review it before reserving.'; end if;
 insert into campuscart.orders(member,buyer,method,nonce) values(me.id,trim(p->>'buyer'),p->>'method',request_key) returning id into oid;
 insert into campuscart.order_lines(sale,listing,seller_id,seller,name,price,campus,pickup)
 select oid,l.id,l.owner,l.seller,l.name,l.price,l.campus,l.pickup from campuscart.listings l join campuscart.cart c on c.listing=l.id where c.member=me.id;
 update campuscart.listings set status='Reserved',hold=oid,revision=revision+1 where id in (select listing from campuscart.cart where member=me.id);
 delete from campuscart.cart where member=me.id;
 return jsonb_build_object('id',oid);
end $$;

create function campuscart.pickup(me campuscart.members,op text,p jsonb) returns void
language plpgsql set search_path='' as $$
declare line campuscart.order_lines; buyer uuid; seller_access boolean; next_status text;
begin
 select * into line from campuscart.order_lines where sale=(p->>'order')::uuid and listing=p->>'id' for update;
 if not found then raise exception 'Pickup unavailable.'; end if;
 select member into buyer from campuscart.orders where id=line.sale;
 seller_access:=coalesce(line.seller_id=me.id,false) or (line.seller_id is null and me.staff);
 if buyer<>me.id and not seller_access then raise exception 'Pickup unavailable.' using errcode='42501'; end if;
 if line.status not in ('Requested','Accepted') then raise exception 'This pickup is already closed.'; end if;
 if op='note' then
   if (select count(*) from campuscart.notes where sale=line.sale and listing=line.listing)>=60 then raise exception 'This pickup thread is full.'; end if;
   insert into campuscart.notes(sale,listing,author,body) values(line.sale,line.listing,me.name,trim(p->>'body'));
   return;
 end if;
 if op<>'cancel' and not seller_access then raise exception 'Only the seller can confirm this step.' using errcode='42501'; end if;
 if op='accept' and line.status='Requested' then next_status:='Accepted';
 elsif op='complete' and line.status='Accepted' then next_status:='Collected';
 elsif op='cancel' then next_status:='Cancelled';
 else raise exception 'Refresh to see the current pickup status.'; end if;
 update campuscart.order_lines set status=next_status where sale=line.sale and listing=line.listing;
 if next_status in ('Cancelled','Collected') then
   update campuscart.listings set status=case when next_status='Collected' then 'Sold' else 'Available' end, hold=null,revision=revision+1
   where id=line.listing and hold=line.sale;
 end if;
end $$;

create table campuscart.admin_invites (
  digest bytea primary key, expires_at timestamptz not null
);
alter table campuscart.admin_invites enable row level security;
revoke all on table campuscart.admin_invites from public,anon,authenticated;
create policy no_direct_client_access on campuscart.admin_invites as restrictive for all to anon,authenticated using(false) with check(false);

create function campuscart.act(op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare me campuscart.members; item campuscart.listings; rid text:=p->>'id'; report campuscart.reports;
begin
 select * into me from campuscart.members where id=auth.uid() for update;
 if not found then raise exception 'Sign in to continue.' using errcode='42501'; end if;
 case op
 when 'activate_admin' then
  if me.quick then raise exception 'Sign in with a regular account.' using errcode='42501'; end if;
  delete from campuscart.admin_invites where digest=sha256(convert_to(p->>'code','UTF8')) and expires_at>now();
  if not found then raise exception 'This activation code is invalid or has expired.' using errcode='42501'; end if;
  update campuscart.members set staff=true where id=me.id;
 when 'admin_remove' then
  if not me.staff then raise exception 'Administrator access required.' using errcode='42501'; end if;
  update campuscart.listings set removed=true,revision=revision+1 where id=rid and not removed and hold is null;
  if not found then raise exception 'This item is no longer available or has an active pickup.'; end if;
  delete from campuscart.photos where listing_id=rid;
 when 'sell' then return campuscart.put_listing(me,p);
 when 'checkout' then return campuscart.checkout(me,p);
 when 'note','cancel','accept','complete' then perform campuscart.pickup(me,op,p);
 when 'save','add' then
  select * into item from campuscart.listings where id=rid and not removed and not hidden for share;
  if not found then raise exception 'This listing is no longer available.'; end if;
  if op='add' then
   if item.owner is null then raise exception 'This is a buying guide. Choose a student listing to arrange a pickup.'; end if;
   if item.owner=me.id or item.status<>'Available' then raise exception 'This item cannot be added to your cart.'; end if;
   insert into campuscart.cart values(me.id,rid) on conflict do nothing;
  else insert into campuscart.saved values(me.id,rid) on conflict do nothing; end if;
 when 'unsave' then delete from campuscart.saved where member=me.id and listing=rid;
 when 'remove' then delete from campuscart.cart where member=me.id and listing=rid;
 when 'delete' then
  update campuscart.listings set removed=true,revision=revision+1 where id=rid and owner=me.id and not removed and hold is null;
  if not found then raise exception 'Only your own listing without an active pickup can be deleted.'; end if;
  delete from campuscart.photos where listing_id=rid;
 when 'wanted' then
  if (select count(*) from campuscart.wanted where member=me.id)>=25 then raise exception 'Close a request before posting another.'; end if;
  insert into campuscart.wanted(member,name,campus) values(me.id,trim(p->>'name'),p->>'campus');
 when 'resolve' then
  delete from campuscart.wanted where id=rid::uuid and member=me.id;
  if not found then raise exception 'You can only close your own open request.'; end if;
 when 'report' then
  if not exists(select 1 from campuscart.listings where id=rid and not hidden and not removed and owner is not null and owner is distinct from me.id) then raise exception 'This listing cannot be reported.'; end if;
  insert into campuscart.reports(member,listing,reason) values(me.id,rid,p->>'reason') on conflict do nothing;
  if not found then raise exception 'You already have an open report for this listing.'; end if;
 when 'dismiss','hide' then
  if not me.staff then raise exception 'Moderator access required.' using errcode='42501'; end if;
  select * into report from campuscart.reports where id=rid::uuid and status='Pending' for update;
  if not found then raise exception 'This report has already been reviewed.'; end if;
  if op='hide' then update campuscart.listings set hidden=true,revision=revision+1 where id=report.listing; end if;
  update campuscart.reports set status=case op when 'hide' then 'Listing hidden' else 'Dismissed' end where id=report.id;
 else raise exception 'Unknown marketplace action.';
 end case;
 return '{}'::jsonb;
end $$;
create function public.cc_act(op text,p jsonb) returns jsonb language sql security invoker set search_path=''
as $$ select campuscart.act(op,p); $$;

revoke all on all functions in schema campuscart from public,anon,authenticated,service_role;
revoke all on function public.cc_state(), public.cc_photo(text), public.cc_act(text,jsonb), public.cc_review_queue(), public.cc_registration_slot(text)
 from public,anon,authenticated,service_role;
grant execute on function campuscart.state(),campuscart.photo(text),public.cc_state(),public.cc_photo(text) to anon,authenticated;
grant execute on function campuscart.act(text,jsonb),campuscart.review_queue(),public.cc_act(text,jsonb),public.cc_review_queue() to authenticated;
grant execute on function campuscart.registration_slot(text),public.cc_registration_slot(text) to service_role;
