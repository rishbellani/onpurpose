import { platforms } from './platforms/index.js';
import { xml } from './util.js';

// Only what the app itself offers, in the same order.
const SOCIAL = [['instagram', 'IG'], ['tiktok', 'TT'], ['youtube', 'YT'], ['facebook', 'f'], ['x', 'X'], ['linkedin', 'in'], ['pinterest', 'P'], ['threads', '@'], ['bluesky', 'Bs']];
const FROM = [['rss', 'Pod'], ['zoom', 'Zm'], ['drive', 'GD'], ['dropbox', 'Db']];
const badge = ([id, t]) => `<span class="badge b-${id}" aria-hidden="true">${t}</span>`;
const chips = (l) => `<ul class="chips">${l.map((x) => `<li>${badge(x)}${xml(platforms[x[0]].name)}</li>`).join('')}</ul>`;
const cta = (label = 'Start free') => `<a class="btn" href="/app#/signup">${label}</a>`;
const nav = [['/#how', 'How it works'], ['/#features', 'Features'], ['/platforms', 'Platforms'], ['/help', 'Help']];

const layout = (path, title, about, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${xml(title)}</title><meta name="description" content="${xml(about)}"><meta property="og:title" content="${xml(title)}"><meta property="og:description" content="${xml(about)}">
<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/icon-180.png"><link rel="manifest" href="/app.webmanifest"><link rel="stylesheet" href="/site.css"></head><body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><a class="logo" href="/"><img src="/icon.svg" alt="" width="30" height="30">OnPurpose</a>
<nav aria-label="Main">${nav.map(([h, t]) => `<a href="${h}"${h === path ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>
<div class="acts"><a href="/app#/login">Log in</a>${cta()}</div></header>
<main id="main">${body}</main>
<footer><p><b>OnPurpose</b> is free and open source. It is not affiliated with the platforms it posts to.</p><p><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/help">Help</a></p></footer></body></html>`;
const head = (h, p, extra = '') => `<section class="head"><h1>${h}</h1><p class="lede">${p}</p>${extra}</section>`;
const end = `<section class="end"><h2>Your next post can go everywhere</h2><p>All you need is an email and a password. No card.</p>${cta()}</section>`;

// A picture of the product: one account on the left, copies on the right.
const demo = `<div class="demo" role="img" aria-label="A video posted on TikTok is copied to Instagram, YouTube, Facebook and X"><div class="one">${badge(SOCIAL[1])}<b>You post here</b><i class="vid"></i></div><span class="flowline"></span><ul>${[SOCIAL[0], SOCIAL[2], SOCIAL[3], SOCIAL[4]].map((x) => `<li>${badge(x)}<span>${platforms[x[0]].name}</span><em>Posted</em></li>`).join('')}</ul></div>`;
const FEATURES = [
  ['Unlimited posts', 'Cross-post as much as you make. Nothing is counted against a plan.'],
  ['A space for every client', 'Keep each client’s accounts apart, and choose how many accounts each one can connect.'],
  ['The right shape', 'Wide videos are turned vertical for TikTok, Instagram and Pinterest. Everything else goes out as you made it.'],
  ['See what worked', 'Views, likes and comments for every post and every client in one place, kept for good.'],
  ['Link in bio, with Stories', 'A page for every client with their links, newest posts and 7-day Stories.'],
  ['Automatic backups', 'Every new video is copied to your own Google Drive or Dropbox.'],
];
const HELP = [
  ['Is it really free?', 'Yes. There is one version, and it has everything. There are no plans to upgrade to.'],
  ['Why is a platform “not switched on”?', 'Instagram, TikTok, YouTube, Facebook, X and most others only take posts from apps they have registered. Whoever runs this site adds a key for each one. Bluesky and podcast feeds work without a key.'],
  ['Why does a post need my video?', 'YouTube and TikTok don’t let apps download videos. OnPurpose spots your new video there, then asks you for the file once. After that it goes to all the other accounts.'],
  ['Will there be a watermark?', 'OnPurpose never adds one. For the cleanest copies, use the file you exported, not one saved from another app.'],
  ['What happens if a post fails?', 'OnPurpose tries again after 2, 10 and 45 minutes. If the platform may already have the post, it stops and asks you to check, so nothing goes out twice.'],
  ['Which Instagram accounts work?', 'Business and creator accounts that are linked to a Facebook Page. That is Instagram’s rule for every posting app.'],
];
const PAGES = [
  ['/', 'OnPurpose – post once, show up everywhere', 'Free cross-posting: post a video on one account and OnPurpose copies it to Instagram, TikTok, YouTube, Facebook, X and more.', () => `
<section class="hero"><div><h1>Post once. Show up everywhere.</h1><p class="lede">Share a video on one account and OnPurpose posts it on all your others, in the right shape. Free for you and every client you have.</p><p class="row">${cta()}<a class="btn quiet" href="#how">How it works</a></p></div>${demo}</section>
<section class="works"><h2>Posts to</h2>${chips(SOCIAL)}</section>
<section id="how"><h2>Set it up once</h2><ol class="steps"><li><b>Connect your accounts</b><span>Sign in to each platform and come straight back.</span></li><li><b>Choose where videos go</b><span>Pick the account you post on, then the ones that should get a copy.</span></li><li><b>Post like you always do</b><span>OnPurpose spots each new video and takes care of the rest.</span></li></ol></section>
<section id="features"><h2>Everything is included</h2><div class="feats">${FEATURES.map(([t, d]) => `<div><h3>${t}</h3><p>${d}</p></div>`).join('')}</div></section>${end}`],
  ['/platforms', 'Platforms – OnPurpose', 'Every platform OnPurpose can post to, copy from and back up to.', () => {
    const rows = [...SOCIAL, ...FROM].map((x) => { const p = platforms[x[0]], has = (r) => (p.roles.includes(r) ? 'Yes' : '–'); return `<tr><th scope="row"><span class="cell">${badge(x)}${xml(p.name)}</span></th><td>${['drive', 'dropbox'].includes(p.id) ? 'Backups' : has('destination')}</td><td>${['youtube', 'tiktok'].includes(p.id) ? 'Yes, you add the file' : has('source')}</td></tr>`; }).join('');
    return `${head('Where OnPurpose works', 'Connect as many accounts as you like on each one.')}<section><div class="scroll"><table><thead><tr><th scope="col">Platform</th><th scope="col">Posts to it</th><th scope="col">Copies from it</th></tr></thead><tbody>${rows}</tbody></table></div></section>${end}`;
  }],
  ['/help', 'Help – OnPurpose', 'Answers to common questions about OnPurpose.', () => `${head('Help', 'Quick answers to common questions.')}<section class="faq">${HELP.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</section>${end}`],
  ['/privacy', 'Privacy – OnPurpose', 'What OnPurpose stores and why.', () => `${head('Privacy', 'What this software stores, and what it does with it.')}<section class="prose"><h2>What is stored</h2><p>Your name, email and a scrambled form of your password. The files, text and settings you add. The access keys for accounts you connect, which are encrypted. One cookie that keeps you signed in.</p><h2>Where it goes</h2><p>Files and text are sent to the accounts you choose, when you choose. There are no ads and no tracking scripts.</p><h2>Media links</h2><p>Some platforms fetch files by link. Those links are long, random-looking and stop working after a week.</p><h2>Link in bio</h2><p>Link in bio pages count visits, clicks and the site people came from. They do not store who the visitor was.</p><h2>Removing things</h2><p>Removing an account or a client deletes its files from the server. You can also remove OnPurpose’s access from each platform’s own settings.</p></section>`],
  ['/terms', 'Terms – OnPurpose', 'The ground rules for using OnPurpose.', () => `${head('Terms', 'The ground rules, in plain words.')}<section class="prose"><h2>Your content</h2><p>It stays yours. Only post what you made or have permission to use, and follow the rules of each platform you connect.</p><h2>Fair use of the server</h2><p>Do not use OnPurpose for spam, for breaking the law, or to disrupt the service for others.</p><h2>No promises</h2><p>OnPurpose is free and comes as it is. Platforms change their rules and posts can fail, so keep your own copies of anything important.</p></section>`],
  ['/return', 'Back to the app – OnPurpose', 'Finish connecting your account.', (to) => head('Almost there', 'Go back to the OnPurpose app to finish connecting your account.', to ? `<p><a class="btn" href="${xml(to)}">Open the app</a></p><p class="lede">Not using the phone app? <a href="/app#/connections">Start again on the website</a>.</p>` : '')],
  ['/404', 'Page not found – OnPurpose', 'This page does not exist.', () => head('We can’t find that page', 'It may have moved.', '<p><a class="btn" href="/">Go to the home page</a></p>')],
];
const map = new Map(PAGES.map((p) => [p[0], p]));
export const paths = () => PAGES.map((p) => p[0]).filter((p) => p !== '/404' && p !== '/return');
export const page = (p, arg) => { const x = map.get(p); return x && layout(p, x[1], x[2], x[3](arg)); };
