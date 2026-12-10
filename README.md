# CampusCart

Iqra University student marketplace. Built by Rayyan Khan, Umar Afaq and Muhammad Sami for ICT Theory, Fall 2026.

[Open the marketplace](https://rxynkhan.github.io/CampusCart/) · [Open the HTML and CSS course edition](https://rxynkhan.github.io/CampusCart/course/index.html)

## Marketplace

Students can publish a listing with a photo, filter by campus, course or semester, save items and post wanted requests. Checkout reserves each listing for one buyer. Buyers and sellers can message in the pickup, confirm collection or cancel. Payment takes place at pickup. Buying guides are separate from student inventory.

Regular accounts use a CampusCart username and password on any device. Quick access lasts for the browser tab. The optional student-card preview is processed on the device. Only an explicitly assigned moderator can see the report queue or act on reports. The staff flag is stored in a private table in PostgreSQL.

## Implementation

GitHub Pages serves the root of main. HTML, CSS, photographs, fonts, SweetAlert2 and the Supabase client are hosted with the site. No build step is required. The course directory can be browsed with JavaScript turned off.

Supabase Auth handles passwords and tokens. PostgreSQL manages ownership, private messages, report permissions and reservations. Browser roles have no direct table access. Public RPCs authenticate members and restrict each action. The Edge Function provisions new username-based accounts and limits registration attempts. The browser uses the project's public, publishable key.

The database schema, buying-guide catalogue and registration function are under [supabase](supabase/). To preview the frontend from a checkout, run `python -m http.server 4173` and open `http://localhost:4173` in a browser.

## Photography and fonts

The cover uses a library photograph from [Unsplash](https://unsplash.com/photos/a-person-sitting-on-the-floor-in-a-library-dYsF-mEohDI). Unsplash also supplies the books, backpack and stationery photographs. Product photo IDs are 1497633762265-9d179a990aa6, 1553062407-98eeb64c6a62, 1532012197267-da84d127e765 and 1531346878377-a5be20888e57.

The [calculator photograph](https://commons.wikimedia.org/wiki/File:FX-77.JPG) is by Sergei Frolov, Soviet Calculators Collection, public domain. The [laboratory coat photograph](https://commons.wikimedia.org/wiki/File:Laboratory_Coat.jpg) is by Ronggy. Its resized, framed WebP uses the same [CC BY-SA 4.0 license](https://creativecommons.org/licenses/by-sa/4.0/).

Barlow Condensed and DM Sans are distributed with their OFL licenses in assets/type. The vendored libraries include their licenses in assets/vendor.
