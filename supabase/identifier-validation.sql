-- Existing account identifiers remain unchanged. PostgreSQL enforces the format for all new registrations.
-- Both username and student ID use the same canonical lower-case primary key.
alter table campuscart.usernames
 add constraint cc_identifier_format check (((handle ~ '^[a-z0-9]{3,40}$' and handle ~ '[a-z]' and handle ~ '[0-9]') or handle ~ '^iu[0-9]{2}-[0-9]{4}-[0-9]{4}$')) not valid;
alter table campuscart.signup_tickets
 add constraint cc_signup_identifier_format check (((handle ~ '^[a-z0-9]{3,40}$' and handle ~ '[a-z]' and handle ~ '[0-9]') or handle ~ '^iu[0-9]{2}-[0-9]{4}-[0-9]{4}$')) not valid;
-- Do not validate historic rows because some older accounts use letters-only usernames.
notify pgrst,'reload schema';
