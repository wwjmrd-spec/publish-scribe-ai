# Roadmap

- [x] Preserve source content through formatting and pagination; 92 library tests pass. Local rendering of ART-2026-0568 retains all source characters, 23 native equations and 35 embedded images; formatter deployed, saved article not overwritten (Re-format required).
- [x] Add admin image/button offers and author login popup; admin upload/preview/save/read-back and temporary-author desktop/mobile close/button flows verified. Author reads/writes checked; test content removed and offer remains disabled. Activation simulated only in the local browser; no app publication.

- [x] Fix only Total Authors truncation in admin views; both admin views show 1,326 profiles, two pagination tests pass, time filters retained.
- [x] Deliver next-phase security feasibility report without production deployment or auth changes; 25 tests pass, admin session verified; quality-dashboard author regression explicitly unverified.
- [ ] Next-phase live security certification blocked on supported native signup/recovery interception, external Turnstile rotation and authorized test flows.

- [x] Partial Release 1 implemented: guarded signup, 100-provider maintained-source seed, private events, 22 passing automated checks, live missing/invalid CAPTCHA denial and report; existing author session works.
- [ ] Production verification pending: rotate pasted private Turnstile secret and confirm authorized-host challenge/signup/email confirmation; real credential/recovery/resend/admin-submission checks need authorized test flows.
- [ ] Full-release controls pending: trusted-IP registration limits and direct auth/recovery/resend enforcement require managed platform capabilities not documented here.

- [x] Fix cart publication/DOI totals and selection; regression tests confirm $39 combined and $10 DOI-only checkout payload without charging a live payment.

- [x] Fix "Failed to send a request": FTP host was Cloudflare-proxied (now direct server IP), Deno FTPS compatibility patched, certificate name configured; errors now explain the fix.
- [ ] Journal PDF FTP upload working; blocked on the hosting FTP account: server answers "530 User cannot log in, home directory inaccessible" (fix FTP user/home folder in GoDaddy control panel).
- [x] Fast Track total includes DOI fee (ticked by default, can be unticked) with polite no-DOI notice; DOI fee linked to the new article after payment.
- [x] Polite "published without a DOI" note in the author's DOI fee box.

- [x] Add one-click admin acceptance letter generation and admin/author PDF downloads; deployed letter and download functions.
- [x] Stop publication after failed PDF transfers; add admin validation, secure FTP, existing website-folder discovery, transfer verification and actionable errors.
- [x] Verify PDF generation, long-title pagination and upload failure handling with four passing tests; preview builds successfully.
- [ ] Verify live acceptance letter creation/download and diagnose the actual FTP response; blocked by article-service requests timing out even with a 90-second deadline.

- [x] Allow admins and authors to delete co-authors; verified owner/admin deletion permissions and a real temporary co-author add/delete flow.
- [x] Queue personalized mandatory DOI-fee requests on new free-article acceptance (India Rs 500; other countries USD 10), with delivery retries and author email preferences respected.
- [x] Include every article status in admin filters and search articles by author email and status.
- [x] Search authors by referral code.
- [x] Verify signed-in controls, database trigger/permissions, and ten DOI/email tests; no acceptance status changed or real fee-request email sent during testing.

- [x] Fix formatted article save timeouts; four tests pass and a simulated 14-second save succeeds in the browser without modifying the manuscript.

- [x] Allow admins and authors to add co-authors while editing article details.
- [x] Use and display separate first-name and last-name fields for co-authors.
- [x] Guarantee generated review-report scores are never below 70%.
- [x] Start article formatting automatically after payment succeeds.
- [x] Verify database rules, affected screens, and automation paths.

- [x] Preserve equations, subscripts, and superscripts during article formatting.
- [x] Add equation, subscript, and superscript controls for admin and author editing.
- [x] Add a full-screen editing mode with all existing controls.
- [x] Verify editing, pagination, preview, and PDF/Word export behavior.
- [x] Make Re-format rebuild completed formatted articles while keeping automatic formatting idempotent.
- [x] Add manual DOI payments and assignment without changing publication status.
- [x] Rename Get DOI and gate author DOI visibility on payment and publication.
- [x] Verify DOI visibility with five tests and the manual payment form in the browser; no real payment recorded.

- [x] Editor page numbers and range follow the PDF / Preview A4 pagination.
- [x] "Add author emails" option (article + WWJMRD publish); main author email field.
- [x] WWJMRD order = position within the publication month; republishing an already-published article updates it.

- [x] Fix notification audience pagination and automatic refresh; verified 1,383 authors plus 305 unique additional co-author emails.
- [x] Add durable broadcast progress, filtered recipient results and provider-confirmed Resend delivery/bounce reporting; single-admin test accepted and confirmed delivered. Other providers remain unconfirmed.
- [x] Add banner upload, email preview/test and shared glass-inspired email theme; desktop/mobile verified, ten tests pass; no author mass mailing or app publication.

- [x] Inactive-article warning (older than 2 months; reject after 2 days without response, record kept), admin switch off by default.
- [x] Pro plan replaced: Rs 250/$5 per month, 4 free short articles (up to 4 pages, DOI only), every 4th longer article free, unlimited review reports and co-author certificates; plan page updated.
- [x] Galley proof daily reminders, author deadline extension, automatic approval at the deadline.
- [x] Publish to WWJMRD: page-number check with carry-forward from the last published article of the month.
- [x] Publish popup pre-filled with publication details and abstract-page link.

- [x] Sub admins: create in admin panel, per-tab access and view-only option; database rules tested in a cancelled transaction, pages checked with a simulated sub admin. No real sub admin created yet.
- [x] Payment Activity: sub admins see Paid / Not paid only; main admin sees both.
