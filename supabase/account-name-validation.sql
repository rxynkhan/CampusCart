-- Enforce display-name validation for existing installations, including direct profile RPC calls.
create or replace function campuscart.save_profile(p_name text,p_bio text,p_phone text,p_public boolean) returns void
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
notify pgrst,'reload schema';
