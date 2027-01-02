import type {
  BindingStyle,
  BookshelfStyle,
  CoverElement,
  JournalSummaryResult,
  Notebook,
  NotebookLoan,
  NotebookPage,
  PlacedPhoto,
  PlacedShape,
  PublicNotebookRecord,
  SummaryFormat,
  TableStyle,
  ThemeStyle,
  TypedTextBlock,
} from '../types/journal';
import { sanitizeRichTextHtml } from './htmlSanitizer';

export const SHAPES_META_BLOCK_ID = '__shapes_meta__';
export const RICH_HTML_META_BLOCK_ID = '__rich_html__';

/**
 * Formats a Date into local calendar YYYY-MM-DD (never UTC ISO slicing) so "Today"
 * and new page dates always match the user's local timezone.
 */
export function getLocalDateIso(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Validates that a YYYY-MM-DD string represents an actual calendar date (accounting for
 * month lengths and leap years, rejecting impossible dates like 2026-02-31).
 */
export function isValidCalendarDateIso(dateStr: string): boolean {
  if (!dateStr || typeof dateStr !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return false;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/**
 * Clamps any requested page number safely within [1, totalPages].
 */
export function clampPageNumber(pageNumber: number, totalPages: number): number {
  const safeTotal = Math.max(1, Math.floor(Number.isFinite(totalPages) ? totalPages : 1));
  if (!Number.isFinite(pageNumber)) return 1;
  return Math.max(1, Math.min(safeTotal, Math.floor(pageNumber)));
}

const SHORT_LOAN_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/**
 * Generates a short, unguessable, URL-safe loan code (default 8 chars, ~852B combinations).
 */
export function generateShortLoanId(length = 8): string {
  const safeLen = Math.max(6, Math.min(16, Math.floor(length)));
  const chars: string[] = [];
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(safeLen);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < safeLen; i += 1) {
      chars.push(SHORT_LOAN_ALPHABET[bytes[i] % SHORT_LOAN_ALPHABET.length]);
    }
  } else {
    for (let i = 0; i < safeLen; i += 1) {
      const idx = Math.floor(Math.random() * SHORT_LOAN_ALPHABET.length);
      chars.push(SHORT_LOAN_ALPHABET[idx]);
    }
  }
  return chars.join('');
}

/**
 * Extracts a shared loan ID from either a short path (/l/<code>) or legacy query (?loan=<id>).
 */
export function extractLoanIdFromLocation(pathname: string, search: string): string | null {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  if (cleanPath.startsWith('/l/')) {
    const raw = cleanPath.slice('/l/'.length);
    if (raw && !raw.includes('/')) {
      try {
        const decoded = decodeURIComponent(raw).trim();
        if (decoded) return decoded;
      } catch {
        return raw.trim() || null;
      }
    }
  }
  const params = new URLSearchParams(search || '');
  const qLoan = params.get('loan');
  return qLoan && qLoan.trim() ? qLoan.trim() : null;
}

/**
 * Builds a short server-backed shared loan URL (/l/<code>) without embedding raw page data in the URL hash.
 */
export function buildServerLoanShareUrl(origin: string, _pathname: string, loanId: string): string {
  const cleanOrigin = (origin || '').replace(/\/+$/, '');
  return `${cleanOrigin}/l/${encodeURIComponent(loanId)}`;
}

export interface PageDocumentState {
  text: string;
  htmlContent: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  underlined: boolean;
  align: 'left' | 'center' | 'right';
}

const META_BLOCK_IDS = new Set([SHAPES_META_BLOCK_ID, RICH_HTML_META_BLOCK_ID]);

/**
 * Counts words in a string cleanly.
 */
export function countWordsInText(text: string): number {
  if (!text || typeof text !== 'string') return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export const BOOKMARK_SWATCH_PALETTE: Array<{ label: string; hex: string }> = [
  { label: 'Terracotta', hex: '#B85D57' },
  { label: 'Sage', hex: '#617B62' },
  { label: 'Navy', hex: '#3D5278' },
  { label: 'Ochre', hex: '#BE8A3E' },
  { label: 'Violet', hex: '#6F4D79' },
];

export const PAGE_HIGHLIGHT_SWATCHES: Array<{ id: string; label: string; color: string }> = [
  { id: 'hl-butter', label: 'Butter', color: 'rgba(247, 229, 148, 0.72)' },
  { id: 'hl-mint', label: 'Mint', color: 'rgba(199, 230, 197, 0.72)' },
  { id: 'hl-blush', label: 'Blush', color: 'rgba(245, 201, 206, 0.72)' },
  { id: 'hl-sky', label: 'Sky', color: 'rgba(198, 220, 242, 0.72)' },
];

/**
 * Filters notebooks case-insensitively by title (trimmed).
 */
export function filterNotebooksByQuery<T extends Pick<Notebook, 'title'>>(
  items: T[],
  query: string,
): T[] {
  const safe = Array.isArray(items) ? items : [];
  const q = (query || '').trim().toLowerCase();
  if (!q) return safe;
  return safe.filter((item) => (item.title || '').toLowerCase().includes(q));
}

/**
 * Formats the Study view top-left Daybook title ("<FirstName>'s Daybook" when signed in,
 * or "Daybook" for guests).
 */
export function formatPersonalizedDaybookTitle(
  displayName?: string | null,
  isSignedIn = false,
  emailFallback?: string | null,
): string {
  if (!isSignedIn) return 'Daybook';
  const cleanName = (displayName || '').trim();
  const genericNames = new Set(['daybook writer', 'writer', 'guest', 'user']);
  let firstName = '';
  if (cleanName && !genericNames.has(cleanName.toLowerCase())) {
    firstName = cleanName.split(/\s+/)[0] || '';
  } else if (emailFallback && emailFallback.includes('@')) {
    const localPart = emailFallback.split('@')[0] || '';
    const token = localPart.split(/[._-]+/)[0] || '';
    if (token) {
      firstName = token.charAt(0).toUpperCase() + token.slice(1);
    }
  }
  if (!firstName) return 'Daybook';
  const cleanFirst = firstName.replace(/['’]+$/g, '');
  if (!cleanFirst) return 'Daybook';
  return `${cleanFirst}'s Daybook`;
}

export interface PdfRenderedLine {
  text: string;
  isCheckbox: boolean;
  checked: boolean;
  strikethrough: boolean;
}

/**
 * Extracts structured lines from rich page HTML (or fallback plain text) for binary PDF rendering,
 * preserving interactive checklist checked states and inline strikethrough segments.
 */
export function extractRichLinesForPdf(html: string, fallbackText = ''): PdfRenderedLine[] {
  const source = (html || '').trim();
  if (!source) {
    return (fallbackText || '').split('\n').map((line) => ({
      text: line,
      isCheckbox: false,
      checked: false,
      strikethrough: false,
    }));
  }

  // Split around top-level block tags / <br> boundaries while preserving explicit blank lines without doubling </div><div>
  const normalized = source
    .replace(/\r\n/g, '\n')
    .replace(/<br\s*\/?>\s*(?=<\/(?:div|p|li|h1|h2|h3|blockquote)>)/gi, '')
    .replace(/<\/(div|p|li|h1|h2|h3|blockquote)>\s*(?=<(?:div|p|li|h1|h2|h3|blockquote)\b)/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li|h1|h2|h3|blockquote)>/gi, '\n')
    .replace(/<(p|li|h1|h2|h3|blockquote)(?:\s[^>]*)?>/gi, '\n')
    .replace(/<div([^>]*)>/gi, '\n<<DIV:$1>>');

  const rawLines = normalized.split('\n');
  const results: PdfRenderedLine[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    let raw = rawLines[i];
    if (i === 0 && raw === '') continue;
    let isCheckbox = false;
    let checked = false;
    let strikethrough = false;

    const divMatch = raw.match(/^<<DIV:([\s\S]*?)>>/);
    if (divMatch) {
      const attrs = divMatch[1] || '';
      if (/daybook-check-item/i.test(attrs)) {
        isCheckbox = true;
        checked = /data-checked\s*=\s*["']?true["']?/i.test(attrs);
      }
      raw = raw.slice(divMatch[0].length);
    }

    if (/<input[^>]*daybook-checkbox/i.test(raw) || /type=["']?checkbox["']?/i.test(raw)) {
      isCheckbox = true;
      if (/\bchecked\b/i.test(raw)) {
        checked = true;
      }
    }

    if (/<(?:s|strike|del)\b/i.test(raw) || /line-through/i.test(raw)) {
      strikethrough = true;
    }

    const plain = raw
      .replace(/<input[^>]*>/gi, '')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"');

    if (results.length === 0 && !plain.trim() && !isCheckbox) continue;
    results.push({
      text: plain,
      isCheckbox,
      checked,
      strikethrough: strikethrough || (isCheckbox && checked),
    });
  }

  while (results.length > 0) {
    const last = results[results.length - 1];
    if (!last.isCheckbox && last.text.trim() === '') {
      results.pop();
    } else {
      break;
    }
  }

  if (results.length === 0 && fallbackText) {
    return fallbackText.split('\n').map((line) => ({
      text: line,
      isCheckbox: false,
      checked: false,
      strikethrough: false,
    }));
  }

  return results;
}

/**
 * Strips HTML tags and converts block breaks & checklist items to readable plain text
 * so word counts, PDF fallback, and AI summaries remain exact.
 */
export function stripHtmlToPlainText(html: string): string {
  if (!html || typeof html !== 'string') return '';
  const preprocessed = html
    .replace(
      /<div[^>]*daybook-check-item[^>]*data-checked=["']?true["']?[^>]*>/gi,
      '\n[x] ',
    )
    .replace(/<div[^>]*daybook-check-item[^>]*>/gi, '\n[ ] ')
    .replace(/<input[^>]*type=["']?checkbox["']?[^>]*>/gi, '');

  return preprocessed
    .replace(/<\/(div|p|li|h1|h2|h3|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Escapes plain text into safe HTML paragraphs for initial contentEditable rendering.
 */
export function plainTextToHtml(text: string): string {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
}

/**
 * Calculates total words on a single notebook page across its title and all typed text blocks
 * (excluding internal shape and HTML metadata blocks).
 */
export function calculatePageWordCount(
  page: Pick<NotebookPage, 'title' | 'textBlocks'>,
): number {
  const titleWords = countWordsInText(page.title);
  const blockWords = (page.textBlocks || []).reduce((sum, block: TypedTextBlock) => {
    if (META_BLOCK_IDS.has(block.id)) return sum;
    return sum + countWordsInText(block.text);
  }, 0);
  return titleWords + blockWords;
}

/**
 * Extracts the continuous Google Docs-style document flow, rich per-selection HTML,
 * and default page typography settings from a NotebookPage.
 */
export function getPageDocumentState(
  page: Pick<NotebookPage, 'textBlocks'>,
  defaultFont = 'Caveat',
  defaultColor = '#2C2623',
): PageDocumentState {
  const blocks = page.textBlocks || [];
  const htmlMeta = blocks.find((b) => b.id === RICH_HTML_META_BLOCK_ID);
  const realBlocks = blocks.filter((b) => !META_BLOCK_IDS.has(b.id));

  if (realBlocks.length === 0) {
    const safeHtml = htmlMeta?.text ? sanitizeRichTextHtml(htmlMeta.text) : '';
    const fallbackText = safeHtml ? stripHtmlToPlainText(safeHtml) : '';
    return {
      text: fallbackText,
      htmlContent: safeHtml,
      fontFamily: defaultFont,
      fontSize: 24,
      color: defaultColor,
      underlined: false,
      align: 'left',
    };
  }
  const primary = realBlocks[0];
  const combinedText = realBlocks.map((b) => b.text).join('\n\n');
  const safeHtml = htmlMeta?.text
    ? sanitizeRichTextHtml(htmlMeta.text)
    : plainTextToHtml(combinedText);
  return {
    text: combinedText,
    htmlContent: safeHtml,
    fontFamily: primary.fontFamily || defaultFont,
    fontSize: primary.fontSize || 24,
    color: primary.color || defaultColor,
    underlined: Boolean(primary.underlined),
    align: primary.align || 'left',
  };
}

/**
 * Returns an updated NotebookPage with its continuous document flow and rich HTML stored
 * in textBlocks, preserving any per-page shapes and recalculating wordCount.
 */
export function buildPageWithDocumentState(
  page: NotebookPage,
  patch: Partial<PageDocumentState>,
  defaultFont = 'Caveat',
  defaultColor = '#2C2623',
): NotebookPage {
  const current = getPageDocumentState(page, defaultFont, defaultColor);
  const nextDoc: PageDocumentState = {
    ...current,
    ...patch,
  };

  if (patch.htmlContent !== undefined) {
    nextDoc.htmlContent = sanitizeRichTextHtml(patch.htmlContent);
  }
  if (patch.text !== undefined && patch.htmlContent === undefined) {
    nextDoc.htmlContent = plainTextToHtml(patch.text);
  } else if (patch.htmlContent !== undefined && patch.text === undefined) {
    nextDoc.text = stripHtmlToPlainText(nextDoc.htmlContent);
  }

  const docBlock: TypedTextBlock = {
    id: 'doc-body',
    text: nextDoc.text,
    x: 7,
    y: 12,
    width: 86,
    fontFamily: nextDoc.fontFamily,
    fontSize: nextDoc.fontSize,
    color: nextDoc.color,
    underlined: nextDoc.underlined,
    align: nextDoc.align,
    layerOrder: 1,
    createdAt: page.textBlocks?.[0]?.createdAt || 1,
  };

  const nextBlocks: TypedTextBlock[] = [docBlock];

  if (nextDoc.htmlContent && nextDoc.htmlContent !== plainTextToHtml(nextDoc.text)) {
    nextBlocks.push({
      id: RICH_HTML_META_BLOCK_ID,
      text: nextDoc.htmlContent.slice(0, 19500),
      x: 0,
      y: 0,
      width: 20,
      fontFamily: nextDoc.fontFamily,
      fontSize: nextDoc.fontSize,
      color: nextDoc.color,
      underlined: false,
      align: 'left',
      layerOrder: 98,
      createdAt: 1,
    });
  }

  const updatedPage: NotebookPage = {
    ...page,
    textBlocks: nextBlocks,
  };
  updatedPage.wordCount = calculatePageWordCount(updatedPage);
  return updatedPage;
}

/**
 * Clamps a placed shape's geometry so it always stays within reachable bounds on the A4 page.
 */
export function clampShapeTransform(shape: PlacedShape): PlacedShape {
  const width = Math.max(4, Math.min(88, Number.isFinite(shape.width) ? shape.width : 28));
  const height = Math.max(2, Math.min(84, Number.isFinite(shape.height) ? shape.height : 18));
  const x = Math.max(2, Math.min(96 - width * 0.5, Number.isFinite(shape.x) ? shape.x : 24));
  const y = Math.max(2, Math.min(92 - height * 0.5, Number.isFinite(shape.y) ? shape.y : 26));
  const strokeWidth = Math.max(
    1.5,
    Math.min(8, Number.isFinite(shape.strokeWidth) ? shape.strokeWidth : 2.5),
  );
  let rotation = Number.isFinite(shape.rotation) ? shape.rotation : 0;
  while (rotation > 180) rotation -= 360;
  while (rotation < -180) rotation += 360;

  return {
    ...shape,
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    width: Number(width.toFixed(2)),
    height: Number(height.toFixed(2)),
    strokeWidth: Number(strokeWidth.toFixed(1)),
    rotation: Number(rotation.toFixed(1)),
  };
}

/**
 * Clamps a cover element's position, size, and rotation so it remains neatly inside the notebook cover.
 */
export function clampCoverElement(el: CoverElement): CoverElement {
  const width = Math.max(12, Math.min(88, Number.isFinite(el.width) ? el.width : 48));
  const x = Math.max(10, Math.min(90, Number.isFinite(el.x) ? el.x : 50));
  const y = Math.max(10, Math.min(90, Number.isFinite(el.y) ? el.y : 50));
  let rotation = Number.isFinite(el.rotation) ? el.rotation : 0;
  rotation = Math.max(-45, Math.min(45, rotation));

  return {
    ...el,
    x: Number(x.toFixed(1)),
    y: Number(y.toFixed(1)),
    width: Number(width.toFixed(1)),
    rotation: Number(rotation.toFixed(1)),
  };
}

export const COVER_BACKDROP_ID = '__cover_backdrop__';

/**
 * Extracts the seamless full-bleed cover artwork element if present.
 */
export function getCoverBackdrop(elements?: CoverElement[]): CoverElement | null {
  if (!Array.isArray(elements)) return null;
  const found = elements.find((el) => el && el.kind === 'backdrop' && Boolean(el.dataUrl));
  return found || null;
}

/**
 * Inserts or updates the single full-bleed cover backdrop element while preserving all stickers/text/photos.
 */
export function upsertCoverBackdrop(
  elements: CoverElement[] | undefined,
  backdrop: Partial<CoverElement> & { dataUrl: string },
): CoverElement[] {
  const existing = Array.isArray(elements) ? elements : [];
  const prev = existing.find((el) => el.kind === 'backdrop');
  const posX = Math.max(0, Math.min(100, Number.isFinite(backdrop.positionX) ? (backdrop.positionX as number) : (prev?.positionX ?? 50)));
  const posY = Math.max(0, Math.min(100, Number.isFinite(backdrop.positionY) ? (backdrop.positionY as number) : (prev?.positionY ?? 50)));
  const scale = Math.max(1, Math.min(2.5, Number.isFinite(backdrop.scale) ? (backdrop.scale as number) : (prev?.scale ?? 1)));
  const opacity = Math.max(0.2, Math.min(1, Number.isFinite(backdrop.opacity) ? (backdrop.opacity as number) : (prev?.opacity ?? 1)));
  const objectFit: 'cover' | 'contain' =
    backdrop.objectFit === 'contain' || (!backdrop.objectFit && prev?.objectFit === 'contain')
      ? 'contain'
      : 'cover';
  const blendMode: 'normal' | 'multiply' | 'soft-light' =
    backdrop.blendMode === 'multiply' || backdrop.blendMode === 'soft-light'
      ? backdrop.blendMode
      : (prev?.blendMode ?? 'normal');

  const nextBackdrop: CoverElement = {
    id: COVER_BACKDROP_ID,
    kind: 'backdrop',
    x: 50,
    y: 50,
    width: 100,
    rotation: 0,
    dataUrl: backdrop.dataUrl,
    objectFit,
    positionX: Number(posX.toFixed(1)),
    positionY: Number(posY.toFixed(1)),
    scale: Number(scale.toFixed(2)),
    opacity: Number(opacity.toFixed(2)),
    blendMode,
    ...(backdrop.prompt ? { prompt: backdrop.prompt.slice(0, 280) } : prev?.prompt ? { prompt: prev.prompt } : {}),
  };

  return [nextBackdrop, ...existing.filter((el) => el.kind !== 'backdrop')];
}

/**
 * Removes the full-bleed cover backdrop element while preserving all other cover customizations.
 */
export function removeCoverBackdrop(elements: CoverElement[] | undefined): CoverElement[] {
  if (!Array.isArray(elements)) return [];
  return elements.filter((el) => el.kind !== 'backdrop');
}

/**
 * Evaluates whether a NotebookLoan is currently active (not revoked and not expired).
 */
export function isLoanActive(loan: NotebookLoan, nowMs = Date.now()): boolean {
  if (!loan || loan.revoked) return false;
  return Number.isFinite(loan.expiresAt) && loan.expiresAt > nowMs;
}

/**
 * Formats the remaining loan duration into a human-friendly label (e.g. "2d 4h remaining", "42m remaining", or "Expired").
 */
export function formatLoanRemainingTime(expiresAtMs: number, nowMs = Date.now()): string {
  const diffMs = expiresAtMs - nowMs;
  if (diffMs <= 0) return 'Expired';
  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) {
    return `${days}d ${hours}h left`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m left`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}s left`;
  }
  return `${seconds}s left`;
}

export interface ThemePalette {
  id: ThemeStyle;
  label: string;
  isDark: boolean;
  swatchHex: string;
  accentHex: string;
  studyRoomBg: string;
  studyTextHex: string;
  studySubtleBorder: string;
  notebookStageBg: string;
  notebookSurroundBg: string;
  notebookSurroundBorder: string;
  backdropBg: string;
  modalBg: string;
  modalHeaderBg: string;
  panelBg: string;
  cardBg: string;
  inputBg: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  border: string;
  borderSubtle: string;
  primaryBtn: string;
  secondaryBtn: string;
  accentBadge: string;
}

export const THEME_OPTIONS: Array<{
  id: ThemeStyle;
  label: string;
  swatchHex: string;
  accentHex: string;
}> = [
  { id: 'warm-ivory', label: 'Warm Ivory', swatchHex: '#EFE6D6', accentHex: '#524035' },
  { id: 'soft-sage', label: 'Botanical Sage', swatchHex: '#B8CEB4', accentHex: '#24422B' },
  { id: 'coastal-slate', label: 'Coastal Slate', swatchHex: '#B5C7DB', accentHex: '#213B5C' },
  { id: 'terracotta-sun', label: 'Terracotta Sun', swatchHex: '#DCAB96', accentHex: '#823624' },
  { id: 'evening-study', label: 'Evening Study', swatchHex: '#2C2119', accentHex: '#DFC69E' },
  { id: 'midnight-indigo', label: 'Midnight Indigo', swatchHex: '#18243A', accentHex: '#C8D9F2' },
];

export const TABLE_OPTIONS: Array<{
  id: TableStyle;
  label: string;
  swatch: string;
}> = [
  { id: 'oak', label: 'Honey Oak', swatch: '#D7B98E' },
  { id: 'walnut', label: 'Smoked Walnut', swatch: '#6F4E37' },
  { id: 'modern', label: 'Travertine Linen', swatch: '#EAE5DC' },
  { id: 'mahogany', label: 'Classic Mahogany', swatch: '#7B3427' },
  { id: 'banker-felt', label: 'Green Felt Desk', swatch: '#284A36' },
  { id: 'carrara-marble', label: 'Carrara Marble', swatch: '#F0EEE9' },
];

export const BOOKSHELF_OPTIONS: Array<{
  id: BookshelfStyle;
  label: string;
  swatch: string;
}> = [
  { id: 'classic', label: 'Warm Cedar', swatch: '#9E7352' },
  { id: 'dark', label: 'Espresso Library', swatch: '#3C2A20' },
  { id: 'minimal', label: 'Nordic Birch', swatch: '#EAE1D3' },
  { id: 'heritage-green', label: 'Library Green', swatch: '#334C3E' },
  { id: 'aged-pine', label: 'Country Pine', swatch: '#C99B63' },
  { id: 'ebony-brass', label: 'Ebony & Brass', swatch: '#222428' },
];

/**
 * Returns a consistent, clearly distinguishable theme palette object for modals, headers, study rooms, and notebooks.
 */
export function getThemePalette(theme: ThemeStyle = 'warm-ivory'): ThemePalette {
  if (theme === 'evening-study') {
    return {
      id: 'evening-study',
      label: 'Evening Study',
      isDark: true,
      swatchHex: '#2C2119',
      accentHex: '#DFC69E',
      studyRoomBg: '#16120F',
      studyTextHex: '#F6EFE6',
      studySubtleBorder: 'rgba(255,245,235,0.14)',
      notebookStageBg: '#191411',
      notebookSurroundBg: '#3A2C22',
      notebookSurroundBorder: 'rgba(223, 198, 158, 0.34)',
      backdropBg: 'bg-[#16120F]',
      modalBg: 'bg-[#231C17]',
      modalHeaderBg: 'bg-[#1B1511]',
      panelBg: 'bg-[#2C231C]',
      cardBg: 'bg-[#312720]',
      inputBg: 'bg-[#181310]',
      textPrimary: 'text-[#F6EFE6]',
      textSecondary: 'text-[#CCBCA9]',
      textMuted: 'text-[#A39281]',
      border: 'border-[#594839]',
      borderSubtle: 'border-[#413328]',
      primaryBtn: 'bg-[#DFC69E] text-[#1D1611] hover:bg-[#ECD7B6]',
      secondaryBtn: 'bg-[#312720] text-[#F0E5D7] border border-[#594839] hover:bg-[#3E3128]',
      accentBadge: 'bg-[#3E3128] text-[#ECD7B6] border-[#6A5544]',
    };
  }
  if (theme === 'midnight-indigo') {
    return {
      id: 'midnight-indigo',
      label: 'Midnight Indigo',
      isDark: true,
      swatchHex: '#18243A',
      accentHex: '#C8D9F2',
      studyRoomBg: '#0E1522',
      studyTextHex: '#EDF2FA',
      studySubtleBorder: 'rgba(200, 217, 242, 0.16)',
      notebookStageBg: '#101827',
      notebookSurroundBg: '#26354E',
      notebookSurroundBorder: 'rgba(200, 217, 242, 0.3)',
      backdropBg: 'bg-[#0E1522]',
      modalBg: 'bg-[#162033]',
      modalHeaderBg: 'bg-[#111929]',
      panelBg: 'bg-[#1D2A42]',
      cardBg: 'bg-[#21304B]',
      inputBg: 'bg-[#0F1726]',
      textPrimary: 'text-[#EDF2FA]',
      textSecondary: 'text-[#B2C2DC]',
      textMuted: 'text-[#8599B8]',
      border: 'border-[#364B70]',
      borderSubtle: 'border-[#283956]',
      primaryBtn: 'bg-[#C8D9F2] text-[#0E1522] hover:bg-[#DCE8F9]',
      secondaryBtn: 'bg-[#21304B] text-[#E4ECF7] border border-[#3B517A] hover:bg-[#2A3D5F]',
      accentBadge: 'bg-[#253756] text-[#DCE8F9] border-[#445D8A]',
    };
  }
  if (theme === 'soft-sage') {
    return {
      id: 'soft-sage',
      label: 'Botanical Sage',
      isDark: false,
      swatchHex: '#B8CEB4',
      accentHex: '#24422B',
      studyRoomBg: '#D5E2D2',
      studyTextHex: '#1B2D1F',
      studySubtleBorder: 'rgba(36, 66, 43, 0.16)',
      notebookStageBg: '#CAD9C6',
      notebookSurroundBg: '#BCCFBE',
      notebookSurroundBorder: 'rgba(36, 66, 43, 0.28)',
      backdropBg: 'bg-[#D6E3D3]',
      modalBg: 'bg-[#EEF4EC]',
      modalHeaderBg: 'bg-[#DFEADA]',
      panelBg: 'bg-[#DCE7D8]',
      cardBg: 'bg-[#F7FAF6]',
      inputBg: 'bg-[#F7FAF6]',
      textPrimary: 'text-[#1B2D1F]',
      textSecondary: 'text-[#3D5742]',
      textMuted: 'text-[#57735D]',
      border: 'border-[#2E4F34]/28',
      borderSubtle: 'border-[#2E4F34]/16',
      primaryBtn: 'bg-[#24422B] text-[#F2F7F1] hover:bg-[#1A311F]',
      secondaryBtn: 'bg-[#F7FAF6] text-[#1B2D1F] border border-[#2E4F34]/28 hover:bg-[#DCE7D8]',
      accentBadge: 'bg-[#C8DAC3] text-[#1B2D1F] border-[#2E4F34]/30',
    };
  }
  if (theme === 'coastal-slate') {
    return {
      id: 'coastal-slate',
      label: 'Coastal Slate',
      isDark: false,
      swatchHex: '#B5C7DB',
      accentHex: '#213B5C',
      studyRoomBg: '#D6E0EB',
      studyTextHex: '#19283A',
      studySubtleBorder: 'rgba(33, 59, 92, 0.16)',
      notebookStageBg: '#CCD8E5',
      notebookSurroundBg: '#BECDDD',
      notebookSurroundBorder: 'rgba(33, 59, 92, 0.28)',
      backdropBg: 'bg-[#D8E2EC]',
      modalBg: 'bg-[#EFF4F8]',
      modalHeaderBg: 'bg-[#E1EAF2]',
      panelBg: 'bg-[#DCE6F0]',
      cardBg: 'bg-[#F8FBFD]',
      inputBg: 'bg-[#F8FBFD]',
      textPrimary: 'text-[#19283A]',
      textSecondary: 'text-[#3D526B]',
      textMuted: 'text-[#566C85]',
      border: 'border-[#263E5B]/25',
      borderSubtle: 'border-[#263E5B]/15',
      primaryBtn: 'bg-[#213B5C] text-[#F2F6FA] hover:bg-[#182C45]',
      secondaryBtn: 'bg-[#F8FBFD] text-[#19283A] border border-[#263E5B]/25 hover:bg-[#DCE6F0]',
      accentBadge: 'bg-[#C8D8EA] text-[#19283A] border-[#263E5B]/30',
    };
  }
  if (theme === 'terracotta-sun') {
    return {
      id: 'terracotta-sun',
      label: 'Terracotta Sun',
      isDark: false,
      swatchHex: '#DCAB96',
      accentHex: '#823624',
      studyRoomBg: '#EDD7CA',
      studyTextHex: '#381E17',
      studySubtleBorder: 'rgba(130, 54, 36, 0.16)',
      notebookStageBg: '#E6CEC0',
      notebookSurroundBg: '#D9BEB0',
      notebookSurroundBorder: 'rgba(130, 54, 36, 0.28)',
      backdropBg: 'bg-[#EED9CC]',
      modalBg: 'bg-[#FAF0E9]',
      modalHeaderBg: 'bg-[#F2DFD3]',
      panelBg: 'bg-[#EED6C8]',
      cardBg: 'bg-[#FDF7F3]',
      inputBg: 'bg-[#FDF7F3]',
      textPrimary: 'text-[#381E17]',
      textSecondary: 'text-[#6E3E31]',
      textMuted: 'text-[#8A5446]',
      border: 'border-[#7E3725]/25',
      borderSubtle: 'border-[#7E3725]/15',
      primaryBtn: 'bg-[#823624] text-[#FDF6F2] hover:bg-[#672819]',
      secondaryBtn: 'bg-[#FDF7F3] text-[#381E17] border border-[#7E3725]/25 hover:bg-[#EED6C8]',
      accentBadge: 'bg-[#E5C1B0] text-[#381E17] border-[#7E3725]/30',
    };
  }
  return {
    id: 'warm-ivory',
    label: 'Warm Ivory',
    isDark: false,
    swatchHex: '#EFE6D6',
    accentHex: '#524035',
    studyRoomBg: '#F4EFE6',
    studyTextHex: '#2C241E',
    studySubtleBorder: 'rgba(82,64,53,0.14)',
    notebookStageBg: '#EAE4D7',
    notebookSurroundBg: '#E5DEC9',
    notebookSurroundBorder: 'rgba(165, 152, 132, 0.45)',
    backdropBg: 'bg-[#F4EFE6]',
    modalBg: 'bg-[#FAF6F0]',
    modalHeaderBg: 'bg-[#F4EFE6]',
    panelBg: 'bg-[#EFE8DC]',
    cardBg: 'bg-[#FAF6F0]',
    inputBg: 'bg-[#FAF6F0]',
    textPrimary: 'text-[#2C241E]',
    textSecondary: 'text-[#6B5D52]',
    textMuted: 'text-[#8C7A6B]',
    border: 'border-[#524035]/20',
    borderSubtle: 'border-[#524035]/12',
    primaryBtn: 'bg-[#524035] text-[#FAF6F0] hover:bg-[#3E3027]',
    secondaryBtn: 'bg-[#FAF6F0] text-[#2C241E] border border-[#524035]/25 hover:bg-[#EAE0D2]/60',
    accentBadge: 'bg-[#EAE0D2] text-[#524035] border-[#524035]/25',
  };
}

/**
 * Computes realistic tactile CSS surface textures for Writing Table materials.
 */
export function getTableSurfaceStyle(
  tableStyle: TableStyle = 'oak',
  isDarkTheme = false,
): {
  surfaceStyle: Record<string, string>;
  actionTextColor: string;
} {
  switch (tableStyle) {
    case 'walnut':
      return {
        surfaceStyle: {
          backgroundColor: isDarkTheme ? '#352419' : '#6F4E37',
          backgroundImage: `
            repeating-linear-gradient(90deg, rgba(28, 16, 8, 0.22) 0px, rgba(28, 16, 8, 0.22) 2px, transparent 2px, transparent 28px),
            repeating-linear-gradient(90deg, rgba(255, 226, 195, 0.04) 0px, rgba(255, 226, 195, 0.04) 1px, transparent 1px, transparent 11px),
            linear-gradient(180deg, rgba(255,245,235,0.06) 0%, rgba(20,12,6,0.18) 100%)
          `,
          borderColor: '#4A3121',
          boxShadow:
            'inset 0 2px 0 rgba(255,235,215,0.14), inset 0 -10px 24px rgba(18,10,4,0.32), 0 10px 28px rgba(24,15,9,0.22)',
        },
        actionTextColor: '#FAF4EC',
      };

    case 'mahogany':
      return {
        surfaceStyle: {
          backgroundColor: isDarkTheme ? '#4A1F18' : '#743125',
          backgroundImage: `
            repeating-linear-gradient(88deg, rgba(35, 8, 4, 0.2) 0px, rgba(35, 8, 4, 0.2) 2px, transparent 2px, transparent 22px),
            radial-gradient(ellipse at 35% 25%, rgba(255, 200, 170, 0.12) 0%, transparent 55%),
            linear-gradient(180deg, rgba(255,230,215,0.08) 0%, rgba(30,8,4,0.26) 100%)
          `,
          borderColor: '#521E15',
          boxShadow:
            'inset 0 2px 0 rgba(255,220,200,0.16), inset 0 -10px 26px rgba(32,8,4,0.35), 0 12px 30px rgba(34,12,8,0.24)',
        },
        actionTextColor: '#FDF5EF',
      };

    case 'banker-felt':
      return {
        surfaceStyle: {
          backgroundColor: isDarkTheme ? '#1E3A2A' : '#294D38',
          backgroundImage: `
            radial-gradient(rgba(255,255,255,0.045) 1px, transparent 1px),
            radial-gradient(rgba(0,0,0,0.12) 1px, transparent 1px),
            linear-gradient(180deg, rgba(255,255,240,0.05) 0%, rgba(10,24,15,0.25) 100%)
          `,
          backgroundSize: '6px 6px, 9px 9px, 100% 100%',
          borderWidth: '10px',
          borderStyle: 'solid',
          borderColor: '#4A3222',
          boxShadow:
            'inset 0 0 0 2px rgba(210, 178, 114, 0.38), inset 0 6px 24px rgba(8, 22, 14, 0.45), 0 14px 32px rgba(20, 16, 12, 0.24)',
        },
        actionTextColor: '#F3F7F2',
      };

    case 'carrara-marble':
      return {
        surfaceStyle: {
          backgroundColor: isDarkTheme ? '#D6D4CF' : '#F2F0EB',
          backgroundImage: `
            linear-gradient(118deg, transparent 22%, rgba(135, 130, 122, 0.14) 24%, transparent 27%),
            linear-gradient(64deg, transparent 55%, rgba(120, 116, 110, 0.11) 56.5%, transparent 59%),
            linear-gradient(142deg, transparent 70%, rgba(145, 140, 132, 0.12) 71%, transparent 74%),
            radial-gradient(circle at 25% 20%, rgba(255,255,255,0.55) 0%, transparent 60%)
          `,
          borderColor: 'rgba(130, 125, 118, 0.38)',
          boxShadow:
            'inset 0 2px 0 rgba(255,255,255,0.8), inset 0 -6px 14px rgba(100,96,90,0.12), 0 10px 26px rgba(32,28,24,0.12)',
        },
        actionTextColor: '#24221F',
      };

    case 'modern':
      return {
        surfaceStyle: {
          backgroundColor: isDarkTheme ? '#2C2A27' : '#EFECE6',
          backgroundImage: `
            repeating-linear-gradient(0deg, rgba(120,112,102,0.035) 0px, rgba(120,112,102,0.035) 1px, transparent 1px, transparent 6px),
            repeating-linear-gradient(90deg, rgba(120,112,102,0.03) 0px, rgba(120,112,102,0.03) 1px, transparent 1px, transparent 6px),
            radial-gradient(circle at 20% 20%, rgba(255,255,255,0.16) 0%, transparent 60%)
          `,
          borderColor: isDarkTheme ? 'rgba(255,255,255,0.14)' : 'rgba(82,64,53,0.18)',
          boxShadow:
            'inset 0 1px 0 rgba(255,255,255,0.35), 0 6px 20px rgba(36,27,20,0.08)',
        },
        actionTextColor: isDarkTheme ? '#F4EFE6' : '#2C241E',
      };

    case 'oak':
    default:
      return {
        surfaceStyle: {
          backgroundColor: isDarkTheme ? '#4A3828' : '#E3CEB0',
          backgroundImage: `
            repeating-linear-gradient(0deg, rgba(118, 82, 46, 0.085) 0px, rgba(118, 82, 46, 0.085) 1px, transparent 1px, transparent 12px),
            repeating-linear-gradient(90deg, rgba(96, 66, 36, 0.06) 0px, rgba(96, 66, 36, 0.06) 2px, transparent 2px, transparent 68px),
            linear-gradient(180deg, rgba(255,248,236,0.22) 0%, rgba(110,76,44,0.08) 100%)
          `,
          borderColor: isDarkTheme ? 'rgba(255,245,235,0.18)' : 'rgba(118,82,46,0.32)',
          boxShadow:
            'inset 0 2px 0 rgba(255,250,242,0.45), inset 0 -8px 20px rgba(96,66,36,0.12), 0 8px 24px rgba(42,30,18,0.12)',
        },
        actionTextColor: isDarkTheme ? '#FAF4EC' : '#2C241E',
      };
  }
}

/**
 * Computes realistic architectural bookcase & wood shelf ledge textures.
 */
export function getBookshelfThemeStyles(
  bookshelfStyle: BookshelfStyle = 'classic',
  isDarkTheme = false,
): {
  cabinetStyle: Record<string, string>;
  plankStyle: Record<string, string>;
} {
  switch (bookshelfStyle) {
    case 'dark':
      return {
        cabinetStyle: {
          backgroundColor: isDarkTheme ? '#1D1510' : '#3C2A20',
          backgroundImage: `
            repeating-linear-gradient(90deg, rgba(0, 0, 0, 0.22) 0px, rgba(0, 0, 0, 0.22) 2px, transparent 2px, transparent 42px),
            linear-gradient(180deg, rgba(0,0,0,0.3) 0%, rgba(255,245,230,0.04) 100%)
          `,
          borderColor: '#694C38',
          color: '#FAF6F0',
        },
        plankStyle: {
          backgroundColor: '#261811',
          backgroundImage: 'linear-gradient(180deg, #543B2B 0%, #24160F 100%)',
          borderColor: '#7A5B43',
        },
      };

    case 'minimal':
      return {
        cabinetStyle: {
          backgroundColor: isDarkTheme ? '#2B2927' : '#F4EFE7',
          backgroundImage: `
            radial-gradient(circle at 50% 0%, rgba(255,255,255,0.45) 0%, transparent 70%),
            repeating-linear-gradient(0deg, rgba(82, 64, 53, 0.03) 0px, rgba(82, 64, 53, 0.03) 1px, transparent 1px, transparent 18px)
          `,
          borderColor: isDarkTheme ? 'rgba(255,255,255,0.16)' : 'rgba(130,115,98,0.26)',
          color: isDarkTheme ? '#FAF6F0' : '#2C241E',
        },
        plankStyle: {
          backgroundColor: isDarkTheme ? '#3D3934' : '#DFD5C6',
          backgroundImage: isDarkTheme
            ? 'linear-gradient(180deg, #4E4841 0%, #332F2B 100%)'
            : 'linear-gradient(180deg, #EDE5D8 0%, #CFC1AE 100%)',
          borderColor: 'rgba(82,64,53,0.22)',
        },
      };

    case 'heritage-green':
      return {
        cabinetStyle: {
          backgroundColor: '#2B4236',
          backgroundImage: `
            repeating-linear-gradient(90deg, rgba(12, 24, 18, 0.24) 0px, rgba(12, 24, 18, 0.24) 2px, transparent 2px, transparent 44px),
            linear-gradient(180deg, rgba(0,0,0,0.24) 0%, rgba(255,255,245,0.04) 100%)
          `,
          borderColor: '#4A6857',
          color: '#F3F7F2',
        },
        plankStyle: {
          backgroundColor: '#4E3728',
          backgroundImage: 'linear-gradient(180deg, #6E4E39 0%, #3B281C 100%)',
          borderColor: '#8B664B',
        },
      };

    case 'aged-pine':
      return {
        cabinetStyle: {
          backgroundColor: '#D6B180',
          backgroundImage: `
            repeating-linear-gradient(90deg, rgba(112, 74, 34, 0.14) 0px, rgba(112, 74, 34, 0.14) 2px, transparent 2px, transparent 46px),
            repeating-linear-gradient(0deg, rgba(128, 84, 38, 0.055) 0px, rgba(128, 84, 38, 0.055) 1px, transparent 1px, transparent 10px)
          `,
          borderColor: '#9C7242',
          color: '#2C2014',
        },
        plankStyle: {
          backgroundColor: '#9C7041',
          backgroundImage: 'linear-gradient(180deg, #B88753 0%, #7D562E 100%)',
          borderColor: '#CFA06A',
        },
      };

    case 'ebony-brass':
      return {
        cabinetStyle: {
          backgroundColor: '#1E2126',
          backgroundImage: `
            repeating-linear-gradient(90deg, rgba(0, 0, 0, 0.26) 0px, rgba(0, 0, 0, 0.26) 2px, transparent 2px, transparent 40px),
            linear-gradient(180deg, rgba(255,255,255,0.04) 0%, rgba(0,0,0,0.28) 100%)
          `,
          borderColor: '#9D7F49',
          color: '#F4F1EA',
        },
        plankStyle: {
          backgroundColor: '#16181C',
          backgroundImage:
            'linear-gradient(180deg, #B59254 0%, #B59254 14%, #2B2F36 16%, #14161A 100%)',
          borderColor: '#C9A769',
        },
      };

    case 'classic':
    default:
      return {
        cabinetStyle: {
          backgroundColor: isDarkTheme ? '#2C2119' : '#E2CFB7',
          backgroundImage: `
            repeating-linear-gradient(90deg, rgba(105, 72, 45, 0.11) 0px, rgba(105, 72, 45, 0.11) 3px, transparent 3px, transparent 48px),
            repeating-linear-gradient(0deg, rgba(120, 88, 58, 0.045) 0px, rgba(120, 88, 58, 0.045) 1px, transparent 1px, transparent 12px)
          `,
          borderColor: isDarkTheme ? 'rgba(255,245,235,0.18)' : 'rgba(105, 72, 45, 0.34)',
          color: isDarkTheme ? '#FAF6F0' : '#2C241E',
        },
        plankStyle: {
          backgroundColor: isDarkTheme ? '#3D2C20' : '#8A674D',
          backgroundImage: isDarkTheme
            ? 'linear-gradient(180deg, #4E392A 0%, #332419 100%)'
            : 'linear-gradient(180deg, #A47E61 0%, #73543D 100%)',
          borderColor: 'rgba(255,245,235,0.24)',
        },
      };
  }
}

/**
 * Packs per-page shapes into textBlocks for cloud persistence compatibility with firestore.rules.
 */
export function packShapesIntoTextBlocks(
  textBlocks: TypedTextBlock[],
  shapes?: PlacedShape[],
): TypedTextBlock[] {
  const cleanBlocks = (textBlocks || []).filter((b) => b.id !== SHAPES_META_BLOCK_ID);
  if (!shapes || shapes.length === 0) {
    return cleanBlocks;
  }
  const metaBlock: TypedTextBlock = {
    id: SHAPES_META_BLOCK_ID,
    text: JSON.stringify(shapes.slice(0, 40)),
    x: 0,
    y: 0,
    width: 20,
    fontFamily: 'Caveat',
    fontSize: 20,
    color: '#2C2623',
    underlined: false,
    align: 'left',
    layerOrder: 99,
    createdAt: 1,
  };
  return [...cleanBlocks, metaBlock];
}

/**
 * Unpacks shapes from textBlocks when loading from Firestore, returning clean textBlocks and shapes.
 */
export function unpackShapesFromTextBlocks(
  textBlocks: TypedTextBlock[],
  existingShapes?: PlacedShape[],
): { textBlocks: TypedTextBlock[]; shapes: PlacedShape[] } {
  const meta = (textBlocks || []).find((b) => b.id === SHAPES_META_BLOCK_ID);
  const cleanBlocks = (textBlocks || []).filter((b) => b.id !== SHAPES_META_BLOCK_ID);
  if (existingShapes && existingShapes.length > 0) {
    return { textBlocks: cleanBlocks, shapes: existingShapes };
  }
  if (!meta || !meta.text) {
    return { textBlocks: cleanBlocks, shapes: [] };
  }
  try {
    const parsed = JSON.parse(meta.text);
    if (Array.isArray(parsed)) {
      return { textBlocks: cleanBlocks, shapes: parsed.map(clampShapeTransform) };
    }
  } catch {
    // ignore malformed shape metadata
  }
  return { textBlocks: cleanBlocks, shapes: [] };
}

/**
 * Calculates total words across an entire notebook's pages.
 */
export function calculateNotebookWordCount(
  pages: Array<Pick<NotebookPage, 'title' | 'textBlocks'>>,
): number {
  if (!Array.isArray(pages)) return 0;
  return pages.reduce((sum, p) => sum + calculatePageWordCount(p), 0);
}

/**
 * Formats an ISO YYYY-MM-DD date string into a warm handwritten date label (e.g. "Nov 10, 2026").
 * If empty or invalid, returns a fallback or the raw string.
 */
export function formatHandwrittenDate(dateStr: string): string {
  if (!dateStr || typeof dateStr !== 'string') return '';
  const trimmed = dateStr.trim();
  if (!trimmed) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match || !isValidCalendarDateIso(trimmed)) return trimmed;

  const year = parseInt(match[1], 10);
  const monthIndex = parseInt(match[2], 10) - 1;
  const day = parseInt(match[3], 10);

  const shortMonths = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${shortMonths[monthIndex]} ${day}, ${year}`;
}

/**
 * Computes visual 2D book spine thickness in pixels based on page count and binding style.
 * Guarantees that adding pages visibly thickens the physical notebook spine.
 */
export function computeNotebookSpineThickness(
  pageCount: number,
  bindingStyle: BindingStyle,
): number {
  const clampedPages = Math.max(1, Math.min(2000, pageCount || 1));
  const baseCoverThickness =
    bindingStyle === 'hardcover'
      ? 0.085
      : bindingStyle === 'spiral'
        ? 0.065
        : bindingStyle === 'top-bound'
          ? 0.062
          : bindingStyle === 'stitched'
            ? 0.055
            : 0.048;
  const paperStack = Math.min(0.42, clampedPages * 0.0045 + Math.log10(clampedPages) * 0.035);
  return Number((baseCoverThickness + paperStack).toFixed(4));
}

/**
 * Computes non-overlapping desk positions for active notebooks.
 */
export function computeIntelligentDeskPositions(
  notebooks: Notebook[],
): Array<{ id: string; x: number; z: number; rotY: number }> {
  const active = notebooks.filter((n) => !n.archived);
  const results: Array<{ id: string; x: number; z: number; rotY: number }> = [];
  const minDistance = 1.42;

  const naturalSlots = [
    { x: -1.75, z: 0.55, rotY: 0.06 },
    { x: 0.0, z: 0.62, rotY: -0.04 },
    { x: 1.75, z: 0.52, rotY: 0.08 },
    { x: -1.65, z: -0.95, rotY: -0.07 },
    { x: 0.05, z: -0.92, rotY: 0.05 },
    { x: 1.72, z: -0.95, rotY: -0.08 },
    { x: -3.25, z: -0.15, rotY: 0.11 },
    { x: 3.25, z: -0.15, rotY: -0.09 },
  ];

  for (let i = 0; i < active.length; i++) {
    const nb = active[i];
    const hasCustomPos =
      typeof nb.deskPositionX === 'number' &&
      typeof nb.deskPositionZ === 'number' &&
      (nb.deskPositionX !== 0 || nb.deskPositionZ !== 0);

    let candidateX = hasCustomPos
      ? Math.max(-3.4, Math.min(3.4, nb.deskPositionX))
      : naturalSlots[i % naturalSlots.length].x;
    let candidateZ = hasCustomPos
      ? Math.max(-1.35, Math.min(1.25, nb.deskPositionZ))
      : naturalSlots[i % naturalSlots.length].z;
    const candidateRot =
      typeof nb.deskRotationY === 'number' && nb.deskRotationY !== 0
        ? Math.max(-0.45, Math.min(0.45, nb.deskRotationY))
        : naturalSlots[i % naturalSlots.length].rotY;

    let attempts = 0;
    while (
      attempts < 48 &&
      results.some((placed) => {
        const dx = placed.x - candidateX;
        const dz = placed.z - candidateZ;
        return Math.hypot(dx, dz) < minDistance;
      })
    ) {
      if (attempts < naturalSlots.length) {
        const slot = naturalSlots[attempts];
        candidateX = slot.x;
        candidateZ = slot.z;
      } else {
        const step = attempts - naturalSlots.length + 1;
        const angle = step * 1.15;
        const radius = 0.8 + step * 0.28;
        candidateX = Math.cos(angle) * radius * 1.35;
        candidateZ = Math.sin(angle) * radius * 0.75;
      }
      attempts++;
    }

    results.push({
      id: nb.id,
      x: Number(candidateX.toFixed(3)),
      z: Number(candidateZ.toFixed(3)),
      rotY: Number(candidateRot.toFixed(3)),
    });
  }

  return results;
}

export interface CalendarDayCell {
  dateStr: string; // YYYY-MM-DD
  dayOfMonth: number;
  isCurrentMonth: boolean;
  hasEntry: boolean;
  pageNumber: number | null;
  wordCount: number;
  entryTitle: string;
}

/**
 * Generates a 42-cell (6-week) calendar grid for a Daily Journal month,
 * associating existing notebook pages with their matching ISO date.
 */
export function getCalendarDaysForMonth(
  year: number,
  monthZeroIndexed: number,
  pages: NotebookPage[],
): CalendarDayCell[] {
  const firstDayOfMonth = new Date(Date.UTC(year, monthZeroIndexed, 1));
  const startWeekday = firstDayOfMonth.getUTCDay(); // 0 (Sun) .. 6 (Sat)
  const startDate = new Date(Date.UTC(year, monthZeroIndexed, 1 - startWeekday));

  const pageByDate = new Map<string, NotebookPage>();
  for (const p of pages) {
    if (p.entryDate) {
      const existing = pageByDate.get(p.entryDate);
      if (!existing || p.wordCount > existing.wordCount) {
        pageByDate.set(p.entryDate, p);
      }
    }
  }

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(startDate.getTime() + i * 86400000);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const day = d.getUTCDate();
    const dateStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const matchedPage = pageByDate.get(dateStr);
    const hasContent = Boolean(
      matchedPage &&
        (matchedPage.wordCount > 0 ||
          (matchedPage.strokes && matchedPage.strokes.length > 0) ||
          (matchedPage.shapes && matchedPage.shapes.length > 0) ||
          (matchedPage.photos && matchedPage.photos.length > 0) ||
          matchedPage.title.trim().length > 0),
    );

    cells.push({
      dateStr,
      dayOfMonth: day,
      isCurrentMonth: m === monthZeroIndexed && y === year,
      hasEntry: hasContent,
      pageNumber: matchedPage ? matchedPage.pageNumber : null,
      wordCount: matchedPage ? matchedPage.wordCount : 0,
      entryTitle: matchedPage?.title || '',
    });
  }

  return cells;
}

/**
 * Clamps a photograph's position, size, and rotation so it always remains reachable on the page.
 */
export function clampPhotoTransform(photo: PlacedPhoto): PlacedPhoto {
  const width = Math.max(14, Math.min(78, Number.isFinite(photo.width) ? photo.width : 36));
  const x = Math.max(1, Math.min(96 - width * 0.5, Number.isFinite(photo.x) ? photo.x : 18));
  const y = Math.max(2, Math.min(88, Number.isFinite(photo.y) ? photo.y : 28));
  let rotation = Number.isFinite(photo.rotation) ? photo.rotation : 0;
  while (rotation > 180) rotation -= 360;
  while (rotation < -180) rotation += 360;

  return {
    ...photo,
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    width: Number(width.toFixed(2)),
    rotation: Number(rotation.toFixed(1)),
  };
}

/**
 * Encodes a SharedLoanPayload into a portable URL-safe Base64 string so shared links work
 * even across browsers or offline environments.
 */
export function encodeLoanSharePayload(payload: {
  loan: NotebookLoan;
  notebook: Notebook;
  pages: NotebookPage[];
}): string {
  try {
    // Strip overly large dataUrl photos from the URL hash fallback (server API stores full photos)
    const compactPages = (payload.pages || []).map((p) => ({
      ...p,
      photos: (p.photos || []).filter((ph) => (ph.dataUrl?.length || 0) < 12000),
    }));
    const compactNotebook: Notebook = {
      ...payload.notebook,
      coverElements: (payload.notebook.coverElements || []).filter(
        (el) => (el.kind !== 'photo' && el.kind !== 'backdrop') || (el.dataUrl?.length || 0) < 12000,
      ),
    };
    const jsonStr = JSON.stringify({
      loan: payload.loan,
      notebook: compactNotebook,
      pages: compactPages,
    });
    const bytes = new TextEncoder().encode(jsonStr);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    const b64 = typeof btoa === 'function' ? btoa(bin) : Buffer.from(jsonStr, 'utf-8').toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    return '';
  }
}

/**
 * Decodes a portable URL-safe Base64 string back into a SharedLoanPayload.
 */
export function decodeLoanSharePayload(encoded: string): {
  loan: NotebookLoan;
  notebook: Notebook;
  pages: NotebookPage[];
} | null {
  if (!encoded || typeof encoded !== 'string') return null;
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const b64 = padded + '='.repeat(padLen);
    let jsonStr = '';
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      jsonStr = new TextDecoder().decode(bytes);
    } else {
      jsonStr = Buffer.from(b64, 'base64').toString('utf-8');
    }
    const parsed = JSON.parse(jsonStr);
    if (parsed && parsed.loan && parsed.notebook && Array.isArray(parsed.pages)) {
      return parsed;
    }
  } catch {
    // ignore malformed share payload
  }
  return null;
}

/**
 * Builds a genuine, standards-compliant multi-page A4 %PDF-1.4 binary from an array of
 * rendered JPEG page images so "Save as PDF" downloads an actual .pdf file directly.
 */
export function buildMinimalPdfBinary(
  jpegPages: Array<{ dataBytes: Uint8Array; widthPx: number; heightPx: number }>,
): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const xrefOffsets: number[] = [0]; // object 0 is free

  const pushStr = (str: string) => {
    const b = enc.encode(str);
    chunks.push(b);
    offset += b.length;
  };

  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    offset += b.length;
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  // Object 1: Catalog
  xrefOffsets[1] = offset;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Object 2: Pages root (kids are objects 3, 6, 9, ...)
  const pageCount = jpegPages.length;
  const kidsRefs = jpegPages.map((_, idx) => `${3 + idx * 3} 0 R`).join(' ');
  xrefOffsets[2] = offset;
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [ ${kidsRefs} ] /Count ${pageCount} >>\nendobj\n`);

  // Standard A4 size in PDF points: 595.28 x 841.89
  const a4W = 595.28;
  const a4H = 841.89;

  for (let i = 0; i < pageCount; i++) {
    const pg = jpegPages[i];
    const pageObjId = 3 + i * 3;
    const contentObjId = pageObjId + 1;
    const imgObjId = pageObjId + 2;
    const imgName = `/Im${i + 1}`;

    // Page object
    xrefOffsets[pageObjId] = offset;
    pushStr(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${a4W} ${a4H}] /Resources << /XObject << ${imgName} ${imgObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`,
    );

    // Content stream drawing the image across the full A4 page
    const contentStream = `q\n${a4W} 0 0 ${a4H} 0 0 cm\n${imgName} Do\nQ\n`;
    const contentBytes = enc.encode(contentStream);
    xrefOffsets[contentObjId] = offset;
    pushStr(`${contentObjId} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
    pushBytes(contentBytes);
    pushStr('\nendstream\nendobj\n');

    // Image XObject (DCTDecode JPEG)
    xrefOffsets[imgObjId] = offset;
    pushStr(
      `${imgObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pg.widthPx} /Height ${pg.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.dataBytes.length} >>\nstream\n`,
    );
    pushBytes(pg.dataBytes);
    pushStr('\nendstream\nendobj\n');
  }

  // Xref table
  const totalObjects = xrefOffsets.length;
  const xrefStart = offset;
  pushStr(`xref\n0 ${totalObjects}\n0000000000 65535 f \n`);
  for (let id = 1; id < totalObjects; id++) {
    const paddedOffset = String(xrefOffsets[id]).padStart(10, '0');
    pushStr(`${paddedOffset} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${totalObjects} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`,
  );

  const output = new Uint8Array(offset);
  let pos = 0;
  for (const chunk of chunks) {
    output.set(chunk, pos);
    pos += chunk.length;
  }
  return output;
}

/**
 * Extracts normalized summary payload data for a NotebookPage (plain body text from either
 * plain textBlocks or rich HTML, stroke count, and shape count).
 */
export function extractSummaryPageInput(page: NotebookPage): {
  pageNumber: number;
  entryDate: string;
  title: string;
  textContent: string;
  strokeCount: number;
} {
  const docState = getPageDocumentState(page);
  const rawText = (docState.text || stripHtmlToPlainText(docState.htmlContent || '')).trim();
  const shapeCount = page.shapes?.length || 0;
  const photoCount = page.photos?.length || 0;
  const visualDetails: string[] = [];
  if (shapeCount > 0) visualDetails.push(`${shapeCount} drawn shape${shapeCount === 1 ? '' : 's'}`);
  if (photoCount > 0) visualDetails.push(`${photoCount} photograph${photoCount === 1 ? '' : 's'}`);

  const textContent =
    rawText ||
    (visualDetails.length > 0 ? `Visual entry containing ${visualDetails.join(' and ')}.` : '');

  return {
    pageNumber: page.pageNumber,
    entryDate: page.entryDate || '',
    title: page.title || '',
    textContent,
    strokeCount: (page.strokes?.length || 0) + shapeCount,
  };
}

/**
 * Deterministically polishes raw spoken voice dictation (Whisper Flow style) into clean,
 * well-punctuated, natural journal prose without filler words or uncapitalized pronouns.
 */
export function polishSpokenTranscript(rawTranscript: string): string {
  if (!rawTranscript || typeof rawTranscript !== 'string') return '';
  let text = rawTranscript.trim();
  if (!text) return '';

  // 1. Convert explicit spoken punctuation commands when surrounded by spaces
  text = text
    .replace(/\b(new paragraph|next paragraph)\b/gi, '\n\n')
    .replace(/\b(new line|next line)\b/gi, '\n')
    .replace(/\s+\b(period|full stop)\b/gi, '.')
    .replace(/\s+\b(comma)\b/gi, ',')
    .replace(/\s+\b(question mark)\b/gi, '?')
    .replace(/\s+\b(exclamation mark|exclamation point)\b/gi, '!');

  // 2. Remove common spoken hesitations / disfluencies at word boundaries
  text = text
    .replace(/\b(um+|uh+|erm+|ah+|hmm+)\b[,\s]*/gi, '')
    .replace(/\b(you know|i mean)\b,\s*/gi, '')
    // Collapse accidental immediate word stuttering (e.g. "the the" -> "the")
    .replace(/\b(\w+)\s+\1\b/gi, '$1');

  // 3. Normalize whitespace around punctuation and newlines
  text = text
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/([.,!?;:])([A-Za-z])/g, '$1 $2')
    .trim();

  if (!text) return '';

  // 4. Fix standalone first-person "i" and contractions ("i'm", "i've", "i'll", "i'd")
  text = text
    .replace(/\bi\b/g, 'I')
    .replace(/\bi'(m|ve|ll|d)\b/gi, (_, suffix: string) => `I'${suffix.toLowerCase()}`);

  // 5. Capitalize the first letter of the text and after every sentence boundary (. ! ? or newline)
  text = text.replace(/(^|[.!?]\s+|\n+)([a-z])/g, (_, prefix: string, letter: string) => {
    return `${prefix}${letter.toUpperCase()}`;
  });

  // 6. Ensure the final sentence ends with clean terminal punctuation
  if (!/[.!?…"”']$/.test(text)) {
    text = `${text}.`;
  }

  return text;
}

/**
 * Deterministically toggles a user's like on a public notebook and computes the updated likesCount.
 */
export function toggleNotebookLikeState(
  currentLikedBy: string[] = [],
  voterId: string,
): {
  likesCount: number;
  likedBy: string[];
  liked: boolean;
} {
  const cleanVoter = (voterId || '').trim();
  const uniqueSet = new Set((currentLikedBy || []).filter(Boolean));
  if (!cleanVoter) {
    return {
      likesCount: uniqueSet.size,
      likedBy: Array.from(uniqueSet),
      liked: false,
    };
  }
  let liked = false;
  if (uniqueSet.has(cleanVoter)) {
    uniqueSet.delete(cleanVoter);
    liked = false;
  } else {
    uniqueSet.add(cleanVoter);
    liked = true;
  }
  const likedBy = Array.from(uniqueSet);
  return {
    likesCount: likedBy.length,
    likedBy,
    liked,
  };
}

/**
 * Computes social writer profile statistics across the writer's notebooks and public feed records.
 */
export function computeWriterSocialStats(
  notebooks: Notebook[],
  pagesByNotebook: Record<string, NotebookPage[]>,
  publicLikesByNotebookId: Record<string, number> = {},
): {
  publicBooksCount: number;
  privateBooksCount: number;
  publicCount: number;
  privateCount: number;
  totalLikesReceived: number;
  totalPagesCount: number;
  totalWordsCount: number;
} {
  const safeNotebooks = Array.isArray(notebooks) ? notebooks : [];
  let publicBooksCount = 0;
  let privateBooksCount = 0;
  let totalLikesReceived = 0;

  for (const nb of safeNotebooks) {
    if (nb.isPublic) {
      publicBooksCount += 1;
    } else {
      privateBooksCount += 1;
    }
    const feedLikes = publicLikesByNotebookId[nb.id];
    const bookLikes =
      typeof feedLikes === 'number'
        ? feedLikes
        : typeof nb.likesCount === 'number'
          ? nb.likesCount
          : Array.isArray(nb.likedBy)
            ? nb.likedBy.length
            : 0;
    totalLikesReceived += Math.max(0, bookLikes);
  }

  const allPages = Object.values(pagesByNotebook || {}).flat();
  const totalPagesCount = allPages.length;
  const totalWordsCount = calculateNotebookWordCount(allPages);

  return {
    publicBooksCount,
    privateBooksCount,
    publicCount: publicBooksCount,
    privateCount: privateBooksCount,
    totalLikesReceived,
    totalPagesCount,
    totalWordsCount,
  };
}

export interface RadialRingMetrics {
  r1Radius: number;
  r2Radius: number;
  r3Radius: number;
  spotlightPx: number;
  scale: number;
  ring2AngularStepDeg: number;
  ring3AngularStepDeg: number;
}

/**
 * Computes compact, guaranteed non-overlapping concentric radii for the 3-tier seamless radial tool menu.
 */
export function computeRadialRingLayout(viewportMinPx = 800): RadialRingMetrics {
  const r1Radius = 66;
  const r2Radius = 136;
  const r3Radius = 204;
  const spotlightPx = 490;
  const safeViewport = Number.isFinite(viewportMinPx) && viewportMinPx > 0 ? viewportMinPx : 800;
  const scale = Number(Math.min(1, Math.max(0.58, (safeViewport - 24) / spotlightPx)).toFixed(4));
  return {
    r1Radius,
    r2Radius,
    r3Radius,
    spotlightPx,
    scale,
    ring2AngularStepDeg: 26,
    ring3AngularStepDeg: 17.5,
  };
}

/**
 * Computes polar coordinates for a fan of items centered around baseAngleDeg.
 */
export function computeRadialFanPositions(
  baseAngleDeg: number,
  count: number,
  radius: number,
  stepDeg: number,
): Array<{ x: number; y: number; angleDeg: number }> {
  if (count <= 0) return [];
  return Array.from({ length: count }).map((_, idx) => {
    const angleDeg = baseAngleDeg + (idx - (count - 1) / 2) * stepDeg;
    const rad = (angleDeg * Math.PI) / 180;
    return {
      x: Math.cos(rad) * radius,
      y: Math.sin(rad) * radius,
      angleDeg,
    };
  });
}

const SUMMARY_STOPWORDS = new Set([
  'about', 'above', 'after', 'again', 'against', 'almost', 'alone', 'along', 'already', 'also',
  'although', 'always', 'among', 'another', 'around', 'because', 'before', 'being', 'below',
  'between', 'both', 'could', 'didn', 'does', 'doesn', 'doing', 'done', 'down', 'drawn',
  'during', 'each', 'entry', 'even', 'every', 'everything', 'felt', 'first', 'from', 'good',
  'great', 'hadn', 'have', 'having', 'here', 'herself', 'himself', 'into', 'just', 'keep',
  'kept', 'know', 'last', 'later', 'like', 'little', 'made', 'make', 'many', 'more', 'most',
  'much', 'must', 'myself', 'need', 'never', 'next', 'note', 'notes', 'nothing', 'only', 'other',
  'over', 'page', 'pages', 'photograph', 'photographs', 'quite', 'really', 'right', 'said',
  'same', 'shape', 'shapes', 'should', 'since', 'some', 'something', 'started', 'still', 'such',
  'take', 'than', 'that', 'their', 'them', 'then', 'there', 'these', 'they', 'thing', 'things',
  'think', 'this', 'those', 'though', 'through', 'time', 'today', 'together', 'told', 'took',
  'toward', 'under', 'until', 'very', 'visual', 'want', 'wanted', 'wasn', 'well', 'went',
  'were', 'what', 'when', 'where', 'which', 'while', 'will', 'with', 'without', 'would',
  'wrote', 'yesterday', 'your',
]);

/**
 * Generates an objective, factual summary directly grounded in the actual notebook pages—
 * reporting page titles, dates, concrete content excerpts, and actual high-frequency topic terms.
 */
export function buildFactualSummaryFallback(
  notebookTitle: string,
  pages: Array<{
    pageNumber: number;
    entryDate?: string;
    title?: string;
    textContent?: string;
    strokeCount?: number;
  }>,
  format: SummaryFormat = 'points',
): JournalSummaryResult {
  const safeTitle = (notebookTitle || 'Notebook').trim() || 'Notebook';
  const sorted = [...(Array.isArray(pages) ? pages : [])].sort(
    (a, b) => a.pageNumber - b.pageNumber,
  );
  const nonEmpty = sorted.filter(
    (p) =>
      (p.title && p.title.trim().length > 0) ||
      (p.textContent && p.textContent.trim().length > 0) ||
      (p.strokeCount || 0) > 0,
  );

  if (nonEmpty.length === 0) {
    const emptyMsg = `"${safeTitle}" currently has ${sorted.length || 1} blank page${sorted.length === 1 ? '' : 's'} with no recorded text or sketches yet.`;
    return {
      overview: emptyMsg,
      points: [emptyMsg],
      actionItems: ['Add a page title, written entry, or sketch to summarize.'],
      format,
      themes: ['Empty Pages'],
      highlights: [],
    };
  }

  let totalWords = 0;
  let totalSketches = 0;
  const termCounts = new Map<string, number>();
  const highlights: Array<{ pageNumber: number; note: string }> = [];
  const points: string[] = [];
  const actionItems: string[] = [];

  for (const p of nonEmpty) {
    const rawBody = p.textContent || '';
    const cleanBody = rawBody.replace(/\s+/g, ' ').trim();
    const cleanPageTitle = (p.title || '').trim();
    totalWords += countWordsInText(`${cleanPageTitle} ${cleanBody}`);
    totalSketches += p.strokeCount || 0;

    // Extract unchecked checklist items / action cues
    for (const line of rawBody.split('\n')) {
      const trimmed = line.trim();
      if (/^\[ \]\s+/.test(trimmed)) {
        actionItems.push(trimmed.replace(/^\[ \]\s+/, '').trim());
      } else if (/^\[x\]\s+/i.test(trimmed)) {
        points.push(`Completed: ${trimmed.replace(/^\[x\]\s+/i, '').trim()} (p.${p.pageNumber})`);
      }
    }

    // Tally top meaningful content terms from actual page title & text
    const tokens = `${cleanPageTitle} ${cleanBody}`
      .toLowerCase()
      .replace(/[^a-z0-9\s'-]/g, ' ')
      .split(/\s+/);
    for (const rawToken of tokens) {
      const token = rawToken.replace(/^['-]+|['-]+$/g, '');
      if (token.length >= 4 && !SUMMARY_STOPWORDS.has(token) && !/^\d+$/.test(token)) {
        termCounts.set(token, (termCounts.get(token) || 0) + 1);
      }
    }

    if (highlights.length < 6) {
      const datePrefix = p.entryDate ? `(${p.entryDate}) ` : '';
      const heading = cleanPageTitle ? `${cleanPageTitle}: ` : '';
      let snippet = cleanBody;
      if (!snippet && (p.strokeCount || 0) > 0) {
        snippet = `Contains ${p.strokeCount} drawn stroke${p.strokeCount === 1 ? '' : 's'}.`;
      } else if (snippet.length > 150) {
        snippet = `${snippet.slice(0, 147).trimEnd()}...`;
      }
      const noteText = `${datePrefix}${heading}${snippet}`.trim();
      highlights.push({
        pageNumber: p.pageNumber,
        note: noteText,
      });
      if (points.length < 6) {
        points.push(`Page ${p.pageNumber}${cleanPageTitle ? ` (${cleanPageTitle})` : ''}: ${snippet}`);
      }
    }
  }

  const dates = nonEmpty.map((p) => (p.entryDate || '').trim()).filter(Boolean).sort();
  const dateRangeText =
    dates.length > 1 && dates[0] !== dates[dates.length - 1]
      ? ` spanning ${dates[0]} to ${dates[dates.length - 1]}`
      : dates.length === 1
        ? ` dated ${dates[0]}`
        : '';

  const pageSummaries = nonEmpty
    .slice(0, 3)
    .map((p) => {
      const label = p.title?.trim() ? `"${p.title.trim()}" (p.${p.pageNumber})` : `Page ${p.pageNumber}`;
      const body = (p.textContent || '').replace(/\s+/g, ' ').trim();
      const firstSentence = body ? body.split(/(?<=[.!?])\s+/)[0] : '';
      const clipped =
        firstSentence.length > 90 ? `${firstSentence.slice(0, 87).trimEnd()}...` : firstSentence;
      return clipped ? `${label}: ${clipped}` : label;
    })
    .join(' ');

  const overview = `"${safeTitle}" contains ${nonEmpty.length} active page${nonEmpty.length === 1 ? '' : 's'}${dateRangeText} (${totalWords} words${totalSketches > 0 ? `, ${totalSketches} strokes/shapes` : ''}). ${pageSummaries}`.trim();

  const sortedTerms = Array.from(termCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 4)
    .map(([word]) => word.charAt(0).toUpperCase() + word.slice(1));

  const themes =
    sortedTerms.length > 0
      ? sortedTerms
      : totalSketches > 0
        ? ['Sketches & Diagrams']
        : ['Recorded Entries'];

  const dedupPoints = Array.from(new Set(points)).slice(0, 6);
  const finalActions =
    actionItems.length > 0
      ? Array.from(new Set(actionItems)).slice(0, 6)
      : highlights.slice(0, 3).map((h) => `Follow up on Page ${h.pageNumber}: ${h.note}`);

  return {
    overview,
    points: dedupPoints.length > 0 ? dedupPoints : [overview],
    actionItems: finalActions,
    format,
    themes,
    highlights,
  };
}

function toEpochMs(val: number | string | undefined): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim()) {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

/**
 * Deterministically merges public community records from Firestore and the server backup store,
 * deduplicating by notebookId, keeping the newest content/metadata, and honoring hidden/private removals.
 */
export function mergePublicNotebookFeeds(
  primaryRecords: PublicNotebookRecord[],
  secondaryRecords: PublicNotebookRecord[],
  hiddenNotebookIds: Set<string> = new Set(),
): PublicNotebookRecord[] {
  const byId = new Map<string, PublicNotebookRecord>();

  const ingest = (rec: PublicNotebookRecord) => {
    if (!rec || !rec.notebookId || hiddenNotebookIds.has(rec.notebookId)) return;
    const existing = byId.get(rec.notebookId);
    if (!existing) {
      const likedBy = Array.from(new Set(rec.likedBy || []));
      byId.set(rec.notebookId, {
        ...rec,
        likedBy,
        likesCount: Math.max(rec.likesCount || 0, likedBy.length),
      });
      return;
    }

    const existingTs = Math.max(
      toEpochMs(existing.updatedAt),
      toEpochMs(existing.notebook?.updatedAt),
    );
    const incomingTs = Math.max(
      toEpochMs(rec.updatedAt),
      toEpochMs(rec.notebook?.updatedAt),
    );
    const newer = incomingTs >= existingTs ? rec : existing;
    const older = incomingTs >= existingTs ? existing : rec;
    const mergedLikedBy = Array.from(
      new Set([...(existing.likedBy || []), ...(rec.likedBy || [])]),
    );

    byId.set(rec.notebookId, {
      ...newer,
      authorName: newer.authorName || older.authorName || 'Writer',
      authorAvatarUrl: newer.authorAvatarUrl || older.authorAvatarUrl || '',
      authorBio: newer.authorBio || older.authorBio || '',
      pages:
        newer.pages && newer.pages.length > 0
          ? newer.pages
          : older.pages || [],
      likedBy: mergedLikedBy,
      likesCount: Math.max(newer.likesCount || 0, older.likesCount || 0, mergedLikedBy.length),
    });
  };

  for (const r of primaryRecords || []) ingest(r);
  for (const r of secondaryRecords || []) ingest(r);

  return Array.from(byId.values()).sort((a, b) => {
    if ((b.likesCount || 0) !== (a.likesCount || 0)) {
      return (b.likesCount || 0) - (a.likesCount || 0);
    }
    return toEpochMs(b.updatedAt) - toEpochMs(a.updatedAt);
  });
}

/**
 * Extracts and normalizes all attached photo entries (supporting data URIs, blob URLs,
 * and external http(s) URLs stored in `dataUrl`, `url`, `src`, or legacy `photoUrls`)
 * from a notebook page object in ascending layer order.
 */
export function extractPagePhotoSources(
  page: Omit<Partial<NotebookPage>, 'photos'> & {
    photoUrls?: string[];
    photos?: Array<Partial<PlacedPhoto> & { url?: string; src?: string }>;
  },
): PlacedPhoto[] {
  if (!page || typeof page !== 'object') return [];
  const results: PlacedPhoto[] = [];
  const seenKeys = new Set<string>();

  const pushNormalized = (
    raw: Partial<PlacedPhoto> & { url?: string; src?: string },
    index: number,
  ) => {
    const resolvedSrc = String(raw.dataUrl || raw.url || raw.src || '').trim();
    if (!resolvedSrc) return;
    const dedupKey = raw.id ? `id:${raw.id}` : `src:${resolvedSrc}:${index}`;
    if (seenKeys.has(dedupKey)) return;
    seenKeys.add(dedupKey);

    results.push({
      id: raw.id || `ph-extracted-${index}`,
      dataUrl: resolvedSrc,
      caption: typeof raw.caption === 'string' ? raw.caption : '',
      x: typeof raw.x === 'number' && Number.isFinite(raw.x) ? raw.x : 14 + (index * 8) % 36,
      y: typeof raw.y === 'number' && Number.isFinite(raw.y) ? raw.y : 38 + (index * 8) % 28,
      width: typeof raw.width === 'number' && Number.isFinite(raw.width) && raw.width > 4 ? raw.width : 44,
      aspectRatio:
        typeof raw.aspectRatio === 'number' && Number.isFinite(raw.aspectRatio) && raw.aspectRatio > 0
          ? raw.aspectRatio
          : 1.33,
      rotation: typeof raw.rotation === 'number' && Number.isFinite(raw.rotation) ? raw.rotation : 0,
      hasBorder: raw.hasBorder !== false,
      hasTape: Boolean(raw.hasTape),
      tapeColor: typeof raw.tapeColor === 'string' && raw.tapeColor ? raw.tapeColor : '#E4D5B7',
      layerOrder:
        typeof raw.layerOrder === 'number' && Number.isFinite(raw.layerOrder)
          ? raw.layerOrder
          : index + 1,
      createdAt:
        typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : index + 1,
    });
  };

  if (Array.isArray(page.photos)) {
    page.photos.forEach((ph, idx) => {
      if (ph && typeof ph === 'object') {
        pushNormalized(ph, idx);
      }
    });
  }

  if (Array.isArray(page.photoUrls)) {
    page.photoUrls.forEach((url, idx) => {
      if (typeof url === 'string' && url.trim()) {
        const alreadyPresent = results.some((r) => r.dataUrl === url.trim());
        if (!alreadyPresent) {
          pushNormalized({ dataUrl: url.trim() }, results.length + idx);
        }
      }
    });
  }

  return results.sort((a, b) => (a.layerOrder || 0) - (b.layerOrder || 0));
}

/**
 * Incrementally parses streamed Gemini summary text into structured JournalSummaryResult fields
 * for Bullet Points ('points'), Paragraph ('paragraph'), and Action Items ('actions') formats.
 */
export function parseStreamingSummaryText(
  rawText: string,
  format: SummaryFormat = 'points',
): JournalSummaryResult {
  const cleaned = (rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/^```(?:markdown|text|json)?\s*/i, '')
    .replace(/\s*```$/i, '');

  const lines = cleaned.split('\n');
  const mainLines: string[] = [];
  const themes: string[] = [];
  const highlights: Array<{ pageNumber: number; note: string }> = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (format === 'paragraph' && mainLines.length > 0 && mainLines[mainLines.length - 1] !== '') {
        mainLines.push('');
      }
      continue;
    }

    const themeMatch = trimmed.match(/^(?:[-*•]\s*)?\*{0,2}Themes?\*{0,2}\s*:\s*(.+)$/i);
    if (themeMatch) {
      const parsedThemes = themeMatch[1]
        .split(/[,|·]/)
        .map((t) => t.replace(/^[-*•\s]+|\*{1,2}/g, '').trim())
        .filter(Boolean)
        .slice(0, 5);
      for (const t of parsedThemes) {
        if (!themes.includes(t)) themes.push(t);
      }
      continue;
    }

    if (/^\*{0,2}(?:Page Notes?|Highlights?)\*{0,2}\s*:?\s*$/i.test(trimmed)) {
      continue;
    }

    const pageNoteMatch = trimmed.match(
      /^(?:[-*•]\s*)?\*{0,2}Page\s+(\d+)\*{0,2}\s*:\s*(.+)$/i,
    );
    if (pageNoteMatch) {
      const pageNumber = Number(pageNoteMatch[1]);
      const note = pageNoteMatch[2].replace(/\*{1,2}/g, '').trim();
      if (Number.isFinite(pageNumber) && pageNumber > 0 && note) {
        const existingIdx = highlights.findIndex((h) => h.pageNumber === pageNumber);
        if (existingIdx >= 0) {
          highlights[existingIdx] = { pageNumber, note };
        } else {
          highlights.push({ pageNumber, note });
        }
      }
      continue;
    }

    if (/^#{1,4}\s*(?:Bullet Points|Summary|Overview|Paragraph|Action Items)\s*:?\s*$/i.test(trimmed)) {
      continue;
    }

    mainLines.push(trimmed);
  }

  const stripItemPrefix = (line: string): string =>
    line
      .replace(/^[-*•]\s*\[[xX ]?\]\s*/, '')
      .replace(/^\[[xX ]?\]\s*/, '')
      .replace(/^[-*•]\s+/, '')
      .replace(/^\d+[.)]\s+/, '')
      .trim();

  if (format === 'paragraph') {
    const paragraphText = mainLines
      .map((l) => l.replace(/\*{2}(.*?)\*{2}/g, '$1').trim())
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      overview: paragraphText,
      points: paragraphText ? [paragraphText] : [],
      actionItems: [],
      format,
      themes,
      highlights,
    };
  }

  const extractedItems = mainLines
    .map(stripItemPrefix)
    .filter((item) => item.length > 0 && !/^(?:[-*•]+|\[\s*\]?)$/.test(item));

  if (format === 'actions') {
    return {
      overview: extractedItems.join(' '),
      points: [],
      actionItems: extractedItems,
      format,
      themes,
      highlights,
    };
  }

  return {
    overview: extractedItems.join(' '),
    points: extractedItems,
    actionItems: [],
    format,
    themes,
    highlights,
  };
}

/**
 * Determines whether PDF export and browser printing are permitted for the currently opened notebook.
 * Strictly blocks printing/exporting on public community books, expired/revoked loans, and loans
 * where allowExportPdf is false.
 */
export function canExportOrPrintNotebook(params: {
  isBorrowedSession: boolean;
  isBorrowedExpired: boolean;
  isPublicCommunityView: boolean;
  allowExportPdf?: boolean;
}): boolean {
  if (params.isPublicCommunityView) return false;
  if (params.isBorrowedExpired) return false;
  if (params.isBorrowedSession) {
    return Boolean(params.allowExportPdf);
  }
  return true;
}

/**
 * Returns true ONLY when the currently signed-in owner is previewing one of their own notebooks
 * under a loan banner (not when an external borrower opened a shared loan link).
 */
export function isOwnerLoanPreviewSession(params: {
  activeLoan: { notebookId: string } | null;
  hasExternalBorrowedRecord: boolean;
  hasLockedLoanShell: boolean;
  ownedNotebookIds: string[];
}): boolean {
  if (!params.activeLoan) return false;
  if (params.hasExternalBorrowedRecord || params.hasLockedLoanShell) return false;
  return params.ownedNotebookIds.includes(params.activeLoan.notebookId);
}

/**
 * Merges consecutive finalized speech recognition segments while deduplicating
 * overlapping boundary words that browsers sometimes re-emit on restart.
 */
export function mergeSpeechTranscriptSegments(
  existingFinal: string,
  newlyFinal: string,
): string {
  const left = (existingFinal || '').replace(/\s+/g, ' ').trim();
  const right = (newlyFinal || '').replace(/\s+/g, ' ').trim();
  if (!left) return right;
  if (!right) return left;

  const normalizeWord = (w: string) =>
    w
      .toLowerCase()
      .replace(/^[^a-z0-9']+|[^a-z0-9']+$/gi, '');

  const leftWords = left.split(' ');
  const rightWords = right.split(' ');
  const maxOverlap = Math.min(6, leftWords.length, rightWords.length);

  for (let overlap = maxOverlap; overlap >= 1; overlap--) {
    let allMatch = true;
    for (let i = 0; i < overlap; i++) {
      const a = normalizeWord(leftWords[leftWords.length - overlap + i]);
      const b = normalizeWord(rightWords[i]);
      if (!a || !b || a !== b) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) {
      const remainder = rightWords.slice(overlap).join(' ');
      return remainder ? `${left} ${remainder}` : left;
    }
  }

  return `${left} ${right}`;
}

/**
 * Maps Web Audio AnalyserNode frequency bin values (0..255) into a symmetrical
 * array of normalized bar heights in [0.16, 1.0] plus overall voice energy [0, 1].
 */
export function computeVoiceWaveformBars(
  frequencyBins: ArrayLike<number>,
  barCount = 9,
): { bars: number[]; energy: number } {
  const safeCount = Math.max(3, Math.floor(barCount));
  const len = frequencyBins?.length || 0;
  if (len === 0) {
    return {
      bars: Array.from({ length: safeCount }, () => 0.18),
      energy: 0,
    };
  }

  // Focus on human speech spectral range (skip DC bin 0; concentrate on lower-mid bins)
  const startBin = len > 4 ? 1 : 0;
  const endBin = Math.max(startBin + 1, Math.min(len, Math.ceil(len * 0.52)));
  const usableCount = endBin - startBin;

  const half = Math.ceil(safeCount / 2);
  const halfLevels: number[] = [];
  let energySum = 0;

  for (let h = 0; h < half; h++) {
    const bandStart = startBin + Math.floor((h / half) * usableCount);
    const bandEnd = Math.max(
      bandStart + 1,
      startBin + Math.floor(((h + 1) / half) * usableCount),
    );
    let bandTotal = 0;
    for (let b = bandStart; b < bandEnd; b++) {
      const raw = Number(frequencyBins[b]) || 0;
      bandTotal += Math.max(0, Math.min(255, raw));
    }
    const avgNorm = bandTotal / ((bandEnd - bandStart) * 255);
    // Gentle non-linear boost so normal conversational voice moves bars vividly
    const shaped = Math.min(1, Math.pow(avgNorm * 1.45, 0.82));
    halfLevels.push(shaped);
    energySum += shaped;
  }

  const centerIdx = (safeCount - 1) / 2;
  const bars: number[] = [];
  for (let i = 0; i < safeCount; i++) {
    const dist = Math.abs(i - centerIdx);
    const bandIdx = Math.min(half - 1, Math.floor(dist));
    const envelopeWeight = 1 - (dist / Math.max(1, centerIdx + 0.5)) * 0.32;
    const baseline = 0.18 + (1 - dist / Math.max(1, centerIdx + 0.5)) * 0.08;
    const height = Math.max(
      0.16,
      Math.min(1, baseline + halfLevels[bandIdx] * envelopeWeight * 0.84),
    );
    bars.push(Number(height.toFixed(3)));
  }

  const energy = Number(Math.max(0, Math.min(1, energySum / half)).toFixed(3));
  return { bars, energy };
}

/**
 * Computes normalized time-domain RMS amplitude [0, 1] from Web Audio
 * AnalyserNode.getByteTimeDomainData() samples centered at 128.
 */
export function computeTimeDomainRms(timeDomainBytes: ArrayLike<number>): number {
  const len = timeDomainBytes?.length || 0;
  if (len === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const sample = ((Number(timeDomainBytes[i]) || 128) - 128) / 128;
    sumSq += sample * sample;
  }
  return Number(Math.min(1, Math.sqrt(sumSq / len)).toFixed(4));
}

const KNOWN_SILENCE_HALLUCINATIONS = new Set([
  'no speech',
  'no speech detected',
  'no audio',
  'no audio detected',
  'silence',
  'silent',
  'blank audio',
  'blank',
  'empty',
  'empty string',
  'none',
  'n/a',
  'null',
  'inaudible',
  'unintelligible',
  'background noise',
  'ambient noise',
  'music',
  'applause',
  'thank you',
  'thanks',
  'thank you for watching',
  'thanks for watching',
  'thank you for listening',
  'please subscribe',
  'subscribe',
  'like and subscribe',
  'subtitles by the amara org community',
  'amara org',
  'the audio contains only silence',
  'the audio contains only silence or background noise',
  'there is no speech in the audio',
  'there is no spoken audio',
  'no spoken words',
]);

/**
 * Strips non-speech markers and rejects silence/hallucination artifacts returned by STT models.
 */
export function sanitizeVoiceTranscriptResult(
  rawText: string,
  hasBrowserDraft = false,
): string {
  if (!rawText || typeof rawText !== 'string') return '';

  let cleaned = rawText
    .replace(/\[\[\s*NO[_\s-]*SPEECH\s*\]\]/gi, ' ')
    .replace(/\[(?:silence|silent|no speech|no audio|inaudible|unintelligible|blank[_\s]?audio|music|applause|background noise|ambient noise|noise|breathing|cough|laughter|static)\]/gi, ' ')
    .replace(/\((?:silence|silent|no speech|no audio|inaudible|unintelligible|blank[_\s]?audio|music|applause|background noise|ambient noise|noise|breathing|cough|laughter|static)\)/gi, ' ')
    .replace(/<(?:silence|no speech|nospeech|noise)>/gi, ' ')
    .replace(/^["'`“”]+|["'`“”]+$/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!cleaned) return '';

  // Reject punctuation-only output (e.g. "...", ".", "-")
  if (!/[a-z0-9\u00C0-\u024F\u0400-\u04FF\u0600-\u06FF\u0900-\u097F\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/i.test(cleaned)) {
    return '';
  }

  const normalized = cleaned
    .toLowerCase()
    .replace(/[^a-z0-9\s/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Always reject explicit model meta-responses about silence/empty audio
  if (
    /^(?:the audio (?:contains|has) (?:only )?(?:silence|no speech|background noise)|there is no (?:speech|spoken|audio)|no (?:speech|spoken words|audio) (?:detected|heard|found)|cannot transcribe|unable to transcribe)/i.test(
      normalized,
    )
  ) {
    return '';
  }

  // When there is no live browser speech draft confirming the user actually spoke,
  // reject well-known single-phrase STT silence hallucinations
  if (!hasBrowserDraft && KNOWN_SILENCE_HALLUCINATIONS.has(normalized)) {
    return '';
  }

  return cleaned;
}

/**
 * Formats live finalized speech recognition segments in real time so words appear
 * naturally capitalized and punctuated while dictating, without forcing a premature
 * period at the end of an unfinished sentence.
 */
export function formatLiveVoiceDraft(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
  if (!text) return '';

  text = text
    .replace(/\bnew paragraph\b/gi, '\n\n')
    .replace(/\bnew line\b/gi, '\n')
    .replace(/\bfull stop\b/gi, '.')
    .replace(/\bperiod\b/gi, '.')
    .replace(/\bcomma\b/gi, ',')
    .replace(/\bquestion mark\b/gi, '?')
    .replace(/\bexclamation (?:mark|point)\b/gi, '!')
    .replace(/\s+([,.;!?])/g, '$1')
    .replace(/([,.;!?])([^\s\n])/g, '$1 $2')
    .replace(/\bi\b/g, 'I')
    .replace(/\bi'm\b/gi, "I'm")
    .replace(/\bi've\b/gi, "I've")
    .replace(/\bi'll\b/gi, "I'll")
    .replace(/\bi'd\b/gi, "I'd")
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();

  // Capitalize start of text, after sentence punctuation, and after line breaks
  text = text.replace(/(^|[.!?]\s+|\n+)([a-z])/g, (_, prefix: string, ch: string) => {
    return `${prefix}${ch.toUpperCase()}`;
  });

  return text;
}

/**
 * Computes normalized RMS amplitude [0, 1] directly from Web Audio Float32 PCM samples.
 */
export function computeFloat32Rms(samples: ArrayLike<number>): number {
  const len = samples?.length || 0;
  if (len === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const v = Number(samples[i]) || 0;
    sumSq += v * v;
  }
  return Number(Math.min(1, Math.sqrt(sumSq / len)).toFixed(4));
}

/**
 * Linearly resamples mono Float32 PCM audio from inputSampleRate to targetSampleRate (default 16kHz)
 * and encodes as clamped 16-bit signed little-endian PCM for Gemini Live audio streaming.
 */
export function downsampleFloat32ToInt16Pcm(
  input: ArrayLike<number>,
  inputSampleRate: number,
  targetSampleRate = 16000,
): Int16Array {
  const inLen = input?.length || 0;
  if (inLen === 0 || !Number.isFinite(inputSampleRate) || inputSampleRate <= 0) {
    return new Int16Array(0);
  }
  const safeTargetRate = Math.max(8000, Math.round(targetSampleRate));
  if (Math.round(inputSampleRate) === safeTargetRate) {
    const out = new Int16Array(inLen);
    for (let i = 0; i < inLen; i++) {
      const clamped = Math.max(-1, Math.min(1, Number(input[i]) || 0));
      out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    }
    return out;
  }

  const ratio = inputSampleRate / safeTargetRate;
  const outLen = Math.max(1, Math.floor(inLen / ratio));
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcPos = i * ratio;
    const idx0 = Math.min(inLen - 1, Math.floor(srcPos));
    const idx1 = Math.min(inLen - 1, idx0 + 1);
    const frac = srcPos - idx0;
    const s0 = Number(input[idx0]) || 0;
    const s1 = Number(input[idx1]) || 0;
    const sample = s0 + (s1 - s0) * frac;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }
  return out;
}

/**
 * Encodes an Int16Array of little-endian PCM samples into a base64 string without stack overflow.
 */
export function int16PcmToBase64(pcm: Int16Array): string {
  if (!pcm || pcm.length === 0) return '';
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  if (typeof Buffer !== 'undefined' && typeof btoa === 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    let piece = '';
    for (let j = 0; j < sub.length; j++) {
      piece += String.fromCharCode(sub[j]);
    }
    binary += piece;
  }
  return btoa(binary);
}


