-- Username-based Auth. Browser roles cannot see the mapping or pending recovery proofs.
create table campuscart.signup_tickets (
  handle text primary key check(handle ~ '^[a-z0-9][a-z0-9_.-]{2,39}$'),
  ticket uuid not null unique, destination text not null unique, proof jsonb not null,
  expires_at timestamptz not null default now()+interval '3 minutes'
);
alter table campuscart.signup_tickets enable row level security;
create policy cc_no_signup_ticket_access on campuscart.signup_tickets as restrictive for all to anon,authenticated using(false) with check(false);
revoke all on campuscart.signup_tickets from public,anon,authenticated,service_role;

create function campuscart.username_service(command text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare h text:=p->>'handle'; address text; person uuid; r campuscart.recovery;
begin
 if command='cancel' then
   delete from campuscart.signup_tickets where handle=h and ticket=(p->>'ticket')::uuid;
   return 'true';
 end if;
 if p?'member' then person:=(p->>'member')::uuid;
 else
   select u.id,u.email into person,address from campuscart.usernames n join auth.users u on u.id=n.member where n.handle=h;
   if not found then
     select u.id,u.email into person,address from campuscart.legacy_identities l join auth.users u on u.id=l.member where u.email=p->>'legacy_alias';
   end if;
 end if;
 if command='destination' then return to_jsonb(address); end if;
 if command='proof' then
   select * into r from campuscart.recovery where member=person;
   if not found then return null; end if;
   return to_jsonb(r)-'lease'-'lease_until';
 end if;
 if command<>'reserve' then raise exception 'Unknown account operation.'; end if;
 if person is not null then return 'false'; end if;
 delete from campuscart.signup_tickets where expires_at<now();
 insert into campuscart.signup_tickets(handle,ticket,destination,proof)
 values(h,(p->>'ticket')::uuid,p->>'destination',p->'proof') on conflict(handle) do nothing;
 return to_jsonb(found);
end $$;
create function public.cc_username_service(command text,p jsonb) returns jsonb language sql security invoker set search_path=''
as $$ select campuscart.username_service(command,p) $$;

-- Auth, the member, username and hashed recovery methods are committed together.
-- The nonce is server-issued. No privilege is taken from user metadata.
create function campuscart.bind_username() returns trigger language plpgsql security definer set search_path='' as $$
declare t campuscart.signup_tickets;
begin
 if new.email like 'username.%@accounts.campuscart.invalid' then
   delete from campuscart.signup_tickets where destination=new.email and ticket::text=new.raw_user_meta_data->>'campuscart_ticket'
     and expires_at>=now() returning * into t;
   if not found then raise exception 'Open CampusCart registration to create an account.'; end if;
   insert into campuscart.usernames(handle,member) values(t.handle,new.id);
   insert into campuscart.recovery(member,salt,code_hash,q1,a1,q2,a2)
    values(new.id,t.proof->>'salt',t.proof->>'code_hash',t.proof->>'q1',t.proof->>'a1',t.proof->>'q2',t.proof->>'a2');
 end if;
 return new;
end $$;
create trigger campuscart_username_registered after insert on auth.users for each row execute function campuscart.bind_username();
create or replace function campuscart.session_member() returns uuid language sql stable security definer set search_path='' as $$
 select s.user_id from auth.sessions s where s.user_id=(select auth.uid()) and s.id=nullif(auth.jwt()->>'session_id','')::uuid
 and (exists(select from campuscart.legacy_identities l where l.member=s.user_id) or
      exists(select from campuscart.usernames n where n.member=s.user_id))
$$;
revoke all on function campuscart.username_service(text,jsonb),public.cc_username_service(text,jsonb),campuscart.bind_username()
 from public,anon,authenticated,service_role;
grant execute on function campuscart.username_service(text,jsonb),public.cc_username_service(text,jsonb) to service_role;
-- Retire the earlier enrollment endpoint. Existing identities and recovery rows keep their IDs.
revoke execute on function public.cc_verified_service(text,jsonb),campuscart.verify_account(text,jsonb) from service_role;
notify pgrst,'reload schema';
