import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  Columns2,
  Compass,
  Copy,
  Download,
  Edit3,
  Eraser,
  Eye,
  FileDown,
  FileText,
  Globe,
  Heart,
  LayoutGrid,
  Loader2,
  Lock,
  Menu,
  Mic,
  PenTool,
  Plus,
  Printer,
  Settings2,
  Share2,
  Shapes,
  Sparkles,
  Trash2,
  Type,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  ActiveToolMode,
  AnimationMode,
  JournalSummaryResult,
  Notebook,
  NotebookLoan,
  NotebookPage,
  PenConfig,
  PlacedPhoto,
  PlacedShape,
  PublicNotebookRecord,
  ShapeKind,
  SummaryFormat,
  SyncStatus,
  ThemeStyle,
} from '../types/journal';
import {
  BOOKMARK_SWATCH_PALETTE,
  buildMinimalPdfBinary,
  buildPageWithDocumentState,
  buildServerLoanShareUrl,
  canExportOrPrintNotebook,
  clampPageNumber,
  clampPhotoTransform,
  clampShapeTransform,
  extractPagePhotoSources,
  extractRichLinesForPdf,
  extractSummaryPageInput,
  formatHandwrittenDate,
  formatLoanRemainingTime,
  generateShortLoanId,
  getCalendarDaysForMonth,
  getCoverBackdrop,
  getPageDocumentState,
  getThemePalette,
  isLoanActive,
  parseStreamingSummaryText,
  plainTextToHtml,
  stripHtmlToPlainText,
  type PageDocumentState,
} from '../utils/journalLogic';
import { sanitizeImageUrl, sanitizeRichTextHtml } from '../utils/htmlSanitizer';
import {
  compressUploadedImageToDataUrl,
  getStudioSamplePhotos,
} from '../utils/samplePhotos';
import { soundEngine } from '../utils/soundEffects';
import {
  PageCanvasSurface,
  renderShapeSvgElement,
  type PageCanvasVoiceHandle,
  type PageVoiceStatus,
} from './PageCanvasSurface';
import { PenBoxTray, type SelectionFormatCommand } from './PenBoxTray';
import { VoiceRecorder } from './VoiceRecorder';
import {
  ACTIVE_VOICE_ENGINE,
  TINYASR_LANGUAGES,
  getSavedTinyAsrLanguageId,
  getSavedVoiceEngineChoice,
  getTinyAsrLanguageOption,
  isTinyAsrLanguageCached,
  preloadTinyAsrLanguage,
  resolveRadialVoiceAction,
  saveTinyAsrLanguageId,
  saveVoiceEngineChoice,
  type VoiceEngineMode,
} from '../services/tinyAsrEngine';

interface NotebookSpreadViewProps {
  notebook: Notebook;
  pages: NotebookPage[];
  initialPageNumber?: number;
  onPageNumberChange?: (pageNum: number) => void;
  theme?: ThemeStyle;
  loans?: NotebookLoan[];
  activeLoan?: NotebookLoan | null;
  publicRecord?: PublicNotebookRecord | null;
  isLikedByCurrentUser?: boolean;
  isSignedIn?: boolean;
  onRequireSignIn?: (message: string) => void;
  onToggleLikePublicBook?: (notebookId: string) => void;
  syncStatus: SyncStatus;
  soundEnabled: boolean;
  soundVolume: number;
  animationMode: AnimationMode;
  onCloseNotebook: () => void;
  onOpenNotebookSettings: () => void;
  onUpdateNotebookMeta: (patch: Partial<Notebook>) => void;
  onUpdatePage: (updatedPage: NotebookPage) => void;
  onAddPage: (entryDate?: string) => NotebookPage;
  onDeletePage: (pageId: string) => void;
  onCreateLoan?: (loan: NotebookLoan) => void | boolean | Promise<boolean>;
  onRevokeLoan?: (loanId: string) => void;
  onDeleteLoan?: (loanId: string) => void;
  onSelectActiveLoan?: (loan: NotebookLoan | null) => void;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const BOOKMARK_RIBBON_COLORS = BOOKMARK_SWATCH_PALETTE;

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function renderPageSketchesToPreviewDataUrl(page: NotebookPage): string | undefined {
  const strokes = page.strokes || [];
  const shapes = page.shapes || [];
  if (strokes.length === 0 && shapes.length === 0) return undefined;

  try {
    const w = 500;
    const h = 675;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    ctx.fillStyle = page.pageColor || '#FAF6F0';
    ctx.fillRect(0, 0, w, h);

    const sx = w / 1000;
    const sy = h / 1350;

    for (const stroke of strokes) {
      if (!stroke.points || stroke.points.length === 0) continue;
      ctx.save();
      ctx.strokeStyle = stroke.color || '#2C2623';
      ctx.fillStyle = stroke.color || '#2C2623';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = stroke.instrument === 'marker' ? 0.35 : stroke.opacity || 0.95;
      ctx.lineWidth = Math.max(1.5, (stroke.size || 3) * sx);
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x * sx, stroke.points[0].y * sy);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x * sx, stroke.points[i].y * sy);
      }
      ctx.stroke();
      ctx.restore();
    }

    for (const sh of shapes) {
      ctx.save();
      const px = (sh.x / 100) * w;
      const py = (sh.y / 100) * h;
      const pw = (sh.width / 100) * w;
      const ph = (sh.height / 100) * h;
      ctx.strokeStyle = sh.color || '#2C2623';
      ctx.lineWidth = Math.max(1.5, sh.strokeWidth || 2);
      if (sh.dashed) ctx.setLineDash([5, 4]);
      if (sh.kind === 'circle') {
        ctx.beginPath();
        ctx.ellipse(px + pw / 2, py + ph / 2, pw / 2, ph / 2, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (sh.kind === 'line' || sh.kind === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(px, py + ph / 2);
        ctx.lineTo(px + pw, py + ph / 2);
        ctx.stroke();
      } else {
        ctx.strokeRect(px, py, pw, ph);
      }
      ctx.restore();
    }

    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return undefined;
  }
}

interface LoadedCanvasImage {
  img: HTMLImageElement;
  cleanup: () => void;
}

function decodeHtmlImage(
  src: string,
  crossOriginMode: 'anonymous' | 'none' = 'none',
  cleanup: () => void = () => {},
): Promise<LoadedCanvasImage | null> {
  if (!src || typeof Image === 'undefined') {
    cleanup();
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const done = (result: LoadedCanvasImage | null) => {
      if (settled) return;
      settled = true;
      if (!result) cleanup();
      resolve(result);
    };
    const timer = window.setTimeout(() => done(null), 6500);
    if (crossOriginMode === 'anonymous') {
      img.crossOrigin = 'anonymous';
    }
    img.onload = async () => {
      window.clearTimeout(timer);
      try {
        if (typeof img.decode === 'function') {
          await img.decode();
        }
      } catch {
        // decode may throw on some valid data URIs; proceed if naturalWidth > 0
      }
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        done({ img, cleanup });
      } else {
        done(null);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      done(null);
    };
    img.src = src;
  });
}

async function fetchUrlAsObjectUrl(fetchUrl: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(fetchUrl, { signal: controller.signal });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob || blob.size === 0) return null;
    return URL.createObjectURL(blob);
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function loadImageForCanvas(src: string): Promise<LoadedCanvasImage | null> {
  const trimmed = (src || '').trim();
  if (!trimmed || typeof Image === 'undefined') return null;

  const isLocalOrInline =
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('/') ||
    (typeof window !== 'undefined' && trimmed.startsWith(window.location.origin));

  if (isLocalOrInline) {
    return decodeHtmlImage(trimmed, 'none');
  }

  // External HTTP(S) URL: 1) try CORS fetch -> Blob -> ObjectURL
  if (/^https?:\/\//i.test(trimmed)) {
    const directBlobUrl = await fetchUrlAsObjectUrl(trimmed);
    if (directBlobUrl) {
      const decoded = await decodeHtmlImage(directBlobUrl, 'none', () => {
        URL.revokeObjectURL(directBlobUrl);
      });
      if (decoded) return decoded;
    }

    // 2) Fallback through Daybook same-origin media proxy so canvas never taints
    const proxyUrl = `/api/media/proxy?url=${encodeURIComponent(trimmed)}`;
    const proxiedBlobUrl = await fetchUrlAsObjectUrl(proxyUrl);
    if (proxiedBlobUrl) {
      const decoded = await decodeHtmlImage(proxiedBlobUrl, 'none', () => {
        URL.revokeObjectURL(proxiedBlobUrl);
      });
      if (decoded) return decoded;
    }

    // 3) Final attempt via CORS Image tag
    return decodeHtmlImage(trimmed, 'anonymous');
  }

  return decodeHtmlImage(trimmed, 'anonymous');
}

async function renderPageToJpegBytes(
  page: NotebookPage,
  notebook: Notebook,
): Promise<{
  jpegBytes: Uint8Array;
  widthPx: number;
  heightPx: number;
  embeddedPhotoCount: number;
  failedPhotoCount: number;
}> {
  const widthPx = 794;
  const heightPx = 1123;
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      jpegBytes: new Uint8Array(),
      widthPx,
      heightPx,
      embeddedPhotoCount: 0,
      failedPhotoCount: 0,
    };
  }

  // 1. Paper Background
  ctx.fillStyle = page.pageColor || notebook.defaultPageColor || '#FAF6F0';
  ctx.fillRect(0, 0, widthPx, heightPx);

  // 2. Paper Ruled / Dotted Pattern
  const paperStyle = notebook.defaultPaperStyle || page.paperStyle || 'ruled';
  if (paperStyle === 'ruled') {
    ctx.strokeStyle = 'rgba(130, 110, 95, 0.22)';
    ctx.lineWidth = 1;
    for (let y = 130; y < heightPx - 60; y += 32) {
      ctx.beginPath();
      ctx.moveTo(56, y);
      ctx.lineTo(widthPx - 48, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(200, 125, 116, 0.35)';
    ctx.beginPath();
    ctx.moveTo(64, 0);
    ctx.lineTo(64, heightPx);
    ctx.stroke();
  } else if (paperStyle === 'dotted') {
    ctx.fillStyle = 'rgba(130, 110, 95, 0.32)';
    for (let y = 120; y < heightPx - 60; y += 24) {
      for (let x = 56; x < widthPx - 48; x += 24) {
        ctx.beginPath();
        ctx.arc(x, y, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 3. Header: Page Title & Handwritten Date
  const docState = getPageDocumentState(page, notebook.defaultFontFamily || 'Caveat', '#2C2623');
  ctx.strokeStyle = 'rgba(82, 64, 53, 0.38)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(74, 96);
  ctx.lineTo(widthPx - 56, 96);
  ctx.stroke();

  ctx.fillStyle = docState.color || '#2C241E';
  ctx.font = `600 28px "${docState.fontFamily || 'Caveat'}", Georgia, serif`;
  ctx.fillText(page.title || 'Untitled Entry', 76, 84);

  if (page.entryDate) {
    const dateStr = formatHandwrittenDate(page.entryDate);
    ctx.fillStyle = '#524035';
    ctx.font = '600 20px "Caveat", Georgia, serif';
    const dateWidth = ctx.measureText(dateStr).width;
    ctx.fillText(dateStr, widthPx - 60 - dateWidth, 84);
  }

  // 4. Rich Body Text + Interactive Checklists + Strikethrough (Word-wrapped across A4 lines)
  const richLines = extractRichLinesForPdf(docState.htmlContent || '', docState.text || '');
  const fontSize = docState.fontSize || 24;
  const textColor = docState.color || '#2C2623';
  ctx.font = `${fontSize}px "${docState.fontFamily || 'Caveat'}", Georgia, serif`;

  let cursorY = 148;
  const startX = 76;

  for (const line of richLines) {
    if (cursorY > heightPx - 70) break;
    if (!line.isCheckbox && !line.text.trim()) {
      cursorY += 32;
      continue;
    }

    const lineStartX = line.isCheckbox ? startX + 26 : startX;
    const lineMaxWidth = widthPx - lineStartX - 64;

    if (line.isCheckbox) {
      ctx.save();
      const boxSize = 15;
      const boxY = cursorY - 14;
      ctx.lineWidth = 1.6;
      if (line.checked) {
        ctx.fillStyle = '#617B62';
        ctx.strokeStyle = '#617B62';
        ctx.beginPath();
        ctx.roundRect(startX, boxY, boxSize, boxSize, 3);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = '#FAF7F2';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(startX + 3.5, boxY + 8);
        ctx.lineTo(startX + 6.5, boxY + 11);
        ctx.lineTo(startX + 11.5, boxY + 4.5);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#FFFCF7';
        ctx.strokeStyle = 'rgba(82, 64, 53, 0.55)';
        ctx.beginPath();
        ctx.roundRect(startX, boxY, boxSize, boxSize, 3);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    const drawWrappedSegment = (segText: string) => {
      ctx.save();
      ctx.fillStyle = textColor;
      ctx.globalAlpha = line.checked ? 0.55 : 1;
      ctx.fillText(segText, lineStartX, cursorY);
      if (line.strikethrough || line.checked) {
        const w = ctx.measureText(segText).width;
        ctx.strokeStyle = textColor;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(lineStartX, cursorY - fontSize * 0.28);
        ctx.lineTo(lineStartX + w, cursorY - fontSize * 0.28);
        ctx.stroke();
      }
      ctx.restore();
    };

    const words = (line.text || '').split(' ');
    let currentLine = '';
    for (const word of words) {
      const testLine = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(testLine).width > lineMaxWidth && currentLine) {
        drawWrappedSegment(currentLine);
        currentLine = word;
        cursorY += 32;
        if (cursorY > heightPx - 70) break;
      } else {
        currentLine = testLine;
      }
    }
    if (currentLine && cursorY <= heightPx - 70) {
      drawWrappedSegment(currentLine);
      cursorY += 32;
    } else if (line.isCheckbox && !line.text.trim()) {
      cursorY += 32;
    }
  }

  // 5. Freehand Ink Strokes
  const scaleX = widthPx / 1000;
  const scaleY = heightPx / 1350;
  for (const stroke of page.strokes || []) {
    if (!stroke.points || stroke.points.length === 0) continue;
    ctx.save();
    ctx.strokeStyle = stroke.color || '#2C2623';
    ctx.fillStyle = stroke.color || '#2C2623';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = stroke.instrument === 'marker' ? 0.35 : stroke.opacity || 0.95;
    if (stroke.points.length === 1) {
      ctx.beginPath();
      ctx.arc(stroke.points[0].x * scaleX, stroke.points[0].y * scaleY, (stroke.size || 3) * scaleX * 0.6, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.lineWidth = (stroke.size || 3) * scaleX;
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x * scaleX, stroke.points[0].y * scaleY);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x * scaleX, stroke.points[i].y * scaleY);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // 6. Placed Geometric Shapes
  for (const sh of [...(page.shapes || [])].sort((a, b) => (a.layerOrder || 0) - (b.layerOrder || 0))) {
    const px = (sh.x / 100) * widthPx;
    const py = (sh.y / 100) * heightPx;
    const pw = (sh.width / 100) * widthPx;
    const ph = (sh.height / 100) * heightPx;
    const strokeCol = sh.color || '#2C2623';
    const fillCol = sh.fillColor && sh.fillColor !== 'transparent' ? sh.fillColor : null;
    ctx.save();
    ctx.translate(px + pw / 2, py + ph / 2);
    if (sh.rotation) {
      ctx.rotate((sh.rotation * Math.PI) / 180);
    }
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = Math.max(1.5, sh.strokeWidth || 2.5);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (sh.dashed) ctx.setLineDash([6, 5]);
    const x0 = -pw / 2;
    const y0 = -ph / 2;

    if (sh.kind === 'circle') {
      ctx.beginPath();
      ctx.ellipse(0, 0, pw * 0.44, ph * 0.44, 0, 0, Math.PI * 2);
      if (fillCol) {
        ctx.fillStyle = fillCol;
        ctx.fill();
      }
      ctx.stroke();
    } else if (sh.kind === 'diamond') {
      ctx.beginPath();
      ctx.moveTo(0, y0 + ph * 0.05);
      ctx.lineTo(x0 + pw * 0.95, 0);
      ctx.lineTo(0, y0 + ph * 0.95);
      ctx.lineTo(x0 + pw * 0.05, 0);
      ctx.closePath();
      if (fillCol) {
        ctx.fillStyle = fillCol;
        ctx.fill();
      }
      ctx.stroke();
    } else if (sh.kind === 'star') {
      const pts: Array<[number, number]> = [
        [0.5, 0.05], [0.63, 0.36], [0.96, 0.38], [0.7, 0.59], [0.79, 0.92],
        [0.5, 0.73], [0.21, 0.92], [0.3, 0.59], [0.04, 0.38], [0.37, 0.36],
      ];
      ctx.beginPath();
      pts.forEach(([rx, ry], idx) => {
        const sx = x0 + rx * pw;
        const sy = y0 + ry * ph;
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.closePath();
      if (fillCol) {
        ctx.fillStyle = fillCol;
        ctx.fill();
      }
      ctx.stroke();
    } else if (sh.kind === 'line') {
      ctx.beginPath();
      ctx.moveTo(x0 + pw * 0.06, 0);
      ctx.lineTo(x0 + pw * 0.94, 0);
      ctx.stroke();
    } else if (sh.kind === 'arrow') {
      ctx.beginPath();
      ctx.moveTo(x0 + pw * 0.06, 0);
      ctx.lineTo(x0 + pw * 0.9, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x0 + pw * 0.72, y0 + ph * 0.28);
      ctx.lineTo(x0 + pw * 0.92, 0);
      ctx.lineTo(x0 + pw * 0.72, y0 + ph * 0.72);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.roundRect(x0 + pw * 0.06, y0 + ph * 0.06, pw * 0.88, ph * 0.88, 4);
      if (fillCol) {
        ctx.fillStyle = fillCol;
        ctx.fill();
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // 7. Attached Scrapbook Photos (Polaroid Frame, Caption, Tape, Rotation)
  const orderedPhotos = extractPagePhotoSources(page);
  let embeddedPhotoCount = 0;
  let failedPhotoCount = 0;

  if (orderedPhotos.length > 0) {
    const loadedImages = await Promise.all(
      orderedPhotos.map((ph) => loadImageForCanvas(ph.dataUrl)),
    );
    orderedPhotos.forEach((photo, idx) => {
      const loaded = loadedImages[idx];
      const img = loaded?.img || null;
      try {
        const ratio =
          photo.aspectRatio && photo.aspectRatio > 0
            ? photo.aspectRatio
            : img && img.naturalWidth && img.naturalHeight
              ? img.naturalWidth / img.naturalHeight
              : 1.33;
        const frameW = Math.max(48, (photo.width / 100) * widthPx);
        const pad = photo.hasBorder ? 10 : 0;
        const bottomPad = photo.hasBorder ? 28 : photo.caption ? 22 : 0;
        const imgW = Math.max(24, frameW - pad * 2);
        const imgH = imgW / ratio;
        const frameH = imgH + pad + bottomPad;
        const leftPx = (photo.x / 100) * widthPx;
        const topPx = (photo.y / 100) * heightPx;

        ctx.save();
        ctx.translate(leftPx + frameW / 2, topPx + frameH / 2);
        if (photo.rotation) {
          ctx.rotate((photo.rotation * Math.PI) / 180);
        }

        if (photo.hasBorder) {
          ctx.shadowColor = 'rgba(36, 26, 18, 0.22)';
          ctx.shadowBlur = 12;
          ctx.shadowOffsetY = 4;
          ctx.fillStyle = '#FAF7F2';
          ctx.beginPath();
          ctx.roundRect(-frameW / 2, -frameH / 2, frameW, frameH, 4);
          ctx.fill();
          ctx.shadowColor = 'transparent';
          ctx.strokeStyle = 'rgba(82, 64, 53, 0.16)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        if (img) {
          ctx.drawImage(img, -imgW / 2, -frameH / 2 + pad, imgW, imgH);
          embeddedPhotoCount += 1;
        } else {
          failedPhotoCount += 1;
          ctx.fillStyle = '#EFE8DC';
          ctx.fillRect(-imgW / 2, -frameH / 2 + pad, imgW, imgH);
          ctx.strokeStyle = 'rgba(82, 64, 53, 0.28)';
          ctx.strokeRect(-imgW / 2, -frameH / 2 + pad, imgW, imgH);
          ctx.fillStyle = '#6B5D52';
          ctx.font = '12px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('Photo unavailable', 0, -frameH / 2 + pad + imgH / 2);
        }

        if (photo.caption && photo.caption.trim()) {
          ctx.fillStyle = '#2C241E';
          ctx.font = '15px "Caveat", Georgia, serif';
          ctx.textAlign = 'center';
          ctx.fillText(photo.caption.trim(), 0, -frameH / 2 + pad + imgH + 18, frameW - 14);
        }

        if (photo.hasTape) {
          ctx.save();
          ctx.translate(0, -frameH / 2);
          ctx.rotate((-2 * Math.PI) / 180);
          ctx.globalAlpha = 0.82;
          ctx.fillStyle = photo.tapeColor || '#E4D5B7';
          ctx.fillRect(-32, -8, 64, 16);
          ctx.restore();
        }

        ctx.restore();
      } finally {
        loaded?.cleanup();
      }
    });
  }

  // 8. Bookmark Ribbon if bookmarked
  if (page.bookmarkStyle && page.bookmarkStyle !== 'none') {
    ctx.fillStyle = page.bookmarkColor || BOOKMARK_SWATCH_PALETTE[1].hex;
    ctx.beginPath();
    ctx.moveTo(widthPx - 76, 0);
    ctx.lineTo(widthPx - 48, 0);
    ctx.lineTo(widthPx - 48, 72);
    ctx.lineTo(widthPx - 62, 58);
    ctx.lineTo(widthPx - 76, 72);
    ctx.closePath();
    ctx.fill();
  }

  // 9. Page Number Footer
  ctx.fillStyle = '#8C7A6B';
  ctx.font = '12px monospace';
  ctx.fillText(`Page ${page.pageNumber} · ${notebook.title}`, widthPx - 210, heightPx - 28);

  const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.9);
  return {
    jpegBytes: dataUrlToUint8Array(jpegDataUrl),
    widthPx,
    heightPx,
    embeddedPhotoCount,
    failedPhotoCount,
  };
}

async function renderCoverToJpegBytes(
  notebook: Notebook,
): Promise<{ jpegBytes: Uint8Array; widthPx: number; heightPx: number }> {
  const widthPx = 794;
  const heightPx = 1123;
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { jpegBytes: new Uint8Array(), widthPx, heightPx };
  }

  ctx.fillStyle = notebook.coverColor || '#524035';
  ctx.fillRect(0, 0, widthPx, heightPx);

  // Seamless full-bleed cover artwork beneath binding shadow, spine, and bookplate
  const backdrop = getCoverBackdrop(notebook.coverElements);
  const safeBackdropUrl = backdrop ? sanitizeImageUrl(backdrop.dataUrl) : '';
  if (backdrop && safeBackdropUrl) {
    const loadedBackdrop = await loadImageForCanvas(safeBackdropUrl);
    if (loadedBackdrop) {
      try {
        const natW = Math.max(1, loadedBackdrop.img.naturalWidth);
        const natH = Math.max(1, loadedBackdrop.img.naturalHeight);
        const isContain = backdrop.objectFit === 'contain';
        const baseScale = isContain
          ? Math.min(widthPx / natW, heightPx / natH)
          : Math.max(widthPx / natW, heightPx / natH);
        const zoom = Math.max(1, Math.min(2.5, backdrop.scale ?? 1));
        const drawW = natW * baseScale * zoom;
        const drawH = natH * baseScale * zoom;
        const posX = Math.max(0, Math.min(100, backdrop.positionX ?? 50)) / 100;
        const posY = Math.max(0, Math.min(100, backdrop.positionY ?? 50)) / 100;
        const drawX = (widthPx - drawW) * posX;
        const drawY = (heightPx - drawH) * posY;
        ctx.save();
        ctx.globalAlpha = Math.max(0.2, Math.min(1, backdrop.opacity ?? 1));
        ctx.drawImage(loadedBackdrop.img, drawX, drawY, drawW, drawH);
        ctx.restore();
      } finally {
        loadedBackdrop.cleanup();
      }
    }
  }

  const isTopBound = notebook.bindingStyle === 'top-bound';
  if (isTopBound) {
    // Top-bound spiral spine shading & horizontal wire coils along top edge
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.fillRect(0, 0, widthPx, 36);
    ctx.strokeStyle = '#C9BBA8';
    ctx.lineWidth = 4;
    for (let x = 56; x <= widthPx - 56; x += 36) {
      ctx.beginPath();
      ctx.arc(x, 18, 10, Math.PI * 0.9, Math.PI * 2.1);
      ctx.stroke();
    }
  } else {
    // Left spine shading
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.fillRect(0, 0, 38, heightPx);
  }

  if (!notebook.hideTitleBox) {
    const boxW = 480;
    const boxH = 200;
    const boxX = (widthPx - boxW) / 2;
    const boxY = heightPx * 0.34;
    const titleBoxBg = notebook.titleBgColor || '#FAF6F0';
    const titleInk = notebook.titleTextColor || '#2C241E';
    ctx.fillStyle = titleBoxBg;
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.strokeStyle = notebook.titleTextColor ? titleInk : 'rgba(82, 64, 53, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(boxX, boxY, boxW, boxH);

    ctx.fillStyle = titleInk;
    ctx.font = 'bold 34px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(notebook.title, widthPx / 2, boxY + 95);

    if (notebook.description) {
      ctx.fillStyle = notebook.titleTextColor || '#524035';
      ctx.font = 'italic 18px Georgia, serif';
      ctx.fillText(notebook.description, widthPx / 2, boxY + 140);
    }
  }

  const coverPhotos = (notebook.coverElements || []).filter(
    (el) => el.kind === 'photo' && Boolean(sanitizeImageUrl(el.dataUrl)),
  );
  if (coverPhotos.length > 0) {
    const loadedCoverImgs = await Promise.all(
      coverPhotos.map((el) => loadImageForCanvas(sanitizeImageUrl(el.dataUrl))),
    );
    coverPhotos.forEach((el, idx) => {
      const loaded = loadedCoverImgs[idx];
      if (!loaded) return;
      try {
        const w = (el.width / 100) * widthPx;
        const aspect = loaded.img.naturalWidth / Math.max(1, loaded.img.naturalHeight);
        const h = w / aspect;
        const cx = (el.x / 100) * widthPx;
        const cy = (el.y / 100) * heightPx;
        ctx.save();
        ctx.translate(cx, cy);
        if (el.rotation) ctx.rotate((el.rotation * Math.PI) / 180);
        ctx.fillStyle = '#FAF7F2';
        ctx.fillRect(-w / 2 - 8, -h / 2 - 8, w + 16, h + 20);
        ctx.drawImage(loaded.img, -w / 2, -h / 2, w, h);
        ctx.restore();
      } finally {
        loaded.cleanup();
      }
    });
  }

  const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.9);
  return {
    jpegBytes: dataUrlToUint8Array(jpegDataUrl),
    widthPx,
    heightPx,
  };
}

export const NotebookSpreadView: React.FC<NotebookSpreadViewProps> = ({
  notebook,
  pages,
  initialPageNumber,
  onPageNumberChange,
  theme = 'warm-ivory',
  loans = [],
  activeLoan = null,
  publicRecord = null,
  isLikedByCurrentUser = false,
  isSignedIn = false,
  onRequireSignIn,
  onToggleLikePublicBook,
  syncStatus,
  soundEnabled,
  soundVolume,
  animationMode,
  onCloseNotebook,
  onOpenNotebookSettings,
  onUpdateNotebookMeta,
  onUpdatePage,
  onAddPage,
  onDeletePage,
  onCreateLoan,
  onRevokeLoan,
  onDeleteLoan,
  onSelectActiveLoan,
}) => {
  const [forceSinglePage, setForceSinglePage] = useState<boolean>(true);
  const [isViewportNarrow, setIsViewportNarrow] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 960 : false,
  );
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isReadMode, setIsReadMode] = useState<boolean>(false);
  const [radialOrigin, setRadialOrigin] = useState<{ x: number; y: number } | null>(null);

  const selectionFormatHandlerRef = useRef<((cmd: SelectionFormatCommand) => boolean) | null>(
    null,
  );
  const voiceControllerRef = useRef<PageCanvasVoiceHandle | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<PageVoiceStatus>({
    isListening: false,
    isPolishing: false,
    seconds: 0,
    error: null,
    statusMessage: null,
    hasLiveTranscript: false,
  });
  const [voiceEngineChoice, setVoiceEngineChoice] = useState<VoiceEngineMode | null>(() =>
    getSavedVoiceEngineChoice(),
  );
  const activeVoiceEngine: VoiceEngineMode = voiceEngineChoice ?? ACTIVE_VOICE_ENGINE;
  const [voicePromptStep, setVoicePromptStep] = useState<
    null | 'choose-engine' | 'choose-language'
  >(null);
  const [voiceLanguageId, setVoiceLanguageId] = useState<string>(() =>
    getSavedTinyAsrLanguageId(),
  );
  const [isVoiceLangCached, setIsVoiceLangCached] = useState<boolean>(false);
  const [isPreloadingVoiceLang, setIsPreloadingVoiceLang] = useState<boolean>(false);
  const selectedVoiceLangOption = getTinyAsrLanguageOption(voiceLanguageId);

  useEffect(() => {
    if (activeVoiceEngine !== 'tinyasr') return;
    let cancelled = false;
    void isTinyAsrLanguageCached(voiceLanguageId).then((cached) => {
      if (!cancelled) setIsVoiceLangCached(cached);
    });
    return () => {
      cancelled = true;
    };
  }, [activeVoiceEngine, voiceLanguageId, voiceStatus.isListening]);

  const handleSelectVoiceEngine = useCallback((mode: VoiceEngineMode) => {
    const saved = saveVoiceEngineChoice(mode);
    setVoiceEngineChoice(saved);
  }, []);

  const handleSelectVoiceLanguage = useCallback((nextId: string) => {
    const saved = saveTinyAsrLanguageId(nextId);
    setVoiceLanguageId(saved);
  }, []);

  const handleRadialVoiceClick = useCallback(() => {
    const action = resolveRadialVoiceAction(voiceEngineChoice, voiceStatus.isListening);
    if (action === 'stop') {
      void voiceControllerRef.current?.stopAndWrite();
    } else if (action === 'pick-engine') {
      setVoicePromptStep('choose-engine');
    } else if (action === 'pick-language') {
      setVoicePromptStep('choose-language');
    } else {
      void voiceControllerRef.current?.start({ engine: 'legacy' });
    }
  }, [voiceEngineChoice, voiceStatus.isListening]);

  const handlePreloadVoiceLanguage = useCallback(async () => {
    if (isPreloadingVoiceLang) return;
    setIsPreloadingVoiceLang(true);
    setVoiceStatus((prev) => ({ ...prev, error: null }));
    try {
      await preloadTinyAsrLanguage(voiceLanguageId, (message) => {
        setVoiceStatus((prev) => ({ ...prev, statusMessage: message }));
      });
      setIsVoiceLangCached(true);
    } catch (err) {
      setVoiceStatus((prev) => ({
        ...prev,
        statusMessage: null,
        error:
          err instanceof Error
            ? err.message
            : 'Could not download the selected voice language.',
      }));
    } finally {
      setIsPreloadingVoiceLang(false);
    }
  }, [isPreloadingVoiceLang, voiceLanguageId]);

  useEffect(() => {
    if (!voicePromptStep) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setVoicePromptStep(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [voicePromptStep]);

  const subscribeVoiceLevels = useCallback(
    (listener: (bars: number[], energy: number) => void) =>
      voiceControllerRef.current?.subscribeLevels(listener) ?? (() => {}),
    [],
  );

  useEffect(() => {
    if (!voiceStatus.error) return;
    const t = window.setTimeout(() => {
      setVoiceStatus((prev) => ({ ...prev, error: null }));
    }, 4500);
    return () => window.clearTimeout(t);
  }, [voiceStatus.error]);

  // Track responsive viewport width
  useEffect(() => {
    const onResize = () => {
      setIsViewportNarrow(window.innerWidth < 960);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Live clock tick every second for loan expiration enforcement & countdown
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const isPublicCommunityView = Boolean(publicRecord);
  const isBorrowedSession = Boolean(activeLoan);
  const isBorrowedExpired = activeLoan ? !isLoanActive(activeLoan, nowTick) : false;
  const effectiveReadMode = isReadMode || isBorrowedSession || isPublicCommunityView;
  const isExternalProtectedRead = isBorrowedSession || isPublicCommunityView;
  const canExportOrPrint = canExportOrPrintNotebook({
    isBorrowedSession,
    isBorrowedExpired,
    isPublicCommunityView,
    allowExportPdf: activeLoan?.allowExportPdf,
  });

  const isSinglePageMode = forceSinglePage || isViewportNarrow;
  const pal = getThemePalette(theme);

  // Restore initialPageNumber (from URL ?page=N) or lastOpenedPage from notebook memory
  const [currentPageNum, setCurrentPageNum] = useState<number>(() => {
    const requested = initialPageNumber ?? notebook.lastOpenedPage ?? 1;
    return clampPageNumber(requested, pages.length || 1);
  });
  const [activeSidePageNum, setActiveSidePageNum] = useState<number>(currentPageNum);
  const [turnDirection, setTurnDirection] = useState<'next' | 'prev' | null>(null);
  const turnTimerRef = useRef<number | null>(null);

  const lastSyncedInitPageRef = useRef(initialPageNumber);
  useEffect(() => {
    const target = clampPageNumber(
      initialPageNumber ?? notebook.lastOpenedPage ?? 1,
      pages.length || 1,
    );
    lastSyncedInitPageRef.current = initialPageNumber;
    setCurrentPageNum(target);
    setActiveSidePageNum(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notebook.id]);

  useEffect(() => {
    if (
      initialPageNumber !== undefined &&
      initialPageNumber !== lastSyncedInitPageRef.current
    ) {
      const clamped = clampPageNumber(initialPageNumber, pages.length || 1);
      lastSyncedInitPageRef.current = initialPageNumber;
      setCurrentPageNum(clamped);
      setActiveSidePageNum(clamped);
    }
  }, [initialPageNumber, pages.length]);

  useEffect(() => {
    return () => {
      if (turnTimerRef.current !== null) {
        window.clearTimeout(turnTimerRef.current);
      }
    };
  }, []);

  const [toolMode, setToolMode] = useState<ActiveToolMode>('write');
  const [penConfig, setPenConfig] = useState<PenConfig>({
    instrument: 'fountain',
    color: '#2C2623',
    size: 3,
    opacity: 0.95,
    fontFamily: notebook.defaultFontFamily || 'Caveat',
    fontSize: 24,
    underlined: false,
    align: 'left',
  });

  // Per-session Undo / Redo stack for page edits
  const [undoStack, setUndoStack] = useState<NotebookPage[]>([]);
  const [redoStack, setRedoStack] = useState<NotebookPage[]>([]);

  // Modals: Bookmark Index, Page Album, Daily Journal Calendar, AI Summary, PDF Export, and Lend/Share
  const [showBookmarkIndex, setShowBookmarkIndex] = useState(false);
  const [editingBookmarkPageId, setEditingBookmarkPageId] = useState<string | null>(null);
  const [editingBookmarkTitle, setEditingBookmarkTitle] = useState('');
  const [editingBookmarkColor, setEditingBookmarkColor] = useState<string>(
    BOOKMARK_SWATCH_PALETTE[1].hex,
  );
  const [showPageAlbumModal, setShowPageAlbumModal] = useState(false);
  const [confirmDeleteAlbumPageId, setConfirmDeleteAlbumPageId] = useState<string | null>(null);
  const [showCalendarModal, setShowCalendarModal] = useState(false);
  const [calendarYear, setCalendarYear] = useState<number>(
    notebook.journalYear || new Date().getFullYear(),
  );
  const [calendarMonth, setCalendarMonth] = useState<number>(() => {
    if (notebook.lastViewedDate) {
      const m = parseInt(notebook.lastViewedDate.split('-')[1], 10);
      if (!Number.isNaN(m) && m >= 1 && m <= 12) return m - 1;
    }
    return new Date().getMonth();
  });

  const [showSummaryModal, setShowSummaryModal] = useState(false);
  const [summaryScope, setSummaryScope] = useState<'page' | 'selected' | 'notebook'>('notebook');
  const [summaryFormat, setSummaryFormat] = useState<SummaryFormat>('points');
  const [selectedSummaryPageNums, setSelectedSummaryPageNums] = useState<number[]>([1]);
  const [includeHandwritingInSummary, setIncludeHandwritingInSummary] = useState(false);
  const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);
  const [summaryResult, setSummaryResult] = useState<JournalSummaryResult | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  // PDF Export Modal State
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [pdfScope, setPdfScope] = useState<'page' | 'notebook'>('notebook');
  const [pdfIncludeCover, setPdfIncludeCover] = useState(true);
  const [isSavingPdf, setIsSavingPdf] = useState(false);
  const [pdfFeedbackMsg, setPdfFeedbackMsg] = useState<string | null>(null);

  // Lend / Share Notebook Modal State
  const [showShareModal, setShowShareModal] = useState(false);
  const [loanRecipientName, setLoanRecipientName] = useState('');
  const [loanNote, setLoanNote] = useState('');
  const [loanDurationPreset, setLoanDurationPreset] = useState<
    '8s' | '15m' | '1h' | '24h' | '7d' | 'custom'
  >('24h');
  const [loanCustomExpiryIso, setLoanCustomExpiryIso] = useState('');
  const [loanAllowPdf, setLoanAllowPdf] = useState(true);
  const [copiedLoanId, setCopiedLoanId] = useState<string | null>(null);
  const [latestShareUrl, setLatestShareUrl] = useState<string | null>(null);

  const undoRef = useRef<() => void>(() => {});
  const redoRef = useRef<() => void>(() => {});
  const summaryAbortRef = useRef<AbortController | null>(null);
  const summaryStreamSeqRef = useRef(0);

  useEffect(() => {
    if (!showSummaryModal) {
      summaryAbortRef.current?.abort();
      summaryAbortRef.current = null;
      setIsGeneratingSummary(false);
    }
  }, [showSummaryModal]);

  useEffect(() => {
    return () => {
      summaryAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!isBorrowedExpired) return;
    summaryAbortRef.current?.abort();
    summaryAbortRef.current = null;
    setIsGeneratingSummary(false);
    setSummaryResult(null);
    setRadialOrigin(null);
    setShowBookmarkIndex(false);
    setShowPageAlbumModal(false);
    setConfirmDeleteAlbumPageId(null);
    setShowCalendarModal(false);
    setShowSummaryModal(false);
    setShowPdfModal(false);
    setShowShareModal(false);
    setIsMobileSidebarOpen(false);
  }, [isBorrowedExpired]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRadialOrigin(null);
        setShowBookmarkIndex(false);
        setShowPageAlbumModal(false);
        setConfirmDeleteAlbumPageId(null);
        setShowCalendarModal(false);
        setShowSummaryModal(false);
        setShowPdfModal(false);
        setShowShareModal(false);
        setIsMobileSidebarOpen(false);
        return;
      }

      const lowerKey = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && lowerKey === 'p' && !canExportOrPrint) {
        e.preventDefault();
        return;
      }

      if (
        isExternalProtectedRead &&
        (e.ctrlKey || e.metaKey) &&
        (lowerKey === 'c' || lowerKey === 'x' || lowerKey === 'a' || lowerKey === 's')
      ) {
        e.preventDefault();
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTextField = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable),
      );
      if (isTextField || effectiveReadMode) return;

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && lowerKey === 'z') {
        e.preventDefault();
        undoRef.current();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        ((e.shiftKey && lowerKey === 'z') || lowerKey === 'y')
      ) {
        e.preventDefault();
        redoRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [effectiveReadMode, canExportOrPrint, isExternalProtectedRead]);

  // Compute left & right pages in two-page spread mode
  const leftPageNum = isSinglePageMode
    ? currentPageNum
    : currentPageNum % 2 === 1
      ? currentPageNum
      : Math.max(1, currentPageNum - 1);
  const rightPageNum = isSinglePageMode ? null : leftPageNum + 1;

  const leftPage = pages.find((p) => p.pageNumber === leftPageNum) || pages[0];
  const rightPage = rightPageNum ? pages.find((p) => p.pageNumber === rightPageNum) || null : null;

  const activePage =
    pages.find((p) => p.pageNumber === activeSidePageNum) || leftPage || pages[0];

  const activePageDocState = useMemo(
    () =>
      activePage
        ? getPageDocumentState(
            activePage,
            notebook.defaultFontFamily || 'Caveat',
            penConfig.color || '#2C2623',
          )
        : {
            text: '',
            htmlContent: '',
            fontFamily: notebook.defaultFontFamily || 'Caveat',
            fontSize: 24,
            color: penConfig.color || '#2C2623',
            underlined: false,
            align: 'left' as const,
          },
    [activePage, notebook.defaultFontFamily, penConfig.color],
  );

  // Navigate pages with realistic page-turn animation
  const pageStep = isSinglePageMode ? 1 : 2;
  const isAtLastPage = leftPageNum + pageStep > pages.length;
  const canAddOnNext = isAtLastPage && !effectiveReadMode;

  const navigateToPageNumber = (
    targetPage: number,
    directionHint?: 'next' | 'prev',
    allowNewPage = false,
  ) => {
    const clamped = allowNewPage
      ? Math.max(1, targetPage)
      : clampPageNumber(targetPage, pages.length || 1);
    if (clamped === currentPageNum) return;

    const dir = directionHint || (clamped > currentPageNum ? 'next' : 'prev');
    if (animationMode !== 'none') {
      if (turnTimerRef.current !== null) {
        window.clearTimeout(turnTimerRef.current);
      }
      setTurnDirection(dir);
      turnTimerRef.current = window.setTimeout(() => {
        turnTimerRef.current = null;
        setTurnDirection(null);
      }, 440);
    }
    soundEngine.playPageTurn(soundEnabled, soundVolume);

    setCurrentPageNum(clamped);
    setActiveSidePageNum(clamped);
    onPageNumberChange?.(clamped);

    if (!isBorrowedSession && !isPublicCommunityView) {
      const targetPageObj = pages.find((p) => p.pageNumber === clamped);
      onUpdateNotebookMeta({
        lastOpenedPage: clamped,
        lastViewedDate: targetPageObj?.entryDate || notebook.lastViewedDate,
      });
    }
  };

  const handleTurnPrevious = () => {
    if (leftPageNum > 1) {
      navigateToPageNumber(Math.max(1, leftPageNum - pageStep), 'prev');
    }
  };

  const handleTurnNext = () => {
    if (leftPageNum + pageStep <= pages.length) {
      navigateToPageNumber(leftPageNum + pageStep, 'next');
    } else if (!effectiveReadMode) {
      const created = onAddPage();
      soundEngine.playPageTurn(soundEnabled, soundVolume);
      if (animationMode !== 'none') {
        if (turnTimerRef.current !== null) {
          window.clearTimeout(turnTimerRef.current);
        }
        setTurnDirection('next');
        turnTimerRef.current = window.setTimeout(() => {
          turnTimerRef.current = null;
          setTurnDirection(null);
        }, 440);
      }
      lastSyncedInitPageRef.current = created.pageNumber;
      setCurrentPageNum(created.pageNumber);
      setActiveSidePageNum(created.pageNumber);
      onPageNumberChange?.(created.pageNumber);
    }
  };

  const handlePageEditWithUndo = (updatedPage: NotebookPage, pushUndo = false) => {
    if (effectiveReadMode) return;
    if (pushUndo) {
      const prior = pages.find((p) => p.id === updatedPage.id);
      if (prior) {
        setUndoStack((prev) => [...prev.slice(-24), prior]);
        setRedoStack([]);
      }
    }
    onUpdatePage(updatedPage);
  };

  // Toggle Bookmark on any page and sync notebook.bookmarkIds
  const handleTogglePageBookmark = (targetPage: NotebookPage, customColor?: string) => {
    if (!targetPage || effectiveReadMode) return;
    const isCurrentlyBookmarked =
      targetPage.bookmarkStyle && targetPage.bookmarkStyle !== 'none';
    const nextBookmarked = customColor ? true : !isCurrentlyBookmarked;

    const updatedPage: NotebookPage = {
      ...targetPage,
      bookmarkStyle: nextBookmarked ? 'satin' : 'none',
      bookmarkColor: nextBookmarked
        ? customColor || targetPage.bookmarkColor || BOOKMARK_SWATCH_PALETTE[1].hex
        : '',
      bookmarkTitle: nextBookmarked
        ? targetPage.bookmarkTitle || targetPage.title || `Page ${targetPage.pageNumber}`
        : '',
    };

    soundEngine.playPenSelect(soundEnabled, soundVolume);
    handlePageEditWithUndo(updatedPage, true);

    const existingIds = notebook.bookmarkIds || [];
    const nextBookmarkIds = nextBookmarked
      ? Array.from(new Set([...existingIds, targetPage.id]))
      : existingIds.filter((id) => id !== targetPage.id);
    onUpdateNotebookMeta({ bookmarkIds: nextBookmarkIds });
  };

  // Save bookmark label, color, and active status from popover or Bookmark Index
  const handleSavePageBookmark = (
    targetPage: NotebookPage,
    patch: { bookmarked: boolean; title: string; color: string },
  ) => {
    if (!targetPage || effectiveReadMode) return;
    const wasBookmarked = Boolean(targetPage.bookmarkStyle && targetPage.bookmarkStyle !== 'none');
    const updatedPage: NotebookPage = {
      ...targetPage,
      bookmarkStyle: patch.bookmarked ? 'satin' : 'none',
      bookmarkColor: patch.bookmarked
        ? patch.color || targetPage.bookmarkColor || BOOKMARK_SWATCH_PALETTE[1].hex
        : '',
      bookmarkTitle: patch.bookmarked ? patch.title : '',
    };
    const pushUndo = wasBookmarked !== patch.bookmarked || targetPage.bookmarkColor !== updatedPage.bookmarkColor;
    if (pushUndo) {
      soundEngine.playPenSelect(soundEnabled, soundVolume);
    }
    handlePageEditWithUndo(updatedPage, pushUndo);

    const existingIds = notebook.bookmarkIds || [];
    const nextBookmarkIds = patch.bookmarked
      ? Array.from(new Set([...existingIds, targetPage.id]))
      : existingIds.filter((id) => id !== targetPage.id);
    const idsChanged =
      nextBookmarkIds.length !== existingIds.length ||
      nextBookmarkIds.some((id, idx) => id !== existingIds[idx]);
    if (idsChanged) {
      onUpdateNotebookMeta({ bookmarkIds: nextBookmarkIds });
    }
  };

  const handleUndo = () => {
    if (undoStack.length === 0 || effectiveReadMode) return;
    const previousState = undoStack[undoStack.length - 1];
    const currentState = pages.find((p) => p.id === previousState.id);
    setUndoStack((prev) => prev.slice(0, -1));
    if (currentState) {
      setRedoStack((prev) => [...prev, currentState]);
    }
    onUpdatePage(previousState);
  };

  const handleRedo = () => {
    if (redoStack.length === 0 || effectiveReadMode) return;
    const nextState = redoStack[redoStack.length - 1];
    const currentState = pages.find((p) => p.id === nextState.id);
    setRedoStack((prev) => prev.slice(0, -1));
    if (currentState) {
      setUndoStack((prev) => [...prev, currentState]);
    }
    onUpdatePage(nextState);
  };

  undoRef.current = handleUndo;
  redoRef.current = handleRedo;

  const handleUploadPhotoToActivePage = async (file: File) => {
    if (!activePage || effectiveReadMode) return;
    try {
      const { dataUrl, aspectRatio } = await compressUploadedImageToDataUrl(file);
      const newPhoto: PlacedPhoto = clampPhotoTransform({
        id: `ph-${Date.now()}`,
        dataUrl,
        caption: file.name.replace(/\.[^.]+$/, ''),
        x: 18 + ((activePage.photos?.length || 0) * 6) % 30,
        y: 38 + ((activePage.photos?.length || 0) * 5) % 25,
        width: 44,
        aspectRatio,
        rotation: (activePage.photos?.length || 0) % 2 === 0 ? -3.0 : 3.0,
        hasBorder: true,
        hasTape: true,
        tapeColor: '#E8D8BE',
        layerOrder: (activePage.photos?.length || 0) + 3,
        createdAt: Date.now(),
      });
      soundEngine.playPhotoPlace(soundEnabled, soundVolume);
      handlePageEditWithUndo(
        {
          ...activePage,
          photos: [...(activePage.photos || []), newPhoto],
        },
        true,
      );
    } catch {
      // ignore invalid file
    }
  };

  const handleInsertStudioPhotoToActivePage = (
    preset: 'sunset' | 'daisies' | 'windowCat' | 'botanical',
  ) => {
    if (!activePage || effectiveReadMode) return;
    const studioMap = getStudioSamplePhotos();
    const dataUrl = studioMap[preset];
    if (!dataUrl) return;
    const labels: Record<string, string> = {
      sunset: 'Evening sky from the study window',
      daisies: 'Wild daisies in the morning light',
      windowCat: 'Afternoon nap in the sunbeam',
      botanical: 'Pressed olive leaf study',
    };
    const newPhoto: PlacedPhoto = clampPhotoTransform({
      id: `ph-${Date.now()}`,
      dataUrl,
      caption: labels[preset] || 'Studio Print',
      x: 18 + ((activePage.photos?.length || 0) * 7) % 32,
      y: 40 + ((activePage.photos?.length || 0) * 5) % 24,
      width: 44,
      aspectRatio: preset === 'botanical' ? 0.87 : 1.41,
      rotation: (activePage.photos?.length || 0) % 2 === 0 ? -3.5 : 3.0,
      hasBorder: true,
      hasTape: true,
      tapeColor: '#E8D8BE',
      layerOrder: (activePage.photos?.length || 0) + 3,
      createdAt: Date.now(),
    });
    soundEngine.playPhotoPlace(soundEnabled, soundVolume);
    handlePageEditWithUndo(
      {
        ...activePage,
        photos: [...(activePage.photos || []), newPhoto],
      },
      true,
    );
  };

  const handleUpdateActivePageDocStyle = (patch: Partial<PageDocumentState>) => {
    if (!activePage || effectiveReadMode) return;
    const updated = buildPageWithDocumentState(
      activePage,
      patch,
      notebook.defaultFontFamily || 'Caveat',
      penConfig.color || '#2C2623',
    );
    handlePageEditWithUndo(updated, true);
  };

  const handleAddShapeToActivePage = (kind: ShapeKind) => {
    if (!activePage || effectiveReadMode) return;
    const count = activePage.shapes?.length || 0;
    const strokeHex = activePageDocState.color || penConfig.color || '#2C2623';
    const newShape: PlacedShape = clampShapeTransform({
      id: `sh-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      kind,
      x: 52 + ((count * 6) % 24),
      y: 26 + ((count * 7) % 30),
      width: kind === 'line' || kind === 'arrow' ? 36 : 26,
      height: kind === 'line' || kind === 'arrow' ? 6 : 16,
      color: strokeHex,
      fillColor: penConfig.shapeFilled ? `${strokeHex}1F` : 'transparent',
      strokeWidth: Math.max(2, Math.min(5, penConfig.size || 2.5)),
      dashed: Boolean(penConfig.shapeDashed),
      rotation: 0,
      layerOrder: count + 2,
      createdAt: Date.now(),
    });
    soundEngine.playPenSelect(soundEnabled, soundVolume);
    handlePageEditWithUndo(
      {
        ...activePage,
        shapes: [...(activePage.shapes || []), newShape],
      },
      true,
    );
  };

  const handleClearActivePageStrokes = () => {
    if (!activePage || !activePage.strokes || activePage.strokes.length === 0) return;
    soundEngine.playEraser(soundEnabled, soundVolume);
    handlePageEditWithUndo({ ...activePage, strokes: [] }, true);
  };

  const handleClearActivePageShapes = () => {
    if (!activePage || !activePage.shapes || activePage.shapes.length === 0) return;
    soundEngine.playEraser(soundEnabled, soundVolume);
    handlePageEditWithUndo({ ...activePage, shapes: [] }, true);
  };

  const bookmarkedPages = useMemo(
    () => pages.filter((p) => Boolean(p.bookmarkStyle && p.bookmarkStyle !== 'none')),
    [pages],
  );

  const isActivePageBookmarked = Boolean(
    activePage?.bookmarkStyle && activePage.bookmarkStyle !== 'none',
  );

  const calendarCells = useMemo(
    () => getCalendarDaysForMonth(calendarYear, calendarMonth, pages),
    [calendarYear, calendarMonth, pages],
  );

  const handleSelectDateInCalendar = (dateStr: string) => {
    const existingPage = pages.find((p) => p.entryDate === dateStr);
    if (existingPage) {
      setShowCalendarModal(false);
      navigateToPageNumber(existingPage.pageNumber);
    } else if (!effectiveReadMode) {
      const created = onAddPage(dateStr);
      setShowCalendarModal(false);
      navigateToPageNumber(created.pageNumber, 'next', true);
    }
  };

  const handleStopSummaryStream = () => {
    summaryAbortRef.current?.abort();
    summaryAbortRef.current = null;
    summaryStreamSeqRef.current += 1;
    setIsGeneratingSummary(false);
  };

  const handleGenerateSummary = async (overrideFormat?: SummaryFormat) => {
    const activeFormat = overrideFormat || summaryFormat;
    summaryAbortRef.current?.abort();
    const requestSeq = ++summaryStreamSeqRef.current;
    const abortCtrl = new AbortController();
    summaryAbortRef.current = abortCtrl;

    setIsGeneratingSummary(true);
    setSummaryError(null);
    setSummaryResult(null);

    const timeoutId = window.setTimeout(() => abortCtrl.abort(), 32000);
    try {
      const targetPages = (
        summaryScope === 'page'
          ? [activePage]
          : summaryScope === 'selected'
            ? pages.filter((p) => selectedSummaryPageNums.includes(p.pageNumber))
            : pages
      ).filter((p): p is NotebookPage => Boolean(p));

      if (targetPages.length === 0) {
        setSummaryError('Please select at least one page to summarize.');
        return;
      }

      let attachedPreviews = 0;
      const payloadPages = targetPages.map((p) => {
        const base = extractSummaryPageInput(p);
        let handwritingPreviewDataUrl: string | undefined;
        if (
          includeHandwritingInSummary &&
          attachedPreviews < 2 &&
          ((p.strokes && p.strokes.length > 0) || (p.shapes && p.shapes.length > 0))
        ) {
          handwritingPreviewDataUrl = renderPageSketchesToPreviewDataUrl(p);
          if (handwritingPreviewDataUrl) attachedPreviews += 1;
        }
        return {
          ...base,
          ...(handwritingPreviewDataUrl ? { handwritingPreviewDataUrl } : {}),
        };
      });

      const res = await fetch('/api/journal/summarize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
        },
        signal: abortCtrl.signal,
        body: JSON.stringify({
          notebookTitle: notebook.title,
          scope: summaryScope,
          format: activeFormat,
          stream: true,
          pages: payloadPages,
          includeHandwriting: includeHandwritingInSummary,
        }),
      });

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok) {
        const rawErrText = await res.text();
        let errMessage = 'Could not generate notebook summary.';
        try {
          const parsedErr = JSON.parse(rawErrText) as { error?: string };
          if (parsedErr.error) errMessage = parsedErr.error;
        } catch {
          if (rawErrText.trim()) errMessage = rawErrText.trim();
        }
        throw new Error(errMessage);
      }

      if (contentType.includes('text/event-stream') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = '';
        let accumulatedText = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (summaryStreamSeqRef.current !== requestSeq) return;

          sseBuffer += decoder.decode(value, { stream: true });
          const events = sseBuffer.split('\n\n');
          sseBuffer = events.pop() || '';

          for (const evt of events) {
            const dataLines = evt
              .split('\n')
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).trimStart());
            if (dataLines.length === 0) continue;
            const payloadStr = dataLines.join('\n').trim();
            if (!payloadStr) continue;

            try {
              const payload = JSON.parse(payloadStr) as {
                type?: 'chunk' | 'done' | 'error';
                text?: string;
                error?: string;
              };
              if (payload.type === 'error') {
                throw new Error(payload.error || 'Summary stream failed.');
              }
              if (payload.type === 'chunk' && payload.text) {
                accumulatedText += payload.text;
                if (summaryStreamSeqRef.current === requestSeq) {
                  setSummaryResult(parseStreamingSummaryText(accumulatedText, activeFormat));
                }
              }
            } catch (parseErr) {
              if (parseErr instanceof Error && parseErr.message !== 'Unexpected end of JSON input') {
                throw parseErr;
              }
            }
          }
        }

        if (summaryStreamSeqRef.current === requestSeq && accumulatedText.trim()) {
          setSummaryResult(parseStreamingSummaryText(accumulatedText, activeFormat));
        }
        return;
      }

      const data = (await res.json()) as JournalSummaryResult & { error?: string };
      if (data.error) throw new Error(data.error);
      if (summaryStreamSeqRef.current === requestSeq) {
        setSummaryResult({
          ...data,
          format: data.format || activeFormat,
        });
      }
    } catch (err) {
      if (abortCtrl.signal.aborted && summaryStreamSeqRef.current !== requestSeq) {
        return;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (summaryStreamSeqRef.current === requestSeq) {
          setSummaryError('Summary request stopped or timed out. Please try again.');
        }
        return;
      }
      if (summaryStreamSeqRef.current === requestSeq) {
        setSummaryError(err instanceof Error ? err.message : 'Unable to summarize right now.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (summaryStreamSeqRef.current === requestSeq) {
        setIsGeneratingSummary(false);
        if (summaryAbortRef.current === abortCtrl) {
          summaryAbortRef.current = null;
        }
      }
    }
  };

  // Export to PDF: Direct binary .pdf download
  const targetPdfPages = useMemo(
    () => (pdfScope === 'page' && activePage ? [activePage] : pages),
    [pdfScope, activePage, pages],
  );

  const handleSaveAsDirectPdf = async () => {
    if (!canExportOrPrint || isSavingPdf) return;
    setIsSavingPdf(true);
    setPdfFeedbackMsg('Rendering pages & embedding photos into PDF...');
    try {
      const renderedSheets: Array<{
        dataBytes: Uint8Array;
        widthPx: number;
        heightPx: number;
      }> = [];

      if (pdfScope === 'notebook' && pdfIncludeCover) {
        const coverSheet = await renderCoverToJpegBytes(notebook);
        if (coverSheet.jpegBytes.length > 0) {
          renderedSheets.push({
            dataBytes: coverSheet.jpegBytes,
            widthPx: coverSheet.widthPx,
            heightPx: coverSheet.heightPx,
          });
        }
      }

      let totalEmbeddedPhotos = 0;
      let totalFailedPhotos = 0;
      for (const pageItem of targetPdfPages) {
        const latestPage =
          activePage && activePage.id === pageItem.id ? activePage : pageItem;
        const sheet = await renderPageToJpegBytes(latestPage, notebook);
        totalEmbeddedPhotos += sheet.embeddedPhotoCount;
        totalFailedPhotos += sheet.failedPhotoCount;
        if (sheet.jpegBytes.length > 0) {
          renderedSheets.push({
            dataBytes: sheet.jpegBytes,
            widthPx: sheet.widthPx,
            heightPx: sheet.heightPx,
          });
        }
      }

      const pdfBinary = buildMinimalPdfBinary(renderedSheets);
      const blob = new Blob([pdfBinary.buffer as ArrayBuffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug =
        notebook.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'notebook';
      const filename = `${slug}-${
        pdfScope === 'page' ? `page-${activePage?.pageNumber || 1}` : 'edition'
      }.pdf`;
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 3000);
      if (totalFailedPhotos > 0) {
        setPdfFeedbackMsg(
          `Saved "${filename}" (${totalEmbeddedPhotos} photo${totalEmbeddedPhotos === 1 ? '' : 's'} embedded, ${totalFailedPhotos} unreachable).`,
        );
      } else if (totalEmbeddedPhotos > 0) {
        setPdfFeedbackMsg(
          `Saved "${filename}" with ${totalEmbeddedPhotos} embedded photo${totalEmbeddedPhotos === 1 ? '' : 's'}!`,
        );
      } else {
        setPdfFeedbackMsg(`Saved "${filename}" directly to your device!`);
      }
    } catch {
      setPdfFeedbackMsg('Could not generate PDF binary. Try again.');
    } finally {
      setIsSavingPdf(false);
    }
  };

  const handleTriggerBrowserPrint = () => {
    if (!canExportOrPrint) return;
    setPdfFeedbackMsg('Opening browser print dialog...');
    window.setTimeout(() => {
      window.print();
    }, 100);
  };

  // Build server-backed share URL (?loan=<id>, no raw notebook data in URL hash)
  const buildPortableShareUrl = (loan: NotebookLoan): string => {
    return buildServerLoanShareUrl(window.location.origin, window.location.pathname, loan.id);
  };

  // Create a new time-limited notebook loan
  const handleCreateLoanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      setShowShareModal(false);
      onRequireSignIn?.('Please sign in to lend or share notebooks.');
      return;
    }
    if (!onCreateLoan) return;

    const now = Date.now();
    let expiresAt = now + 24 * 3600_000;
    if (loanDurationPreset === '8s') expiresAt = now + 8_000;
    else if (loanDurationPreset === '15m') expiresAt = now + 15 * 60_000;
    else if (loanDurationPreset === '1h') expiresAt = now + 3600_000;
    else if (loanDurationPreset === '24h') expiresAt = now + 24 * 3600_000;
    else if (loanDurationPreset === '7d') expiresAt = now + 7 * 24 * 3600_000;
    else if (loanDurationPreset === 'custom' && loanCustomExpiryIso) {
      const parsed = new Date(loanCustomExpiryIso).getTime();
      if (Number.isFinite(parsed) && parsed > now) {
        expiresAt = parsed;
      }
    }

    const newLoan: NotebookLoan = {
      id: generateShortLoanId(8),
      notebookId: notebook.id,
      notebookTitle: notebook.title,
      recipientName: loanRecipientName.trim() || 'Fellow Reader',
      note: loanNote.trim(),
      allowExportPdf: loanAllowPdf,
      createdAt: now,
      expiresAt,
      revoked: false,
    };

    const created = await onCreateLoan(newLoan);
    if (created === false) {
      return;
    }
    const shareUrl = buildPortableShareUrl(newLoan);
    setLatestShareUrl(shareUrl);
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setCopiedLoanId(newLoan.id);
    window.setTimeout(() => setCopiedLoanId(null), 2600);
    setLoanRecipientName('');
    setLoanNote('');
  };

  const notebookLoans = useMemo(
    () => loans.filter((l) => l.notebookId === notebook.id),
    [loans, notebook.id],
  );

  const handleCopyLoanLink = (loan: NotebookLoan) => {
    const shareUrl = buildPortableShareUrl(loan);
    setLatestShareUrl(shareUrl);
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setCopiedLoanId(loan.id);
    window.setTimeout(() => setCopiedLoanId(null), 2200);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    if (effectiveReadMode) return;
    e.preventDefault();
    if (radialOrigin) {
      soundEngine.playPenSelect(soundEnabled, soundVolume);
      setRadialOrigin(null);
      return;
    }
    const rawX =
      Number.isFinite(e.clientX) && e.clientX > 0
        ? e.clientX
        : Math.round(window.innerWidth / 2);
    const rawY =
      Number.isFinite(e.clientY) && e.clientY > 0
        ? e.clientY
        : Math.round(window.innerHeight / 2);
    const isNarrowScreen = window.innerWidth < 640;
    const marginX = isNarrowScreen
      ? Math.round(window.innerWidth / 2)
      : Math.min(250, Math.floor(window.innerWidth * 0.4));
    const clampedX = isNarrowScreen
      ? Math.round(window.innerWidth / 2)
      : Math.max(marginX, Math.min(window.innerWidth - marginX, rawX));
    const marginY = isNarrowScreen
      ? 180
      : Math.min(250, Math.floor(window.innerHeight * 0.4));
    const clampedY = Math.max(marginY, Math.min(window.innerHeight - marginY, rawY));
    soundEngine.playPenSelect(soundEnabled, soundVolume);
    setRadialOrigin({ x: clampedX, y: clampedY });
  };

  // Visual paper stack thickness on outer left/right edges scales with page count
  const visualEdgeLayers = Math.min(12, Math.max(2, Math.ceil(pages.length / 2)));

  const coverSurroundStyle: React.CSSProperties = useMemo(() => {
    return {
      backgroundColor: pal.notebookSurroundBg,
      backgroundImage: pal.isDark
        ? 'repeating-linear-gradient(90deg, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, rgba(0,0,0,0.22) 1px, rgba(0,0,0,0.22) 3px)'
        : 'repeating-linear-gradient(90deg, rgba(255,255,255,0.22) 0px, rgba(255,255,255,0.22) 1px, rgba(120,105,85,0.06) 1px, rgba(120,105,85,0.06) 3px)',
      boxShadow: pal.isDark
        ? '0 22px 54px rgba(0, 0, 0, 0.48), 0 6px 16px rgba(0, 0, 0, 0.25), inset 0 1px 0 rgba(255,255,255,0.12)'
        : '0 18px 48px rgba(36, 28, 20, 0.16), 0 4px 14px rgba(36, 28, 20, 0.08), inset 0 1px 0 rgba(255,255,255,0.65)',
      border: `1px solid ${pal.notebookSurroundBorder}`,
    };
  }, [pal]);

  const floatingOrbBtnClass = `${pal.cardBg} ${pal.textPrimary} border ${pal.border} hover:brightness-95`;

  return (
    <div
      style={{ backgroundColor: pal.notebookStageBg }}
      className={`relative w-full h-full flex flex-col overflow-hidden ${pal.textPrimary}`}
    >
      {/* Active Public Community Book Reader Banner (Read-Only, Non-Copyable, No PDF/Download, Live Likes) */}
      {publicRecord && (
        <div
          data-testid="public-reader-banner"
          className="w-full pl-14 sm:pl-16 pr-14 sm:pr-16 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-medium z-35 bg-[#2C241E] text-[#FAF6F0] border-b border-[#D6C3AE]/30 no-print"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Globe className="w-4 h-4 text-[#E5C888] shrink-0" />
            <span className="truncate">
              <strong>{notebook.title}</strong> by {publicRecord.authorName}
            </span>
            <span className="hidden md:inline-block px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-mono text-[#E5C888]">
              Public · Read-Only
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="reader-like-book-btn"
              onClick={() => onToggleLikePublicBook?.(publicRecord.notebookId)}
              className={`px-3 py-1 rounded-[8px] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                isLikedByCurrentUser
                  ? 'bg-[#9C3D35] text-white'
                  : 'bg-[#FAF6F0] text-[#9C3D35] hover:bg-[#EFE6D8]'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${isLikedByCurrentUser ? 'fill-current' : ''}`} />
              <span data-testid="reader-like-book-count">{publicRecord.likesCount}</span>
            </button>
          </div>
        </div>
      )}

      {/* Active Borrowed Notebook Banner (When viewing via a time-limited loan) */}
      {activeLoan && (
        <div
          data-testid="borrowed-loan-banner"
          className={`w-full pl-14 sm:pl-16 pr-14 sm:pr-16 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-medium z-40 no-print ${
            isBorrowedExpired
              ? 'bg-[#9C3D35] text-white'
              : 'bg-[#2C241E] text-[#FAF6F0] border-b border-[#D6C3AE]/30'
          }`}
        >
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#E5C888] shrink-0" />
            <span>
              <strong>{notebook.title}</strong> · {activeLoan.recipientName} ·{' '}
              {isBorrowedExpired
                ? 'Expired'
                : formatLoanRemainingTime(activeLoan.expiresAt, nowTick)}
            </span>
          </div>
          <button
            type="button"
            data-testid="borrowed-loan-exit-btn"
            onClick={() => {
              if (onSelectActiveLoan) {
                onSelectActiveLoan(null);
              } else {
                setIsMobileSidebarOpen(false);
                soundEngine.playBookClose(soundEnabled, soundVolume);
                onCloseNotebook();
              }
            }}
            className="px-3 py-1 rounded-[6px] bg-[#FAF6F0] text-[#2C241E] font-semibold hover:bg-[#EFE6D8] cursor-pointer shrink-0"
          >
            Exit
          </button>
        </div>
      )}

      {/* 1. Standalone Top-Left Back Button */}
      <div className="fixed top-2.5 left-2.5 sm:top-4 sm:left-4 z-40 no-print flex items-start">
        <button
          type="button"
          data-testid="notebook-back-btn"
          aria-label="Back"
          title="Back to Study"
          onClick={() => {
            setIsMobileSidebarOpen(false);
            soundEngine.playBookClose(soundEnabled, soundVolume);
            onCloseNotebook();
          }}
          className={`relative z-50 w-10 h-10 rounded-full shadow-xs flex items-center justify-center transition-all cursor-pointer shrink-0 ${floatingOrbBtnClass}`}
        >
          <ArrowLeft className="w-4 h-4 stroke-[1.75]" />
        </button>
      </div>

      {/* 1b. Right-Side Notebook Menu & Actions (Compass) Orb + Right-Aligned Popover */}
      <div className="fixed top-2.5 right-2.5 sm:top-4 sm:right-4 z-40 no-print flex flex-col items-end">
        <div className="relative flex flex-col items-end">
          <button
            type="button"
            data-testid="notebook-compass-menu-btn"
            aria-label="Notebook menu"
            title="Notebook Menu & Actions"
            onClick={() => setIsMobileSidebarOpen((prev) => !prev)}
            className={`relative z-50 w-10 h-10 rounded-full shadow-xs flex items-center justify-center transition-all cursor-pointer ${floatingOrbBtnClass}`}
          >
            <Compass className="w-5 h-5 stroke-[1.75]" />
          </button>

          {isMobileSidebarOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setIsMobileSidebarOpen(false)}
              />
              <div
                data-testid="notebook-compass-popover"
                onClick={(e) => e.stopPropagation()}
                className={`relative z-50 mt-2.5 w-64 max-w-[calc(100vw-24px)] max-h-[calc(100dvh-80px)] overflow-y-auto rounded-[16px] ${pal.modalBg} ${pal.textPrimary} border ${pal.border} p-3.5 shadow-2xl space-y-2.5`}
              >
                {/* Notebook Title & Page Counter */}
                <div className={`flex items-center justify-between pb-2.5 border-b ${pal.borderSubtle}`}>
                  <div className="min-w-0">
                    <div
                      className="text-base font-bold truncate"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {notebook.title}
                    </div>
                    <div className={`text-[11px] font-mono ${pal.textMuted} flex items-center gap-1.5`}>
                      <span>
                        Page {activePage?.pageNumber || 1} of {pages.length}
                      </span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        {isPublicCommunityView || isBorrowedSession ? (
                          <span>Read-Only</span>
                        ) : syncStatus === 'saving' ? (
                          <>
                            <Cloud className="w-3 h-3" /> Saving
                          </>
                        ) : (
                          <>
                            <Check className="w-3 h-3 text-emerald-700" /> Saved
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                </div>

              {/* Action Grid */}
              <div className="space-y-1.5 text-xs">
                {!isBorrowedSession && !isPublicCommunityView && (
                  <button
                    type="button"
                    data-testid="toggle-read-mode"
                    onClick={() => {
                      setIsReadMode((prev) => {
                        const next = !prev;
                        if (next) setRadialOrigin(null);
                        return next;
                      });
                      setIsMobileSidebarOpen(false);
                    }}
                    className={`w-full px-3 py-2 rounded-xl border font-medium flex items-center justify-between cursor-pointer ${
                      effectiveReadMode ? pal.primaryBtn : pal.secondaryBtn
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      {effectiveReadMode ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <PenTool className="w-3.5 h-3.5" />
                      )}
                      <span>{effectiveReadMode ? 'Reading Mode' : 'Editing Mode'}</span>
                    </span>
                    <span className="text-[10px] opacity-75">
                      {effectiveReadMode ? 'Edit' : 'Read'}
                    </span>
                  </button>
                )}

                {!effectiveReadMode && (
                  <button
                    type="button"
                    data-testid="radial-menu-trigger"
                    onClick={() => {
                      setIsMobileSidebarOpen(false);
                      soundEngine.playPenSelect(soundEnabled, soundVolume);
                      setRadialOrigin((prev) =>
                        prev
                          ? null
                          : {
                              x: Math.round(window.innerWidth / 2),
                              y: Math.round(window.innerHeight / 2),
                            },
                      );
                    }}
                    className={`w-full px-3 py-2 rounded-xl ${pal.secondaryBtn} font-medium flex items-center justify-between cursor-pointer`}
                  >
                    <span className="flex items-center gap-2">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{radialOrigin ? 'Close Tools' : 'Tools'}</span>
                    </span>
                  </button>
                )}

                {!isBorrowedExpired && (
                  <div className="flex items-center gap-1.5">
                    {!effectiveReadMode && activePage && (
                      <button
                        type="button"
                        data-testid="quick-bookmark-page-btn"
                        onClick={() => {
                          handleTogglePageBookmark(activePage);
                        }}
                        className={`flex-1 px-3 py-2 rounded-xl border font-medium flex items-center gap-2 cursor-pointer ${
                          isActivePageBookmarked
                            ? 'bg-[#B85A52] text-[#FAF6F0] border-[#B85A52]'
                            : pal.secondaryBtn
                        }`}
                      >
                        <Bookmark
                          className={`w-3.5 h-3.5 ${
                            isActivePageBookmarked
                              ? 'fill-[#FAF6F0] text-[#FAF6F0]'
                              : 'text-[#B85A52]'
                          }`}
                        />
                        <span>{isActivePageBookmarked ? 'Bookmarked' : 'Bookmark Page'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="open-bookmark-index-btn"
                      onClick={() => {
                        setIsMobileSidebarOpen(false);
                        setShowBookmarkIndex(true);
                      }}
                      title="All Bookmarked Pages"
                      className={`px-3 py-2 rounded-xl ${pal.secondaryBtn} font-mono flex items-center gap-1 cursor-pointer`}
                    >
                      <Bookmark className="w-3.5 h-3.5 text-[#B85A52]" />
                      <span>{bookmarkedPages.length}</span>
                    </button>
                  </div>
                )}

                {!isBorrowedExpired && (
                  <button
                    type="button"
                    data-testid="open-page-album-btn"
                    aria-label="Page Album"
                    onClick={() => {
                      setIsMobileSidebarOpen(false);
                      setConfirmDeleteAlbumPageId(null);
                      setShowPageAlbumModal(true);
                    }}
                    className={`w-full px-3 py-2 rounded-xl ${pal.secondaryBtn} font-medium flex items-center justify-between cursor-pointer`}
                  >
                    <span className="flex items-center gap-2">
                      <LayoutGrid className="w-3.5 h-3.5" />
                      <span>Page Album</span>
                    </span>
                    <span className="text-[10px] font-mono opacity-75">{pages.length}</span>
                  </button>
                )}

                {notebook.notebookType === 'daily' && !isBorrowedExpired && (
                  <button
                    type="button"
                    aria-label="Calendar"
                    onClick={() => {
                      setIsMobileSidebarOpen(false);
                      setShowCalendarModal(true);
                    }}
                    className={`w-full px-3 py-2 rounded-xl ${pal.secondaryBtn} font-medium flex items-center gap-2 cursor-pointer`}
                  >
                    <CalendarIcon className="w-3.5 h-3.5" />
                    <span>Calendar</span>
                  </button>
                )}

                {!isBorrowedExpired && (
                  <button
                    type="button"
                    aria-label="Summary"
                    onClick={() => {
                      setIsMobileSidebarOpen(false);
                      setSelectedSummaryPageNums([activePage?.pageNumber || 1]);
                      setSummaryResult(null);
                      setSummaryError(null);
                      setShowSummaryModal(true);
                    }}
                    className={`w-full px-3 py-2 rounded-xl ${pal.secondaryBtn} font-medium flex items-center gap-2 cursor-pointer`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Summary</span>
                  </button>
                )}

                {!isPublicCommunityView &&
                  (!isBorrowedSession || (activeLoan?.allowExportPdf && !isBorrowedExpired)) && (
                    <button
                      type="button"
                      data-testid="open-pdf-modal"
                      aria-label="Export PDF"
                      onClick={() => {
                        setIsMobileSidebarOpen(false);
                        setPdfFeedbackMsg(null);
                        setShowPdfModal(true);
                      }}
                      className={`w-full px-3 py-2 rounded-xl ${pal.secondaryBtn} font-medium flex items-center gap-2 cursor-pointer`}
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      <span>Export PDF</span>
                    </button>
                  )}

                {!isBorrowedSession && !isPublicCommunityView && (
                  <button
                    type="button"
                    data-testid="open-share-modal"
                    aria-label="Lend or Share Notebook"
                    onClick={() => {
                      setIsMobileSidebarOpen(false);
                      if (!isSignedIn) {
                        onRequireSignIn?.('Please sign in to lend or share notebooks.');
                        return;
                      }
                      setShowShareModal(true);
                    }}
                    className={`w-full px-3 py-2 rounded-xl ${pal.secondaryBtn} font-medium flex items-center justify-between cursor-pointer`}
                  >
                    <span className="flex items-center gap-2">
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Lend Notebook</span>
                    </span>
                    {notebookLoans.filter((l) => isLoanActive(l, nowTick)).length > 0 && (
                      <span className="w-2 h-2 rounded-full bg-emerald-600" />
                    )}
                  </button>
                )}

                {!isBorrowedSession && !isPublicCommunityView && (
                  <button
                    type="button"
                    aria-label="Notebook Studio"
                    onClick={() => {
                      setIsMobileSidebarOpen(false);
                      onOpenNotebookSettings();
                    }}
                    className={`w-full px-3 py-2 rounded-xl ${pal.secondaryBtn} font-medium flex items-center gap-2 cursor-pointer`}
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    <span>Notebook Studio</span>
                  </button>
                )}

                {!effectiveReadMode && (
                  <div className="pt-1.5 border-t border-[#524035]/15 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-medium opacity-80">
                      <span className="flex items-center gap-1.5">
                        <Mic className="w-3.5 h-3.5" />
                        <span>Voice Engine</span>
                      </span>
                    </div>
                    <div
                      role="group"
                      aria-label="Voice typing engine"
                      className="grid grid-cols-2 gap-1 p-0.5 rounded-xl border border-[#524035]/15"
                    >
                      <button
                        type="button"
                        data-testid="menu-voice-engine-tinyasr"
                        aria-pressed={activeVoiceEngine === 'tinyasr'}
                        onClick={() => handleSelectVoiceEngine('tinyasr')}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                          activeVoiceEngine === 'tinyasr' ? pal.primaryBtn : pal.secondaryBtn
                        }`}
                      >
                        TinyASR
                      </button>
                      <button
                        type="button"
                        data-testid="menu-voice-engine-legacy"
                        aria-pressed={activeVoiceEngine === 'legacy'}
                        onClick={() => handleSelectVoiceEngine('legacy')}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                          activeVoiceEngine === 'legacy' ? pal.primaryBtn : pal.secondaryBtn
                        }`}
                      >
                        Legacy
                      </button>
                    </div>

                    {activeVoiceEngine === 'tinyasr' ? (
                      <div className="space-y-1.5 pt-0.5">
                        <label
                          htmlFor="tinyasr-voice-lang-select"
                          className="flex items-center justify-between gap-2 text-[11px] font-medium opacity-80"
                        >
                          <span className="flex items-center gap-1.5">
                            <Globe className="w-3.5 h-3.5" />
                            <span>Voice Language</span>
                          </span>
                          <span className="font-mono text-[10px] opacity-75">
                            {isVoiceLangCached
                              ? 'Ready offline'
                              : `~${Math.round(selectedVoiceLangOption.approxBytes / 1e6)} MB`}
                          </span>
                        </label>
                        <select
                          id="tinyasr-voice-lang-select"
                          data-testid="voice-language-select"
                          value={voiceLanguageId}
                          onChange={(e) => handleSelectVoiceLanguage(e.target.value)}
                          className={`w-full px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer focus:outline-none focus:ring-2 ${pal.secondaryBtn}`}
                        >
                          {TINYASR_LANGUAGES.map((lang) => (
                            <option
                              key={lang.id}
                              value={lang.id}
                              className="text-[#2C2623] bg-[#FAF6F0]"
                            >
                              {lang.nativeLabel === lang.label
                                ? lang.label
                                : `${lang.nativeLabel} (${lang.label})`}
                            </option>
                          ))}
                        </select>
                        {!isVoiceLangCached && (
                          <button
                            type="button"
                            data-testid="voice-language-download-btn"
                            disabled={isPreloadingVoiceLang}
                            onClick={() => {
                              setIsMobileSidebarOpen(false);
                              void handlePreloadVoiceLanguage();
                            }}
                            className={`w-full px-2.5 py-1.5 rounded-lg ${pal.secondaryBtn} text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60`}
                          >
                            <Download className="w-3 h-3" />
                            <span>
                              {isPreloadingVoiceLang
                                ? `Downloading ${selectedVoiceLangOption.label}…`
                                : `Download ${selectedVoiceLangOption.label} now`}
                            </span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <p className={`text-[11px] leading-snug ${pal.textMuted}`}>
                        Using previous browser and cloud voice typing.
                      </p>
                    )}
                  </div>
                )}

                {!effectiveReadMode && (
                  <div className="pt-1.5 border-t border-[#524035]/15 flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="New Page"
                      onClick={() => {
                        setIsMobileSidebarOpen(false);
                        const created = onAddPage();
                        navigateToPageNumber(created.pageNumber, 'next', true);
                      }}
                      className={`flex-1 px-3 py-2 rounded-xl ${pal.secondaryBtn} font-medium flex items-center justify-center gap-1.5 cursor-pointer`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New Page</span>
                    </button>
                    {pages.length > 1 && activePage && (
                      <button
                        type="button"
                        aria-label="Delete Page"
                        onClick={() => {
                          setIsMobileSidebarOpen(false);
                          const delId = activePage.id;
                          const nextP = Math.max(1, activePage.pageNumber - 1);
                          onDeletePage(delId);
                          setCurrentPageNum(nextP);
                          setActiveSidePageNum(nextP);
                        }}
                        className={`p-2 rounded-xl ${pal.secondaryBtn} text-[#9C3D35] cursor-pointer`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
        </div>
      </div>

      {/* Mobile Compact Top-Center Page Navigation Controls (<640px so Top-Left Back & Top-Right Menu never overlap) */}
      {!isBorrowedExpired && (
        <div
          data-testid="mobile-page-nav-bar"
          className="fixed top-2.5 left-1/2 -translate-x-1/2 z-40 flex sm:hidden items-center gap-1 no-print"
        >
          <button
            type="button"
            onClick={handleTurnPrevious}
            disabled={leftPageNum <= 1}
            aria-label="Previous page"
            className={`w-9 h-9 rounded-full shadow-xs flex items-center justify-center disabled:opacity-35 cursor-pointer ${floatingOrbBtnClass}`}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span
            className={`px-2.5 py-1.5 rounded-full text-[11px] font-mono font-semibold shadow-xs ${floatingOrbBtnClass}`}
          >
            {activePage?.pageNumber || 1}/{pages.length}
          </span>
          <button
            type="button"
            onClick={handleTurnNext}
            disabled={isAtLastPage && effectiveReadMode}
            aria-label={canAddOnNext ? 'Add new page' : 'Next page'}
            title={canAddOnNext ? 'Add new page' : 'Next page'}
            className={`w-9 h-9 rounded-full shadow-xs flex items-center justify-center disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed ${floatingOrbBtnClass}`}
          >
            {canAddOnNext ? <Plus className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        </div>
      )}

      {/* Floating Mic-Reactive Waveform Button (visible only while voice recognition is active) */}
      {(voiceStatus.isListening || voiceStatus.isPolishing) && !effectiveReadMode && (
        <VoiceRecorder
          isListening={voiceStatus.isListening}
          isPolishing={voiceStatus.isPolishing}
          hasLiveTranscript={voiceStatus.hasLiveTranscript}
          theme={theme}
          onStopAndWrite={() => void voiceControllerRef.current?.stopAndWrite()}
          subscribeLevels={subscribeVoiceLevels}
        />
      )}

      {voiceStatus.statusMessage && !voiceStatus.isListening && (
        <div
          data-testid="voice-transcribe-status"
          role="status"
          aria-live="polite"
          className="fixed top-16 right-2.5 sm:top-16 sm:right-4 z-50 max-w-[calc(100vw-24px)] sm:max-w-xs px-3.5 py-2 rounded-xl bg-[#2A231E] text-[#FAF6F0] border border-[#F5ECE0]/15 text-xs font-medium shadow-lg flex items-center gap-2 no-print"
        >
          <span className="inline-block w-2 h-2 rounded-full bg-[#D8B48A] animate-pulse shrink-0" />
          <span className="truncate">{voiceStatus.statusMessage}</span>
          <button
            type="button"
            aria-label="Cancel voice model loading"
            onClick={() => voiceControllerRef.current?.cancel()}
            className="p-0.5 hover:bg-white/15 rounded cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {voiceStatus.error && !voiceStatus.isListening && !voiceStatus.isPolishing && (
        <div
          data-testid="voice-transcribe-error"
          role="status"
          className="fixed top-16 right-2.5 sm:top-16 sm:right-4 z-50 max-w-[calc(100vw-24px)] sm:max-w-xs px-3.5 py-2 rounded-xl bg-[#9C3D35] text-[#FAF6F0] text-xs font-medium shadow-lg flex items-center gap-2 no-print"
        >
          <span>{voiceStatus.error}</span>
          <button
            type="button"
            aria-label="Dismiss voice notice"
            onClick={() => setVoiceStatus((prev) => ({ ...prev, error: null }))}
            className="p-0.5 hover:bg-white/15 rounded cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 2. Right-Click Expanding Concentric Radial Menu */}
      <PenBoxTray
        radialOrigin={radialOrigin}
        isReadMode={effectiveReadMode}
        toolMode={toolMode}
        penConfig={penConfig}
        pageDocState={activePageDocState}
        onCloseRadial={() => setRadialOrigin(null)}
        onChangeToolMode={(mode) => {
          soundEngine.playPenSelect(soundEnabled, soundVolume);
          setToolMode(mode);
        }}
        onChangePenConfig={(patch) => {
          soundEngine.playPenSelect(soundEnabled, soundVolume);
          setPenConfig((prev) => ({ ...prev, ...patch }));
        }}
        onUpdatePageDocStyle={handleUpdateActivePageDocStyle}
        onApplySelectionFormat={(cmd) => {
          if (selectionFormatHandlerRef.current) {
            return selectionFormatHandlerRef.current(cmd);
          }
          return false;
        }}
        onAddShapeToPage={handleAddShapeToActivePage}
        onClearPageStrokes={handleClearActivePageStrokes}
        onClearPageShapes={handleClearActivePageShapes}
        onUploadPhotoFile={handleUploadPhotoToActivePage}
        onInsertStudioPhoto={handleInsertStudioPhotoToActivePage}
        isTranscribing={voiceStatus.isListening}
        voiceLanguageLabel={
          voiceEngineChoice === 'tinyasr' ? selectedVoiceLangOption.label : undefined
        }
        onStartTranscribe={handleRadialVoiceClick}
      />

      {/* Voice Typing Setup / TinyASR Language Modal */}
      {voicePromptStep && !effectiveReadMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4 no-print"
          onClick={() => setVoicePromptStep(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="voice-setup-dialog-title"
            data-testid="voice-setup-dialog"
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-2xl ${pal.modalBg} ${pal.textPrimary} border ${pal.border} shadow-2xl p-5 space-y-4`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="voice-setup-dialog-title"
                  className="text-base font-semibold tracking-tight"
                >
                  {voicePromptStep === 'choose-engine'
                    ? 'Choose Voice Typing'
                    : 'Choose Voice Language'}
                </h2>
                <p className={`text-xs mt-1 ${pal.textMuted}`}>
                  {voicePromptStep === 'choose-engine'
                    ? 'Pick which voice engine you want to use. You can switch anytime in the Notebook menu.'
                    : 'Select the language you will speak with TinyASR.'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close voice setup"
                onClick={() => setVoicePromptStep(null)}
                className={`p-1 rounded-lg ${pal.secondaryBtn} cursor-pointer shrink-0`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {voicePromptStep === 'choose-engine' ? (
              <div className="space-y-2.5">
                <button
                  type="button"
                  data-testid="voice-prompt-pick-tinyasr"
                  onClick={() => {
                    handleSelectVoiceEngine('tinyasr');
                    setVoicePromptStep('choose-language');
                  }}
                  className={`w-full text-left p-3.5 rounded-xl border transition-colors cursor-pointer space-y-1 ${pal.primaryBtn}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">TinyASR</span>
                    <span className="text-[10px] font-mono uppercase opacity-85">On-device</span>
                  </div>
                  <p className="text-xs opacity-85 leading-snug">
                    Fast local recognition with 41 languages including Bengali and offline caching.
                  </p>
                </button>
                <button
                  type="button"
                  data-testid="voice-prompt-pick-legacy"
                  onClick={() => {
                    handleSelectVoiceEngine('legacy');
                    setVoicePromptStep(null);
                    void voiceControllerRef.current?.start({ engine: 'legacy' });
                  }}
                  className={`w-full text-left p-3.5 rounded-xl border transition-colors cursor-pointer space-y-1 ${pal.secondaryBtn}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">Legacy Voice</span>
                    <span className="text-[10px] font-mono uppercase opacity-75">Cloud</span>
                  </div>
                  <p className="text-xs leading-snug opacity-80">
                    Uses the previous browser and cloud voice typing. Stays selected until you change it in the menu.
                  </p>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="voice-prompt-lang-select"
                    className="flex items-center justify-between gap-2 text-xs font-medium"
                  >
                    <span className="flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5" />
                      <span>Language</span>
                    </span>
                    <span className={`font-mono text-[10px] ${pal.textMuted}`}>
                      {isVoiceLangCached
                        ? 'Ready offline'
                        : `~${Math.round(selectedVoiceLangOption.approxBytes / 1e6)} MB on first use`}
                    </span>
                  </label>
                  <select
                    id="voice-prompt-lang-select"
                    data-testid="voice-prompt-lang-select"
                    value={voiceLanguageId}
                    onChange={(e) => handleSelectVoiceLanguage(e.target.value)}
                    className={`w-full px-3 py-2 rounded-xl border text-sm cursor-pointer focus:outline-none focus:ring-2 ${pal.secondaryBtn}`}
                  >
                    {TINYASR_LANGUAGES.map((lang) => (
                      <option
                        key={lang.id}
                        value={lang.id}
                        className="text-[#2C2623] bg-[#FAF6F0]"
                      >
                        {lang.nativeLabel === lang.label
                          ? lang.label
                          : `${lang.nativeLabel} (${lang.label})`}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setVoicePromptStep(null)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-medium cursor-pointer ${pal.secondaryBtn}`}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="voice-prompt-start-btn"
                    onClick={() => {
                      const chosenLang = voiceLanguageId;
                      setVoicePromptStep(null);
                      void voiceControllerRef.current?.start({
                        engine: 'tinyasr',
                        languageId: chosenLang,
                      });
                    }}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${pal.primaryBtn}`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>Start ({selectedVoiceLangOption.label})</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. Single-Page Physical Notebook Stage (Full-width page on mobile <640px; Classic framed pad on PC sm+) */}
      <main
        onContextMenu={handleContextMenu}
        className="relative flex-1 w-full overflow-y-auto overflow-x-hidden flex items-start justify-center px-0 sm:px-14 pt-14 sm:pt-5 pb-0 no-print"
      >
        {isBorrowedExpired ? (
          <div
            data-testid="loan-expired-lock-screen"
            className={`my-auto max-w-md w-full p-8 rounded-[18px] ${pal.modalBg} border ${pal.border} text-center space-y-4`}
            style={{ boxShadow: 'var(--shadow-lifted)' }}
          >
            <div className="w-12 h-12 rounded-full bg-[#9C3D35]/15 text-[#9C3D35] flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h2
              className="text-2xl font-semibold"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Loan Expired
            </h2>
            <div className="pt-2 flex items-center justify-center gap-3">
              {onSelectActiveLoan && (
                <button
                  type="button"
                  onClick={() => onSelectActiveLoan(null)}
                  className={`px-5 py-2.5 rounded-[12px] ${pal.primaryBtn} text-xs font-semibold cursor-pointer`}
                >
                  Owner View
                </button>
              )}
              <button
                type="button"
                onClick={onCloseNotebook}
                className={`px-5 py-2.5 rounded-[12px] ${pal.secondaryBtn} text-xs font-semibold cursor-pointer`}
              >
                Back
              </button>
            </div>
          </div>
        ) : (
          <div className="relative flex items-center justify-center w-full max-w-full">
            {/* Left Circular Page-Turn Button (Desktop sm+ only; mobile uses compact top-right nav bar) */}
            <button
              type="button"
              onClick={handleTurnPrevious}
              disabled={leftPageNum <= 1}
              aria-label="Previous page"
              className={`hidden sm:flex z-20 sm:mr-5 sm:w-10 sm:h-10 rounded-full shadow-xs items-center justify-center disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed shrink-0 transition-all ${
                pal.isDark
                  ? 'bg-[#2C241E]/95 hover:bg-[#3A3028] border border-[#D6C3AE]/35 text-[#FAF6F0]'
                  : 'bg-[#F6F2EA] hover:bg-white border border-[#E0D8C8] text-[#4A3E35]'
              }`}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            {/* Physical Ribbed Cream Pad Frame on PC (sm+), Clean Full-Viewport Page on Mobile (<640px) */}
            <div
              data-testid="open-notebook-book-container"
              className={`relative flex shrink-0 w-full min-h-[calc(100dvh-56px)] h-[calc(100dvh-56px)] sm:min-h-[calc(100vh-20px)] sm:h-[calc(100vh-20px)] ${
                notebook.bindingStyle === 'top-bound'
                  ? 'flex-col rounded-none sm:rounded-t-[10px] sm:rounded-b-[14px] pt-0 px-0 pb-0 sm:pt-[14px] sm:px-[10px] sm:pb-[8px] sm:w-[min(86vw,780px)]'
                  : 'rounded-none sm:rounded-t-[18px] sm:rounded-b-[2px] pt-0 pl-0 pr-0 sm:pt-[10px] sm:pl-[10px] sm:pr-[12px] pb-0 sm:w-[min(86vw,880px)]'
              } ${
                turnDirection === 'next'
                  ? 'animate-page-turn-next'
                  : turnDirection === 'prev'
                    ? 'animate-page-turn-prev'
                    : ''
              }`}
              style={coverSurroundStyle}
            >
              {/* Realistic Animated Page-Curl Shadow Sweep Overlay */}
              {turnDirection && (
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-3 left-6 right-6 z-40 rounded-lg ${
                    turnDirection === 'next'
                      ? 'animate-leaf-sweep-next'
                      : 'animate-leaf-sweep-prev'
                  }`}
                  style={{
                    background:
                      'linear-gradient(90deg, rgba(44,36,30,0) 0%, rgba(44,36,30,0.22) 45%, rgba(250,246,240,0.65) 55%, rgba(44,36,30,0) 100%)',
                  }}
                />
              )}

              {/* Single Wide Active Page Sheet */}
              {leftPage && (
                <div
                  onClick={() => setActiveSidePageNum(leftPage.pageNumber)}
                  className={`flex-1 w-full h-full relative overflow-hidden shadow-[0_1px_4px_rgba(0,0,0,0.06)] min-w-0 min-h-0 ${
                    notebook.bindingStyle === 'top-bound'
                      ? 'rounded-none sm:rounded-[6px]'
                      : 'rounded-none sm:rounded-tl-[8px] sm:rounded-tr-[6px]'
                  }`}
                >
                  <PageCanvasSurface
                    page={{
                      ...leftPage,
                      paperStyle: notebook.defaultPaperStyle || leftPage.paperStyle,
                      pageColor: notebook.defaultPageColor || leftPage.pageColor,
                    }}
                    notebookTitle={notebook.title}
                    bindingStyle={notebook.bindingStyle}
                    isDailyJournal={notebook.notebookType === 'daily'}
                    isReadMode={effectiveReadMode}
                    isPublicReadOnly={isExternalProtectedRead}
                    toolMode={toolMode}
                    penConfig={penConfig}
                    soundEnabled={soundEnabled}
                    soundVolume={soundVolume}
                    onUpdatePage={handlePageEditWithUndo}
                    onSelectToolMode={setToolMode}
                    onToggleBookmark={() => handleTogglePageBookmark(leftPage)}
                    onSaveBookmark={(patch) => handleSavePageBookmark(leftPage, patch)}
                    onRegisterSelectionFormatHandler={(fn) => {
                      if (activePage?.id === leftPage.id) {
                        selectionFormatHandlerRef.current = fn;
                      }
                    }}
                    voiceControllerRef={voiceControllerRef}
                    onVoiceStateChange={setVoiceStatus}
                    voiceEngineMode={activeVoiceEngine}
                    voiceLanguageId={voiceLanguageId}
                  />
                </div>
              )}

              {/* Stacked Paper Edge Thickness Effect (Bottom for top-bound; Right for side-bound, PC sm+ only) */}
              {notebook.bindingStyle === 'top-bound' ? (
                <div
                  className="hidden sm:block w-full rounded-b-[4px] bg-gradient-to-t from-[#D5CEC0] via-[#EFEAE0] to-[#FAF7F2] border-t border-[#DFD8C8] shrink-0"
                  style={{ height: '5px' }}
                />
              ) : (
                <div
                  className="hidden sm:block h-full rounded-tr-[6px] bg-gradient-to-l from-[#D5CEC0] via-[#EFEAE0] to-[#FAF7F2] border-l border-[#DFD8C8] shrink-0"
                  style={{ width: '5px' }}
                />
              )}
            </div>

            {/* Right Circular Page-Turn / Add-Page Button (Desktop sm+ only) */}
            <button
              type="button"
              onClick={handleTurnNext}
              disabled={isAtLastPage && effectiveReadMode}
              aria-label={canAddOnNext ? 'Add new page' : 'Next page'}
              title={canAddOnNext ? 'Add new page' : 'Next page'}
              className={`hidden sm:flex z-20 sm:ml-5 sm:w-10 sm:h-10 rounded-full shadow-xs items-center justify-center disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed shrink-0 transition-all ${
                pal.isDark
                  ? 'bg-[#2C241E]/95 hover:bg-[#3A3028] border border-[#D6C3AE]/35 text-[#FAF6F0]'
                  : 'bg-[#F6F2EA] hover:bg-white border border-[#E0D8C8] text-[#4A3E35]'
              }`}
            >
              {canAddOnNext ? <Plus className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
          </div>
        )}
      </main>

      {/* Hidden Print-Only A4 Sheet Container for Browser Print (strictly omitted when printing/export is disabled) */}
      {canExportOrPrint && (
      <div className="hidden print-only-sheet">
        {pdfScope === 'notebook' && pdfIncludeCover && (
          <div
            className="print-page-break relative w-full min-h-screen flex flex-col items-center justify-center p-16 text-center overflow-hidden"
            style={{ backgroundColor: notebook.coverColor }}
          >
            {(() => {
              const printBackdrop = getCoverBackdrop(notebook.coverElements);
              const safePrintBackdrop = printBackdrop ? sanitizeImageUrl(printBackdrop.dataUrl) : '';
              if (!printBackdrop || !safePrintBackdrop) return null;
              return (
                <img
                  src={safePrintBackdrop}
                  alt=""
                  className="absolute inset-0 w-full h-full pointer-events-none"
                  style={{
                    objectFit: printBackdrop.objectFit === 'contain' ? 'contain' : 'cover',
                    objectPosition: `${printBackdrop.positionX ?? 50}% ${printBackdrop.positionY ?? 50}%`,
                    opacity: printBackdrop.opacity ?? 1,
                    mixBlendMode: printBackdrop.blendMode || 'normal',
                  }}
                />
              );
            })()}
            {!notebook.hideTitleBox && (
              <div
                className="relative z-10 px-12 py-10 rounded-[12px] border-2 border-[#524035]/30 max-w-lg"
                style={{
                  backgroundColor: notebook.titleBgColor || '#FAF6F0',
                  color: notebook.titleTextColor || '#2C241E',
                }}
              >
                <h1
                  className="text-4xl font-bold mb-3"
                  style={{
                    fontFamily: 'var(--font-display)',
                    color: notebook.titleTextColor || '#2C241E',
                  }}
                >
                  {notebook.title}
                </h1>
                {notebook.description && (
                  <p
                    className="text-base italic border-t border-current/20 pt-3 opacity-85"
                    style={{ color: notebook.titleTextColor || '#524035' }}
                  >
                    {notebook.description}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
        {targetPdfPages.map((p) => {
          const d = getPageDocumentState(p, notebook.defaultFontFamily, '#2C2623');
          return (
            <div
              key={p.id}
              className="print-page-break relative w-full min-h-screen p-12 flex flex-col"
              style={{ backgroundColor: notebook.defaultPageColor || '#FAF6F0' }}
            >
              <div className="flex items-end justify-between border-b border-[#524035]/40 pb-2 mb-4">
                <h2
                  className="text-3xl font-semibold text-[#2C241E]"
                  style={{ fontFamily: d.fontFamily }}
                >
                  {p.title || 'Untitled Entry'}
                </h2>
                <span
                  className="text-xl text-[#524035]"
                  style={{ fontFamily: 'var(--font-hand-caveat)' }}
                >
                  {p.entryDate ? formatHandwrittenDate(p.entryDate) : ''}
                </span>
              </div>
              <div
                className="flex-1 whitespace-pre-wrap break-words"
                style={{
                  fontFamily: d.fontFamily,
                  fontSize: `${d.fontSize}px`,
                  color: d.color,
                  textAlign: d.align,
                  lineHeight: '32px',
                }}
                dangerouslySetInnerHTML={{
                  __html: sanitizeRichTextHtml(d.htmlContent || plainTextToHtml(d.text)),
                }}
              />
              {(p.shapes || []).map((sh) => (
                <div
                  key={sh.id}
                  style={{
                    position: 'absolute',
                    left: `${sh.x}%`,
                    top: `${sh.y}%`,
                    width: `${sh.width}%`,
                    height: `${sh.height}%`,
                  }}
                >
                  <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="w-full h-full">
                    {renderShapeSvgElement(sh)}
                  </svg>
                </div>
              ))}
              {extractPagePhotoSources(p).map((photo) => (
                <div
                  key={photo.id}
                  style={{
                    position: 'absolute',
                    left: `${photo.x}%`,
                    top: `${photo.y}%`,
                    width: `${photo.width}%`,
                    transform: `rotate(${photo.rotation}deg)`,
                  }}
                  className={
                    photo.hasBorder
                      ? 'bg-[#FAF7F2] p-2.5 pb-6 rounded-[4px] shadow-md border border-[#524035]/15'
                      : 'rounded-[4px]'
                  }
                >
                  {photo.hasTape && (
                    <div
                      className="mx-auto -mt-4 mb-1 w-14 h-4 opacity-80"
                      style={{ backgroundColor: photo.tapeColor || '#E4D5B7' }}
                    />
                  )}
                  <img
                    src={photo.dataUrl}
                    alt={photo.caption || 'Attached page photograph'}
                    referrerPolicy="no-referrer"
                    className="w-full h-auto block rounded-[2px]"
                  />
                  {photo.caption && (
                    <div
                      className="mt-1.5 text-center text-sm text-[#2C241E]"
                      style={{ fontFamily: 'var(--font-hand-caveat)' }}
                    >
                      {photo.caption}
                    </div>
                  )}
                </div>
              ))}
              <div className="mt-6 text-right text-xs font-mono text-[#6B5D52]">
                Page {p.pageNumber}
              </div>
            </div>
          );
        })}
      </div>
      )}

      {/* MODAL A: Physical Bookmark Ribbon Index */}
      {showBookmarkIndex && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-2.5 sm:p-4 no-print"
          onClick={() => setShowBookmarkIndex(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Notebook Bookmark Index"
            className={`w-full max-w-md rounded-[18px] p-4 sm:p-6 border ${pal.modalBg} ${pal.textPrimary} ${pal.border} space-y-4 max-h-[92dvh] overflow-y-auto`}
            style={{ boxShadow: 'var(--shadow-lifted)' }}
          >
            <div className={`flex items-center justify-between pb-3 border-b ${pal.borderSubtle}`}>
              <h2
                className="text-xl font-semibold"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Bookmarks
              </h2>
              <button
                type="button"
                aria-label="Close Bookmark Index"
                onClick={() => setShowBookmarkIndex(false)}
                className={`p-1.5 rounded-lg ${pal.textSecondary} cursor-pointer`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {bookmarkedPages.length === 0 ? (
              <div className={`py-8 text-center text-xs ${pal.textSecondary}`}>
                No bookmarked pages yet. Click the page ribbon at the top-right corner of any page to add one.
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {bookmarkedPages.map((bp) => {
                  const isEditing = editingBookmarkPageId === bp.id;
                  const displayTitle =
                    bp.bookmarkTitle || bp.title || `Page ${bp.pageNumber}`;
                  return (
                    <div
                      key={bp.id}
                      data-testid={`bookmark-index-row-${bp.pageNumber}`}
                      className={`flex items-center justify-between gap-2.5 p-3 rounded-lg border ${pal.border} ${pal.cardBg}`}
                    >
                      {isEditing ? (
                        <div className="flex flex-col gap-2.5 flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-3.5 h-8 rounded-b-sm shrink-0 shadow-xs transition-colors"
                              style={{
                                backgroundColor:
                                  editingBookmarkColor || BOOKMARK_SWATCH_PALETTE[1].hex,
                              }}
                            />
                            <input
                              type="text"
                              data-testid="bookmark-index-rename-input"
                              aria-label={`Rename bookmark on Page ${bp.pageNumber}`}
                              value={editingBookmarkTitle}
                              autoFocus
                              onChange={(e) => setEditingBookmarkTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSavePageBookmark(bp, {
                                    bookmarked: true,
                                    title: editingBookmarkTitle.trim(),
                                    color:
                                      editingBookmarkColor || BOOKMARK_SWATCH_PALETTE[1].hex,
                                  });
                                  setEditingBookmarkPageId(null);
                                } else if (e.key === 'Escape') {
                                  setEditingBookmarkPageId(null);
                                }
                              }}
                              className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-md border text-sm font-medium ${pal.inputBg} ${pal.border} ${pal.textPrimary} focus:outline-none`}
                            />
                            <button
                              type="button"
                              data-testid="bookmark-index-rename-save-btn"
                              aria-label="Save bookmark changes"
                              onClick={() => {
                                handleSavePageBookmark(bp, {
                                  bookmarked: true,
                                  title: editingBookmarkTitle.trim(),
                                  color:
                                    editingBookmarkColor || BOOKMARK_SWATCH_PALETTE[1].hex,
                                });
                                setEditingBookmarkPageId(null);
                              }}
                              className={`p-1.5 rounded-md ${pal.primaryBtn} cursor-pointer shrink-0`}
                            >
                              <Check className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              aria-label="Cancel bookmark edit"
                              onClick={() => setEditingBookmarkPageId(null)}
                              className={`p-1.5 rounded-md ${pal.secondaryBtn} cursor-pointer shrink-0`}
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="flex items-center justify-between pl-5 pr-1 text-xs">
                            <span className={pal.textSecondary}>Badge color:</span>
                            <div className="flex items-center gap-2">
                              {BOOKMARK_RIBBON_COLORS.map((rc) => {
                                const isActiveColor =
                                  (editingBookmarkColor || BOOKMARK_SWATCH_PALETTE[1].hex).toLowerCase() ===
                                  rc.hex.toLowerCase();
                                return (
                                  <button
                                    key={rc.hex}
                                    type="button"
                                    data-testid={`bookmark-index-color-${rc.hex}`}
                                    aria-label={`Bookmark color ${rc.label}`}
                                    title={rc.label}
                                    onClick={() => setEditingBookmarkColor(rc.hex)}
                                    className={`w-5 h-5 rounded-full border transition-transform cursor-pointer ${
                                      isActiveColor
                                        ? 'scale-115 ring-2 ring-[#524035]'
                                        : 'border-black/25 hover:scale-110'
                                    }`}
                                    style={{ backgroundColor: rc.hex }}
                                  />
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setShowBookmarkIndex(false);
                              navigateToPageNumber(bp.pageNumber);
                            }}
                            className="flex items-center gap-3 text-left flex-1 min-w-0 cursor-pointer"
                          >
                            <span
                              className="w-3.5 h-8 rounded-b-sm shrink-0 shadow-xs"
                              style={{
                                backgroundColor:
                                  bp.bookmarkColor || BOOKMARK_SWATCH_PALETTE[1].hex,
                              }}
                            />
                            <div className="min-w-0">
                              <div className="text-sm font-semibold truncate">
                                {displayTitle}
                              </div>
                              <div className={`text-xs ${pal.textSecondary}`}>
                                Page {bp.pageNumber}
                                {bp.entryDate ? ` · ${bp.entryDate}` : ''}
                              </div>
                            </div>
                          </button>

                          {!effectiveReadMode && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                data-testid={`bookmark-index-edit-btn-${bp.pageNumber}`}
                                aria-label={`Edit bookmark on Page ${bp.pageNumber}`}
                                title="Edit bookmark name and color"
                                onClick={() => {
                                  setEditingBookmarkPageId(bp.id);
                                  setEditingBookmarkTitle(displayTitle);
                                  setEditingBookmarkColor(
                                    bp.bookmarkColor || BOOKMARK_SWATCH_PALETTE[1].hex,
                                  );
                                }}
                                className={`p-1.5 rounded hover:bg-black/5 ${pal.textSecondary} cursor-pointer`}
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Remove bookmark on Page ${bp.pageNumber}`}
                                title="Remove"
                                onClick={() => handleTogglePageBookmark(bp)}
                                className="p-1.5 text-[#9C3D35] hover:bg-[#9C3D35]/10 rounded cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL B: Daily Journal Calendar Index */}
      {showCalendarModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-2.5 sm:p-4 no-print"
          onClick={() => setShowCalendarModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Daily Journal Calendar Index"
            className={`w-full max-w-lg rounded-[18px] p-4 sm:p-6 border ${pal.modalBg} ${pal.textPrimary} ${pal.border} max-h-[92dvh] overflow-y-auto`}
            style={{ boxShadow: 'var(--shadow-lifted)' }}
          >
            <div className={`flex items-center justify-between pb-3 mb-4 border-b ${pal.borderSubtle}`}>
              <h2
                className="text-2xl font-semibold"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Calendar
              </h2>
              <button
                type="button"
                aria-label="Close Calendar Index"
                onClick={() => setShowCalendarModal(false)}
                className={`p-1.5 rounded-lg ${pal.textSecondary} cursor-pointer`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => {
                    if (calendarMonth === 0) {
                      setCalendarMonth(11);
                      setCalendarYear((y) => y - 1);
                    } else {
                      setCalendarMonth((m) => m - 1);
                    }
                  }}
                  className={`p-1.5 rounded border ${pal.secondaryBtn} cursor-pointer`}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-sm font-semibold min-w-[130px] text-center">
                  {MONTH_NAMES[calendarMonth]} {calendarYear}
                </span>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() => {
                    if (calendarMonth === 11) {
                      setCalendarMonth(0);
                      setCalendarYear((y) => y + 1);
                    } else {
                      setCalendarMonth((m) => m + 1);
                    }
                  }}
                  className={`p-1.5 rounded border ${pal.secondaryBtn} cursor-pointer`}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <label className={`flex items-center gap-1.5 text-xs ${pal.textSecondary}`}>
                <span>Year:</span>
                <select
                  aria-label="Select Journal Year"
                  value={calendarYear}
                  onChange={(e) => {
                    const yr = parseInt(e.target.value, 10);
                    setCalendarYear(yr);
                    if (!effectiveReadMode) {
                      onUpdateNotebookMeta({ journalYear: yr });
                    }
                  }}
                  className={`px-2 py-1 rounded border ${pal.inputBg} ${pal.border} ${pal.textPrimary} font-medium cursor-pointer`}
                >
                  {[2024, 2025, 2026, 2027, 2028, 2029, 2030].map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className={`grid grid-cols-7 gap-1 text-center text-[11px] font-medium ${pal.textMuted} mb-1`}>
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {calendarCells.map((cell) => (
                <button
                  key={cell.dateStr}
                  type="button"
                  onClick={() => handleSelectDateInCalendar(cell.dateStr)}
                  title={
                    cell.hasEntry
                      ? `${cell.dateStr}: ${cell.entryTitle || `Page ${cell.pageNumber}`}`
                      : cell.dateStr
                  }
                  className={`h-11 rounded-lg border flex flex-col items-center justify-center relative transition-colors cursor-pointer ${
                    !cell.isCurrentMonth
                      ? 'opacity-35 border-transparent'
                      : cell.hasEntry
                        ? `${pal.primaryBtn} font-semibold shadow-xs`
                        : `${pal.cardBg} ${pal.border} hover:opacity-85`
                  }`}
                >
                  <span className="text-xs" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {cell.dayOfMonth}
                  </span>
                  {cell.hasEntry && (
                    <span className="text-[9px] opacity-85">p.{cell.pageNumber}</span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL C: Literary Notebook Summary Card */}
      {showSummaryModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-2.5 sm:p-4 no-print"
          onClick={() => setShowSummaryModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Notebook Summary and Reading Statistics"
            className={`w-full max-w-lg rounded-[18px] p-4 sm:p-6 border ${pal.modalBg} ${pal.textPrimary} ${pal.border} max-h-[92dvh] overflow-y-auto`}
            style={{ boxShadow: 'var(--shadow-lifted)' }}
          >
            <div className={`flex items-center justify-between pb-3 mb-4 border-b ${pal.borderSubtle}`}>
              <h2
                className="text-2xl font-semibold"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Summary
              </h2>
              <button
                type="button"
                aria-label="Close Summary Modal"
                onClick={() => setShowSummaryModal(false)}
                className={`p-1.5 rounded-lg ${pal.textSecondary} cursor-pointer`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 mb-3">
              {(
                [
                  { id: 'page', label: `Page ${activePage?.pageNumber || 1}` },
                  { id: 'selected', label: 'Selected Pages' },
                  { id: 'notebook', label: `All Pages (${pages.length})` },
                ] as const
              ).map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => {
                    setSummaryScope(sc.id);
                    setSummaryError(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    summaryScope === sc.id ? pal.primaryBtn : pal.secondaryBtn
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>

            {summaryScope === 'selected' && (
              <div className={`flex flex-wrap gap-1.5 mb-3 p-2.5 rounded-lg ${pal.panelBg} border ${pal.border}`}>
                {pages.map((p) => {
                  const checked = selectedSummaryPageNums.includes(p.pageNumber);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        setSelectedSummaryPageNums((prev) =>
                          checked
                            ? prev.filter((n) => n !== p.pageNumber)
                            : [...prev, p.pageNumber],
                        )
                      }
                      className={`px-2 py-1 rounded text-xs font-medium cursor-pointer ${
                        checked ? pal.primaryBtn : pal.secondaryBtn
                      }`}
                    >
                      Page {p.pageNumber}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-1.5" role="group" aria-label="Summary Format">
                {(
                  [
                    { id: 'points', label: 'Bullet Points' },
                    { id: 'paragraph', label: 'Paragraph' },
                    { id: 'actions', label: 'Action Items' },
                  ] as const
                ).map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    data-testid={`summary-format-${fmt.id}`}
                    aria-pressed={summaryFormat === fmt.id}
                    onClick={() => {
                      setSummaryFormat(fmt.id);
                      void handleGenerateSummary(fmt.id);
                    }}
                    className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                      summaryFormat === fmt.id ? pal.primaryBtn : pal.secondaryBtn
                    }`}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>

              <label className={`flex items-center gap-2 text-xs ${pal.textSecondary} cursor-pointer`}>
                <input
                  type="checkbox"
                  checked={includeHandwritingInSummary}
                  onChange={(e) => setIncludeHandwritingInSummary(e.target.checked)}
                  className="rounded accent-[#524035]"
                />
                <span>Include sketches</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="generate-summary-submit-btn"
                onClick={() => void handleGenerateSummary(summaryFormat)}
                disabled={isGeneratingSummary}
                className={`flex-1 py-2.5 rounded-lg ${pal.primaryBtn} text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60`}
              >
                {isGeneratingSummary ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>
                  {isGeneratingSummary ? 'Streaming Summary...' : 'Generate Summary'}
                </span>
              </button>
              {isGeneratingSummary && (
                <button
                  type="button"
                  data-testid="stop-summary-stream-btn"
                  onClick={handleStopSummaryStream}
                  className={`px-3.5 py-2.5 rounded-lg ${pal.secondaryBtn} text-xs font-semibold cursor-pointer`}
                >
                  Stop
                </button>
              )}
            </div>

            {summaryError && (
              <p
                data-testid="summary-error-banner"
                className="mt-3 p-2.5 rounded bg-[#9C3D35]/15 border border-[#9C3D35]/30 text-xs text-[#9C3D35]"
              >
                {summaryError}
              </p>
            )}

            {isGeneratingSummary && !summaryResult && !summaryError && (
              <div
                data-testid="summary-streaming-placeholder"
                className={`mt-4 p-4 rounded-xl ${pal.panelBg} border ${pal.border} flex items-center gap-2.5 text-xs ${pal.textSecondary}`}
              >
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>Connecting to summary stream...</span>
              </div>
            )}

            {summaryResult && (
              <div
                data-testid="summary-result-card"
                onCopy={isExternalProtectedRead ? (e) => e.preventDefault() : undefined}
                onCut={isExternalProtectedRead ? (e) => e.preventDefault() : undefined}
                onDragStart={isExternalProtectedRead ? (e) => e.preventDefault() : undefined}
                className={`mt-4 p-4 rounded-xl ${pal.panelBg} border ${pal.border} space-y-3 text-xs ${
                  isExternalProtectedRead ? 'select-none' : ''
                }`}
              >
                {summaryFormat === 'paragraph' ? (
                  <p className="text-sm leading-relaxed" data-testid="summary-paragraph-body">
                    {summaryResult.overview ||
                      (summaryResult.points && summaryResult.points.join(' '))}
                  </p>
                ) : summaryFormat === 'actions' ? (
                  <div data-testid="summary-actions-body">
                    <span className="font-semibold block mb-1.5">Action Items:</span>
                    {summaryResult.actionItems && summaryResult.actionItems.length > 0 ? (
                      <ul className="list-disc pl-4 space-y-1.5 text-[13px] leading-snug">
                        {summaryResult.actionItems.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className={`text-xs ${pal.textSecondary}`}>
                        {summaryResult.overview || (isGeneratingSummary ? 'Reading actions...' : '')}
                      </p>
                    )}
                  </div>
                ) : (
                  <div data-testid="summary-points-body">
                    {summaryResult.points && summaryResult.points.length > 0 ? (
                      <ul className="list-disc pl-4 space-y-1.5 text-[13px] leading-snug">
                        {summaryResult.points.map((pt, idx) => (
                          <li key={idx}>{pt}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm leading-relaxed">{summaryResult.overview}</p>
                    )}
                  </div>
                )}

                {summaryResult.themes && summaryResult.themes.length > 0 && (
                  <div>
                    <span className="font-semibold block mb-1">Themes:</span>
                    <div className="flex flex-wrap gap-1.5">
                      {summaryResult.themes.map((th, i) => (
                        <span
                          key={i}
                          className={`px-2.5 py-0.5 rounded-md border ${pal.accentBadge} font-medium`}
                        >
                          {th}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {summaryResult.highlights && summaryResult.highlights.length > 0 && (
                  <div>
                    <span className="font-semibold block mb-1">Page Notes:</span>
                    <ul className={`space-y-1 ${pal.textSecondary}`}>
                      {summaryResult.highlights.map((h, i) => (
                        <li key={i}>
                          <strong className={pal.textPrimary}>Page {h.pageNumber}:</strong> {h.note}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL D: Export Single Page or Whole Notebook to Direct .PDF File */}
      {showPdfModal && canExportOrPrint && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 no-print"
          onClick={() => setShowPdfModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Export Notebook or Page to PDF"
            className={`w-full max-w-lg rounded-[18px] p-4 sm:p-6 border ${pal.modalBg} ${pal.textPrimary} ${pal.border} space-y-4 max-h-[92dvh] overflow-y-auto`}
            style={{ boxShadow: 'var(--shadow-lifted)' }}
          >
            <div className={`flex items-center justify-between pb-3 border-b ${pal.borderSubtle}`}>
              <div className="flex items-center gap-2.5">
                <FileDown className="w-5 h-5 opacity-80" />
                <h2
                  className="text-2xl font-semibold"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Export PDF
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close PDF Export Modal"
                onClick={() => setShowPdfModal(false)}
                className={`p-1.5 rounded-lg ${pal.textSecondary} cursor-pointer`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setPdfScope('page')}
                className={`p-3.5 rounded-[12px] border text-left transition-all cursor-pointer ${
                  pdfScope === 'page' ? pal.primaryBtn : `${pal.cardBg} ${pal.border}`
                }`}
              >
                <div className="text-sm font-semibold">Single Page</div>
                <div className="text-xs opacity-80">
                  Page {activePage?.pageNumber || 1}
                </div>
              </button>
              <button
                type="button"
                onClick={() => setPdfScope('notebook')}
                className={`p-3.5 rounded-[12px] border text-left transition-all cursor-pointer ${
                  pdfScope === 'notebook' ? pal.primaryBtn : `${pal.cardBg} ${pal.border}`
                }`}
              >
                <div className="text-sm font-semibold">Whole Notebook</div>
                <div className="text-xs opacity-80">
                  {pages.length} {pages.length === 1 ? 'page' : 'pages'}
                </div>
              </button>
            </div>

            {pdfScope === 'notebook' && (
              <label className={`flex items-center gap-2 text-xs ${pal.textSecondary} cursor-pointer`}>
                <input
                  type="checkbox"
                  checked={pdfIncludeCover}
                  onChange={(e) => setPdfIncludeCover(e.target.checked)}
                  className="rounded accent-[#524035]"
                />
                <span>Include front cover</span>
              </label>
            )}

            {pdfFeedbackMsg && (
              <div className="p-2.5 rounded-[10px] bg-emerald-900/15 border border-emerald-700/30 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                {pdfFeedbackMsg}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                data-testid="trigger-print-pdf-btn"
                disabled={isSavingPdf}
                onClick={handleSaveAsDirectPdf}
                className={`py-2.5 px-4 min-h-[44px] rounded-[12px] ${pal.primaryBtn} text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50`}
              >
                <Download className="w-4 h-4" />
                <span>{isSavingPdf ? 'Saving...' : 'Save as PDF (.pdf)'}</span>
              </button>
              <button
                type="button"
                data-testid="download-printable-pdf-btn"
                onClick={handleTriggerBrowserPrint}
                className={`py-2.5 px-4 min-h-[44px] rounded-[12px] ${pal.secondaryBtn} text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer`}
              >
                <Printer className="w-4 h-4" />
                <span>Print</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL E: Lend / Share Notebook */}
      {showShareModal && !isBorrowedSession && !isPublicCommunityView && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 no-print"
          onClick={() => setShowShareModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Lend Notebook with Timeframe"
            className={`w-full max-w-xl rounded-[18px] p-4 sm:p-6 border ${pal.modalBg} ${pal.textPrimary} ${pal.border} space-y-5 max-h-[92dvh] sm:max-h-[90vh] overflow-y-auto`}
            style={{ boxShadow: 'var(--shadow-lifted)' }}
          >
            <div className={`flex items-center justify-between pb-3 border-b ${pal.borderSubtle}`}>
              <div className="flex items-center gap-2.5">
                <Share2 className="w-5 h-5 opacity-80" />
                <h2
                  className="text-2xl font-semibold"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Lend Notebook
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close Lend Modal"
                onClick={() => setShowShareModal(false)}
                className={`p-1.5 rounded-lg ${pal.textSecondary} cursor-pointer`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateLoanSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary} mb-1`}>
                    Reader Name
                  </label>
                  <input
                    type="text"
                    required
                    value={loanRecipientName}
                    onChange={(e) => setLoanRecipientName(e.target.value)}
                    placeholder="Reader name"
                    className={`w-full px-3.5 py-2 rounded-[10px] ${pal.inputBg} border ${pal.border} ${pal.textPrimary} text-sm`}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary} mb-1`}>
                    Note
                  </label>
                  <input
                    type="text"
                    value={loanNote}
                    onChange={(e) => setLoanNote(e.target.value)}
                    placeholder="Optional note"
                    className={`w-full px-3.5 py-2 rounded-[10px] ${pal.inputBg} border ${pal.border} ${pal.textPrimary} text-sm`}
                  />
                </div>
              </div>

              <div>
                <label className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary} mb-1.5`}>
                  Duration
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {(
                    [
                      { id: '15m', label: '15 Mins' },
                      { id: '1h', label: '1 Hour' },
                      { id: '24h', label: '24 Hours' },
                      { id: '7d', label: '7 Days' },
                      { id: '8s', label: '8s Demo' },
                      { id: 'custom', label: 'Custom' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setLoanDurationPreset(item.id)}
                      className={`py-2 px-2 rounded-[10px] text-xs font-semibold border transition-all cursor-pointer ${
                        loanDurationPreset === item.id
                          ? pal.primaryBtn
                          : `${pal.cardBg} ${pal.border}`
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {loanDurationPreset === 'custom' && (
                <div>
                  <label className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary} mb-1`}>
                    Expiration
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={loanCustomExpiryIso}
                    onChange={(e) => setLoanCustomExpiryIso(e.target.value)}
                    className={`w-full px-3.5 py-2 rounded-[10px] ${pal.inputBg} border ${pal.border} ${pal.textPrimary} text-sm`}
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className={`flex items-center gap-2 text-xs ${pal.textSecondary} cursor-pointer`}>
                  <input
                    type="checkbox"
                    checked={loanAllowPdf}
                    onChange={(e) => setLoanAllowPdf(e.target.checked)}
                    className="rounded accent-[#524035]"
                  />
                  <span>Allow PDF export</span>
                </label>

                <button
                  type="submit"
                  data-testid="create-loan-submit-btn"
                  className={`px-5 py-2.5 min-h-[42px] rounded-[12px] ${pal.primaryBtn} text-xs font-semibold flex items-center gap-1.5 cursor-pointer`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Create Link</span>
                </button>
              </div>
            </form>

            {latestShareUrl && (
              <div className={`p-3 rounded-xl border ${pal.border} ${pal.panelBg} space-y-1.5`}>
                <div className="text-[11px] font-semibold flex items-center justify-between">
                  <span>Share Link</span>
                  <span className="text-emerald-700 dark:text-emerald-300 font-mono">
                    Ready
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    data-testid="portable-share-url-input"
                    value={latestShareUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className={`flex-1 px-2.5 py-1.5 rounded-lg ${pal.inputBg} border ${pal.border} text-xs font-mono`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(latestShareUrl).catch(() => {});
                    }}
                    className={`px-3 py-1.5 rounded-lg ${pal.primaryBtn} text-xs font-semibold cursor-pointer`}
                  >
                    Copy
                  </button>
                </div>
              </div>
            )}

            <div className={`pt-4 border-t ${pal.borderSubtle} space-y-2.5`}>
              <div className="text-xs font-mono uppercase tracking-wider font-semibold">
                Shared Links ({notebookLoans.length})
              </div>

              {notebookLoans.length === 0 ? (
                <div className={`p-4 rounded-[12px] ${pal.panelBg} border ${pal.borderSubtle} text-xs ${pal.textSecondary} text-center`}>
                  No active links
                </div>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {notebookLoans.map((loan) => {
                    const active = isLoanActive(loan, nowTick);
                    return (
                      <div
                        key={loan.id}
                        className={`p-3 rounded-[12px] border ${pal.border} ${pal.cardBg} flex flex-wrap items-center justify-between gap-2`}
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold">{loan.recipientName}</span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-mono uppercase ${
                                active
                                  ? 'bg-emerald-800/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-[#9C3D35]/15 text-[#9C3D35]'
                              }`}
                            >
                              {loan.revoked
                                ? 'Revoked'
                                : formatLoanRemainingTime(loan.expiresAt, nowTick)}
                            </span>
                          </div>
                          {loan.note && (
                            <div className={`text-xs ${pal.textSecondary}`}>{loan.note}</div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          {active && (
                            <button
                              type="button"
                              data-testid={`copy-loan-link-${loan.id}`}
                              onClick={() => handleCopyLoanLink(loan)}
                              className={`px-2.5 py-1.5 rounded-[8px] text-xs font-medium flex items-center gap-1 ${pal.secondaryBtn} cursor-pointer`}
                            >
                              <Copy className="w-3 h-3" />
                              <span>{copiedLoanId === loan.id ? 'Copied' : 'Copy'}</span>
                            </button>
                          )}

                          {active && onSelectActiveLoan && (
                            <button
                              type="button"
                              data-testid={`preview-loan-${loan.id}`}
                              onClick={() => {
                                setShowShareModal(false);
                                onSelectActiveLoan(loan);
                              }}
                              className={`px-2.5 py-1.5 rounded-[8px] text-xs font-medium flex items-center gap-1 ${pal.primaryBtn} cursor-pointer`}
                            >
                              <UserCheck className="w-3 h-3" />
                              <span>Preview</span>
                            </button>
                          )}

                          {active && onRevokeLoan && (
                            <button
                              type="button"
                              onClick={() => onRevokeLoan(loan.id)}
                              className="px-2.5 py-1.5 rounded-[8px] text-xs font-medium bg-[#9C3D35]/15 text-[#9C3D35] hover:bg-[#9C3D35]/25 cursor-pointer"
                            >
                              Revoke
                            </button>
                          )}

                          {onDeleteLoan && (
                            <button
                              type="button"
                              data-testid={`delete-loan-modal-${loan.id}`}
                              onClick={() => onDeleteLoan(loan.id)}
                              className="px-2.5 py-1.5 rounded-[8px] text-xs font-medium text-[#9C3D35] hover:bg-[#9C3D35]/15 flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Remove</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL F: Notebook Page Album (Visual Thumbnail Gallery) */}
      {showPageAlbumModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 no-print"
          onClick={() => {
            setConfirmDeleteAlbumPageId(null);
            setShowPageAlbumModal(false);
          }}
        >
          <div
            data-testid="page-album-modal"
            onClick={(e) => e.stopPropagation()}
            onCopy={isExternalProtectedRead ? (e) => e.preventDefault() : undefined}
            onCut={isExternalProtectedRead ? (e) => e.preventDefault() : undefined}
            onDragStart={isExternalProtectedRead ? (e) => e.preventDefault() : undefined}
            role="dialog"
            aria-modal="true"
            aria-label="Notebook Page Album"
            className={`w-full max-w-4xl rounded-[18px] p-4 sm:p-6 border ${pal.modalBg} ${pal.textPrimary} ${pal.border} max-h-[90dvh] flex flex-col ${
              isExternalProtectedRead ? 'select-none' : ''
            }`}
            style={{ boxShadow: 'var(--shadow-lifted)' }}
          >
            <div className={`flex items-center justify-between pb-3 mb-4 border-b ${pal.borderSubtle} shrink-0`}>
              <div className="flex items-center gap-2.5">
                <LayoutGrid className="w-5 h-5 opacity-80" />
                <h2
                  className="text-xl sm:text-2xl font-semibold"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Page Album
                </h2>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-mono border ${pal.borderSubtle} ${pal.textSecondary}`}>
                  {pages.length} {pages.length === 1 ? 'page' : 'pages'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {!effectiveReadMode && (
                  <button
                    type="button"
                    data-testid="album-add-page-btn"
                    onClick={() => {
                      const created = onAddPage();
                      setShowPageAlbumModal(false);
                      navigateToPageNumber(created.pageNumber, 'next', true);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${pal.primaryBtn} cursor-pointer`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Page</span>
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Close Page Album"
                  onClick={() => {
                    setConfirmDeleteAlbumPageId(null);
                    setShowPageAlbumModal(false);
                  }}
                  className={`p-1.5 rounded-lg ${pal.textSecondary} hover:opacity-80 cursor-pointer`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto pr-1">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                {pages.map((p) => {
                  const isCurrent = activePage?.id === p.id;
                  const isConfirmingDelete = confirmDeleteAlbumPageId === p.id;
                  const doc = getPageDocumentState(
                    p,
                    notebook.defaultFontFamily || 'Caveat',
                    penConfig.color || '#2C2623',
                  );
                  const plainSnippet = (stripHtmlToPlainText(doc.htmlContent || '') || doc.text || '').trim();
                  const firstPhoto = p.photos?.[0];
                  const sketchCount = (p.strokes?.length || 0) + (p.shapes?.length || 0);
                  const ruling = notebook.defaultPaperStyle || p.paperStyle || 'ruled';
                  const paperColor = notebook.defaultPageColor || p.pageColor || '#FAF6F0';

                  return (
                    <div
                      key={p.id}
                      data-testid={`album-page-card-${p.pageNumber}`}
                      className={`group relative rounded-[14px] border overflow-hidden flex flex-col transition-all ${
                        isCurrent
                          ? 'ring-2 ring-[#8A5A36] border-[#8A5A36] shadow-md'
                          : `${pal.border} hover:border-[#8A5A36]/60 hover:-translate-y-0.5 hover:shadow-md`
                      } ${pal.cardBg}`}
                    >
                      {/* Clickable Miniature Paper Sheet */}
                      <button
                        type="button"
                        data-testid={`album-open-page-${p.pageNumber}`}
                        onClick={() => {
                          setConfirmDeleteAlbumPageId(null);
                          setShowPageAlbumModal(false);
                          navigateToPageNumber(p.pageNumber);
                        }}
                        className="relative w-full aspect-[210/250] p-3 text-left overflow-hidden flex flex-col cursor-pointer"
                        style={{
                          backgroundColor: paperColor,
                          color: '#2C241E',
                          backgroundImage:
                            ruling === 'ruled'
                              ? 'linear-gradient(to bottom, transparent 15px, rgba(130, 110, 95, 0.22) 16px)'
                              : ruling === 'dotted'
                                ? 'radial-gradient(rgba(130, 110, 95, 0.3) 1px, transparent 1px)'
                                : undefined,
                          backgroundSize:
                            ruling === 'ruled'
                              ? '100% 16px'
                              : ruling === 'dotted'
                                ? '12px 12px'
                                : undefined,
                        }}
                      >
                        {/* Bookmark ribbon corner indicator */}
                        {p.bookmarkStyle && p.bookmarkStyle !== 'none' && (
                          <span
                            aria-label="Bookmarked page"
                            className="absolute top-0 left-3 w-3 h-5 shadow-xs z-10"
                            style={{
                              backgroundColor:
                                p.bookmarkColor || BOOKMARK_SWATCH_PALETTE[1].hex,
                              clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 72%, 0 100%)',
                            }}
                          />
                        )}

                        <div className="border-b border-[#524035]/20 pb-1 mb-1.5 pr-6">
                          <div
                            className="text-xs font-semibold truncate text-[#2C241E]"
                            style={{ fontFamily: `"${doc.fontFamily || 'Caveat'}", cursive, serif` }}
                          >
                            {p.title?.trim() || `Page ${p.pageNumber}`}
                          </div>
                          {p.entryDate && (
                            <div className="text-[9px] font-mono text-[#6B5D52]">
                              {p.entryDate}
                            </div>
                          )}
                        </div>

                        {firstPhoto?.dataUrl && (
                          <div className="mb-1.5 rounded-[4px] overflow-hidden border border-[#524035]/20 bg-white p-0.5 shadow-2xs max-h-[68px]">
                            <img
                              src={firstPhoto.dataUrl}
                              alt=""
                              className="w-full h-14 object-cover rounded-[2px]"
                            />
                          </div>
                        )}

                        <p
                          className="text-[11px] leading-[16px] text-[#3A2E27]/90 line-clamp-5 break-words flex-1"
                          style={{ fontFamily: `"${doc.fontFamily || 'Caveat'}", cursive, serif` }}
                        >
                          {plainSnippet || (firstPhoto ? '' : 'Blank page')}
                        </p>

                        {sketchCount > 0 && (
                          <span className="mt-1 inline-flex items-center gap-1 self-start px-1.5 py-0.5 rounded bg-[#524035]/10 text-[9px] font-mono text-[#524035]">
                            {sketchCount} sketch{sketchCount === 1 ? '' : 'es'}
                          </span>
                        )}
                      </button>

                      {/* Trash Action Button on Card (when >1 page & editable) */}
                      {!effectiveReadMode && pages.length > 1 && !isConfirmingDelete && (
                        <button
                          type="button"
                          data-testid={`album-delete-page-${p.pageNumber}`}
                          aria-label={`Delete Page ${p.pageNumber}`}
                          title={`Delete Page ${p.pageNumber}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteAlbumPageId(p.id);
                          }}
                          className="absolute top-2 right-2 z-20 w-7 h-7 rounded-full bg-[#FAF6F0]/95 text-[#9C3D35] border border-[#9C3D35]/30 shadow-xs flex items-center justify-center opacity-85 sm:opacity-65 sm:group-hover:opacity-100 focus:opacity-100 hover:bg-[#9C3D35] hover:text-white transition-all cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {/* Inline Quick Confirmation Strip inside Card */}
                      {isConfirmingDelete && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          data-testid={`album-confirm-delete-bar-${p.pageNumber}`}
                          className="absolute inset-0 z-30 bg-[#2C241E]/92 text-[#FAF6F0] p-3 flex flex-col items-center justify-center gap-2.5 text-center"
                        >
                          <p className="text-xs font-semibold">
                            Delete Page {p.pageNumber}?
                          </p>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              data-testid={`album-confirm-delete-btn-${p.pageNumber}`}
                              onClick={() => {
                                const delId = p.id;
                                const nextPageTarget = Math.min(
                                  Math.max(1, currentPageNum > p.pageNumber ? currentPageNum - 1 : currentPageNum),
                                  Math.max(1, pages.length - 1),
                                );
                                onDeletePage(delId);
                                setCurrentPageNum(nextPageTarget);
                                setActiveSidePageNum(nextPageTarget);
                                setConfirmDeleteAlbumPageId(null);
                              }}
                              className="px-3 py-1.5 rounded-lg bg-[#9C3D35] hover:bg-[#B2473E] text-white text-xs font-semibold cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAlbumPageId(null)}
                              className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-[#FAF6F0] text-xs font-medium cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Card Footer */}
                      <div
                        className={`px-3 py-2 border-t ${pal.borderSubtle} flex items-center justify-between text-[11px]`}
                      >
                        <span className="font-mono font-semibold">
                          Page {p.pageNumber}
                          {isCurrent && (
                            <span className="ml-1.5 text-[10px] font-sans text-[#8A5A36]">
                              (Open)
                            </span>
                          )}
                        </span>
                        <span className={pal.textSecondary}>
                          {p.wordCount || 0}w
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
