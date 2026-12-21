# XSS Analysis Results: Surn

## Executive Summary
- Date: 2026-12-21
- Sink contexts analyzed: 9 (repeated, equivalent call sites grouped).
- Vulnerable: 0
- Likely Vulnerable: 0
- Not Vulnerable after hardening: 9
- Needs Manual Review: 0 in the enumerated XSS contexts.
- OIDC discovery URL validation was tightened during this assessment. No browser script execution was demonstrated from the original redirect behavior; it is recorded as hardening, not a proven XSS exploit.
- This source review and regression testing do not guarantee freedom from unknown browser, dependency or application defects. Generated bundles and duplicate files were excluded.

## Findings

### [NOT VULNERABLE] Sink 1 — Inline head script
- **File**: `web/app/layout.tsx:22`, `web/lib/head-script.ts:7–17`, `web/lib/appearance-script.ts:1–29`, `web/lib/languages.ts:1–23`.
- **Endpoint / function / component**: RootLayout / HEAD_SCRIPT / applyAppearance.
- **Reason**: The raw script output is assembled from authored function source and static imported language keys/fallback. Browser-controlled values are read when that already-parsed script executes; they are not interpolated into JavaScript source. Theme uses strict equality, language uses membership in static language codes, appearance values use finite allowlists and fixed CSS values. No DOM HTML parser or eval receives these runtime values.
- **Taint trace**: localStorage theme → equality → classList.toggle; localStorage language/navigator languages → static membership → root.lang; appearance JSON → finite enum matching → dataset/fixed style values. HEAD_SCRIPT compile-time interpolation only receives authored applyAppearance.toString(), static JSON.stringify(languageCodes), static FALLBACK.
- **Impact / remediation**: No XSS identified; retain the static-only script assembly boundary. Future dynamic server data must not be interpolated into script source without script-context serialization.
- **Dynamic Test**: Optional local regression: set stored theme/language/appearance values to strings containing HTML delimiters and event-handler-like text; execute the normal appearance/head initialization in jsdom and assert only allowlisted theme/language/dataset values and no added HTML/script nodes. This tests output handling without executing attacker code.

### [NOT VULNERABLE] Sink 2 — Release Markdown links and content
- **File**: `web/components/release-notes.tsx:3–20,24–72`; `internal/server/release_details.go:67–115`.
- **Endpoint / function / component**: ReleaseNotes / inline / safeLink.
- **XSS type examined**: Stored/external-content XSS.
- **Reason**: The renderer creates React elements; all heading, code, paragraph, link-label and list text is JSX content and therefore escaped. Raw HTML is never parsed or assigned. Link destinations pass through the platform URL parser followed by an explicit HTTP/HTTPS protocol allowlist; non-web schemes return undefined. Relative links resolve under a fixed GitHub HTTPS base. Links use noopener/noreferrer. The Markdown regex is a tokenizer, not a claimed HTML sanitizer; safety comes from React escaping and the URL protocol gate.
- **Taint trace**: fixed-repository GitHub JSON body → ReleaseDetails body → ReleaseNotes → text/inline tokenization → escaped React child nodes; link target → new URL(raw, fixed HTTPS base) → HTTP(S) check → href.
- **Impact / remediation**: No XSS identified. Preserve the absence of raw HTML rendering and the URL parser/allowlist; do not replace the React renderer with raw innerHTML.
- **Dynamic Test**: Existing `web/components/release-details.test.tsx` regression verifies script-like markup stays inert, non-HTTP URL schemes do not become links, valid HTTPS links remain, and code is displayed as text. Further useful variants: mixed-case schemes, embedded control characters and data URLs.

### [NOT VULNERABLE] Sink 3 — App, domain, catalog and release external links
- **File**: `web/components/app.tsx:109`, `app-table.tsx:83`, `domain.tsx:120–127`, `resource-chooser.tsx:349,361,414,426`, `release-details.tsx:59`; origins: `internal/server/deploy.go:24–65`, `internal/deployer/deployer.go:862–890`, `internal/docker/caddy.go:41–51`, `internal/server/domain.go:18–54`, `internal/project/validate.go:148–160,364–378`, `internal/server/catalog.go:9–15`, `internal/catalog/catalog.go:76–90`, `internal/server/release_details.go:67–115`.
- **Endpoint / function / component**: App/AppTable/Domain/ResourceChooser/ReleaseDetails link rendering.
- **XSS type examined**: Stored URL-scheme injection.
- **Reason**: App/domain destinations are constructed server-side with an explicit HTTP or HTTPS prefix. Hostnames pass strict DNS-label validation; path suffixes must start with /, ? or # and reject controls, whitespace and backslashes. Suffixes cannot replace the constructed scheme. Catalog docs/website URLs originate in the authored static template catalog; the HTTP handler supplies catalog.List rather than arbitrary stored template records. Release URL is constructed under a fixed GitHub HTTPS host with an escaped validated tag, rather than trusting GitHub html_url. React escapes attribute and visible label text.
- **Taint trace**: authenticated domain JSON → ValidDomain/path checks → SQLite → Caddy.URL fixed scheme + host (+ configured numeric port) → app.links/app.url → href. Static catalog templates → catalog.List → JSON → catalog link href. Release tag response → version comparison/validation → fixed HTTPS GitHub prefix + PathEscape(tag) → JSON url → href.
- **Impact / remediation**: No XSS identified. External application sites are separate trust origins; compromise of an application is not execution in the management-panel origin. Maintain the server-side URL construction and validation boundary.
- **Dynamic Test**: Existing domain/project validation tests exercise invalid hostnames and input handling. Useful local regression: reject URL-scheme-like domain values and control/backslash-containing suffixes; assert returned application URLs always start with HTTP(S), and catalog links remain HTTP(S).

### [NOT VULNERABLE] 4. Computed internal/assistant navigation links
- **File**: `web/components/assistant.tsx:166`, `web/lib/assistant.ts:30-177`, `web/components/nav-link.tsx:24`, `web/components/account-menu.tsx:64`, `web/components/breadcrumb.tsx:33-102`, `web/lib/api.ts:160-164`, `web/lib/releases.ts:5`, `web/components/update-notice.tsx:25,41`, `web/components/update-settings.tsx:103`, `web/app/login/page.tsx:167`, `internal/server/oauth.go:53-86`.
- **Endpoint / function / component**: Assistant, navigation components, route builders and login provider links.
- **Reason**: Assistant replies and their destinations come from the authored `topics` array. `answerQuestion` uses user input only to select a topic; it does not copy input into a URL or invoke a remote model. Account and main/settings navigation destinations are authored constants. Breadcrumb/project/environment/app URLs have fixed same-origin path prefixes and interpolate database numeric IDs; the app section slug comes from authored app-section configuration. Update URLs always start with `/settings/update/`, so even malformed IDs cannot select an executable URL scheme. Public login provider names come from the server's authored provider-spec list and receive a fixed `/auth/` prefix. React handles attribute escaping. No attacker-controlled raw HTML or executable URL scheme reaches these sinks in the reviewed flows.
- **Taint trace**: User question → normalized keyword matching → fixed topic reply → fixed internal href; database IDs → fixed internal route builders → Link; release metadata ID → fixed releasePath prefix → anchor. User-visible names remain JSX text.
- **Validation evidence**: Existing assistant and shell tests exercise navigation selection; no new dynamic test was run by this batch. This is source-flow verification, not a guarantee about future additions to these link producers.

### [NOT VULNERABLE] 5. Dynamic image rendering and uploaded-image responses
- **File**: `web/components/avatar.tsx:12`, `web/components/project-settings.tsx:70,134`, `web/components/project-cards.tsx:25`, `web/components/project-table.tsx:29`, `web/components/team.tsx:109,165`, `web/components/language.tsx:12-25`, `web/lib/api.ts:163-164`, `internal/server/auth.go:34-40`, `internal/server/avatar.go:53-78,106-124`, `internal/server/project.go:238-265`, `internal/server/team.go:148-173`.
- **Endpoint / function / component**: Administrator avatar, project icons, team avatar, static language flag icons.
- **Reason**: Avatar image addresses are constructed server-side as `/api/avatar?v=<generated digest>`. Project and team image sources are same-origin API paths with encoded cache-busting tokens; flag names are selected from an authored language-to-flag map. All three upload families share `readCleanedPhoto`: it accepts only JPEG, limits bytes and dimensions, decodes the image, then re-encodes pixels with `jpeg.Encode`. Original metadata, appended HTML and uploaded scripts are not stored. Read endpoints return explicit `image/jpeg` behind authentication and global `X-Content-Type-Options: nosniff`. These are not arbitrary HTML/SVG upload-and-serve paths.
- **Taint trace**: Authenticated uploaded bytes → JPEG format/size validation → decode → fresh JPEG encoding → database bytes → explicit JPEG response → same-origin img src. Authored language choice → fixed flag filename → Image src.
- **Validation evidence**: Existing avatar tests cover input validation and cleaning. Source verification included the project/team upload calls into the shared cleaner. This batch did not execute browser tests.

### [NOT VULNERABLE] 6. Exported HTML response writes
- **File**: `internal/server/static.go:12-80`, `internal/panel/panel.go:10-21`.
- **Endpoint / function / component**: `static`, `serveFile`, `notFound`, embedded panel filesystem.
- **Reason**: Request paths select existing files in the read-only filesystem embedded at build time. `path.Clean` normalizes the selector; `fs.Stat`/`fs.ReadFile` remain confined to that filesystem. The release detail alias selects one fixed exported page. Neither query parameters nor path text are concatenated into response HTML. The error page is fixed `404.html` or a literal fallback. No upload path writes to the embedded filesystem. Thus the direct HTML writes emit trusted build output, not reflected request values or stored user content. Global CSP provides additional defense but is not the basis for this classification.
- **Taint trace**: Request URL path → cleaned filename selector → existence check against embedded export → fixed build-time bytes → response. Unknown selector → fixed 404 bytes.
- **Validation evidence**: `internal/server/static_test.go` contains normal/missing/static-cache/release-alias routing and security-header tests. No additional dynamic test was run by this batch.

Batch totals: 3 grouped sinks reviewed; 0 Vulnerable, 0 Likely Vulnerable, 3 Not Vulnerable, 0 Needs Manual Review. No application code changed.

### [NOT VULNERABLE] 7. Notification HTML templates escape stored and administrator-controlled text
- **File**: `internal/notify/email.go:6,21-81,102-149`; `internal/notify/email_test.go:10-51`.
- **Endpoint / function / component**: `emailContent`, `TransactionalTestEmail`, `alternative`.
- **Reason**: The package imports `html/template`, not `text/template`. Stored delivery details and administrator-provided instance/provider/from strings are passed as ordinary string struct fields to precompiled, constant HTML templates. There are no `template.HTML`, `template.JS`, or `template.URL` bypasses. Both body and attribute output therefore receive context-aware escaping. Panel links go through `validPanelJoin`, which requires HTTP(S), a hostname and no userinfo. Error fallbacks explicitly use `template.HTMLEscapeString`. The MIME HTML writer receives the resulting escaped template output, not raw stored details.
- **Taint trace**: Delivery detail / configured display strings → plain-string template data → `html/template.Execute` → MIME HTML part. Settings/environment panel URL → `validPanelJoin` HTTP(S) validation → plain-string template URL attribute.
- **Existing regression evidence**: `TestEmailCard` asserts that a literal script-like delivery detail is escaped; `TestTransactionalTestEmail` asserts sender-address angle brackets are escaped. These tests were inspected, not independently executed by this batch.

### [NOT VULNERABLE] 8. Terminal stream uses xterm text rendering and restricted default hyperlink behavior
- **File**: `web/components/terminal.tsx:74-103`; installed dependency source `web/node_modules/@xterm/xterm/src/browser/renderer/dom/DomRendererRowFactory.ts:172,217-219,461,474`; `src/browser/OscLinkProvider.ts:72-80,111-130`; `src/common/services/OptionsService.ts:31,44`.
- **Endpoint / function / component**: `TerminalSession.connect` / WebSocket message handler.
- **Reason**: Untrusted host/container bytes reach `term.write` in xterm 6.0.0, with only the Fit addon installed. Application code installs no HTML renderer, title-to-HTML listener, unsafe link handler, custom OSC handler or non-HTTP protocol allowance. The installed DOM renderer assigns character data through `textContent` on created spans. Default OSC hyperlink handling parses a URL and accepts only HTTP(S); activation additionally asks for navigation confirmation and clears `opener` on the opened window. This is not a direct HTML or JavaScript interpolation sink.
- **Taint trace**: Host/container PTY bytes → authenticated WebSocket ArrayBuffer → `Uint8Array` → xterm parser and character buffer → DOM renderer `textContent`. OSC link bytes → URL parser and HTTP(S) restriction → explicit user activation/navigation.
- **Limit**: This source/configuration review is not a proof against unknown defects in the third-party terminal parser or browser. Keeping the established dependency patched remains necessary.

### [NOT VULNERABLE] 9. Browser/server redirects validate or constrain destination schemes
- **File**: `internal/server/oauth.go:131-153,374-402`; `internal/server/auth_settings.go:183-202`; `internal/server/security_review_test.go:29`; other reviewed redirects: `web/components/feedback.tsx:66`, `web/components/integrations-github.tsx:125`, `internal/server/integrations_github.go:138,143,363`.
- **Endpoint / function / component**: `/auth/oidc`, `resolveOAuthEndpoints`, `oauthStart`, `validOAuthEndpoint`; feedback and GitHub navigation.
- **Reason**: In the current reviewed code, every OIDC-discovered authorization, token and userinfo endpoint passes `validOAuthEndpoint` before acceptance. It requires a successfully parsed absolute HTTP(S) URL, nonempty host and hostname, no userinfo and no fragment. `oauthStart` independently applies the same validation before emitting the authorization redirect. Arbitrary script/data/file/relative destinations are therefore rejected before use.
- **Taint trace**: Configured provider discovery JSON → each endpoint independently checked by `validOAuthEndpoint` → accepted endpoint configuration → authorization endpoint checked again in `oauthStart` → encoded query parameters → Location response.
- **Remediation history**: The initial review found a hardening gap: discovery originally checked only nonempty endpoint values and the redirect used `url.Parse` without explicit scheme validation. No browser XSS was demonstrated. The parent agent added the shared validator and both enforcement points; this batch independently reread those changes and confirmed the original concern is addressed. This is a corrected endpoint-validation gap, not a previously proven XSS.
- **Regression evidence**: Inspected `TestOIDCRejectsUnsafeDiscoveredEndpointSchemes`, which varies all three discovery endpoint fields across javascript/data/file/relative/userinfo URL cases. Parent reports targeted server tests passed; this batch did not rerun tests.
- **Other redirect results**: Feedback navigation prefixes a fixed `mailto:help@surn.dev` and URL-encodes subject/body values. The GitHub-connect browser destination is a constant internal path. GitHub authorization links use a fixed HTTPS authority and encoded parameters; manifest slugs are escaped into a fixed GitHub path; callback error redirects use fixed internal paths and escaped or enumerated error values. Those reviewed branches do not expose an arbitrary JavaScript destination.
