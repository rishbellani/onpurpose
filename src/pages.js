import { platforms } from './platforms/index.js';
import { xml } from './util.js';

const names = (role) => Object.values(platforms).filter((p) => p.roles.includes(role));
const LINES = ['#ff5a36', '#1f5eff', '#12924a', '#e0a100', '#b0379b', '#0c8f9c'];

// The mark of the site: one line in, several lines out.
function routeMap(from, to) {
  const H = 64 + to.length * 58, mid = H / 2, rows = to.map((t, i) => ({ t, y: 58 + i * 58, c: LINES[i % LINES.length] }));
  return `<svg class="map" viewBox="0 0 640 ${H}" role="img" aria-label="One recording from ${xml(from)} goes to ${xml(to.join(', '))}">
${rows.map(({ y, c }, i) => { const x = 330 - Math.abs(i - (rows.length - 1) / 2) * 34, r = Math.min(26, Math.abs(y - mid) / 2), s = Math.sign(y - mid); return `<path d="M150 ${mid}H${x - r}${s ? `Q${x} ${mid} ${x} ${mid + s * r}V${y - s * r}Q${x} ${y} ${x + r} ${y}` : ''}H420" stroke="${c}"/>`; }).join('')}
<circle class="stop big" cx="150" cy="${mid}" r="17"/><text x="150" y="${mid - 34}" text-anchor="middle" class="from">${xml(from)}</text>
${rows.map(({ t, y, c }) => `<circle class="stop" cx="420" cy="${y}" r="9" stroke="${c}"/><text x="444" y="${y + 6}">${xml(t)}</text>`).join('')}</svg>`;
}
const cta = (label = 'Start for free') => `<a class="btn" href="/app#/signup">${label}</a>`;
const nav = [['/features', 'Features'], ['/channels', 'Channels'], ['/how-it-works', 'How it works'], ['/free', 'Why it’s free'], ['/help', 'Help']];
const uses = [['/for/creators', 'Video creators'], ['/for/podcasters', 'Podcasters'], ['/for/livestreamers', 'Live streamers'], ['/for/agencies', 'Agencies']];

const layout = (path, title, about, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${xml(title)}</title><meta name="description" content="${xml(about)}"><meta property="og:title" content="${xml(title)}"><meta property="og:description" content="${xml(about)}">
<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/icon-180.png"><link rel="manifest" href="/app.webmanifest"><link rel="stylesheet" href="/site.css"></head><body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><a class="logo" href="/"><img src="/icon.svg" alt="" width="28" height="28">OnPurpose</a>
<nav aria-label="Main">${nav.map(([h, t]) => `<a href="${h}"${h === path ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>
<div class="acts"><a href="/app#/login">Sign in</a>${cta('Start')}</div></header>
<main id="main">${body}</main>
<footer><div><a class="logo" href="/"><img src="/icon.svg" alt="" width="28" height="28">OnPurpose</a><p>Free content repurposing.<br>Not affiliated with the platforms it posts to.</p></div>
<div><h2>Product</h2>${nav.map(([h, t]) => `<a href="${h}">${t}</a>`).join('')}</div><div><h2>Made for</h2>${uses.map(([h, t]) => `<a href="${h}">${t}</a>`).join('')}</div>
<div><h2>Fine print</h2><a href="/privacy">Privacy</a><a href="/terms">Terms</a></div></footer></body></html>`;

const list = (rows) => `<dl class="spec">${rows.map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join('')}</dl>`;
const end = (h = 'Set up your first line') => `<section class="end"><h2>${h}</h2><p>It takes an email and a password. There is no card and no trial clock.</p>${cta()}</section>`;
const head = (h, p, extra = '') => `<section class="head"><h1>${h}</h1><p class="lede">${p}</p>${extra}</section>`;
const useCase = (path, title, about, h, p, from, to, rows, steps) => [path, title, about, () => `<section class="hero"><div><h1>${h}</h1><p class="lede">${p}</p>${cta()}</div>${routeMap(from, to)}</section><section><h2>What it takes off your plate</h2>${list(rows)}</section><section><h2>A setup that works</h2><ol class="steps">${steps.map((s) => `<li>${s}</li>`).join('')}</ol></section>${end()}`];

const FEATURES = [
  ['Getting content in', [
    ['Watched sources', 'Point a workflow at a podcast feed, a cloud folder, Instagram, a Facebook Page or Zoom. New files are picked up on their own.'],
    ['Upload library', 'Drop in video, audio and pictures from your computer, many at a time.'],
    ['Back catalogue', 'Work through old posts, only new ones, or both. Oldest or newest first.'],
    ['Filters', 'Only let through items with certain words, lengths or file types.'],
  ]],
  ['Making it fit', [
    ['Every shape', '9:16, 4:5, 1:1 and 16:9, with a blurred backdrop, a solid colour or a centre crop.'],
    ['Captions on screen', 'Upload SRT or VTT, or have the server transcribe. Edit the words, then pick a style.'],
    ['Clips', 'Cut your own, or let the app split a long recording at natural pauses.'],
    ['Audiograms', 'Turn sound into a video with a moving waveform, cover art, headline and progress bar.'],
    ['Your brand', 'Logo, colours and headline text, saved in templates you can reuse.'],
    ['Clean originals', 'Posts are made from your source file, so no other app’s watermark is baked in.'],
  ]],
  ['Sending it out', [
    ['Three ways to publish', 'By hand, as soon as something new appears, or into weekly time slots.'],
    ['As many slots as you want', 'Different times for each weekday, in your workspace’s own time zone.'],
    ['Text per channel', 'Write titles and descriptions once with fields such as {title} and {hashtags}, then vary them by channel.'],
    ['Staggered posting', 'Leave a gap between channels so everything does not land in the same minute.'],
    ['Bulk scheduling', 'Pick a stack of items and space them out in one go.'],
    ['Calendar and history', 'See what is planned, what went out and what failed, with automatic retries.'],
  ]],
  ['After it is out', [
    ['Results', 'Views, likes and comments for each post, side by side across channels. History is kept for good.'],
    ['Link pages', 'A page for your profile link, with your links and newest posts. It updates itself as posts go out.'],
    ['Stories that stay', 'Put videos and pictures on a link page for a week, or as long as you choose, each with its own link.'],
    ['Page counts', 'See visits, clicks and where people came from, without cookies or visitor profiles.'],
  ]],
  ['Working with others', [
    ['Unlimited workspaces', 'Keep each client or show apart, with its own channels, templates and time zone.'],
    ['Team roles', 'Owners, editors and viewers, invited by link.'],
    ['Client review links', 'Send one link. Clients approve or ask for changes without an account, under your logo and colour.'],
    ['Webhooks', 'Hand finished files to Zapier, Make, n8n or your own code.'],
  ]],
];
const HELP = [
  ['Is everything really included?', 'Yes. There are no plans, so there is nothing to unlock. Limits on file size and speed come from the server OnPurpose runs on.'],
  ['Why does a channel say it needs a developer app?', 'Platforms such as YouTube, TikTok and Instagram only accept posts from apps they have registered. Whoever runs this server adds those keys once. Bluesky, Mastodon, Telegram, Discord, podcast feeds and webhooks need no app.'],
  ['Why is a YouTube or TikTok item waiting for its original?', 'Those platforms do not let apps download videos. OnPurpose spots the new video and its text, then waits for you to add the original file. Anything scheduled for it goes out after that.'],
  ['How does it avoid watermarks?', 'It never re-saves a watermarked copy. Posts are made from the original you uploaded or stored in your cloud folder.'],
  ['Why did my audio not post to a video channel?', 'Most channels only take video. Choose a template such as Audiogram for that channel and the sound becomes a video.'],
  ['What happens if a post fails?', 'OnPurpose tries again after 2, 10 and 45 minutes. If the platform may already have received the post, it stops and asks you to check, so nothing goes out twice.'],
  ['What does pausing a workflow do?', 'Planned posts are taken off the calendar. A weekly workflow carries on where it stopped when you switch it back on. An “as soon as it appears” workflow only picks up items published after that.'],
  ['How do automatic captions work?', 'They need a Whisper speech-to-text server connected by whoever runs this site. Without one, upload an SRT or VTT file.'],
];
const PAGES = [
  ['/', 'OnPurpose – make it once, post it everywhere, free', 'Free content repurposing: turn one recording into posts for every channel, with captions, clips, templates and scheduling.', () => `
<section class="hero"><div><h1>One recording in. Every channel out.</h1><p class="lede">OnPurpose reshapes your videos, podcasts and streams for each platform and posts them on your schedule. All of it is free.</p><p class="row">${cta()}<a class="btn quiet" href="/how-it-works">See how it works</a></p></div>${routeMap('Your recording', ['YouTube', 'TikTok', 'Instagram', 'LinkedIn', 'Bluesky', 'Podcast apps'])}</section>
<section><h2>Set the route once</h2><ol class="steps"><li><b>Choose a source.</b> A podcast feed, a cloud folder, a social account or files you upload.</li><li><b>Choose where it goes.</b> Give each channel its own shape, captions and wording.</li><li><b>Choose when.</b> By hand, right away, or at set times each week.</li></ol></section>
<section class="split"><div><h2>Nothing is held back</h2><p>Repurposing tools usually charge more for extra accounts, more posts, team seats or client workspaces. OnPurpose has one version, and everyone gets it.</p><p><a href="/free">Why it’s free</a></p></div><ul class="ticks"><li>Unlimited workflows and posts</li><li>Unlimited accounts per platform</li><li>Unlimited workspaces and teammates</li><li>Captions, clips and audiograms</li><li>Weekly auto-publishing and bulk scheduling</li><li>Link pages and post results, with full history</li><li>Client review under your own logo</li></ul></section>
<section><h2>Made for people who publish a lot</h2><div class="uses">${[['/for/creators', 'Video creators', 'Give one video a life on every feed.'], ['/for/podcasters', 'Podcasters', 'Turn episodes into clips people can watch.'], ['/for/livestreamers', 'Live streamers', 'Keep a stream working after it ends.'], ['/for/agencies', 'Agencies', 'Run every client from one place.']].map(([h, t, d]) => `<a href="${h}"><b>${t}</b><span>${d}</span></a>`).join('')}</div></section>${end()}`],
  ['/features', 'Features – OnPurpose', 'Everything OnPurpose does: sources, captions, clips, audiograms, templates, scheduling, teams and client review.', () => `${head('Everything it does', 'There is one version of OnPurpose. Every feature on this page is in it.')}${FEATURES.map(([t, r]) => `<section><h2>${t}</h2>${list(r)}</section>`).join('')}${end()}`],
  ['/how-it-works', 'How it works – OnPurpose', 'From a new recording to posts on every channel, step by step.', () => `<section class="hero"><div><h1>Follow one episode down the line</h1><p class="lede">You publish an episode on Tuesday morning. Here is what happens next, without you touching anything.</p></div>${routeMap('Podcast feed', ['Audiogram, 9:16', 'Audiogram, 1:1', 'Audio backup'])}</section>
<section><ol class="steps"><li><b>It arrives.</b> OnPurpose checks your feed every few minutes and finds the new episode.</li><li><b>It passes your filters.</b> Trailers and reruns can be kept out by a word or by length.</li><li><b>It finds a slot.</b> The workflow gives it the next free time in your week, or sends it straight away.</li><li><b>Someone says yes.</b> If you asked for approval, it waits for you or your client.</li><li><b>It is made to fit.</b> Each channel gets its own render from the template you chose.</li><li><b>It goes out.</b> The link to each live post lands in your history. If a platform is down, OnPurpose tries again.</li></ol></section>${end()}`],
  ['/channels', 'Channels – OnPurpose', 'Every place OnPurpose can read from and post to.', () => {
    const table = (role) => `<div class="scroll"><table><thead><tr><th>Channel</th><th>Files</th><th>Setup</th><th>Good to know</th></tr></thead><tbody>${names(role).map((p) => `<tr><th>${p.name}</th><td>${p.media.join(', ')}</td><td>${{ none: 'Built in', fields: 'Paste your details', oauth: 'Sign in' }[p.auth]}</td><td>${p.note}</td></tr>`).join('')}</tbody></table></div>`;
    return `${head('Where it reads, where it posts', 'Connect as many accounts as you like on each one. Channels marked “Sign in” need a developer app added by whoever runs this server.')}<section><h2>Sources</h2>${table('source')}</section><section><h2>Destinations</h2>${table('destination')}</section>${end()}`;
  }],
  ['/free', 'Why it’s free – OnPurpose', 'OnPurpose has no paid plan. Here is how that works.', () => `${head('Free, with no catch to find later', 'There is no paid plan, no trial and no locked button. This is what that means in practice.')}<section>${list([
    ['No counters', 'The app does not count your posts, accounts, workflows, workspaces or teammates against a plan.'],
    ['No stamp', 'Your videos never carry an OnPurpose watermark.'],
    ['It does the work itself', 'Rendering, clipping and scheduling run on ordinary open-source tools on the server, not on services billed by the minute.'],
    ['What can still cost money', 'Someone pays for the server. X also charges app owners for posting. Whoever runs a copy of OnPurpose decides whether to switch that channel on.'],
    ['Real limits', 'Disk space, server speed and each platform’s own daily posting rules still apply.'],
  ])}</section>${end()}`],
  useCase('/for/creators', 'For video creators – OnPurpose', 'Post one video to every short and long video platform.', 'Make the video. Skip the re-uploading.', 'Drop the finished file in a folder and every channel gets a version cut to its own shape.', 'Finished video', ['YouTube', 'TikTok', 'Instagram Reels', 'Pinterest', 'Bluesky'], [['Exporting five sizes', 'One file becomes vertical, square and wide.'], ['Rewriting the text', 'Each channel has its own pattern for titles, descriptions and hashtags.'], ['Remembering to post', 'Weekly slots keep a steady rhythm while you film.'], ['An idle back catalogue', 'Let old videos fill the gaps between new ones.']], ['Connect a Google Drive or Dropbox folder.', 'Pick your channels and the “Vertical with captions” template.', 'Set two or three times a day and switch it on.']),
  useCase('/for/podcasters', 'For podcasters – OnPurpose', 'Turn podcast episodes into audiograms, clips and captioned video.', 'Let people see your podcast', 'Your feed is the starting point. Each episode becomes something that can travel on video-first apps.', 'Podcast feed', ['Audiogram', 'Captioned clips', 'Mastodon', 'Backup folder'], [['Making audiograms', 'Cover art, waveform, headline and progress bar come from a template.'], ['Finding the breaks', 'Split an hour into short clips at natural pauses, then keep the good ones.'], ['Captioning', 'Bring a transcript or have the server write one.'], ['Hosting a second show', 'Publish clips or audio to a podcast feed that OnPurpose hosts for you.']], ['Paste your feed address.', 'Open an episode, ask for clips and tidy the captions.', 'Send the clips to your channels, one a day.']),
  useCase('/for/livestreamers', 'For live streamers – OnPurpose', 'Turn finished live streams into clips for every platform.', 'The stream ends. The clips keep going.', 'A finished live from your Facebook Page or a Zoom recording comes in on its own. Recordings from elsewhere can be uploaded.', 'Finished stream', ['Full replay', 'Short clips', 'Square cuts', 'Archive'], [['Scrubbing through hours', 'Clip suggestions split the recording into pieces of the length you want.'], ['Reframing', 'Widescreen gets a blurred backdrop, a colour or a centre crop.'], ['Sending the replay on', 'The full recording can go to YouTube, a Page or a cloud folder.'], ['A week of posts', 'Schedule a batch of clips with a set number of hours between them.']], ['Connect a Page, Zoom or the folder your recorder saves to.', 'Suggest clips of 30 to 60 seconds and pick your favourites.', 'Select them all and post one every 12 hours.']),
  useCase('/for/agencies', 'For agencies – OnPurpose', 'Separate client workspaces, roles and branded review links, free.', 'Every client on their own track', 'Give each client a workspace with its own channels, brand and calendar. Add as many as you have.', 'Client footage', ['Client A', 'Client B', 'Client C', 'Client D'], [['Chasing sign-off', 'Clients open one link, watch, and approve or leave a note.'], ['Mixing up accounts', 'Channels and files stay inside the workspace they belong to.'], ['Seat fees', 'Invite the whole team as owners, editors or viewers.'], ['Your name on it', 'The review page shows the workspace’s logo and colour.']], ['Make a workspace and set the client’s time zone, logo and colour.', 'Turn on “Ask for approval” in their workflows.', 'Send the review link.']),
  ['/help', 'Help – OnPurpose', 'Answers to common questions about OnPurpose.', () => `${head('Help', 'Short answers to what people run into first.')}<section class="faq">${HELP.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</section>${end('Try it with one file')}`],
  ['/privacy', 'Privacy – OnPurpose', 'What OnPurpose stores and why.', () => `${head('Privacy', 'What this software stores, and what it does with it.')}<section class="prose"><h2>What is stored</h2><p>Your name, email and a scrambled form of your password. The files, text and settings you add. The access keys for accounts you connect, which are encrypted. One cookie that keeps you signed in.</p><h2>Where it goes</h2><p>Files and text are sent to the channels you choose, when you choose. If this server uses a separate speech-to-text service, audio is sent there when you ask for automatic captions. There are no ads and no tracking scripts.</p><h2>Media links</h2><p>Some platforms fetch files by link. Those links are long, random-looking and stop working after a week. Links in podcast feeds do not expire.</p><h2>Link pages</h2><p>Link pages count visits, clicks and the site people came from. They do not store who the visitor was.</p><h2>Removing things</h2><p>Deleting an item, a channel or a workspace deletes its files from the server. You can also remove OnPurpose’s access from each platform’s own settings.</p></section>`],
  ['/terms', 'Terms – OnPurpose', 'The ground rules for using OnPurpose.', () => `${head('Terms', 'The ground rules, in plain words.')}<section class="prose"><h2>Your content</h2><p>It stays yours. Only post what you made or have permission to use, and follow the rules of each platform you connect.</p><h2>Fair use of the server</h2><p>Do not use OnPurpose for spam, for breaking the law, or to disrupt the service for others.</p><h2>No promises</h2><p>OnPurpose is free and comes as it is. Platforms change their rules and posts can fail, so keep your own copies of anything important.</p></section>`],
  ['/return', 'Back to the app – OnPurpose', 'Finish connecting your account.', (to) => head('Almost there', 'Go back to the OnPurpose app to finish connecting your account.', to ? `<p><a class="btn" href="${xml(to)}">Open the app</a></p><p class="lede">Not using the phone app? <a href="/app#/connections">Start again on the website</a>.</p>` : '')],
  ['/404', 'Page not found – OnPurpose', 'This page does not exist.', () => head('This line doesn’t go here', 'The page may have moved.', '<p><a class="btn" href="/">Back to the start</a></p>')],
];
const map = new Map(PAGES.map((p) => [p[0], p]));
export const paths = () => PAGES.map((p) => p[0]).filter((p) => p !== '/404' && p !== '/return');
export const page = (p, arg) => { const x = map.get(p); return x && layout(p, x[1], x[2], x[3](arg)); };
