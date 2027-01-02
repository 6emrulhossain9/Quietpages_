import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  BookOpen,
  Sparkles,
  Check,
  Volume2,
  VolumeX,
  Sun,
  Trash2,
  Palette,
  User,
  Share2,
  Copy,
  ExternalLink,
  LogIn,
  LogOut,
  RotateCcw,
  Mail,
  KeyRound,
  ImagePlus,
  Type,
  CheckCircle2,
  Heart,
  Globe,
  Lock,
  Camera,
  ArrowLeft,
  Eye,
  HelpCircle,
  Sliders,
} from 'lucide-react';
import type {
  AnimationMode,
  BindingStyle,
  BookshelfStyle,
  CoverAccent,
  CoverElement,
  CoverMaterial,
  Notebook,
  NotebookLoan,
  NotebookPage,
  NotebookType,
  PaperStyle,
  PublicNotebookRecord,
  PublicWriterProfile,
  TableStyle,
  ThemeStyle,
  UserProfile,
} from '../types/journal';
import {
  BOOKSHELF_OPTIONS,
  calculateNotebookWordCount,
  computeWriterSocialStats,
  formatLoanRemainingTime,
  getCoverBackdrop,
  getThemePalette,
  isLoanActive,
  removeCoverBackdrop,
  TABLE_OPTIONS,
  THEME_OPTIONS,
  upsertCoverBackdrop,
} from '../utils/journalLogic';
import { sanitizeImageUrl } from '../utils/htmlSanitizer';
import { compressUploadedImageToDataUrl } from '../utils/samplePhotos';
import {
  checkFirebaseEmailLinkVerified,
  type EmailVerificationDispatchResult,
} from '../services/supabaseClient';

export const COVER_SWATCHES = [
  { name: 'Warm Linen', hex: '#D8CFC4' },
  { name: 'Sage Botanical', hex: '#7A8B7B' },
  { name: 'Terracotta Clay', hex: '#B86B52' },
  { name: 'Oxford Navy', hex: '#2F3E55' },
  { name: 'Espresso Leather', hex: '#4A372D' },
  { name: 'Ochre Mustard', hex: '#C89B54' },
  { name: 'Dusty Rose', hex: '#B98585' },
  { name: 'Charcoal Slate', hex: '#3D3E40' },
  { name: 'Burgundy Wine', hex: '#6D2E35' },
  { name: 'Forest Pine', hex: '#2E473B' },
  { name: 'Lavender Mist', hex: '#8F869E' },
  { name: 'Cerulean Ink', hex: '#3B627E' },
  { name: 'Warm Sand', hex: '#C9B396' },
  { name: 'Plum Velvet', hex: '#583A52' },
  { name: 'Olive Moss', hex: '#686C48' },
  { name: 'Antique Ivory', hex: '#EAE1D3' },
];

export const PAGE_COLOR_SWATCHES = [
  { name: 'Warm Ivory', hex: '#FAF6F0' },
  { name: 'Crisp Cream', hex: '#FFFDF8' },
  { name: 'Aged Parchment', hex: '#F3EAD8' },
  { name: 'Sage Mist', hex: '#EBF2EA' },
  { name: 'Powder Blue', hex: '#EAF0F6' },
  { name: 'Rose Blush', hex: '#F8ECEB' },
  { name: 'Lavender Tint', hex: '#F2ECF7' },
  { name: 'Warm Stone', hex: '#E7E2D8' },
];

export const HANDWRITING_FONTS = [
  { name: 'Caveat', label: 'Caveat' },
  { name: 'Kalam', label: 'Kalam' },
  { name: 'Patrick Hand', label: 'Patrick Hand' },
  { name: 'Dancing Script', label: 'Dancing Script' },
  { name: 'Indie Flower', label: 'Indie Flower' },
  { name: 'Cormorant Garamond', label: 'Cormorant' },
];

/**
 * 2D preview of a physical notebook cover with material texture,
 * binding spine, draggable/hideable bookplate, and draggable/removable cover photos & texts.
 */
export function NotebookCoverPreviewCard({
  title,
  description,
  coverColor,
  coverMaterial,
  bindingStyle,
  defaultFontFamily = 'Caveat',
  titleOffsetX = 52,
  titleOffsetY = 42,
  titleBgColor,
  titleTextColor,
  hideTitleBox = false,
  coverElements = [],
  selectedElementId = null,
  onSelectElement,
  onUpdateElement,
  onRemoveElement,
  onMoveTitle,
  onToggleHideTitleBox,
  interactive = false,
}: {
  title: string;
  description?: string;
  notebookType?: NotebookType;
  journalYear?: number;
  coverColor: string;
  coverMaterial: CoverMaterial;
  coverAccent?: CoverAccent;
  bindingStyle: BindingStyle;
  defaultFontFamily?: string;
  titleOffsetX?: number;
  titleOffsetY?: number;
  titleBgColor?: string;
  titleTextColor?: string;
  hideTitleBox?: boolean;
  coverElements?: CoverElement[];
  selectedElementId?: string | null;
  onSelectElement?: (id: string | null) => void;
  onUpdateElement?: (id: string, patch: Partial<CoverElement>) => void;
  onRemoveElement?: (id: string) => void;
  onMoveTitle?: (x: number, y: number) => void;
  onToggleHideTitleBox?: (hide: boolean) => void;
  interactive?: boolean;
}) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [draggingTitle, setDraggingTitle] = useState<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [draggingElement, setDraggingElement] = useState<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const isDarkCover =
    ['#2F3E55', '#4A372D', '#3D3E40', '#6D2E35', '#2E473B', '#583A52', '#3B627E'].includes(
      coverColor.toUpperCase(),
    ) ||
    coverColor.toLowerCase() === '#2f3e55' ||
    coverColor.toLowerCase() === '#4a372d' ||
    coverColor.toLowerCase() === '#3d3e40';

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();

    if (draggingTitle && onMoveTitle) {
      const dxPct = ((e.clientX - draggingTitle.startX) / rect.width) * 100;
      const dyPct = ((e.clientY - draggingTitle.startY) / rect.height) * 100;
      const nextX = Math.max(14, Math.min(88, Number((draggingTitle.origX + dxPct).toFixed(1))));
      const nextY = Math.max(12, Math.min(88, Number((draggingTitle.origY + dyPct).toFixed(1))));
      onMoveTitle(nextX, nextY);
      return;
    }

    if (draggingElement && onUpdateElement) {
      const dxPct = ((e.clientX - draggingElement.startX) / rect.width) * 100;
      const dyPct = ((e.clientY - draggingElement.startY) / rect.height) * 100;
      const nextX = Math.max(12, Math.min(88, Number((draggingElement.origX + dxPct).toFixed(1))));
      const nextY = Math.max(10, Math.min(90, Number((draggingElement.origY + dyPct).toFixed(1))));
      onUpdateElement(draggingElement.id, { x: nextX, y: nextY });
    }
  };

  const handlePointerUp = () => {
    if (draggingTitle) setDraggingTitle(null);
    if (draggingElement) setDraggingElement(null);
  };

  return (
    <div
      ref={cardRef}
      onClick={() => {
        if (interactive && onSelectElement) onSelectElement(null);
      }}
      onPointerMove={interactive ? handlePointerMove : undefined}
      onPointerUp={interactive ? handlePointerUp : undefined}
      onPointerLeave={interactive ? handlePointerUp : undefined}
      className={`relative w-56 h-76 ${
        bindingStyle === 'top-bound'
          ? 'rounded-b-[14px] rounded-t-[5px]'
          : 'rounded-r-[14px] rounded-l-[5px]'
      } transition-all duration-200 select-none overflow-hidden ${
        interactive ? 'ring-2 ring-[#524035]/25' : ''
      }`}
      style={{
        backgroundColor: coverColor,
        boxShadow: 'var(--shadow-book)',
      }}
    >
      {/* Seamless Full-Bleed Cover Artwork (beneath material sheen, crease, binding & bookplate) */}
      {(() => {
        const backdrop = getCoverBackdrop(coverElements);
        const safeBackdropUrl = backdrop ? sanitizeImageUrl(backdrop.dataUrl) : '';
        if (!backdrop || !safeBackdropUrl) return null;
        return (
          <img
            src={safeBackdropUrl}
            alt="Notebook cover artwork"
            draggable={false}
            className="absolute inset-0 w-full h-full pointer-events-none select-none z-0"
            style={{
              objectFit: backdrop.objectFit === 'contain' ? 'contain' : 'cover',
              objectPosition: `${backdrop.positionX ?? 50}% ${backdrop.positionY ?? 50}%`,
              opacity: backdrop.opacity ?? 1,
              mixBlendMode: backdrop.blendMode || 'normal',
              transform:
                backdrop.scale && backdrop.scale > 1 ? `scale(${backdrop.scale})` : undefined,
              transformOrigin: `${backdrop.positionX ?? 50}% ${backdrop.positionY ?? 50}%`,
            }}
          />
        );
      })()}

      {/* Ambient Studio Light Sheen for seamless depth over colors and artwork */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none z-5"
        style={{
          background:
            'linear-gradient(132deg, rgba(255,252,246,0.14) 0%, rgba(255,252,246,0.03) 42%, rgba(20,14,10,0.14) 100%)',
        }}
      />

      {/* Material Texture Overlay */}
      {coverMaterial === 'linen' && (
        <div
          className="absolute inset-0 opacity-20 pointer-events-none z-5"
          style={{
            backgroundImage:
              'repeating-linear-gradient(0deg, rgba(255,255,255,0.22) 0px, transparent 1px, transparent 3px), repeating-linear-gradient(90deg, rgba(0,0,0,0.08) 0px, transparent 1px, transparent 3px)',
          }}
        />
      )}
      {coverMaterial === 'leather' && (
        <>
          <div
            className="absolute inset-0 opacity-25 pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 30% 25%, rgba(255,255,255,0.18), transparent 60%), linear-gradient(135deg, rgba(0,0,0,0.05) 0%, rgba(0,0,0,0.25) 100%)',
            }}
          />
          <div
            className="absolute inset-2.5 left-5 rounded-r-[10px] rounded-l-[2px] pointer-events-none"
            style={{
              border: `1.5px dashed ${
                isDarkCover ? 'rgba(250,240,225,0.38)' : 'rgba(82,64,53,0.32)'
              }`,
            }}
          />
        </>
      )}
      {coverMaterial === 'kraft' && (
        <div
          className="absolute inset-0 opacity-20 pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(rgba(62, 42, 25, 0.22) 0.75px, transparent 0.75px)',
            backgroundSize: '10px 10px',
          }}
        />
      )}
      {coverMaterial === 'buckram' && (
        <>
          <div
            className="absolute top-0 right-0 w-5 h-5 rounded-tr-[14px] pointer-events-none"
            style={{
              background: 'linear-gradient(225deg, #C8A25A 50%, transparent 52%)',
            }}
          />
          <div
            className="absolute bottom-0 right-0 w-5 h-5 rounded-br-[14px] pointer-events-none"
            style={{
              background: 'linear-gradient(315deg, #C8A25A 50%, transparent 52%)',
            }}
          />
        </>
      )}

      {/* Binding Spine Treatment */}
      {bindingStyle === 'top-bound' ? (
        <div className="absolute top-0 left-0 right-0 h-5 flex justify-evenly items-center px-3 z-20 pointer-events-none">
          {Array.from({ length: 9 }).map((_, idx) => (
            <div
              key={idx}
              className="w-2 h-4 rounded-full bg-gradient-to-b from-[#5A4D41] via-[#D8CFC2] to-[#6E5D4F] shadow-sm -mt-1.5 border border-[#3E3229]/30"
            />
          ))}
        </div>
      ) : bindingStyle === 'spiral' ? (
        <div className="absolute left-0 top-0 bottom-0 w-5 flex flex-col justify-evenly items-center py-3 z-20 pointer-events-none">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div
              key={idx}
              className="w-4 h-2 rounded-full bg-gradient-to-r from-[#5A4D41] via-[#D8CFC2] to-[#6E5D4F] shadow-sm -ml-1.5 border border-[#3E3229]/30"
            />
          ))}
        </div>
      ) : bindingStyle === 'stitched' ? (
        <div className="absolute left-0 top-0 bottom-0 w-4 bg-black/15 border-r border-dashed border-[#FAF6F0]/45 z-20 pointer-events-none" />
      ) : bindingStyle === 'hardcover' ? (
        <div className="absolute left-0 top-0 bottom-0 w-5 bg-black/22 border-r border-black/20 shadow-inner z-20 pointer-events-none" />
      ) : (
        <>
          <div className="absolute left-0 top-0 bottom-0 w-3 bg-black/12 border-r border-black/10 z-20 pointer-events-none" />
          <div
            className="absolute top-0 bottom-0 right-3.5 w-2.5 z-10 pointer-events-none"
            style={{
              backgroundColor: isDarkCover ? 'rgba(20, 16, 12, 0.8)' : 'rgba(58, 46, 39, 0.75)',
            }}
          />
        </>
      )}

      {/* Attached Cover Photos & Texts */}
      {coverElements.filter((el) => el.kind !== 'backdrop').map((el) => {
        const isSelected = interactive && selectedElementId === el.id;
        const safePhotoUrl = el.kind === 'photo' ? sanitizeImageUrl(el.dataUrl) : '';
        return (
          <div
            key={el.id}
            data-testid={`cover-element-${el.id}`}
            onClick={(e) => {
              if (!interactive) return;
              e.stopPropagation();
              onSelectElement?.(el.id);
            }}
            onPointerDown={(e) => {
              if (!interactive) return;
              if ((e.target as HTMLElement).closest('button')) return;
              e.stopPropagation();
              onSelectElement?.(el.id);
              setDraggingElement({
                id: el.id,
                startX: e.clientX,
                startY: e.clientY,
                origX: el.x,
                origY: el.y,
              });
            }}
            style={{
              left: `${el.x}%`,
              top: `${el.y}%`,
              width: `${el.width}%`,
              transform: `translate(-50%, -50%) rotate(${el.rotation || 0}deg)`,
            }}
            className={`group/el absolute z-25 transition-shadow ${
              interactive ? 'cursor-grab active:cursor-grabbing' : 'pointer-events-none'
            } ${isSelected ? 'ring-2 ring-[#FAF6F0] shadow-lg rounded-[4px]' : ''}`}
          >
            {interactive && onRemoveElement && (
              <button
                type="button"
                title="Remove from cover"
                aria-label="Remove from cover"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveElement(el.id);
                }}
                className={`absolute -top-2.5 -right-2.5 z-30 w-5 h-5 rounded-full bg-[#9C3D35] text-white shadow-md flex items-center justify-center transition-opacity cursor-pointer ${
                  isSelected
                    ? 'opacity-100'
                    : 'opacity-0 group-hover/el:opacity-100 focus:opacity-100'
                }`}
              >
                <X className="w-3 h-3" />
              </button>
            )}

            {el.kind === 'photo' && safePhotoUrl && (
              <div className="p-1.5 bg-[#FAF7F2] rounded-[4px] shadow-md border border-[#524035]/20">
                <img
                  src={safePhotoUrl}
                  alt="Cover attachment"
                  draggable={false}
                  className="w-full h-auto block rounded-[2px] object-cover pointer-events-none"
                />
              </div>
            )}

            {el.kind === 'text' && (
              <div
                style={{
                  fontFamily: `"${el.fontFamily || defaultFontFamily}", cursive, serif`,
                  fontSize: `${el.fontSize || 18}px`,
                  color: el.color || (isDarkCover ? '#FAF6F0' : '#2C241E'),
                }}
                className="px-2 py-0.5 text-center font-semibold leading-tight break-words drop-shadow-2xs"
              >
                {el.text || 'Cover Note'}
              </div>
            )}
          </div>
        );
      })}

      {/* Draggable Bookplate Card */}
      {!hideTitleBox && (
        <div
          onPointerDown={(e) => {
            if (!interactive) return;
            if ((e.target as HTMLElement).closest('button')) return;
            e.stopPropagation();
            onSelectElement?.(null);
            setDraggingTitle({
              startX: e.clientX,
              startY: e.clientY,
              origX: titleOffsetX,
              origY: titleOffsetY,
            });
          }}
          style={{
            left: `${titleOffsetX}%`,
            top: `${titleOffsetY}%`,
            transform: 'translate(-50%, -50%)',
            backgroundColor: titleBgColor || 'rgba(250, 246, 240, 0.95)',
            color: titleTextColor || '#2C241E',
          }}
          className={`group/title absolute z-15 w-[76%] backdrop-blur-xs rounded-[6px] px-3 py-2.5 shadow-sm border border-[#524035]/25 text-center transition-shadow ${
            interactive ? 'cursor-grab active:cursor-grabbing hover:ring-2 hover:ring-[#524035]' : ''
          }`}
        >
          {interactive && onToggleHideTitleBox && (
            <button
              type="button"
              title="Hide Title Box"
              aria-label="Hide Title Box"
              onClick={(e) => {
                e.stopPropagation();
                onToggleHideTitleBox(true);
              }}
              className="absolute -top-2.5 -right-2.5 w-5 h-5 rounded-full bg-[#9C3D35] text-white shadow-md flex items-center justify-center opacity-0 group-hover/title:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}

          <h4
            className="text-base font-semibold line-clamp-2 leading-snug"
            style={{
              fontFamily: `"${defaultFontFamily}", cursive`,
              color: titleTextColor || '#2C241E',
            }}
          >
            {title.trim() || 'Untitled'}
          </h4>
          {description && description.trim().length > 0 && (
            <p
              className="mt-1 pt-1 border-t border-current/15 text-[10px] italic line-clamp-2 leading-tight opacity-80"
              style={{ color: titleTextColor || '#524035' }}
            >
              {description.trim()}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Exact scaled-down replica of NotebookCoverPreviewCard for compact book cards (Profile & Community).
 */
export function ScaledMiniatureCover({
  notebook,
  scale = 0.28,
}: {
  notebook: Pick<
    Notebook,
    | 'title'
    | 'description'
    | 'coverColor'
    | 'coverMaterial'
    | 'bindingStyle'
    | 'defaultFontFamily'
    | 'titleOffsetX'
    | 'titleOffsetY'
    | 'titleBgColor'
    | 'titleTextColor'
    | 'hideTitleBox'
    | 'coverElements'
  >;
  scale?: number;
}) {
  const widthPx = Math.round(224 * scale);
  const heightPx = Math.round(304 * scale);
  return (
    <div
      data-testid="profile-miniature-book-cover"
      className={`relative shrink-0 overflow-hidden ${
        notebook.bindingStyle === 'top-bound'
          ? 'rounded-b-[6px] rounded-t-[2px]'
          : 'rounded-r-[6px] rounded-l-[2px]'
      }`}
      style={{ width: `${widthPx}px`, height: `${heightPx}px` }}
    >
      <div
        className="origin-top-left pointer-events-none"
        style={{
          width: '224px',
          height: '304px',
          transform: `scale(${scale})`,
        }}
      >
        <NotebookCoverPreviewCard
          title={notebook.title}
          description={notebook.description}
          coverColor={notebook.coverColor || '#7A8B7B'}
          coverMaterial={notebook.coverMaterial || 'linen'}
          bindingStyle={notebook.bindingStyle || 'hardcover'}
          defaultFontFamily={notebook.defaultFontFamily || 'Caveat'}
          titleOffsetX={notebook.titleOffsetX ?? 52}
          titleOffsetY={notebook.titleOffsetY ?? 42}
          titleBgColor={notebook.titleBgColor}
          titleTextColor={notebook.titleTextColor}
          hideTitleBox={Boolean(notebook.hideTitleBox)}
          coverElements={notebook.coverElements || []}
        />
      </div>
    </div>
  );
}

/**
 * Reusable Page Paper Color picker shared across Create Notebook and Notebook Studio.
 */
function PageColorSelector({
  value,
  onChange,
  pal,
}: {
  value: string;
  onChange: (hex: string) => void;
  pal: ReturnType<typeof getThemePalette>;
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <label className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary}`}>
          Page Color
        </label>
        <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
          <Palette className="w-3.5 h-3.5" />
          <span>Custom</span>
          <input
            type="color"
            data-testid="page-color-custom-input"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        {PAGE_COLOR_SWATCHES.map((swatch) => {
          const isSelected = value.toLowerCase() === swatch.hex.toLowerCase();
          return (
            <button
              key={swatch.hex}
              type="button"
              data-testid={`page-color-swatch-${swatch.hex}`}
              onClick={() => onChange(swatch.hex)}
              title={swatch.name}
              aria-label={`Page color ${swatch.name}`}
              className={`w-8 h-8 rounded-[6px] border transition-transform flex items-center justify-center cursor-pointer ${
                isSelected
                  ? 'scale-110 ring-2 ring-[#524035] border-[#524035]'
                  : 'border-black/20 hover:scale-105'
              }`}
              style={{ backgroundColor: swatch.hex }}
            >
              {isSelected && <Check className="w-3.5 h-3.5 text-[#2C241E]" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const TITLE_BOX_BG_SWATCHES = [
  { name: 'Cream', hex: '#FAF6F0' },
  { name: 'Parchment', hex: '#EFE6D8' },
  { name: 'Espresso', hex: '#2C241E' },
  { name: 'Navy', hex: '#2F3E55' },
  { name: 'Sage', hex: '#7A8B7B' },
  { name: 'Terracotta', hex: '#B86B52' },
];

const TITLE_TEXT_SWATCHES = [
  { name: 'Ink', hex: '#2C241E' },
  { name: 'Ivory', hex: '#FAF6F0' },
  { name: 'Indigo', hex: '#3B4D7A' },
  { name: 'Carmine', hex: '#9C3D35' },
  { name: 'Pine', hex: '#2E473B' },
];

function TitleBoxStyleControls({
  titleBgColor,
  titleTextColor,
  onChangeBg,
  onChangeText,
  pal,
}: {
  titleBgColor?: string;
  titleTextColor?: string;
  onChangeBg: (hex: string | undefined) => void;
  onChangeText: (hex: string | undefined) => void;
  pal: ReturnType<typeof getThemePalette>;
}) {
  const effectiveBg = titleBgColor || '#FAF6F0';
  const effectiveText = titleTextColor || '#2C241E';
  const isCustom = Boolean(titleBgColor || titleTextColor);

  return (
    <div className={`p-3 rounded-[12px] ${pal.panelBg} border ${pal.borderSubtle} space-y-2.5`}>
      <div className="flex items-center justify-between">
        <span className={`text-xs font-mono uppercase tracking-wider ${pal.textSecondary}`}>
          Title Plate
        </span>
        {isCustom && (
          <button
            type="button"
            onClick={() => {
              onChangeBg(undefined);
              onChangeText(undefined);
            }}
            className="text-[11px] font-medium text-[#9C3D35] hover:underline cursor-pointer"
          >
            Reset
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className={`text-[11px] ${pal.textSecondary}`}>Box</span>
            <input
              type="color"
              aria-label="Custom title box color"
              data-testid="title-box-bg-custom-input"
              value={effectiveBg}
              onChange={(e) => onChangeBg(e.target.value)}
              className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TITLE_BOX_BG_SWATCHES.map((s) => {
              const active = effectiveBg.toLowerCase() === s.hex.toLowerCase();
              return (
                <button
                  key={s.hex}
                  type="button"
                  title={s.name}
                  aria-label={`Title box ${s.name}`}
                  data-testid={`title-box-bg-${s.hex}`}
                  onClick={() => onChangeBg(s.hex)}
                  className={`w-6 h-6 rounded-[6px] border cursor-pointer transition-transform ${
                    active ? 'scale-110 ring-2 ring-[#524035]' : 'border-black/20 hover:scale-105'
                  }`}
                  style={{ backgroundColor: s.hex }}
                />
              );
            })}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className={`text-[11px] ${pal.textSecondary}`}>Text</span>
            <input
              type="color"
              aria-label="Custom title text color"
              data-testid="title-box-text-custom-input"
              value={effectiveText}
              onChange={(e) => onChangeText(e.target.value)}
              className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TITLE_TEXT_SWATCHES.map((s) => {
              const active = effectiveText.toLowerCase() === s.hex.toLowerCase();
              return (
                <button
                  key={s.hex}
                  type="button"
                  title={s.name}
                  aria-label={`Title text ${s.name}`}
                  data-testid={`title-box-text-${s.hex}`}
                  onClick={() => onChangeText(s.hex)}
                  className={`w-6 h-6 rounded-[6px] border cursor-pointer transition-transform ${
                    active ? 'scale-110 ring-2 ring-[#524035]' : 'border-black/20 hover:scale-105'
                  }`}
                  style={{ backgroundColor: s.hex }}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Shared Cover Artwork (Full-Bleed Image Upload) & Attachments Inspector Bar used in both
 * CreateNotebookModal and NotebookSettingsModal (Notebook Studio).
 */
function CoverCustomizationControls({
  pal,
  defaultFontFamily,
  coverElements,
  selectedElementId,
  onSelectElement,
  onSetBackdrop,
  onUpdateBackdrop,
  onRemoveBackdrop,
  onAddPhotoElement,
  onAddTextElement,
  onUpdateElement,
  onRemoveElement,
}: {
  pal: ReturnType<typeof getThemePalette>;
  defaultFontFamily: string;
  notebookTitle?: string;
  coverElements: CoverElement[];
  selectedElementId: string | null;
  onSelectElement: (id: string | null) => void;
  onSetBackdrop?: (backdrop: Partial<CoverElement> & { dataUrl: string }) => void;
  onUpdateBackdrop?: (patch: Partial<CoverElement>) => void;
  onRemoveBackdrop?: () => void;
  onAddPhotoElement: (file: File) => void;
  onAddTextElement: () => void;
  onUpdateElement: (id: string, patch: Partial<CoverElement>) => void;
  onRemoveElement: (id: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backdropInputRef = useRef<HTMLInputElement | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);

  const backdropEl = getCoverBackdrop(coverElements);
  const floatingElements = coverElements.filter((e) => e.kind !== 'backdrop');
  const selectedEl = floatingElements.find((e) => e.id === selectedElementId) || null;

  const handleBackdropUpload = async (file: File) => {
    if (!onSetBackdrop) return;
    setCoverError(null);
    try {
      const { dataUrl } = await compressUploadedImageToDataUrl(file, 960, 0.84);
      onSetBackdrop({
        dataUrl,
        objectFit: 'cover',
        positionX: 50,
        positionY: 50,
        scale: 1,
        opacity: 1,
        blendMode: 'normal',
      });
    } catch (err) {
      setCoverError(err instanceof Error ? err.message : 'Could not load cover image.');
    }
  };

  return (
    <div className="space-y-3">
      {/* Seamless Full-Bleed Cover Artwork Controls */}
      {onSetBackdrop && (
        <div className={`p-3.5 rounded-[12px] ${pal.panelBg} border ${pal.borderSubtle} space-y-3`}>
          <input
            ref={backdropInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                void handleBackdropUpload(f);
                e.target.value = '';
              }
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`text-xs font-mono uppercase tracking-wider ${pal.textSecondary}`}>
              Cover Artwork
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="upload-cover-backdrop-btn"
                onClick={() => backdropInputRef.current?.click()}
                className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold flex items-center gap-1.5 ${pal.primaryBtn} cursor-pointer`}
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>{backdropEl ? 'Replace Cover' : 'Upload Cover'}</span>
              </button>
              {backdropEl && onRemoveBackdrop && (
                <button
                  type="button"
                  data-testid="remove-cover-backdrop-btn"
                  onClick={onRemoveBackdrop}
                  className="px-2.5 py-1.5 rounded-[8px] text-xs font-medium text-[#9C3D35] border border-[#9C3D35]/30 hover:bg-[#9C3D35]/10 cursor-pointer"
                >
                  Remove
                </button>
              )}
            </div>
          </div>

          {coverError && (
            <p role="alert" className="text-xs text-[#9C3D35] leading-snug">
              {coverError}
            </p>
          )}

          {backdropEl && onUpdateBackdrop && (
            <div className={`pt-2.5 border-t ${pal.borderSubtle} space-y-2.5 text-xs`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className={`text-[10px] font-mono uppercase tracking-wider ${pal.textMuted}`}>
                    Fit
                  </span>
                  {(['cover', 'contain'] as const).map((fitMode) => (
                    <button
                      key={fitMode}
                      type="button"
                      onClick={() => onUpdateBackdrop({ objectFit: fitMode })}
                      className={`px-2 py-0.5 rounded-[6px] text-[11px] font-medium border cursor-pointer capitalize ${
                        (backdropEl.objectFit || 'cover') === fitMode
                          ? pal.primaryBtn
                          : `${pal.cardBg} ${pal.border}`
                      }`}
                    >
                      {fitMode === 'cover' ? 'Fill' : 'Contain'}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className={`text-[10px] font-mono uppercase tracking-wider ${pal.textMuted}`}>
                    Finish
                  </span>
                  {(
                    [
                      { id: 'normal', label: 'Crisp' },
                      { id: 'multiply', label: 'Printed' },
                      { id: 'soft-light', label: 'Tinted' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => onUpdateBackdrop({ blendMode: mode.id })}
                      className={`px-2 py-0.5 rounded-[6px] text-[11px] font-medium border cursor-pointer ${
                        (backdropEl.blendMode || 'normal') === mode.id
                          ? pal.primaryBtn
                          : `${pal.cardBg} ${pal.border}`
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <label className="space-y-1">
                  <span className={`block text-[10px] uppercase tracking-wider ${pal.textMuted}`}>
                    Focus X
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(backdropEl.positionX ?? 50)}
                    onChange={(e) => onUpdateBackdrop({ positionX: Number(e.target.value) })}
                    className="w-full accent-[#524035] cursor-pointer"
                  />
                </label>
                <label className="space-y-1">
                  <span className={`block text-[10px] uppercase tracking-wider ${pal.textMuted}`}>
                    Focus Y
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(backdropEl.positionY ?? 50)}
                    onChange={(e) => onUpdateBackdrop({ positionY: Number(e.target.value) })}
                    className="w-full accent-[#524035] cursor-pointer"
                  />
                </label>
                <label className="space-y-1">
                  <span className={`block text-[10px] uppercase tracking-wider ${pal.textMuted}`}>
                    Zoom
                  </span>
                  <input
                    type="range"
                    min={100}
                    max={200}
                    step={5}
                    value={Math.round((backdropEl.scale ?? 1) * 100)}
                    onChange={(e) => onUpdateBackdrop({ scale: Number(e.target.value) / 100 })}
                    className="w-full accent-[#524035] cursor-pointer"
                  />
                </label>
                <label className="space-y-1">
                  <span className={`block text-[10px] uppercase tracking-wider ${pal.textMuted}`}>
                    Opacity
                  </span>
                  <input
                    type="range"
                    min={25}
                    max={100}
                    step={5}
                    value={Math.round((backdropEl.opacity ?? 1) * 100)}
                    onChange={(e) => onUpdateBackdrop({ opacity: Number(e.target.value) / 100 })}
                    className="w-full accent-[#524035] cursor-pointer"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Existing Cover Attachments (Floating Polaroids & Custom Text) */}
      <div className={`p-3.5 rounded-[12px] ${pal.panelBg} border ${pal.borderSubtle} space-y-3`}>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              onAddPhotoElement(f);
              e.target.value = '';
            }
          }}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={`text-xs font-mono uppercase tracking-wider ${pal.textSecondary}`}>
            Cover Attachments
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="attach-cover-image-btn"
              onClick={() => fileInputRef.current?.click()}
              className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold flex items-center gap-1.5 ${pal.secondaryBtn} cursor-pointer`}
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Attach Sticker Photo</span>
            </button>
            <button
              type="button"
              data-testid="add-cover-text-btn"
              onClick={onAddTextElement}
              className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold flex items-center gap-1.5 ${pal.secondaryBtn} cursor-pointer`}
            >
              <Type className="w-3.5 h-3.5" />
              <span>Add Text</span>
            </button>
          </div>
        </div>

        {floatingElements.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {floatingElements.map((el, idx) => {
              const active = el.id === selectedElementId;
              return (
                <div
                  key={el.id}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                    active ? pal.primaryBtn : `${pal.cardBg} ${pal.border}`
                  }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectElement(el.id)}
                  className="font-medium truncate max-w-[110px] cursor-pointer"
                >
                  {el.kind === 'photo' ? `Image ${idx + 1}` : el.text || `Text ${idx + 1}`}
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveElement(el.id)}
                  title="Remove"
                  aria-label="Remove attachment"
                  className="text-[#9C3D35] hover:opacity-80 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {selectedEl && (
        <div className={`pt-2.5 border-t ${pal.borderSubtle} space-y-2.5 text-xs`}>
          {selectedEl.kind === 'text' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={selectedEl.text || ''}
                onChange={(e) => onUpdateElement(selectedEl.id, { text: e.target.value })}
                placeholder="Cover text"
                className={`px-2.5 py-1.5 rounded-lg ${pal.inputBg} border ${pal.border} text-xs`}
              />
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={selectedEl.color || '#2C241E'}
                  onChange={(e) => onUpdateElement(selectedEl.id, { color: e.target.value })}
                  className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent shrink-0"
                />
                <select
                  value={selectedEl.fontFamily || defaultFontFamily}
                  onChange={(e) => onUpdateElement(selectedEl.id, { fontFamily: e.target.value })}
                  style={{
                    fontFamily: `"${selectedEl.fontFamily || defaultFontFamily}", cursive, serif`,
                  }}
                  className={`flex-1 px-2 py-1.5 rounded-lg ${pal.inputBg} border ${pal.border} text-sm`}
                >
                  {HANDWRITING_FONTS.map((f) => (
                    <option
                      key={f.name}
                      value={f.name}
                      style={{ fontFamily: `"${f.name}", cursive, serif` }}
                    >
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 items-center">
            <label className="flex items-center gap-2">
              <span className="opacity-75 shrink-0">Size</span>
              <input
                type="range"
                min={selectedEl.kind === 'photo' ? 20 : 12}
                max={selectedEl.kind === 'photo' ? 85 : 32}
                value={
                  selectedEl.kind === 'photo'
                    ? selectedEl.width
                    : selectedEl.fontSize || 18
                }
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (selectedEl.kind === 'photo') {
                    onUpdateElement(selectedEl.id, { width: val });
                  } else {
                    onUpdateElement(selectedEl.id, { fontSize: val });
                  }
                }}
                className="w-full accent-[#524035]"
              />
            </label>
            <label className="flex items-center gap-2">
              <span className="opacity-75 shrink-0">Tilt</span>
              <input
                type="range"
                min={-30}
                max={30}
                value={selectedEl.rotation || 0}
                onChange={(e) =>
                  onUpdateElement(selectedEl.id, { rotation: Number(e.target.value) })
                }
                className="w-full accent-[#524035]"
              />
            </label>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}

/**
 * Visual Font Selector Grid so every font choice visibly previews its actual typeface.
 */
function VisualFontSelector({
  value,
  onChange,
  pal,
}: {
  value: string;
  onChange: (fontName: string) => void;
  pal: ReturnType<typeof getThemePalette>;
}) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      {HANDWRITING_FONTS.map((f) => {
        const active = value === f.name;
        return (
          <button
            key={f.name}
            type="button"
            data-testid={`modal-font-option-${f.name.toLowerCase().replace(/\s+/g, '-')}`}
            onClick={() => onChange(f.name)}
            style={{ fontFamily: `"${f.name}", cursive, serif` }}
            className={`px-3 py-2 rounded-[10px] border text-left flex items-center justify-between gap-1.5 transition-all cursor-pointer ${
              active
                ? `${pal.primaryBtn} shadow-xs`
                : `${pal.cardBg} ${pal.textPrimary} ${pal.border} hover:opacity-90`
            }`}
          >
            <span className="text-base leading-tight truncate">{f.label}</span>
            <span className="text-sm opacity-75 shrink-0">Aa</span>
          </button>
        );
      })}
    </div>
  );
}

interface CreateNotebookModalProps {
  isOpen: boolean;
  theme?: ThemeStyle;
  onClose: () => void;
  onCreate: (data: {
    title: string;
    description: string;
    notebookType: NotebookType;
    journalYear: number;
    coverColor: string;
    coverMaterial: CoverMaterial;
    coverAccent: CoverAccent;
    bindingStyle: BindingStyle;
    defaultPaperStyle: PaperStyle;
    defaultPageColor: string;
    defaultFontFamily: string;
    coverElements?: CoverElement[];
    titleOffsetX?: number;
    titleOffsetY?: number;
    titleBgColor?: string;
    titleTextColor?: string;
    hideTitleBox?: boolean;
    isPublic?: boolean;
  }) => void;
}

export function CreateNotebookModal({
  isOpen,
  theme = 'warm-ivory',
  onClose,
  onCreate,
}: CreateNotebookModalProps) {
  const [title, setTitle] = useState('Autumn Reflections');
  const [description, setDescription] = useState('');
  const [notebookType, setNotebookType] = useState<NotebookType>('daily');
  const [journalYear, setJournalYear] = useState<number>(new Date().getFullYear());
  const [coverColor, setCoverColor] = useState<string>(COVER_SWATCHES[0].hex);
  const [coverMaterial, setCoverMaterial] = useState<CoverMaterial>('linen');
  const [bindingStyle, setBindingStyle] = useState<BindingStyle>('hardcover');
  const [defaultPaperStyle, setDefaultPaperStyle] = useState<PaperStyle>('ruled');
  const [defaultPageColor, setDefaultPageColor] = useState<string>('#FAF6F0');
  const [defaultFontFamily, setDefaultFontFamily] = useState<string>('Caveat');
  const [coverElements, setCoverElements] = useState<CoverElement[]>([]);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [titleOffsetX, setTitleOffsetX] = useState(52);
  const [titleOffsetY, setTitleOffsetY] = useState(42);
  const [titleBgColor, setTitleBgColor] = useState<string | undefined>(undefined);
  const [titleTextColor, setTitleTextColor] = useState<string | undefined>(undefined);
  const [hideTitleBox, setHideTitleBox] = useState(false);
  const [isPublic, setIsPublic] = useState(false);

  if (!isOpen) return null;
  const pal = getThemePalette(theme);

  const handleAddCoverPhoto = async (file: File) => {
    try {
      const { dataUrl } = await compressUploadedImageToDataUrl(file);
      const newEl: CoverElement = {
        id: `cel-${Date.now()}`,
        kind: 'photo',
        x: 52,
        y: 66,
        width: 52,
        rotation: 0,
        dataUrl,
      };
      setCoverElements((prev) => [...prev, newEl]);
      setSelectedElementId(newEl.id);
    } catch {
      // ignore invalid image
    }
  };

  const handleAddCoverText = () => {
    const newEl: CoverElement = {
      id: `cel-${Date.now()}`,
      kind: 'text',
      x: 52,
      y: 74,
      width: 76,
      rotation: 0,
      text: 'Personal Notes',
      fontFamily: defaultFontFamily,
      fontSize: 18,
      color: '#2C241E',
    };
    setCoverElements((prev) => [...prev, newEl]);
    setSelectedElementId(newEl.id);
  };

  const handleUpdateCoverElement = (id: string, patch: Partial<CoverElement>) => {
    setCoverElements((prev) => prev.map((el) => (el.id === id ? { ...el, ...patch } : el)));
  };

  const handleRemoveCoverElement = (id: string) => {
    setCoverElements((prev) => prev.filter((el) => el.id !== id));
    setSelectedElementId((prev) => (prev === id ? null : prev));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onCreate({
      title: title.trim(),
      description: description.trim(),
      notebookType,
      journalYear,
      coverColor,
      coverMaterial,
      coverAccent: 'none',
      bindingStyle,
      defaultPaperStyle,
      defaultPageColor,
      defaultFontFamily,
      coverElements,
      titleOffsetX,
      titleOffsetY,
      titleBgColor,
      titleTextColor,
      hideTitleBox,
      isPublic,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-notebook-title"
    >
      <div
        className={`w-full max-w-4xl ${pal.modalBg} ${pal.textPrimary} rounded-[18px] border ${pal.border} overflow-hidden flex flex-col max-h-[94dvh] sm:max-h-[90vh]`}
        style={{ boxShadow: 'var(--shadow-lifted)' }}
      >
        <div
          className={`flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4 border-b ${pal.borderSubtle} ${pal.modalHeaderBg}`}
        >
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 opacity-80" />
            <h2
              id="create-notebook-title"
              className="text-xl sm:text-2xl font-semibold tracking-tight"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              New Notebook
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className={`w-10 h-10 rounded-[12px] flex items-center justify-center ${pal.textSecondary} hover:opacity-80 transition-colors cursor-pointer`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 sm:gap-8 items-start">
            <div
              className={`md:col-span-5 flex flex-col items-center justify-center ${pal.panelBg} rounded-[12px] p-4 sm:p-6 border ${pal.borderSubtle}`}
            >
              <NotebookCoverPreviewCard
                title={title}
                description={description}
                coverColor={coverColor}
                coverMaterial={coverMaterial}
                bindingStyle={bindingStyle}
                defaultFontFamily={defaultFontFamily}
                titleOffsetX={titleOffsetX}
                titleOffsetY={titleOffsetY}
                titleBgColor={titleBgColor}
                titleTextColor={titleTextColor}
                hideTitleBox={hideTitleBox}
                coverElements={coverElements}
                selectedElementId={selectedElementId}
                onSelectElement={setSelectedElementId}
                onUpdateElement={handleUpdateCoverElement}
                onRemoveElement={handleRemoveCoverElement}
                onMoveTitle={(x, y) => {
                  setTitleOffsetX(x);
                  setTitleOffsetY(y);
                }}
                onToggleHideTitleBox={setHideTitleBox}
                interactive
              />
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                {!hideTitleBox && (
                  <button
                    type="button"
                    onClick={() => {
                      setTitleOffsetX(52);
                      setTitleOffsetY(42);
                    }}
                    className={`px-2.5 py-1.5 rounded-[8px] text-xs font-medium flex items-center gap-1 ${pal.secondaryBtn} cursor-pointer`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Center
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setHideTitleBox((prev) => !prev)}
                  className={`px-2.5 py-1.5 rounded-[8px] text-xs font-medium flex items-center gap-1.5 ${pal.secondaryBtn} cursor-pointer`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  {hideTitleBox ? 'Show Title Box' : 'Hide Title Box'}
                </button>
              </div>
            </div>

            <div className="md:col-span-7 space-y-4">
              <div>
                <label
                  className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary} mb-2`}
                >
                  Format
                </label>
                <div className="grid grid-cols-3 gap-2.5">
                  {(
                    [
                      { id: 'daily', label: 'Daily Journal' },
                      { id: 'free', label: 'Freeform' },
                      { id: 'notes', label: 'Study Notes' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setNotebookType(item.id)}
                      className={`p-3 rounded-[12px] border text-center transition-all cursor-pointer ${
                        notebookType === item.id
                          ? `${pal.primaryBtn} shadow-xs`
                          : `${pal.cardBg} ${pal.textPrimary} ${pal.border}`
                      }`}
                    >
                      <div className="text-sm font-semibold">{item.label}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="nb-title-input"
                    className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary} mb-1.5`}
                  >
                    Title
                  </label>
                  <input
                    id="nb-title-input"
                    type="text"
                    required
                    maxLength={80}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Notebook Title"
                    className={`w-full px-3.5 py-2.5 rounded-[12px] ${pal.inputBg} border ${pal.border} ${pal.textPrimary} text-sm`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="nb-year-input"
                    className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary} mb-1.5`}
                  >
                    Year
                  </label>
                  <input
                    id="nb-year-input"
                    type="number"
                    min={1970}
                    max={2100}
                    value={journalYear}
                    onChange={(e) => setJournalYear(Number(e.target.value) || 2026)}
                    className={`w-full px-3.5 py-2.5 rounded-[12px] ${pal.inputBg} border ${pal.border} ${pal.textPrimary} text-sm font-mono`}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="nb-desc-input"
                  className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary} mb-1.5`}
                >
                  Subtitle
                </label>
                <input
                  id="nb-desc-input"
                  type="text"
                  maxLength={160}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional subtitle"
                  className={`w-full px-3.5 py-2.5 rounded-[12px] ${pal.inputBg} border ${pal.border} ${pal.textPrimary} text-sm`}
                />
              </div>

              {/* Cover Artwork & Attachments (Full-Bleed Covers, Images & Text at Creation Time) */}
              <CoverCustomizationControls
                pal={pal}
                defaultFontFamily={defaultFontFamily}
                notebookTitle={title}
                coverElements={coverElements}
                selectedElementId={selectedElementId}
                onSelectElement={setSelectedElementId}
                onSetBackdrop={(backdrop) => setCoverElements((prev) => upsertCoverBackdrop(prev, backdrop))}
                onUpdateBackdrop={(patch) =>
                  setCoverElements((prev) => {
                    const current = getCoverBackdrop(prev);
                    if (!current || !current.dataUrl) return prev;
                    return upsertCoverBackdrop(prev, { ...current, ...patch, dataUrl: current.dataUrl });
                  })
                }
                onRemoveBackdrop={() => setCoverElements((prev) => removeCoverBackdrop(prev))}
                onAddPhotoElement={handleAddCoverPhoto}
                onAddTextElement={handleAddCoverText}
                onUpdateElement={handleUpdateCoverElement}
                onRemoveElement={handleRemoveCoverElement}
              />

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label
                    className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary}`}
                  >
                    Cover Color
                  </label>
                  <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                    <Palette className="w-3.5 h-3.5" />
                    <span>Custom</span>
                    <input
                      type="color"
                      value={coverColor}
                      onChange={(e) => setCoverColor(e.target.value)}
                      className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap gap-2">
                  {COVER_SWATCHES.map((swatch) => (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => setCoverColor(swatch.hex)}
                      title={swatch.name}
                      aria-label={`Cover color ${swatch.name}`}
                      className={`w-8 h-8 rounded-[6px] border transition-transform flex items-center justify-center cursor-pointer ${
                        coverColor.toLowerCase() === swatch.hex.toLowerCase()
                          ? 'scale-110 ring-2 ring-[#524035] border-white'
                          : 'border-black/15 hover:scale-105'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    >
                      {coverColor.toLowerCase() === swatch.hex.toLowerCase() && (
                        <Check className="w-4 h-4 text-white drop-shadow" />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <TitleBoxStyleControls
                titleBgColor={titleBgColor}
                titleTextColor={titleTextColor}
                onChangeBg={setTitleBgColor}
                onChangeText={setTitleTextColor}
                pal={pal}
              />

              <PageColorSelector
                value={defaultPageColor}
                onChange={setDefaultPageColor}
                pal={pal}
              />

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label
                    className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary} mb-1.5`}
                  >
                    Binding
                  </label>
                  <select
                    data-testid="create-binding-select"
                    value={bindingStyle}
                    onChange={(e) => setBindingStyle(e.target.value as BindingStyle)}
                    className={`w-full px-3 py-2.5 rounded-[12px] ${pal.inputBg} border ${pal.border} ${pal.textPrimary} text-xs`}
                  >
                    <option value="hardcover">Hardcover</option>
                    <option value="spiral">Spiral</option>
                    <option value="top-bound">Top-Bound</option>
                    <option value="stitched">Stitched</option>
                    <option value="softcover">Softcover</option>
                  </select>
                </div>
                <div>
                  <label
                    className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary} mb-1.5`}
                  >
                    Material
                  </label>
                  <select
                    value={coverMaterial}
                    onChange={(e) => setCoverMaterial(e.target.value as CoverMaterial)}
                    className={`w-full px-3 py-2.5 rounded-[12px] ${pal.inputBg} border ${pal.border} ${pal.textPrimary} text-xs`}
                  >
                    <option value="linen">Linen</option>
                    <option value="leather">Leather</option>
                    <option value="kraft">Kraft</option>
                    <option value="buckram">Buckram</option>
                  </select>
                </div>
                <div>
                  <label
                    className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary} mb-1.5`}
                  >
                    Ruling
                  </label>
                  <select
                    value={defaultPaperStyle}
                    onChange={(e) => setDefaultPaperStyle(e.target.value as PaperStyle)}
                    className={`w-full px-3 py-2.5 rounded-[12px] ${pal.inputBg} border ${pal.border} ${pal.textPrimary} text-xs`}
                  >
                    <option value="ruled">Ruled</option>
                    <option value="dotted">Dotted</option>
                    <option value="blank">Blank</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary} mb-1.5`}
                >
                  Font Style
                </label>
                <VisualFontSelector
                  value={defaultFontFamily}
                  onChange={setDefaultFontFamily}
                  pal={pal}
                />
              </div>

              <div
                className={`flex items-center justify-between p-3 rounded-[12px] ${pal.panelBg} border ${pal.borderSubtle}`}
              >
                <div className="flex items-center gap-2.5">
                  {isPublic ? (
                    <Globe className="w-4 h-4 text-emerald-700 shrink-0" />
                  ) : (
                    <Lock className="w-4 h-4 opacity-75 shrink-0" />
                  )}
                  <div>
                    <div className="text-xs font-semibold">
                      {isPublic ? 'Public Book' : 'Private Book'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="create-notebook-privacy-toggle"
                  onClick={() => setIsPublic((prev) => !prev)}
                  className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold flex items-center gap-1.5 ${
                    isPublic ? pal.primaryBtn : pal.secondaryBtn
                  } cursor-pointer`}
                >
                  {isPublic ? 'Public' : 'Private'}
                </button>
              </div>
            </div>
          </div>

          <div
            className={`mt-6 pt-4 border-t ${pal.borderSubtle} flex items-center justify-end gap-3`}
          >
            <button
              type="button"
              onClick={onClose}
              className={`px-5 py-2.5 min-h-[44px] rounded-[12px] text-sm font-medium ${pal.secondaryBtn} transition-colors cursor-pointer`}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={`px-6 py-2.5 min-h-[44px] rounded-[12px] ${pal.primaryBtn} text-sm font-medium shadow-sm transition-colors cursor-pointer flex items-center gap-2`}
            >
              <Sparkles className="w-4 h-4" />
              Create
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface NotebookSettingsModalProps {
  notebook: Notebook | null;
  theme?: ThemeStyle;
  onClose: () => void;
  onSave: (notebookId: string, updates: Partial<Notebook>) => void;
  onDelete: (notebookId: string) => void;
}

export function NotebookSettingsModal({
  notebook,
  theme = 'warm-ivory',
  onClose,
  onSave,
  onDelete,
}: NotebookSettingsModalProps) {
  const [title, setTitle] = useState(notebook?.title || '');
  const [description, setDescription] = useState(notebook?.description || '');
  const [coverColor, setCoverColor] = useState(notebook?.coverColor || '#D8CFC4');
  const [coverMaterial, setCoverMaterial] = useState<CoverMaterial>(
    notebook?.coverMaterial || 'linen',
  );
  const [bindingStyle, setBindingStyle] = useState<BindingStyle>(
    notebook?.bindingStyle || 'hardcover',
  );
  const [defaultPaperStyle, setDefaultPaperStyle] = useState<PaperStyle>(
    notebook?.defaultPaperStyle || 'ruled',
  );
  const [defaultPageColor, setDefaultPageColor] = useState<string>(
    notebook?.defaultPageColor || '#FAF6F0',
  );
  const [defaultFontFamily, setDefaultFontFamily] = useState<string>(
    notebook?.defaultFontFamily || 'Caveat',
  );
  const [coverElements, setCoverElements] = useState<CoverElement[]>(
    Array.isArray(notebook?.coverElements) ? notebook.coverElements : [],
  );
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [titleOffsetX, setTitleOffsetX] = useState<number>(notebook?.titleOffsetX ?? 52);
  const [titleOffsetY, setTitleOffsetY] = useState<number>(notebook?.titleOffsetY ?? 42);
  const [titleBgColor, setTitleBgColor] = useState<string | undefined>(notebook?.titleBgColor);
  const [titleTextColor, setTitleTextColor] = useState<string | undefined>(notebook?.titleTextColor);
  const [hideTitleBox, setHideTitleBox] = useState<boolean>(Boolean(notebook?.hideTitleBox));
  const [isPublic, setIsPublic] = useState<boolean>(Boolean(notebook?.isPublic));
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!notebook) return;
    setTitle(notebook.title || '');
    setDescription(notebook.description || '');
    setCoverColor(notebook.coverColor || '#D8CFC4');
    setCoverMaterial(notebook.coverMaterial || 'linen');
    setBindingStyle(notebook.bindingStyle || 'hardcover');
    setDefaultPaperStyle(notebook.defaultPaperStyle || 'ruled');
    setDefaultPageColor(notebook.defaultPageColor || '#FAF6F0');
    setDefaultFontFamily(notebook.defaultFontFamily || 'Caveat');
    setCoverElements(Array.isArray(notebook.coverElements) ? notebook.coverElements : []);
    setTitleOffsetX(notebook.titleOffsetX ?? 52);
    setTitleOffsetY(notebook.titleOffsetY ?? 42);
    setTitleBgColor(notebook.titleBgColor);
    setTitleTextColor(notebook.titleTextColor);
    setHideTitleBox(Boolean(notebook.hideTitleBox));
    setIsPublic(Boolean(notebook.isPublic));
    setSelectedElementId(null);
    setConfirmDelete(false);
  }, [notebook]);

  if (!notebook) return null;
  const pal = getThemePalette(theme);

  const handleAddCoverPhoto = async (file: File) => {
    try {
      const { dataUrl } = await compressUploadedImageToDataUrl(file);
      const newEl: CoverElement = {
        id: `cel-${Date.now()}`,
        kind: 'photo',
        x: 52,
        y: 66,
        width: 52,
        rotation: 0,
        dataUrl,
      };
      setCoverElements((prev) => [...prev, newEl]);
      setSelectedElementId(newEl.id);
    } catch {
      // ignore invalid image
    }
  };

  const handleAddCoverText = () => {
    const newEl: CoverElement = {
      id: `cel-${Date.now()}`,
      kind: 'text',
      x: 52,
      y: 74,
      width: 76,
      rotation: 0,
      text: 'Personal Notes',
      fontFamily: defaultFontFamily,
      fontSize: 18,
      color: '#2C241E',
    };
    setCoverElements((prev) => [...prev, newEl]);
    setSelectedElementId(newEl.id);
  };

  const handleUpdateCoverElement = (id: string, patch: Partial<CoverElement>) => {
    setCoverElements((prev) => prev.map((el) => (el.id === id ? { ...el, ...patch } : el)));
  };

  const handleRemoveCoverElement = (id: string) => {
    setCoverElements((prev) => prev.filter((el) => el.id !== id));
    setSelectedElementId((prev) => (prev === id ? null : prev));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(notebook.id, {
      title: title.trim() || 'Untitled Notebook',
      description: description.trim(),
      coverColor,
      coverMaterial,
      coverAccent: 'none',
      bindingStyle,
      defaultPaperStyle,
      defaultPageColor,
      defaultFontFamily,
      coverElements,
      titleOffsetX,
      titleOffsetY,
      titleBgColor: titleBgColor || '',
      titleTextColor: titleTextColor || '',
      hideTitleBox,
      isPublic,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-notebook-title"
    >
      <div
        className={`w-full max-w-4xl ${pal.modalBg} ${pal.textPrimary} rounded-[18px] border ${pal.border} overflow-hidden flex flex-col max-h-[94dvh] sm:max-h-[92vh]`}
        style={{ boxShadow: 'var(--shadow-lifted)' }}
      >
        <div
          className={`flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4 border-b ${pal.borderSubtle} ${pal.modalHeaderBg}`}
        >
          <h2
            id="edit-notebook-title"
            className="text-xl sm:text-2xl font-semibold"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Notebook Studio
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className={`w-10 h-10 rounded-[12px] flex items-center justify-center ${pal.textSecondary} hover:opacity-80 cursor-pointer`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-5 overflow-y-auto">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 sm:gap-6 items-start">
            {/* Live Cover Preview */}
            <div
              className={`md:col-span-5 flex flex-col items-center justify-center ${pal.panelBg} rounded-[14px] p-4 sm:p-5 border ${pal.borderSubtle}`}
            >
              <NotebookCoverPreviewCard
                title={title}
                description={description}
                coverColor={coverColor}
                coverMaterial={coverMaterial}
                bindingStyle={bindingStyle}
                defaultFontFamily={defaultFontFamily}
                titleOffsetX={titleOffsetX}
                titleOffsetY={titleOffsetY}
                titleBgColor={titleBgColor}
                titleTextColor={titleTextColor}
                hideTitleBox={hideTitleBox}
                coverElements={coverElements}
                selectedElementId={selectedElementId}
                onSelectElement={setSelectedElementId}
                onUpdateElement={handleUpdateCoverElement}
                onRemoveElement={handleRemoveCoverElement}
                onMoveTitle={(x, y) => {
                  setTitleOffsetX(x);
                  setTitleOffsetY(y);
                }}
                onToggleHideTitleBox={setHideTitleBox}
                interactive
              />

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {!hideTitleBox && (
                  <button
                    type="button"
                    onClick={() => {
                      setTitleOffsetX(52);
                      setTitleOffsetY(42);
                    }}
                    className={`px-2.5 py-1.5 rounded-[8px] text-xs font-medium flex items-center gap-1 ${pal.secondaryBtn} cursor-pointer`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Center
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setHideTitleBox((prev) => !prev)}
                  className={`px-2.5 py-1.5 rounded-[8px] text-xs font-medium flex items-center gap-1 ${pal.secondaryBtn} cursor-pointer`}
                >
                  {hideTitleBox ? 'Show Title Box' : 'Hide Title Box'}
                </button>
              </div>
            </div>

            {/* Cover Controls */}
            <div className="md:col-span-7 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary} mb-1`}
                  >
                    Title
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className={`w-full px-3.5 py-2 rounded-[10px] ${pal.inputBg} border ${pal.border} ${pal.textPrimary} text-sm`}
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label
                      className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary}`}
                    >
                      Subtitle
                    </label>
                    {description && (
                      <button
                        type="button"
                        onClick={() => setDescription('')}
                        className="text-[11px] text-[#9C3D35] hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    maxLength={160}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Optional subtitle"
                    className={`w-full px-3.5 py-2 rounded-[10px] ${pal.inputBg} border ${pal.border} ${pal.textPrimary} text-sm`}
                  />
                </div>
              </div>

              {/* Cover Artwork & Attachments (Full-Bleed Covers, Images & Text) */}
              <CoverCustomizationControls
                pal={pal}
                defaultFontFamily={defaultFontFamily}
                notebookTitle={title}
                coverElements={coverElements}
                selectedElementId={selectedElementId}
                onSelectElement={setSelectedElementId}
                onSetBackdrop={(backdrop) => setCoverElements((prev) => upsertCoverBackdrop(prev, backdrop))}
                onUpdateBackdrop={(patch) =>
                  setCoverElements((prev) => {
                    const current = getCoverBackdrop(prev);
                    if (!current || !current.dataUrl) return prev;
                    return upsertCoverBackdrop(prev, { ...current, ...patch, dataUrl: current.dataUrl });
                  })
                }
                onRemoveBackdrop={() => setCoverElements((prev) => removeCoverBackdrop(prev))}
                onAddPhotoElement={handleAddCoverPhoto}
                onAddTextElement={handleAddCoverText}
                onUpdateElement={handleUpdateCoverElement}
                onRemoveElement={handleRemoveCoverElement}
              />

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label
                    className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary}`}
                  >
                    Cover Color
                  </label>
                  <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                    <Palette className="w-3.5 h-3.5" />
                    <span>Custom</span>
                    <input
                      type="color"
                      value={coverColor}
                      onChange={(e) => setCoverColor(e.target.value)}
                      className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-6 sm:grid-cols-8 gap-2">
                  {COVER_SWATCHES.map((swatch) => (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => setCoverColor(swatch.hex)}
                      title={swatch.name}
                      className={`h-8 rounded-[6px] border transition-transform flex items-center justify-center cursor-pointer ${
                        coverColor.toLowerCase() === swatch.hex.toLowerCase()
                          ? 'scale-105 ring-2 ring-[#524035] border-white'
                          : 'border-black/15 hover:scale-105'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    >
                      {coverColor.toLowerCase() === swatch.hex.toLowerCase() && (
                        <Check className="w-3.5 h-3.5 text-white drop-shadow" />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <TitleBoxStyleControls
                titleBgColor={titleBgColor}
                titleTextColor={titleTextColor}
                onChangeBg={setTitleBgColor}
                onChangeText={setTitleTextColor}
                pal={pal}
              />

              <PageColorSelector
                value={defaultPageColor}
                onChange={setDefaultPageColor}
                pal={pal}
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label
                    className={`block text-[11px] font-mono uppercase tracking-wider ${pal.textSecondary} mb-1`}
                  >
                    Binding
                  </label>
                  <select
                    data-testid="settings-binding-select"
                    value={bindingStyle}
                    onChange={(e) => setBindingStyle(e.target.value as BindingStyle)}
                    className={`w-full px-2.5 py-2 rounded-[10px] ${pal.inputBg} border ${pal.border} ${pal.textPrimary} text-xs`}
                  >
                    <option value="hardcover">Hardcover</option>
                    <option value="spiral">Spiral</option>
                    <option value="top-bound">Top-Bound</option>
                    <option value="stitched">Stitched</option>
                    <option value="softcover">Softcover</option>
                  </select>
                </div>
                <div>
                  <label
                    className={`block text-[11px] font-mono uppercase tracking-wider ${pal.textSecondary} mb-1`}
                  >
                    Material
                  </label>
                  <select
                    value={coverMaterial}
                    onChange={(e) => setCoverMaterial(e.target.value as CoverMaterial)}
                    className={`w-full px-2.5 py-2 rounded-[10px] ${pal.inputBg} border ${pal.border} ${pal.textPrimary} text-xs`}
                  >
                    <option value="linen">Linen</option>
                    <option value="leather">Leather</option>
                    <option value="kraft">Kraft</option>
                    <option value="buckram">Buckram</option>
                  </select>
                </div>
                <div>
                  <label
                    className={`block text-[11px] font-mono uppercase tracking-wider ${pal.textSecondary} mb-1`}
                  >
                    Ruling
                  </label>
                  <select
                    value={defaultPaperStyle}
                    onChange={(e) => setDefaultPaperStyle(e.target.value as PaperStyle)}
                    className={`w-full px-2.5 py-2 rounded-[10px] ${pal.inputBg} border ${pal.border} ${pal.textPrimary} text-xs`}
                  >
                    <option value="ruled">Ruled</option>
                    <option value="dotted">Dotted</option>
                    <option value="blank">Blank</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary} mb-1.5`}
                >
                  Font Style
                </label>
                <VisualFontSelector
                  value={defaultFontFamily}
                  onChange={setDefaultFontFamily}
                  pal={pal}
                />
              </div>

              <div
                className={`flex items-center justify-between p-3 rounded-[12px] ${pal.panelBg} border ${pal.borderSubtle}`}
              >
                <div className="flex items-center gap-2.5">
                  {isPublic ? (
                    <Globe className="w-4 h-4 text-emerald-700 shrink-0" />
                  ) : (
                    <Lock className="w-4 h-4 opacity-75 shrink-0" />
                  )}
                  <div className="text-xs font-semibold">
                    {isPublic ? 'Public Book' : 'Private Book'}
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="settings-notebook-privacy-toggle"
                  onClick={() => setIsPublic((prev) => !prev)}
                  className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold flex items-center gap-1.5 ${
                    isPublic ? pal.primaryBtn : pal.secondaryBtn
                  } cursor-pointer`}
                >
                  {isPublic ? 'Public' : 'Private'}
                </button>
              </div>
            </div>
          </div>

          <div
            className={`pt-4 border-t ${pal.borderSubtle} flex items-center justify-between gap-3`}
          >
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="px-4 py-2.5 min-h-[44px] rounded-[12px] text-xs font-medium text-[#9C3D35] hover:bg-[#9C3D35]/10 transition-colors cursor-pointer"
              >
                Delete Notebook
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onDelete(notebook.id);
                    onClose();
                  }}
                  className="px-4 py-2 min-h-[40px] rounded-[12px] bg-[#9C3D35] text-white text-xs font-medium hover:bg-[#7D2E27] cursor-pointer"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className={`px-3 py-2 text-xs ${pal.textSecondary} cursor-pointer`}
                >
                  Cancel
                </button>
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className={`px-4 py-2.5 min-h-[44px] rounded-[12px] text-sm font-medium ${pal.secondaryBtn} cursor-pointer`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`px-5 py-2.5 min-h-[44px] rounded-[12px] ${pal.primaryBtn} text-sm font-medium cursor-pointer`}
              >
                Save
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

interface AppSettingsModalProps {
  isOpen: boolean;
  initialTab?: 'profile' | 'settings' | 'appearance';
  profile: UserProfile;
  userEmail?: string | null;
  notebooks?: Notebook[];
  pagesByNotebook?: Record<string, NotebookPage[]>;
  loans?: NotebookLoan[];
  publicNotebooks?: PublicNotebookRecord[];
  publicWriters?: PublicWriterProfile[];
  currentVoterId?: string;
  onClose: () => void;
  onUpdateProfile: (patch: Partial<UserProfile>) => void;
  onToggleNotebookPublic?: (notebookId: string, nextIsPublic: boolean) => void;
  onToggleLikePublicBook?: (notebookId: string) => void;
  onOpenPublicNotebook?: (record: PublicNotebookRecord) => void;
  onOpenOwnNotebook?: (notebookId: string) => void;
  onOpenLoginModal?: () => void;
  onSignOut?: () => void;
  onRevokeLoan?: (loanId: string) => void;
  onDeleteLoan?: (loanId: string) => void;
  onClearInactiveLoans?: () => void;
  onCopyLoanShareUrl?: (loan: NotebookLoan) => void;
  onOpenLoanNotebook?: (loan: NotebookLoan) => void;
}

export function AppSettingsModal({
  isOpen,
  initialTab = 'profile',
  profile,
  userEmail = null,
  notebooks = [],
  pagesByNotebook = {},
  loans = [],
  publicNotebooks = [],
  publicWriters = [],
  currentVoterId = '',
  onClose,
  onUpdateProfile,
  onToggleNotebookPublic,
  onToggleLikePublicBook,
  onOpenPublicNotebook,
  onOpenOwnNotebook,
  onOpenLoginModal,
  onSignOut,
  onRevokeLoan,
  onDeleteLoan,
  onClearInactiveLoans,
  onCopyLoanShareUrl,
  onOpenLoanNotebook,
}: AppSettingsModalProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedWriterFilterUid, setSelectedWriterFilterUid] = useState<string | null>(null);
  const [activeSettingsTab, setActiveSettingsTab] = useState<'appearance' | 'settings'>(
    initialTab === 'settings' ? 'settings' : 'appearance',
  );
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen && (initialTab === 'appearance' || initialTab === 'settings')) {
      setActiveSettingsTab(initialTab);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;
  const pal = getThemePalette(profile.theme);

  const isProfileView = initialTab === 'profile';

  const publicLikesMap: Record<string, number> = {};
  for (const pub of publicNotebooks) {
    publicLikesMap[pub.notebookId] = pub.likesCount;
  }

  const socialStats = computeWriterSocialStats(notebooks, pagesByNotebook, publicLikesMap);
  const allPages = Object.values(pagesByNotebook).flat();
  const totalPagesCount = allPages.length;
  const totalWordsCount = calculateNotebookWordCount(allPages);
  const nowMs = Date.now();
  const hasInactiveLoans = loans.some((l) => !isLoanActive(l, nowMs));

  const filteredPublicNotebooks = selectedWriterFilterUid
    ? publicNotebooks.filter((rec) => rec.ownerUid === selectedWriterFilterUid)
    : publicNotebooks;

  const selectedWriterProfile = selectedWriterFilterUid
    ? publicWriters.find((w) => w.uid === selectedWriterFilterUid) || null
    : null;

  const handleAvatarUpload = async (file: File) => {
    try {
      const { dataUrl } = await compressUploadedImageToDataUrl(file);
      onUpdateProfile({ avatarUrl: dataUrl });
    } catch {
      // ignore invalid image
    }
  };

  // --- Full-Screen Social Platform View when Profile is opened ---
  if (isProfileView) {
    return (
      <div
        data-testid="fullscreen-social-profile"
        className={`fixed inset-0 z-50 w-screen h-dvh overflow-y-auto ${pal.modalBg} ${pal.textPrimary} flex flex-col`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sanctuary-settings-title"
      >
        <input
          ref={avatarFileInputRef}
          data-testid="profile-avatar-file-input"
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              void handleAvatarUpload(f);
              e.target.value = '';
            }
          }}
        />

        {/* Sticky Full-Screen Profile Header */}
        <header
          className={`sticky top-0 z-30 flex items-center justify-between px-4 py-3 sm:px-8 sm:py-4 border-b ${pal.borderSubtle} ${pal.modalHeaderBg} backdrop-blur-md`}
        >
          <div className="flex items-center gap-3">
            <button
              type="button"
              data-testid="close-fullscreen-profile-btn"
              onClick={onClose}
              aria-label="Back"
              title="Back"
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-all hover:scale-105 ${pal.secondaryBtn} cursor-pointer`}
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2">
              <User className="w-5 h-5 opacity-80 hidden sm:inline" />
              <h2
                id="sanctuary-settings-title"
                className="text-lg sm:text-2xl font-semibold tracking-tight"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Profile
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {userEmail ? (
              <button
                type="button"
                data-testid="profile-signout-btn"
                onClick={onSignOut}
                className={`px-3.5 py-2 min-h-[40px] rounded-[10px] text-xs font-semibold flex items-center gap-1.5 ${pal.secondaryBtn} cursor-pointer`}
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="profile-login-btn"
                onClick={onOpenLoginModal}
                className={`px-4 py-2 min-h-[40px] rounded-[10px] text-xs font-semibold flex items-center gap-1.5 ${pal.primaryBtn} cursor-pointer`}
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Login</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Full-Screen Social Content */}
        <div className="flex-1 w-full max-w-6xl mx-auto px-4 py-6 sm:px-8 sm:py-8 space-y-8">
          {/* Writer Identity Hero Card: Avatar Photo Upload, Writer Name, Bio & Social Stats */}
          <section
            className={`p-5 sm:p-7 rounded-[18px] ${pal.panelBg} border ${pal.border} grid grid-cols-1 lg:grid-cols-12 gap-6 items-center`}
          >
            <div className="lg:col-span-7 flex flex-col sm:flex-row items-start sm:items-center gap-5">
              {/* Avatar with Photo Upload */}
              <div className="flex flex-col items-center gap-2 shrink-0">
                <div className="relative w-22 h-22 sm:w-24 sm:h-24 rounded-full overflow-hidden border-2 border-[#524035]/35 bg-[#524035] text-[#FAF6F0] flex items-center justify-center text-2xl font-bold shadow-md">
                  {profile.avatarUrl ? (
                    <img
                      src={profile.avatarUrl}
                      alt={profile.displayName || 'Writer avatar'}
                      data-testid="profile-avatar-img"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>{(userEmail || profile.displayName || 'D')[0].toUpperCase()}</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="profile-avatar-upload-btn"
                    onClick={() => avatarFileInputRef.current?.click()}
                    className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold flex items-center gap-1 ${pal.secondaryBtn} cursor-pointer`}
                  >
                    <Camera className="w-3 h-3" />
                    <span>{profile.avatarUrl ? 'Change Photo' : 'Add Photo'}</span>
                  </button>
                  {profile.avatarUrl && (
                    <button
                      type="button"
                      onClick={() => onUpdateProfile({ avatarUrl: undefined })}
                      className="px-2 py-1 rounded-[8px] text-[11px] text-[#9C3D35] hover:bg-[#9C3D35]/10 cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>

              {/* Editable Writer Name & Bio */}
              <div className="flex-1 w-full space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="writer-name-input"
                      className={`block text-[11px] font-mono uppercase tracking-wider ${pal.textSecondary} mb-1`}
                    >
                      Writer Name
                    </label>
                    <input
                      id="writer-name-input"
                      type="text"
                      maxLength={80}
                      value={profile.displayName}
                      onChange={(e) => onUpdateProfile({ displayName: e.target.value })}
                      className={`w-full px-3 py-2 rounded-[10px] ${pal.inputBg} border ${pal.border} ${pal.textPrimary} text-sm font-semibold`}
                    />
                  </div>
                  <div>
                    <label
                      className={`block text-[11px] font-mono uppercase tracking-wider ${pal.textSecondary} mb-1`}
                    >
                      Account
                    </label>
                    <div
                      className={`px-3 py-2 rounded-[10px] ${pal.cardBg} border ${pal.borderSubtle} text-xs truncate`}
                    >
                      {userEmail ? userEmail : 'Guest'}
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="writer-bio-input"
                    className={`block text-[11px] font-mono uppercase tracking-wider ${pal.textSecondary} mb-1`}
                  >
                    Bio
                  </label>
                  <input
                    id="writer-bio-input"
                    data-testid="profile-bio-input"
                    type="text"
                    maxLength={180}
                    value={profile.bio || ''}
                    onChange={(e) => onUpdateProfile({ bio: e.target.value })}
                    placeholder="Short writer bio..."
                    className={`w-full px-3 py-2 rounded-[10px] ${pal.inputBg} border ${pal.border} ${pal.textPrimary} text-xs sm:text-sm`}
                  />
                </div>
              </div>
            </div>

            {/* Writer Social & Writing Metrics (Public Books, Likes, Pages, Words) */}
            <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
              <div className={`p-3 rounded-[12px] ${pal.cardBg} border ${pal.borderSubtle}`}>
                <div
                  data-testid="profile-public-books-stat"
                  className="text-lg font-bold font-mono"
                >
                  {socialStats.publicCount}
                </div>
                <div className={`text-[11px] ${pal.textSecondary}`}>Public</div>
              </div>
              <div className={`p-3 rounded-[12px] ${pal.cardBg} border ${pal.borderSubtle}`}>
                <div
                  data-testid="profile-total-likes-stat"
                  className="text-lg font-bold font-mono text-[#9C3D35] flex items-center justify-center gap-1"
                >
                  <Heart className="w-3.5 h-3.5 fill-current" />
                  <span>{socialStats.totalLikesReceived}</span>
                </div>
                <div className={`text-[11px] ${pal.textSecondary}`}>Likes</div>
              </div>
              <div className={`p-3 rounded-[12px] ${pal.cardBg} border ${pal.borderSubtle}`}>
                <div className="text-lg font-bold font-mono">{totalPagesCount}</div>
                <div className={`text-[11px] ${pal.textSecondary}`}>Pages</div>
              </div>
              <div className={`p-3 rounded-[12px] ${pal.cardBg} border ${pal.borderSubtle}`}>
                <div className="text-lg font-bold font-mono">{totalWordsCount}</div>
                <div className={`text-[11px] ${pal.textSecondary}`}>Words</div>
              </div>
            </div>
          </section>

          {/* Two-Column Full-Screen Social Platform Grid: Your Public Books + Community Public Books */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Only Publicly Shared Books Written by This User */}
            <section className="lg:col-span-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3
                  className="text-base sm:text-lg font-semibold"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Your Public Books ({notebooks.filter((n) => Boolean(n.isPublic)).length})
                </h3>
              </div>

              {notebooks.filter((n) => Boolean(n.isPublic)).length === 0 ? (
                <div
                  data-testid="profile-no-public-books-empty"
                  className={`p-5 rounded-[14px] ${pal.panelBg} border ${pal.borderSubtle} text-center text-xs ${pal.textSecondary} space-y-1.5`}
                >
                  <Globe className="w-5 h-5 mx-auto opacity-65" />
                  <p>No public books yet.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {notebooks
                    .filter((n) => Boolean(n.isPublic))
                    .map((nb) => {
                      const nbPages = pagesByNotebook[nb.id] || [];
                      const likes =
                        publicLikesMap[nb.id] !== undefined
                          ? publicLikesMap[nb.id]
                          : Number(nb.likesCount) || 0;
                      return (
                        <div
                          key={nb.id}
                          data-testid={`profile-my-book-${nb.id}`}
                          className={`p-3.5 rounded-[14px] ${pal.cardBg} border ${pal.border} flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <ScaledMiniatureCover notebook={nb} scale={0.28} />
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-semibold truncate">{nb.title}</div>
                              <div
                                className={`text-xs ${pal.textSecondary} flex items-center gap-2 flex-wrap`}
                              >
                                <span>
                                  {nbPages.length} {nbPages.length === 1 ? 'page' : 'pages'}
                                </span>
                                <span>·</span>
                                <span
                                  data-testid={`my-book-likes-${nb.id}`}
                                  className="inline-flex items-center gap-1 font-medium text-[#9C3D35]"
                                >
                                  <Heart className="w-3 h-3 fill-current" />
                                  {likes} {likes === 1 ? 'like' : 'likes'}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                            <button
                              type="button"
                              data-testid={`toggle-book-privacy-${nb.id}`}
                              onClick={() => onToggleNotebookPublic?.(nb.id, false)}
                              className={`px-2.5 py-1.5 min-h-[36px] rounded-[9px] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${pal.secondaryBtn}`}
                              title="Make Private (remove from public profile)"
                            >
                              <Lock className="w-3.5 h-3.5" />
                              <span>Make Private</span>
                            </button>

                            {onOpenOwnNotebook && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onOpenOwnNotebook(nb.id);
                                }}
                                className={`px-2.5 py-1.5 min-h-[36px] rounded-[9px] text-xs font-medium ${pal.primaryBtn} cursor-pointer`}
                              >
                                Open
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </section>

            {/* Right Column: Community Public Books & Writers Feed */}
            <section className="lg:col-span-7 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3
                  className="text-base sm:text-lg font-semibold"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Community Public Books ({filteredPublicNotebooks.length})
                </h3>

                {/* Writer Filter Chips */}
                {publicWriters.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedWriterFilterUid(null)}
                      className={`px-2.5 py-1 rounded-[8px] text-xs font-medium cursor-pointer ${
                        selectedWriterFilterUid === null ? pal.primaryBtn : pal.secondaryBtn
                      }`}
                    >
                      All Writers
                    </button>
                    {publicWriters.map((w) => (
                      <button
                        key={w.uid}
                        type="button"
                        data-testid={`filter-writer-${w.uid}`}
                        onClick={() =>
                          setSelectedWriterFilterUid((prev) => (prev === w.uid ? null : w.uid))
                        }
                        className={`px-2.5 py-1 rounded-[8px] text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                          selectedWriterFilterUid === w.uid ? pal.primaryBtn : pal.secondaryBtn
                        }`}
                      >
                        <span>{w.displayName}</span>
                        <span className="opacity-75 font-mono text-[10px]">
                          ♥ {w.totalLikesReceived}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Selected Writer Public Profile Banner */}
              {selectedWriterProfile && (
                <div
                  data-testid="selected-writer-public-card"
                  className={`p-4 rounded-[14px] ${pal.panelBg} border ${pal.border} flex items-center justify-between gap-4`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full overflow-hidden bg-[#524035] text-[#FAF6F0] flex items-center justify-center font-bold shrink-0">
                      {selectedWriterProfile.avatarUrl ? (
                        <img
                          src={selectedWriterProfile.avatarUrl}
                          alt={selectedWriterProfile.displayName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span>{selectedWriterProfile.displayName[0]}</span>
                      )}
                    </div>
                    <div>
                      <div className="text-sm font-semibold">
                        {selectedWriterProfile.displayName}
                      </div>
                      {selectedWriterProfile.bio && (
                        <p className={`text-xs ${pal.textSecondary} line-clamp-2`}>
                          {selectedWriterProfile.bio}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold font-mono text-[#9C3D35]">
                      ♥ {selectedWriterProfile.totalLikesReceived} likes
                    </div>
                    <div className={`text-[11px] ${pal.textSecondary}`}>
                      {selectedWriterProfile.publicBookCount}{' '}
                      {selectedWriterProfile.publicBookCount === 1 ? 'public book' : 'public books'}
                    </div>
                  </div>
                </div>
              )}

              {/* Public Books Grid with Full Book Covers */}
              {filteredPublicNotebooks.length === 0 ? (
                <div
                  data-testid="community-public-empty"
                  className={`p-6 rounded-[14px] ${pal.panelBg} border ${pal.borderSubtle} text-center text-xs ${pal.textSecondary}`}
                >
                  No public books shared yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {filteredPublicNotebooks.map((rec) => {
                    const nb = rec.notebook;
                    const isLiked =
                      Boolean(currentVoterId) &&
                      Array.isArray(rec.likedBy) &&
                      rec.likedBy.includes(currentVoterId);
                    return (
                      <div
                        key={rec.notebookId}
                        data-testid={`community-book-card-${rec.notebookId}`}
                        className={`p-4 rounded-[14px] ${pal.cardBg} border ${pal.border} flex flex-col justify-between gap-3.5`}
                      >
                        <div className="flex items-start gap-3.5">
                          <ScaledMiniatureCover notebook={nb} scale={0.3} />
                          <div className="min-w-0 flex-1 space-y-1">
                            <h4 className="text-sm font-semibold leading-snug truncate">
                              {nb.title}
                            </h4>
                            {nb.description && (
                              <p className={`text-xs ${pal.textSecondary} line-clamp-2`}>
                                {nb.description}
                              </p>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedWriterFilterUid((prev) =>
                                  prev === rec.ownerUid ? null : rec.ownerUid,
                                )
                              }
                              className="flex items-center gap-1.5 pt-0.5 text-left cursor-pointer group"
                            >
                              <span className="w-5 h-5 rounded-full overflow-hidden bg-[#524035] text-[#FAF6F0] text-[10px] font-bold flex items-center justify-center shrink-0">
                                {rec.authorAvatarUrl ? (
                                  <img
                                    src={rec.authorAvatarUrl}
                                    alt={rec.authorName}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <span>{(rec.authorName || 'W')[0].toUpperCase()}</span>
                                )}
                              </span>
                              <span className="text-xs font-medium group-hover:underline truncate">
                                {rec.authorName}
                              </span>
                              <span className={`text-[11px] ${pal.textSecondary}`}>
                                · {rec.pages.length} {rec.pages.length === 1 ? 'page' : 'pages'}
                              </span>
                            </button>
                          </div>
                        </div>

                        <div
                          className={`pt-2.5 border-t ${pal.borderSubtle} flex items-center justify-between gap-2`}
                        >
                          <button
                            type="button"
                            data-testid={`like-public-book-${rec.notebookId}`}
                            onClick={() => onToggleLikePublicBook?.(rec.notebookId)}
                            className={`px-3 py-1.5 min-h-[36px] rounded-[9px] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                              isLiked
                                ? 'bg-[#9C3D35] text-white'
                                : `${pal.secondaryBtn} text-[#9C3D35]`
                            }`}
                          >
                            <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
                            <span data-testid={`like-count-public-book-${rec.notebookId}`}>
                              {rec.likesCount}
                            </span>
                          </button>

                          <button
                            type="button"
                            data-testid={`read-public-book-${rec.notebookId}`}
                            onClick={() => onOpenPublicNotebook?.(rec)}
                            className={`px-3.5 py-1.5 min-h-[36px] rounded-[9px] text-xs font-semibold flex items-center gap-1.5 ${pal.primaryBtn} cursor-pointer`}
                          >
                            <BookOpen className="w-3.5 h-3.5" />
                            <span>Read Book</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Shared & Lent Notebooks (Private Time-Limited Passes) */}
          <section className="space-y-2.5 pt-2">
            <div className="flex items-center justify-between gap-2">
              <label
                className={`block text-xs font-mono uppercase tracking-wider ${pal.textSecondary}`}
              >
                Shared Links ({loans.length})
              </label>
              {hasInactiveLoans && onClearInactiveLoans && (
                <button
                  type="button"
                  data-testid="clear-inactive-loans-btn"
                  onClick={onClearInactiveLoans}
                  className="text-xs font-medium text-[#9C3D35] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear Inactive</span>
                </button>
              )}
            </div>

            {loans.length === 0 ? (
              <div
                className={`p-4 rounded-[12px] ${pal.panelBg} border ${pal.borderSubtle} text-center text-xs ${pal.textSecondary}`}
              >
                No shared links
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {loans.map((loan) => {
                  const active = isLoanActive(loan, nowMs);
                  return (
                    <div
                      key={loan.id}
                      className={`p-3.5 rounded-[12px] border ${pal.border} ${pal.cardBg} flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Share2 className="w-3.5 h-3.5 opacity-75 shrink-0" />
                          <span className="text-sm font-semibold truncate">
                            {loan.notebookTitle}
                          </span>
                          <span
                            className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                              active
                                ? 'bg-emerald-800/15 text-emerald-800 dark:text-emerald-300'
                                : 'bg-[#9C3D35]/15 text-[#9C3D35]'
                            }`}
                          >
                            {loan.revoked
                              ? 'Revoked'
                              : active
                                ? formatLoanRemainingTime(loan.expiresAt, nowMs)
                                : 'Expired'}
                          </span>
                        </div>
                        <div className={`text-xs ${pal.textSecondary}`}>
                          {loan.recipientName}
                          {loan.note ? ` · "${loan.note}"` : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {active && onCopyLoanShareUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              onCopyLoanShareUrl(loan);
                              setCopiedId(loan.id);
                              window.setTimeout(() => setCopiedId(null), 2000);
                            }}
                            className={`px-2.5 py-1.5 rounded-[8px] text-xs font-medium flex items-center gap-1 ${pal.secondaryBtn} cursor-pointer`}
                          >
                            {copiedId === loan.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-700" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        )}
                        {active && onOpenLoanNotebook && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenLoanNotebook(loan);
                            }}
                            className={`px-2.5 py-1.5 rounded-[8px] text-xs font-medium flex items-center gap-1 ${pal.primaryBtn} cursor-pointer`}
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Open</span>
                          </button>
                        )}
                        {active && onRevokeLoan && (
                          <button
                            type="button"
                            onClick={() => onRevokeLoan(loan.id)}
                            className="px-2.5 py-1.5 rounded-[8px] text-xs font-medium text-[#9C3D35] hover:bg-[#9C3D35]/10 cursor-pointer"
                          >
                            Revoke
                          </button>
                        )}
                        {onDeleteLoan && (
                          <button
                            type="button"
                            data-testid={`delete-loan-${loan.id}`}
                            title="Remove from list"
                            aria-label={`Remove ${loan.notebookTitle}`}
                            onClick={() => onDeleteLoan(loan.id)}
                            className="px-2.5 py-1.5 rounded-[8px] text-xs font-medium text-[#9C3D35] hover:bg-[#9C3D35]/15 flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    );
  }

  // --- Standard Centered Modal for "Appearance" & "Settings" ---
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sanctuary-settings-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-2xl ${pal.modalBg} ${pal.textPrimary} rounded-[18px] border ${pal.border} overflow-hidden flex flex-col max-h-[94dvh] sm:max-h-[90vh]`}
        style={{ boxShadow: 'var(--shadow-lifted)' }}
      >
        <div
          className={`flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4 border-b ${pal.borderSubtle} ${pal.modalHeaderBg}`}
        >
          <div className="flex items-center gap-2.5">
            {activeSettingsTab === 'appearance' ? (
              <Sun className="w-5 h-5 opacity-80" />
            ) : (
              <Sliders className="w-5 h-5 opacity-80" />
            )}
            <h2
              id="sanctuary-settings-title"
              className="text-xl sm:text-2xl font-semibold"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {activeSettingsTab === 'appearance' ? 'Appearance' : 'Settings'}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <div className={`flex items-center gap-1 p-1 rounded-xl border ${pal.panelBg} ${pal.borderSubtle}`}>
              <button
                type="button"
                data-testid="modal-tab-appearance"
                onClick={() => setActiveSettingsTab('appearance')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeSettingsTab === 'appearance'
                    ? `${pal.primaryBtn} shadow-2xs`
                    : `${pal.textSecondary} hover:opacity-100`
                }`}
              >
                Appearance
              </button>
              <button
                type="button"
                data-testid="modal-tab-settings"
                onClick={() => setActiveSettingsTab('settings')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeSettingsTab === 'settings'
                    ? `${pal.primaryBtn} shadow-2xs`
                    : `${pal.textSecondary} hover:opacity-100`
                }`}
              >
                Settings
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className={`w-9 h-9 rounded-full flex items-center justify-center ${pal.secondaryBtn} hover:opacity-90 cursor-pointer`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-5 overflow-y-auto flex-1">
          {activeSettingsTab === 'appearance' ? (
            <>
              {/* Section 1: Color Theme */}
              <section className={`p-3.5 sm:p-4 rounded-[14px] ${pal.panelBg} border ${pal.borderSubtle} space-y-2.5`}>
                <div className="flex items-center justify-between">
                  <label className={`block text-[11px] font-mono uppercase tracking-wider font-semibold ${pal.textSecondary}`}>
                    Theme Palette
                  </label>
                  <span className={`text-[11px] ${pal.textMuted}`}>
                    {THEME_OPTIONS.find((t) => t.id === profile.theme)?.label}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {THEME_OPTIONS.map((item) => {
                    const active = profile.theme === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`settings-theme-${item.id}`}
                        onClick={() => onUpdateProfile({ theme: item.id })}
                        className={`px-3 py-2.5 min-h-[42px] rounded-[10px] border flex items-center justify-between gap-2 text-xs font-medium text-left transition-all cursor-pointer ${
                          active
                            ? `${pal.primaryBtn} ring-2 ring-[#8A5A36]/55 shadow-xs`
                            : `${pal.cardBg} ${pal.textPrimary} ${pal.border} hover:border-[#8A5A36]/45`
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-4 h-4 rounded-full border border-black/25 shrink-0"
                            style={{
                              background: `linear-gradient(135deg, ${item.swatchHex} 55%, ${item.accentHex} 55%)`,
                            }}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Section 2: Writing Table Surface */}
              <section className={`p-3.5 sm:p-4 rounded-[14px] ${pal.panelBg} border ${pal.borderSubtle} space-y-2.5`}>
                <div className="flex items-center justify-between">
                  <label className={`block text-[11px] font-mono uppercase tracking-wider font-semibold ${pal.textSecondary}`}>
                    Writing Table Surface
                  </label>
                  <span className={`text-[11px] ${pal.textMuted}`}>
                    {TABLE_OPTIONS.find((t) => t.id === profile.tableStyle)?.label}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {TABLE_OPTIONS.map((opt) => {
                    const active = profile.tableStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`settings-table-${opt.id}`}
                        onClick={() => onUpdateProfile({ tableStyle: opt.id })}
                        className={`px-3 py-2.5 min-h-[42px] rounded-[10px] border flex items-center justify-between gap-2 text-xs font-medium text-left transition-all cursor-pointer ${
                          active
                            ? `${pal.primaryBtn} ring-2 ring-[#8A5A36]/55 shadow-xs`
                            : `${pal.cardBg} ${pal.textPrimary} ${pal.border} hover:border-[#8A5A36]/45`
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-black/25 shrink-0"
                            style={{ backgroundColor: opt.swatch }}
                          />
                          <span className="truncate">{opt.label}</span>
                        </span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Section 3: Bookshelf Finish */}
              <section className={`p-3.5 sm:p-4 rounded-[14px] ${pal.panelBg} border ${pal.borderSubtle} space-y-2.5`}>
                <div className="flex items-center justify-between">
                  <label className={`block text-[11px] font-mono uppercase tracking-wider font-semibold ${pal.textSecondary}`}>
                    Bookshelf Wood &amp; Finish
                  </label>
                  <span className={`text-[11px] ${pal.textMuted}`}>
                    {BOOKSHELF_OPTIONS.find((b) => b.id === profile.bookshelfStyle)?.label}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {BOOKSHELF_OPTIONS.map((opt) => {
                    const active = profile.bookshelfStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`settings-shelf-${opt.id}`}
                        onClick={() => onUpdateProfile({ bookshelfStyle: opt.id })}
                        className={`px-3 py-2.5 min-h-[42px] rounded-[10px] border flex items-center justify-between gap-2 text-xs font-medium text-left transition-all cursor-pointer ${
                          active
                            ? `${pal.primaryBtn} ring-2 ring-[#8A5A36]/55 shadow-xs`
                            : `${pal.cardBg} ${pal.textPrimary} ${pal.border} hover:border-[#8A5A36]/45`
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-black/25 shrink-0"
                            style={{ backgroundColor: opt.swatch }}
                          />
                          <span className="truncate">{opt.label}</span>
                        </span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </section>
            </>
          ) : (
            <>
              {/* Sound Section */}
              <section className={`p-4 rounded-[14px] ${pal.panelBg} border ${pal.borderSubtle} space-y-3`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    {profile.soundEnabled ? (
                      <Volume2 className="w-4 h-4 opacity-85" />
                    ) : (
                      <VolumeX className="w-4 h-4 opacity-60" />
                    )}
                    <div>
                      <div className="text-sm font-semibold">Paper &amp; Pen Sounds</div>
                      <div className={`text-xs ${pal.textSecondary}`}>
                        Tactile audio on page turns, pen changes, and photo placement
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="settings-sound-toggle"
                    onClick={() => onUpdateProfile({ soundEnabled: !profile.soundEnabled })}
                    className={`px-3.5 py-1.5 min-w-[76px] rounded-[10px] text-xs font-semibold transition-colors cursor-pointer ${
                      profile.soundEnabled ? pal.primaryBtn : pal.secondaryBtn
                    }`}
                  >
                    {profile.soundEnabled ? 'Enabled' : 'Muted'}
                  </button>
                </div>

                {profile.soundEnabled && (
                  <div className={`pt-2.5 border-t ${pal.borderSubtle} flex items-center gap-3`}>
                    <label htmlFor="settings-volume-slider" className={`text-xs font-medium shrink-0 ${pal.textSecondary}`}>
                      Volume
                    </label>
                    <input
                      id="settings-volume-slider"
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round((profile.soundVolume ?? 0.45) * 100)}
                      onChange={(e) =>
                        onUpdateProfile({ soundVolume: Math.max(0, Math.min(1, Number(e.target.value) / 100)) })
                      }
                      className="flex-1 accent-[#524035] cursor-pointer"
                    />
                    <span className="text-xs font-mono w-10 text-right">
                      {Math.round((profile.soundVolume ?? 0.45) * 100)}%
                    </span>
                  </div>
                )}
              </section>

              {/* Animation Section */}
              <section className={`p-4 rounded-[14px] ${pal.panelBg} border ${pal.borderSubtle} space-y-3`}>
                <div>
                  <div className="text-sm font-semibold">Page Turn &amp; Motion</div>
                  <div className={`text-xs ${pal.textSecondary}`}>
                    Choose how transitions animate across spreads and menus
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'full', label: 'Standard', desc: 'Full page curl & transitions' },
                      { id: 'reduced', label: 'Subtle', desc: 'Gentle fade transitions' },
                      { id: 'none', label: 'None', desc: 'Instant page changes' },
                    ] as const
                  ).map((opt) => {
                    const active = profile.animationMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`settings-animation-${opt.id}`}
                        onClick={() => onUpdateProfile({ animationMode: opt.id as AnimationMode })}
                        className={`p-3 rounded-[10px] border text-left transition-all cursor-pointer ${
                          active
                            ? `${pal.primaryBtn} ring-2 ring-[#8A5A36]/55 shadow-xs`
                            : `${pal.cardBg} ${pal.textPrimary} ${pal.border} hover:border-[#8A5A36]/45`
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span>{opt.label}</span>
                          {active && <Check className="w-3.5 h-3.5" />}
                        </div>
                        <div className="text-[11px] opacity-80 mt-0.5">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </section>
            </>
          )}
        </div>

        <div
          className={`px-4 py-3 sm:px-6 sm:py-4 border-t ${pal.borderSubtle} ${pal.modalHeaderBg} flex justify-end`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`px-6 py-2.5 min-h-[42px] rounded-[12px] ${pal.primaryBtn} text-sm font-medium cursor-pointer`}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Auth Choice Dialog opened from the Top Bar Login button.
 * Lets the user sign in / sign up with Google or Email (verified 6-digit flow).
 */
export function AuthChoiceModal({
  isOpen,
  theme = 'warm-ivory',
  isSigningIn = false,
  authError = null,
  onClose,
  onSignInWithGoogle,
  onSendEmailCode,
  onVerifyEmailCode,
  onSignInWithEmail,
}: {
  isOpen: boolean;
  theme?: ThemeStyle;
  isSigningIn?: boolean;
  authError?: string | null;
  onClose: () => void;
  onSignInWithGoogle: () => Promise<void> | void;
  onSendEmailCode: (params: {
    email: string;
    password: string;
    displayName: string;
  }) => Promise<EmailVerificationDispatchResult>;
  onVerifyEmailCode: (params: { email: string; code: string }) => Promise<void>;
  onSignInWithEmail: (params: { email: string; password: string }) => Promise<void>;
}) {
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [emailMode, setEmailMode] = useState<'signin' | 'signup' | 'verify'>('signin');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [dispatchInfo, setDispatchInfo] = useState<EmailVerificationDispatchResult | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setShowEmailForm(false);
      setLocalError(null);
      setBusy(false);
      setCodeInput('');
      setDispatchInfo(null);
      setEmailMode('signin');
    }
  }, [isOpen]);

  if (!isOpen) return null;
  const pal = getThemePalette(theme);

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setBusy(true);
    try {
      if (emailMode === 'signin') {
        await onSignInWithEmail({ email: emailInput.trim(), password: passwordInput });
        onClose();
      } else if (emailMode === 'signup') {
        const res = await onSendEmailCode({
          email: emailInput.trim(),
          password: passwordInput,
          displayName: nameInput.trim() || emailInput.split('@')[0] || 'Writer',
        });
        if (res.autoSignedIn) {
          setDispatchInfo(null);
          onClose();
          return;
        }
        setDispatchInfo(res);
        setEmailMode('verify');
      } else {
        await onVerifyEmailCode({ email: emailInput.trim(), code: codeInput.trim() });
        setCodeInput('');
        setDispatchInfo(null);
        setEmailMode('signin');
        onClose();
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckFirebaseLink = async () => {
    setLocalError(null);
    setBusy(true);
    try {
      await checkFirebaseEmailLinkVerified(emailInput.trim());
      onClose();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not verify email status yet.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="auth-choice-modal"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-choice-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[385px] ${pal.modalBg} ${pal.textPrimary} rounded-[18px] border ${pal.border} overflow-hidden flex flex-col`}
        style={{ boxShadow: 'var(--shadow-lifted)' }}
      >
        <div
          className={`flex items-center justify-between px-5 py-3.5 border-b ${pal.borderSubtle} ${pal.modalHeaderBg}`}
        >
          <div className="flex items-center gap-2.5">
            <LogIn className="w-4 h-4 opacity-85" />
            <h2
              id="auth-choice-modal-title"
              className="text-xl font-semibold tracking-tight"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Sign In
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close login box"
            className={`w-8 h-8 rounded-full flex items-center justify-center ${pal.textSecondary} hover:bg-black/5 cursor-pointer`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3">
          <div className="space-y-3">
            <button
              type="button"
              data-testid="auth-choice-google-btn"
              disabled={isSigningIn || busy}
              onClick={async () => {
                await onSignInWithGoogle();
              }}
              className={`w-full min-h-[46px] px-4 py-2.5 rounded-[12px] ${pal.primaryBtn} text-sm font-semibold flex items-center justify-center gap-2.5 shadow-xs transition-all cursor-pointer disabled:opacity-60`}
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.58-5.15 3.58-8.83z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.87-3c-1.07.72-2.44 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.28v3.1A11.99 11.99 0 0 0 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.27 14.29A7.18 7.18 0 0 1 4.9 12c0-.8.14-1.57.37-2.29V6.61H1.28A11.99 11.99 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l3.99-3.1z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.69 1.28 6.61l3.99 3.1c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
              <span>{isSigningIn ? 'Signing in...' : 'Continue with Google'}</span>
            </button>

            <button
              type="button"
              data-testid="auth-choice-email-btn"
              onClick={() => {
                setShowEmailForm((prev) => !prev);
                setLocalError(null);
              }}
              className={`w-full min-h-[46px] px-4 py-2.5 rounded-[12px] ${pal.secondaryBtn} text-sm font-semibold flex items-center justify-center gap-2.5 transition-all cursor-pointer`}
            >
              <Mail className="w-4 h-4 shrink-0 opacity-80" />
              <span>{showEmailForm ? 'Hide Email Form' : 'Continue with Email'}</span>
            </button>
          </div>

          {showEmailForm && (
            <form
              data-testid="auth-choice-email-form"
              onSubmit={handleEmailSubmit}
              className={`p-3.5 rounded-[14px] ${pal.panelBg} border ${pal.border} space-y-3`}
            >
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEmailMode('signin');
                    setLocalError(null);
                  }}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    emailMode === 'signin' ? pal.primaryBtn : pal.secondaryBtn
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  data-testid="auth-choice-signup-tab"
                  onClick={() => {
                    setEmailMode('signup');
                    setLocalError(null);
                  }}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    emailMode !== 'signin' ? pal.primaryBtn : pal.secondaryBtn
                  }`}
                >
                  Sign Up
                </button>
              </div>

              {emailMode === 'verify' ? (
                <div className="space-y-2.5">
                  <div className="p-2.5 rounded-lg bg-[#524035]/10 border border-[#524035]/20 text-xs leading-relaxed">
                    Verification email sent to <strong>{dispatchInfo?.email || emailInput}</strong>.
                    Check your inbox for the 6-digit code
                    {dispatchInfo?.firebaseEmailSent ? ' or link.' : '.'}
                  </div>
                  {dispatchInfo?.firebaseEmailSent && (
                    <button
                      type="button"
                      onClick={handleCheckFirebaseLink}
                      disabled={busy}
                      className={`w-full py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${pal.secondaryBtn} cursor-pointer`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                      <span>I&apos;ve Verified via Email Link</span>
                    </button>
                  )}
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 opacity-70 shrink-0" />
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={codeInput}
                      onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, ''))}
                      placeholder="6-digit code"
                      className={`flex-1 px-3 py-2 rounded-lg ${pal.inputBg} border ${pal.border} text-xs font-mono tracking-widest`}
                    />
                    <button
                      type="submit"
                      disabled={busy || codeInput.trim().length !== 6}
                      className={`px-4 py-2 rounded-lg ${pal.primaryBtn} text-xs font-semibold cursor-pointer disabled:opacity-50`}
                    >
                      {busy ? '...' : 'Verify'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {emailMode === 'signup' && (
                    <input
                      type="text"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      placeholder="Your Name"
                      className={`w-full px-3 py-2 rounded-lg ${pal.inputBg} border ${pal.border} text-xs`}
                    />
                  )}
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="Email address"
                    className={`w-full px-3 py-2 rounded-lg ${pal.inputBg} border ${pal.border} text-xs`}
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Password (min 6 chars)"
                    className={`w-full px-3 py-2 rounded-lg ${pal.inputBg} border ${pal.border} text-xs`}
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className={`w-full py-2.5 rounded-lg ${pal.primaryBtn} text-xs font-semibold cursor-pointer disabled:opacity-50`}
                  >
                    {busy
                      ? 'Please wait...'
                      : emailMode === 'signup'
                        ? 'Send Verification Code'
                        : 'Sign In with Email'}
                  </button>
                </div>
              )}
            </form>
          )}

          {(localError || authError) && (
            <p className="text-xs text-[#9C3D35]">{localError || authError}</p>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Help & Shortcuts modal opened from Profile Dropdown ("Help & Support").
 */
export function HelpSupportModal({
  isOpen,
  theme = 'warm-ivory',
  onClose,
}: {
  isOpen: boolean;
  theme?: ThemeStyle;
  onClose: () => void;
}) {
  if (!isOpen) return null;
  const pal = getThemePalette(theme);

  const shortcuts = [
    { keys: 'Ctrl + K', desc: 'Search notebooks on Writing Table or Shelf' },
    { keys: 'Right Click', desc: 'Toggle Radial Tools Menu on a notebook page' },
    { keys: 'Ctrl + Z / Y', desc: 'Undo or redo page changes' },
    { keys: 'Ctrl + B / I / U', desc: 'Bold, Italic, or Underline selected text' },
    { keys: 'Esc', desc: 'Close radial menu, toolbars, or open dialogs' },
  ];

  const tips = [
    {
      title: 'Bookmark Ribbons',
      desc: 'Click any page ribbon to name and color it, or click the edit pen in Bookmarks.',
    },
    {
      title: 'Page Album',
      desc: 'Open the Compass menu and choose Page Album to browse previews, jump, or delete pages.',
    },
    {
      title: 'Selection Highlighter',
      desc: 'Select text on a page to reveal formatting tools and 4 pastel highlight swatches.',
    },
    {
      title: 'Checklists',
      desc: 'Insert a checkbox from the radial menu. Ticking an item strikes through the line.',
    },
  ];

  return (
    <div
      data-testid="help-support-modal"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-support-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg ${pal.modalBg} ${pal.textPrimary} rounded-[18px] border ${pal.border} overflow-hidden flex flex-col max-h-[90dvh]`}
        style={{ boxShadow: 'var(--shadow-lifted)' }}
      >
        <div
          className={`flex items-center justify-between px-5 py-3.5 border-b ${pal.borderSubtle} ${pal.modalHeaderBg}`}
        >
          <div className="flex items-center gap-2.5">
            <HelpCircle className="w-5 h-5 opacity-85" />
            <h2
              id="help-support-title"
              className="text-xl font-semibold"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Help &amp; Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Help"
            className={`w-8 h-8 rounded-full flex items-center justify-center ${pal.secondaryBtn} cursor-pointer`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          <section className="space-y-2">
            <h3 className={`text-[11px] font-mono uppercase tracking-wider font-semibold ${pal.textSecondary}`}>
              Keyboard &amp; Mouse Shortcuts
            </h3>
            <div className={`rounded-[12px] border ${pal.borderSubtle} ${pal.panelBg} divide-y divide-current/10`}>
              {shortcuts.map((s) => (
                <div key={s.keys} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <span className={pal.textPrimary}>{s.desc}</span>
                  <kbd className={`px-2 py-0.5 rounded-md border ${pal.border} ${pal.cardBg} font-mono text-[11px] shrink-0`}>
                    {s.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-2">
            <h3 className={`text-[11px] font-mono uppercase tracking-wider font-semibold ${pal.textSecondary}`}>
              Quick Guide
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {tips.map((t) => (
                <div
                  key={t.title}
                  className={`p-3 rounded-[12px] border ${pal.borderSubtle} ${pal.panelBg} space-y-1`}
                >
                  <div className="text-xs font-semibold">{t.title}</div>
                  <p className={`text-[11px] leading-relaxed ${pal.textSecondary}`}>{t.desc}</p>
                </div>
              ))}
            </div>
          </section>
        </div>

        <div className={`px-5 py-3 border-t ${pal.borderSubtle} ${pal.modalHeaderBg} flex justify-end`}>
          <button
            type="button"
            onClick={onClose}
            className={`px-5 py-2 min-h-[40px] rounded-[10px] ${pal.primaryBtn} text-xs font-semibold cursor-pointer`}
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
