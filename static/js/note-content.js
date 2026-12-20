// Enhance standalone media only. Keep prose, custom embeds and authored links intact.
(() => {
  const photo = el => el && (el.matches('figure') && el.querySelector('img') && !el.querySelector('video,iframe,audio')
    || el.matches('p') && !el.textContent.trim() && el.children.length === 1 && el.querySelector(':scope > img, :scope > a > img:only-child'));

  function groupPhotos(body) {
    for (const first of Array.from(body.children)) {
      if (first.parentElement !== body || !photo(first) || !photo(first.nextElementSibling)) continue;
      const grid = document.createElement('div');
      grid.className = 'note-photos';
      first.before(grid);
      while (photo(grid.nextElementSibling)) grid.append(grid.nextElementSibling);
    }
  }

  function standalone(p) {
    const link = p.querySelector(':scope > a:only-child');
    const text = p.textContent.trim();
    if (!text || (link ? link.children.length || link.textContent.trim() !== text : p.children.length)) return;
    const raw = link ? link.href : text;
    if (!/^https?:\/\/\S+$/i.test(raw)) return;
    let url;
    try { url = new URL(raw); } catch { return; }
    if (url.username || url.password) return;
    // Rich editors sometimes wrap a pasted URL in a self-link. Keep authored link labels.
    const youtube = ['www.youtube.com', 'youtube.com', 'm.youtube.com'].includes(url.hostname);
    const parts = url.pathname.match(/^\/(shorts|embed|live)\/([\w-]{11})\/?$/);
    const id = youtube ? (url.pathname === '/watch' ? url.searchParams.get('v') : parts?.[2])
      : url.hostname === 'youtu.be' ? url.pathname.slice(1) : null;
    if (text === raw && id && /^[\w-]{11}$/.test(id)) {
      const short = youtube && parts?.[1] === 'shorts';
      const player = document.createElement('div');
      player.className = short ? 'youtube note-short' : 'youtube';
      const frame = document.createElement('iframe');
      frame.title = short ? 'YouTube Short' : 'YouTube video';
      frame.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
      frame.src = 'https://www.youtube.com/embed/' + id;
      frame.allowFullscreen = true;
      frame.loading = 'lazy';
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      player.append(frame);
      p.replaceWith(player);
      return;
    }
    const ext = url.pathname.split('.').pop().toLowerCase();
    const anchor = link || document.createElement('a');
    if (!link) {
      anchor.href = url.href;
      anchor.textContent = text;
      p.replaceChildren(anchor);
    }
    // Keep these origins aligned with media-src in csp/phase3.policy.
    const canPlay = url.origin === location.origin || url.origin === 'https://media.mitchelltribe.xyz';
    if (canPlay && ['mp3','m4a','ogg','wav','opus','mp4','webm','mov'].includes(ext)) {
      const media = document.createElement(['mp4','webm','mov'].includes(ext) ? 'video' : 'audio');
      media.controls = true;
      media.preload = 'none';
      media.src = url.href;
      media.setAttribute('aria-label', text);
      p.before(media);
      if (text === raw) anchor.textContent = 'Open original media';
      return;
    }
    const label = document.createElement('strong');
    label.textContent = text === raw ? url.hostname : text;
    const detail = document.createElement('small');
    const note = p.closest('.note-body');
    const description = note.dataset.description?.trim();
    const subtitle = description && !description.includes(raw) && !note.textContent.includes(description)
      ? description.slice(0, 180) : '';
    detail.textContent = subtitle || (text === raw ? url.pathname : url.hostname);
    const wrap = document.createElement('span');
    wrap.append(label, detail);
    anchor.classList.add('note-link');
    anchor.replaceChildren(wrap);
    // Only use thumbnails supplied with the note. Never fetch preview metadata from a visitor's browser.
    const image = note.dataset.thumbnail;
    if (image && /^(?:https:\/\/|\/(?!\/))/i.test(image) && !note.querySelector('img')) {
      const thumb = document.createElement('img');
      thumb.alt = '';
      thumb.loading = 'lazy';
      thumb.src = image;
      thumb.addEventListener('error', () => thumb.remove(), {once:true});
      anchor.prepend(thumb);
    }
  }

  for (const body of document.querySelectorAll('.note-body')) {
    for (const p of body.querySelectorAll(':scope > p')) standalone(p);
    groupPhotos(body);
    for (const frame of body.querySelectorAll('.youtube iframe,.vimeo iframe')) {
      frame.loading = 'lazy';
      if (frame.closest('.note-short')) frame.title = 'YouTube Short';
    }
    // Preserve links and formatting. Collapse only a run of long prose on the index.
    if (!body.closest('.notes_list') || body.textContent.trim().length < 540) continue;
    const paragraphs = Array.from(body.children).filter(el => !el.matches('p:has(> data.p-summary:only-child)'));
    if (!paragraphs.length || !paragraphs.every(p => p.matches('p') && !p.querySelector('img,video,iframe,audio,.note-link'))) continue;
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'Read more';
    details.addEventListener('toggle', () => { summary.textContent = details.open ? 'Show less' : 'Read more'; });
    details.append(summary);
    const first = paragraphs[0];
    if (first.textContent.length > 400 && !first.children.length) {
      const split = first.textContent.slice(0, 360).lastIndexOf(' ');
      if (split > 160) {
        const rest = document.createElement('p');
        rest.textContent = first.textContent.slice(split + 1);
        first.textContent = first.textContent.slice(0, split);
        details.append(rest);
      }
    }
    details.append(...paragraphs.slice(1));
    if (details.children.length > 1) body.append(details);
  }
})();
