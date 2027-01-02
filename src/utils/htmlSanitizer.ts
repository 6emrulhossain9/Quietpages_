/**
 * Strict allowlist rich-text HTML sanitizer for Daybook notebook pages.
 * Runs cleanly in both browser DOM and Node.js environments (SSR / tests).
 */

const ALLOWED_TAGS = new Set([
  'div',
  'p',
  'br',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'strike',
  'del',
  'span',
  'mark',
  'ul',
  'ol',
  'li',
  'blockquote',
  'font',
  'input',
]);

const STRIP_CONTENT_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'noscript',
  'template',
  'textarea',
  'title',
  'head',
]);

const SAFE_STYLE_PROPS = new Set([
  'font-family',
  'font-size',
  'color',
  'background-color',
  'background',
  'text-decoration',
  'text-decoration-line',
  'text-align',
  'line-height',
  'font-weight',
  'font-style',
  'padding',
  'padding-left',
  'padding-right',
  'border-radius',
]);

const SAFE_CLASS_PATTERN = /^daybook-[a-z0-9-]+$/i;

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeText(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function sanitizeInlineStyle(rawStyle: string): string {
  if (!rawStyle || typeof rawStyle !== 'string') return '';
  const cleanedParts: string[] = [];
  const declarations = rawStyle.split(';');
  for (const decl of declarations) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!SAFE_STYLE_PROPS.has(prop) || !val) continue;
    // Block CSS injection vectors (url(), expression(), javascript:, @import, behavior, etc.)
    if (
      /url\s*\(|expression\s*\(|javascript:|vbscript:|data:|@import|behavior\s*:|-moz-binding|<!--|-->/i.test(
        val,
      )
    ) {
      continue;
    }
    // Reject unbalanced quotes/brackets or overly long values
    if (val.length > 160 || /[<>\\{}]/.test(val)) continue;
    cleanedParts.push(`${prop}: ${val}`);
  }
  return cleanedParts.join('; ');
}

function sanitizeClassList(rawClass: string): string {
  if (!rawClass || typeof rawClass !== 'string') return '';
  return rawClass
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => SAFE_CLASS_PATTERN.test(token))
    .join(' ');
}

function sanitizeSafeColorOrFont(val: string, maxLen = 80): string {
  const clean = (val || '').trim().slice(0, maxLen);
  if (!clean || /[<>\\{}();]|javascript:|url\(/i.test(clean)) return '';
  return clean;
}

/**
 * DOM-based sanitizer (used in browser where DOMParser is natively available).
 */
function sanitizeWithDomParser(dirtyHtml: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${dirtyHtml}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return '';

  const serializeNode = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return escapeText(node.textContent || '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return '';
    }

    const el = node as Element;
    const tag = el.tagName.toLowerCase();

    if (STRIP_CONTENT_TAGS.has(tag)) {
      return '';
    }

    const childrenHtml = Array.from(el.childNodes).map(serializeNode).join('');

    if (!ALLOWED_TAGS.has(tag)) {
      return childrenHtml;
    }

    if (tag === 'br') {
      return '<br>';
    }

    if (tag === 'input') {
      const inputType = (el.getAttribute('type') || '').toLowerCase();
      if (inputType !== 'checkbox') return '';
      const attrs: string[] = ['type="checkbox"'];
      const safeCls = sanitizeClassList(el.getAttribute('class') || '');
      if (safeCls) attrs.push(`class="${escapeAttr(safeCls)}"`);
      if (el.hasAttribute('checked')) attrs.push('checked');
      return `<input ${attrs.join(' ')}>`;
    }

    const attrs: string[] = [];
    const safeCls = sanitizeClassList(el.getAttribute('class') || '');
    if (safeCls) attrs.push(`class="${escapeAttr(safeCls)}"`);

    const safeStyle = sanitizeInlineStyle(el.getAttribute('style') || '');
    if (safeStyle) attrs.push(`style="${escapeAttr(safeStyle)}"`);

    const dataChecked = el.getAttribute('data-checked');
    if (dataChecked === 'true' || dataChecked === 'false') {
      attrs.push(`data-checked="${dataChecked}"`);
    }

    if (el.getAttribute('contenteditable') === 'false') {
      attrs.push('contenteditable="false"');
    }

    if (tag === 'font') {
      const color = sanitizeSafeColorOrFont(el.getAttribute('color') || '', 40);
      if (color) attrs.push(`color="${escapeAttr(color)}"`);
      const face = sanitizeSafeColorOrFont(el.getAttribute('face') || '', 80);
      if (face) attrs.push(`face="${escapeAttr(face)}"`);
      const size = (el.getAttribute('size') || '').trim();
      if (/^[1-7]$/.test(size)) attrs.push(`size="${size}"`);
    }

    const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
    return `<${tag}${attrStr}>${childrenHtml}</${tag}>`;
  };

  return Array.from(root.childNodes).map(serializeNode).join('');
}

/**
 * Fallback parser sanitizer for Node.js environments without DOMParser.
 */
function sanitizeWithFallbackParser(dirtyHtml: string): string {
  // 1. Remove dangerous tag blocks completely (including their inner content)
  let cleaned = dirtyHtml;
  for (const dangerTag of STRIP_CONTENT_TAGS) {
    const blockRe = new RegExp(`<${dangerTag}\\b[^>]*>[\\s\\S]*?<\\/${dangerTag}\\s*>`, 'gi');
    cleaned = cleaned.replace(blockRe, '');
    const selfRe = new RegExp(`<${dangerTag}\\b[^>]*\\/?>`, 'gi');
    cleaned = cleaned.replace(selfRe, '');
  }
  // Remove HTML comments
  cleaned = cleaned.replace(/<!--[\s\S]*?-->/g, '');

  // 2. Walk tags and allow only safe tags & attributes
  return cleaned.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([^>]*)>/g, (_match, slash: string, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (slash) {
      if (tag === 'br' || tag === 'input') return '';
      return `</${tag}>`;
    }
    if (tag === 'br') return '<br>';

    const attrMap = new Map<string, string>();
    const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m: RegExpExecArray | null;
    while ((m = attrRe.exec(rawAttrs || '')) !== null) {
      const name = m[1].toLowerCase();
      const value = m[2] ?? m[3] ?? m[4] ?? '';
      if (name.startsWith('on')) continue;
      attrMap.set(name, value);
    }

    if (tag === 'input') {
      if ((attrMap.get('type') || '').toLowerCase() !== 'checkbox') return '';
      const out: string[] = ['type="checkbox"'];
      const cls = sanitizeClassList(attrMap.get('class') || '');
      if (cls) out.push(`class="${escapeAttr(cls)}"`);
      if (attrMap.has('checked')) out.push('checked');
      return `<input ${out.join(' ')}>`;
    }

    const out: string[] = [];
    const cls = sanitizeClassList(attrMap.get('class') || '');
    if (cls) out.push(`class="${escapeAttr(cls)}"`);

    const style = sanitizeInlineStyle(attrMap.get('style') || '');
    if (style) out.push(`style="${escapeAttr(style)}"`);

    const dataChecked = attrMap.get('data-checked');
    if (dataChecked === 'true' || dataChecked === 'false') {
      out.push(`data-checked="${dataChecked}"`);
    }

    if (attrMap.get('contenteditable') === 'false') {
      out.push('contenteditable="false"');
    }

    if (tag === 'font') {
      const color = sanitizeSafeColorOrFont(attrMap.get('color') || '', 40);
      if (color) out.push(`color="${escapeAttr(color)}"`);
      const face = sanitizeSafeColorOrFont(attrMap.get('face') || '', 80);
      if (face) out.push(`face="${escapeAttr(face)}"`);
      const size = (attrMap.get('size') || '').trim();
      if (/^[1-7]$/.test(size)) out.push(`size="${size}"`);
    }

    const attrStr = out.length > 0 ? ` ${out.join(' ')}` : '';
    return `<${tag}${attrStr}>`;
  });
}

/**
 * Sanitizes rich-text HTML so only safe Daybook formatting markup survives.
 * Blocks XSS via <script>, <img onerror>, <svg onload>, javascript: URLs, CSS expressions, etc.
 */
export function sanitizeRichTextHtml(dirtyHtml: string): string {
  if (!dirtyHtml || typeof dirtyHtml !== 'string') return '';
  if (typeof DOMParser !== 'undefined') {
    try {
      return sanitizeWithDomParser(dirtyHtml);
    } catch {
      return sanitizeWithFallbackParser(dirtyHtml);
    }
  }
  return sanitizeWithFallbackParser(dirtyHtml);
}

const SAFE_RASTER_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,[a-z0-9+/=\s]+$/i;

/**
 * Validates and normalizes image URLs before rendering in <img> or CSS background-image.
 * Permits only https:, http:, or base64 raster data URIs (blocks javascript:, vbscript:, data:text/html, data:image/svg+xml).
 */
export function sanitizeImageUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:')) {
    return SAFE_RASTER_DATA_IMAGE_RE.test(trimmed) ? trimmed : '';
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? trimmed : '';
  } catch {
    return '';
  }
}

