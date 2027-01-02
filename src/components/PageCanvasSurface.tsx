import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Bookmark,
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Frame,
  Highlighter,
  Italic,
  Minus,
  Palette,
  Plus,
  RotateCw,
  Shapes,
  Sparkles,
  Sticker,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  X,
} from 'lucide-react';
import type {
  ActiveToolMode,
  BindingStyle,
  NotebookPage,
  PenConfig,
  PenStroke,
  PlacedPhoto,
  PlacedShape,
  ShapeKind,
  StrokePoint,
} from '../types/journal';
import {
  BOOKMARK_SWATCH_PALETTE,
  buildPageWithDocumentState,
  calculatePageWordCount,
  clampPhotoTransform,
  clampShapeTransform,
  computeFloat32Rms,
  computeTimeDomainRms,
  computeVoiceWaveformBars,
  downsampleFloat32ToInt16Pcm,
  formatHandwrittenDate,
  formatLiveVoiceDraft,
  getLocalDateIso,
  getPageDocumentState,
  int16PcmToBase64,
  mergeSpeechTranscriptSegments,
  PAGE_HIGHLIGHT_SWATCHES,
  plainTextToHtml,
  polishSpokenTranscript,
  sanitizeVoiceTranscriptResult,
  stripHtmlToPlainText,
} from '../utils/journalLogic';
import { sanitizeRichTextHtml } from '../utils/htmlSanitizer';
import { playEraserSound, playPenScratchSound } from '../utils/soundEffects';
import { INK_PALETTE, type SelectionFormatCommand } from './PenBoxTray';
import {
  ACTIVE_VOICE_ENGINE,
  startTinyAsrSession,
  type TinyAsrSessionHandle,
  type VoiceEngineMode,
} from '../services/tinyAsrEngine';

export interface VoiceStartOptions {
  engine?: VoiceEngineMode;
  languageId?: string;
}

export interface PageCanvasVoiceHandle {
  start: (options?: VoiceStartOptions) => Promise<void>;
  stopAndWrite: () => Promise<void>;
  cancel: () => void;
  subscribeLevels: (listener: (bars: number[], energy: number) => void) => () => void;
}

export interface PageVoiceStatus {
  isListening: boolean;
  isPolishing: boolean;
  hasLiveTranscript: boolean;
  seconds: number;
  error: string | null;
  statusMessage?: string | null;
}

interface PageCanvasSurfaceProps {
  page: NotebookPage;
  notebookTitle?: string;
  bindingStyle: BindingStyle;
  isDailyJournal: boolean;
  isReadMode: boolean;
  isPublicReadOnly?: boolean;
  toolMode: ActiveToolMode;
  penConfig: PenConfig;
  soundEnabled: boolean;
  soundVolume: number;
  onUpdatePage: (updated: NotebookPage, pushUndo?: boolean) => void;
  onSelectToolMode: (mode: ActiveToolMode) => void;
  onToggleBookmark?: () => void;
  onSaveBookmark?: (patch: { bookmarked: boolean; title: string; color: string }) => void;
  onRegisterSelectionFormatHandler?: (
    handler: (cmd: SelectionFormatCommand) => boolean,
  ) => void;
  voiceControllerRef?: React.MutableRefObject<PageCanvasVoiceHandle | null>;
  onVoiceStateChange?: (status: PageVoiceStatus) => void;
  voiceEngineMode?: VoiceEngineMode;
  voiceLanguageId?: string;
}

const LOGICAL_WIDTH = 1000;
const LOGICAL_HEIGHT = 1350;

const FONT_OPTIONS = [
  { name: 'Caveat', label: 'Caveat' },
  { name: 'Kalam', label: 'Kalam' },
  { name: 'Patrick Hand', label: 'Patrick' },
  { name: 'Dancing Script', label: 'Dancing' },
  { name: 'Indie Flower', label: 'Indie' },
  { name: 'Cormorant Garamond', label: 'Cormorant' },
];

const SIZE_OPTIONS = [
  { size: 16, label: '16px' },
  { size: 20, label: '20px' },
  { size: 24, label: '24px' },
  { size: 29, label: '29px' },
  { size: 36, label: '36px' },
  { size: 44, label: '44px' },
];

const SHORT_MONTHS = [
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

export function renderShapeSvgElement(shape: PlacedShape) {
  const sw = shape.strokeWidth || 2.5;
  const dash = shape.dashed ? '6 5' : undefined;
  const stroke = shape.color || '#2C2623';
  const fill = shape.fillColor && shape.fillColor !== 'transparent' ? shape.fillColor : 'none';

  switch (shape.kind) {
    case 'rectangle':
      return (
        <rect
          x="6"
          y="6"
          width="88"
          height="88"
          rx="4"
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
          fill={fill}
          vectorEffect="non-scaling-stroke"
        />
      );
    case 'circle':
      return (
        <ellipse
          cx="50"
          cy="50"
          rx="44"
          ry="44"
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
          fill={fill}
          vectorEffect="non-scaling-stroke"
        />
      );
    case 'diamond':
      return (
        <polygon
          points="50,5 95,50 50,95 5,50"
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
          fill={fill}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      );
    case 'star':
      return (
        <polygon
          points="50,5 63,36 96,38 70,59 79,92 50,73 21,92 30,59 4,38 37,36"
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
          fill={fill}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      );
    case 'line':
      return (
        <line
          x1="6"
          y1="50"
          x2="94"
          y2="50"
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      );
    case 'arrow':
      return (
        <g
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <line x1="6" y1="50" x2="90" y2="50" vectorEffect="non-scaling-stroke" />
          <polyline points="72,28 92,50 72,72" vectorEffect="non-scaling-stroke" />
        </g>
      );
  }
}

export const PageCanvasSurface: React.FC<PageCanvasSurfaceProps> = ({
  page,
  notebookTitle = 'Daybook',
  bindingStyle,
  isDailyJournal,
  isReadMode,
  isPublicReadOnly = false,
  toolMode,
  penConfig,
  soundEnabled,
  soundVolume,
  onUpdatePage,
  onSelectToolMode,
  onToggleBookmark,
  onSaveBookmark,
  onRegisterSelectionFormatHandler,
  voiceControllerRef,
  onVoiceStateChange,
  voiceEngineMode,
  voiceLanguageId,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const richEditorRef = useRef<HTMLDivElement | null>(null);
  const titleTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const customSelectionColorInputRef = useRef<HTMLInputElement | null>(null);

  const isDrawingRef = useRef(false);
  const currentStrokeRef = useRef<PenStroke | null>(null);
  const lastSoundTimeRef = useRef(0);
  const savedRangeRef = useRef<Range | null>(null);
  const lastLoadedPageIdRef = useRef<string>('');

  const [hasActiveSelection, setHasActiveSelection] = useState(false);
  const [toolbarCoords, setToolbarCoords] = useState<{
    top: number;
    left: number;
    placeBelow: boolean;
  } | null>(null);
  const [openDropdown, setOpenDropdown] = useState<'font' | 'size' | 'color' | 'highlight' | null>(null);
  const [activeHighlightColor, setActiveHighlightColor] = useState<string>(
    PAGE_HIGHLIGHT_SWATCHES[0].color,
  );
  const [selectionFontLabel, setSelectionFontLabel] = useState<string>('Font');
  const [selectionSizePx, setSelectionSizePx] = useState<number>(24);
  const [selectionColorHex, setSelectionColorHex] = useState<string>('#2C2623');
  const [isBookmarkPopoverOpen, setIsBookmarkPopoverOpen] = useState(false);
  const [bookmarkTitleDraft, setBookmarkTitleDraft] = useState<string>(
    page.bookmarkTitle || '',
  );

  // Live Voice Recognition & Whisper Flow State
  const [isTranscribingOpen, setIsTranscribingOpen] = useState(false);
  const [isPolishingVoice, setIsPolishingVoice] = useState(false);
  const [hasLiveTranscript, setHasLiveTranscript] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceStatusMessage, setVoiceStatusMessage] = useState<string | null>(null);
  const tinyAsrSessionRef = useRef<TinyAsrSessionHandle | null>(null);
  const tinyAsrCancelRequestedRef = useRef<boolean>(false);
  const activeSessionEngineRef = useRef<VoiceEngineMode>(ACTIVE_VOICE_ENGINE);
  const spokenDraftRef = useRef<string>('');
  const voiceFinalTextRef = useRef<string>('');
  const voiceInterimTextRef = useRef<string>('');
  const voiceActiveIntentRef = useRef<boolean>(false);
  const voiceStoppingRef = useRef<boolean>(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<{ stop?: () => void; onend?: (() => void) | null } | null>(null);
  const timerIntervalRef = useRef<number | null>(null);
  const liveVoiceAnchorRef = useRef<HTMLSpanElement | null>(null);
  const liveVoiceFinalNodeRef = useRef<Text | null>(null);
  const liveVoiceInterimSpanRef = useRef<HTMLSpanElement | null>(null);
  const liveVoiceSpacerNodesRef = useRef<Node[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioAnalyserRef = useRef<AnalyserNode | null>(null);
  const audioLevelRafRef = useRef<number | null>(null);
  const smoothedBarsRef = useRef<number[]>([0.24, 0.44, 0.68, 0.94, 0.68, 0.44, 0.24]);
  const voiceLevelListenersRef = useRef<Set<(bars: number[], energy: number) => void>>(new Set());
  const noiseFloorRef = useRef<number>(0.012);
  const speechFramesRef = useRef<number>(0);
  const peakRmsRef = useRef<number>(0);
  const voiceStartTimeRef = useRef<number>(0);
  const hasAnalyserActiveRef = useRef<boolean>(false);
  const speechRestartFailuresRef = useRef<number>(0);
  const lastSpeechRecResultAtRef = useRef<number>(0);
  const liveChunkIntervalRef = useRef<number | null>(null);
  const liveChunkInFlightRef = useRef<boolean>(false);
  const liveChunkAbortRef = useRef<AbortController | null>(null);
  const speechFramesAtLastLiveChunkRef = useRef<number>(0);
  const liveServerTranscriptRef = useRef<string>('');
  const liveWsRef = useRef<WebSocket | null>(null);
  const liveWsReadyRef = useRef<boolean>(false);
  const liveWsConnectingRef = useRef<boolean>(false);
  const liveWsFailedRef = useRef<boolean>(false);
  const pcmPreRollRef = useRef<string[]>([]);
  const liveWsHasSpeechRef = useRef<boolean>(false);
  const liveWsFinalTextRef = useRef<string>('');
  const liveWsInterimTextRef = useRef<string>('');
  const pcmProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const pcmSinkGainRef = useRef<GainNode | null>(null);
  const pcmAudioCtxRef = useRef<AudioContext | null>(null);
  const lastVoiceEnergyAtRef = useRef<number>(0);

  // Custom Interactive Date Popover State
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState<number>(() => {
    const parts = (page.entryDate || '').split('-');
    const y = parseInt(parts[0], 10);
    return Number.isFinite(y) ? y : new Date().getFullYear();
  });
  const [pickerMonth, setPickerMonth] = useState<number>(() => {
    const parts = (page.entryDate || '').split('-');
    const m = parseInt(parts[1], 10);
    return Number.isFinite(m) && m >= 1 && m <= 12 ? m - 1 : new Date().getMonth();
  });

  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null);
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [draftShape, setDraftShape] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    kind: ShapeKind;
  } | null>(null);

  const [dragState, setDragState] = useState<{
    kind: 'photo-move' | 'photo-resize' | 'photo-rotate' | 'shape-move' | 'shape-resize';
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    origRot: number;
  } | null>(null);

  const docState = getPageDocumentState(page, penConfig.fontFamily, penConfig.color);
  const shapes = page.shapes || [];
  const effectiveReadOnly = isReadMode || isPublicReadOnly;

  useEffect(() => {
    const editor = richEditorRef.current;
    if (!editor) return;
    const targetHtml = sanitizeRichTextHtml(docState.htmlContent || plainTextToHtml(docState.text));
    if (lastLoadedPageIdRef.current !== page.id) {
      editor.innerHTML = targetHtml;
      lastLoadedPageIdRef.current = page.id;
      setHasActiveSelection(false);
      setOpenDropdown(null);
      setIsDatePickerOpen(false);
      setIsBookmarkPopoverOpen(false);
    } else if (
      document.activeElement !== editor &&
      !liveVoiceAnchorRef.current &&
      editor.innerHTML !== targetHtml
    ) {
      editor.innerHTML = targetHtml;
    }
  }, [page.id, docState.htmlContent, docState.text]);

  // Auto-size multiline page title so long titles wrap cleanly instead of clipping
  useLayoutEffect(() => {
    const el = titleTextareaRef.current;
    if (!el) return;
    const resizeTitle = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    resizeTitle();
    window.addEventListener('resize', resizeTitle);
    return () => window.removeEventListener('resize', resizeTitle);
  }, [page.title, page.id, docState.fontFamily]);

  useEffect(() => {
    if (!isBookmarkPopoverOpen) {
      setBookmarkTitleDraft(page.bookmarkTitle || '');
    }
  }, [page.id, page.bookmarkTitle, isBookmarkPopoverOpen]);

  const updateToolbarPositionFromRange = useCallback((range: Range) => {
    const container = containerRef.current;
    if (!container) return;
    const containerRect = container.getBoundingClientRect();
    if (containerRect.width <= 0 || containerRect.height <= 0) return;

    const rects = range.getClientRects();
    const rawRect = rects.length > 0 ? rects[0] : range.getBoundingClientRect();
    if (!rawRect || (rawRect.width === 0 && rawRect.height === 0)) return;

    const relTop = rawRect.top - containerRect.top;
    const relBottom = rawRect.bottom - containerRect.top;
    const relCenterX = rawRect.left - containerRect.left + rawRect.width / 2;

    // Place toolbar cleanly above selection when room allows (>=54px from page top), else flip below
    const placeBelow = relTop < 54;
    const top = placeBelow
      ? Math.min(containerRect.height - 56, relBottom + 10)
      : Math.max(8, relTop - 46);

    const measuredWidth =
      toolbarRef.current && toolbarRef.current.offsetWidth > 0
        ? toolbarRef.current.offsetWidth
        : Math.min(500, containerRect.width - 20);
    const halfSafeMargin = Math.min(
      Math.max(110, measuredWidth / 2 + 10),
      containerRect.width / 2,
    );
    const left = Math.max(
      halfSafeMargin,
      Math.min(containerRect.width - halfSafeMargin, relCenterX),
    );
    setToolbarCoords({ top: Math.round(top), left: Math.round(left), placeBelow });
  }, []);

  useLayoutEffect(() => {
    if (!hasActiveSelection || !toolbarRef.current || !containerRef.current) return;
    const cw = containerRef.current.clientWidth;
    const tw = toolbarRef.current.offsetWidth;
    if (cw <= 0 || tw <= 0) return;
    const halfMargin = Math.min(tw / 2 + 10, cw / 2);
    setToolbarCoords((prev) => {
      if (!prev) return prev;
      const clampedLeft = Math.round(Math.max(halfMargin, Math.min(cw - halfMargin, prev.left)));
      if (clampedLeft === prev.left) return prev;
      return { ...prev, left: clampedLeft };
    });
  }, [hasActiveSelection, selectionSizePx, selectionFontLabel]);

  const captureCurrentSelection = useCallback(() => {
    const editor = richEditorRef.current;
    const sel = window.getSelection();
    if (!editor || !sel || sel.rangeCount === 0) {
      return;
    }
    const range = sel.getRangeAt(0);
    if (editor.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
      const isNonEmpty = !range.collapsed && range.toString().trim().length > 0;
      setHasActiveSelection(isNonEmpty);
      if (!isNonEmpty) {
        setOpenDropdown(null);
        setToolbarCoords(null);
      } else {
        updateToolbarPositionFromRange(range);
        const anchorNode = sel.anchorNode;
        const el =
          anchorNode?.nodeType === Node.ELEMENT_NODE
            ? (anchorNode as HTMLElement)
            : anchorNode?.parentElement;
        if (el && editor.contains(el)) {
          const computed = window.getComputedStyle(el);
          const rawFont = computed.fontFamily.replace(/['"]/g, '').split(',')[0].trim();
          const matchedFont = FONT_OPTIONS.find(
            (f) => f.name.toLowerCase() === rawFont.toLowerCase(),
          );
          setSelectionFontLabel(matchedFont ? matchedFont.label : rawFont || 'Font');
          const parsedPx = Math.round(parseFloat(computed.fontSize) || docState.fontSize || 24);
          setSelectionSizePx(parsedPx);
        }
      }
    }
  }, [docState.fontSize, updateToolbarPositionFromRange]);

  useEffect(() => {
    const handleSelectionChange = () => {
      const editor = richEditorRef.current;
      if (!editor || effectiveReadOnly) return;
      const activeEl = document.activeElement;
      if (activeEl && toolbarRef.current?.contains(activeEl)) {
        return;
      }
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) {
        if (!openDropdown) {
          setHasActiveSelection(false);
          setToolbarCoords(null);
        }
        return;
      }
      const range = sel.getRangeAt(0);
      if (editor.contains(range.commonAncestorContainer)) {
        captureCurrentSelection();
      } else if (!openDropdown && !toolbarRef.current?.contains(document.activeElement)) {
        setHasActiveSelection(false);
        setToolbarCoords(null);
      }
    };
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => document.removeEventListener('selectionchange', handleSelectionChange);
  }, [captureCurrentSelection, effectiveReadOnly, openDropdown]);

  const commitRichEditorChange = useCallback(
    (pushUndo = false) => {
      const editor = richEditorRef.current;
      if (!editor) return;
      if (liveVoiceAnchorRef.current && editor.contains(liveVoiceAnchorRef.current)) {
        return;
      }
      const htmlContent = sanitizeRichTextHtml(editor.innerHTML);
      const plainText = stripHtmlToPlainText(htmlContent);
      const updated = buildPageWithDocumentState(
        page,
        {
          text: plainText,
          htmlContent,
        },
        penConfig.fontFamily,
        penConfig.color,
      );
      onUpdatePage(updated, pushUndo);
    },
    [page, penConfig.fontFamily, penConfig.color, onUpdatePage],
  );

  const handleEditorPaste = useCallback(
    (e: React.ClipboardEvent<HTMLDivElement>) => {
      if (effectiveReadOnly) {
        e.preventDefault();
        return;
      }
      const html = e.clipboardData?.getData('text/html');
      const text = e.clipboardData?.getData('text/plain') || '';
      e.preventDefault();
      if (html) {
        const safeHtml = sanitizeRichTextHtml(html);
        document.execCommand('insertHTML', false, safeHtml);
      } else if (text) {
        document.execCommand('insertText', false, text);
      }
      commitRichEditorChange(true);
    },
    [effectiveReadOnly, commitRichEditorChange],
  );

  const commitRichEditorChangeRef = useRef(commitRichEditorChange);
  commitRichEditorChangeRef.current = commitRichEditorChange;
  const effectiveReadOnlyRef = useRef(effectiveReadOnly);
  effectiveReadOnlyRef.current = effectiveReadOnly;

  useEffect(() => {
    const editor = richEditorRef.current;
    if (!editor) return;
    const handleNativeCheckboxChange = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement) || !target.classList.contains('daybook-checkbox')) {
        return;
      }
      if (effectiveReadOnlyRef.current) {
        target.checked = target.hasAttribute('checked');
        return;
      }
      const row = target.closest('.daybook-check-item') as HTMLElement | null;
      const nextChecked = target.checked;
      if (nextChecked) {
        target.setAttribute('checked', 'checked');
      } else {
        target.removeAttribute('checked');
      }
      if (row) {
        row.setAttribute('data-checked', nextChecked ? 'true' : 'false');
      }
      commitRichEditorChangeRef.current(true);
    };
    editor.addEventListener('change', handleNativeCheckboxChange);
    return () => {
      editor.removeEventListener('change', handleNativeCheckboxChange);
    };
  }, []);

  const applyInlineStyleToSelection = useCallback(
    (stylePatch: {
      fontFamily?: string;
      fontSize?: string;
      color?: string;
      highlightColor?: string;
    }): boolean => {
      const editor = richEditorRef.current;
      if (!editor) return false;

      const sel = window.getSelection();
      let range: Range | null = null;

      if (
        sel &&
        sel.rangeCount > 0 &&
        !sel.getRangeAt(0).collapsed &&
        editor.contains(sel.getRangeAt(0).commonAncestorContainer)
      ) {
        range = sel.getRangeAt(0);
      } else if (
        savedRangeRef.current &&
        !savedRangeRef.current.collapsed &&
        editor.contains(savedRangeRef.current.commonAncestorContainer)
      ) {
        range = savedRangeRef.current.cloneRange();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
      }

      if (!range || range.collapsed) {
        return false;
      }

      editor.focus();

      try {
        const common = range.commonAncestorContainer;
        const parentSpan =
          common.nodeType === Node.ELEMENT_NODE && (common as HTMLElement).tagName === 'SPAN'
            ? (common as HTMLSpanElement)
            : common.parentElement?.tagName === 'SPAN'
              ? (common.parentElement as HTMLSpanElement)
              : null;

        if (
          parentSpan &&
          editor.contains(parentSpan) &&
          parentSpan.textContent === range.toString()
        ) {
          if (stylePatch.fontFamily) {
            parentSpan.style.fontFamily = `"${stylePatch.fontFamily}", cursive, serif`;
          }
          if (stylePatch.fontSize) {
            parentSpan.style.fontSize = stylePatch.fontSize;
            parentSpan.style.lineHeight = '36px';
          }
          if (stylePatch.color) {
            parentSpan.style.color = stylePatch.color;
          }
          if (stylePatch.highlightColor !== undefined) {
            const currentBg = parentSpan.style.backgroundColor;
            if (stylePatch.highlightColor === 'transparent') {
              parentSpan.style.backgroundColor = '';
              parentSpan.style.borderRadius = '';
              parentSpan.style.padding = '';
            } else if (currentBg && currentBg === stylePatch.highlightColor) {
              parentSpan.style.backgroundColor = '';
              parentSpan.style.borderRadius = '';
              parentSpan.style.padding = '';
            } else {
              parentSpan.style.backgroundColor = stylePatch.highlightColor;
              parentSpan.style.borderRadius = '3px';
              parentSpan.style.padding = '0 2px';
            }
          }
          parentSpan.querySelectorAll('span').forEach((child) => {
            if (stylePatch.fontFamily) child.style.fontFamily = '';
            if (stylePatch.fontSize) {
              child.style.fontSize = '';
              child.style.lineHeight = '';
            }
            if (stylePatch.color) child.style.color = '';
            if (stylePatch.highlightColor !== undefined) {
              child.style.backgroundColor = '';
            }
          });

          const nextRange = document.createRange();
          nextRange.selectNodeContents(parentSpan);
          if (sel) {
            sel.removeAllRanges();
            sel.addRange(nextRange);
          }
          savedRangeRef.current = nextRange.cloneRange();
          updateToolbarPositionFromRange(nextRange);
          setHasActiveSelection(true);
          commitRichEditorChange(true);
          return true;
        }

        const span = document.createElement('span');
        span.style.lineHeight = '36px';
        if (stylePatch.fontFamily) {
          span.style.fontFamily = `"${stylePatch.fontFamily}", cursive, serif`;
        }
        if (stylePatch.fontSize) {
          span.style.fontSize = stylePatch.fontSize;
        }
        if (stylePatch.color) {
          span.style.color = stylePatch.color;
        }
        if (stylePatch.highlightColor && stylePatch.highlightColor !== 'transparent') {
          span.style.backgroundColor = stylePatch.highlightColor;
          span.style.borderRadius = '3px';
          span.style.padding = '0 2px';
        }

        const contents = range.extractContents();
        const nestedElements = contents.querySelectorAll<HTMLElement>('span, font');
        nestedElements.forEach((child) => {
          if (stylePatch.fontFamily) {
            child.style.fontFamily = '';
            child.removeAttribute('face');
          }
          if (stylePatch.fontSize) {
            child.style.fontSize = '';
            child.style.lineHeight = '';
            child.removeAttribute('size');
          }
          if (stylePatch.color) {
            child.style.color = '';
            child.removeAttribute('color');
          }
          if (stylePatch.highlightColor !== undefined) {
            child.style.backgroundColor = '';
          }
        });

        span.appendChild(contents);
        range.insertNode(span);

        const nextRange = document.createRange();
        nextRange.selectNodeContents(span);
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(nextRange);
        }
        savedRangeRef.current = nextRange.cloneRange();
        updateToolbarPositionFromRange(nextRange);
        setHasActiveSelection(true);
        commitRichEditorChange(true);
        return true;
      } catch {
        return false;
      }
    },
    [commitRichEditorChange, updateToolbarPositionFromRange],
  );

  const insertChecklistRow = useCallback(
    (initialText = '') => {
      const editor = richEditorRef.current;
      if (!editor || effectiveReadOnly) return;

      const buildRowEl = (textVal: string) => {
        const row = document.createElement('div');
        row.className = 'daybook-check-item';
        row.setAttribute('data-checked', 'false');

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'daybook-checkbox';
        checkbox.setAttribute('contenteditable', 'false');
        checkbox.setAttribute('aria-label', 'Checklist item');

        const textSpan = document.createElement('span');
        textSpan.className = 'daybook-check-text';
        textSpan.textContent = textVal || '\u200B';

        row.appendChild(checkbox);
        row.appendChild(textSpan);
        return { row, textSpan };
      };

      editor.focus();
      const sel = window.getSelection();
      let range: Range | null = null;
      if (
        sel &&
        sel.rangeCount > 0 &&
        editor.contains(sel.getRangeAt(0).commonAncestorContainer)
      ) {
        range = sel.getRangeAt(0);
      } else if (
        savedRangeRef.current &&
        editor.contains(savedRangeRef.current.commonAncestorContainer)
      ) {
        range = savedRangeRef.current.cloneRange();
      }

      const selectedText = initialText || (range && !range.collapsed ? range.toString().trim() : '');
      const { row, textSpan } = buildRowEl(selectedText);

      if (range) {
        if (!range.collapsed) {
          range.deleteContents();
        }
        const existingRow = (
          range.startContainer.nodeType === Node.ELEMENT_NODE
            ? (range.startContainer as HTMLElement)
            : range.startContainer.parentElement
        )?.closest('.daybook-check-item');
        if (existingRow && existingRow.parentElement) {
          existingRow.parentElement.insertBefore(row, existingRow.nextSibling);
        } else {
          range.insertNode(row);
        }
      } else {
        editor.appendChild(row);
      }

      const nextRange = document.createRange();
      if (textSpan.firstChild) {
        const len = textSpan.firstChild.textContent?.length || 0;
        nextRange.setStart(textSpan.firstChild, textSpan.textContent === '\u200B' ? 1 : len);
      } else {
        nextRange.selectNodeContents(textSpan);
      }
      nextRange.collapse(true);
      savedRangeRef.current = nextRange.cloneRange();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(nextRange);
      }
      setHasActiveSelection(false);
      commitRichEditorChange(true);
    },
    [commitRichEditorChange, effectiveReadOnly],
  );

  // Execute per-selection formatting command (returns true ONLY when applied to an active selection)
  const handleSelectionFormatCommand = useCallback(
    (cmd: SelectionFormatCommand): boolean => {
      const editor = richEditorRef.current;
      if (!editor || isReadMode) return false;

      if (cmd.insertChecklist) {
        insertChecklistRow();
        return true;
      }

      const sel = window.getSelection();
      if (
        savedRangeRef.current &&
        !savedRangeRef.current.collapsed &&
        editor.contains(savedRangeRef.current.commonAncestorContainer) &&
        sel
      ) {
        sel.removeAllRanges();
        sel.addRange(savedRangeRef.current.cloneRange());
      }

      const activeRange =
        sel && sel.rangeCount > 0 && editor.contains(sel.getRangeAt(0).commonAncestorContainer)
          ? sel.getRangeAt(0)
          : null;

      if (cmd.align) {
        if (activeRange && !activeRange.collapsed) {
          editor.focus();
          const execCmd =
            cmd.align === 'center'
              ? 'justifyCenter'
              : cmd.align === 'right'
                ? 'justifyRight'
                : 'justifyLeft';
          document.execCommand(execCmd, false);
          commitRichEditorChange(true);
          return true;
        }
        return false;
      }

      if (cmd.bold !== undefined) {
        editor.focus();
        document.execCommand('bold', false);
        captureCurrentSelection();
        commitRichEditorChange(true);
        return true;
      }

      if (cmd.italic !== undefined) {
        editor.focus();
        document.execCommand('italic', false);
        captureCurrentSelection();
        commitRichEditorChange(true);
        return true;
      }

      if (cmd.underline !== undefined) {
        editor.focus();
        document.execCommand('underline', false);
        captureCurrentSelection();
        commitRichEditorChange(true);
        return true;
      }

      if (cmd.strikethrough !== undefined) {
        editor.focus();
        document.execCommand('strikeThrough', false);
        captureCurrentSelection();
        commitRichEditorChange(true);
        return true;
      }

      if (activeRange && !activeRange.collapsed) {
        if (cmd.fontFamily) {
          const matched = FONT_OPTIONS.find((f) => f.name === cmd.fontFamily);
          setSelectionFontLabel(matched ? matched.label : cmd.fontFamily);
          return applyInlineStyleToSelection({ fontFamily: cmd.fontFamily });
        }
        if (cmd.color) {
          setSelectionColorHex(cmd.color);
          return applyInlineStyleToSelection({ color: cmd.color });
        }
        if (cmd.highlightColor !== undefined) {
          if (cmd.highlightColor !== 'transparent') {
            setActiveHighlightColor(cmd.highlightColor);
          }
          return applyInlineStyleToSelection({ highlightColor: cmd.highlightColor });
        }
        if (cmd.fontSize) {
          setSelectionSizePx(cmd.fontSize);
          return applyInlineStyleToSelection({ fontSize: `${cmd.fontSize}px` });
        }
      }

      return false;
    },
    [
      isReadMode,
      insertChecklistRow,
      applyInlineStyleToSelection,
      captureCurrentSelection,
      commitRichEditorChange,
    ],
  );

  useEffect(() => {
    if (onRegisterSelectionFormatHandler) {
      onRegisterSelectionFormatHandler(handleSelectionFormatCommand);
    }
  }, [onRegisterSelectionFormatHandler, handleSelectionFormatCommand]);

  const renderStrokesToCanvas = useCallback(
    (strokesList: PenStroke[], activeStroke: PenStroke | null = null) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      const all = activeStroke ? [...strokesList, activeStroke] : strokesList;

      for (const stroke of all) {
        if (!stroke.points || stroke.points.length === 0) continue;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = stroke.color;

        const isMarker = stroke.instrument === 'marker';
        const isPencil = stroke.instrument === 'pencil';
        ctx.globalAlpha = isMarker ? 0.34 : isPencil ? 0.72 : stroke.opacity;
        if (isMarker) {
          ctx.globalCompositeOperation = 'multiply';
        }

        if (stroke.points.length === 1) {
          const pt = stroke.points[0];
          ctx.fillStyle = stroke.color;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, stroke.size * 0.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          continue;
        }

        ctx.beginPath();
        ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
        for (let i = 1; i < stroke.points.length - 1; i++) {
          const curr = stroke.points[i];
          const next = stroke.points[i + 1];
          const midX = (curr.x + next.x) / 2;
          const midY = (curr.y + next.y) / 2;
          ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
        }
        const last = stroke.points[stroke.points.length - 1];
        ctx.lineTo(last.x, last.y);

        const widthMultiplier =
          stroke.instrument === 'marker'
            ? 3.0
            : stroke.instrument === 'finetip'
              ? 0.72
              : stroke.instrument === 'fountain'
                ? 1.15
                : 1.0;

        ctx.lineWidth = stroke.size * widthMultiplier;
        ctx.stroke();
        ctx.restore();
      }
    },
    [],
  );

  useEffect(() => {
    renderStrokesToCanvas(page.strokes || [], currentStrokeRef.current);
  }, [page.strokes, renderStrokesToCanvas]);

  const toLogicalCoords = (clientX: number, clientY: number): StrokePoint => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) {
      return { x: 0, y: 0, pressure: 0.5 };
    }
    const x = Math.max(0, Math.min(LOGICAL_WIDTH, ((clientX - rect.left) / rect.width) * LOGICAL_WIDTH));
    const y = Math.max(0, Math.min(LOGICAL_HEIGHT, ((clientY - rect.top) / rect.height) * LOGICAL_HEIGHT));
    return {
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      pressure: 0.5,
    };
  };

  const toPercentCoords = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) {
      return { xPct: 50, yPct: 50 };
    }
    const xPct = Math.max(2, Math.min(96, ((clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(2, Math.min(95, ((clientY - rect.top) / rect.height) * 100));
    return { xPct, yPct };
  };

  const eraseAtPoint = (pt: StrokePoint) => {
    const threshold = 24;
    const remaining = (page.strokes || []).filter((stroke) => {
      return !stroke.points.some((sp) => Math.hypot(sp.x - pt.x, sp.y - pt.y) < threshold);
    });
    if (remaining.length !== (page.strokes || []).length) {
      const now = performance.now();
      if (now - lastSoundTimeRef.current > 90) {
        playEraserSound(soundEnabled, soundVolume);
        lastSoundTimeRef.current = now;
      }
      onUpdatePage({ ...page, strokes: remaining }, true);
    }
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isReadMode) return;
    if ((e.target as HTMLElement).closest('[data-interactive-item="true"]')) {
      return;
    }

    setSelectedPhotoId(null);
    setSelectedShapeId(null);
    setOpenDropdown(null);
    setIsDatePickerOpen(false);
    setIsBookmarkPopoverOpen(false);

    if (toolMode === 'draw') {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      isDrawingRef.current = true;
      const pt = toLogicalCoords(e.clientX, e.clientY);
      const newStroke: PenStroke = {
        id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        instrument: penConfig.instrument,
        color: penConfig.color,
        size: penConfig.size,
        opacity: penConfig.instrument === 'marker' ? 0.35 : 0.95,
        points: [pt],
        layerOrder: (page.strokes?.length || 0) + 1,
        createdAt: Date.now(),
      };
      currentStrokeRef.current = newStroke;
      renderStrokesToCanvas(page.strokes || [], newStroke);
      playPenScratchSound(soundEnabled, soundVolume);
      lastSoundTimeRef.current = performance.now();
      return;
    }

    if (toolMode === 'eraser') {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      isDrawingRef.current = true;
      const pt = toLogicalCoords(e.clientX, e.clientY);
      eraseAtPoint(pt);
      return;
    }

    if (toolMode === 'shape') {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      const { xPct, yPct } = toPercentCoords(e.clientX, e.clientY);
      setDraftShape({
        startX: xPct,
        startY: yPct,
        curX: xPct + 1,
        curY: yPct + 1,
        kind: penConfig.activeShapeKind || 'rectangle',
      });
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isReadMode) return;

    if (dragState && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const dxPct = ((e.clientX - dragState.startX) / rect.width) * 100;
      const dyPct = ((e.clientY - dragState.startY) / rect.height) * 100;

      if (dragState.kind === 'photo-move') {
        const updatedPhotos = (page.photos || []).map((ph) =>
          ph.id === dragState.id
            ? clampPhotoTransform({
                ...ph,
                x: dragState.origX + dxPct,
                y: dragState.origY + dyPct,
              })
            : ph,
        );
        onUpdatePage({ ...page, photos: updatedPhotos }, false);
      } else if (dragState.kind === 'photo-resize') {
        const updatedPhotos = (page.photos || []).map((ph) =>
          ph.id === dragState.id
            ? clampPhotoTransform({
                ...ph,
                width: dragState.origW + dxPct,
              })
            : ph,
        );
        onUpdatePage({ ...page, photos: updatedPhotos }, false);
      } else if (dragState.kind === 'photo-rotate') {
        const updatedPhotos = (page.photos || []).map((ph) =>
          ph.id === dragState.id
            ? clampPhotoTransform({
                ...ph,
                rotation: dragState.origRot + dxPct * 2.2,
              })
            : ph,
        );
        onUpdatePage({ ...page, photos: updatedPhotos }, false);
      } else if (dragState.kind === 'shape-move') {
        const updatedShapes = shapes.map((sh) =>
          sh.id === dragState.id
            ? clampShapeTransform({
                ...sh,
                x: dragState.origX + dxPct,
                y: dragState.origY + dyPct,
              })
            : sh,
        );
        onUpdatePage({ ...page, shapes: updatedShapes }, false);
      } else if (dragState.kind === 'shape-resize') {
        const updatedShapes = shapes.map((sh) =>
          sh.id === dragState.id
            ? clampShapeTransform({
                ...sh,
                width: dragState.origW + dxPct,
                height: dragState.origH + dyPct,
              })
            : sh,
        );
        onUpdatePage({ ...page, shapes: updatedShapes }, false);
      }
      return;
    }

    if (draftShape) {
      const { xPct, yPct } = toPercentCoords(e.clientX, e.clientY);
      setDraftShape((prev) => (prev ? { ...prev, curX: xPct, curY: yPct } : null));
      return;
    }

    if (!isDrawingRef.current) return;

    if (toolMode === 'draw' && currentStrokeRef.current) {
      const pt = toLogicalCoords(e.clientX, e.clientY);
      const pts = currentStrokeRef.current.points;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 2.2) {
        pts.push(pt);
        renderStrokesToCanvas(page.strokes || [], currentStrokeRef.current);
        const now = performance.now();
        if (now - lastSoundTimeRef.current > 120) {
          playPenScratchSound(soundEnabled, soundVolume * 0.65);
          lastSoundTimeRef.current = now;
        }
      }
    } else if (toolMode === 'eraser') {
      const pt = toLogicalCoords(e.clientX, e.clientY);
      eraseAtPoint(pt);
    }
  };

  const handleCanvasPointerUp = () => {
    if (dragState) {
      setDragState(null);
      return;
    }

    if (draftShape) {
      const minX = Math.min(draftShape.startX, draftShape.curX);
      const minY = Math.min(draftShape.startY, draftShape.curY);
      const rawW = Math.abs(draftShape.curX - draftShape.startX);
      const rawH = Math.abs(draftShape.curY - draftShape.startY);

      const isLineOrArrow = draftShape.kind === 'line' || draftShape.kind === 'arrow';
      const width = rawW < 3 ? 24 : rawW;
      const height = rawH < 2 ? (isLineOrArrow ? 5 : 16) : rawH;

      const newShape = clampShapeTransform({
        id: `sh-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        kind: draftShape.kind,
        x: minX,
        y: minY,
        width,
        height,
        color: penConfig.color || '#2C2623',
        fillColor: penConfig.shapeFilled ? `${penConfig.color || '#2C2623'}1F` : 'transparent',
        strokeWidth: Math.max(2, Math.min(6, penConfig.size || 2.5)),
        dashed: Boolean(penConfig.shapeDashed),
        rotation: 0,
        layerOrder: shapes.length + 1,
        createdAt: Date.now(),
      });

      onUpdatePage({ ...page, shapes: [...shapes, newShape] }, true);
      setSelectedShapeId(newShape.id);
      setDraftShape(null);
      playPenScratchSound(soundEnabled, soundVolume * 0.7);
      return;
    }

    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;

    if (toolMode === 'draw' && currentStrokeRef.current) {
      const finished = currentStrokeRef.current;
      currentStrokeRef.current = null;
      const nextStrokes = [...(page.strokes || []), finished];
      onUpdatePage({ ...page, strokes: nextStrokes }, true);
    }
  };

  const handleTitleChange = (newTitle: string) => {
    if (isReadMode) return;
    const updated: NotebookPage = {
      ...page,
      title: newTitle,
    };
    updated.wordCount = calculatePageWordCount(updated);
    onUpdatePage(updated, false);
  };

  const handleDateChange = (newDate: string) => {
    if (isReadMode) return;
    onUpdatePage({ ...page, entryDate: newDate }, true);
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isReadMode) return;

    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      const sel = window.getSelection();
      const anchor = sel?.anchorNode;
      const el =
        anchor?.nodeType === Node.ELEMENT_NODE
          ? (anchor as HTMLElement)
          : anchor?.parentElement;
      const checkRow = el?.closest('.daybook-check-item') as HTMLElement | null;
      if (checkRow && richEditorRef.current?.contains(checkRow)) {
        e.preventDefault();
        const textSpan = checkRow.querySelector('.daybook-check-text') as HTMLElement | null;
        const cleanRowText = (textSpan?.textContent || '').replace(/\u200B/g, '').trim();
        if (!cleanRowText) {
          const blankLine = document.createElement('div');
          blankLine.appendChild(document.createElement('br'));
          checkRow.replaceWith(blankLine);
          const nextRange = document.createRange();
          nextRange.setStart(blankLine, 0);
          nextRange.collapse(true);
          sel?.removeAllRanges();
          sel?.addRange(nextRange);
          commitRichEditorChange(true);
        } else {
          insertChecklistRow('');
        }
        return;
      }
    }

    const isMod = e.ctrlKey || e.metaKey;
    if (!isMod) return;

    const key = e.key.toLowerCase();
    if (key === 'b') {
      e.preventDefault();
      document.execCommand('bold', false);
      captureCurrentSelection();
      commitRichEditorChange(true);
    } else if (key === 'i') {
      e.preventDefault();
      document.execCommand('italic', false);
      captureCurrentSelection();
      commitRichEditorChange(true);
    } else if (key === 'u') {
      e.preventDefault();
      document.execCommand('underline', false);
      captureCurrentSelection();
      commitRichEditorChange(true);
    }
  };

  const updateSelectedPhoto = (id: string, patch: Partial<PlacedPhoto>) => {
    const updated = (page.photos || []).map((ph) =>
      ph.id === id ? clampPhotoTransform({ ...ph, ...patch }) : ph,
    );
    onUpdatePage({ ...page, photos: updated }, true);
  };

  const deleteSelectedPhoto = (id: string) => {
    const updated = (page.photos || []).filter((ph) => ph.id !== id);
    setSelectedPhotoId(null);
    onUpdatePage({ ...page, photos: updated }, true);
  };

  const updateSelectedShape = (id: string, patch: Partial<PlacedShape>) => {
    const updated = shapes.map((sh) =>
      sh.id === id ? clampShapeTransform({ ...sh, ...patch }) : sh,
    );
    onUpdatePage({ ...page, shapes: updated }, true);
  };

  const deleteSelectedShape = (id: string) => {
    const updated = shapes.filter((sh) => sh.id !== id);
    setSelectedShapeId(null);
    onUpdatePage({ ...page, shapes: updated }, true);
  };

  // Build days for the interactive date popover
  const pickerDays = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(pickerYear, pickerMonth, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(pickerYear, pickerMonth + 1, 0)).getUTCDate();
    const cells: Array<{ day: number | null; dateStr: string }> = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ day: null, dateStr: `empty-${i}` });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const mStr = String(pickerMonth + 1).padStart(2, '0');
      const dStr = String(d).padStart(2, '0');
      cells.push({ day: d, dateStr: `${pickerYear}-${mStr}-${dStr}` });
    }
    return cells;
  }, [pickerYear, pickerMonth]);

  const stopAudioLevelAnalyser = useCallback(() => {
    if (audioLevelRafRef.current !== null) {
      window.cancelAnimationFrame(audioLevelRafRef.current);
      audioLevelRafRef.current = null;
    }
    audioAnalyserRef.current = null;
    if (audioCtxRef.current) {
      try {
        void audioCtxRef.current.close();
      } catch {
        // ignore close errors
      }
      audioCtxRef.current = null;
    }
    smoothedBarsRef.current = [0.24, 0.44, 0.68, 0.94, 0.68, 0.44, 0.24];
  }, []);

  const startMicAudioAnalyser = useCallback(
    (stream: MediaStream) => {
      stopAudioLevelAnalyser();
      try {
        const AudioCtxCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtxCtor) return;
        const ctx = new AudioCtxCtor();
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);

        audioCtxRef.current = ctx;
        audioAnalyserRef.current = analyser;
        hasAnalyserActiveRef.current = true;
        noiseFloorRef.current = 0.012;
        speechFramesRef.current = 0;
        peakRmsRef.current = 0;
        const freqBins = new Uint8Array(analyser.frequencyBinCount);
        const timeBins = new Uint8Array(analyser.fftSize);

        const tick = (nowMs: number) => {
          if (!voiceActiveIntentRef.current || !audioAnalyserRef.current) return;
          audioAnalyserRef.current.getByteFrequencyData(freqBins);
          audioAnalyserRef.current.getByteTimeDomainData(timeBins);

          const rms = computeTimeDomainRms(timeBins);
          const { bars: targetBars, energy: rawSpectralEnergy } = computeVoiceWaveformBars(freqBins, 7);

          // Adaptive ambient noise floor: tracks quiet room hum slowly while ignoring active speech peaks
          const currentFloor = noiseFloorRef.current;
          const speechRmsThreshold = Math.max(0.014, currentFloor * 1.85);
          const isVoiceActive = rms >= speechRmsThreshold && rawSpectralEnergy >= 0.06;

          if (isVoiceActive) {
            speechFramesRef.current += 1;
            if (rms > peakRmsRef.current) {
              peakRmsRef.current = rms;
            }
          } else {
            // Smoothly adapt ambient noise floor during silence/background noise
            noiseFloorRef.current = currentFloor * 0.94 + Math.min(0.06, rms) * 0.06;
          }

          // Suppress steady low ambient hum in the visual pulse so the mic visibly responds to actual voice
          const effectiveEnergy = isVoiceActive
            ? Math.min(1, Math.max(rawSpectralEnergy, (rms - currentFloor) * 5.2))
            : Math.min(0.09, rawSpectralEnergy * 0.35);

          const prev = smoothedBarsRef.current;
          const next = targetBars.map((target, idx) => {
            const gatedTarget = isVoiceActive
              ? target
              : 0.22 + 0.04 * Math.sin(nowMs * 0.004 + idx * 0.7);
            const blended = (prev[idx] ?? 0.22) * 0.5 + Math.max(0.18, gatedTarget) * 0.5;
            return Math.max(0.18, Math.min(1, blended));
          });
          smoothedBarsRef.current = next;

          voiceLevelListenersRef.current.forEach((listener) => {
            listener(next, effectiveEnergy);
          });

          audioLevelRafRef.current = window.requestAnimationFrame(tick);
        };

        audioLevelRafRef.current = window.requestAnimationFrame(tick);
      } catch {
        hasAnalyserActiveRef.current = false;
      }
    },
    [stopAudioLevelAnalyser],
  );

  const removeLiveVoiceAnchor = useCallback(() => {
    const anchor = liveVoiceAnchorRef.current;
    if (anchor && anchor.parentNode) {
      anchor.parentNode.removeChild(anchor);
    }
    for (const spacer of liveVoiceSpacerNodesRef.current) {
      if (spacer.parentNode) {
        spacer.parentNode.removeChild(spacer);
      }
    }
    liveVoiceSpacerNodesRef.current = [];
    liveVoiceAnchorRef.current = null;
    liveVoiceFinalNodeRef.current = null;
    liveVoiceInterimSpanRef.current = null;
  }, []);

  const mountLiveVoiceAnchor = useCallback(() => {
    removeLiveVoiceAnchor();
    const editor = richEditorRef.current;
    if (!editor) return;

    let targetRange: Range;
    let hasSavedCursor = false;

    if (
      savedRangeRef.current &&
      editor.contains(savedRangeRef.current.commonAncestorContainer)
    ) {
      targetRange = savedRangeRef.current.cloneRange();
      targetRange.collapse(false);
      hasSavedCursor = true;
    } else {
      targetRange = document.createRange();
      targetRange.selectNodeContents(editor);
      targetRange.collapse(false);
    }

    const existingPlain = stripHtmlToPlainText(editor.innerHTML);
    const frag = document.createDocumentFragment();
    const spacers: Node[] = [];

    if (!hasSavedCursor && existingPlain.trim().length > 0) {
      const br1 = document.createElement('br');
      const br2 = document.createElement('br');
      frag.appendChild(br1);
      frag.appendChild(br2);
      spacers.push(br1, br2);
    } else if (hasSavedCursor) {
      try {
        const prefixRange = document.createRange();
        prefixRange.setStart(editor, 0);
        prefixRange.setEnd(targetRange.startContainer, targetRange.startOffset);
        const beforeText = prefixRange.toString();
        if (beforeText.length > 0 && !/\s$/.test(beforeText)) {
          const sp = document.createTextNode(' ');
          frag.appendChild(sp);
          spacers.push(sp);
        }
      } catch {
        // ignore boundary calculation errors
      }
    }

    const anchor = document.createElement('span');
    anchor.setAttribute('data-voice-live-anchor', 'true');
    anchor.setAttribute('data-listening', 'true');
    anchor.className = 'voice-live-anchor';

    const finalTextNode = document.createTextNode('');
    const interimSpan = document.createElement('span');
    interimSpan.className = 'voice-live-interim';

    anchor.appendChild(finalTextNode);
    anchor.appendChild(interimSpan);
    frag.appendChild(anchor);

    targetRange.insertNode(frag);

    liveVoiceSpacerNodesRef.current = spacers;
    liveVoiceAnchorRef.current = anchor;
    liveVoiceFinalNodeRef.current = finalTextNode;
    liveVoiceInterimSpanRef.current = interimSpan;
  }, [removeLiveVoiceAnchor]);

  const updateLiveVoiceAnchorText = useCallback(
    (finalText: string, interimText: string) => {
      const cleanFinal = finalText.trim();
      const cleanInterim = interimText.trim();
      const hasAny = Boolean(cleanFinal || cleanInterim);
      setHasLiveTranscript(hasAny);

      const editor = richEditorRef.current;
      if (!editor) return;
      if (!liveVoiceAnchorRef.current || !editor.contains(liveVoiceAnchorRef.current)) {
        if (!hasAny) return;
        mountLiveVoiceAnchor();
      }
      if (!liveVoiceFinalNodeRef.current || !liveVoiceInterimSpanRef.current) return;

      const displayFinal = cleanFinal ? formatLiveVoiceDraft(cleanFinal) : '';
      const formattedInterim = cleanInterim
        ? displayFinal
          ? cleanInterim
          : formatLiveVoiceDraft(cleanInterim)
        : '';

      liveVoiceFinalNodeRef.current.nodeValue = displayFinal
        ? formattedInterim
          ? `${displayFinal} `
          : displayFinal
        : '';
      liveVoiceInterimSpanRef.current.textContent = formattedInterim;

      if (hasAny && liveVoiceAnchorRef.current) {
        try {
          liveVoiceAnchorRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        } catch {
          // ignore scroll errors in non-layout environments
        }
      }
    },
    [mountLiveVoiceAnchor],
  );

  const stopAllVoiceStreams = useCallback(() => {
    voiceActiveIntentRef.current = false;
    tinyAsrCancelRequestedRef.current = true;
    if (tinyAsrSessionRef.current) {
      const activeTinyAsr = tinyAsrSessionRef.current;
      tinyAsrSessionRef.current = null;
      activeTinyAsr.cancel();
    }
    stopAudioLevelAnalyser();
    if (liveChunkIntervalRef.current) {
      window.clearInterval(liveChunkIntervalRef.current);
      liveChunkIntervalRef.current = null;
    }
    if (liveChunkAbortRef.current) {
      try {
        liveChunkAbortRef.current.abort();
      } catch {
        // ignore abort error
      }
      liveChunkAbortRef.current = null;
    }
    liveChunkInFlightRef.current = false;
    liveWsReadyRef.current = false;
    liveWsConnectingRef.current = false;
    liveWsFailedRef.current = false;
    pcmPreRollRef.current = [];
    if (pcmProcessorRef.current) {
      try {
        pcmProcessorRef.current.onaudioprocess = null;
        pcmProcessorRef.current.disconnect();
      } catch {
        // ignore disconnect errors
      }
      pcmProcessorRef.current = null;
    }
    if (pcmSinkGainRef.current) {
      try {
        pcmSinkGainRef.current.disconnect();
      } catch {
        // ignore disconnect errors
      }
      pcmSinkGainRef.current = null;
    }
    if (pcmAudioCtxRef.current) {
      if (pcmAudioCtxRef.current !== audioCtxRef.current) {
        try {
          void pcmAudioCtxRef.current.close();
        } catch {
          // ignore close errors
        }
      }
      pcmAudioCtxRef.current = null;
    }
    if (liveWsRef.current) {
      try {
        if (liveWsRef.current.readyState === WebSocket.OPEN) {
          liveWsRef.current.send(JSON.stringify({ type: 'stop' }));
        }
        liveWsRef.current.onmessage = null;
        liveWsRef.current.onerror = null;
        liveWsRef.current.onclose = null;
        liveWsRef.current.close();
      } catch {
        // ignore socket close errors
      }
      liveWsRef.current = null;
    }
    if (timerIntervalRef.current) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (speechRecRef.current) {
      try {
        speechRecRef.current.onend = null;
        if (typeof speechRecRef.current.stop === 'function') {
          speechRecRef.current.stop();
        }
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  }, [stopAudioLevelAnalyser]);

  useEffect(() => {
    return () => {
      stopAllVoiceStreams();
      removeLiveVoiceAnchor();
    };
  }, [stopAllVoiceStreams, removeLiveVoiceAnchor, page.id]);

  useEffect(() => {
    onVoiceStateChange?.({
      isListening: isTranscribingOpen,
      isPolishing: isPolishingVoice,
      hasLiveTranscript,
      seconds: recordingSeconds,
      error: voiceError,
      statusMessage: voiceStatusMessage,
    });
  }, [
    isTranscribingOpen,
    isPolishingVoice,
    hasLiveTranscript,
    recordingSeconds,
    voiceError,
    voiceStatusMessage,
    onVoiceStateChange,
  ]);

  const subscribeVoiceLevels = useCallback(
    (listener: (bars: number[], energy: number) => void) => {
      voiceLevelListenersRef.current.add(listener);
      listener(smoothedBarsRef.current, 0);
      return () => {
        voiceLevelListenersRef.current.delete(listener);
      };
    },
    [],
  );

  const startVoiceTranscribeSession = useCallback(async (options?: VoiceStartOptions) => {
    if (effectiveReadOnly || voiceStoppingRef.current) return;
    stopAllVoiceStreams();
    removeLiveVoiceAnchor();
    onSelectToolMode?.('write');
    spokenDraftRef.current = '';
    voiceFinalTextRef.current = '';
    voiceInterimTextRef.current = '';
    liveServerTranscriptRef.current = '';
    liveWsFinalTextRef.current = '';
    liveWsInterimTextRef.current = '';
    liveWsReadyRef.current = false;
    liveWsHasSpeechRef.current = false;
    lastVoiceEnergyAtRef.current = 0;
    audioChunksRef.current = [];
    noiseFloorRef.current = 0.012;
    speechFramesRef.current = 0;
    speechFramesAtLastLiveChunkRef.current = 0;
    peakRmsRef.current = 0;
    hasAnalyserActiveRef.current = false;
    speechRestartFailuresRef.current = 0;
    lastSpeechRecResultAtRef.current = 0;
    voiceStartTimeRef.current = Date.now();
    voiceActiveIntentRef.current = true;
    voiceStoppingRef.current = false;
    tinyAsrCancelRequestedRef.current = false;
    const resolvedEngine: VoiceEngineMode = options?.engine ?? voiceEngineMode ?? ACTIVE_VOICE_ENGINE;
    const resolvedLangId = options?.languageId ?? voiceLanguageId;
    activeSessionEngineRef.current = resolvedEngine;
    setHasLiveTranscript(false);
    setVoiceError(null);
    setVoiceStatusMessage(null);
    setRecordingSeconds(0);

    // On-device TinyASR branch (users can switch between TinyASR and Legacy in Notebook menu).
    if (resolvedEngine === 'tinyasr') {
      try {
        const handle = await startTinyAsrSession({
          languageId: resolvedLangId,
          onStatus: (message) => {
            if (!tinyAsrCancelRequestedRef.current) {
              setVoiceStatusMessage(message);
            }
          },
          onReady: () => {
            if (tinyAsrCancelRequestedRef.current) return;
            setVoiceStatusMessage(null);
            setIsTranscribingOpen(true);
            timerIntervalRef.current = window.setInterval(() => {
              setRecordingSeconds((prev) => prev + 1);
            }, 1000);
          },
          onTranscript: (finalText, interimText) => {
            if (!voiceActiveIntentRef.current) return;
            voiceFinalTextRef.current = finalText;
            voiceInterimTextRef.current = interimText;
            const combined = [finalText, interimText].filter(Boolean).join(' ').trim();
            spokenDraftRef.current = combined;
            setHasLiveTranscript(Boolean(combined));
            updateLiveVoiceAnchorText(finalText, interimText);
          },
          onLevel: (bars, energy) => {
            smoothedBarsRef.current = bars;
            voiceLevelListenersRef.current.forEach((listener) => {
              listener(bars, energy);
            });
          },
          onError: (msg) => {
            setVoiceStatusMessage(null);
            setVoiceError(msg);
          },
        });

        if (tinyAsrCancelRequestedRef.current) {
          handle.cancel();
          setVoiceStatusMessage(null);
          setIsTranscribingOpen(false);
          return;
        }
        tinyAsrSessionRef.current = handle;
      } catch (err) {
        voiceActiveIntentRef.current = false;
        setVoiceStatusMessage(null);
        setIsTranscribingOpen(false);
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not start TinyASR voice recognition.';
        setVoiceError(
          /permission|notallowed|denied/i.test(msg)
            ? 'Microphone access was blocked. Allow mic permission and try again.'
            : msg,
        );
      }
      return;
    }

    type SpeechResultLike = ArrayLike<{ transcript: string }> & { isFinal?: boolean };
    type SpeechRecInstance = {
      continuous: boolean;
      interimResults: boolean;
      lang: string;
      onresult: ((ev: { resultIndex?: number; results: ArrayLike<SpeechResultLike> }) => void) | null;
      onerror: ((ev: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    };
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecInstance;
      webkitSpeechRecognition?: new () => SpeechRecInstance;
    };
    const SpeechRecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;

    const hasGetUserMedia =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices) &&
      typeof navigator.mediaDevices.getUserMedia === 'function';

    if (!hasGetUserMedia && !SpeechRecCtor) {
      setVoiceError('Voice typing is not supported in this browser.');
      voiceActiveIntentRef.current = false;
      setIsTranscribingOpen(false);
      return;
    }

    // Start Browser SpeechRecognition synchronously inside the user gesture so Chrome/Safari
    // immediately stream word-by-word text onto the notebook page with minimum latency.
    let startedSpeechRec = false;
    if (SpeechRecCtor) {
      try {
        const rec = new SpeechRecCtor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
        rec.onresult = (ev) => {
          if (!voiceActiveIntentRef.current) return;
          lastSpeechRecResultAtRef.current = Date.now();
          speechRestartFailuresRef.current = 0;
          const startIdx = typeof ev.resultIndex === 'number' ? ev.resultIndex : 0;
          let newlyFinal = '';
          let currentInterim = '';
          for (let i = startIdx; i < ev.results.length; i++) {
            const item = ev.results[i];
            const transcript = item && item[0] && item[0].transcript ? item[0].transcript.trim() : '';
            if (!transcript) continue;
            if (item.isFinal) {
              newlyFinal = newlyFinal ? `${newlyFinal} ${transcript}` : transcript;
            } else {
              currentInterim = currentInterim ? `${currentInterim} ${transcript}` : transcript;
            }
          }
          if (newlyFinal) {
            voiceFinalTextRef.current = mergeSpeechTranscriptSegments(
              voiceFinalTextRef.current,
              newlyFinal,
            );
          }
          voiceInterimTextRef.current = currentInterim;
          if (!liveWsHasSpeechRef.current) {
            spokenDraftRef.current = [voiceFinalTextRef.current, voiceInterimTextRef.current]
              .filter(Boolean)
              .join(' ')
              .trim();
            updateLiveVoiceAnchorText(voiceFinalTextRef.current, voiceInterimTextRef.current);
          }
        };
        rec.onerror = (ev) => {
          const code = ev?.error || '';
          if (code === 'no-speech' || code === 'aborted') {
            return;
          }
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            setVoiceError('Microphone permission denied. Please allow mic access in your browser settings.');
            stopAllVoiceStreams();
            removeLiveVoiceAnchor();
            setHasLiveTranscript(false);
            setIsTranscribingOpen(false);
            return;
          }
          if (code === 'audio-capture') {
            setVoiceError('No microphone detected. Please check your audio input device.');
            stopAllVoiceStreams();
            removeLiveVoiceAnchor();
            setHasLiveTranscript(false);
            setIsTranscribingOpen(false);
            return;
          }
          if (code === 'network') {
            speechRestartFailuresRef.current += 1;
            if (!mediaRecorderRef.current && speechRestartFailuresRef.current >= 2) {
              setVoiceError('Voice recognition lost network connection. Try again when online.');
              stopAllVoiceStreams();
              removeLiveVoiceAnchor();
              setHasLiveTranscript(false);
              setIsTranscribingOpen(false);
            }
          }
        };
        rec.onend = () => {
          if (voiceInterimTextRef.current) {
            voiceFinalTextRef.current = mergeSpeechTranscriptSegments(
              voiceFinalTextRef.current,
              voiceInterimTextRef.current,
            );
            voiceInterimTextRef.current = '';
            if (!liveWsHasSpeechRef.current) {
              spokenDraftRef.current = voiceFinalTextRef.current.trim();
              updateLiveVoiceAnchorText(voiceFinalTextRef.current, '');
            }
          }
          if (
            voiceActiveIntentRef.current &&
            !voiceStoppingRef.current &&
            speechRestartFailuresRef.current < 3
          ) {
            window.setTimeout(() => {
              if (!voiceActiveIntentRef.current || voiceStoppingRef.current) return;
              try {
                rec.start();
              } catch {
                speechRestartFailuresRef.current += 1;
              }
            }, 140);
          }
        };
        rec.start();
        speechRecRef.current = rec;
        startedSpeechRec = true;
      } catch {
        startedSpeechRec = false;
      }
    }

    // Request microphone access with noise suppression & echo cancellation for live wave + Gemini backup
    let acquiredStream: MediaStream | null = null;
    if (hasGetUserMedia) {
      try {
        acquiredStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch (err) {
        const errName = err instanceof Error ? err.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setVoiceError('Microphone permission denied. Please allow mic access in your browser settings.');
          stopAllVoiceStreams();
          removeLiveVoiceAnchor();
          setIsTranscribingOpen(false);
          return;
        }
        if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          setVoiceError('No microphone found. Please connect a microphone and try again.');
          stopAllVoiceStreams();
          removeLiveVoiceAnchor();
          setIsTranscribingOpen(false);
          return;
        }
        if (errName === 'NotReadableError' || errName === 'TrackStartError') {
          if (!startedSpeechRec) {
            setVoiceError('Microphone is in use by another app.');
            stopAllVoiceStreams();
            removeLiveVoiceAnchor();
            setIsTranscribingOpen(false);
            return;
          }
        } else if (!startedSpeechRec) {
          setVoiceError('Could not access your microphone. Please check your device settings.');
          stopAllVoiceStreams();
          removeLiveVoiceAnchor();
          setIsTranscribingOpen(false);
          return;
        }
      }
    }

    if (!voiceActiveIntentRef.current) {
      acquiredStream?.getTracks().forEach((t) => t.stop());
      return;
    }

    setIsTranscribingOpen(true);
    mountLiveVoiceAnchor();

    if (timerIntervalRef.current) {
      window.clearInterval(timerIntervalRef.current);
    }
    timerIntervalRef.current = window.setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);

    // Start Web Audio AnalyserNode + Real-Time Gemini Live WebSocket Streaming + MediaRecorder backup
    if (acquiredStream) {
      mediaStreamRef.current = acquiredStream;
      startMicAudioAnalyser(acquiredStream);

      // 1. Real-time WebSocket stream to Gemini Live (gemini-3.5-transcribe-live)
      if (typeof WebSocket !== 'undefined' && typeof window !== 'undefined') {
        try {
          const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
          liveWsConnectingRef.current = true;
          liveWsFailedRef.current = false;
          pcmPreRollRef.current = [];
          const ws = new WebSocket(`${wsProto}//${window.location.host}/ws/voice-transcribe`);
          liveWsRef.current = ws;

          ws.onmessage = (event) => {
            if (!voiceActiveIntentRef.current) return;
            try {
              const payload = JSON.parse(String(event.data || '{}')) as {
                type?: string;
                text?: string;
              };
              if (payload.type === 'ready') {
                liveWsConnectingRef.current = false;
                liveWsReadyRef.current = true;
                return;
              }
              if (payload.type === 'unavailable') {
                liveWsConnectingRef.current = false;
                liveWsReadyRef.current = false;
                liveWsFailedRef.current = true;
                return;
              }
              if (payload.type === 'interim' && payload.text) {
                const cleanInterim = sanitizeVoiceTranscriptResult(payload.text, false);
                if (!cleanInterim) return;
                liveWsHasSpeechRef.current = true;
                liveWsInterimTextRef.current = cleanInterim;
                const combined = [liveWsFinalTextRef.current, liveWsInterimTextRef.current]
                  .filter(Boolean)
                  .join(' ')
                  .trim();
                liveServerTranscriptRef.current = combined;
                spokenDraftRef.current = combined;
                updateLiveVoiceAnchorText(liveWsFinalTextRef.current, liveWsInterimTextRef.current);
                return;
              }
              if (payload.type === 'final' && payload.text) {
                const cleanFinal = sanitizeVoiceTranscriptResult(payload.text, false);
                if (!cleanFinal) return;
                liveWsHasSpeechRef.current = true;
                liveWsFinalTextRef.current = mergeSpeechTranscriptSegments(
                  liveWsFinalTextRef.current,
                  cleanFinal,
                );
                liveWsInterimTextRef.current = '';
                liveServerTranscriptRef.current = liveWsFinalTextRef.current;
                spokenDraftRef.current = liveWsFinalTextRef.current;
                updateLiveVoiceAnchorText(liveWsFinalTextRef.current, '');
              }
            } catch {
              // ignore malformed live ws payloads
            }
          };

          ws.onerror = () => {
            liveWsConnectingRef.current = false;
            liveWsReadyRef.current = false;
            liveWsFailedRef.current = true;
          };

          ws.onclose = () => {
            liveWsConnectingRef.current = false;
            liveWsReadyRef.current = false;
            if (!liveWsHasSpeechRef.current) {
              liveWsFailedRef.current = true;
            }
            if (liveWsRef.current === ws) {
              liveWsRef.current = null;
            }
          };

          // Reuse the analyser AudioContext so only one hardware audio graph runs per session
          const AudioCtxCtor =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          const sharedCtx = audioCtxRef.current || (AudioCtxCtor ? new AudioCtxCtor() : null);
          if (sharedCtx) {
            if (sharedCtx.state === 'suspended') {
              void sharedCtx.resume().catch(() => {});
            }
            const pcmSource = sharedCtx.createMediaStreamSource(acquiredStream);
            const processor = sharedCtx.createScriptProcessor(2048, 1, 1);
            const silentSink = sharedCtx.createGain();
            silentSink.gain.value = 0;

            processor.onaudioprocess = (ev) => {
              if (!voiceActiveIntentRef.current || voiceStoppingRef.current) return;
              const activeSocket = liveWsRef.current;
              if (!activeSocket || activeSocket.readyState !== WebSocket.OPEN) return;

              const inputData = ev.inputBuffer.getChannelData(0);
              const rms = computeFloat32Rms(inputData);
              const nowMs = Date.now();
              const vadThreshold = Math.max(0.01, noiseFloorRef.current * 1.65);

              const pcm16 = downsampleFloat32ToInt16Pcm(inputData, sharedCtx.sampleRate, 16000);
              if (pcm16.length === 0) return;
              const b64 = int16PcmToBase64(pcm16);
              if (!b64) return;

              const wasInSpeech =
                lastVoiceEnergyAtRef.current > 0 && nowMs - lastVoiceEnergyAtRef.current < 950;
              if (rms >= vadThreshold) {
                lastVoiceEnergyAtRef.current = nowMs;
              }
              const withinSpeechWindow =
                lastVoiceEnergyAtRef.current > 0 && nowMs - lastVoiceEnergyAtRef.current < 950;

              if (!withinSpeechWindow) {
                // Keep a short 3-frame (~128ms) pre-roll ring buffer so onset consonants never clip
                const ring = pcmPreRollRef.current;
                ring.push(b64);
                if (ring.length > 3) ring.shift();
                return;
              }

              try {
                // Flush pre-roll frames when transitioning from silence into speech
                if (!wasInSpeech && pcmPreRollRef.current.length > 0) {
                  for (const preFrame of pcmPreRollRef.current) {
                    activeSocket.send(JSON.stringify({ type: 'audio', data: preFrame }));
                  }
                  pcmPreRollRef.current = [];
                }
                activeSocket.send(JSON.stringify({ type: 'audio', data: b64 }));
              } catch {
                // ignore transient send errors
              }
            };

            pcmSource.connect(processor);
            processor.connect(silentSink);
            silentSink.connect(sharedCtx.destination);
            audioCtxRef.current = sharedCtx;
            pcmAudioCtxRef.current = sharedCtx;
            pcmProcessorRef.current = processor;
            pcmSinkGainRef.current = silentSink;
          }
        } catch {
          liveWsConnectingRef.current = false;
          liveWsReadyRef.current = false;
          liveWsFailedRef.current = true;
        }
      }

      // 2. MediaRecorder + fast HTTP fallback if both WebSocket Live & browser SpeechRec are unavailable
      let activeRecorderMime = 'audio/webm';
      try {
        const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
        const supportedMime =
          typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
            ? preferredTypes.find((t) => MediaRecorder.isTypeSupported(t))
            : undefined;
        const recorder = supportedMime
          ? new MediaRecorder(acquiredStream, { mimeType: supportedMime })
          : new MediaRecorder(acquiredStream);
        activeRecorderMime = (recorder.mimeType || supportedMime || 'audio/webm').split(';')[0] || 'audio/webm';
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            audioChunksRef.current.push(ev.data);
          }
        };
        recorder.onstop = () => {
          acquiredStream?.getTracks().forEach((t) => t.stop());
          if (mediaStreamRef.current === acquiredStream) {
            mediaStreamRef.current = null;
          }
        };
        recorder.start(200);
        mediaRecorderRef.current = recorder;

        // HTTP live fallback (2.0s cadence) ONLY when WebSocket failed/unavailable and browser SpeechRec is silent
        liveChunkIntervalRef.current = window.setInterval(async () => {
          if (!voiceActiveIntentRef.current || voiceStoppingRef.current || liveChunkInFlightRef.current) {
            return;
          }
          if (
            liveWsReadyRef.current ||
            liveWsHasSpeechRef.current ||
            (liveWsConnectingRef.current && !liveWsFailedRef.current)
          ) {
            return;
          }
          const now = Date.now();
          const hasRecentBrowserSpeech =
            lastSpeechRecResultAtRef.current > 0 && now - lastSpeechRecResultAtRef.current < 2600;
          if (hasRecentBrowserSpeech) return;

          const newSpeechFrames = speechFramesRef.current - speechFramesAtLastLiveChunkRef.current;
          const hasAnalyserSpeech = newSpeechFrames >= 3 && peakRmsRef.current >= 0.012;
          if ((!hasAnalyserActiveRef.current || !hasAnalyserSpeech) && hasAnalyserActiveRef.current) {
            return;
          }
          if (audioChunksRef.current.length === 0) {
            return;
          }

          const snapshotBlob = new Blob(audioChunksRef.current, { type: activeRecorderMime });
          if (snapshotBlob.size < 1800 || snapshotBlob.size > 4 * 1024 * 1024) return;

          speechFramesAtLastLiveChunkRef.current = speechFramesRef.current;
          liveChunkInFlightRef.current = true;
          const abortCtrl = new AbortController();
          liveChunkAbortRef.current = abortCtrl;

          try {
            const audioBase64 = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
              reader.onerror = () => resolve('');
              reader.readAsDataURL(snapshotBlob);
            });
            if (!audioBase64 || !voiceActiveIntentRef.current || voiceStoppingRef.current) return;

            const resp = await fetch('/api/journal/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: abortCtrl.signal,
              body: JSON.stringify({
                audioBase64,
                mimeType: activeRecorderMime,
                rawTranscript: '',
                mode: 'live',
              }),
            });
            if (!resp.ok || !voiceActiveIntentRef.current || voiceStoppingRef.current) {
              if (!resp.ok && voiceActiveIntentRef.current && !voiceStoppingRef.current) {
                const errPayload = (await resp.json().catch(() => ({}))) as { error?: string };
                if (errPayload.error) {
                  setVoiceError(errPayload.error);
                }
              }
              return;
            }

            const data = (await resp.json()) as { text?: string };
            const liveText = sanitizeVoiceTranscriptResult(data.text || '', false);
            if (!liveText) return;

            const browserJustSpoke =
              lastSpeechRecResultAtRef.current > 0 && Date.now() - lastSpeechRecResultAtRef.current < 1600;
            if (
              !browserJustSpoke &&
              !liveWsHasSpeechRef.current &&
              liveText.length >= liveServerTranscriptRef.current.length * 0.7
            ) {
              liveServerTranscriptRef.current = liveText;
              spokenDraftRef.current = liveText;
              updateLiveVoiceAnchorText(liveText, '');
            }
          } catch {
            // ignore cancelled/transient live chunk errors; final pass will still run cleanly on stop
          } finally {
            liveChunkInFlightRef.current = false;
            if (liveChunkAbortRef.current === abortCtrl) {
              liveChunkAbortRef.current = null;
            }
          }
        }, 2000);
      } catch {
        // Keep WebSocket Live + SpeechRecognition + live analyser running if MediaRecorder is unavailable
      }
    }
  }, [
    effectiveReadOnly,
    mountLiveVoiceAnchor,
    onSelectToolMode,
    removeLiveVoiceAnchor,
    startMicAudioAnalyser,
    stopAllVoiceStreams,
    updateLiveVoiceAnchorText,
    voiceEngineMode,
    voiceLanguageId,
  ]);

  const cancelVoiceTranscribeSession = useCallback(() => {
    voiceStoppingRef.current = false;
    tinyAsrCancelRequestedRef.current = true;
    stopAllVoiceStreams();
    removeLiveVoiceAnchor();
    spokenDraftRef.current = '';
    liveServerTranscriptRef.current = '';
    liveWsFinalTextRef.current = '';
    liveWsInterimTextRef.current = '';
    liveWsHasSpeechRef.current = false;
    voiceFinalTextRef.current = '';
    voiceInterimTextRef.current = '';
    audioChunksRef.current = [];
    setHasLiveTranscript(false);
    setVoiceStatusMessage(null);
    setIsTranscribingOpen(false);
    setIsPolishingVoice(false);
  }, [removeLiveVoiceAnchor, stopAllVoiceStreams]);

  const insertDictatedTextIntoEditor = useCallback(
    (dictatedText: string) => {
      const cleanText = dictatedText.trim();
      const editor = richEditorRef.current;
      const anchor = liveVoiceAnchorRef.current;

      if (!cleanText) {
        removeLiveVoiceAnchor();
        return;
      }

      if (editor) {
        const frag = document.createDocumentFragment();
        const lines = cleanText.split(/\n/);
        lines.forEach((line, idx) => {
          if (idx > 0) frag.appendChild(document.createElement('br'));
          if (line.length > 0) frag.appendChild(document.createTextNode(line));
        });
        const endMarker = document.createTextNode('');
        frag.appendChild(endMarker);

        if (anchor && editor.contains(anchor) && anchor.parentNode) {
          // Atomically replace the live-typed anchor span in place with the accurate, punctuated final text
          anchor.parentNode.replaceChild(frag, anchor);
          liveVoiceAnchorRef.current = null;
          liveVoiceFinalNodeRef.current = null;
          liveVoiceInterimSpanRef.current = null;
          liveVoiceSpacerNodesRef.current = [];
        } else {
          removeLiveVoiceAnchor();
          let targetRange: Range;
          let hasSavedCursor = false;

          if (
            savedRangeRef.current &&
            editor.contains(savedRangeRef.current.commonAncestorContainer)
          ) {
            targetRange = savedRangeRef.current.cloneRange();
            hasSavedCursor = true;
          } else {
            targetRange = document.createRange();
            targetRange.selectNodeContents(editor);
            targetRange.collapse(false);
          }

          const existingPlain = stripHtmlToPlainText(editor.innerHTML);
          const prefixFrag = document.createDocumentFragment();
          if (!hasSavedCursor && existingPlain.trim().length > 0) {
            prefixFrag.appendChild(document.createElement('br'));
            prefixFrag.appendChild(document.createElement('br'));
          } else if (hasSavedCursor) {
            const prefixRange = document.createRange();
            prefixRange.setStart(editor, 0);
            prefixRange.setEnd(targetRange.startContainer, targetRange.startOffset);
            const beforeText = prefixRange.toString();
            if (beforeText.length > 0 && !/\s$/.test(beforeText)) {
              prefixFrag.appendChild(document.createTextNode(' '));
            }
          }
          prefixFrag.appendChild(frag);
          targetRange.deleteContents();
          targetRange.insertNode(prefixFrag);
        }

        const sel = window.getSelection();
        const afterRange = document.createRange();
        afterRange.setStartAfter(endMarker);
        afterRange.collapse(true);
        savedRangeRef.current = afterRange.cloneRange();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(afterRange);
        }

        const nextHtml = sanitizeRichTextHtml(editor.innerHTML);
        const nextPlain = stripHtmlToPlainText(nextHtml);
        const updated = buildPageWithDocumentState(
          page,
          {
            text: nextPlain,
            htmlContent: nextHtml,
          },
          penConfig.fontFamily,
          penConfig.color,
        );
        onUpdatePage(updated, true);
        return;
      }

      removeLiveVoiceAnchor();
      const currentDoc = getPageDocumentState(page, penConfig.fontFamily, penConfig.color);
      const existingPlain = currentDoc.text.trim();
      const combinedPlain = existingPlain ? `${existingPlain}\n\n${cleanText}` : cleanText;
      const updated = buildPageWithDocumentState(
        page,
        {
          text: combinedPlain,
          htmlContent: plainTextToHtml(combinedPlain),
        },
        penConfig.fontFamily,
        penConfig.color,
      );
      onUpdatePage(updated, true);
    },
    [onUpdatePage, page, penConfig.color, penConfig.fontFamily, removeLiveVoiceAnchor],
  );

  const finishAndInsertVoiceTranscription = useCallback(async () => {
    if (voiceStoppingRef.current || isPolishingVoice) return;
    voiceStoppingRef.current = true;
    voiceActiveIntentRef.current = false;
    setIsPolishingVoice(true);
    setVoiceError(null);
    if (liveVoiceAnchorRef.current) {
      liveVoiceAnchorRef.current.removeAttribute('data-listening');
      liveVoiceAnchorRef.current.setAttribute('data-polishing', 'true');
    }
    try {
      // On-device TinyASR stop path (commits punctuated transcript locally).
      if (activeSessionEngineRef.current === 'tinyasr') {
        if (!tinyAsrSessionRef.current) {
          tinyAsrCancelRequestedRef.current = true;
          removeLiveVoiceAnchor();
          setVoiceStatusMessage(null);
          setHasLiveTranscript(false);
          setIsTranscribingOpen(false);
          return;
        }
        const activeTinyAsr = tinyAsrSessionRef.current;
        tinyAsrSessionRef.current = null;
        if (timerIntervalRef.current) {
          window.clearInterval(timerIntervalRef.current);
          timerIntervalRef.current = null;
        }
        const elapsedMs = Date.now() - voiceStartTimeRef.current;
        const tinyText = (await activeTinyAsr.stop()).trim();
        const cleaned = sanitizeVoiceTranscriptResult(tinyText, Boolean(tinyText));
        if (cleaned) {
          insertDictatedTextIntoEditor(cleaned);
        } else {
          removeLiveVoiceAnchor();
          if (elapsedMs > 900) {
            setVoiceError('No speech detected.');
          }
        }
        spokenDraftRef.current = '';
        voiceFinalTextRef.current = '';
        voiceInterimTextRef.current = '';
        setVoiceStatusMessage(null);
        setHasLiveTranscript(false);
        setIsTranscribingOpen(false);
        return;
      }

      let audioBase64 = '';
      let mimeType = 'audio/webm';

      if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
        try {
          liveWsRef.current.send(JSON.stringify({ type: 'stop' }));
        } catch {
          // ignore
        }
        // Brief grace window so any final trailing word already in flight arrives
        await new Promise((resolve) => window.setTimeout(resolve, 140));
      }

      if (speechRecRef.current && typeof speechRecRef.current.stop === 'function') {
        try {
          speechRecRef.current.onend = null;
          speechRecRef.current.stop();
        } catch {
          // ignore
        }
        speechRecRef.current = null;
      }

      const liveWsCombined = [liveWsFinalTextRef.current, liveWsInterimTextRef.current]
        .filter(Boolean)
        .join(' ')
        .trim();
      const browserCombined = [voiceFinalTextRef.current, voiceInterimTextRef.current]
        .filter(Boolean)
        .join(' ')
        .trim();

      const hasFastLiveTranscript = Boolean(liveWsCombined || liveServerTranscriptRef.current.trim());
      const needsAudioBlobFallback = !hasFastLiveTranscript && !browserCombined;

      if (needsAudioBlobFallback && mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        const recorder = mediaRecorderRef.current;
        mimeType = (recorder.mimeType || 'audio/webm').split(';')[0] || 'audio/webm';
        await new Promise<void>((resolve) => {
          const safetyTimer = window.setTimeout(resolve, 420);
          const prevOnStop = recorder.onstop;
          recorder.onstop = (ev) => {
            window.clearTimeout(safetyTimer);
            if (prevOnStop) prevOnStop.call(recorder, ev);
            resolve();
          };
          try {
            if (typeof recorder.requestData === 'function') {
              recorder.requestData();
            }
            recorder.stop();
          } catch {
            window.clearTimeout(safetyTimer);
            resolve();
          }
        });
      }

      stopAllVoiceStreams();

      if (needsAudioBlobFallback && audioChunksRef.current.length > 0) {
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size > 64) {
          audioBase64 = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
            reader.onerror = () => resolve('');
            reader.readAsDataURL(blob);
          });
        }
      }

      const rawInput =
        liveWsCombined ||
        liveServerTranscriptRef.current.trim() ||
        browserCombined ||
        spokenDraftRef.current.trim();

      const elapsedMs = Date.now() - voiceStartTimeRef.current;
      const hasRecordedAudio = Boolean(audioBase64 && audioBase64.length > 2000);
      const detectedAudioSpeech = hasAnalyserActiveRef.current
        ? speechFramesRef.current >= 3 && peakRmsRef.current >= 0.014
        : hasRecordedAudio && elapsedMs > 500;
      const canSendAudioToStt = Boolean(audioBase64 && (detectedAudioSpeech || (hasRecordedAudio && elapsedMs > 700)));

      // Silence guard: skip empty recordings that have neither transcript text nor usable audio
      if (!rawInput && !canSendAudioToStt) {
        removeLiveVoiceAnchor();
        if (elapsedMs > 900) {
          setVoiceError('No speech detected.');
        }
        spokenDraftRef.current = '';
        liveServerTranscriptRef.current = '';
        liveWsFinalTextRef.current = '';
        liveWsInterimTextRef.current = '';
        liveWsHasSpeechRef.current = false;
        voiceFinalTextRef.current = '';
        voiceInterimTextRef.current = '';
        audioChunksRef.current = [];
        setHasLiveTranscript(false);
        setIsTranscribingOpen(false);
        return;
      }

      let finalPolishedText = sanitizeVoiceTranscriptResult(
        polishSpokenTranscript(rawInput),
        Boolean(rawInput),
      );
      let serverTranscribeError: string | null = null;

      // Commit instantly (0ms perceived lag) whenever live Gemini OR browser SpeechRecognition
      // already captured a transcript. Only hit /api/journal/transcribe for audio-only fallback.
      if (!rawInput && canSendAudioToStt) {
        const abortCtrl = new AbortController();
        const fetchTimer = window.setTimeout(() => abortCtrl.abort(), 18000);
        try {
          const resp = await fetch('/api/journal/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: abortCtrl.signal,
            body: JSON.stringify({
              audioBase64: canSendAudioToStt ? audioBase64 : undefined,
              mimeType,
              rawTranscript: rawInput,
            }),
          });
          if (resp.ok) {
            const data = (await resp.json()) as { text?: string; source?: string };
            const cleanedFromServer = sanitizeVoiceTranscriptResult(
              data.text || '',
              Boolean(rawInput),
            );
            if (cleanedFromServer) {
              finalPolishedText = cleanedFromServer;
            } else if (!rawInput) {
              finalPolishedText = '';
            }
          } else {
            const errData = (await resp.json().catch(() => ({}))) as { error?: string };
            serverTranscribeError =
              errData.error || 'Voice transcription service returned an error. Please try again.';
          }
        } catch {
          // fallback instantaneously to deterministic polishSpokenTranscript if browser draft exists
          if (!rawInput) {
            serverTranscribeError = 'Voice transcription timed out. Please try again.';
          }
        } finally {
          window.clearTimeout(fetchTimer);
        }
      }

      if (finalPolishedText) {
        insertDictatedTextIntoEditor(finalPolishedText);
      } else {
        removeLiveVoiceAnchor();
        if (serverTranscribeError) {
          setVoiceError(serverTranscribeError);
        } else if (elapsedMs > 900) {
          setVoiceError('No speech detected.');
        }
      }

      spokenDraftRef.current = '';
      liveServerTranscriptRef.current = '';
      liveWsFinalTextRef.current = '';
      liveWsInterimTextRef.current = '';
      liveWsHasSpeechRef.current = false;
      voiceFinalTextRef.current = '';
      voiceInterimTextRef.current = '';
      audioChunksRef.current = [];
      setHasLiveTranscript(false);
      setIsTranscribingOpen(false);
    } finally {
      voiceStoppingRef.current = false;
      setIsPolishingVoice(false);
    }
  }, [
    insertDictatedTextIntoEditor,
    isPolishingVoice,
    removeLiveVoiceAnchor,
    stopAllVoiceStreams,
  ]);

  useEffect(() => {
    if (!voiceControllerRef) return;
    voiceControllerRef.current = {
      start: startVoiceTranscribeSession,
      stopAndWrite: finishAndInsertVoiceTranscription,
      cancel: cancelVoiceTranscribeSession,
      subscribeLevels: subscribeVoiceLevels,
    };
    return () => {
      if (voiceControllerRef) {
        voiceControllerRef.current = null;
      }
    };
  }, [
    voiceControllerRef,
    startVoiceTranscribeSession,
    finishAndInsertVoiceTranscription,
    cancelVoiceTranscribeSession,
    subscribeVoiceLevels,
  ]);

  const paperClass =
    page.paperStyle === 'ruled'
      ? 'paper-ruled'
      : page.paperStyle === 'dotted'
        ? 'paper-dotted'
        : 'paper-blank';

  const cursorClass = effectiveReadOnly
    ? 'cursor-default'
    : toolMode === 'draw' || toolMode === 'shape'
      ? 'cursor-crosshair'
      : toolMode === 'eraser'
        ? 'cursor-cell'
        : 'cursor-text';

  const handwrittenDateText = page.entryDate ? formatHandwrittenDate(page.entryDate) : '';
  const isPageBookmarked = Boolean(page.bookmarkStyle && page.bookmarkStyle !== 'none');

  return (
    <div
      ref={containerRef}
      data-testid="page-canvas-surface"
      onPointerDown={handleCanvasPointerDown}
      onPointerMove={handleCanvasPointerMove}
      onPointerUp={handleCanvasPointerUp}
      onCopy={effectiveReadOnly ? (e) => e.preventDefault() : undefined}
      onCut={effectiveReadOnly ? (e) => e.preventDefault() : undefined}
      onDragStart={effectiveReadOnly ? (e) => e.preventDefault() : undefined}
      onContextMenu={isPublicReadOnly ? (e) => e.preventDefault() : undefined}
      style={{
        backgroundColor: page.pageColor || '#FAF7F2',
        userSelect: effectiveReadOnly ? 'none' : undefined,
        WebkitUserSelect: effectiveReadOnly ? 'none' : undefined,
      }}
      className={`relative w-full h-full select-none overflow-hidden flex flex-col ${cursorClass} ${
        !effectiveReadOnly && (toolMode === 'draw' || toolMode === 'eraser' || toolMode === 'shape')
          ? 'touch-none'
          : ''
      }`}
    >
      {/* Hidden Custom Color Input for Selected Text */}
      <input
        ref={customSelectionColorInputRef}
        type="color"
        value={selectionColorHex}
        className="sr-only"
        onChange={(e) => {
          const hex = e.target.value;
          setSelectionColorHex(hex);
          handleSelectionFormatCommand({ color: hex });
        }}
      />

      {/* Left Spiral Binding Gutter & Metallic Rings (Side-bound only; hidden on mobile <640px and hidden on top-bound notebooks) */}
      {bindingStyle !== 'top-bound' && (
        <div className="hidden sm:flex absolute left-0 top-0 bottom-0 w-10 bg-gradient-to-r from-[#D5CCB9]/75 via-[#E5DEC9]/45 to-transparent border-r border-[#DFD7C8] z-20 pointer-events-none flex-col justify-between py-10 items-start">
          {bindingStyle !== 'hardcover' &&
            Array.from({ length: 12 }).map((_, idx) => (
              <div key={idx} className="relative flex items-center -ml-1.5">
                {/* Metallic Bronze/Brass Spiral Ring */}
                <div
                  className="w-6 h-2 rounded-full z-10 shadow-xs"
                  style={{
                    background:
                      'linear-gradient(180deg, #C8A978 0%, #8A6B3F 55%, #533D20 100%)',
                    border: '1px solid rgba(45, 32, 18, 0.45)',
                  }}
                />
                {/* Dark Punched Binding Hole */}
                <div className="w-2.5 h-2.5 rounded-full bg-[#2E241D] -ml-1.5 shadow-inner" />
              </div>
            ))}
        </div>
      )}

      {/* Horizontal Top Spiral Binding Strip for Top-Bound Notepad */}
      {bindingStyle === 'top-bound' && (
        <div
          data-testid="top-bound-spiral-strip"
          className="flex absolute top-0 left-0 right-0 h-8 sm:h-10 bg-gradient-to-b from-[#D5CCB9]/75 via-[#E5DEC9]/45 to-transparent border-b border-[#DFD7C8] z-20 pointer-events-none justify-evenly items-start px-5 sm:px-10"
        >
          {Array.from({ length: 11 }).map((_, idx) => (
            <div key={idx} className="relative flex flex-col items-center -mt-1">
              <div
                className="w-2 h-5 sm:h-6 rounded-full z-10 shadow-xs"
                style={{
                  background:
                    'linear-gradient(90deg, #C8A978 0%, #8A6B3F 55%, #533D20 100%)',
                  border: '1px solid rgba(45, 32, 18, 0.45)',
                }}
              />
              <div className="w-2.5 h-2.5 rounded-full bg-[#2E241D] -mt-1.5 shadow-inner" />
            </div>
          ))}
        </div>
      )}

      {/* Top-Right Bookmark Ribbon & Customization Popover */}
      <div
        data-interactive-item="true"
        className="absolute top-0 right-2.5 sm:right-7 z-35 flex flex-col items-end no-print"
      >
        <button
          type="button"
          data-testid="page-bookmark-ribbon"
          onClick={(e) => {
            e.stopPropagation();
            if (effectiveReadOnly) return;
            const defaultColor = page.bookmarkColor || BOOKMARK_SWATCH_PALETTE[1].hex;
            const defaultTitle =
              page.bookmarkTitle || page.title || `Page ${page.pageNumber}`;
            if (!isPageBookmarked) {
              setBookmarkTitleDraft(defaultTitle);
              if (onSaveBookmark) {
                onSaveBookmark({
                  bookmarked: true,
                  title: defaultTitle,
                  color: defaultColor,
                });
              } else if (onToggleBookmark) {
                onToggleBookmark();
              } else {
                onUpdatePage(
                  {
                    ...page,
                    bookmarkStyle: 'satin',
                    bookmarkColor: defaultColor,
                    bookmarkTitle: defaultTitle,
                  },
                  true,
                );
              }
              setIsBookmarkPopoverOpen(true);
            } else {
              setBookmarkTitleDraft(page.bookmarkTitle || '');
              setIsBookmarkPopoverOpen((prev) => !prev);
            }
          }}
          aria-label={isPageBookmarked ? 'Customize page bookmark' : 'Bookmark this page'}
          title={isPageBookmarked ? page.bookmarkTitle || 'Bookmarked' : 'Bookmark'}
          className={`group flex flex-col items-center justify-start pt-1.5 transition-all duration-200 cursor-pointer focus:outline-none ${
            isPageBookmarked
              ? 'w-5 sm:w-7 h-12 sm:h-16 shadow-sm hover:h-14 sm:hover:h-18'
              : 'w-5 sm:w-7 h-8 sm:h-10 opacity-45 hover:opacity-95 hover:h-11 sm:hover:h-14'
          }`}
          style={{
            backgroundColor: isPageBookmarked
              ? page.bookmarkColor || BOOKMARK_SWATCH_PALETTE[1].hex
              : 'rgba(97, 123, 98, 0.45)',
            clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 80%, 0 100%)',
          }}
        >
          <span className="sr-only">Bookmark</span>
        </button>

        {!effectiveReadOnly && isPageBookmarked && isBookmarkPopoverOpen && (
          <div
            data-testid="bookmark-popover"
            onClick={(e) => e.stopPropagation()}
            className="mt-2 w-[264px] rounded-[18px] bg-[#FAF6F0] border border-[#DDD4C6] p-3.5 shadow-[0_14px_34px_rgba(36,26,18,0.18)] text-[#2C241E] space-y-3 z-50"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Bookmark className="w-4 h-4 text-[#2C241E]" strokeWidth={1.8} />
                <span className="text-[14px] font-bold tracking-tight text-[#2C241E]">
                  Bookmark
                </span>
              </div>
              <button
                type="button"
                data-testid="bookmark-done-btn"
                onClick={() => setIsBookmarkPopoverOpen(false)}
                className="text-[13px] font-medium text-[#6B5D52] hover:text-[#2C241E] transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>

            <input
              type="text"
              data-testid="bookmark-name-input"
              aria-label="Bookmark name"
              value={bookmarkTitleDraft}
              onChange={(e) => {
                const nextTitle = e.target.value;
                setBookmarkTitleDraft(nextTitle);
                const nextColor = page.bookmarkColor || BOOKMARK_SWATCH_PALETTE[1].hex;
                if (onSaveBookmark) {
                  onSaveBookmark({
                    bookmarked: true,
                    title: nextTitle,
                    color: nextColor,
                  });
                } else {
                  onUpdatePage({ ...page, bookmarkTitle: nextTitle }, false);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') {
                  e.preventDefault();
                  setIsBookmarkPopoverOpen(false);
                }
              }}
              placeholder="Bookmark name"
              className="w-full px-3 py-2 rounded-[10px] bg-[#FFFCF7] border border-[#C6BBAE] focus:border-[#524035] focus:outline-none text-[13.5px] text-[#2C241E]"
            />

            <div className="flex items-center justify-between px-1 py-0.5">
              {BOOKMARK_SWATCH_PALETTE.map((swatch) => {
                const activeColor = (
                  page.bookmarkColor || BOOKMARK_SWATCH_PALETTE[1].hex
                ).toLowerCase();
                const isSelected = activeColor === swatch.hex.toLowerCase();
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    data-testid={`bookmark-color-${swatch.label.toLowerCase()}`}
                    aria-label={swatch.label}
                    title={swatch.label}
                    onClick={() => {
                      const nextTitle = bookmarkTitleDraft;
                      if (onSaveBookmark) {
                        onSaveBookmark({
                          bookmarked: true,
                          title: nextTitle,
                          color: swatch.hex,
                        });
                      } else {
                        onUpdatePage(
                          {
                            ...page,
                            bookmarkStyle: 'satin',
                            bookmarkColor: swatch.hex,
                            bookmarkTitle: nextTitle,
                          },
                          true,
                        );
                      }
                    }}
                    className={`w-7 h-7 rounded-full transition-transform cursor-pointer ${
                      isSelected
                        ? 'scale-110 ring-2 ring-offset-2 ring-offset-[#FAF6F0] ring-[#524035]'
                        : 'hover:scale-105 border border-black/10'
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  />
                );
              })}
            </div>

            <button
              type="button"
              data-testid="bookmark-remove-btn"
              onClick={() => {
                setIsBookmarkPopoverOpen(false);
                if (onSaveBookmark) {
                  onSaveBookmark({
                    bookmarked: false,
                    title: '',
                    color: '',
                  });
                } else if (onToggleBookmark) {
                  onToggleBookmark();
                } else {
                  onUpdatePage(
                    {
                      ...page,
                      bookmarkStyle: 'none',
                      bookmarkColor: '',
                      bookmarkTitle: '',
                    },
                    true,
                  );
                }
              }}
              className="w-full py-2 rounded-[10px] border border-[#E6B3AE] bg-transparent hover:bg-[#C8342A]/8 text-[#C8342A] text-[13px] font-semibold transition-colors cursor-pointer"
            >
              Remove
            </button>
          </div>
        )}
      </div>

      {/* Active Freehand Shape Mode Banner */}
      {!isReadMode && toolMode === 'shape' && (
        <div
          data-interactive-item="true"
          className="absolute top-2.5 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-[#2C241E] text-[#FAF6F0] text-xs font-medium shadow-lg border border-[#D6C3AE]/40 no-print"
        >
          <Shapes className="w-3.5 h-3.5 text-[#E5C888]" />
          <span>{penConfig.activeShapeKind || 'rectangle'}</span>
          <button
            type="button"
            onClick={() => onSelectToolMode('write')}
            className="ml-1 px-2 py-0.5 rounded-full bg-[#FAF6F0] text-[#2C241E] text-[11px] font-semibold hover:bg-[#EFE6D8] cursor-pointer"
          >
            Done
          </button>
        </div>
      )}

      {/* Per-Selection Floating Formatting Bar (Anchored cleanly around selected text + Highlighter swatches) */}
      {!isReadMode && toolMode === 'write' && hasActiveSelection && (
        <div
          ref={toolbarRef}
          data-interactive-item="true"
          data-testid="floating-selection-toolbar"
          onMouseDown={(e) => e.preventDefault()}
          style={
            toolbarCoords
              ? {
                  top: `${toolbarCoords.top}px`,
                  left: `${toolbarCoords.left}px`,
                  transform: 'translateX(-50%)',
                }
              : {
                  top: '8px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                }
          }
          className="absolute z-45 flex flex-wrap items-center justify-center gap-0.5 px-2 py-1 rounded-[12px] bg-[#2C241E] text-[#FAF6F0] shadow-2xl border border-[#D6C3AE]/45 w-max max-w-[calc(100%-20px)] no-print"
        >
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleSelectionFormatCommand({ bold: true });
            }}
            aria-label="Bold"
            title="Bold (Ctrl+B)"
            className="p-1.5 rounded-[6px] hover:bg-white/15 cursor-pointer"
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleSelectionFormatCommand({ italic: true });
            }}
            aria-label="Italic"
            title="Italic (Ctrl+I)"
            className="p-1.5 rounded-[6px] hover:bg-white/15 cursor-pointer"
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleSelectionFormatCommand({ underline: true });
            }}
            aria-label="Underline"
            title="Underline (Ctrl+U)"
            className="p-1.5 rounded-[6px] hover:bg-white/15 cursor-pointer"
          >
            <Underline className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-testid="selection-strikethrough-btn"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleSelectionFormatCommand({ strikethrough: true });
            }}
            aria-label="Strikethrough"
            title="Strikethrough"
            className="p-1.5 rounded-[6px] hover:bg-white/15 cursor-pointer"
          >
            <Strikethrough className="w-3.5 h-3.5" />
          </button>

          {/* Highlighter Toggle + 4 Pastel Swatches Picker */}
          <div className="relative flex items-center bg-[#3D322A] rounded-[6px] border border-white/15 mx-0.5">
            <button
              type="button"
              data-testid="selection-highlight-btn"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleSelectionFormatCommand({ highlightColor: activeHighlightColor });
              }}
              aria-label="Highlight text"
              title="Highlight"
              className="p-1.5 hover:bg-white/15 rounded-l-[6px] cursor-pointer flex items-center gap-1"
            >
              <Highlighter className="w-3.5 h-3.5" />
              <span
                className="w-2.5 h-2.5 rounded-full border border-white/40"
                style={{ backgroundColor: activeHighlightColor }}
              />
            </button>
            <button
              type="button"
              data-testid="selection-highlight-picker-btn"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setOpenDropdown((prev) => (prev === 'highlight' ? null : 'highlight'));
              }}
              aria-label="Choose highlight color"
              title="Highlight colors"
              className="px-1 py-1.5 hover:bg-white/15 rounded-r-[6px] border-l border-white/10 cursor-pointer"
            >
              <ChevronDown className="w-2.5 h-2.5 opacity-80" />
            </button>

            {openDropdown === 'highlight' && (
              <div
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                className="absolute top-full left-0 mt-1.5 rounded-xl bg-[#2C241E] border border-[#D6C3AE]/40 shadow-2xl p-2 z-50 flex items-center gap-1.5"
              >
                {PAGE_HIGHLIGHT_SWATCHES.map((sw) => (
                  <button
                    key={sw.id}
                    type="button"
                    data-testid={`highlight-swatch-${sw.id}`}
                    title={sw.label}
                    aria-label={`Highlight ${sw.label}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setActiveHighlightColor(sw.color);
                      handleSelectionFormatCommand({ highlightColor: sw.color });
                      setOpenDropdown(null);
                    }}
                    className={`w-6 h-6 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                      activeHighlightColor === sw.color
                        ? 'ring-2 ring-[#E5C888] border-white'
                        : 'border-white/40'
                    }`}
                    style={{ backgroundColor: sw.color }}
                  />
                ))}
                <button
                  type="button"
                  data-testid="highlight-clear-btn"
                  title="Remove highlight"
                  aria-label="Remove highlight"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleSelectionFormatCommand({ highlightColor: 'transparent' });
                    setOpenDropdown(null);
                  }}
                  className="w-6 h-6 rounded-full border border-white/25 bg-[#3D322A] hover:bg-white/15 text-[#FAF6F0] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="selection-checklist-btn"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleSelectionFormatCommand({ insertChecklist: true });
            }}
            aria-label="Insert Checklist"
            title="Insert Checklist"
            className="p-1.5 rounded-[6px] hover:bg-white/15 cursor-pointer"
          >
            <CheckSquare className="w-3.5 h-3.5" />
          </button>

          <div className="w-[1px] h-4 bg-white/20 mx-0.5" />

          {/* Font Popover */}
          <div className="relative">
            <button
              type="button"
              data-testid="selection-font-dropdown-btn"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setOpenDropdown((prev) => (prev === 'font' ? null : 'font'));
              }}
              style={{
                fontFamily:
                  selectionFontLabel && selectionFontLabel !== 'Font'
                    ? `"${
                        FONT_OPTIONS.find((f) => f.label === selectionFontLabel)?.name ||
                        selectionFontLabel
                      }", cursive, serif`
                    : undefined,
              }}
              className="bg-[#3D322A] hover:bg-[#4B3E34] text-[#FAF6F0] text-xs px-2.5 py-1 rounded-[6px] border border-white/15 flex items-center gap-1 cursor-pointer"
            >
              <Type className="w-3 h-3 opacity-80" />
              <span className="max-w-[78px] truncate">{selectionFontLabel}</span>
              <ChevronDown className="w-3 h-3 opacity-70" />
            </button>

            {openDropdown === 'font' && (
              <div
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                className="absolute top-full left-0 mt-1.5 w-48 max-w-[calc(100vw-48px)] rounded-xl bg-[#2C241E] border border-[#D6C3AE]/40 shadow-2xl py-1 z-50"
              >
                {FONT_OPTIONS.map((f) => (
                  <button
                    key={f.name}
                    type="button"
                    data-testid={`select-font-${f.label.toLowerCase()}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handleSelectionFormatCommand({ fontFamily: f.name });
                      setOpenDropdown(null);
                    }}
                    style={{ fontFamily: `"${f.name}", cursive, serif` }}
                    className="w-full px-3 py-1.5 text-left text-base text-[#FAF6F0] hover:bg-white/15 flex items-center justify-between cursor-pointer"
                  >
                    <span>{f.name}</span>
                    <span className="text-xs opacity-60">Aa</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Font Size Controls */}
          <div className="relative flex items-center bg-[#3D322A] rounded-[6px] border border-white/15">
            <button
              type="button"
              aria-label="Decrease font size"
              title="Decrease size"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const next = Math.max(12, selectionSizePx - 2);
                handleSelectionFormatCommand({ fontSize: next });
              }}
              className="px-1.5 py-1 hover:bg-white/15 rounded-l-[6px] cursor-pointer"
            >
              <Minus className="w-3 h-3" />
            </button>
            <button
              type="button"
              data-testid="selection-size-dropdown-btn"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setOpenDropdown((prev) => (prev === 'size' ? null : 'size'));
              }}
              className="px-2 py-1 text-xs font-mono text-[#FAF6F0] hover:bg-white/10 flex items-center gap-0.5 cursor-pointer"
            >
              <span>{selectionSizePx}px</span>
              <ChevronDown className="w-2.5 h-2.5 opacity-70" />
            </button>
            <button
              type="button"
              aria-label="Increase font size"
              title="Increase size"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const next = Math.min(64, selectionSizePx + 2);
                handleSelectionFormatCommand({ fontSize: next });
              }}
              className="px-1.5 py-1 hover:bg-white/15 rounded-r-[6px] cursor-pointer"
            >
              <Plus className="w-3 h-3" />
            </button>

            {openDropdown === 'size' && (
              <div
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                className="absolute top-full left-0 mt-1.5 w-28 rounded-xl bg-[#2C241E] border border-[#D6C3AE]/40 shadow-2xl py-1 z-50"
              >
                {SIZE_OPTIONS.map((opt) => (
                  <button
                    key={opt.size}
                    type="button"
                    data-testid={`select-size-${opt.size}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handleSelectionFormatCommand({ fontSize: opt.size });
                      setOpenDropdown(null);
                    }}
                    className={`w-full px-3 py-1.5 text-left text-xs text-[#FAF6F0] hover:bg-white/15 flex items-center justify-between cursor-pointer ${
                      selectionSizePx === opt.size ? 'bg-white/15 font-semibold' : ''
                    }`}
                  >
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Ink Swatches + Custom Color Picker */}
          <div className="relative flex items-center gap-1 px-1">
            {INK_PALETTE.slice(0, 5).map((ink) => (
              <button
                key={ink.id}
                type="button"
                aria-label={`Ink ${ink.label}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleSelectionFormatCommand({ color: ink.hex });
                }}
                title={ink.label}
                className="w-4 h-4 rounded-full border border-white/40 hover:scale-110 transition-transform cursor-pointer"
                style={{ backgroundColor: ink.hex }}
              />
            ))}

            <button
              type="button"
              data-testid="selection-custom-color-btn"
              aria-label="Custom text color"
              title="Custom Color"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setOpenDropdown((prev) => (prev === 'color' ? null : 'color'));
              }}
              className="w-4.5 h-4.5 rounded-full border border-white/60 hover:scale-110 transition-transform cursor-pointer flex items-center justify-center"
              style={{
                background:
                  'conic-gradient(#e63946, #f4a261, #e9c46a, #2a9d8f, #457b9d, #9b5de5, #e63946)',
              }}
            />

            {openDropdown === 'color' && (
              <div
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                className="absolute top-full right-0 mt-1.5 w-48 max-w-[calc(100vw-48px)] rounded-xl bg-[#2C241E] border border-[#D6C3AE]/40 shadow-2xl p-2.5 z-50 space-y-2"
              >
                <div className="grid grid-cols-5 gap-1.5">
                  {INK_PALETTE.map((ink) => (
                    <button
                      key={ink.id}
                      type="button"
                      title={ink.label}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleSelectionFormatCommand({ color: ink.hex });
                        setOpenDropdown(null);
                      }}
                      className="w-7 h-7 rounded-lg border border-white/30 hover:scale-105 transition-transform cursor-pointer"
                      style={{ backgroundColor: ink.hex }}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    customSelectionColorInputRef.current?.click();
                  }}
                  className="w-full py-1.5 px-2.5 rounded-lg bg-[#3D322A] hover:bg-[#4E4036] text-[#FAF6F0] text-xs font-medium flex items-center justify-center gap-1.5 border border-white/15 cursor-pointer"
                >
                  <Palette className="w-3.5 h-3.5" />
                  <span>Custom Color</span>
                </button>
              </div>
            )}
          </div>

          <div className="w-[1px] h-4 bg-white/20 mx-0.5" />

          <button
            type="button"
            aria-label="Align Left"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleSelectionFormatCommand({ align: 'left' });
            }}
            title="Align Left"
            className="p-1.5 rounded-[6px] hover:bg-white/15 cursor-pointer"
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Align Center"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleSelectionFormatCommand({ align: 'center' });
            }}
            title="Align Center"
            className="p-1.5 rounded-[6px] hover:bg-white/15 cursor-pointer"
          >
            <AlignCenter className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Align Right"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleSelectionFormatCommand({ align: 'right' });
            }}
            title="Align Right"
            className="p-1.5 rounded-[6px] hover:bg-white/15 cursor-pointer"
          >
            <AlignRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Physical Notebook Page Header */}
      <div
        data-interactive-item="true"
        className={`relative z-30 border-b border-[#E0D8CA] shrink-0 ${
          bindingStyle === 'top-bound'
            ? 'pt-9 pb-2 px-4 sm:pt-11 sm:pb-3 sm:px-12'
            : 'pt-3.5 pb-2 px-4 sm:pt-8 sm:pb-3 sm:pl-20 sm:pr-14'
        }`}
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between sm:gap-8">
          {/* Left Underlined Title Input (Auto-growing multiline to prevent clipping) */}
          <div className="flex-1 border-b border-[#8C7A6B]/45 pb-1 min-w-0 pr-6 sm:pr-0">
            <textarea
              ref={titleTextareaRef}
              rows={1}
              value={page.title}
              readOnly={effectiveReadOnly}
              tabIndex={effectiveReadOnly ? -1 : undefined}
              onCopy={effectiveReadOnly ? (e) => e.preventDefault() : undefined}
              onCut={effectiveReadOnly ? (e) => e.preventDefault() : undefined}
              onDragStart={effectiveReadOnly ? (e) => e.preventDefault() : undefined}
              onContextMenu={effectiveReadOnly ? (e) => e.preventDefault() : undefined}
              onChange={(e) => {
                if (effectiveReadOnly) return;
                const sanitizedSingleParagraph = e.target.value.replace(/\r?\n/g, ' ');
                handleTitleChange(sanitizedSingleParagraph);
              }}
              onKeyDown={(e) => {
                if (effectiveReadOnly) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  richEditorRef.current?.focus();
                }
              }}
              placeholder="Title"
              aria-label="Page title"
              style={{
                fontFamily: docState.fontFamily || 'Caveat',
                color: docState.color || '#2C241E',
                userSelect: effectiveReadOnly ? 'none' : undefined,
                WebkitUserSelect: effectiveReadOnly ? 'none' : undefined,
              }}
              className={`block w-full bg-transparent text-xl sm:text-[30px] leading-tight font-semibold placeholder:text-[#6B5D52]/32 focus:outline-none tracking-tight resize-none overflow-hidden break-words ${
                effectiveReadOnly ? 'select-none cursor-default' : ''
              }`}
            />
          </div>

          {/* Right Underlined DATE Section */}
          <div className="flex items-end justify-end shrink-0">
            <div className="relative w-44 sm:w-54 border-b border-[#8C7A6B]/45 pb-1 flex items-baseline justify-between gap-2 shrink-0">
              <span className="text-[10px] font-sans font-medium tracking-[0.14em] text-[#8C7A6B]/75 uppercase select-none">
                DATE
              </span>

              <button
                type="button"
                data-testid="page-date-picker-btn"
                disabled={effectiveReadOnly}
                onClick={(e) => {
                  e.stopPropagation();
                  if (effectiveReadOnly) return;
                  if (!isDatePickerOpen && page.entryDate) {
                    const parts = page.entryDate.split('-');
                    const y = parseInt(parts[0], 10);
                    const m = parseInt(parts[1], 10);
                    if (Number.isFinite(y)) setPickerYear(y);
                    if (Number.isFinite(m) && m >= 1 && m <= 12) setPickerMonth(m - 1);
                  }
                  setIsDatePickerOpen((prev) => !prev);
                }}
                title={effectiveReadOnly ? undefined : 'Date'}
                className={`flex items-baseline gap-2 px-1 py-0.5 rounded-[4px] transition-colors ${
                  effectiveReadOnly ? 'cursor-default' : 'hover:bg-[#524035]/8 cursor-pointer'
                }`}
              >
                <span
                  data-testid="handwritten-date-display"
                  style={{ fontFamily: 'var(--font-hand-caveat)' }}
                  className={`text-base sm:text-[21px] leading-none whitespace-nowrap ${
                    handwrittenDateText
                      ? 'text-[#2C241E] font-semibold'
                      : 'text-[#6B5D52]/40 italic'
                  }`}
                >
                  {handwrittenDateText || (isDailyJournal ? 'Nov 8, 2026' : 'Date')}
                </span>
                <Calendar className="w-3.5 h-3.5 text-[#8C7A6B]/70 shrink-0 self-center" />
              </button>

              {/* Interactive Calendar Date Popover */}
              {isDatePickerOpen && !effectiveReadOnly && (
                <div
                  data-testid="page-date-popover"
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 top-full mt-2 w-[min(256px,calc(100vw-32px))] sm:w-64 rounded-[14px] bg-[#FAF6F0] text-[#2C241E] border border-[#524035]/25 shadow-2xl p-3.5 z-50 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      aria-label="Previous month"
                      onClick={() => {
                        if (pickerMonth === 0) {
                          setPickerMonth(11);
                          setPickerYear((y) => y - 1);
                        } else {
                          setPickerMonth((m) => m - 1);
                        }
                      }}
                      className="p-1 rounded-lg hover:bg-[#524035]/10 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <div className="text-xs font-semibold">
                      {SHORT_MONTHS[pickerMonth]} {pickerYear}
                    </div>
                    <button
                      type="button"
                      aria-label="Next month"
                      onClick={() => {
                        if (pickerMonth === 11) {
                          setPickerMonth(0);
                          setPickerYear((y) => y + 1);
                        } else {
                          setPickerMonth((m) => m + 1);
                        }
                      }}
                      className="p-1 rounded-lg hover:bg-[#524035]/10 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-7 gap-0.5 text-center text-[10px] font-mono text-[#6B5D52]">
                    {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
                      <div key={d}>{d}</div>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-1">
                    {pickerDays.map((cell) => {
                      if (cell.day === null) {
                        return <div key={cell.dateStr} className="h-7" />;
                      }
                      const isSelected = page.entryDate === cell.dateStr;
                      return (
                        <button
                          key={cell.dateStr}
                          type="button"
                          data-testid={`pick-date-${cell.dateStr}`}
                          onClick={() => {
                            handleDateChange(cell.dateStr);
                            setIsDatePickerOpen(false);
                          }}
                          className={`h-7 rounded-md text-xs font-mono flex items-center justify-center transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#524035] text-[#FAF6F0] font-bold'
                              : 'hover:bg-[#524035]/12 text-[#2C241E]'
                          }`}
                        >
                          {cell.day}
                        </button>
                      );
                    })}
                  </div>

                  <div className="pt-2 border-t border-[#524035]/15 flex items-center justify-between gap-2">
                    <input
                      type="date"
                      aria-label="Direct date input"
                      value={page.entryDate || ''}
                      onChange={(e) => {
                        if (e.target.value) {
                          handleDateChange(e.target.value);
                          setIsDatePickerOpen(false);
                        }
                      }}
                      className="px-2 py-1 rounded-md bg-white border border-[#524035]/20 text-[11px] font-mono text-[#2C241E]"
                    />
                    <button
                      type="button"
                      data-testid="pick-date-today-btn"
                      onClick={() => {
                        const todayIso = getLocalDateIso();
                        handleDateChange(todayIso);
                        setIsDatePickerOpen(false);
                      }}
                      className="px-2.5 py-1 rounded-md bg-[#524035] text-[#FAF6F0] text-[11px] font-medium cursor-pointer"
                    >
                      Today
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

      </div>

      {/* Ruled Body Area: Full-Width Lines on Mobile (<640px) & Top-Bound; Classic Left Margin on Side-Bound PC */}
      <div
        data-interactive-item={toolMode === 'write' && !effectiveReadOnly ? 'true' : undefined}
        className={`relative z-15 flex-1 flex flex-col pt-[5px] pb-[36px] overflow-y-auto ${
          bindingStyle === 'top-bound' ? 'px-4 sm:px-12' : 'px-4 sm:pl-20 sm:pr-12'
        } ${paperClass} ${
          toolMode === 'write' && !effectiveReadOnly ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        {/* Continuous Subtle Vertical Margin Line inside the Ruled Body (Side-bound PC sm+ only) */}
        {page.paperStyle !== 'blank' && bindingStyle !== 'top-bound' && (
          <div
            aria-hidden="true"
            className="hidden sm:block absolute top-0 bottom-0 sm:left-16 w-[1px] bg-[#E2DBD0] pointer-events-none z-10"
          />
        )}

        <div
          ref={richEditorRef}
          data-testid="page-document-editor"
          contentEditable={!effectiveReadOnly && toolMode === 'write'}
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="Notebook page content"
          onKeyDown={handleEditorKeyDown}
          onPaste={handleEditorPaste}
          onInput={() => commitRichEditorChange(false)}
          onBlur={() => commitRichEditorChange(true)}
          onMouseUp={captureCurrentSelection}
          onKeyUp={captureCurrentSelection}
          onTouchEnd={captureCurrentSelection}
          onContextMenu={captureCurrentSelection}
          onCopy={effectiveReadOnly ? (e) => e.preventDefault() : undefined}
          onCut={effectiveReadOnly ? (e) => e.preventDefault() : undefined}
          onDragStart={effectiveReadOnly ? (e) => e.preventDefault() : undefined}
          style={{
            fontFamily: docState.fontFamily || 'Caveat',
            fontSize: `${docState.fontSize || 24}px`,
            color: docState.color || '#2C2623',
            textDecoration: docState.underlined ? 'underline' : 'none',
            textAlign: docState.align || 'left',
            lineHeight: '36px',
            userSelect: effectiveReadOnly ? 'none' : 'text',
            WebkitUserSelect: effectiveReadOnly ? 'none' : 'text',
          }}
          className={`daybook-page-editor w-full flex-1 bg-transparent focus:outline-none border-none break-words whitespace-pre-wrap empty:before:content-[attr(data-placeholder)] empty:before:text-[#6B5D52]/30 ${
            effectiveReadOnly ? 'select-none' : 'select-text'
          }`}
          data-placeholder={effectiveReadOnly ? '' : 'Start writing...'}
        />
      </div>

      {/* Placed Geometric Shapes Layer */}
      <div className="absolute inset-0 z-25 pointer-events-none">
        {shapes.map((shape) => {
          const isSelected = !isReadMode && selectedShapeId === shape.id;
          return (
            <div
              key={shape.id}
              data-interactive-item={!isReadMode ? 'true' : undefined}
              data-testid={`placed-shape-${shape.id}`}
              style={{
                left: `${shape.x}%`,
                top: `${shape.y}%`,
                width: `${shape.width}%`,
                height: `${shape.height}%`,
                transform: `rotate(${shape.rotation}deg)`,
              }}
              onClick={(e) => {
                if (isReadMode) return;
                e.stopPropagation();
                setSelectedShapeId(shape.id);
                setSelectedPhotoId(null);
              }}
              onPointerDown={(e) => {
                if (isReadMode) return;
                if ((e.target as HTMLElement).closest('button')) return;
                e.stopPropagation();
                setSelectedShapeId(shape.id);
                setSelectedPhotoId(null);
                setDragState({
                  kind: 'shape-move',
                  id: shape.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: shape.x,
                  origY: shape.y,
                  origW: shape.width,
                  origH: shape.height,
                  origRot: shape.rotation,
                });
              }}
              className={`absolute transition-shadow ${
                isReadMode
                  ? 'pointer-events-none'
                  : 'pointer-events-auto cursor-grab active:cursor-grabbing'
              } ${isSelected ? 'ring-2 ring-[#524035] rounded-[4px]' : ''}`}
            >
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="w-full h-full overflow-visible"
              >
                {renderShapeSvgElement(shape)}
              </svg>

              {isSelected && (
                <>
                  <div className="absolute -top-10 left-1/2 -translate-x-1/2 flex items-center gap-1 bg-[#2C241E] text-[#FAF6F0] px-2 py-1 rounded-[6px] shadow-md z-30 whitespace-nowrap">
                    {INK_PALETTE.slice(0, 5).map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateSelectedShape(shape.id, {
                            color: sw.hex,
                            fillColor:
                              shape.fillColor !== 'transparent' ? `${sw.hex}1F` : 'transparent',
                          });
                        }}
                        className="w-3.5 h-3.5 rounded-full border border-white/40 cursor-pointer"
                        style={{ backgroundColor: sw.hex }}
                      />
                    ))}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateSelectedShape(shape.id, {
                          fillColor:
                            shape.fillColor === 'transparent'
                              ? `${shape.color}1F`
                              : 'transparent',
                        });
                      }}
                      title="Fill"
                      className="px-1.5 py-0.5 text-[10px] rounded hover:bg-white/15 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateSelectedShape(shape.id, { dashed: !shape.dashed });
                      }}
                      title="Dashed"
                      className="px-1.5 py-0.5 text-[10px] font-mono rounded hover:bg-white/15 cursor-pointer"
                    >
                      --
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteSelectedShape(shape.id);
                      }}
                      title="Delete"
                      className="p-1 rounded hover:bg-[#9C3D35] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>

                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setDragState({
                        kind: 'shape-resize',
                        id: shape.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: shape.x,
                        origY: shape.y,
                        origW: shape.width,
                        origH: shape.height,
                        origRot: shape.rotation,
                      });
                    }}
                    title="Resize"
                    className="absolute -bottom-2 -right-2 w-4 h-4 rounded-full bg-[#524035] border-2 border-[#FAF6F0] shadow cursor-nwse-resize"
                  />
                </>
              )}
            </div>
          );
        })}

        {draftShape && (
          <div
            style={{
              left: `${Math.min(draftShape.startX, draftShape.curX)}%`,
              top: `${Math.min(draftShape.startY, draftShape.curY)}%`,
              width: `${Math.max(2, Math.abs(draftShape.curX - draftShape.startX))}%`,
              height: `${Math.max(2, Math.abs(draftShape.curY - draftShape.startY))}%`,
            }}
            className="absolute border border-dashed border-[#524035]/60 pointer-events-none"
          >
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="w-full h-full">
              {renderShapeSvgElement({
                id: 'draft',
                kind: draftShape.kind,
                x: 0,
                y: 0,
                width: 100,
                height: 100,
                color: penConfig.color || '#2C2623',
                fillColor: penConfig.shapeFilled ? `${penConfig.color || '#2C2623'}1F` : 'transparent',
                strokeWidth: 2.5,
                dashed: Boolean(penConfig.shapeDashed),
                rotation: 0,
                layerOrder: 99,
                createdAt: 0,
              })}
            </svg>
          </div>
        )}
      </div>

      {/* Freehand Ink Strokes 2D Canvas */}
      <canvas
        ref={canvasRef}
        width={LOGICAL_WIDTH}
        height={LOGICAL_HEIGHT}
        className="absolute inset-0 w-full h-full pointer-events-none z-20"
      />

      {/* Freeform Scrapbook Photos Layer */}
      <div className="absolute inset-0 z-30 pointer-events-none">
        {(page.photos || []).map((photo) => {
          const isSelected = !isReadMode && selectedPhotoId === photo.id;
          return (
            <div
              key={photo.id}
              data-interactive-item={!isReadMode ? 'true' : undefined}
              data-testid={`placed-photo-${photo.id}`}
              style={{
                left: `${photo.x}%`,
                top: `${photo.y}%`,
                width: `${photo.width}%`,
                transform: `rotate(${photo.rotation}deg)`,
              }}
              onClick={(e) => {
                if (isReadMode) return;
                e.stopPropagation();
                setSelectedPhotoId(photo.id);
                setSelectedShapeId(null);
              }}
              onPointerDown={(e) => {
                if (isReadMode) return;
                if ((e.target as HTMLElement).closest('button, input')) return;
                e.stopPropagation();
                setSelectedPhotoId(photo.id);
                setSelectedShapeId(null);
                setDragState({
                  kind: 'photo-move',
                  id: photo.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: photo.x,
                  origY: photo.y,
                  origW: photo.width,
                  origH: 0,
                  origRot: photo.rotation,
                });
              }}
              className={`absolute transition-shadow ${
                isReadMode
                  ? 'pointer-events-none'
                  : 'pointer-events-auto cursor-grab active:cursor-grabbing'
              } ${
                photo.hasBorder
                  ? 'bg-[#FAF7F2] p-2.5 pb-6 rounded-[4px] shadow-md border border-[#524035]/15'
                  : 'rounded-[4px] shadow-sm'
              } ${isSelected ? 'ring-2 ring-[#524035]' : ''}`}
            >
              {photo.hasTape && (
                <div
                  className="absolute -top-2.5 left-1/2 -translate-x-1/2 w-16 h-5 opacity-80 shadow-2xs pointer-events-none rotate-[-2deg]"
                  style={{
                    backgroundColor: photo.tapeColor || '#E4D5B7',
                    clipPath: 'polygon(4% 0%, 96% 2%, 100% 98%, 0% 96%)',
                  }}
                />
              )}

              <img
                src={photo.dataUrl}
                alt={photo.caption || 'Journal photograph'}
                draggable={false}
                className="w-full h-auto block rounded-[2px] select-none pointer-events-none"
              />

              {(photo.hasBorder || photo.caption) && (
                <input
                  type="text"
                  value={photo.caption}
                  readOnly={isReadMode}
                  onChange={(e) => updateSelectedPhoto(photo.id, { caption: e.target.value })}
                  placeholder={isReadMode ? '' : 'Caption...'}
                  style={{ fontFamily: 'var(--font-hand-caveat)' }}
                  className="mt-1.5 w-full bg-transparent text-center text-xs sm:text-base text-[#2C241E] placeholder:text-[#6B5D52]/40 focus:outline-none"
                />
              )}

              {isSelected && (
                <div className="absolute -top-10 left-1/2 -translate-x-1/2 flex items-center gap-1 bg-[#2C241E] text-[#FAF6F0] px-2 py-1 rounded-[6px] shadow-md z-30 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      updateSelectedPhoto(photo.id, { hasTape: !photo.hasTape });
                    }}
                    title="Tape"
                    className={`p-1 rounded cursor-pointer ${
                      photo.hasTape ? 'bg-white/20' : 'hover:bg-white/10'
                    }`}
                  >
                    <Sticker className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      updateSelectedPhoto(photo.id, { hasBorder: !photo.hasBorder });
                    }}
                    title="Frame"
                    className={`p-1 rounded cursor-pointer ${
                      photo.hasBorder ? 'bg-white/20' : 'hover:bg-white/10'
                    }`}
                  >
                    <Frame className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setDragState({
                        kind: 'photo-rotate',
                        id: photo.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: photo.x,
                        origY: photo.y,
                        origW: photo.width,
                        origH: 0,
                        origRot: photo.rotation,
                      });
                    }}
                    title="Rotate"
                    className="p-1 rounded hover:bg-white/10 cursor-ew-resize"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteSelectedPhoto(photo.id);
                    }}
                    title="Delete"
                    className="p-1 rounded hover:bg-[#9C3D35] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {isSelected && (
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDragState({
                      kind: 'photo-resize',
                      id: photo.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: photo.x,
                      origY: photo.y,
                      origW: photo.width,
                      origH: 0,
                      origRot: photo.rotation,
                    });
                  }}
                  title="Resize"
                  className="absolute -bottom-2 -right-2 w-4 h-4 rounded-full bg-[#524035] border-2 border-[#FAF6F0] shadow cursor-nwse-resize"
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom Corner Page Number Footer */}
      <div className="relative z-10 px-4 sm:px-10 py-2.5 flex items-center justify-end text-[11px] font-mono text-[#6B5D52]/65 pointer-events-none shrink-0">
        <span>{page.pageNumber}</span>
      </div>
    </div>
  );
};
