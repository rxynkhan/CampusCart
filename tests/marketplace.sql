-- Transactional integration checks. Run on a test project after both schema updates.
-- These users and sessions have no passwords or tokens and are rolled back with the listings.
begin;
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'Check failed: %',label; end if; end $$;
create function pg_temp.denied(op text,p jsonb) returns boolean language plpgsql as $$
begin perform public.cc_act(op,p);return false;exception when others then return true;end $$;
create function pg_temp.use_member(n int) returns void language plpgsql as $$
declare ident text:='01010000-cc00-4100-8100-'||lpad(n::text,12,'0');
begin
 perform set_config('request.jwt.claim.sub',ident,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ident,'session_id',ident,'role','authenticated')::text,true);
end $$;
create function pg_temp.product(n int) returns jsonb language plpgsql security definer set search_path='' as $$
declare person uuid:=auth.uid(); item text:=gen_random_uuid()::text; path text;
begin
 if person::text is distinct from '01010000-cc00-4100-8100-000000000001' then raise exception 'Test fixture account required'; end if;
 path:=campuscart.stage_photo(person,item,gen_random_uuid())->>'path';
 insert into storage.objects(bucket_id,name,metadata) values('campuscart-listings',path,'{"mimetype":"image/jpeg","size":1200}');
 perform pg_temp.assert_true(campuscart.photo_ready(person,path),'fixture photo ready');
 return jsonb_build_object('new_id',item,'photos',jsonb_build_array(path),'name','Integration check '||n,'description','Temporary product for the database test','category','Books','condition','Good','campus','M9','course','General','semester',1,'pickup','Library entrance','price',case when n=1 then 4000 else 1 end,'status','Available');
end $$;
insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data)
 select ('01010000-cc00-4100-8100-'||lpad(n::text,12,'0'))::uuid,'cc-transaction-'||n||'@example.invalid',
 jsonb_build_object('display_name','Transaction test '||n),'{}'::jsonb from generate_series(1,3) n;
insert into auth.sessions(id,user_id) select id,id from auth.users where id::text like '01010000-cc00-4100-8100-00000000000_';
insert into campuscart.usernames select 'qa-'||right(id::text,12),id from auth.sessions where id::text like '01010000-cc00-4100-8100-00000000000_';
set local role authenticated;
select pg_temp.use_member(1);
select public.cc_save_profile('Seller QA','Text visible on the profile','03001234567',false);
select pg_temp.assert_true(public.cc_my_earnings()=0,'starting earnings');
select set_config('cc_test.item',public.cc_act('sell',pg_temp.product(1))->>'id',true);
select pg_temp.assert_true(pg_temp.denied('sell',pg_temp.product(2)||'{"status":"Sold"}'),'cannot publish a sold item directly');
select pg_temp.use_member(2);
select pg_temp.assert_true((select count(*)=0 from public.cc_contact_settings),'private phone hidden from a buyer');
select pg_temp.assert_true(not (public.cc_profile('01010000-cc00-4100-8100-000000000001')?'phone'),'profile omits private phone');
select set_config('cc_test.thread',public.cc_start_chat(current_setting('cc_test.item'))::text,true);
select set_config('cc_test.nonce',gen_random_uuid()::text,true);
select public.cc_send_message(current_setting('cc_test.thread')::uuid,current_setting('cc_test.nonce')::uuid,'Is it available?');
select public.cc_send_message(current_setting('cc_test.thread')::uuid,current_setting('cc_test.nonce')::uuid,'Is it available?');
select pg_temp.assert_true((select count(*)=1 from public.cc_messages where thread=current_setting('cc_test.thread')::uuid),'retry sends one message');
select public.cc_act('add',jsonb_build_object('id',current_setting('cc_test.item')));
select set_config('cc_test.pickup',public.cc_act('checkout',jsonb_build_object('buyer','Buyer','method','Cash at pickup','nonce',gen_random_uuid(),
 'review',jsonb_build_object(current_setting('cc_test.item'),jsonb_build_array(1,4000))))->>'id',true);
select pg_temp.assert_true(pg_temp.denied('sold',jsonb_build_object('id',current_setting('cc_test.item'),'revision',2,'method','original')),'buyer cannot record sale');
select pg_temp.use_member(3);
select pg_temp.assert_true((select count(*)=0 from public.cc_messages where thread=current_setting('cc_test.thread')::uuid),'nonparticipant cannot read chat');
select pg_temp.assert_true(not has_function_privilege(current_user,'public.cc_recovery_service(text,jsonb)','EXECUTE'),'recovery RPC restricted');
select pg_temp.use_member(1);
select pg_temp.assert_true((select count(*)=1 from public.cc_messages where thread=current_setting('cc_test.thread')::uuid),'seller can read conversation');
select pg_temp.assert_true(public.cc_my_earnings()=0,'booking does not create a sale');
select public.cc_act('accept',jsonb_build_object('id',current_setting('cc_test.item'),'order',current_setting('cc_test.pickup')));
select pg_temp.assert_true(public.cc_my_earnings()=0,'accepted pickup does not create a sale');
select public.cc_act('sold',jsonb_build_object('id',current_setting('cc_test.item'),'revision',2,'method','bargained','amount','3123.45'));
select pg_temp.assert_true(public.cc_my_earnings()=3123.45,'exact agreed price');
select pg_temp.assert_true(pg_temp.denied('sold',jsonb_build_object('id',current_setting('cc_test.item'),'revision',2,'method','original')),'duplicate mark prevented');
select pg_temp.assert_true(pg_temp.denied('sell',pg_temp.product(1)||jsonb_build_object('id',current_setting('cc_test.item'),'revision',3)),'sold item cannot reopen');
select public.cc_save_profile('Seller QA','Text visible on the profile','03001234567',true);
do $$ declare n int;item text; badge text;begin
 for n in 2..15 loop
  item:=public.cc_act('sell',pg_temp.product(n))->>'id';
  perform public.cc_act('sold',jsonb_build_object('id',item,'revision',1,'method','original'));
  if n in (4,5,14,15) then
    badge:=public.cc_profile(auth.uid())->>'level';
    perform pg_temp.assert_true(badge=case when n<5 then 'Bronze' when n<15 then 'Silver' else 'Gold' end,'badge at sale '||n);
  end if;
 end loop;
end $$;
select pg_temp.assert_true(public.cc_my_earnings()=3137.45,'original and negotiated prices total');
select pg_temp.use_member(2);
select pg_temp.assert_true((select count(*)=0 from public.cc_sales),'other users cannot fetch sale amounts');
select pg_temp.assert_true((public.cc_state()->'orders'->0->'lines'->0->>'price')::numeric=3123.45,'buyer sees agreed pickup price');
reset role;
select set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claims','{}',true);
set local role anon;
select pg_temp.assert_true(public.cc_profile('01010000-cc00-4100-8100-000000000001')->>'phone'='03001234567','public phone opt-in');
select pg_temp.assert_true(not (public.cc_profile('01010000-cc00-4100-8100-000000000001')?'earnings'),'no earnings field in public profile');
select pg_temp.assert_true(not has_table_privilege(current_user,'public.cc_sales','SELECT'),'anonymous has no earnings permissions');
reset role;
select campuscart.account_status('01010000-cc00-4100-8100-000000000001','inactive');
select pg_temp.assert_true(public.cc_profile('01010000-cc00-4100-8100-000000000001') is null,'deactivated profile hidden');
select campuscart.account_status('01010000-cc00-4100-8100-000000000001','active');
select pg_temp.assert_true(public.cc_profile('01010000-cc00-4100-8100-000000000001') is not null,'owner can reactivate');
delete from auth.users where id='01010000-cc00-4100-8100-000000000001';
select pg_temp.assert_true(not exists(select from public.cc_messages where thread=current_setting('cc_test.thread')::uuid),'account deletion clears direct chat');
select pg_temp.assert_true(not exists(select from public.cc_sales where seller='01010000-cc00-4100-8100-000000000001'),'account deletion clears earnings');
select 'Passed seller, buyer, third-party, public, sale accounting, recovery permissions, chat, deactivation and deletion checks.' result;
rollback;
