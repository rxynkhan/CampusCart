-- Existing accounts keep their original sign-in. Only pre-existing member IDs may use that path.
create table campuscart.legacy_identities(member uuid primary key references campuscart.members on delete cascade);
insert into campuscart.legacy_identities select m.id from campuscart.members m join auth.users u on u.id=m.id
 where u.email like '%@accounts.campuscart.invalid';
create table campuscart.usernames (
 handle text primary key check(handle ~ '^[a-z0-9][a-z0-9_.-]{2,39}$'),
 member uuid not null unique references campuscart.members on delete cascade
);
create table campuscart.verified_sessions (
 session_id uuid primary key references auth.sessions(id) on delete cascade,
 member uuid not null references campuscart.members on delete cascade
);
create index cc_verified_member_idx on campuscart.verified_sessions(member);
alter table campuscart.legacy_identities enable row level security;
alter table campuscart.usernames enable row level security;
alter table campuscart.verified_sessions enable row level security;
revoke all on campuscart.legacy_identities,campuscart.usernames,campuscart.verified_sessions from public,anon,authenticated,service_role;

create or replace function campuscart.session_member() returns uuid language sql stable security definer set search_path='' as $$
 select s.user_id from auth.sessions s where s.user_id=(select auth.uid()) and s.id=nullif(auth.jwt()->>'session_id','')::uuid
 and (exists(select from campuscart.legacy_identities a where a.member=s.user_id) or
      exists(select from campuscart.verified_sessions v where v.session_id=s.id and v.member=s.user_id))
$$;

-- The Edge Function validates this exact JWT with Auth before supplying its session ID.
create function campuscart.verify_account(command text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare person uuid:=(p->>'member')::uuid; sid uuid:=(p->>'session')::uuid; handle_in text:=p->>'handle';
 legacy_alias text:=p->>'alias'; proof jsonb:=p->'proof'; r campuscart.recovery;
begin
 if command='lookup' then
   if person is null then
     select n.member into person from campuscart.usernames n where n.handle=handle_in;
     if person is null then select u.id into person from auth.users u join campuscart.legacy_identities l on l.member=u.id where u.email=legacy_alias; end if;
   end if;
   select * into r from campuscart.recovery where member=person;
   if found then return to_jsonb(r)-'lease'-'lease_until'; end if;
   return null;
 end if;
 perform 1 from campuscart.members where id=person for update;
 if not found or not exists(select from auth.users u join auth.sessions s on s.user_id=u.id
   where u.id=person and s.id=sid and u.email_confirmed_at is not null and u.email not like '%@accounts.campuscart.invalid')
 then raise exception 'Verify your email to continue.'; end if;
 if command='enroll' then
   if exists(select from campuscart.usernames n where n.member=person or n.handle=handle_in)
     or exists(select from auth.users u join campuscart.legacy_identities l on l.member=u.id where u.email=legacy_alias)
     then raise exception 'That username or email is already registered.'; end if;
   insert into campuscart.usernames values(handle_in,person);
   insert into campuscart.recovery(member,salt,code_hash,q1,a1,q2,a2) values
   (person,proof->>'salt',proof->>'code_hash',proof->>'q1',proof->>'a1',proof->>'q2',proof->>'a2');
   update campuscart.members set name=trim(p->>'name') where id=person;
 elsif command='login' then
   if not exists(select from campuscart.usernames n where n.member=person and n.handle=handle_in) then raise exception 'The account details did not match.'; end if;
 else raise exception 'Invalid account operation.'; end if;
 insert into campuscart.verified_sessions values(sid,person) on conflict do nothing;
 return 'true';
end $$;
create function public.cc_verified_service(command text,p jsonb) returns jsonb language sql security invoker set search_path=''
 as $$ select campuscart.verify_account(command,p) $$;
revoke all on function campuscart.verify_account(text,jsonb),public.cc_verified_service(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function campuscart.verify_account(text,jsonb),public.cc_verified_service(text,jsonb) to service_role;
notify pgrst,'reload schema';
-- Non-exposed security tables are intentionally accessible only to guarded server functions.
do $$ declare t text; begin
 foreach t in array array['recovery','recovery_limits','usernames','verified_sessions','legacy_identities'] loop
 execute format('create policy cc_no_client_access on campuscart.%I as restrictive for all to anon,authenticated using(false) with check(false)',t);
 end loop;
end $$;
