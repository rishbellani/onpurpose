# OnPurpose

Post once, show up everywhere. OnPurpose is a free website that copies your videos from one account to all your others.

- **Cross-posting** that runs by itself, to Instagram, TikTok, YouTube, Facebook, X, LinkedIn, Pinterest, Threads and Bluesky
- **New post**: send one video to every account at once, with a different caption for each if you like
- **The right shape**: wide videos become vertical for TikTok, Instagram and Pinterest
- **Clients**: a separate space for each one, with its own account limit and an invite link
- **Performance**: views, likes and comments for every post and client, kept for good
- **Link in bio** pages with 7-day Stories
- **Backups** to Google Drive or Dropbox

There are no plans and no limits on posts. Scheduled posting is planned for later.

Most platforms need a developer key before they switch on. Posting to them has only been tested with stand-ins, not real accounts.

## Run it

You need Node 22.13 or newer and ffmpeg (with libass), plus the Inter font for captions.

```bash
npm install
npm start
```

Open http://localhost:3000. For settings, copy `.env.example` to `.env`.

With Docker:

```bash
docker build -t onpurpose . && docker run -p 3000:3000 -v onpurpose:/data -e PUBLIC_URL=http://localhost:3000 onpurpose
```

It needs a server that stays on and a disk that is kept, because it watches your accounts and keeps the media files. Serverless hosts such as Vercel will not work. Run one copy only: the database is a single SQLite file. Back up `DATA_DIR`, including `secret.key`.

## Channels

| Works with details you paste in | Needs a developer app (see `.env.example`) |
| --- | --- |
| Podcast/RSS source, Bluesky | YouTube, Google Drive (`GOOGLE`), Facebook, Instagram (`META`), Threads, TikTok, LinkedIn, X, Pinterest, Dropbox, Zoom |

Register `PUBLIC_URL/oauth/<channel>` as the redirect address, for example `/oauth/youtube`, `/oauth/drive`, `/oauth/instagram`.

Google, Meta and TikTok review apps before they work for the public. Until then only test users can connect, and uploads from unreviewed YouTube and TikTok apps stay private. X charges for API use.

YouTube and TikTok do not let apps download videos, so as sources they list new videos and wait for you to add the original file.

## Phone apps

`mobile/` holds an Android and an iPhone app. Both open your OnPurpose server, so run that first. GitHub builds and tests them on every push; the iPhone file it makes is unsigned. Details are in [HANDOFF.md](HANDOFF.md).

The website can also be added to a phone's home screen from the browser.

## Laptop video editor

The laptop app for Mac and Windows is in [`desktop/`](desktop). It does everything on your own laptop: no server, no sign-in, no limits.

- Add a video or podcast, cut clips by dragging, or have it split where people pause
- Captions from a pasted script or an SRT/VTT file, in three styles
- One file in the right shape for each platform, made in one go
- As many brands as you like, each with a logo, colours and its own folder
- Post straight to Bluesky, Mastodon, Telegram and Discord. For the others it opens the site and shows you the file
- Link pages you can save and host anywhere

**It needs** Windows 10 (64-bit) or macOS 13, or newer. For macOS 10.15 to 12, use `OnPurpose-older-mac` from [this page](https://github.com/rishbellani/onpurpose/actions/workflows/older-mac.yml) instead. Only use that one if the normal app will not open, because the Electron version inside no longer gets security updates.

**Install it:** open the latest run under [Laptop apps](https://github.com/rishbellani/onpurpose/actions/workflows/laptop.yml) (you need to be signed in to GitHub) and download the file for your laptop from **Artifacts**: `OnPurpose-windows`, `OnPurpose-mac-apple-silicon` (M1 or newer) or `OnPurpose-mac-intel`. If only `OnPurpose-mac-apple-silicon-untested` is there, it was built but not yet tried on an Apple chip Mac. The app is not signed with a paid certificate, so the first time you open it:

- **Windows:** choose **More info**, then **Run anyway**.
- **Mac:** try to open it once, then go to **System Settings > Privacy & Security** and choose **Open Anyway**.

**Run it from the code** (Node 22.13 or newer):

```bash
cd desktop && npm install && npx install-electron && npm start
```

## Tests

```bash
npm test
```

This runs the real server and ffmpeg against stand-in platforms. `node test/browser.mjs` uses the website in a real browser.

## License

[MIT](LICENSE). The bundled fonts in `public/fonts` are under the SIL Open Font License; see `public/fonts/LICENSES.txt`.
