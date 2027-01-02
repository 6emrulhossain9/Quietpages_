import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  CheckSquare,
  Circle,
  Diamond,
  Eraser,
  Feather,
  Highlighter,
  Image as ImageIcon,
  Italic,
  Mic,
  Minus,
  MoveRight,
  Palette,
  Pencil,
  PenTool,
  Plus,
  Shapes,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Strikethrough,
  TextSelect,
  Trash2,
  Type,
  Underline,
  Upload,
} from 'lucide-react';
import type {
  ActiveToolMode,
  PenConfig,
  PenInstrumentType,
  ShapeKind,
} from '../types/journal';
import {
  computeRadialRingLayout,
  type PageDocumentState,
} from '../utils/journalLogic';

export type RadialSpokeId = 'write' | 'draw' | 'shape' | 'page' | 'photo' | 'eraser';

interface RadialMenuOrigin {
  x: number;
  y: number;
}

export interface SelectionFormatCommand {
  fontFamily?: string;
  color?: string;
  highlightColor?: string;
  fontSize?: number;
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  insertChecklist?: boolean;
}

interface PenBoxTrayProps {
  radialOrigin: RadialMenuOrigin | null;
  isReadMode: boolean;
  toolMode: ActiveToolMode;
  penConfig: PenConfig;
  pageDocState: PageDocumentState;
  onCloseRadial: () => void;
  onChangeToolMode: (mode: ActiveToolMode) => void;
  onChangePenConfig: (patch: Partial<PenConfig>) => void;
  onUpdatePageDocStyle: (patch: Partial<PageDocumentState>) => void;
  onApplySelectionFormat?: (cmd: SelectionFormatCommand) => boolean;
  onAddShapeToPage: (kind: ShapeKind) => void;
  onClearPageStrokes: () => void;
  onClearPageShapes: () => void;
  onUploadPhotoFile: (file: File) => void;
  onInsertStudioPhoto: (preset: 'sunset' | 'daisies' | 'windowCat' | 'botanical') => void;
  isTranscribing?: boolean;
  onStartTranscribe?: () => void;
  voiceLanguageLabel?: string;
}

interface SubMenuItem {
  id: string;
  label: string;
  icon?: React.FC<{ className?: string }>;
  swatchColor?: string;
  fontFamily?: string;
  isCustomRainbow?: boolean;
  isActive?: boolean;
  hasChildren?: boolean;
  onSelect: () => void;
}

export const INK_PALETTE = [
  { id: 'ink-black', label: 'Espresso', hex: '#2C2623' },
  { id: 'ink-indigo', label: 'Indigo', hex: '#3B4D7A' },
  { id: 'ink-violet', label: 'Violet', hex: '#5B3E85' },
  { id: 'ink-red', label: 'Carmine', hex: '#9C3D35' },
  { id: 'ink-sage', label: 'Sage', hex: '#48704C' },
  { id: 'ink-rose', label: 'Rose', hex: '#B85466' },
  { id: 'ink-ochre', label: 'Ochre', hex: '#B87624' },
  { id: 'ink-teal', label: 'Teal', hex: '#28666E' },
  { id: 'ink-sepia', label: 'Sepia', hex: '#6E4730' },
  { id: 'ink-slate', label: 'Slate', hex: '#4A5568' },
];

export const HANDWRITING_FONTS = [
  { id: 'font-caveat', name: 'Caveat', label: 'Caveat' },
  { id: 'font-kalam', name: 'Kalam', label: 'Kalam' },
  { id: 'font-patrick', name: 'Patrick Hand', label: 'Patrick' },
  { id: 'font-dancing', name: 'Dancing Script', label: 'Dancing' },
  { id: 'font-indie', name: 'Indie Flower', label: 'Indie' },
  { id: 'font-serif', name: 'Cormorant Garamond', label: 'Cormorant' },
];

const RING_1_SPOKES: Array<{
  id: RadialSpokeId;
  label: string;
  angleDeg: number;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'write', label: 'Write', angleDeg: -90, icon: Type },
  { id: 'draw', label: 'Sketch', angleDeg: -30, icon: PenTool },
  { id: 'shape', label: 'Shapes', angleDeg: 30, icon: Shapes },
  { id: 'page', label: 'Format', angleDeg: 90, icon: SlidersHorizontal },
  { id: 'photo', label: 'Photos', angleDeg: 150, icon: ImageIcon },
  { id: 'eraser', label: 'Eraser', angleDeg: -150, icon: Eraser },
];

export const PenBoxTray: React.FC<PenBoxTrayProps> = ({
  radialOrigin,
  isReadMode,
  toolMode,
  penConfig,
  pageDocState,
  onCloseRadial,
  onChangeToolMode,
  onChangePenConfig,
  onUpdatePageDocStyle,
  onApplySelectionFormat,
  onClearPageStrokes,
  onClearPageShapes,
  onUploadPhotoFile,
  onInsertStudioPhoto,
  isTranscribing = false,
  onStartTranscribe,
  voiceLanguageLabel,
}) => {
  // Always start with activeRing1 = null when radial menu opens so ONLY the first ring is visible initially
  const [activeRing1, setActiveRing1] = useState<RadialSpokeId | null>(null);
  const [activeRing2, setActiveRing2] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const customColorInputRef = useRef<HTMLInputElement | null>(null);
  const hoverDwellTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setActiveRing1(null);
    setActiveRing2(null);
  }, [radialOrigin]);

  useEffect(() => {
    return () => {
      if (hoverDwellTimerRef.current) {
        window.clearTimeout(hoverDwellTimerRef.current);
      }
    };
  }, []);

  if (isReadMode) {
    return null;
  }

  const activeColor = penConfig.color || pageDocState.color || '#2C2623';
  const activeFont = penConfig.fontFamily || pageDocState.fontFamily || 'Caveat';
  const activeFontSize = penConfig.fontSize || pageDocState.fontSize || 24;

  const scheduleHoverSwitch = (fn: () => void, delayMs = 60) => {
    if (hoverDwellTimerRef.current) {
      window.clearTimeout(hoverDwellTimerRef.current);
    }
    hoverDwellTimerRef.current = window.setTimeout(() => {
      fn();
    }, delayMs);
  };

  const clearHoverSwitch = () => {
    if (hoverDwellTimerRef.current) {
      window.clearTimeout(hoverDwellTimerRef.current);
      hoverDwellTimerRef.current = null;
    }
  };

  const handlePickColor = (hex: string) => {
    onChangePenConfig({ color: hex });
    const appliedToSelection = onApplySelectionFormat?.({ color: hex });
    if (!appliedToSelection && toolMode === 'write') {
      onUpdatePageDocStyle({ color: hex });
    }
  };

  // Ring 1 selection handler
  const handleSelectRing1 = (spokeId: RadialSpokeId) => {
    clearHoverSwitch();
    setActiveRing1((prev) => {
      if (prev !== spokeId) {
        setActiveRing2(null);
      }
      return spokeId;
    });
    if (spokeId === 'write') onChangeToolMode('write');
    if (spokeId === 'draw') onChangeToolMode('draw');
    if (spokeId === 'shape') onChangeToolMode('shape');
    if (spokeId === 'eraser') onChangeToolMode('eraser');
  };

  // Build Ring 2 items based on activeRing1
  const getRing2Items = (spoke: RadialSpokeId | null): SubMenuItem[] => {
    if (!spoke) return [];
    switch (spoke) {
      case 'write':
        return [
          {
            id: 'font',
            label: 'Font',
            icon: Type,
            fontFamily: activeFont,
            hasChildren: true,
            isActive: activeRing2 === 'font',
            onSelect: () => setActiveRing2('font'),
          },
          {
            id: 'ink',
            label: 'Color',
            icon: Palette,
            swatchColor: activeColor,
            hasChildren: true,
            isActive: activeRing2 === 'ink',
            onSelect: () => setActiveRing2('ink'),
          },
          {
            id: 'size',
            label: 'Size',
            icon: TextSelect,
            hasChildren: true,
            isActive: activeRing2 === 'size',
            onSelect: () => setActiveRing2('size'),
          },
          {
            id: 'align',
            label: 'Align',
            icon: AlignLeft,
            hasChildren: true,
            isActive: activeRing2 === 'align',
            onSelect: () => setActiveRing2('align'),
          },
        ];

      case 'page':
        return [
          {
            id: 'fmt-bold',
            label: 'Bold',
            icon: Bold,
            isActive: Boolean(penConfig.bold),
            onSelect: () => {
              onChangePenConfig({ bold: !penConfig.bold });
              onApplySelectionFormat?.({ bold: true });
              onCloseRadial();
            },
          },
          {
            id: 'fmt-italic',
            label: 'Italic',
            icon: Italic,
            isActive: Boolean(penConfig.italic),
            onSelect: () => {
              onChangePenConfig({ italic: !penConfig.italic });
              onApplySelectionFormat?.({ italic: true });
              onCloseRadial();
            },
          },
          {
            id: 'fmt-underline',
            label: 'Underline',
            icon: Underline,
            isActive: Boolean(penConfig.underlined),
            onSelect: () => {
              onChangePenConfig({ underlined: !penConfig.underlined });
              onApplySelectionFormat?.({ underline: true });
              onCloseRadial();
            },
          },
          {
            id: 'fmt-strikethrough',
            label: 'Strike',
            icon: Strikethrough,
            isActive: Boolean(penConfig.strikethrough),
            onSelect: () => {
              onChangePenConfig({ strikethrough: !penConfig.strikethrough });
              onApplySelectionFormat?.({ strikethrough: true });
              onCloseRadial();
            },
          },
          {
            id: 'fmt-checklist',
            label: 'Checklist',
            icon: CheckSquare,
            onSelect: () => {
              onChangeToolMode('write');
              onApplySelectionFormat?.({ insertChecklist: true });
              onCloseRadial();
            },
          },
          {
            id: 'align',
            label: 'Align',
            icon: AlignLeft,
            hasChildren: true,
            isActive: activeRing2 === 'align',
            onSelect: () => setActiveRing2('align'),
          },
        ];

      case 'draw':
        return [
          {
            id: 'pen-type',
            label: 'Pen',
            icon: Feather,
            hasChildren: true,
            isActive: activeRing2 === 'pen-type',
            onSelect: () => setActiveRing2('pen-type'),
          },
          {
            id: 'ink',
            label: 'Ink',
            icon: Palette,
            swatchColor: activeColor,
            hasChildren: true,
            isActive: activeRing2 === 'ink',
            onSelect: () => setActiveRing2('ink'),
          },
          {
            id: 'nib',
            label: 'Thickness',
            icon: SlidersHorizontal,
            hasChildren: true,
            isActive: activeRing2 === 'nib',
            onSelect: () => setActiveRing2('nib'),
          },
        ];

      case 'shape':
        return [
          {
            id: 'sh-rect',
            label: 'Draw Box',
            icon: Square,
            isActive: toolMode === 'shape' && penConfig.activeShapeKind === 'rectangle',
            onSelect: () => {
              onChangePenConfig({ activeShapeKind: 'rectangle' });
              onChangeToolMode('shape');
              onCloseRadial();
            },
          },
          {
            id: 'sh-circle',
            label: 'Draw Circle',
            icon: Circle,
            isActive: toolMode === 'shape' && penConfig.activeShapeKind === 'circle',
            onSelect: () => {
              onChangePenConfig({ activeShapeKind: 'circle' });
              onChangeToolMode('shape');
              onCloseRadial();
            },
          },
          {
            id: 'sh-line',
            label: 'Draw Line',
            icon: Minus,
            isActive: toolMode === 'shape' && penConfig.activeShapeKind === 'line',
            onSelect: () => {
              onChangePenConfig({ activeShapeKind: 'line' });
              onChangeToolMode('shape');
              onCloseRadial();
            },
          },
          {
            id: 'sh-arrow',
            label: 'Draw Arrow',
            icon: MoveRight,
            isActive: toolMode === 'shape' && penConfig.activeShapeKind === 'arrow',
            onSelect: () => {
              onChangePenConfig({ activeShapeKind: 'arrow' });
              onChangeToolMode('shape');
              onCloseRadial();
            },
          },
          {
            id: 'sh-diamond',
            label: 'Diamond',
            icon: Diamond,
            isActive: toolMode === 'shape' && penConfig.activeShapeKind === 'diamond',
            onSelect: () => {
              onChangePenConfig({ activeShapeKind: 'diamond' });
              onChangeToolMode('shape');
              onCloseRadial();
            },
          },
          {
            id: 'sh-star',
            label: 'Star',
            icon: Star,
            isActive: toolMode === 'shape' && penConfig.activeShapeKind === 'star',
            onSelect: () => {
              onChangePenConfig({ activeShapeKind: 'star' });
              onChangeToolMode('shape');
              onCloseRadial();
            },
          },
          {
            id: 'sh-style',
            label: 'Style',
            icon: Sparkles,
            hasChildren: true,
            isActive: activeRing2 === 'sh-style',
            onSelect: () => setActiveRing2('sh-style'),
          },
        ];

      case 'photo':
        return [
          {
            id: 'ph-upload',
            label: 'Upload',
            icon: Upload,
            onSelect: () => {
              fileInputRef.current?.click();
              onCloseRadial();
            },
          },
          {
            id: 'ph-sunset',
            label: 'Sunset',
            icon: ImageIcon,
            onSelect: () => {
              onInsertStudioPhoto('sunset');
              onCloseRadial();
            },
          },
          {
            id: 'ph-daisies',
            label: 'Daisies',
            icon: ImageIcon,
            onSelect: () => {
              onInsertStudioPhoto('daisies');
              onCloseRadial();
            },
          },
          {
            id: 'ph-cat',
            label: 'Cat',
            icon: ImageIcon,
            onSelect: () => {
              onInsertStudioPhoto('windowCat');
              onCloseRadial();
            },
          },
          {
            id: 'ph-leaf',
            label: 'Leaf',
            icon: ImageIcon,
            onSelect: () => {
              onInsertStudioPhoto('botanical');
              onCloseRadial();
            },
          },
        ];

      case 'eraser':
        return [
          {
            id: 'er-stroke',
            label: 'Eraser',
            icon: Eraser,
            isActive: toolMode === 'eraser',
            onSelect: () => {
              onChangeToolMode('eraser');
              onCloseRadial();
            },
          },
          {
            id: 'er-clear-ink',
            label: 'Clear Ink',
            icon: Trash2,
            onSelect: () => {
              onClearPageStrokes();
              onCloseRadial();
            },
          },
          {
            id: 'er-clear-shapes',
            label: 'Clear Shapes',
            icon: Trash2,
            onSelect: () => {
              onClearPageShapes();
              onCloseRadial();
            },
          },
        ];
    }
  };

  // Build Ring 3 items based on activeRing2
  const getRing3Items = (ring2Id: string | null): SubMenuItem[] => {
    if (!ring2Id) return [];
    switch (ring2Id) {
      case 'font':
        return HANDWRITING_FONTS.map((f) => ({
          id: f.id,
          label: f.label,
          fontFamily: f.name,
          isActive: activeFont === f.name,
          onSelect: () => {
            onChangePenConfig({ fontFamily: f.name });
            const applied = onApplySelectionFormat?.({ fontFamily: f.name });
            if (!applied) {
              onUpdatePageDocStyle({ fontFamily: f.name });
            }
            onCloseRadial();
          },
        }));

      case 'ink':
        return [
          ...INK_PALETTE.map((ink) => ({
            id: ink.id,
            label: ink.label,
            swatchColor: ink.hex,
            isActive: activeColor.toLowerCase() === ink.hex.toLowerCase(),
            onSelect: () => {
              handlePickColor(ink.hex);
              onCloseRadial();
            },
          })),
          {
            id: 'ink-custom-picker',
            label: 'Custom...',
            isCustomRainbow: true,
            isActive: !INK_PALETTE.some(
              (ink) => ink.hex.toLowerCase() === activeColor.toLowerCase()
            ),
            onSelect: () => {
              customColorInputRef.current?.click();
            },
          },
        ];

      case 'size':
        return [
          {
            id: 'sz-16',
            label: '16px',
            icon: TextSelect,
            isActive: activeFontSize <= 17,
            onSelect: () => {
              onChangePenConfig({ fontSize: 16 });
              const applied = onApplySelectionFormat?.({ fontSize: 16 });
              if (!applied) onUpdatePageDocStyle({ fontSize: 16 });
              onCloseRadial();
            },
          },
          {
            id: 'sz-20',
            label: '20px',
            icon: TextSelect,
            isActive: activeFontSize >= 18 && activeFontSize <= 21,
            onSelect: () => {
              onChangePenConfig({ fontSize: 20 });
              const applied = onApplySelectionFormat?.({ fontSize: 20 });
              if (!applied) onUpdatePageDocStyle({ fontSize: 20 });
              onCloseRadial();
            },
          },
          {
            id: 'sz-24',
            label: '24px',
            icon: TextSelect,
            isActive: activeFontSize >= 22 && activeFontSize <= 26,
            onSelect: () => {
              onChangePenConfig({ fontSize: 24 });
              const applied = onApplySelectionFormat?.({ fontSize: 24 });
              if (!applied) onUpdatePageDocStyle({ fontSize: 24 });
              onCloseRadial();
            },
          },
          {
            id: 'sz-29',
            label: '29px',
            icon: TextSelect,
            isActive: activeFontSize >= 27 && activeFontSize <= 31,
            onSelect: () => {
              onChangePenConfig({ fontSize: 29 });
              const applied = onApplySelectionFormat?.({ fontSize: 29 });
              if (!applied) onUpdatePageDocStyle({ fontSize: 29 });
              onCloseRadial();
            },
          },
          {
            id: 'sz-36',
            label: '36px',
            icon: TextSelect,
            isActive: activeFontSize >= 32,
            onSelect: () => {
              onChangePenConfig({ fontSize: 36 });
              const applied = onApplySelectionFormat?.({ fontSize: 36 });
              if (!applied) onUpdatePageDocStyle({ fontSize: 36 });
              onCloseRadial();
            },
          },
        ];

      case 'align':
        return [
          {
            id: 'al-left',
            label: 'Left',
            icon: AlignLeft,
            isActive: pageDocState.align === 'left',
            onSelect: () => {
              onChangePenConfig({ align: 'left' });
              const applied = onApplySelectionFormat?.({ align: 'left' });
              if (!applied) onUpdatePageDocStyle({ align: 'left' });
              onCloseRadial();
            },
          },
          {
            id: 'al-center',
            label: 'Center',
            icon: AlignCenter,
            isActive: pageDocState.align === 'center',
            onSelect: () => {
              onChangePenConfig({ align: 'center' });
              const applied = onApplySelectionFormat?.({ align: 'center' });
              if (!applied) onUpdatePageDocStyle({ align: 'center' });
              onCloseRadial();
            },
          },
          {
            id: 'al-right',
            label: 'Right',
            icon: AlignRight,
            isActive: pageDocState.align === 'right',
            onSelect: () => {
              onChangePenConfig({ align: 'right' });
              const applied = onApplySelectionFormat?.({ align: 'right' });
              if (!applied) onUpdatePageDocStyle({ align: 'right' });
              onCloseRadial();
            },
          },
          {
            id: 'al-underline',
            label: 'Underline',
            icon: Underline,
            isActive: Boolean(penConfig.underlined),
            onSelect: () => {
              onChangePenConfig({ underlined: !penConfig.underlined });
              onApplySelectionFormat?.({ underline: true });
              onCloseRadial();
            },
          },
        ];

      case 'pen-type':
        return (
          [
            { id: 'fountain', label: 'Fountain', icon: Feather },
            { id: 'ballpoint', label: 'Ballpoint', icon: PenTool },
            { id: 'gel', label: 'Gel', icon: PenTool },
            { id: 'finetip', label: 'Fine-Tip', icon: Minus },
            { id: 'marker', label: 'Highlighter', icon: Highlighter },
            { id: 'pencil', label: 'Pencil', icon: Pencil },
          ] as Array<{ id: PenInstrumentType; label: string; icon: React.FC<{ className?: string }> }>
        ).map((inst) => ({
          id: inst.id,
          label: inst.label,
          icon: inst.icon,
          isActive: penConfig.instrument === inst.id,
          onSelect: () => {
            onChangePenConfig({ instrument: inst.id });
            onChangeToolMode('draw');
            onCloseRadial();
          },
        }));

      case 'nib':
        return [
          {
            id: 'nib-2',
            label: 'Fine',
            icon: Minus,
            isActive: penConfig.size <= 2,
            onSelect: () => {
              onChangePenConfig({ size: 2 });
              onCloseRadial();
            },
          },
          {
            id: 'nib-3.5',
            label: 'Medium',
            icon: Minus,
            isActive: penConfig.size > 2 && penConfig.size <= 4,
            onSelect: () => {
              onChangePenConfig({ size: 3.5 });
              onCloseRadial();
            },
          },
          {
            id: 'nib-5.5',
            label: 'Bold',
            icon: Plus,
            isActive: penConfig.size > 4 && penConfig.size <= 6,
            onSelect: () => {
              onChangePenConfig({ size: 5.5 });
              onCloseRadial();
            },
          },
          {
            id: 'nib-7.5',
            label: 'Broad',
            icon: Plus,
            isActive: penConfig.size > 6,
            onSelect: () => {
              onChangePenConfig({ size: 7.5 });
              onCloseRadial();
            },
          },
        ];

      case 'sh-style':
        return [
          {
            id: 'st-solid',
            label: 'Solid',
            icon: Minus,
            isActive: !penConfig.shapeDashed,
            onSelect: () => {
              onChangePenConfig({ shapeDashed: false });
              onCloseRadial();
            },
          },
          {
            id: 'st-dashed',
            label: 'Dashed',
            icon: Minus,
            isActive: Boolean(penConfig.shapeDashed),
            onSelect: () => {
              onChangePenConfig({ shapeDashed: true });
              onCloseRadial();
            },
          },
          {
            id: 'st-fill',
            label: 'Filled',
            icon: Square,
            isActive: Boolean(penConfig.shapeFilled),
            onSelect: () => {
              onChangePenConfig({ shapeFilled: true });
              onCloseRadial();
            },
          },
          {
            id: 'st-outline',
            label: 'Outline',
            icon: Square,
            isActive: !penConfig.shapeFilled,
            onSelect: () => {
              onChangePenConfig({ shapeFilled: false });
              onCloseRadial();
            },
          },
        ];

      default:
        return [];
    }
  };

  const ring1BaseAngle =
    RING_1_SPOKES.find((s) => s.id === activeRing1)?.angleDeg ?? -90;
  const ring2Items = getRing2Items(activeRing1);
  const ring3Items = getRing3Items(activeRing2);

  // Compute angles for Ring 2 & Ring 3 items fanned out without overlaps
  const getFanAngle = (baseAngle: number, index: number, total: number, stepDeg: number) => {
    if (total <= 1) return baseAngle;
    const startOffset = -((total - 1) * stepDeg) / 2;
    return baseAngle + startOffset + index * stepDeg;
  };

  const radialLayout = computeRadialRingLayout(
    typeof window !== 'undefined' ? Math.min(window.innerWidth, window.innerHeight) : 800,
  );

  const ring2StepDeg =
    ring2Items.length >= 7 ? radialLayout.ring2AngularStepDeg : ring2Items.length >= 5 ? 29.5 : 32;
  const ring3StepDeg =
    ring3Items.length >= 10 ? radialLayout.ring3AngularStepDeg : ring3Items.length >= 7 ? 20.5 : 23.5;

  const activeRing2Index = ring2Items.findIndex((i) => i.id === activeRing2);
  const ring2BaseAngle =
    activeRing2Index >= 0
      ? getFanAngle(ring1BaseAngle, activeRing2Index, ring2Items.length, ring2StepDeg)
      : ring1BaseAngle;

  const r1Radius = radialLayout.r1Radius;
  const r2Radius = radialLayout.r2Radius;
  const r3Radius = radialLayout.r3Radius;
  const radialScale = radialLayout.scale;

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            onUploadPhotoFile(file);
            e.target.value = '';
          }
        }}
      />

      <input
        ref={customColorInputRef}
        type="color"
        value={activeColor}
        className="hidden"
        onChange={(e) => {
          handlePickColor(e.target.value);
        }}
      />

      {/* Right-Click Concentric Expanding Seamless Radial Menu */}
      {radialOrigin && (
        <div
          data-testid="radial-tool-menu"
          className="fixed inset-0 z-50 select-none bg-[#16120E]/42 backdrop-blur-[2px] transition-opacity duration-150 no-print"
          onClick={onCloseRadial}
          onContextMenu={(e) => {
            e.preventDefault();
            onCloseRadial();
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              left: `${radialOrigin.x}px`,
              top: `${radialOrigin.y}px`,
            }}
            className="absolute -translate-x-1/2 -translate-y-1/2 w-0 h-0 flex items-center justify-center"
          >
            <div
              style={{
                transform: radialScale < 1 ? `scale(${radialScale.toFixed(3)})` : undefined,
              }}
              className="relative flex items-center justify-center w-0 h-0"
            >
              {/* Smooth Circular Dark Halo Backdrop + Subtle Concentric Guide Rings (Zero Boxed Cards) */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute rounded-full transition-all duration-200"
                style={{
                  width: `${
                    ring3Items.length > 0
                      ? radialLayout.spotlightPx
                      : ring2Items.length > 0
                        ? Math.round(radialLayout.spotlightPx * 0.78)
                        : Math.round(radialLayout.spotlightPx * 0.54)
                  }px`,
                  height: `${
                    ring3Items.length > 0
                      ? radialLayout.spotlightPx
                      : ring2Items.length > 0
                        ? Math.round(radialLayout.spotlightPx * 0.78)
                        : Math.round(radialLayout.spotlightPx * 0.54)
                  }px`,
                  background:
                    'radial-gradient(circle, rgba(32, 25, 20, 0.90) 0%, rgba(32, 25, 20, 0.80) 44%, rgba(32, 25, 20, 0.42) 64%, rgba(32, 25, 20, 0) 76%)',
                }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute rounded-full border border-[#E5C888]/16"
                style={{ width: `${r1Radius * 2}px`, height: `${r1Radius * 2}px` }}
              />
              {ring2Items.length > 0 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute rounded-full border border-[#FAF6F0]/12"
                  style={{ width: `${r2Radius * 2}px`, height: `${r2Radius * 2}px` }}
                />
              )}
              {ring3Items.length > 0 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute rounded-full border border-[#FAF6F0]/10"
                  style={{ width: `${r3Radius * 2}px`, height: `${r3Radius * 2}px` }}
                />
              )}

              {/* CENTER HUB: Seamless Circular Hub (Voice Transcribe or Toggle Close — no Undo/Redo/Close buttons) */}
              <div className="relative z-30 flex items-center justify-center">
                {onStartTranscribe ? (
                  <button
                    type="button"
                    data-testid="radial-transcribe-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseRadial();
                      onStartTranscribe();
                    }}
                    aria-label={
                      isTranscribing
                        ? 'Stop Voice Typing'
                        : voiceLanguageLabel
                          ? `Start Voice Typing (${voiceLanguageLabel})`
                          : 'Start Voice Typing'
                    }
                    title={
                      isTranscribing
                        ? 'Stop Voice Typing'
                        : voiceLanguageLabel
                          ? `Start Voice Typing (${voiceLanguageLabel})`
                          : 'Start Voice Typing'
                    }
                    className={`w-10 h-10 rounded-full flex items-center justify-center transition-transform hover:scale-110 cursor-pointer shadow-lg ${
                      isTranscribing
                        ? 'bg-[#9C3D35] text-white ring-2 ring-white/60'
                        : 'bg-[#E5C888]/20 text-[#E5C888] border border-[#E5C888]/45 hover:bg-[#E5C888] hover:text-[#2C241E]'
                    }`}
                  >
                    <Mic className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseRadial();
                    }}
                    aria-label="Toggle Radial Menu"
                    className="w-8 h-8 rounded-full bg-[#E5C888]/20 border border-[#E5C888]/45 cursor-pointer"
                  />
                )}
              </div>

              {/* RING 1: Primary Tools (Seamless Unboxed Circular Spokes) */}
              {RING_1_SPOKES.map((spoke) => {
                const rad = (spoke.angleDeg * Math.PI) / 180;
                const rx = Math.cos(rad) * r1Radius;
                const ry = Math.sin(rad) * r1Radius;
                const Icon = spoke.icon;
                const isRingSelected = activeRing1 === spoke.id;
                const isActiveTool =
                  (spoke.id === 'write' && toolMode === 'write') ||
                  (spoke.id === 'draw' && toolMode === 'draw') ||
                  (spoke.id === 'shape' && toolMode === 'shape') ||
                  (spoke.id === 'eraser' && toolMode === 'eraser');

                return (
                  <button
                    key={spoke.id}
                    type="button"
                    data-testid={`radial-spoke-${spoke.id}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onMouseEnter={() => {
                      const delay = activeRing1 === null ? 45 : 220;
                      scheduleHoverSwitch(() => handleSelectRing1(spoke.id), delay);
                    }}
                    onMouseLeave={clearHoverSwitch}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectRing1(spoke.id);
                    }}
                    style={
                      {
                        '--rx': `${rx.toFixed(1)}px`,
                        '--ry': `${ry.toFixed(1)}px`,
                      } as React.CSSProperties
                    }
                    className={`radial-item-bloom group absolute z-25 flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer bg-transparent border-0 p-1 focus:outline-none ${
                      isRingSelected || isActiveTool
                        ? 'text-[#E5C888] scale-110'
                        : 'text-[#FAF6F0]/85 hover:text-white hover:scale-110'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center transition-all ${
                        isRingSelected
                          ? 'bg-[#E5C888] text-[#2C241E] shadow-md'
                          : isActiveTool
                            ? 'ring-2 ring-[#E5C888]/85 bg-[#FAF6F0]/15 text-[#E5C888]'
                            : 'group-hover:bg-white/12'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="text-[11px] font-semibold leading-none whitespace-nowrap drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
                      {spoke.label}
                    </span>
                  </button>
                );
              })}

              {/* RING 2: Sub-Menu Arc (Seamless Unboxed Items) */}
              {ring2Items.map((item, idx) => {
                const angleDeg = getFanAngle(ring1BaseAngle, idx, ring2Items.length, ring2StepDeg);
                const rad = (angleDeg * Math.PI) / 180;
                const rx = Math.cos(rad) * r2Radius;
                const ry = Math.sin(rad) * r2Radius;
                const Icon = item.icon;
                const isSelected = Boolean(item.isActive);

                return (
                  <button
                    key={`${activeRing1}-${item.id}`}
                    type="button"
                    data-testid={`radial-r2-${item.id}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onMouseEnter={() => {
                      if (item.hasChildren) {
                        const delay = activeRing2 === null ? 45 : 180;
                        scheduleHoverSwitch(() => setActiveRing2(item.id), delay);
                      }
                    }}
                    onMouseLeave={clearHoverSwitch}
                    onClick={(e) => {
                      e.stopPropagation();
                      clearHoverSwitch();
                      item.onSelect();
                    }}
                    style={
                      {
                        '--rx': `${rx.toFixed(1)}px`,
                        '--ry': `${ry.toFixed(1)}px`,
                      } as React.CSSProperties
                    }
                    className={`radial-item-bloom group absolute z-25 flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer bg-transparent border-0 p-1 focus:outline-none ${
                      isSelected
                        ? 'text-[#E5C888] scale-110'
                        : 'text-[#FAF6F0]/88 hover:text-white hover:scale-110'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center transition-all ${
                        isSelected
                          ? 'bg-[#E5C888] text-[#2C241E] shadow-md'
                          : 'group-hover:bg-white/12'
                      }`}
                    >
                      {item.swatchColor ? (
                        <span
                          className="w-4 h-4 rounded-full border border-white/65 shadow-xs"
                          style={{ backgroundColor: item.swatchColor }}
                        />
                      ) : item.fontFamily ? (
                        <span
                          style={{ fontFamily: `"${item.fontFamily}", cursive, serif` }}
                          className="text-sm font-bold leading-none"
                        >
                          Aa
                        </span>
                      ) : Icon ? (
                        <Icon className="w-4 h-4" />
                      ) : null}
                    </span>
                    <span
                      style={
                        item.fontFamily
                          ? { fontFamily: `"${item.fontFamily}", cursive, serif` }
                          : undefined
                      }
                      className={`${
                        item.fontFamily ? 'text-xs' : 'text-[11px]'
                      } font-semibold leading-none whitespace-nowrap drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]`}
                    >
                      {item.label}
                    </span>
                  </button>
                );
              })}

              {/* RING 3: Deep Leaf Options Arc (Seamless Unboxed Items) */}
              {ring3Items.map((leaf, idx) => {
                const angleDeg = getFanAngle(ring2BaseAngle, idx, ring3Items.length, ring3StepDeg);
                const rad = (angleDeg * Math.PI) / 180;
                const rx = Math.cos(rad) * r3Radius;
                const ry = Math.sin(rad) * r3Radius;
                const Icon = leaf.icon;
                const isSelected = Boolean(leaf.isActive);

                return (
                  <button
                    key={`${activeRing2}-${leaf.id}`}
                    type="button"
                    data-testid={`radial-r3-${leaf.id}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onMouseEnter={clearHoverSwitch}
                    onClick={(e) => {
                      e.stopPropagation();
                      clearHoverSwitch();
                      leaf.onSelect();
                    }}
                    style={
                      {
                        '--rx': `${rx.toFixed(1)}px`,
                        '--ry': `${ry.toFixed(1)}px`,
                      } as React.CSSProperties
                    }
                    className={`radial-item-bloom group absolute z-25 flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer bg-transparent border-0 p-1 focus:outline-none ${
                      isSelected
                        ? 'text-[#E5C888] scale-110'
                        : 'text-[#FAF6F0]/88 hover:text-white hover:scale-110'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center transition-all ${
                        isSelected
                          ? 'ring-2 ring-[#E5C888] bg-[#E5C888]/20 shadow-md'
                          : 'group-hover:bg-white/12'
                      }`}
                    >
                      {leaf.isCustomRainbow ? (
                        <span
                          className="w-4 h-4 rounded-full border border-white/60 shadow-xs"
                          style={{
                            background:
                              'conic-gradient(#e63946, #f4a261, #e9c46a, #2a9d8f, #457b9d, #9b5de5, #e63946)',
                          }}
                        />
                      ) : leaf.swatchColor ? (
                        <span
                          className="w-4 h-4 rounded-full border border-white/60 shadow-xs"
                          style={{ backgroundColor: leaf.swatchColor }}
                        />
                      ) : leaf.fontFamily ? (
                        <span
                          style={{ fontFamily: `"${leaf.fontFamily}", cursive, serif` }}
                          className="text-sm font-bold leading-none"
                        >
                          Aa
                        </span>
                      ) : Icon ? (
                        <Icon className="w-3.5 h-3.5" />
                      ) : null}
                    </span>
                    <span
                      style={
                        leaf.fontFamily
                          ? { fontFamily: `"${leaf.fontFamily}", cursive, serif` }
                          : undefined
                      }
                      className={`${
                        leaf.fontFamily ? 'text-sm' : 'text-[10.5px]'
                      } font-semibold leading-none whitespace-nowrap drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]`}
                    >
                      {leaf.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
