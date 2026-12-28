// SocialSpec (https://socialspec.org/): three small public files that let a reader show this site as a profile.
//
//   /.well-known/about.md         the About page as Markdown   from content/about.md
//   /.well-known/contact.vcf      name and website only        from author and base_url in config.toml
//   /.well-known/following.opml   the blogs on the blogroll    from templates/partials/blogroll.html
//
//   node tools/socialspec.mjs [public folder]
//
// Runs in the Pages build after the site is built, so every rebuild makes the files again from the
// public sources: nothing is committed and nothing can go stale. Each file stands alone. If a source
// is missing or holds something this tool does not understand, that one file is left out with a
// warning in the build log, and the build goes on: a Blog Poster push is never blocked by this step.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PARTIAL, SKIPPED_CATEGORIES, isOwnSite, readBlogroll } from './blogroll-opml.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

// The only settings used from config.toml. Everything else in it (the social links, the email
// address) is never read, so it cannot end up in a file.
export function siteProfile(toml) {
  const top = toml.split(/^\s*\[/m)[0];
  const setting = (name) => {
    const found = top.match(new RegExp(`^${name}[ \\t]*=[ \\t]*("(?:[^"\\\\\\n]|\\\\.)*")[ \\t]*(?:#.*)?$`, 'm'));
    const value = found ? JSON.parse(found[1]).trim() : '';
    if (!value) throw new Error(`config.toml has no ${name}`);
    return value;
  };
  const url = new URL(setting('base_url'));
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('base_url is not a plain https address');
  return { name: setting('author'), url: url.href };
}

// --- about.md ---

// The About page is Markdown with a few HTML wrappers. Known ones become Markdown or go away. Any
// other HTML, or template code, stops this file rather than being published raw.
export function aboutMarkdown(source, siteUrl) {
  const page = source.match(/^\+\+\+\n([\s\S]*?)\n\+\+\+[ \t]*(?:\n|$)([\s\S]*)$/);
  if (!page) throw new Error('the About page has no front matter');
  const [, front, content] = page;
  if (/^\s*draft\s*=\s*true\b/m.test(front)) throw new Error('the About page is a draft');
  const title = front.split(/^\s*\[/m)[0].match(/^title[ \t]*=[ \t]*("(?:[^"\\\n]|\\.)*")/m);
  const absolute = (link) => new URL(link, siteUrl).href;
  const attribute = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? '';
  let text = content
    .replace(/<!--[\s\S]*?-->/g, '')
    // The age is filled in by a script on the page (static/js/page-about.js); a plain file has none.
    .replace(/<span id="age-display">[^<]*<\/span>-year-old /g, '')
    .replace(/<img\s[^>]*>/g, (tag) => {
      if (!attribute(tag, 'src')) throw new Error('an image on the About page has no address');
      return `![${attribute(tag, 'alt')}](${absolute(attribute(tag, 'src'))})`;
    })
    .replace(/<\/?(?:div|figure|section|p)(?:\s[^>]*)?>/g, '\n')
    // Links and pictures that start with / work only on the site itself.
    .replace(/\]\((\/[^)\s]*)/g, (whole, link) => `](${absolute(link)}`);
  const odd = text.match(/<\/?[a-z][a-z0-9-]*(?:\s[^>]*)?\/?>|<!|<\?|\{[{%#]/i);
  if (odd) throw new Error(`the About page holds something that is not plain Markdown: ${odd[0]}`);
  text = text.split('\n').map((line) => line.replace(/^ {1,3}(?=!\[)/, '').trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw new Error('the About page is empty');
  return `${title ? `# ${JSON.parse(title[1])}\n\n` : ''}${text}\n`;
}

// --- contact.vcf (vCard 4.0, RFC 6350) ---

const escapeText = (text) => text.replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;').replace(/\r\n?|\n/g, '\\n');

// Lines hold at most 75 bytes; a longer one goes on after a line break and a space, never inside a character.
function fold(line) {
  let out = '';
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (bytes + size > 75) { out += '\r\n '; bytes = 1; }
    out += char;
    bytes += size;
  }
  return out;
}

export function contactCard({ name, url }) {
  return ['BEGIN:VCARD', 'VERSION:4.0', `FN:${escapeText(name)}`, `URL:${url}`, 'END:VCARD'].map(fold).join('\r\n') + '\r\n';
}

// --- following.opml ---

// A second lock on an already public list: an address that looks private is left out.
export function looksPrivate(address) {
  let url;
  try { url = new URL(address); } catch { return true; }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return true;
  if (!host.includes('.') || host.startsWith('[') || /^[\d.]+$/.test(host)) return true;
  if (/\.(?:local|localhost|lan|home|internal|arpa|onion)$/.test(host) || /(?:^|\.)home\./.test(host)) return true;
  if ([...url.searchParams.keys()].some((k) => /token|key|auth|secret|sig|pass|pwd|session|user|uid|email/i.test(k))) return true;
  // A long run of mixed letters and digits is how private feeds carry their password.
  const parts = [...url.pathname.split('/'), ...url.searchParams.values()];
  return parts.some((part) => /^(?=.*\d)(?=.*[a-z])[a-z0-9]{20,}$/i.test(part.replace(/\.(?:xml|rss|atom|json)$/i, '').replace(/[-_]/g, part.split(/[-_]/).some((w) => /^[a-z]{3,}$/i.test(w)) ? ' ' : '')));
}

const escapeXml = (text) => text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// One flat list, as in the FollowSpec example, so a simple reader finds every feed. The blogroll's
// headings are kept in the category attribute. Returns { opml, leftOut }.
export function followingOpml(html, { name, url }) {
  const outlines = [];
  const leftOut = [];
  const seen = new Set();
  for (const { category, items } of readBlogroll(html)) {
    if (SKIPPED_CATEGORIES.has(category)) continue;
    for (const item of items) {
      if (looksPrivate(item.xmlUrl) || looksPrivate(item.htmlUrl)) { leftOut.push(item.name); continue; }
      if (isOwnSite(item.htmlUrl) || isOwnSite(item.xmlUrl) || seen.has(item.xmlUrl)) continue;
      seen.add(item.xmlUrl);
      const values = { type: 'rss', text: item.name, title: item.name, xmlUrl: item.xmlUrl, htmlUrl: item.htmlUrl, category: `/${category.replace(/[/,]/g, ' ')}` };
      outlines.push(`    <outline ${Object.entries(values).map(([k, v]) => `${k}="${escapeXml(v)}"`).join(' ')}/>`);
    }
  }
  if (!outlines.length) throw new Error('the blogroll has no feeds');
  const opml = ['<?xml version="1.0" encoding="UTF-8"?>', '<opml version="2.0">', '  <head>',
    `    <title>${escapeXml(`${name}'s followed feeds`)}</title>`, `    <ownerName>${escapeXml(name)}</ownerName>`,
    `    <ownerId>${escapeXml(url)}</ownerId>`, '    <docs>https://opml.org/spec2.opml</docs>', '  </head>', '  <body>',
    ...outlines, '  </body>', '</opml>'].join('\n') + '\n';
  return { opml, leftOut };
}

// --- all three ---

export function writeAll(publicDir, dir = root, warn = (line) => console.warn(line)) {
  const folder = path.join(publicDir, '.well-known');
  const profile = () => siteProfile(read(dir, 'config.toml'));
  const files = {
    'about.md': () => aboutMarkdown(read(dir, 'content/about.md'), profile().url),
    'contact.vcf': () => contactCard(profile()),
    'following.opml': () => {
      const { opml, leftOut } = followingOpml(read(dir, PARTIAL), profile());
      if (leftOut.length) warn(`socialspec: WARNING: left out of following.opml, the address looks private: ${leftOut.join(', ')}`);
      return opml;
    },
  };
  const written = [];
  fs.mkdirSync(folder, { recursive: true });
  for (const [name, make] of Object.entries(files)) {
    const file = path.join(folder, name);
    fs.rmSync(file, { force: true });
    try {
      fs.writeFileSync(file, make());
      written.push(name);
    } catch (error) {
      warn(`socialspec: WARNING: ${name} was left out: ${error.message}`);
    }
  }
  return written;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  try {
    console.log(`socialspec: wrote ${writeAll(path.resolve(process.argv[2] ?? path.join(root, 'public'))).join(', ') || 'nothing'}`);
  } catch (error) {
    console.warn(`socialspec: WARNING: skipped: ${error.message}`);
  }
}
