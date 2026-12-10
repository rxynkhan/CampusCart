# CampusCart

Iqra University’s student marketplace, built by Rayyan Khan, Umar Afaq and Muhammad Sami for ICT Theory, Fall 2026.

[Open the marketplace](https://rxynkhan.github.io/CampusCart/)

## Using CampusCart

Open a student listing to see the seller’s profile or **Message seller**. The Messages page keeps each conversation with its listing. Pickup requests, reservations and saved items are available in My marketplace.

From **My marketplace → View my profile**, you can see your seller badge, public listings, products sold and private total earnings in PKR. Other visitors see your phone only if you have made it public. **Account settings** lets you edit your name, bio, phone, photo, password and recovery methods. Removing a photo restores your initials. Deactivation hides your profile and takes your available listings off the market. Log in and reactivate to return, then choose which listings to publish again. Deletion permanently removes the account, its listings, private earnings, picture and direct chats. Completed counterparties’ pickup receipts may retain the item, amount and collection record. Resolve open pickups before either action.

From **My marketplace → My listings**, choose **Mark as sold**. For a reserved pickup, accept the request first, then use **Mark as sold** under Incoming pickups. Choose the original price or enter the final agreed amount, including paisa. The database writes one sale per listing. Publishing, changing a price and reserving an item do not count as sales.

| Seller level | Completed sales | Total final prices |
| --- | ---: | ---: |
| Bronze | Starting level | Starting level |
| Silver | At least 5 | At least Rs 10,000 |
| Gold | At least 15 | At least Rs 50,000 |

Both thresholds must be reached. Buyers can see an agreed price on their own pickup receipt. Only the seller can read their earnings.

## Accounts and recovery

New accounts use a username, a real email, a password and Supabase email verification. New sessions prove the password and email code. Accounts created before the email rollout can still sign in with their original username and password. Existing users can enroll their recovery methods in Settings. Guest browsing is public. Administrator access stays with the previously assigned account.

Passwords need at least eight characters with an uppercase letter, a lowercase letter, a number and a symbol. The password meter updates while you type.

Choose two different questions and private answers. Case and surrounding or repeated spaces are ignored. A newly generated recovery code has 25 random characters. Save the code when it appears. Settings can display a newly generated replacement, which invalidates the previous one. Only hashes are stored, so an earlier code cannot be redisplayed. Editing recovery settings requires the current password.

**Forgot password** accepts the username and either the code or both answers. The reset itself needs no mailbox, phone or logged-in session. Recovery with a code issues its single-use replacement. A successful reset ends existing marketplace sessions. Normal sign-in requirements still apply afterward. Security questions are easier to guess than a random code. Choose answers that other people could not find online.

## Source and installation

GitHub Pages serves the root of the main branch. The website has no build step. Its HTML pages, bundled Supabase client and SweetAlert2, styles, fonts and photos are in this repository.

| Part | Files |
| --- | --- |
| Marketplace pages and shared interactions | [app.js](app.js), [feedback.js](feedback.js), [assets/site.css](assets/site.css) |
| Profile, sales, settings, chat and recovery | [market.js](market.js), [profile.html](profile.html), [settings.html](settings.html), [messages.html](messages.html), [forgot.html](forgot.html) |
| Base tables, RLS, pickup logic and catalogue | [supabase/schema.sql](supabase/schema.sql), [supabase/catalogue.sql](supabase/catalogue.sql) |
| Sales ledger, owner-only totals, profiles, private contact, Storage bucket and policies, chat publication, recovery storage and account lifecycle | [supabase/marketplace.sql](supabase/marketplace.sql) |
| Verified username and session policies | [supabase/verified-usernames.sql](supabase/verified-usernames.sql) |
| Edge Functions and server-side verification | [campuscart-access](supabase/functions/campuscart-access/index.ts), [campuscart-account](supabase/functions/campuscart-account/index.ts), [shared account code](supabase/functions/_shared/account.ts) |
| Auth email templates and settings | [supabase/config.toml](supabase/config.toml), [confirmation email](supabase/templates/confirm.html), [login email](supabase/templates/login.html) |

1. In a new Supabase Free project, run the four SQL files once, in this order. Start with `schema.sql`, then `catalogue.sql`, `marketplace.sql` and `verified-usernames.sql`. Run each file as one transaction. Supabase provides the Auth and Storage schemas, browser roles and `supabase_realtime` publication. The scripts create the private `campuscart-avatars` bucket and publish the two chat tables.
2. Set the project URL and **publishable** key in [connection.js](connection.js). Configure Edge secrets `CAMPUSCART_PUBLISHABLE_KEY` and `CAMPUSCART_SITE_ORIGIN` if deploying to another project or origin. Supabase supplies the server-side service role. An optional stable random `CAMPUSCART_RECOVERY_PEPPER` separates the recovery pepper from the service credential. Set it before enrolling users and keep it stable. Changing an effective pepper requires users to enroll new proofs.
3. Deploy `campuscart-access` and `campuscart-account` with the Supabase CLI from the repository root. The shared TypeScript module is imported automatically. The functions check authorization inside their handlers. The password-recovery endpoint must accept a caller who is signed out. Never put a service role, an SMTP credential or the recovery pepper into GitHub Pages.
4. In Authentication, enable email, email confirmation and email/password sign-in. Set the GitHub Pages URL as the Site URL, set Email OTP length to **6**, and set the expiry to **600 seconds**. Connect an authorized SMTP sender for delivery to students and apply the supplied templates to **Confirm signup** and **Magic link**. Each sends Supabase’s built-in token. Supabase’s default sender is limited to approved team addresses. The TOML and email files describe these settings; publishing static files does not change a hosted project’s mail settings.
5. In GitHub **Settings → Pages**, publish the root of `main`. For local preview, run `python -m http.server 4173` and open `http://localhost:4173`. The two development origins on that port are supported by the functions.

## Database and security

The public seller projection returns a defined list of fields. RLS on `cc_contact_settings` and `cc_sales` allows the owner to read their own rows. The projection includes an opted-in phone and derives the badge without exposing a numeric earnings value. A sale locks the listing, checks its owner and revision, inserts one immutable ledger entry, and updates any accepted pickup in the same transaction.

Private chat uses Supabase Realtime Postgres Changes on `cc_messages` and `cc_conversations`. RLS permits only the buyer and seller to read. Write functions validate membership, sender and listing. A client-generated message ID makes retries safe. Opening the inbox fetches durable history, subscribing fetches any missed messages, and reconnecting catches up. Each earlier-messages page loads up to 40 rows.

The avatar bucket accepts JPEGs up to 256 KiB. The browser resizes selected photos before upload. Storage policies confine writes to the authenticated owner’s single avatar path and permit reads of active, published avatars. Recovery records stay in the private schema. Security answers use per-account salts, keyed hashing and PBKDF2-SHA-256. The Edge Function rate-limits both the account and the network, performs constant-time checks on the hashed proofs, claims the recovery version, then calls `auth.admin.updateUserById()`. A consumed code cannot win a second concurrent reset.

The database, Storage, Auth, Realtime and Edge Functions used here are available on the Free plan, subject to its quotas. [Supabase Free allowances](https://supabase.com/docs/guides/platform/billing-on-supabase) · [Auth email delivery](https://supabase.com/docs/guides/auth/auth-smtp)

## Verification

[Database checks](tests/marketplace.sql) exercise buyer, seller, third-party and anonymous access, exact sale amounts, badge thresholds, privacy, conversations, deactivation and deletion. They create transactional fixtures and roll them back. Run them on a test project.

[Edge recovery tests](tests/recovery.test.mjs) exercise the actual Edge handlers with Web Crypto and in-memory Auth and database adapters. Run with Node 24.

```sh
node --experimental-transform-types tests/recovery.test.mjs
```
