# CampusCart

Iqra University’s student marketplace, built by Rayyan Khan and Umar Afaq for ICT Theory, Fall 2026.

[Open the marketplace](https://rxynkhan.github.io/CampusCart/)

## Using CampusCart

Open **Sell an item** to publish. Add a title, category, price in PKR, a 5–150 word description, a pickup point and one to four photos of the item. Choose a preset or enter custom meeting instructions. The first photo becomes the cover. Edit a listing from **My marketplace → My listings**.

Open a listing and choose **Request pickup**. You can include a short note or proposed time. The receipt shows the seller’s pickup point. The seller’s navigation bell shows new requests with **Accept**, **Decline** and **Message buyer**. A decline releases the item. The buyer can follow the outcome in **My marketplace → My pickup history**. Cart checkout uses the same reservation and notification system.

From **My marketplace → View my profile**, you can see your seller badge, public listings, products sold and private total earnings in PKR. Other visitors see your phone only if you have made it public. **Account settings** lets you edit your name, bio, phone, photo, password and recovery methods. Removing a photo restores your initials. Deactivation hides your profile and takes your available listings off the market. Log in and reactivate to return, then choose which listings to publish again. Deletion permanently removes the account, its listings, private earnings, picture and direct chats. Completed counterparties’ pickup receipts may retain the item, amount and collection record. Resolve open pickups before either action.

From **My marketplace → My listings**, choose **Mark as sold**. For a reserved pickup, accept the request first, then use **Mark as sold** under Incoming pickups. Choose the original price or enter the final agreed amount, including paisa. The database writes one sale per listing. Publishing, changing a price and reserving an item do not count as sales.

| Seller level | Completed sales |
| --- | ---: |
| Bronze | 0–4 |
| Silver | 5–14 |
| Gold | 15 or more |

Only completed sales determine the badge. Buyers can see an agreed price on their own pickup receipt. Only the seller can read their total earnings.

## Accounts and recovery

Choose **Create an account**, enter a display name (letters and spaces only, up to 60 characters), either a username (3 to 40 ASCII letters and numbers, with at least one of each) or an **Iqra University student ID** (format `IU00-0000-0000`), and password, and choose two recovery questions. Identifiers are unique and case-insensitive; display names may repeat. The student ID format is checked, not verified against university records. Older account identifiers remain valid for sign-in and recovery. Save the recovery code when it appears. To sign in again, enter your registered username or student ID and password. Students do not need an email address, phone number or verification code. Existing usernames, passwords and the assigned administrator keep their account IDs.

Passwords need at least eight characters with an uppercase letter, a lowercase letter, a number and a symbol. The password meter updates while you type.

Choose two different questions and private answers. Case and surrounding or repeated spaces are ignored. A newly generated recovery code has 25 random characters. Save the code when it appears. Settings can display a newly generated replacement, which invalidates the previous one. Only hashes are stored, so an earlier code cannot be redisplayed. Editing recovery settings requires the current password.

**Forgot password** accepts the username or student ID and either the code or both answers. The reset itself needs no mailbox, phone or logged-in session. Recovery with a code issues its single-use replacement. A successful reset ends existing marketplace sessions. Sign in again with the registered identifier and the new password. Security questions are easier to guess than a random code. Choose answers that other people could not find online.

## Source and installation

GitHub Pages serves the root of the main branch. The website has no build step. Its HTML pages, bundled Supabase client and SweetAlert2, styles, fonts and photos are in this repository.

| Part | Files |
| --- | --- |
| Marketplace pages and shared interactions | [app.js](app.js), [feedback.js](feedback.js), [assets/site.css](assets/site.css) |
| Profile, sales, settings, chat and recovery | [market.js](market.js), [profile.html](profile.html), [settings.html](settings.html), [messages.html](messages.html), [forgot.html](forgot.html) |
| Base tables, RLS, pickup logic and catalogue | [supabase/schema.sql](supabase/schema.sql), [supabase/catalogue.sql](supabase/catalogue.sql) |
| Sales ledger, owner-only totals, profiles, private contact, Storage bucket and policies, chat publication, recovery storage and account lifecycle | [supabase/marketplace.sql](supabase/marketplace.sql) |
| Username registration, recovery enrollment and live session checks | [supabase/verified-usernames.sql](supabase/verified-usernames.sql) (earlier migration), [supabase/username-access.sql](supabase/username-access.sql) |
| Listing form, photos, buyer requests and seller bell | [sell.html](sell.html), [listing.html](listing.html), [listing-editor.js](listing-editor.js), [pickups.js](pickups.js) |
| Description constraints, Storage bucket and policies, reservations, seller notification RLS and Realtime | [supabase/listings-and-pickups.sql](supabase/listings-and-pickups.sql) |
| Edge Functions | [username access](supabase/functions/campuscart-access/index.ts), [account and recovery](supabase/functions/campuscart-account/index.ts), [listing photos](supabase/functions/campuscart-product-photos/index.ts), [shared helpers](supabase/functions/_shared) |

1. In a new Supabase Free project, apply each SQL file in a single transaction, in order: `schema.sql`, `catalogue.sql`, `marketplace.sql`, `verified-usernames.sql`, `username-access.sql`, `listings-and-pickups.sql`, then `identifier-validation.sql`. Apply `identifier-validation.sql` to an existing installation to enforce the new identifier formats without changing historical accounts. On an existing installation, apply `account-name-validation.sql` to enforce the updated display-name rule for profile edits. Supabase provides the Auth and Storage schemas and the `supabase_realtime` publication.
2. Set the project URL and **publishable** key in [connection.js](connection.js). Set Edge secrets `CAMPUSCART_PUBLISHABLE_KEY` and `CAMPUSCART_SITE_ORIGIN` when using a different project or GitHub Pages origin. Supabase supplies the server-side service role automatically. An optional stable random `CAMPUSCART_RECOVERY_PEPPER` can separate the recovery pepper from the service credential. Set it before enrolling users and keep it stable.
3. From the repository root deploy the functions with `supabase functions deploy campuscart-access`, `supabase functions deploy campuscart-account`, and `supabase functions deploy campuscart-product-photos`. The configuration and relative imports are included. Registration and recovery accept logged-out users. Private actions validate the current Supabase session and member. Leave the Supabase password provider enabled. The registration service creates opaque internal Auth identifiers under the reserved `.invalid` domain. CampusCart does not accept a mailbox address or send account emails.
4. Under GitHub **Settings → Pages**, publish the root of `main`. For local development, use `python -m http.server 4173` and open `http://localhost:4173`.

## Database and security

The public seller projection returns a defined list of fields. RLS on `cc_contact_settings` and `cc_sales` allows the owner to read their own rows. The projection includes an opted-in phone and derives the badge without exposing a numeric earnings value. A sale locks the listing, checks its owner and revision, inserts one immutable ledger entry, and updates any accepted pickup in the same transaction.

Private chat uses Supabase Realtime Postgres Changes on `cc_messages` and `cc_conversations`. RLS permits only the buyer and seller to read. Write functions validate membership, sender and listing. A client-generated message ID makes retries safe. Opening the inbox fetches durable history, subscribing fetches any missed messages, and reconnecting catches up. Each earlier-messages page loads up to 40 rows.

The private product bucket, `campuscart-listings`, holds verified JPEGs of up to 512 KiB. The browser accepts JPEG, PNG and WebP files of up to 6 MiB and resizes them. The upload function decodes the pixels, strips metadata and writes a fresh JPEG using a unique server-generated path. Publication verifies that each object exists and belongs to that listing. Storage RLS makes attached photos readable with their listings. Pending uploads, removed photos and hidden listings are private. Replaced or deleted objects are retired and removed through Storage. Older unpublished uploads expire after 24 hours and are collected on subsequent writes.

The listing table checks 5–150 whitespace-separated words, the price, and preset or custom pickup instructions. A pickup locks the product, reserves it, snapshots the pickup point and note, creates or reuses the buyer–seller conversation and inserts exactly one seller notification per order line. The seller alone can read their notification rows through RLS. The bell fetches unread history and subscribes to Realtime inserts and updates. Reconnects and periodic refreshes catch up missed changes. Repeated requests with the same key return the original receipt.

The avatar bucket accepts JPEGs up to 256 KiB. The browser resizes selected photos before upload. Storage policies confine writes to the authenticated owner’s single avatar path and permit reads of active, published avatars. Recovery records stay in the private schema. Security answers use per-account salts, keyed hashing and PBKDF2-SHA-256. The Edge Function rate-limits both the account and the network, performs constant-time checks on the hashed proofs, claims the recovery version, then calls `auth.admin.updateUserById()`. A consumed code cannot win a second concurrent reset.

The database, Storage, Auth, Realtime and Edge Functions used here are available on the Free plan, subject to its quotas. [Supabase Free allowances](https://supabase.com/docs/guides/platform/billing-on-supabase)

## Verification

[Database checks](tests/marketplace.sql) exercise buyer, seller, third-party and anonymous access, exact sale amounts, badge thresholds, privacy, conversations, deactivation and deletion. They create transactional fixtures and roll them back. Run them on a test project.

[Listing and pickup checks](tests/listings-and-pickups.sql) exercise word limits, validated Storage ownership, pickup retries, seller-only notifications, unread status, declines, acceptance and cleanup.

[Edge recovery tests](tests/recovery.test.mjs) exercise the actual Edge handlers with Web Crypto and in-memory Auth and database adapters. Run with Node 24.

```sh
node --experimental-transform-types tests/recovery.test.mjs
```
