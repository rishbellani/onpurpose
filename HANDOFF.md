# Handoff

For whoever, person or agent, picks this up next.

## The request

The owner asked for a free content repurposing app named OnPurpose (onpurpose.io), covering what paid tools in this field offer, with nothing locked, and this document in the repo. Code, name, logo, layout and wording are original. Keep it that way: do not copy another product's text, images or design.

## Current direction: a simple cross-posting website

On 31 December 2026, after trying the laptop editor, Rish asked for a simple cross-poster instead. **The website (the server version) is the product now.** Rules from Rish:

- Include what repurpose.io's Agency plan includes, free. **Do not add anything else without asking Rish first.**
- A similar kind of simple layout is fine. Keep our own name, logo, wording, pictures and code.
- Instagram, TikTok, YouTube, Facebook and X come first.
- Scheduled posting is for a later version. The code exists (`mode: 'schedule'`) but the website does not show it.
- Do not spend money, send email or publish releases without asking Rish.

| Agency plan feature | Where it is |
| --- | --- |
| Unlimited posts | Nothing is counted |
| Custom account limits per client | `workspaces.cap`, checked in `saveConnection`. Set under Clients |
| Performance across all clients, all-time history | `GET /api/results`, Performance page |
| Link in bio per client, with Stories | Link in bio page, `src/bio.js` |
| Automated backups | A workflow whose destinations are Drive or Dropbox |
| Every platform | Missing: Snapchat, Amazon, Twitch, SoundCloud |
| Support calls | Not software |

`public/app.js` was rewritten for this. In the code a client is a "workspace" and cross-posting is a "workflow". Resizing is `posts.fit` plus a platform's `shape` (see `reshape` in `src/engine.js`).

**Still in the server code but not shown on the website:** clips, caption editing, templates, audiograms, approval and client review links, weekly slots, viewer roles, Mastodon, Telegram, Discord, webhooks and the hosted podcast feed. The old screens are in git at commit `d906c3c`.

`node test/browser.mjs <folder>` uses the whole website in a browser with stand-in platforms and saves screenshots.

**What Rish has to decide next:** where to host it (needs a server that stays on and keeps its disk; a rough guess is $7 to $25 a month) and making the developer apps. Meta, TikTok and Google review apps before the public can use them, and X may charge.

## Earlier: the laptop editor (`desktop/`)

Finished, and Rish did not like it. It is kept, not being worked on.

These were the decisions for the laptop editor, before the switch to the website:

- Everything runs on the person's laptop: no server, no sign-in, no running costs.
- Every feature is free with no limits: recordings, videos, brands, accounts, link pages.
- **Scheduled posting is for a later version.** Do not add it now.
- Later ideas, not started: a browser version, and optional sync through each person's own Google Drive.
- Do not spend money, send email or publish releases without asking Rish.

| File in `desktop/` | Job | State |
| --- | --- | --- |
| `engine.js` | Copies the shared video engine from `../src` into `engine/` (not committed) | Done |
| `work.js` | Library, clips, captions, brands, making videos, direct posting, results, link pages | Done, `npm test` passes |
| `places.js` | Platforms and the shape each wants | Done |
| `main.js`, `preload.cjs` | Electron window, file access, menus. The page can only use `desk.call(name, ...)` | Done |
| `ui/` | The editor window: `index.html`, `app.js`, `app.css` | Done |
| `test/window.cjs` | Uses the real app like a person would, and saves screenshots. `node test/window.cjs <folder>`; set `APP` to test a packaged app | Done |
| `package.json` `build`, `.github/workflows/laptop.yml` | Mac and Windows installers, each tested after packaging | Windows and Intel Mac pass. Apple chip Mac is built, but had not been run on a real one by 31 December 2026: GitHub had none free |

Never `await app.whenReady()` at the top level of `main.js`: Electron waits for that file to finish, so the app hangs with no window.

The page loads from `desk://app/`; recordings are read as `desk://media/<source|proxy|thumb|logo>/<id>`. `calls` in `main.js` lists every action the page can use. `ui/phrases.js` is copied by `engine.js` so the preview splits captions exactly as the finished video does.

Lessons from the Mac builds:

- GitHub cancels a Mac job after about 15 minutes if no Mac is free. That is not a failure: use `gh run rerun <id> --failed`.
- `older-mac.yml` builds the same app on Electron 32 for macOS 10.15 to 12. The normal app needs macOS 13. Rish's own Mac is older than 13. Keep the code working on Electron 32.
- `apple-chip-test.yml` tests an already built Apple chip installer without rebuilding it. Start it from the Actions page with the number of a finished Laptop apps run.
- The `ffprobe-static` package ships an Intel program labelled as Apple chip. Use `@ffprobe-installer/ffprobe`. `test/mac-arch.js` checks this on every Mac build.
- One early Intel Mac run found an empty preview a second after opening a video. It has not come back since the test waits longer, so it was probably a slow start, but the cause was never proven.

Not tested yet: posting with real accounts, and the app on anyone's own laptop.

Direct posting covers Bluesky, Mastodon, Telegram and Discord, which need no company key. For the rest, the app opens the platform and shows the finished file. Unsigned installers show a warning on first open; removing it needs paid certificates (Apple is $99 a year).

## Status of the server version

Built and tested: accounts, workspaces, roles, invites, client review links, upload library, watched sources, filters, clips, pause detection, captions (upload, edit, burn in, transcribe through a Whisper server), templates, audiograms, manual/instant/weekly publishing, stagger, bulk scheduling, approval, calendar, history, retries, hosted podcast feed, link pages with stories, post results, public site.

`npm test` covers these with real ffmpeg renders and stand-in servers for RSS, Mastodon, webhooks and Whisper.

**Not tested against the live service:** every channel in `src/platforms/oauth.js`, plus Bluesky, Telegram and Discord. They were written from knowledge of each API and need one real account each. Expect small fixes.

## Map

| File | Job |
| --- | --- |
| `src/server.js` | HTTP, static files, OAuth return, podcast feed, media links |
| `src/api.js` | Every JSON route, with its minimum role |
| `src/engine.js` | Sync, planning, download, render, publish, retry |
| `src/schedule.js` | Weekly slots across time zones |
| `src/media.js`, `src/captions.js` | ffmpeg, clips, subtitles, transcription |
| `src/platforms/` | `open.js` (paste details), `oauth.js` (developer apps), `index.js` (registry, tokens) |
| `src/pages.js` | Public pages |
| `src/bio.js` | Link pages at `/@name`, stories, visit counts |
| `src/results.js` | Views, likes and comments per post, per day |
| `public/app.js` | The app. `review.js` is the client page |

To add a channel, export an object with `id`, `name`, `roles`, `media`, `auth` and `list` and/or `publish`, then add it to `src/platforms/index.js`. Forms and pages pick it up.

## Phone apps

The owner wants people to install OnPurpose on iPhone and Android by sideloading through Publik, not through the app stores.

Both apps are thin shells in `mobile/` that open the OnPurpose server. **They do nothing without a server online.** They ask for its address on first launch, unless one is built in (`onpurposeServer` in `gradle.properties`, `ONPURPOSE_SERVER` in `project.yml`, or the `server` box when running the workflow by hand).

- **Platform sign-ins:** Google and others refuse sign-ins inside an app window, so they open in the phone's browser. `/oauth/<channel>` then hands the answer back through `onpurpose://oauth/...`, and the app opens the same address with its own session. All the usual checks still run.
- **Android:** `cd mobile/android && ./gradlew assembleRelease`, with `ONPURPOSE_KEYSTORE` and `ONPURPOSE_KEY_PASSWORD` set. The signing key is not in this repo; the owner keeps it. Phones refuse an update signed with a different key.
- **iPhone:** `.github/workflows/iphone.yml` builds an *unsigned* IPA on a Mac runner. iPhones only run signed apps, so it must be signed with an Apple ID or developer account before it installs. How Publik handles this has not been checked.
- That workflow and `android.yml` open the apps on emulated phones and saves screenshots. Neither has been tried on a real phone.

## Rules worth keeping

- Never post twice. A post interrupted while sending is marked failed, not retried.
- `safe()` in `src/net.js` is for any address a user typed. It blocks private networks. `raw()` is only for fixed platform hosts.
- Every query on workspace data includes `ws`.
- Non-GET API calls need the `x-onpurpose: 1` header (cross-site protection).
- Tokens are encrypted with `APP_SECRET` or `data/secret.key`.

## Known gaps

| Feature | State |
| --- | --- |
| Drive and Dropbox backup, Zoom source, Threads, LinkedIn, X, Pinterest | Written, not tested live |
| YouTube and TikTok as sources | New videos are detected and the user adds the file, because their APIs do not offer downloads |
| Results | Views on YouTube, TikTok and Facebook. Likes and comments only on Instagram, Bluesky and Mastodon |
| Photo carousels and slideshows | Missing |
| Stories between platforms | Posting to Instagram Stories only |
| Snapchat, Amazon, Twitch, SoundCloud, Lens | Missing. Snapchat and Amazon need partner approval |
| Password reset, email verification | Missing |

## Next

1. Register developer apps and test each channel with a real account. Google, Meta and TikTok each review apps before the public can use them.
2. Put it online first: everything else needs it, the phone apps included. It needs a host with a persistent disk, and `PUBLIC_URL` set to its address. Render was suggested; its free plan sleeps and keeps no files, so it will not do. Nobody has confirmed the domain is owned. Then build that address into the phone apps.
3. Add password reset and email verification. Both need an email service.
4. Add carousels: an item holds one file today, so this needs an item-to-files table and changes to each `publish`.
5. Before opening sign-up to the public, add a storage limit per account, since video fills disks quickly, and have someone review `/privacy` and `/terms`.
6. Build the Docker image once. The file is written but has not been built.
