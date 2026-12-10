-- Run on a disposable project, or the isolated PostgreSQL test harness. Roll back all fixtures.
begin;
create or replace function pg_temp.must(ok boolean,label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'Failed: %',label; end if;end $$;
create or replace function pg_temp.person(n int) returns void language plpgsql as $$
declare ident text:='02010000-cc00-4100-8100-'||lpad(n::text,12,'0');
begin
 perform set_config('request.jwt.claim.sub',ident,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ident,'session_id',ident,'role','authenticated')::text,true);
end $$;
create or replace function pg_temp.reject_listing(payload jsonb,expected text) returns boolean language plpgsql as $$
begin perform public.cc_act('sell',payload);return false;exception when others then return sqlerrm like '%'||expected||'%';end $$;
create or replace function pg_temp.cannot_request(item text,revision integer) returns boolean language plpgsql as $$
begin perform public.cc_request_pickup(item,revision,gen_random_uuid(),'');return false;exception when others then return true;end $$;
create or replace function pg_temp.cannot_decline(receipt uuid,item text) returns boolean language plpgsql as $$
begin perform public.cc_decline_pickup(receipt,item);return false;exception when others then return true;end $$;
select pg_temp.must(campuscart.description_words(E'  one\ttwo\nthree  four five  ')=5,'spaces, tabs, line breaks and nonbreaking spaces');
insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data)
 select ('02010000-cc00-4100-8100-'||lpad(n::text,12,'0'))::uuid,'cc-proof-'||n||'@example.invalid',
 jsonb_build_object('display_name','Photo test '||n),'{}'::jsonb from generate_series(1,3) n;
insert into auth.sessions(id,user_id) select id,id from auth.users where id::text like '02010000-cc00-4100-8100-00000000000_';
insert into campuscart.usernames select 'pickup-'||right(id::text,12),id from auth.sessions where id::text like '02010000-cc00-4100-8100-00000000000_';
select set_config('lt.item',gen_random_uuid()::text,true);
select set_config('lt.path',campuscart.stage_photo('02010000-cc00-4100-8100-000000000001',current_setting('lt.item'),gen_random_uuid())->>'path',true);
select pg_temp.must(not campuscart.photo_ready('02010000-cc00-4100-8100-000000000001',current_setting('lt.path')),'missing Storage object rejected');
insert into storage.objects(bucket_id,name,metadata) values('campuscart-listings',current_setting('lt.path'),'{"mimetype":"image/jpeg","size":1701}');
select pg_temp.must(campuscart.photo_ready('02010000-cc00-4100-8100-000000000001',current_setting('lt.path')),'uploaded object ready');
select set_config('lt.form',jsonb_build_object('new_id',current_setting('lt.item'),'name','Graph paper','category','Stationery','description','Unused graph paper for mathematics students','condition','New','campus','Main','course','General','semester',1,'price','32.75','pickup','Near Block B parking','pickup_custom',true,'photos',jsonb_build_array(current_setting('lt.path')),'status','Available')::text,true);
set local role anon;
select pg_temp.must(not exists(select from storage.objects where name=current_setting('lt.path')),'draft photo is private');
reset role;
set local role authenticated;
select pg_temp.person(1);
do $$ declare p jsonb:=current_setting('lt.form')::jsonb;begin
 perform pg_temp.must(pg_temp.reject_listing(p-'name','title'),'missing title');
 perform pg_temp.must(pg_temp.reject_listing(p-'category','category'),'missing category');
 perform pg_temp.must(pg_temp.reject_listing(p-'price','price'),'missing price');
 perform pg_temp.must(pg_temp.reject_listing(p||'{"price":"3.456"}','price'),'money precision');
 perform pg_temp.must(pg_temp.reject_listing(p||'{"description":"Only four words here"}','5 to 150'),'minimum words');
 perform pg_temp.must(pg_temp.reject_listing(p||jsonb_build_object('description',repeat('pen ',151)),'5 to 150'),'maximum words');
 perform pg_temp.must(pg_temp.reject_listing(p-'pickup','pickup point'),'custom meeting instructions');
 perform pg_temp.must(pg_temp.reject_listing(p||'{"pickup_custom":false}','pickup point'),'preset whitelist');
 perform pg_temp.must(pg_temp.reject_listing(p||'{"photos":[]}','at least one product photo'),'empty images');
 perform pg_temp.must(pg_temp.reject_listing(p||'{"photos":["unowned.jpg"]}','photo is missing'),'unverified file rejected');
 perform pg_temp.must(pg_temp.reject_listing(p||jsonb_build_object('new_id',gen_random_uuid()),'photo is missing'),'cannot attach photo to a second listing');
end $$;
select pg_temp.person(2);
select pg_temp.must(pg_temp.reject_listing(current_setting('lt.form')::jsonb,'photo is missing'),'second seller cannot seize staged upload');
select pg_temp.person(1);
select public.cc_act('sell',current_setting('lt.form')::jsonb);
select public.cc_act('sell',current_setting('lt.form')::jsonb);
select pg_temp.must((select count(*)=1 from jsonb_array_elements(public.cc_state()->'items') v where v->>'id'=current_setting('lt.item')),'retry publishes once');
select pg_temp.must(pg_temp.cannot_request(current_setting('lt.item'),1),'owner cannot request own product');
reset role;
do $$ begin
 begin update campuscart.listings set description='too short' where id=current_setting('lt.item');raise exception 'Table accepted short description';exception when check_violation then null;end;
 begin update campuscart.listings set description=repeat('word ',151) where id=current_setting('lt.item');raise exception 'Table accepted long description';exception when check_violation then null;end;
 update campuscart.listings set description=repeat('word ',150) where id=current_setting('lt.item');
end $$;
select set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claims','{}',true);
set local role anon;
select pg_temp.must(exists(select from storage.objects where name=current_setting('lt.path')),'published photo is readable');
select pg_temp.must(not has_table_privilege(current_user,'public.cc_pickup_notifications','select'),'notification table private to guests');
reset role;
set local role authenticated;
select pg_temp.person(2);
select set_config('lt.key',gen_random_uuid()::text,true);
select set_config('lt.receipt',public.cc_request_pickup(current_setting('lt.item'),1,current_setting('lt.key')::uuid,'At 2 pm please')::text,true);
select pg_temp.must(public.cc_request_pickup(current_setting('lt.item'),1,current_setting('lt.key')::uuid,'At 2 pm please')::text=current_setting('lt.receipt'),'replay returns same receipt');
select pg_temp.must((select count(*)=0 from public.cc_pickup_notifications),'buyer cannot read seller inbox');
select pg_temp.must(pg_temp.cannot_decline(current_setting('lt.receipt')::uuid,current_setting('lt.item')),'buyer cannot decline as seller');
select pg_temp.person(3);
select pg_temp.must(pg_temp.cannot_request(current_setting('lt.item'),1),'overlapping requests cannot reserve the same product');
select pg_temp.must((select count(*)=0 from public.cc_pickup_notifications),'uninvolved user cannot read pickup details');
select pg_temp.person(1);
select pg_temp.must((select count(*)=1 from public.cc_pickup_notifications where sale=current_setting('lt.receipt')::uuid and read_at is null and buyer_name='Photo test 2' and pickup='Near Block B parking' and request_note='At 2 pm please' and thread is not null),'one seller notification with context and chat');
select public.cc_read_pickups(array(select id from public.cc_pickup_notifications where sale=current_setting('lt.receipt')::uuid));
select pg_temp.must((select read_at is not null from public.cc_pickup_notifications where sale=current_setting('lt.receipt')::uuid),'bell marks as read');
select public.cc_decline_pickup(current_setting('lt.receipt')::uuid,current_setting('lt.item'));
select public.cc_decline_pickup(current_setting('lt.receipt')::uuid,current_setting('lt.item'));
select pg_temp.must((select status='Declined' from public.cc_pickup_notifications where sale=current_setting('lt.receipt')::uuid),'seller can decline safely on retry');
select pg_temp.must(public.cc_my_earnings()=0,'pickup actions do not create revenue');
select pg_temp.person(3);
select set_config('lt.next',public.cc_request_pickup(current_setting('lt.item'),3,gen_random_uuid(),'')::text,true);
select pg_temp.person(1);
select public.cc_act('accept',jsonb_build_object('id',current_setting('lt.item'),'order',current_setting('lt.next')));
select pg_temp.must((select status='Accepted' from public.cc_pickup_notifications where sale=current_setting('lt.next')::uuid),'accept syncs bell and receipt');
select public.cc_act('cancel',jsonb_build_object('id',current_setting('lt.item'),'order',current_setting('lt.next')));
select public.cc_act('delete',jsonb_build_object('id',current_setting('lt.item')));
select pg_temp.must(not exists(select from storage.objects where name=current_setting('lt.path')),'deleted product photo hidden');
select pg_temp.must(not has_function_privilege(current_user,'public.cc_stage_photo(uuid,text,uuid)','execute'),'browsers cannot approve uploaded bytes');
select pg_temp.must(not has_function_privilege(current_user,'public.cc_username_service(text,jsonb)','execute'),'username mapping private');
reset role;
select pg_temp.must((select state='discarded' from campuscart.listing_media where path=current_setting('lt.path')),'retired photo ready for Storage cleanup');
select 'Passed word count, photos, reservations, receipts, notifications, privacy and cleanup.' as result;
rollback;
