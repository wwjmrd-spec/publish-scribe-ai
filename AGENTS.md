# Project Architecture Rules

- Keep auth context identity in authState.ts, outside the provider/hook module, so live-refresh updates cannot disconnect mounted providers from consumers.

- Route the email-registration form through signup-guard (Siteverify + disposable-domain check + standard unconfirmed Auth signup); keep managed OAuth/login/recovery unchanged and explicitly treat direct Auth API bypass/IP limits as pending because Cloud enforcement capabilities are unverified.
- Keep signup security events service-written and admin-readable, logging only bounded event/provider/domain codes; never log credentials, tokens, full emails or client-supplied IPs.

- Keep publication and article-linked DOI selections independent in Cart, and stop checkbox clicks propagating to the clickable article row, because bubbling toggled publication twice and DOI-only selections must reach checkout.

- Paginate the Submit for Author profile query with stable name/id ordering before local filtering, because a single Data API response omits authors beyond its row cap.
- Load both admin Total Authors views through adminAuthorProfiles with stable created_at/id pagination, because response caps must not truncate totals or time-filtered counts.

- Build WWJMRD `authors`/`references` arrays only via publish-to-wwjmrd/wwjmrdPayload.ts (co-authors ordered by co_authors.sort_order, references from saved formatted_content) and send them as JSON strings inside the existing form-urlencoded request, because the PHP API reads form fields and batch-inserted co-authors share created_at.

- Store acceptance letters as immutable server-generated PDFs with owner/admin read access and server-validated admin generation; downloads reuse get-document-url to prevent public document access.
- Publish to WWJMRD with the journal-hosted PDF from a confirmed upload; only after an upload failure and explicit admin confirmation may publish-to-wwjmrd use a signed Cloud PDF link (allowCloudPdf), never silently.
- Confirm journal PDF uploads from published_pdf_uploaded_at when the browser loses the reply, because large uploads can finish server-side after the client connection drops.
- Delete co-authors only via DeleteCoAuthorButton (saved-row confirmation, owner/admin RLS).
- Queue DOI-fee acceptance emails on the persisted free-status transition and claim each event server-side before sending so manual and automatic acceptance share retry-safe delivery.
- Build article status filters from ARTICLE_STATUS_LABELS.

- Preserve semantic inline scientific markup (`sub`, `sup`, and equation spans) throughout formatting, pagination, preview, and export because flattening paragraph text corrupts manuscripts.
- Re-format requests explicitly bypass the completed-format idempotency guard, while automatic formatting remains idempotent to prevent duplicate jobs.
- Record manual DOI payments via the admin-validated atomic database function, preserving article status.
- Derive author DOI visibility with getAuthorDoiState so assigned numbers do not bypass payment and publication requirements.
- Persist formatted manuscript writes through saveFormattedArticle with a dedicated deadline and saved-row confirmation because large HTML updates can exceed short dashboard request timeouts.
- Link pre-paid Fast Track payments (including the optional DOI item) to the new article through claim_fast_track_payment, because the payment is made before the article row exists and authors cannot set doi_paid themselves.
- Preflight journal FTP uploads (Cloudflare-proxied host, TCP reachability) before connecting, because proxied or unreachable hosts otherwise hang until the browser drops the request.
- Send PBSZ 0 / PROT P manually after FTPS login and take the upload folder and its public URL base from config, because basic-ftp skips PROT P on Deno TLS sockets (data channel then fails) and the FTP user's root differs per hosting account.
- Number every formatted PDF/Word export and the journal upload from the article's saved page_number range (startPageFromRange), because the approved final version's page numbers must never change after approval.
- Store the main author's name and affiliation as printed on the article in articles.author_name/author_affiliation and use them (with co_authors) on certificates, letters and formatted output, because the submitting account can be a different person from the article's authors.
- Re-capitalize article titles only through supabase/functions/_shared/academicTitle.ts (shared by browser and edge functions; output may differ from input only in letter case/whitespace) and keep the submitted title in articles.original_title, because titles must stay restorable and AI may identify terms but never respell them.
- Replace manuscript files only through the replace-manuscript function and replace_article_manuscript (sets app.manuscript_replace so resubmission triggers skip the review restart), because an editorial file swap must keep status/reviews while author resubmissions still restart the flow; author access is a one-time, admin-granted allow_manuscript_replace flag protected by trigger.
- Parse manuscript tables only through supabase/functions/_shared/tableGrid.ts (keeps rowspan/colspan and empty boxes, pads to a rectangle) and split tables in pagination only at page ends by whole rowspan groups, because dropping spans shifts cell content and per-fragment re-splitting broke tables into many pieces.
- Show editor page numbers/breaks and derive the saved page range's end from measureFormattedPageStarts (the same pagination as Preview A4/PDF), never from fixed 297mm editor steps, because the editor's continuous layout differs from the printed pages.
- Send author emails (on the article and to WWJMRD) only when articles.include_author_emails is on, and compute the WWJMRD order as the article's position among articles published in the same publication month (computeMonthlyOrder), so the printed article and API stay consistent.
- Decide 2-page free eligibility only via qualifiesForTwoPageFree / public.is_two_page_free_enabled() (setting must be exactly 'true') in UI, edge functions and the auto_publish_queue_on_status trigger, and count DOCX pages only via supabase/functions/_shared/docxPageCount.ts, because the trigger previously ignored the admin switch and stale Word page metadata made long articles look free.
- Keep small Word EMF/WMF equation pictures (charts over ~40mm tall stay figure blocks, isLargeMetafile) inline as [[WWEQ:IMG_n]] tokens in format-article and convert them to PNG in the browser via metafileImages/emfToSvg (own EMF text renderer), because browsers cannot show metafiles and generic EMF libraries skip text records; strip manuscript-repeated title/authors/affiliations/abstract (incl. bold-paragraph headings) from the body so they print only on page one.
- Convert native Word OMML equations via supabase/functions/_shared/omml.ts ([[WWMATH:n]] tokens swapped into document.xml before mammoth, expanded to styled HTML at the end); preserve all post-reference sections in source order because mammoth drops OMML and reference cuts dropped appendix equations.
- Paginate notification audience sources and store one unique-address delivery per broadcast; claim one bounded worker batch atomically and never auto-retry ambiguous sends, because response caps truncate audiences and lost replies risk duplicate mail.
- Theme app emails through shared glassEmail with solid client fallbacks; only provider-confirmed delivery events may label an email bounced or delivered.
- Preserve source body/reference order via manuscriptContent; remove only proven front-matter matches, never heading ranges. Fill page-one blank space only via takeCoverFlow when the cover has data-cover-flow, so approved page numbers stay fixed.
- Login offers: author_login_offer setting, admin-only writes, once per login.
- Pro plan article pricing: only _shared/planBenefits.ts; zero totals via claim-plan-article.
- Deadline rules: only _shared/deadlineRules.ts; never delete articles.
- Publish to WWJMRD only via WwjmrdPublishDialog.
- Sub admins: admin role + sub_admin_permissions row (_shared/adminTabs.ts keys), managed only via manage-sub-admin; admin edge functions call subAdminGuard and new admin tables get sub_admin_can_write policies.
