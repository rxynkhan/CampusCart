# CampusCart

Iqra University student marketplace. Built by Rayyan Khan, Umar Afaq and Muhammad Sami for ICT Theory, Fall 2026.

[Open the marketplace](https://rxynkhan.github.io/CampusCart/)

## Marketplace

Students can publish a listing with a photo, filter by campus, course or semester, save items and post wanted requests. Checkout reserves each listing for one buyer. Buyers and sellers can message in the pickup, confirm collection or cancel. Payment takes place at pickup. Buying guides are separate from student inventory.

Regular accounts use a CampusCart username and password on any device. Quick access lasts for the browser tab. The optional student-card preview is processed on the device. Only an explicitly assigned moderator can see the report queue or act on reports. The admin panel also lets an administrator publish, edit, deactivate and remove products. Staff roles are managed in the private database. Sellers manage their own listings from My listings.

## Implementation

GitHub Pages serves the root of main. HTML, CSS, photographs, fonts, SweetAlert2 and the Supabase client are hosted with the site. No build step is required. Older course links redirect to the marketplace.

Supabase Auth handles passwords and tokens. PostgreSQL manages ownership, private messages, report permissions and reservations. Browser roles have no direct table access. Public RPCs authenticate members and restrict each action. The Edge Function provisions new username-based accounts and limits registration attempts. The browser uses the project's public, publishable key.

The database schema, buying-guide catalogue and registration function are under [supabase](supabase/). To preview the frontend from a checkout, run `python -m http.server 4173` and open `http://localhost:4173` in a browser.
