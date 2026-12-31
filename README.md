# OnPurpose

Free content repurposing. Connect a source, choose channels, and OnPurpose reshapes each recording and posts it by hand, right away or on a weekly plan. There are no plans, quotas or locked features.

OnPurpose is an independent project with its own code, design and text. It is not connected to any other repurposing product or to the platforms it posts to.

## Laptop app (start here)

The laptop app for Mac and Windows is in [`desktop/`](desktop). It does everything on your own laptop: no server, no sign-in, no limits.

- Add a video or podcast, cut clips by dragging, or have it split where people pause
- Captions from a pasted script or an SRT/VTT file, in three styles
- One file in the right shape for each platform, made in one go
- As many brands as you like, each with a logo, colours and its own folder
- Post straight to Bluesky, Mastodon, Telegram and Discord. For the others it opens the site and shows you the file
- Link pages you can save and host anywhere

Scheduled posting is planned for a later version.

**It needs** Windows 10 (64-bit) or macOS 13, or newer. For macOS 10.15 to 12, use `OnPurpose-older-mac` from [this page](https://github.com/rishbellani/onpurpose/actions/workflows/older-mac.yml) instead. Only use that one if the normal app will not open, because the Electron version inside no longer gets security updates.

**Install it:** open the latest run under [Laptop apps](https://github.com/rishbellani/onpurpose/actions/workflows/laptop.yml) (you need to be signed in to GitHub) and download the file for your laptop from **Artifacts**: `OnPurpose-windows`, `OnPurpose-mac-apple-silicon` (M1 or newer) or `OnPurpose-mac-intel`. If only `OnPurpose-mac-apple-silicon-untested` is there, it was built but not yet tried on an Apple chip Mac. The app is not signed with a paid certificate, so the first time you open it:

- **Windows:** choose **More info**, then **Run anyway**.
- **Mac:** try to open it once, then go to **System Settings > Privacy & Security** and choose **Open Anyway**.

**Run it from the code** (Node 22.13 or newer):

```bash
cd desktop && npm install && npx install-electron && npm start
```

The rest of this page is about the server version.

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

It needs a server that stays on and a disk that is kept, because the scheduler and the media files live there. Serverless hosts such as Vercel will not work. Run one copy only: the database is a single SQLite file. Back up `DATA_DIR`, including `secret.key`.

## Channels

| Works with details you paste in | Needs a developer app (see `.env.example`) |
| --- | --- |
| Podcast/RSS source, Bluesky, Mastodon, Telegram, Discord, hosted podcast feed, webhooks | YouTube, Google Drive (`GOOGLE`), Facebook, Instagram (`META`), Threads, TikTok, LinkedIn, X, Pinterest, Dropbox, Zoom |

Register `PUBLIC_URL/oauth/<channel>` as the redirect address, for example `/oauth/youtube`, `/oauth/drive`, `/oauth/instagram`.

Google, Meta and TikTok review apps before they work for the public. Until then only test users can connect, and uploads from unreviewed YouTube and TikTok apps stay private. X charges for API use.

YouTube and TikTok do not let apps download videos, so as sources they list new videos and wait for you to add the original file.

## Phone apps

`mobile/` holds an Android and an iPhone app. Both open your OnPurpose server, so run that first. GitHub builds and tests them on every push; the iPhone file it makes is unsigned. Details are in [HANDOFF.md](HANDOFF.md).

The website can also be added to a phone's home screen from the browser.

## Tests

```bash
npm test
```

They run the real server and ffmpeg against stand-in channels on this machine.

## License

[MIT](LICENSE). The bundled fonts in `public/fonts` are under the SIL Open Font License; see `public/fonts/LICENSES.txt`.
