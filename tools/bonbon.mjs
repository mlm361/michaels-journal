// JOURNAL-BONBON-01: Browsable BonBon Markdown edition of michaelreflects.com.
//
//   node tools/bonbon.mjs [public folder] [repo root]
//
// Runs after `zola build` and reads ONLY the built public/ HTML output plus the four allowlisted
// site fields (title, description, author, base_url) in config.toml. Drafts, private/internal
// folders, and raw/internal front matter are never read and cannot leak.
//
// Generated paths (all non-colliding with existing HTML routes and SocialSpec /.well-known files):
//   /index.md                Markdown home (latest posts, Archive + Notes links)
//   /archive.md              Full published archive (posts + all notes, including expired notes)
//   /notes/index.md          Currently active notes (respects notes.html sticky_note expiry)
//   /<slug>.md               Root-level published post
//   /blog/<slug>.md          Blog published post
//   /notes/<slug>.md         Published note permalink (retained even when expired from /notes/)
//   /.well-known/bonbon.json BonBon site metadata (urlMirrorOf only)
//   /.well-known/toc.opml    BonBon table of contents outline
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { commentEnd, decodeEntities, readTag } from './csp-inline-inventory.mjs';
import { SITE_HOSTS, readRedirects } from './backlinks.mjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOME_POST_LIMIT = 10;
const MANIFEST_MARKER = 'bonbon.manifest.json';

// Protected paths owned by other specs or third-party assets; never overwrite or prune.
const PROTECTED_WELL_KNOWN = new Set([
  '.well-known/about.md',
  '.well-known/contact.vcf',
  '.well-known/following.opml',
  '.well-known/site.standard.publication',
]);

const TYPOGRAPHY = {
  hellip: '...', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', ndash: '-', mdash: '--',
  copy: '(c)', reg: '(R)', trade: '(TM)', deg: '\u00b0', eacute: '\u00e9', egrave: '\u00e8',
  ntilde: '\u00f1', ouml: '\u00f6', uuml: '\u00fc', auml: '\u00e4', ccedil: '\u00e7',
  bull: '*', middot: '\u00b7', laquo: '<<', raquo: '>>', frac12: '1/2', times: 'x',
  euro: 'EUR', pound: 'GBP', cent: 'c', sect: '\u00a7', nbsp: ' ',
};

const decodeText = (text) =>
  decodeEntities(
    text.replace(/&([a-z]+[0-9]*);/gi, (whole, name) => {
      const key = name.toLowerCase();
      return Object.hasOwn(TYPOGRAPHY, key) ? TYPOGRAPHY[key] : whole;
    }),
  );

const attr = (tag, name) => tag?.attrs?.find((a) => a.name === name)?.value;
const hasClass = (tag, cls) => (attr(tag, 'class') ?? '').split(/\s+/).includes(cls);

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);
const SKIP_SUBTREE_TAGS = new Set(['script', 'style', 'noscript', 'svg', 'button', 'form', 'template', 'iframe']);

export function readSiteMeta(toml) {
  const top = toml.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/^\s*\[/m)[0];
  const setting = (name) => {
    const found = top.match(new RegExp(`^${name}[ \\t]*=[ \\t]*("(?:[^"\\\\\\n]|\\\\.)*")[ \\t]*(?:#.*)?$`, 'm'));
    return found ? JSON.parse(found[1]).trim() : '';
  };
  const baseUrl = setting('base_url');
  const title = setting('title') || "Michael's Journal";
  const description = setting('description') || '';
  const author = setting('author') || 'Michael Mitchell';
  const parsed = new URL(baseUrl);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error('config.toml base_url must be a plain https URL');
  }
  return {
    baseUrl: parsed.origin + parsed.pathname.replace(/\/+$/, ''),
    title,
    description,
    author,
    rssUrl: `${parsed.origin}/rss.xml`,
  };
}

export function normalizeSitePath(pathname) {
  let p = pathname;
  try { p = decodeURIComponent(p); } catch { /* keep as written */ }
  p = p.replace(/\/index\.html$/i, '/').replace(/\/{2,}/g, '/');
  if (!p.startsWith('/')) p = `/${p}`;
  return p.endsWith('/') ? p : `${p}/`;
}

export function resolveSitePath(href, pageUrl, baseUrl) {
  let url;
  try { url = new URL(href.trim(), pageUrl || `${baseUrl}/`); } catch { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  const baseHost = new URL(baseUrl).hostname;
  if (!SITE_HOSTS.has(url.hostname) && url.hostname !== baseHost) return null;
  return normalizeSitePath(url.pathname);
}

export function htmlRouteToMdRelPath(sitePath) {
  const norm = normalizeSitePath(sitePath);
  if (norm === '/') return 'index.md';
  if (norm === '/archive/') return 'archive.md';
  if (norm === '/notes/') return 'notes/index.md';
  const trimmed = norm.replace(/^\/+|\/+$/g, '');
  if (!trimmed || trimmed.includes('..') || trimmed.startsWith('.well-known')) {
    throw new Error(`Refusing unsafe BonBon route: ${sitePath}`);
  }
  return `${trimmed}.md`;
}

export function relativeMdHref(fromRelMd, toRelMd) {
  const fromDir = path.posix.dirname(fromRelMd);
  let rel = path.posix.relative(fromDir === '.' ? '' : fromDir, toRelMd);
  if (!rel) rel = path.posix.basename(toRelMd);
  return rel;
}

export function formatRfc822(isoDate) {
  if (!isoDate) return '';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toUTCString();
}

function yamlQuote(value) {
  return JSON.stringify(String(value ?? '').replace(/\r\n?|\n/g, ' ').trim());
}

export function buildFrontMatter(fields) {
  const lines = ['---'];
  for (const [key, val] of Object.entries(fields)) {
    if (val === undefined || val === null || val === '') continue;
    if (key === 'source' && typeof val === 'object') {
      lines.push('source:');
      if (val.url) lines.push(`  url: ${yamlQuote(val.url)}`);
      if (val.title) lines.push(`  title: ${yamlQuote(val.title)}`);
    } else {
      lines.push(`${key}: ${yamlQuote(val)}`);
    }
  }
  lines.push('---');
  return lines.join('\n');
}

function escapeMdLinkText(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/</g, '&lt;')
    .replace(/(?<!\\)([[\]])/g, '\\$1')
    .replace(/\{\{/g, '\\{\\{')
    .replace(/\}\}/g, '\\}\\}');
}

function escapeMdAlt(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/</g, '&lt;')
    .replace(/(?<!\\)([[\]])/g, '\\$1')
    .replace(/\{\{/g, '\\{\\{')
    .replace(/\}\}/g, '\\}\\}');
}

function stripStrayTemplateText(text) {
  return String(text ?? '')
    .replace(/\{%[\s\S]*?%\}/g, '')
    .replace(/\{\{(?!\s*page\.[a-zA-Z0-9_.]+\s*\}\})[\s\S]*?\}\}/g, '');
}

function escapeMarkdownText(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/([[\]])/g, '\\$1')
    .replace(/\{\{/g, '\\{\\{')
    .replace(/\}\}/g, '\\}\\}');
}

function splitOuterSpace(text) {
  const str = String(text ?? '');
  const lead = /^\s/.test(str) ? ' ' : '';
  const trail = /\s$/.test(str) ? ' ' : '';
  return { lead, core: str.trim(), trail };
}

function longestBacktickRun(text) {
  let max = 0;
  for (const m of String(text ?? '').matchAll(/`+/g)) {
    if (m[0].length > max) max = m[0].length;
  }
  return max;
}

function safeHref(raw, pageUrl, baseUrl) {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /^(?:javascript|vbscript|data):/i.test(trimmed)) return null;
  if (trimmed.startsWith('#')) return trimmed;
  try {
    const resolved = new URL(trimmed, pageUrl || `${baseUrl}/`);
    if (!/^(?:https?|mailto):$/i.test(resolved.protocol)) return null;
    return resolved.href;
  } catch {
    return null;
  }
}

function embedFallback(src, title, pageUrl, baseUrl) {
  const resolved = safeHref(src, pageUrl, baseUrl);
  if (!resolved) return '';
  const cleanTitle = (title || '').replace(/\s+/g, ' ').trim();
  const yt = resolved.match(/(?:youtube\.com|youtube-nocookie\.com)\/(?:embed|v)\/([A-Za-z0-9_-]{6,})/);
  if (yt) {
    const watchUrl = `https://www.youtube.com/watch?v=${yt[1]}`;
    const genericYt = !cleanTitle || /^youtube(\s+video(\s+player)?)?$/i.test(cleanTitle);
    const label = genericYt ? 'Watch video on YouTube' : `Watch on YouTube: ${escapeMdLinkText(cleanTitle)}`;
    return `[${label}](${watchUrl})`;
  }
  const pt = resolved.match(/^(https?:\/\/[^/]+)\/videos\/embed\/([A-Za-z0-9_-]+)/);
  if (pt) {
    const watchUrl = `${pt[1]}/videos/watch/${pt[2]}`;
    const label = cleanTitle ? `Watch video: ${escapeMdLinkText(cleanTitle)}` : 'Watch embedded video';
    return `[${label}](${watchUrl})`;
  }
  const label = cleanTitle ? `Embedded content: ${escapeMdLinkText(cleanTitle)}` : 'View embedded content';
  return `[${label}](${resolved})`;
}

// Parse an HTML fragment into a lightweight DOM tree so nested grids, figures, lists, quotes,
// tables, code blocks, and embeds convert cleanly into pure BonBon Markdown.
function parseHtmlFragment(html) {
  const root = { type: 'root', children: [] };
  const stack = [root];
  let i = 0;

  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      const text = decodeText(html.slice(i));
      if (text) stack[stack.length - 1].children.push({ type: 'text', text });
      break;
    }
    if (lt > i) {
      const text = decodeText(html.slice(i, lt));
      if (text) stack[stack.length - 1].children.push({ type: 'text', text });
    }
    if (html.startsWith('<!--', lt)) {
      i = commentEnd(html, lt);
      continue;
    }
    if (/^<\/[a-z]/i.test(html.slice(lt, lt + 3))) {
      const tag = readTag(html, lt + 1);
      const name = tag.name;
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].name === name) {
          stack.length = s;
          break;
        }
      }
      i = tag.end;
      continue;
    }
    if (/^<[a-z]/i.test(html.slice(lt, lt + 2))) {
      const tag = readTag(html, lt);
      const node = { type: 'element', name: tag.name, tag, children: [] };
      stack[stack.length - 1].children.push(node);
      i = tag.end;
      const selfClosing = html.slice(lt, tag.end).trimEnd().endsWith('/>');
      if (tag.name === 'script' || tag.name === 'style') {
        const close = html.slice(i).search(new RegExp(`</${tag.name}[\\s/>]`, 'i'));
        i = close === -1 ? html.length : i + close;
      } else if (!VOID_TAGS.has(tag.name) && !selfClosing) {
        stack.push(node);
      }
      continue;
    }
    if (/^<[!?]/.test(html.slice(lt, lt + 2))) {
      const gt = html.indexOf('>', lt);
      i = gt === -1 ? html.length : gt + 1;
      continue;
    }
    stack[stack.length - 1].children.push({ type: 'text', text: '<' });
    i = lt + 1;
  }
  return root;
}

function collectPlainText(node) {
  if (!node) return '';
  if (node.type === 'text') return node.text;
  if (node.type === 'element' && (SKIP_SUBTREE_TAGS.has(node.name) || node.name === 'data')) return '';
  return (node.children || []).map(collectPlainText).join('');
}

function findFirst(node, predicate) {
  if (!node) return null;
  if (predicate(node)) return node;
  for (const child of node.children || []) {
    const hit = findFirst(child, predicate);
    if (hit) return hit;
  }
  return null;
}

function findAll(node, predicate, out = []) {
  if (!node) return out;
  if (predicate(node)) out.push(node);
  for (const child of node.children || []) findAll(child, predicate, out);
  return out;
}

function rewriteLinkTarget(rawHref, ctx) {
  if (!rawHref) return null;
  const trimmed = rawHref.trim();
  if (!trimmed || /[<>]/.test(trimmed) || /^(?:javascript|vbscript|data):/i.test(trimmed)) return null;
  if (trimmed.startsWith('#')) return trimmed;
  let url;
  try { url = new URL(trimmed, ctx.pageUrl); } catch { return null; }
  if (!/^(?:https?|mailto):$/i.test(url.protocol)) return null;

  if (/^https?:$/i.test(url.protocol)) {
    const sitePath = resolveSitePath(url.href, ctx.pageUrl, ctx.baseUrl);
    if (sitePath) {
      let target = sitePath;
      for (let hops = 0; hops < 5 && !ctx.mdRoutes.has(target) && ctx.redirects.has(target); hops++) {
        target = ctx.redirects.get(target);
      }
      if (ctx.mdRoutes.has(target)) {
        const rel = relativeMdHref(ctx.fromRelMd, ctx.mdRoutes.get(target));
        return url.hash ? `${rel}${url.hash}` : rel;
      }
    }
  }
  return url.href;
}

function renderPhotoGrid(node, ctx) {
  const blocks = [];
  const links = findAll(node, (n) => n.type === 'element' && n.name === 'a' && attr(n.tag, 'data-pg-open') !== undefined);
  if (links.length) {
    for (const link of links) {
      const img = findFirst(link, (n) => n.type === 'element' && n.name === 'img');
      const rawUrl = attr(link.tag, 'href') || attr(img?.tag, 'src') || '';
      const url = safeHref(rawUrl, ctx.pageUrl, ctx.baseUrl);
      if (!url) continue;
      const alt = decodeText(attr(link.tag, 'data-alt') || attr(img?.tag, 'alt') || '');
      const caption = decodeText(attr(link.tag, 'data-caption') || '').trim();
      blocks.push(caption && caption !== alt ? `![${escapeMdAlt(alt)}](${url})\n\n*${escapeMarkdownText(caption)}*` : `![${escapeMdAlt(alt || caption)}](${url})`);
    }
    return blocks.length ? `\n\n${blocks.join('\n\n')}\n\n` : '';
  }
  const imgs = findAll(node, (n) => n.type === 'element' && n.name === 'img');
  for (const img of imgs) {
    const url = safeHref(attr(img.tag, 'src'), ctx.pageUrl, ctx.baseUrl);
    if (!url) continue;
    const alt = decodeText(attr(img.tag, 'alt') || '');
    blocks.push(`![${escapeMdAlt(alt)}](${url})`);
  }
  return blocks.length ? `\n\n${blocks.join('\n\n')}\n\n` : '';
}

function renderTable(node, ctx) {
  const rows = findAll(node, (n) => n.type === 'element' && n.name === 'tr');
  if (!rows.length) return '';
  const matrix = rows
    .map((tr) =>
      (tr.children || [])
        .filter((c) => c.type === 'element' && (c.name === 'th' || c.name === 'td'))
        .map((cell) => renderInlineChildren(cell, ctx).replace(/\s*\n+\s*/g, ' ').replace(/\|/g, '\\|').trim()),
    )
    .filter((r) => r.length > 0);
  if (!matrix.length) return '';
  const cols = Math.max(...matrix.map((r) => r.length));
  const pad = (r) => [...r, ...Array(Math.max(0, cols - r.length)).fill('')];
  const header = pad(matrix[0]);
  const sep = header.map(() => '---');
  const body = matrix.slice(1).map(pad);
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...body.map((r) => `| ${r.join(' | ')} |`),
  ];
  return `\n\n${lines.join('\n')}\n\n`;
}

function renderList(node, ctx, depth = 0) {
  const ordered = node.name === 'ol';
  const items = (node.children || []).filter((c) => c.type === 'element' && c.name === 'li');
  const lines = [];
  const indent = '  '.repeat(depth);
  items.forEach((li, idx) => {
    const marker = ordered ? `${idx + 1}. ` : '- ';
    const parts = [];
    const nested = [];
    for (const child of li.children || []) {
      if (child.type === 'element' && (child.name === 'ul' || child.name === 'ol')) {
        nested.push(renderList(child, ctx, depth + 1));
      } else {
        parts.push(renderNode(child, ctx, depth));
      }
    }
    const text = parts.join('').replace(/\n{2,}/g, '\n').trim();
    if (text) {
      const itemLines = text.split('\n');
      lines.push(`${indent}${marker}${itemLines[0]}`);
      for (const cont of itemLines.slice(1)) {
        lines.push(`${indent}  ${cont}`);
      }
    }
    for (const sub of nested) {
      if (sub.trim()) lines.push(sub.replace(/^\n+|\n+$/g, ''));
    }
  });
  return lines.length ? `\n\n${lines.join('\n')}\n\n` : '';
}

const MEDIA_EMBED_TAGS = new Set(['img', 'iframe', 'video', 'audio', 'object', 'embed']);

function hasMediaDescendant(node) {
  return Boolean(findFirst(node, (n) => n !== node && n.type === 'element' && MEDIA_EMBED_TAGS.has(n.name)));
}

function collectAnchorSegments(node, ctx, segments) {
  for (const child of node.children || []) {
    if (child.type === 'element' && MEDIA_EMBED_TAGS.has(child.name)) {
      const rendered = renderNode(child, ctx, 0).trim();
      if (rendered) segments.push({ kind: 'media', text: rendered });
    } else if (child.type === 'element' && hasMediaDescendant(child)) {
      collectAnchorSegments(child, ctx, segments);
    } else {
      const rendered = renderNode(child, ctx, 0);
      if (rendered) segments.push({ kind: 'text', text: rendered });
    }
  }
}

function renderInlineChildren(node, ctx) {
  return (node.children || []).map((c) => renderNode(c, ctx, 0)).join('');
}

function renderNode(node, ctx, depth = 0) {
  if (!node) return '';
  if (node.type === 'text') {
    const cleaned = stripStrayTemplateText(node.text).replace(/[ \t]+/g, ' ');
    return escapeMarkdownText(cleaned);
  }
  if (node.type === 'root') {
    return (node.children || []).map((c) => renderNode(c, ctx, depth)).join('');
  }

  const name = node.name;
  if (name === 'script' || name === 'style' || name === 'noscript' || name === 'svg' || name === 'button' || name === 'form' || name === 'input' || name === 'template') {
    return '';
  }
  if (name === 'data') return '';
  if (attr(node.tag, 'data-pg-lightbox') !== undefined) return '';
  if (attr(node.tag, 'data-pg-grid') !== undefined) return renderPhotoGrid(node, ctx);
  if (hasClass(node.tag, 'mf2-hidden') || hasClass(node.tag, 'sr-only')) return '';

  if (name === 'iframe') {
    const fb = embedFallback(attr(node.tag, 'src'), attr(node.tag, 'title'), ctx.pageUrl, ctx.baseUrl);
    return fb ? `\n\n${fb}\n\n` : '';
  }
  if (name === 'object') {
    const params = findAll(node, (n) => n.type === 'element' && n.name === 'param');
    const movieParam = params.find((p) => /^(?:movie|src)$/i.test((attr(p.tag, 'name') || '').trim()));
    const nestedEmbed = findFirst(node, (n) => n.type === 'element' && n.name === 'embed' && attr(n.tag, 'src'));
    const rawUrl = attr(node.tag, 'data') || attr(movieParam?.tag, 'value') || attr(nestedEmbed?.tag, 'src');
    const title = attr(node.tag, 'title') || attr(nestedEmbed?.tag, 'title');
    const fb = embedFallback(rawUrl, title, ctx.pageUrl, ctx.baseUrl);
    if (fb) return `\n\n${fb}\n\n`;
    const inner = renderInlineChildren(node, ctx).trim();
    return inner ? `\n\n${inner}\n\n` : '';
  }
  if (name === 'embed') {
    const fb = embedFallback(attr(node.tag, 'src'), attr(node.tag, 'title'), ctx.pageUrl, ctx.baseUrl);
    return fb ? `\n\n${fb}\n\n` : '';
  }
  if (name === 'video') {
    const source = findFirst(node, (n) => n.type === 'element' && n.name === 'source' && attr(n.tag, 'src'));
    const rawSrc = attr(node.tag, 'src') || attr(source?.tag, 'src');
    const src = safeHref(rawSrc, ctx.pageUrl, ctx.baseUrl);
    const poster = safeHref(attr(node.tag, 'poster'), ctx.pageUrl, ctx.baseUrl);
    const bits = [];
    if (poster) bits.push(`![Video preview](${poster})`);
    if (src) bits.push(`[Watch video](${src})`);
    return bits.length ? `\n\n${bits.join('\n\n')}\n\n` : '';
  }
  if (name === 'audio') {
    const source = findFirst(node, (n) => n.type === 'element' && n.name === 'source' && attr(n.tag, 'src'));
    const src = safeHref(attr(node.tag, 'src') || attr(source?.tag, 'src'), ctx.pageUrl, ctx.baseUrl);
    return src ? `\n\n[Listen to audio](${src})\n\n` : '';
  }
  if (name === 'img') {
    const src = safeHref(attr(node.tag, 'src'), ctx.pageUrl, ctx.baseUrl);
    if (!src) return '';
    const alt = decodeText(attr(node.tag, 'alt') || '');
    return `![${escapeMdAlt(alt)}](${src})`;
  }
  if (name === 'figure') {
    const imgs = findAll(node, (n) => n.type === 'element' && n.name === 'img');
    const cap = findFirst(node, (n) => n.type === 'element' && n.name === 'figcaption');
    if (imgs.length) {
      const renderedImgs = [];
      for (const img of imgs) {
        const src = safeHref(attr(img.tag, 'src'), ctx.pageUrl, ctx.baseUrl);
        if (!src) continue;
        const alt = decodeText(attr(img.tag, 'alt') || '');
        renderedImgs.push({ src, alt, md: `![${escapeMdAlt(alt)}](${src})` });
      }
      const capText = cap ? renderInlineChildren(cap, ctx).replace(/\s+/g, ' ').trim() : '';
      if (renderedImgs.length) {
        if (renderedImgs.length === 1 && capText && !renderedImgs[0].alt) {
          return `\n\n![${escapeMdAlt(capText)}](${renderedImgs[0].src})\n\n`;
        }
        const imgMd = renderedImgs.map((r) => r.md).join('\n\n');
        if (capText && !(renderedImgs.length === 1 && capText === renderedImgs[0].alt)) {
          return `\n\n${imgMd}\n\n*${capText}*\n\n`;
        }
        return `\n\n${imgMd}\n\n`;
      }
    }
    const inner = renderInlineChildren(node, ctx).trim();
    return inner ? `\n\n${inner}\n\n` : '';
  }
  if (name === 'a') {
    const href = rewriteLinkTarget(attr(node.tag, 'href'), ctx);
    if (hasMediaDescendant(node)) {
      const segments = [];
      collectAnchorSegments(node, ctx, segments);
      const out = [];
      let textBuf = '';
      const flushText = () => {
        const clean = textBuf.replace(/\s+/g, ' ').trim();
        textBuf = '';
        if (!clean) return;
        out.push(href ? `[${clean}](${href})` : clean); // already escaped by renderNode
      };
      for (const seg of segments) {
        if (seg.kind === 'media') {
          flushText();
          out.push(seg.text);
        } else {
          textBuf += seg.text;
        }
      }
      flushText();
      return out.join('\n\n');
    }
    const rawInner = renderInlineChildren(node, ctx);
    const { lead, core, trail } = splitOuterSpace(rawInner);
    if (!href) return rawInner;
    if (!core) return lead || trail ? ' ' : '';
    return `${lead}[${core.replace(/\s+/g, ' ')}](${href})${trail}`; // already escaped by renderNode
  }
  if (/^h[1-6]$/.test(name)) {
    const level = Math.min(6, Math.max(2, Number(name[1]) + 1)); // Body headings stay below page H1
    const text = renderInlineChildren(node, ctx).replace(/\s+/g, ' ').trim();
    return text ? `\n\n${'#'.repeat(level)} ${text}\n\n` : '';
  }
  if (name === 'p') {
    const text = renderInlineChildren(node, ctx).trim();
    return text ? `\n\n${text}\n\n` : '';
  }
  if (name === 'br') return '  \n';
  if (name === 'hr') return '\n\n---\n\n';
  if (name === 'strong' || name === 'b') {
    const { lead, core, trail } = splitOuterSpace(renderInlineChildren(node, ctx));
    return core ? `${lead}**${core}**${trail}` : (lead || trail ? ' ' : '');
  }
  if (name === 'em' || name === 'i') {
    const { lead, core, trail } = splitOuterSpace(renderInlineChildren(node, ctx));
    return core ? `${lead}*${core}*${trail}` : (lead || trail ? ' ' : '');
  }
  if (name === 'del' || name === 's') {
    const { lead, core, trail } = splitOuterSpace(renderInlineChildren(node, ctx));
    return core ? `${lead}~~${core}~~${trail}` : (lead || trail ? ' ' : '');
  }
  if (name === 'pre') {
    const code = findFirst(node, (n) => n.type === 'element' && n.name === 'code');
    const raw = collectPlainText(code || node).replace(/^\n+|\n+$/g, '');
    const cls = attr(code?.tag, 'class') || '';
    const langMatch = cls.match(/language-([a-z0-9_+-]+)/i);
    const lang = langMatch ? langMatch[1] : '';
    const fence = '`'.repeat(Math.max(3, longestBacktickRun(raw) + 1));
    return `\n\n${fence}${lang}\n${raw}\n${fence}\n\n`;
  }
  if (name === 'code') {
    const raw = collectPlainText(node).replace(/\s+/g, ' ').trim();
    if (!raw) return '';
    const ticks = '`'.repeat(longestBacktickRun(raw) + 1);
    const needsPad = raw.startsWith('`') || raw.endsWith('`') || (ticks.length > 1 && (raw.startsWith(' ') || raw.endsWith(' ')));
    return needsPad ? `${ticks} ${raw} ${ticks}` : `${ticks}${raw}${ticks}`;
  }
  if (name === 'blockquote') {
    const inner = renderInlineChildren(node, ctx).replace(/^\n+|\n+$/g, '').trim();
    if (!inner) return '';
    const quoted = inner.split('\n').map((l) => (l.trim() ? `> ${l}` : '>')).join('\n');
    return `\n\n${quoted}\n\n`;
  }
  if (name === 'ul' || name === 'ol') return renderList(node, ctx, depth);
  if (name === 'table') return renderTable(node, ctx);
  if (name === 'details') {
    const summary = findFirst(node, (n) => n.type === 'element' && n.name === 'summary');
    const sumText = summary ? renderInlineChildren(summary, ctx).trim() : '';
    const rest = (node.children || []).filter((c) => c !== summary).map((c) => renderNode(c, ctx, depth)).join('').trim();
    const out = [sumText ? `**${sumText}**` : '', rest].filter(Boolean).join('\n\n');
    return out ? `\n\n${out}\n\n` : '';
  }
  if (name === 'sup' && (hasClass(node.tag, 'footnote-reference') || hasClass(node.tag, 'footnote-definition-label'))) {
    const label = collectPlainText(node).trim();
    return label ? `[${label}]` : '';
  }
  if (name === 'div' || name === 'section' || name === 'article' || name === 'aside' || name === 'header' || name === 'footer' || name === 'main') {
    const inner = renderInlineChildren(node, ctx).trim();
    return inner ? `\n\n${inner}\n\n` : '';
  }
  return renderInlineChildren(node, ctx);
}

export function htmlToBonbonMarkdown(html, ctx) {
  const tree = parseHtmlFragment(html);
  let md = renderNode(tree, ctx, 0);
  md = md
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return md;
}

// Extract the rendered .e-content HTML slice, title, date, description, and canonical URL
// from a Zola-built post or note page in public/.
export function extractBuiltEntry(html, fallbackSitePath, baseUrl) {
  if (!html.includes('data-post-url=')) return null;
  if (html.includes('/js/alias-redirect.js')) return null;

  const urlMatch = html.match(/data-post-url="([^"]+)"/);
  const canonicalUrl = urlMatch ? decodeEntities(urlMatch[1]) : `${baseUrl}${fallbackSitePath}`;
  const sitePath = resolveSitePath(canonicalUrl, canonicalUrl, baseUrl) || normalizeSitePath(fallbackSitePath);

  const titleAttrMatch = html.match(/data-post-title="([^"]*)"/);
  const rawTitle = titleAttrMatch ? decodeText(titleAttrMatch[1]).trim() : '';

  const dateMatch = html.match(/<time\b[^>]*class="[^"]*\bdt-published\b[^"]*"[^>]*datetime="([^"]+)"/i)
    || html.match(/datetime="([^"]+)"[^>]*class="[^"]*\bdt-published\b/i);
  const isoDate = dateMatch ? decodeEntities(dateMatch[1]).trim() : '';

  const descAttrMatch = html.match(/data-description="([^"]*)"/);
  const metaDescMatch = html.match(/<meta\s+name="description"\s+content="([^"]*)"/i);
  const description = decodeText((descAttrMatch?.[1] || metaDescMatch?.[1] || '')).trim();

  const thumbMatch = html.match(/data-thumbnail="([^"]*)"/);
  const image = thumbMatch ? decodeEntities(thumbMatch[1]).trim() : '';

  // Locate the <div class="...e-content..."> slice ending before post-share / iw-post-cards / post-response.
  const startMatch = html.match(/<div\b[^>]*class="[^"]*\be-content\b[^"]*"[^>]*>/i);
  if (!startMatch) return null;
  const contentStart = startMatch.index + startMatch[0].length;
  // Walk nested <div> depth so unbalanced old markup still stops cleanly at share cards.
  let pos = contentStart;
  let divDepth = 1;
  let contentEnd = html.length;
  const stopRe = /<(?:\!--|\s*div\b|\s*\/\s*div\b|\s*section\b[^>]*class="[^"]*\biw-post-cards\b)/gi;
  stopRe.lastIndex = contentStart;
  while (pos < html.length) {
    const m = stopRe.exec(html);
    if (!m) break;
    const tok = m[0];
    if (tok.startsWith('<!--')) {
      stopRe.lastIndex = commentEnd(html, m.index);
      continue;
    }
    const gt = html.indexOf('>', m.index);
    const fullTag = gt === -1 ? tok : html.slice(m.index, gt + 1);
    if (/iw-post-cards|post-share|post-response/i.test(fullTag)) {
      contentEnd = m.index;
      break;
    }
    if (/^<\s*\/\s*div/i.test(tok)) {
      divDepth -= 1;
      if (divDepth === 0) {
        contentEnd = m.index;
        break;
      }
    } else if (/^<\s*div/i.test(tok)) {
      divDepth += 1;
    }
    pos = gt === -1 ? html.length : gt + 1;
    stopRe.lastIndex = pos;
  }

  const contentHtml = html.slice(contentStart, contentEnd);
  const isNote = sitePath.startsWith('/notes/');
  return {
    sitePath,
    canonicalUrl,
    rawTitle,
    isoDate,
    description,
    image,
    isNote,
    contentHtml,
  };
}

// Parse built public/archive/index.html to capture the exact Archive visibility, order, and
// human-readable link labels (including titleless_label for untitled posts/notes).
export function parseBuiltArchive(archiveHtml, baseUrl) {
  const entries = [];
  const liRe = /<li\s+class="archive-entry"[^>]*>([\s\S]*?)<\/li>/gi;
  let m;
  while ((m = liRe.exec(archiveHtml)) !== null) {
    const block = m[1];
    const dateLink = block.match(/<a\s+class="archive-date-link"\s+href="([^"]+)"/i);
    if (!dateLink) continue;
    const href = decodeEntities(dateLink[1]);
    const sitePath = resolveSitePath(href, `${baseUrl}/archive/`, baseUrl);
    if (!sitePath) continue;
    const timeMatch = block.match(/<time\s+datetime="([^"]+)"/i);
    const dateStr = timeMatch ? timeMatch[1].trim() : '';
    const anchors = [...block.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
    const labelHtml = anchors.length >= 2 ? anchors[1][2] : '';
    const cleanedLabel = decodeText(
      labelHtml
        .replace(/<span[^>]*class="[^"]*(?:sr-only|archive-note-marker|archive-note-tag|archive-untitled-marker)[^"]*"[^>]*>[\s\S]*?<\/span>/gi, '')
        .replace(/<[^>]+>/g, ''),
    ).replace(/\s+/g, ' ').trim();
    const isUntitled = /archive-excerpt-link/i.test(block);
    const isNote = sitePath.startsWith('/notes/') || /archive-note-tag/i.test(block);
    entries.push({ sitePath, dateStr, archiveLabel: cleanedLabel, isUntitled, isNote });
  }
  return entries;
}

// Parse built public/notes/index.html to capture ONLY currently active (non-expired) notes.
export function parseBuiltActiveNotes(notesHtml, baseUrl) {
  const active = [];
  const artRe = /<article\b[^>]*class="[^"]*\bnote-item\b[^"]*"[^>]*>([\s\S]*?)<\/article>/gi;
  let m;
  while ((m = artRe.exec(notesHtml)) !== null) {
    const link = m[1].match(/<a\s+class="u-url u-uid"\s+href="([^"]+)"/i)
      || m[1].match(/<a\s+href="([^"]+)"\s+class="note-permalink"/i);
    if (!link) continue;
    const sp = resolveSitePath(decodeEntities(link[1]), `${baseUrl}/notes/`, baseUrl);
    if (sp) active.push(sp);
  }
  return active;
}

function collectAliasRedirects(publicDir, baseUrl) {
  const map = new Map();
  const redirectsFile = path.join(publicDir, '_redirects');
  if (fs.existsSync(redirectsFile)) {
    for (const [k, v] of readRedirects(fs.readFileSync(redirectsFile, 'utf8'))) {
      map.set(k, v);
    }
  }
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'vendor' || entry.name === '.well-known') continue;
        walk(full);
      } else if (entry.name === 'index.html') {
        const html = fs.readFileSync(full, 'utf8');
        const alias = html.match(/<script src="\/js\/alias-redirect\.js" data-target="([^"]+)"/);
        if (alias) {
          const from = normalizeSitePath('/' + path.relative(publicDir, dir).split(path.sep).join('/'));
          const to = resolveSitePath(decodeEntities(alias[1]), `${baseUrl}${from}`, baseUrl);
          if (to) map.set(from, to);
        }
      }
    }
  };
  walk(publicDir);
  return map;
}

function isPlaceholderTitle(title) {
  const t = (title || '').trim().toLowerCase();
  return !t || t === 'untitled' || t === '(no title)' || t === '(untitled)';
}

function deriveDisplayTitle(entry, archiveInfo, bodyMd) {
  if (!isPlaceholderTitle(entry.rawTitle)) return entry.rawTitle.trim();
  if (archiveInfo?.archiveLabel && !isPlaceholderTitle(archiveInfo.archiveLabel)) {
    return archiveInfo.archiveLabel;
  }
  if (entry.description) {
    const clean = entry.description.replace(/\s+/g, ' ').trim();
    if (clean) return clean.length > 100 ? `${clean.slice(0, 97).trimEnd()}...` : clean;
  }
  const plain = bodyMd
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*_`~-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain) return plain.length > 100 ? `${plain.slice(0, 97).trimEnd()}...` : plain;
  const day = (archiveInfo?.dateStr || entry.isoDate || '').slice(0, 10) || 'undated';
  return entry.isNote ? `Note from ${day}` : `Untitled post from ${day}`;
}

function plainExcerpt(entry, bodyMd, maxLen = 200) {
  const fromDesc = Boolean(entry.description);
  const source = entry.description || bodyMd
    .replace(/`{3,}[\s\S]*?`{3,}/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`~>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const clean = source.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const cut = clean.length > maxLen ? `${clean.slice(0, maxLen - 3).trimEnd()}...` : clean;
  return fromDesc ? escapeMarkdownText(cut) : cut;
}

function formatMonthYear(dateValue) {
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const raw = String(dateValue || '').trim();
  const ymd = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) {
    const year = ymd[1];
    const monthIdx = Number(ymd[2]) - 1;
    const dayNum = Number(ymd[3]);
    if (monthIdx >= 0 && monthIdx < 12 && dayNum >= 1 && dayNum <= 31) {
      return {
        year,
        month: `${months[monthIdx]} ${year}`,
        shortDay: `${shortMonths[monthIdx]} ${String(dayNum).padStart(2, '0')}`,
      };
    }
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return { year: 'Undated', month: 'Undated', shortDay: '' };
  const year = String(d.getUTCFullYear());
  const month = `${months[d.getUTCMonth()]} ${year}`;
  const shortDay = `${shortMonths[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, '0')}`;
  return { year, month, shortDay };
}

const escapeXml = (text) =>
  String(text ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function buildTocOpml(site, records) {
  const years = new Map();
  for (const rec of records) {
    const { year, month } = formatMonthYear(rec.arch?.dateStr || rec.isoDate);
    if (!years.has(year)) years.set(year, new Map());
    const mMap = years.get(year);
    if (!mMap.has(month)) mMap.set(month, []);
    mMap.get(month).push(rec);
  }
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    `    <title>${escapeXml(`${site.title} (Markdown edition)`)}</title>`,
    `    <ownerName>${escapeXml(site.author)}</ownerName>`,
    `    <ownerId>${escapeXml(`${site.baseUrl}/`)}</ownerId>`,
    '  </head>',
    '  <body>',
    `    <outline text="${escapeXml(site.title)}" url="${escapeXml(`${site.baseUrl}/index.md`)}" />`,
    `    <outline text="Archive" url="${escapeXml(`${site.baseUrl}/archive.md`)}" />`,
    `    <outline text="Notes" url="${escapeXml(`${site.baseUrl}/notes/index.md`)}" />`,
  ];
  for (const [year, mMap] of years) {
    lines.push(`    <outline text="${escapeXml(year)}">`);
    for (const [month, items] of mMap) {
      lines.push(`      <outline text="${escapeXml(month)}">`);
      for (const rec of items) {
        lines.push(`        <outline text="${escapeXml(rec.displayTitle)}" url="${escapeXml(`${site.baseUrl}/${rec.mdRelPath}`)}" />`);
      }
      lines.push('      </outline>');
    }
    lines.push('    </outline>');
  }
  lines.push('  </body>', '</opml>');
  return lines.join('\n') + '\n';
}

function pruneStaleGeneratedFiles(publicDir, keepRelPaths) {
  // Remove any previously generated BonBon .md files outside vendor/ and .well-known/ that are
  // no longer part of the current build, without touching files we just wrote (avoids Windows
  // DELETE_PENDING EPERM races when rebuilding in place).
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(publicDir, full).split(path.sep).join('/');
      if (entry.isDirectory()) {
        if (rel === 'vendor' || rel === '.well-known') continue;
        walk(full);
      } else if (entry.name.endsWith('.md') && !keepRelPaths.has(rel)) {
        fs.rmSync(full, { force: true });
      }
    }
  };
  walk(publicDir);
}

export function generateBonbon(publicDir, repoRoot = DEFAULT_ROOT) {
  const pub = path.resolve(publicDir);
  const root = path.resolve(repoRoot);
  if (!fs.existsSync(pub)) throw new Error(`public directory not found: ${pub}`);

  const site = readSiteMeta(fs.readFileSync(path.join(root, 'config.toml'), 'utf8'));
  const archiveHtmlPath = path.join(pub, 'archive', 'index.html');
  if (!fs.existsSync(archiveHtmlPath)) {
    throw new Error('public/archive/index.html not found; run zola build first');
  }

  const archiveEntries = parseBuiltArchive(fs.readFileSync(archiveHtmlPath, 'utf8'), site.baseUrl);
  const notesIndexPath = path.join(pub, 'notes', 'index.html');
  const activeNotePaths = fs.existsSync(notesIndexPath)
    ? parseBuiltActiveNotes(fs.readFileSync(notesIndexPath, 'utf8'), site.baseUrl)
    : [];
  const activeNoteSet = new Set(activeNotePaths);
  const redirects = collectAliasRedirects(pub, site.baseUrl);

  // Build route table and detect any URL/path collisions before emitting anything.
  const mdRoutes = new Map([
    ['/', 'index.md'],
    ['/archive/', 'archive.md'],
    ['/notes/', 'notes/index.md'],
  ]);
  const usedRelPaths = new Set(['index.md', 'archive.md', 'notes/index.md', '.well-known/toc.opml', '.well-known/bonbon.json']);
  const collisions = [];
  const rawRecords = [];

  for (const arch of archiveEntries) {
    const htmlFile = path.join(pub, arch.sitePath.replace(/^\/+/, ''), 'index.html');
    if (!fs.existsSync(htmlFile)) continue;
    const entry = extractBuiltEntry(fs.readFileSync(htmlFile, 'utf8'), arch.sitePath, site.baseUrl);
    if (!entry) continue;
    const mdRelPath = htmlRouteToMdRelPath(entry.sitePath);
    if (usedRelPaths.has(mdRelPath) || PROTECTED_WELL_KNOWN.has(mdRelPath)) {
      collisions.push({ sitePath: entry.sitePath, mdRelPath });
      continue;
    }
    const destAbs = path.join(pub, mdRelPath);
    if (fs.existsSync(destAbs) && fs.statSync(destAbs).isDirectory()) {
      collisions.push({ sitePath: entry.sitePath, mdRelPath, reason: 'existing-directory' });
      continue;
    }
    usedRelPaths.add(mdRelPath);
    mdRoutes.set(entry.sitePath, mdRelPath);
    rawRecords.push({ ...entry, arch, mdRelPath });
  }

  if (collisions.length) {
    throw new Error(`BonBon URL collision detected: ${JSON.stringify(collisions)}`);
  }

  // Convert every entry body to pure BonBon Markdown (with internal links rewritten to .md).
  const records = rawRecords.map((rec) => {
    const bodyMd = htmlToBonbonMarkdown(rec.contentHtml, {
      pageUrl: rec.canonicalUrl,
      baseUrl: site.baseUrl,
      fromRelMd: rec.mdRelPath,
      mdRoutes,
      redirects,
    });
    const displayTitle = deriveDisplayTitle(rec, rec.arch, bodyMd);
    const pubDate = formatRfc822(rec.isoDate || rec.arch.dateStr);
    return {
      ...rec,
      bodyMd,
      displayTitle,
      pubDate,
      excerpt: plainExcerpt(rec, bodyMd),
      isActiveNote: rec.isNote && activeNoteSet.has(rec.sitePath),
    };
  });

  // Records are in archive order (newest first: index 0 is newest, index N-1 is oldest).
  // Per Dave Winer's BonBon convention (2026/11/03/172109.md):
  //   urlPrev = older entry (index + 1)
  //   urlNext = newer entry (index - 1)
  const writtenFiles = [];
  const writeMd = (relPath, content) => {
    if (PROTECTED_WELL_KNOWN.has(relPath)) {
      throw new Error(`Refusing to write protected path: ${relPath}`);
    }
    const outPath = path.join(pub, relPath);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, content, 'utf8');
    writtenFiles.push(relPath);
  };

  for (let idx = 0; idx < records.length; idx++) {
    const rec = records[idx];
    const newer = idx > 0 ? records[idx - 1] : null;
    const older = idx + 1 < records.length ? records[idx + 1] : null;
    const parentTarget = rec.isActiveNote ? 'notes/index.md' : 'archive.md';
    const urlParent = relativeMdHref(rec.mdRelPath, parentTarget);
    const urlPrev = older ? relativeMdHref(rec.mdRelPath, older.mdRelPath) : undefined;
    const urlNext = newer ? relativeMdHref(rec.mdRelPath, newer.mdRelPath) : undefined;

    const fm = buildFrontMatter({
      title: rec.displayTitle,
      description: rec.description || undefined,
      author: site.author,
      pubDate: rec.pubDate || undefined,
      link: rec.canonicalUrl,
      source: { url: site.rssUrl, title: site.title },
      urlPrev,
      urlNext,
      urlParent,
    });

    const navBits = [
      `[Home](${relativeMdHref(rec.mdRelPath, 'index.md')})`,
      rec.isActiveNote
        ? `[Notes](${relativeMdHref(rec.mdRelPath, 'notes/index.md')})`
        : `[Archive](${relativeMdHref(rec.mdRelPath, 'archive.md')})`,
    ];
    if (rec.isActiveNote) navBits.push(`[Archive](${relativeMdHref(rec.mdRelPath, 'archive.md')})`);
    if (urlPrev) navBits.push(`[Previous](${urlPrev})`);
    if (urlNext) navBits.push(`[Next](${urlNext})`);
    navBits.push(`[HTML version](${rec.canonicalUrl})`);

    const byline = rec.pubDate
      ? `By {{page.author}} on {{page.pubDate}}.`
      : `By {{page.author}}.`;

    const parts = [
      fm,
      '',
      '# {{page.title}}',
      '',
      byline,
      '',
      rec.bodyMd || '*(Empty entry)*',
      '',
      '---',
      '',
      navBits.join(' | '),
      '',
    ];
    writeMd(rec.mdRelPath, parts.join('\n'));
  }

  // Home page: /index.md (latest posts matching HTML home surface; excludes notes)
  const homePosts = records.filter((r) => !r.isNote).slice(0, HOME_POST_LIMIT);
  const activeNotes = records.filter((r) => r.isActiveNote);
  const homeFm = buildFrontMatter({
    title: site.title,
    description: site.description,
    author: site.author,
    link: `${site.baseUrl}/`,
    source: { url: site.rssUrl, title: site.title },
    urlFirstChild: 'archive.md',
  });
  const homeLines = [
    homeFm,
    '',
    '# {{page.title}}',
    '',
    site.description ? '{{page.description}}' : '',
    '',
    `[Archive (${records.length} entries)](archive.md) | [Notes (${activeNotes.length} active)](notes/index.md) | [HTML site](${site.baseUrl}/)`,
    '',
    '## Recent Posts',
    '',
  ];
  for (const post of homePosts) {
    const day = (post.arch?.dateStr || post.isoDate || '').slice(0, 10);
    homeLines.push(`### [${escapeMdLinkText(post.displayTitle)}](${post.mdRelPath})`);
    if (day) homeLines.push(`*${day}*`);
    if (post.excerpt) homeLines.push('', post.excerpt);
    homeLines.push('');
  }
  homeLines.push('---', '', `[Browse full Archive](archive.md) | [Notes](notes/index.md)`, '');
  writeMd('index.md', homeLines.join('\n').replace(/\n{3,}/g, '\n\n'));

  // Archive page: /archive.md (all published posts + all published notes, including expired notes)
  const archiveFm = buildFrontMatter({
    title: `Archive - ${site.title}`,
    description: `All ${records.length} published posts and notes in reverse chronological order.`,
    author: site.author,
    link: `${site.baseUrl}/archive/`,
    source: { url: site.rssUrl, title: site.title },
    urlParent: 'index.md',
    urlFirstChild: records[0]?.mdRelPath,
  });
  const archLines = [
    archiveFm,
    '',
    '# {{page.title}}',
    '',
    `[Home](index.md) | [Notes](notes/index.md) | [HTML Archive](${site.baseUrl}/archive/)`,
    '',
  ];
  let curYear = '';
  let curMonth = '';
  for (const rec of records) {
    const { year, month, shortDay } = formatMonthYear(rec.arch?.dateStr || rec.isoDate);
    if (year !== curYear) {
      curYear = year;
      curMonth = '';
      archLines.push(`## ${year}`, '');
    }
    if (month !== curMonth) {
      curMonth = month;
      archLines.push(`### ${month}`, '');
    }
    const badge = rec.isNote ? ' *(Note)*' : '';
    const datePrefix = shortDay ? `${shortDay} - ` : '';
    archLines.push(`- ${datePrefix}[${escapeMdLinkText(rec.displayTitle)}](${rec.mdRelPath})${badge}`);
  }
  archLines.push('');
  writeMd('archive.md', archLines.join('\n').replace(/\n{3,}/g, '\n\n'));

  // Notes index: /notes/index.md (only active / non-expired notes matching /notes/index.html)
  const notesFm = buildFrontMatter({
    title: `Notes - ${site.title}`,
    description: 'Currently active notes.',
    author: site.author,
    link: `${site.baseUrl}/notes/`,
    source: { url: site.rssUrl, title: site.title },
    urlParent: '../index.md',
    urlFirstChild: activeNotes[0] ? relativeMdHref('notes/index.md', activeNotes[0].mdRelPath) : undefined,
  });
  const notesLines = [
    notesFm,
    '',
    '# {{page.title}}',
    '',
    `[Home](../index.md) | [Archive](../archive.md) | [HTML Notes](${site.baseUrl}/notes/)`,
    '',
  ];
  if (!activeNotes.length) {
    notesLines.push('No pinned notes right now. Earlier notes remain in the [Archive](../archive.md).', '');
  } else {
    for (const note of activeNotes) {
      const rel = relativeMdHref('notes/index.md', note.mdRelPath);
      const day = (note.arch?.dateStr || note.isoDate || '').slice(0, 10);
      notesLines.push(`## [${escapeMdLinkText(note.displayTitle)}](${rel})`);
      if (day) notesLines.push(`*${day}*`);
      notesLines.push('', note.bodyMd || '*(Empty note)*', '', `[Permalink](${rel})`, '', '---', '');
    }
  }
  writeMd('notes/index.md', notesLines.join('\n').replace(/\n{3,}/g, '\n\n'));

  // BonBon discovery metadata (/.well-known/bonbon.json & /.well-known/toc.opml)
  writeMd('.well-known/bonbon.json', JSON.stringify({ urlMirrorOf: `${site.baseUrl}/` }, null, 2) + '\n');
  writeMd('.well-known/toc.opml', buildTocOpml(site, records));

  // Prune any stale .md files from deleted/renamed entries after writing current output.
  pruneStaleGeneratedFiles(pub, new Set(writtenFiles));

  return {
    site,
    totalEntries: records.length,
    homePostCount: homePosts.length,
    activeNoteCount: activeNotes.length,
    writtenCount: writtenFiles.length,
    writtenFiles,
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const pubArg = process.argv[2] ?? path.join(DEFAULT_ROOT, 'public');
  const rootArg = process.argv[3] ?? DEFAULT_ROOT;
  try {
    const res = generateBonbon(pubArg, rootArg);
    console.log(
      `bonbon: wrote ${res.writtenCount} files (${res.totalEntries} entries, ${res.homePostCount} home posts, ${res.activeNoteCount} active notes)`,
    );
  } catch (error) {
    console.warn(`bonbon: WARNING: skipped: ${error.message}`);
  }
}
