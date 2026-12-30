+++
title = "Colophon"
date = 2026-07-13
template = "page.html"
[extra]
no_kudos = true
skip_feed = true
body_class = "colophon-theme-page"
extra_css = ["/css/colophon.css?v=20261129-motion-1", "/css/badges.css?v=20261129-3"]
+++

<div class="colophon-page">

This site is my small corner of the web. It is where I write, experiment, and keep a record of things that matter to me.

Michael’s Journal is built from Markdown, generated with Zola, versioned in GitHub, and deployed on Cloudflare Pages. Zola is a static site generator, and Cloudflare Pages supports Git-based deployment workflows for Zola sites, which fits the way this site is published today.

## Why This Site Exists

I have been writing online for 25 years this August, a quarter century that has ebbed and flowed, starting with Microsoft FrontPage and Blogger. When Blogger started to feel limited, I moved to WordPress and stayed there for years, but never really felt comfortable with it and eventually left.

After that I returned to Blogger, then found Write.as and later Micro.blog. Micro.blog changed how I think about publishing on the web, and it eventually led me to platforms like Scribbles that I still enjoy using.

Today I still publish across several platforms, including Blogger, Micro.blog, Scribbles, and Write.as. This is a custom-built system, designed with help from Claude and ChatGPT. My Blog Poster CMS lets me post to any or all of them at the same time, unless I decide otherwise.

This site is where everything comes together. It is built with Zola, managed through GitHub, and deployed on Cloudflare Pages, and it is becoming my primary home on the web.

## How The Site Is Built

I also publish Michael’s Journal on the Markdown web. You can start at the [Markdown homepage](/index.md) or browse the [archive](/archive.md). Dave Winer’s BonBon lets you read these plain-text posts with the formatting you choose. Select “<a href="https://demo.bonbonweb.org/?url=https%3A%2F%2Fmichaelreflects.com%2Findex.md" rel="external noreferrer" referrerpolicy="no-referrer">Read in BonBon</a>” beside RSS to open the journal in BonBon’s web reader, hosted at demo.bonbonweb.org.

The site is made from a few small pieces working together. 

<div class="colophon-grid">

<section class="colophon-card">
  <h3>Generator</h3>
  <p>The site is built with Zola, a fast static site generator written in Rust. Zola generates complete static files, which makes it a good fit for a simple, fast, low-maintenance personal site.</p>
  <p>Content lives as Markdown with TOML frontmatter, all tracked in Git. The design started from the Ergo theme and has been customized over time with things like a rotating avatar, an expanded archive view, custom stats pages, an On This Day page, and a blogroll.</p>
</section>

<section class="colophon-card">
  <h3>Hosting</h3>
  <p>The site is hosted on Cloudflare Pages. Cloudflare Pages connects to Git repositories and automatically deploys changes when new code is pushed, which matches the way this site is built and published.</p>
  <p>Cloudflare also handles DNS, CDN delivery, HTTPS, and related edge infrastructure. At this scale, it remains a remarkably practical setup for a personal site.</p>
</section>

<section class="colophon-card">
  <h3>Writing and Publishing</h3>
  <p>Posts begin in Blog Poster, a publishing tool I built for myself. It handles drafts, scheduling, image cleanup, AI-assisted feature image creation, alt text, and deciding where a post should go.</p>
  <p>Most of the time, Blog Poster can publish to all of my platforms at once. That means this site is part of a broader publishing flow, not a separate manual process.</p>
  <p>When a post is ready for this site, Blog Poster exports it to the repository as Markdown and commits it. From there, GitHub and Cloudflare Pages handle the rest of the build and deployment flow.</p>
</section>

<section class="colophon-card">
  <h3>POSSE and Syndication</h3>
  <p>Blog Poster coordinates POSSE, Publish (on your) Own Site, Syndicate Elsewhere, through my Personal Events Poster (PEP) service for Mastodon, Bluesky, Sharkey, Pixelfed, and Nostr. Blog Poster records the syndicated URLs so posts on this site can point back to their copies elsewhere, while this site remains the canonical version.</p>
</section>

<section class="colophon-card">
  <h3>Town Square</h3>
  <p>At the bottom of most pages, and on its own <a href="/townsquare/">Town Square</a> page, there is a small live park where anyone visiting at the same time shows up as a little figure. You can wander around, sit on a bench, and chat. It is a playful bit of real-time presence on an otherwise quiet static site.</p>
  <p>The TownSquare server and widget are self-hosted. Its live connection, operational statistics, and moderation data are described fully in the Privacy Policy. If TownSquare goes offline, the rest of the site is unaffected and the empty element hides itself.</p>
</section>

<section class="colophon-card">
  <h3>Bubbles.town</h3>
  <p><a href="https://bubbles.town/">Bubbles.town</a> is a community-ranked blog discovery service that reads this site's public Atom feed. On eligible post pages, its optional, pinned widget supplies the vote count and a link to the corresponding Bubbles entry. Bubbles does not host or control the Journal or its posts.</p>
</section>

<section class="colophon-card">
  <h3>Listening</h3>
  <p>The Listening card on post pages shows what I am playing now and my five most recent listens from my public <a href="https://listenbrainz.org/user/MLM361/">ListenBrainz profile</a>. When ListenBrainz supplies MusicBrainz cover-art identifiers, the card retrieves artwork from the <a href="https://coverartarchive.org/">Cover Art Archive</a>, a joint project of the Internet Archive and MusicBrainz.</p>
</section>

<section class="colophon-card">
  <h3>Weather at Home</h3>
  <p>The weather card beside the posts, and the full <a href="/weather/">Weather</a> page, show live readings from my own Tempest weather station at home in Brandon, Florida. A small program at home sends a fresh snapshot to the site every five minutes. The forecast comes from the Tempest forecast service, and the UV index and air quality come from <a href="https://www.weatherapi.com/">WeatherAPI.com</a>. Local alerts come from the <a href="https://www.weather.gov/">National Weather Service</a>. My own Weather Bot at home checks for them about every ten minutes, and each alert on the card links to the official bulletin. The moon phase is worked out right in your browser, and the moon pictures are drawn from a public-domain NASA photo.</p>
  <p>The card never shows my address, map position, or any station identifiers. If the station goes quiet, it says so instead of showing old numbers. An alert goes away when its bulletin expires, or when my checks stop getting through. My other blog, <a href="https://www.michaelponders.com/">michaelponders.com</a>, shows the same card and page.</p>
</section>

<section class="colophon-card">
  <h3>Built With</h3>
  <p class="colophon-card-signoff">Built with ❤️ using <a href="https://www.getzola.org/">Zola</a></p>
</section>

</div>

## IndieWeb

The site leans into IndieWeb ideas. Posts include h-entry style markup, the Atom feed lives at /atom.xml, the RSS feed lives at /rss.xml, and the JSON Feed lives at /feed.json.

New Webmentions now arrive through a Cloudflare public edge at a receiver I operate. My receiver verifies the source link and sends the event into my self-hosted personal inbox app. webmention.io, the hosted service that handled this job for years, still serves the older mentions that live there, and both sources appear together under each post.

Reactions to the syndicated copies of my posts on Mastodon, Bluesky, Sharkey, and Nostr are gathered by my own engagement sync and mirrored back onto each post here, so the conversation around a post stays visible on the canonical page.

Bridgy Fed makes the public Journal identity and posts available to compatible Fediverse and AT Protocol services. A repository workflow reads the public Standard.site records from Bridgy Fed's PDS and stores the resulting post map with the site, allowing each article to advertise its matching `site.standard.document` record. Those services provide discovery and interoperability; Michael's Journal remains the canonical source and neither service publishes or edits the Journal itself.

There is also a Gemini capsule at gemini://gemini.michaelreflects.com for readers who prefer the quietest corner of the small web.

In the future, I might implement a webring. 

## Design Choices

The design is intentionally quiet. I want the writing and images to do most of the work, not motion, popups, or interruption.

The layout stays simple: a readable column, light and dark themes, and semantic HTML. The goal is not to impress anyone with tricks. It is to make the site comfortable to read and easy to maintain, and it takes inspiration from Jim Mitchell's mnml for Micro.blog.

A few pages differ from the rest of the site, including my Twitter Archive page, my Tweets On This Day page, and my Privacy page. All are intentionally designed.

Body text is set in Montserrat, and the post metadata line uses Raleway. I picked them because they work well together and, after a while, stopped seeing any reason to keep fussing with it.

Two details I am especially fond of are the rotating avatar in the corner and the footer counter showing how long the site has been online. Neither is necessary, which is probably why I like them so much.

## Motion

A few things on this site move on their own: the animated sky on the weather card, the clouds, birds and rain in the town square, and the footer counter that ticks every second. Movement like that is fun, but it can make reading hard for people with attention or motion sensitivities.

The site follows [WCAG 2.2.2, Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html), from the W3C's Web Content Accessibility Guidelines. In plain words, it has two parts:

- **Movement:** anything that moves, blinks or scrolls by itself, next to other content, must either stop within five seconds or come with a way to pause, stop or hide it.
- **Updates:** anything that updates by itself, like a ticking counter or live weather readings, needs a way to pause, stop or hide it, or to control how often it updates, however long it runs. The only exception is updating that is essential to what you are doing.

Here is how the site meets it:

- **The Pause motion switch** stops all of it at once: the weather animations, the town square's scenery, the ticking counter, live weather updates, the gallery slideshow, and any video that is playing. It lives in the round display button at the top right of every page, next to the light and dark switch. Your browser remembers the choice, and pressing the switch again brings the motion back.
- **If your device asks for reduced motion,** the site starts with motion paused.
- **Some things stop by themselves:** the Nostr ostrich in the footer plays for about four seconds when it scrolls into view, and a video clip on a home page card plays for four seconds when it comes into view.
- **Some things have their own controls:** the gallery slideshow has a Pause button, the looping clips in a few older posts have play and pause controls, and the town square has its own on and off switch that hides it.

Short effects that only run when you click something, like opening a photo, are not covered by the rule.

Try it: open the round display button at the top right of this page, press **Pause motion**, and the footer counter stops ticking. Or play the ostrich here, once, for four seconds:

<div class="motion-demo">
  <img id="ostrich-demo" src="https://media.mitchelltribe.xyz/site/img/nostr-icon.avif" width="48" height="48" alt="The Nostr ostrich">
  <button type="button" class="motion-demo-button" data-ostrich-replay="ostrich-demo">Play the ostrich</button>
</div>

## Privacy

There are no ads or advertising trackers. I prefer a site that feels like a place to read, not a place to be measured. But there are plenty of interaction points, like a water cooler for civil, polite dialogue.

The site uses lightweight Tinylytics and Cloudflare Web Analytics, and the self-hosted TownSquare keeps bounded operational visitor-activity and message-count statistics. The Privacy Policy documents those systems, the third-party resources a browser may contact, and the limited information involved.

On the production domain, the contact link is obfuscated through Cloudflare’s email protection. It works well enough for normal use and makes scraping a little more annoying.

## Standards

I would rather the validators be bored than have the site break in small, avoidable ways.

A recent cleanup fixed a number of long-standing HTML and CSS issues, including missing attributes, duplicate values, outdated embed markup, and other small errors that are easy to live with until you finally stop ignoring them.

The validation links below point to live checks for HTML, CSS, all three feeds, security observations, and the standard.site records that connect posts here to the AT Protocol. The motion badge links to the section above that explains it. The Atom, RSS and CSS buttons are the W3C validators' own official badges. The HTML5 and JSON Feed buttons are mine, drawn in the same classic style, because those checks do not publish one; the rest of the badges are mine too. They are there partly for transparency and partly because I like being standardized and conforming to established standards.

<div class="official-badges" data-no-lightbox aria-label="Validator buttons">
  <a href="https://validator.w3.org/feed/check.cgi?url=https%3A%2F%2Fmichaelreflects.com%2Fatom.xml"><img src="/img/badges/w3c-valid-atom.avif" width="88" height="31" alt="Valid Atom 1.0"></a>
  <a href="https://validator.w3.org/feed/check.cgi?url=https%3A%2F%2Fmichaelreflects.com%2Frss.xml"><img src="/img/badges/w3c-valid-rss.avif" width="88" height="31" alt="Valid RSS"></a>
  <a href="https://jigsaw.w3.org/css-validator/validator?uri=https%3A%2F%2Fmichaelreflects.com%2F&profile=css3svg&usermedium=all&warning=1&vextwarning=&lang=en"><img src="/img/badges/w3c-valid-css.avif" width="88" height="31" alt="Valid CSS"></a>
  <a href="https://validator.w3.org/nu/?doc=https%3A%2F%2Fmichaelreflects.com%2F"><img src="/img/badges/journal-valid-html5.avif" width="88" height="31" alt="Valid HTML5"></a>
  <a href="https://validator.jsonfeed.org/?url=https%3A%2F%2Fmichaelreflects.com%2Ffeed.json"><img src="/img/badges/journal-valid-jsonfeed.avif" width="88" height="31" alt="Valid JSON Feed"></a>
</div>

<div class="badge-wall" aria-label="Site validation and standards badges">
  <a class="status-badge status-check" href="#motion">
    <span>WCAG 2.2.2</span><strong>Pause, Stop, Hide</strong>
  </a>
  <a class="status-badge status-check" href="https://developer.mozilla.org/en-US/observatory/analyze?host=michaelreflects.com">
    <span>MDN</span><strong>Observed</strong>
  </a>
  <a class="status-badge status-check" href="https://indiewebify.me/">
    <span>IndieWeb</span><strong>Ready</strong>
  </a>
  <a class="status-badge status-check" href="https://site-validator.fly.dev/">
    <span>Standard.site</span><strong>Validated</strong>
  </a>
</div>


## Copyright

Everything I publish here from October 25, 2026 onward is © Michael Mitchell, all rights reserved. If you would like to use something, just ask. I am usually happy to say yes.

Posts published before that date were shared under a [Creative Commons Attribution-NonCommercial-ShareAlike 4.0 license](https://creativecommons.org/licenses/by-nc-sa/4.0/). That license still applies to those earlier posts.

Photos and other work credited to someone else belong to them, under the terms shown with each one.

## Credits

This site exists because of the work of other people whose tools made it possible.

* Zola by Vincent Prouillet.
* The Ergo theme by Andrew Plaza, which I have heavily customized.
* [Jim Mitchell](https://jimmitchell.org/), whose work on Clodd CMS and encouragement inspired me to keep improving this site.
* [Kev Quirk](https://kevquirk.com/), whose steady, consistent posting has encouraged me to keep showing up and publishing here.
* webmention.io by Aaron Parecki, which received this site's webmentions for years and still serves the older ones.
* Bridgy Fed by Ryan Barrett and Anuj Ahooja.
* Bubbles.town for community-ranked blog discovery and the optional per-post vote-count widget.
* TownSquare by Cauê Napier, the open-source live-presence widget that powers the town square.
* Tinylytics by Vincent Ritter, which powers the lightweight analytics, the kudos hearts, and the footer counters.
* [ListenBrainz](https://listenbrainz.org/), which supplies the public playing-now and recent-listen data shown on post pages.
* The [Cover Art Archive](https://coverartarchive.org/), a joint Internet Archive and MusicBrainz project, which supplies available artwork for the Listening card.
* Simple Icons, whose logo set appears on the share buttons under each post.
* Tempest by WeatherFlow, the home weather station behind the Weather page and the source of its forecast, and [WeatherAPI.com](https://www.weatherapi.com/), which supplies its UV index and air quality.
* The [National Weather Service](https://www.weather.gov/), whose public alerts and bulletins appear on the weather card and the Weather page.
* NASA's Lunar Reconnaissance Orbiter team (NASA/GSFC/Arizona State University), whose public-domain photo of the moon's near side is the basis of the moon pictures on the Weather page.
* Dave Winer, whose work on RSS gave the web its feeds and made a site like this one worth following, and Sam Ruby, Mark Nottingham, and Robert Sayre, whose work with the IETF community produced the Atom format this site publishes.
* JSON Feed by Brent Simmons and Manton Reece, the other feed this site publishes.
* The W3C, whose feed and CSS validators supply the official Valid Atom, Valid RSS and Valid CSS buttons, and whose [HTML5 logo](https://www.w3.org/html/logo/) (CC BY 3.0) the shield on my Valid HTML5 button is drawn after.
* Cloudflare Pages for hosting and deployment.
* The wider IndieWeb community for continuing to keep the small web alive. Special mention goes to Manton Reece of Micro.blog and Vincent Ritter of Scribbles.page, whose IndieWeb principles helped guide the structure of this website.
* AI, including ChatGPT, Claude, Codex, and other cloud or local AI models, helps me maintain this site for full transparency, but it does not publish any content that is not made by me. These tools help with theming, maintenance, editing, proofreading, alt text, and feature image creation. But I cannot stress this enough: they make no posts of their own. All posts are mine and mine alone.

</div>
