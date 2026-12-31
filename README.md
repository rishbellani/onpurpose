# OnPurpose

Free content repurposing. Connect a source, choose channels, and OnPurpose reshapes each recording and posts it by hand, right away or on a weekly plan. There are no plans, quotas or locked features.

OnPurpose is an independent project with its own code, design and text. It is not connected to any other repurposing product or to the platforms it posts to.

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
