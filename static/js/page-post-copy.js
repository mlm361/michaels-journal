// MICHAELREFLECTS-POST-ENGAGEMENT-01: Copy link, Copy as Markdown and Copy AI prompt.
// Everything happens in the browser; nothing is sent anywhere.
// The Markdown comes from the article as published (.e-content), so it can only hold public text.
(function () {
  var SKIP = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|BUTTON|DATA|XML|TITLE|SVG|PARAM|SOURCE|TRACK|INPUT|SELECT|TEXTAREA)$/;
  var BLOCK = /^(ADDRESS|ARTICLE|ASIDE|AUDIO|BLOCKQUOTE|DETAILS|DIV|DL|DT|DD|EMBED|FIGCAPTION|FIGURE|FOOTER|H[1-6]|HEADER|HR|IFRAME|LI|MAIN|OBJECT|OL|P|PRE|SECTION|SUMMARY|TABLE|TBODY|TD|TFOOT|TH|THEAD|TR|UL|VIDEO)$/;

  function name(node) { return String(node.tagName || '').toUpperCase(); }
  function attr(node, key) { return (node.getAttribute && node.getAttribute(key)) || ''; }
  function kids(node) { return Array.prototype.slice.call(node.childNodes || []); }
  function hasClass(node, cls) { return (' ' + attr(node, 'class') + ' ').indexOf(' ' + cls + ' ') !== -1; }
  function skipped(node) {
    if (node.nodeType === 3) return false;
    if (node.nodeType !== 1) return true;
    return SKIP.test(name(node)) || node.getAttribute('hidden') !== null || node.getAttribute('data-pg-lightbox') !== null;
  }
  function find(node, test) {
    var out = [];
    kids(node).forEach(function (k) {
      if (k.nodeType !== 1) return;
      if (test(k)) out.push(k);
      out = out.concat(find(k, test));
    });
    return out;
  }
  function hasBlock(node) { return find(node, function (k) { return BLOCK.test(name(k)) && !skipped(k); }).length > 0; }

  // An absolute address that works after pasting, or '' when it is not a web, mail or phone link.
  function address(value, base) {
    if (!String(value).trim()) return '';
    try {
      var url = new URL(value, base);
      if (!/^(https?|mailto|tel):$/.test(url.protocol) || url.pathname.indexOf('/cdn-cgi/l/email-protection') === 0) return '';
      return url.href.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/</g, '%3C').replace(/>/g, '%3E');
    } catch (e) { return ''; }
  }
  function escapeText(text) {
    return text.replace(/[\\`*\[\]<~]/g, '\\$&').replace(/(^|[^A-Za-z0-9])_|_(?![A-Za-z0-9])/g, function (m) { return m.replace('_', '\\_'); });
  }
  // Characters that would turn a plain line into a heading, quote or list.
  function escapeLineStart(line) {
    return line.replace(/^(#{1,6}(?=\s|$)|>|[-+](?=\s|$)|={3,}$|-{3,}$|\|)/, '\\$1').replace(/^(\d{1,9})([.)])(?=\s|$)/, '$1\\$2');
  }
  function wrap(mark, text) {
    var m = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
    return m[2] ? m[1] + mark + m[2] + mark + m[3] : text;
  }
  function codeSpan(text) {
    var run = 0;
    (text.match(/`+/g) || []).forEach(function (r) { run = Math.max(run, r.length); });
    var fence = new Array(run + 2).join('`');
    var pad = /^`|`$/.test(text) ? ' ' : '';
    return text ? fence + pad + text + pad + fence : '';
  }

  function image(node, base) {
    var src = address(attr(node, 'src'), base);
    return src ? '![' + escapeText(attr(node, 'alt').replace(/\s+/g, ' ').trim()) + '](' + src + ')' : '';
  }
  function inlineAll(node, base) { return kids(node).map(function (k) { return inline(k, base); }).join(''); }
  function inline(node, base) {
    if (node.nodeType === 3) return escapeText(String(node.nodeValue).replace(/[\s\u00a0]+/g, ' '));
    if (skipped(node)) return '';
    var tag = name(node);
    if (tag === 'BR') return '\n';
    if (tag === 'IMG') return image(node, base);
    if (tag === 'WBR') return '';
    if (tag === 'SUP' && hasClass(node, 'footnote-reference')) return '[^' + node.textContent.trim() + ']';
    if (tag === 'SUP' && hasClass(node, 'footnote-definition-label')) return '';
    if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP') return codeSpan(node.textContent.replace(/\s+/g, ' '));
    var text = inlineAll(node, base);
    if (tag === 'STRONG' || tag === 'B') return wrap('**', text);
    if (tag === 'EM' || tag === 'I') return wrap('*', text);
    if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') return wrap('~~', text);
    if (tag === 'SUP' || tag === 'SUB') return text.trim() ? '<' + tag.toLowerCase() + '>' + text.trim() + '</' + tag.toLowerCase() + '>' : '';
    if (tag === 'A') {
      var href = address(attr(node, 'href'), base);
      var label = text.replace(/\s+/g, ' ').trim();
      if (!href || !label) return text;
      // A picture that only opens its own full-size file: the picture is enough.
      if (/^!\[[\s\S]*\]\([^)]*\)$/.test(label) && /\.(avif|webp|jpe?g|png|gif)([?#]|$)/i.test(href)) return label;
      var plain = node.textContent.trim();
      if (/^https?:\/\//.test(plain) && address(plain, base) === href) return '<' + href + '>';
      return (text.match(/^\s*/)[0] && ' ') + '[' + label + '](' + href + ')' + (/\s$/.test(text) ? ' ' : '');
    }
    return text;
  }
  // Finished text of one paragraph: tidy spaces, keep line breaks, no accidental headings or lists.
  function paragraph(text) {
    return text.split('\n').map(function (l) { return l.replace(/ {2,}/g, ' ').trim(); }).join('\n')
      .replace(/^\n+|\n+$/g, '').split(/\n{2,}/).map(function (part) {
        return part.split('\n').map(escapeLineStart).join('  \n');
      }).join('\n\n');
  }
  function indent(text, pad) { return text.replace(/\n(?=[^\n])/g, '\n' + pad); }

  function list(node, base) {
    var ordered = name(node) === 'OL';
    var n = parseInt(attr(node, 'start'), 10);
    if (isNaN(n)) n = 1;
    return kids(node).filter(function (k) { return !skipped(k) && (k.nodeType === 1 || k.nodeValue.trim()); }).map(function (item) {
      var mark = ordered ? (n++) + '. ' : '- ';
      var parts = name(item) === 'LI' ? blocks(item, base) : blocks({ childNodes: [item] }, base);
      var body = parts.reduce(function (all, part) { return all + (all ? (/^(- |1\. )/.test(part) ? '\n' : '\n\n') : '') + part; }, '');
      return mark + indent(body, new Array(mark.length + 1).join(' '));
    }).join('\n');
  }
  function table(node, base) {
    var rows = find(node, function (k) { return name(k) === 'TR'; });
    var isCell = function (k) { return /^T[HD]$/.test(name(k)); };
    var isData = find(node, function (k) { return name(k) === 'TH'; }).length && !find(node, function (k) { return name(k) === 'TABLE'; }).length;
    // Old posts use tables to lay out a picture and its caption; those become plain paragraphs.
    if (!isData) return rows.length ? [].concat.apply([], rows.map(function (r) { return [].concat.apply([], kids(r).filter(isCell).map(function (c) { return blocks(c, base); })); })) : blocks({ childNodes: kids(node) }, base);
    var grid = rows.map(function (r) {
      return kids(r).filter(isCell).map(function (c) { return inlineAll(c, base).replace(/\s*\n\s*/g, '<br>').replace(/\|/g, '\\|').replace(/ {2,}/g, ' ').trim(); });
    }).filter(function (r) { return r.length; });
    var width = Math.max.apply(null, grid.map(function (r) { return r.length; }));
    var line = function (cells) { while (cells.length < width) cells.push(''); return '| ' + cells.join(' | ') + ' |'; };
    return [[line(grid[0]), line(grid[0].map(function () { return '---'; }))].concat(grid.slice(1).map(line)).join('\n')];
  }
  function media(node, base, word) {
    var child = find(node, function (k) { return /^(SOURCE|EMBED)$/.test(name(k)) && attr(k, 'src'); })[0];
    var src = address(attr(node, 'src') || (child && attr(child, 'src')) || attr(node, 'data'), base);
    return src ? ['[' + escapeText(attr(node, 'title').trim() || word) + '](' + src + ')'] : [];
  }

  function block(node, base) {
    var tag = name(node);
    if (/^H[1-6]$/.test(tag)) {
      var head = inlineAll(node, base).replace(/\s+/g, ' ').trim();
      return head ? [new Array(+tag.charAt(1) + 1).join('#') + ' ' + head] : [];
    }
    if (tag === 'HR') return ['---'];
    if (tag === 'PRE') {
      var code = node.textContent.replace(/\n$/, '');
      var run = 2;
      (code.match(/`{3,}/g) || []).forEach(function (r) { run = Math.max(run, r.length); });
      var fence = new Array(run + 2).join('`');
      var inner = find(node, function (k) { return name(k) === 'CODE'; })[0];
      var lang = attr(node, 'data-lang') || (inner && attr(inner, 'data-lang')) || '';
      return [fence + lang.replace(/[^\w+#-]/g, '') + '\n' + code + '\n' + fence];
    }
    if (tag === 'BLOCKQUOTE') {
      var quote = blocks(node, base).join('\n\n');
      return quote ? [quote.split('\n').map(function (l) { return l ? '> ' + l : '>'; }).join('\n')] : [];
    }
    if (tag === 'UL' || tag === 'OL') { var items = list(node, base); return items ? [items] : []; }
    if (tag === 'TABLE') return table(node, base);
    if (tag === 'IFRAME') return media(node, base, 'Embedded content');
    if (tag === 'VIDEO') return media(node, base, 'Video');
    if (tag === 'AUDIO') return media(node, base, 'Audio');
    if (tag === 'OBJECT' || tag === 'EMBED') return media(node, base, 'Embedded content');
    if (tag === 'FIGCAPTION' && !hasBlock(node)) { var cap = paragraph(inlineAll(node, base).replace(/\s+/g, ' ')); return cap ? [cap.indexOf('*') === -1 ? '*' + cap + '*' : cap] : []; }
    if (hasClass(node, 'footnote-definition')) {
      var label = find(node, function (k) { return hasClass(k, 'footnote-definition-label'); })[0];
      var note = blocks(node, base).join('\n\n');
      return label ? ['[^' + label.textContent.trim() + ']: ' + indent(note, '    ')] : [note];
    }
    return blocks(node, base);
  }
  // The blocks of a container; loose text and inline elements between blocks form paragraphs.
  function blocks(node, base) {
    var out = [];
    var run = '';
    var flush = function () { var p = paragraph(run); if (p) out.push(p); run = ''; };
    kids(node).forEach(function (k) {
      if (skipped(k)) return;
      if (k.nodeType === 1 && (BLOCK.test(name(k)) || hasBlock(k))) { flush(); out = out.concat(block(k, base)); }
      else run += inline(k, base);
    });
    flush();
    return out.filter(Boolean);
  }

  function markdown(content, post) {
    var head = post.title ? ['# ' + escapeText(post.title)] : [];
    head.push('By ' + post.author + '  \nOriginal post: <' + post.url + '>');
    var foot = post.license ? ['---', post.license] : [];
    return head.concat(blocks(content, post.url), foot).join('\n\n') + '\n';
  }
  function prompt(post) {
    return 'Read this post by ' + post.author + (post.title ? ': "' + post.title + '"' : '') + '\n' + post.url + '\n\n'
      + 'Give me a short summary and two questions to think about. Credit ' + post.author + ' as the author and link to the original post.\n';
  }

  if (typeof window !== 'undefined') window.PostCopy = { markdown: markdown, prompt: prompt };

  var row = document.querySelector('.iw-share-row[data-post-url]');
  var content = document.querySelector('article .e-content');
  if (!row || !content) return;
  var post = { title: row.dataset.postTitle, author: row.dataset.postAuthor, url: row.dataset.postUrl, license: row.dataset.postLicense };
  var status = document.getElementById('post-copy-status');
  var manual = document.getElementById('post-copy-manual');

  // For browsers without the clipboard API: copy through a field, off screen.
  function fallbackCopy(text) {
    var field = document.createElement('textarea');
    field.value = text;
    field.className = 'post-copy-field';
    field.setAttribute('readonly', '');
    document.body.appendChild(field);
    field.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    field.remove();
    return ok;
  }
  function copy(text) {
    var direct = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(text) : Promise.reject(new Error('no clipboard'));
    return direct.catch(function () { if (!fallbackCopy(text)) throw new Error('copy blocked'); });
  }
  Array.prototype.forEach.call(row.querySelectorAll('[data-copy]'), function (button) {
    var label = button.querySelector('.iw-copy-label');
    var original = label.textContent;
    var timer;
    button.addEventListener('click', function () {
      var kind = button.dataset.copy;
      var text = kind === 'markdown' ? markdown(content, post) : kind === 'prompt' ? prompt(post) : post.url;
      copy(text).then(function () {
        manual.hidden = true;
        label.textContent = 'Copied!';
        status.textContent = button.dataset.copied;
        button.focus();
        clearTimeout(timer);
        timer = setTimeout(function () { label.textContent = original; status.textContent = ''; }, 2500);
      }, function () {
        status.textContent = 'Your browser blocked the copy. The text is selected below, ready to copy.';
        manual.value = text;
        manual.hidden = false;
        manual.focus();
        manual.select();
      });
    });
  });
})();
