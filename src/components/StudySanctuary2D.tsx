import React from 'react';
import {
  Archive,
  ArchiveRestore,
  Plus,
  Search,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BookshelfStyle,
  CoverMaterial,
  Notebook,
  StudyViewMode,
  TableStyle,
  ThemeStyle,
} from '../types/journal';
import {
  getBookshelfThemeStyles,
  getCoverBackdrop,
  getTableSurfaceStyle,
  getThemePalette,
} from '../utils/journalLogic';
import { sanitizeImageUrl } from '../utils/htmlSanitizer';

interface StudySanctuary2DProps {
  viewMode: StudyViewMode;
  notebooks: Notebook[];
  tableStyle: TableStyle;
  bookshelfStyle: BookshelfStyle;
  theme: ThemeStyle;
  selectedArchivedId: string | null;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  onClearSearch?: () => void;
  onSelectViewMode: (mode: StudyViewMode) => void;
  onOpenNotebook: (notebookId: string) => void;
  onCustomizeNotebook: (notebookId: string) => void;
  onToggleArchiveNotebook: (notebookId: string, archived: boolean) => void;
  onSelectArchivedNotebook: (notebookId: string | null) => void;
  onCreateNotebookClick: () => void;
  onClearSamples?: () => void;
}

function getCoverTextureCSS(coverColor: string, material: CoverMaterial): React.CSSProperties {
  if (material === 'linen') {
    return {
      backgroundColor: coverColor,
      backgroundImage: `
        repeating-linear-gradient(0deg, rgba(255,255,255,0.08) 0px, rgba(255,255,255,0.08) 1px, transparent 1px, transparent 4px),
        repeating-linear-gradient(90deg, rgba(0,0,0,0.06) 0px, rgba(0,0,0,0.06) 1px, transparent 1px, transparent 4px)
      `,
    };
  }
  if (material === 'leather') {
    return {
      backgroundColor: coverColor,
      backgroundImage: `
        radial-gradient(circle at 24% 22%, rgba(255,255,255,0.12) 0%, transparent 48%),
        radial-gradient(circle at 80% 78%, rgba(0,0,0,0.22) 0%, transparent 55%)
      `,
    };
  }
  if (material === 'kraft') {
    return {
      backgroundColor: coverColor,
      backgroundImage: `
        repeating-linear-gradient(28deg, rgba(82,60,40,0.06) 0px, rgba(82,60,40,0.06) 2px, transparent 2px, transparent 8px),
        repeating-linear-gradient(-35deg, rgba(255,250,240,0.07) 0px, rgba(255,250,240,0.07) 1px, transparent 1px, transparent 6px)
      `,
    };
  }
  return {
    backgroundColor: coverColor,
    backgroundImage: `
      repeating-linear-gradient(45deg, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, transparent 1px, transparent 5px),
      repeating-linear-gradient(-45deg, rgba(0,0,0,0.08) 0px, rgba(0,0,0,0.08) 1px, transparent 1px, transparent 5px)
    `,
  };
}

function isLightHexColor(hexColor: string): boolean {
  const hex = (hexColor || '#524035').replace('#', '');
  if (hex.length !== 6) return false;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62;
}

interface PhysicalNotebookCoverProps {
  notebook: Notebook;
  onClick: () => void;
  sizeVariant?: 'desk' | 'shelf';
}

const PhysicalNotebookCover: React.FC<PhysicalNotebookCoverProps> = ({
  notebook: nb,
  onClick,
  sizeVariant = 'desk',
}) => {
  const isLightCover = isLightHexColor(nb.coverColor);
  const coverTextColor = isLightCover ? '#2C241E' : '#FAF6F0';
  const stackLayers = Math.min(8, Math.max(3, Math.ceil((nb.pageCount || 1) / 2)));
  const bookplateX = nb.titleOffsetX ?? 52;
  const bookplateY = nb.titleOffsetY ?? 42;
  const maxWidthClass =
    sizeVariant === 'shelf'
      ? 'w-[172px] sm:w-[206px] aspect-[210/285]'
      : 'w-full max-w-[236px] aspect-[210/285]';

  const isTopBound = nb.bindingStyle === 'top-bound';
  const coverRadiusClass = isTopBound ? 'rounded-b-xl rounded-t-xs' : 'rounded-r-xl rounded-l-xs';
  const stackRadiusClass = isTopBound ? 'rounded-b-xl rounded-t-sm' : 'rounded-r-xl rounded-l-sm';
  const coverBackdrop = getCoverBackdrop(nb.coverElements);
  const safeBackdropUrl = coverBackdrop ? sanitizeImageUrl(coverBackdrop.dataUrl) : '';
  const floatingCoverElements = (nb.coverElements || []).filter((el) => el.kind !== 'backdrop');

  return (
    <div
      className={`relative ${maxWidthClass} transition-transform duration-200 ease-out group-hover:-translate-y-1.5`}
    >
      {/* Grounded Table / Shelf Contact Shadow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-2.5 inset-x-3 h-4 rounded-full blur-md opacity-40 group-hover:opacity-60 transition-opacity duration-200"
        style={{
          background: 'radial-gradient(ellipse at center, rgba(22, 15, 10, 0.72) 0%, transparent 72%)',
        }}
      />

      {/* Deepest Fore-Edge Striated Paper Block Behind Cover */}
      <div
        className={`absolute inset-0 ${stackRadiusClass} border border-stone-400/55`}
        style={{
          backgroundColor: '#EAE1D2',
          backgroundImage: isTopBound
            ? 'repeating-linear-gradient(180deg, rgba(110,92,72,0.16) 0px, rgba(110,92,72,0.16) 1px, rgba(250,246,240,0.92) 1px, rgba(250,246,240,0.92) 3px)'
            : 'repeating-linear-gradient(90deg, rgba(110,92,72,0.16) 0px, rgba(110,92,72,0.16) 1px, rgba(250,246,240,0.92) 1px, rgba(250,246,240,0.92) 3px)',
          transform: isTopBound
            ? `translate(${Math.ceil(stackLayers * 0.35)}px, ${stackLayers + 1}px)`
            : `translate(${stackLayers + 1}px, ${Math.ceil(stackLayers * 0.75)}px)`,
          boxShadow: '0 16px 32px rgba(24, 17, 12, 0.22), 0 5px 10px rgba(24, 17, 12, 0.12)',
        }}
      />
      {/* Mid Page Sheet Layer */}
      <div
        className={`absolute inset-0 ${stackRadiusClass} bg-[#F7F1E7] border border-stone-400/45`}
        style={{
          transform: isTopBound
            ? `translate(${Math.ceil(stackLayers * 0.18)}px, ${Math.ceil(stackLayers * 0.55)}px)`
            : `translate(${Math.ceil(stackLayers * 0.55)}px, ${Math.ceil(stackLayers * 0.38)}px)`,
        }}
      />

      {/* Bookmark Ribbon Tail Peeking from Bottom of Book */}
      {nb.bookmarkIds && nb.bookmarkIds.length > 0 && (
        <div
          aria-hidden="true"
          className="absolute -bottom-3 right-6 w-3.5 h-5.5 z-0 shadow-xs transition-transform duration-200 group-hover:translate-y-0.5"
          style={{
            backgroundColor: '#B85D57',
            clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 74%, 0 100%)',
          }}
        />
      )}

      {/* Main Clickable Front Cover Board */}
      <button
        type="button"
        onClick={onClick}
        aria-label={`Open ${nb.title}`}
        title={`Open ${nb.title}`}
        className={`relative z-10 w-full h-full ${coverRadiusClass} p-4 flex flex-col justify-center text-center border transition-shadow cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A5A36] overflow-hidden`}
        style={{
          ...getCoverTextureCSS(nb.coverColor, nb.coverMaterial),
          color: coverTextColor,
          borderColor: 'rgba(35, 25, 18, 0.32)',
          boxShadow:
            'inset 0 1px 0 rgba(255, 250, 242, 0.26), inset 0 -2px 5px rgba(20, 14, 10, 0.2), inset -2px 0 4px rgba(20, 14, 10, 0.12)',
        }}
      >
        {/* Seamless Full-Bleed Cover Artwork (beneath sheen, grain, crease, binding & bookplate) */}
        {coverBackdrop && safeBackdropUrl && (
          <img
            src={safeBackdropUrl}
            alt=""
            draggable={false}
            aria-hidden="true"
            className="absolute inset-0 w-full h-full pointer-events-none z-0 select-none"
            style={{
              objectFit: coverBackdrop.objectFit === 'contain' ? 'contain' : 'cover',
              objectPosition: `${coverBackdrop.positionX ?? 50}% ${coverBackdrop.positionY ?? 50}%`,
              opacity: coverBackdrop.opacity ?? 1,
              mixBlendMode: coverBackdrop.blendMode || 'normal',
              transform:
                coverBackdrop.scale && coverBackdrop.scale > 1
                  ? `scale(${coverBackdrop.scale})`
                  : undefined,
              transformOrigin: `${coverBackdrop.positionX ?? 50}% ${coverBackdrop.positionY ?? 50}%`,
            }}
          />
        )}

        {/* Subtle Ambient Studio Light Sheen + Spine Hinge Crease Groove */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none z-10"
          style={{
            background:
              'linear-gradient(132deg, rgba(255,252,246,0.14) 0%, rgba(255,252,246,0.03) 42%, rgba(20,14,10,0.12) 100%)',
          }}
        />
        {isTopBound ? (
          <div
            aria-hidden="true"
            className="absolute top-3.5 left-0 right-0 h-[3px] pointer-events-none z-15"
            style={{
              background:
                'linear-gradient(180deg, rgba(20,14,10,0.22) 0%, rgba(255,250,242,0.18) 100%)',
            }}
          />
        ) : (
          <div
            aria-hidden="true"
            className="absolute top-0 bottom-0 left-3.5 w-[3px] pointer-events-none z-15"
            style={{
              background:
                'linear-gradient(90deg, rgba(20,14,10,0.24) 0%, rgba(255,250,242,0.18) 100%)',
            }}
          />
        )}
        {/* Leather Stitched Perimeter Trim */}
        {nb.coverMaterial === 'leather' && (
          <div
            className="absolute inset-2.5 rounded-r-lg rounded-l-xs pointer-events-none"
            style={{
              border: `1.5px dashed ${
                isLightCover ? 'rgba(82,64,53,0.38)' : 'rgba(250,240,225,0.42)'
              }`,
            }}
          />
        )}

        {/* Library Buckram Brass Corners */}
        {nb.coverMaterial === 'buckram' && (
          <>
            <div
              className="absolute top-0 right-0 w-5 h-5 rounded-tr-xl pointer-events-none"
              style={{
                background: 'linear-gradient(225deg, #C8A25A 50%, transparent 52%)',
              }}
            />
            <div
              className="absolute bottom-0 right-0 w-5 h-5 rounded-br-xl pointer-events-none"
              style={{
                background: 'linear-gradient(315deg, #C8A25A 50%, transparent 52%)',
              }}
            />
          </>
        )}

        {/* Spine Physical Binding Detail */}
        {nb.bindingStyle === 'spiral' && (
          <div
            aria-hidden="true"
            className="absolute -left-2.5 top-4 bottom-4 flex flex-col justify-between pointer-events-none z-20"
          >
            {Array.from({ length: 10 }).map((_, idx) => (
              <div key={idx} className="flex items-center">
                <span
                  className="w-4 h-1.5 rounded-full block shadow-2xs"
                  style={{
                    background: 'linear-gradient(90deg, #6E5536, #DFC89C, #5E472B)',
                  }}
                />
                <span className="w-1.5 h-1.5 rounded-full bg-stone-900/80 -ml-1 block" />
              </div>
            ))}
          </div>
        )}

        {nb.bindingStyle === 'top-bound' && (
          <div
            aria-hidden="true"
            className="absolute -top-2 left-4 right-4 flex justify-between pointer-events-none z-20"
          >
            {Array.from({ length: 9 }).map((_, idx) => (
              <div key={idx} className="flex flex-col items-center">
                <span
                  className="w-1.5 h-4 rounded-full block shadow-2xs"
                  style={{
                    background: 'linear-gradient(180deg, #6E5536, #DFC89C, #5E472B)',
                  }}
                />
                <span className="w-1.5 h-1.5 rounded-full bg-stone-900/80 -mt-1 block" />
              </div>
            ))}
          </div>
        )}

        {nb.bindingStyle === 'stitched' && (
          <div
            aria-hidden="true"
            className="absolute left-0 top-0 bottom-0 w-3.5 bg-black/20 rounded-l-xs flex flex-col justify-evenly items-center pointer-events-none z-20"
          >
            {Array.from({ length: 6 }).map((_, idx) => (
              <span
                key={idx}
                className="w-2.5 h-0.5 bg-[#FAF6F0]/85 rounded-full block"
              />
            ))}
          </div>
        )}

        {nb.bindingStyle === 'hardcover' && (
          <div
            aria-hidden="true"
            className="absolute left-0 top-0 bottom-0 w-4 bg-black/28 rounded-l-xs border-r border-black/25 flex flex-col justify-evenly items-center pointer-events-none z-20"
          >
            {Array.from({ length: 5 }).map((_, idx) => (
              <span
                key={idx}
                className="w-full h-1.5 bg-gradient-to-b from-white/20 to-black/40 block"
              />
            ))}
          </div>
        )}

        {nb.bindingStyle === 'softcover' && (
          <>
            <div
              aria-hidden="true"
              className="absolute left-0 top-0 bottom-0 w-2.5 bg-black/15 rounded-l-xs pointer-events-none z-20"
            />
            <div
              aria-hidden="true"
              className="absolute top-0 bottom-0 right-4 w-2.5 pointer-events-none z-10"
              style={{
                backgroundColor: isLightCover
                  ? 'rgba(58, 46, 39, 0.78)'
                  : 'rgba(28, 22, 18, 0.82)',
              }}
            />
          </>
        )}

        {/* Attached Cover Images & Texts */}
        {floatingCoverElements.map((el) => {
          const safePhotoUrl = el.kind === 'photo' ? sanitizeImageUrl(el.dataUrl) : '';
          return (
          <div
            key={el.id}
            style={{
              left: `${el.x}%`,
              top: `${el.y}%`,
              width: `${el.width}%`,
              transform: `translate(-50%, -50%) rotate(${el.rotation || 0}deg)`,
            }}
            className="absolute z-20 pointer-events-none"
          >
            {el.kind === 'photo' && safePhotoUrl && (
              <div className="p-1.5 bg-[#FAF7F2] rounded-[4px] shadow-md border border-[#524035]/20">
                <img
                  src={safePhotoUrl}
                  alt=""
                  draggable={false}
                  className="w-full h-auto block rounded-[2px] object-cover"
                />
              </div>
            )}
            {el.kind === 'text' && (
              <div
                style={{
                  fontFamily: `"${el.fontFamily || nb.defaultFontFamily || 'Caveat'}", cursive, serif`,
                  fontSize: `${el.fontSize || 16}px`,
                  color: el.color || coverTextColor,
                }}
                className="px-1.5 py-0.5 text-center font-semibold leading-tight break-words"
              >
                {el.text}
              </div>
            )}
          </div>
          );
        })}

        {/* Center Paper Bookplate Label */}
        {!nb.hideTitleBox && (
          <div
            className="w-[82%] px-3 py-2.5 rounded-lg border flex flex-col items-center gap-0.5 z-15 absolute pointer-events-none"
            style={{
              left: `${bookplateX}%`,
              top: `${bookplateY}%`,
              transform: 'translate(-50%, -50%)',
              backgroundColor:
                nb.titleBgColor ||
                (isLightCover ? 'rgba(255, 252, 247, 0.92)' : 'rgba(250, 246, 240, 0.95)'),
              borderColor: 'rgba(82, 64, 53, 0.24)',
              color: nb.titleTextColor || '#2C241E',
              boxShadow: '0 2px 6px rgba(24, 16, 10, 0.16), inset 0 1px 0 rgba(255,255,255,0.65)',
            }}
          >
            <h3
              className="text-base sm:text-lg font-semibold leading-tight line-clamp-2 break-words w-full"
              style={{ fontFamily: `"${nb.defaultFontFamily || 'Caveat'}", cursive` }}
            >
              {nb.title}
            </h3>
            {nb.description && nb.description.trim().length > 0 && (
              <p className="mt-0.5 pt-1 border-t border-current/15 text-[10px] opacity-80 italic line-clamp-2 leading-tight w-full">
                {nb.description.trim()}
              </p>
            )}
          </div>
        )}
      </button>
    </div>
  );
};

export const StudySanctuary2D: React.FC<StudySanctuary2DProps> = ({
  viewMode,
  notebooks,
  tableStyle,
  bookshelfStyle,
  theme,
  searchQuery = '',
  onSearchChange,
  onClearSearch,
  onSelectViewMode,
  onOpenNotebook,
  onCustomizeNotebook,
  onToggleArchiveNotebook,
  onCreateNotebookClick,
  onClearSamples,
}) => {
  const activeNotebooks = notebooks.filter((n) => !n.archived);
  const archivedNotebooks = notebooks.filter((n) => n.archived);
  const hasSamples = notebooks.some((n) => n.isSample);
  const hasSearchFilter = searchQuery.trim().length > 0;

  const pal = getThemePalette(theme);
  const { surfaceStyle: deskSurfaceStyle, actionTextColor: deskTextColor } = getTableSurfaceStyle(
    tableStyle,
    pal.isDark,
  );
  const { cabinetStyle: bookshelfCabinetStyle, plankStyle: shelfWoodPlankStyle } =
    getBookshelfThemeStyles(bookshelfStyle, pal.isDark);

  const deskDashedBorderColor =
    deskTextColor === '#2C241E' || deskTextColor === '#24221F'
      ? 'rgba(82,64,53,0.28)'
      : 'rgba(250,246,240,0.34)';

  const showShelfSection = viewMode === 'bookshelf';
  const showDeskSection = !showShelfSection;

  return (
    <div
      className="w-full h-full overflow-y-auto pt-16 pb-12 px-3 sm:px-8 transition-colors duration-200"
      style={{
        backgroundColor: pal.studyRoomBg,
        color: pal.studyTextHex,
      }}
    >
      <div className="max-w-6xl mx-auto space-y-6 sm:space-y-8">
        {/* Minimal Sanctuary Header */}
        <section
          className="pt-2 flex flex-wrap items-center justify-between gap-3 border-b pb-4"
          style={{
            borderColor: pal.studySubtleBorder,
          }}
        >
          <div className="flex items-center gap-3">
            <h1
              className="text-2xl sm:text-3xl font-semibold tracking-tight"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {showShelfSection ? 'Bookshelf' : 'Writing Table'}
            </h1>
            <span className="text-xs px-2.5 py-0.5 rounded-full border border-current/15 opacity-70">
              {showShelfSection
                ? `${archivedNotebooks.length}`
                : `${activeNotebooks.length}`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
            {onSearchChange && (
              <div
                className="flex md:hidden items-center gap-1.5 flex-1 sm:flex-initial min-w-[170px] h-9 px-3 rounded-full border transition-colors focus-within:ring-2 focus-within:ring-[#8A5A36]/35"
                style={{
                  borderColor: pal.studySubtleBorder,
                  backgroundColor: pal.isDark ? 'rgba(30,24,20,0.65)' : 'rgba(255,252,247,0.75)',
                }}
              >
                <Search className="w-3.5 h-3.5 opacity-60 shrink-0" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Search books..."
                  aria-label="Search books mobile"
                  className="bg-transparent text-xs outline-none focus:outline-none focus-visible:outline-none w-full min-w-0 placeholder:opacity-60"
                />
                {hasSearchFilter && onClearSearch && (
                  <button
                    type="button"
                    onClick={onClearSearch}
                    aria-label="Clear mobile search"
                    className="p-0.5 rounded-full hover:bg-black/10 cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
            {hasSamples && onClearSamples && (
              <button
                type="button"
                onClick={onClearSamples}
                title="Clear sample notebooks"
                aria-label="Clear sample notebooks"
                className="p-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer opacity-75 hover:opacity-100"
                style={{
                  borderColor: pal.studySubtleBorder,
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </section>

        {/* SECTION 1: 2D Tactile Writing Table */}
        {showDeskSection && (
          <section aria-label="Writing Table" className="space-y-3">
            <div
              className="relative rounded-2xl border p-4 sm:p-8 transition-colors"
              style={{
                ...deskSurfaceStyle,
                color: deskTextColor,
              }}
            >
              {/* Decorative 2D Fountain Pen on Desk Mat */}
              <div
                aria-hidden="true"
                className="pointer-events-none hidden lg:flex items-center gap-3 absolute top-4 right-6 opacity-60"
              >
                <div className="flex items-center">
                  <div className="w-24 h-2.5 rounded-l-full bg-[#3A281E] border border-black/20" />
                  <div className="w-3 h-2.5 bg-[#C8A464]" />
                  <div className="w-0 h-0 border-y-[4px] border-y-transparent border-l-[8px] border-l-[#C8A464]" />
                </div>
              </div>

              {hasSearchFilter && activeNotebooks.length === 0 ? (
                <div
                  data-testid="desk-search-empty"
                  className="py-12 text-center space-y-3"
                >
                  <p
                    className="text-xl opacity-85"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    No notebooks match &ldquo;{searchQuery.trim()}&rdquo;
                  </p>
                  {onClearSearch && (
                    <button
                      type="button"
                      onClick={onClearSearch}
                      className="px-4 py-2 rounded-lg bg-[#524035] text-[#FAF6F0] text-xs font-medium cursor-pointer hover:opacity-95"
                    >
                      Clear search
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-7 pt-2 justify-items-center">
                  {activeNotebooks.map((nb) => (
                    <article
                      key={nb.id}
                      data-testid={`desk-notebook-card-${nb.id}`}
                      className="group relative w-full max-w-[236px] flex flex-col items-center"
                    >
                      <PhysicalNotebookCover
                        notebook={nb}
                        onClick={() => onOpenNotebook(nb.id)}
                        sizeVariant="desk"
                      />

                      {/* Crisp Consistent Action Row Under Each Notebook */}
                      <div
                        className="mt-4 flex items-center justify-center gap-2 text-xs"
                        style={{ color: deskTextColor }}
                      >
                        <button
                          type="button"
                          data-testid={`customize-notebook-${nb.id}`}
                          onClick={() => onCustomizeNotebook(nb.id)}
                          aria-label={`Notebook Studio for ${nb.title}`}
                          title="Notebook Studio"
                          className="p-2 min-w-[34px] min-h-[34px] rounded-lg border border-current/25 opacity-85 hover:opacity-100 hover:bg-black/5 transition-all cursor-pointer flex items-center justify-center"
                        >
                          <Settings2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleArchiveNotebook(nb.id, true)}
                          aria-label={`Move ${nb.title} to Bookshelf`}
                          title="Move to Bookshelf"
                          className="p-2 min-w-[34px] min-h-[34px] rounded-lg border border-current/25 opacity-85 hover:opacity-100 hover:bg-black/5 transition-all cursor-pointer flex items-center justify-center"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </article>
                  ))}

                  {/* Clean 2D New Notebook Slot */}
                  {!hasSearchFilter && (
                    <div className="w-full max-w-[236px] flex flex-col items-center">
                      <button
                        type="button"
                        onClick={onCreateNotebookClick}
                        aria-label="New Notebook"
                        className="w-full max-w-[236px] aspect-[210/285] rounded-r-xl rounded-l-xs border-2 border-dashed flex flex-col items-center justify-center gap-2.5 p-6 text-center transition-all cursor-pointer hover:bg-black/[0.04] hover:-translate-y-1"
                        style={{
                          borderColor: deskDashedBorderColor,
                          color: deskTextColor,
                        }}
                      >
                        <span className="w-10 h-10 rounded-full bg-[#524035] text-[#FAF6F0] flex items-center justify-center shadow-xs">
                          <Plus className="w-5 h-5" />
                        </span>
                        <span
                          className="text-lg font-semibold"
                          style={{ fontFamily: 'var(--font-display)' }}
                        >
                          New Notebook
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {/* SECTION 2: 2D Archive Bookshelf */}
        {showShelfSection && (
          <section aria-label="Bookshelf" className="space-y-4">
            <div
              className="rounded-2xl border-2 p-4 sm:p-10 space-y-6 sm:space-y-8 transition-all duration-300 relative overflow-hidden"
              style={{
                ...bookshelfCabinetStyle,
                boxShadow: 'var(--shadow-subtle)',
              }}
            >
              {archivedNotebooks.length === 0 ? (
                <div className="py-12 text-center space-y-3">
                  <p
                    className="text-xl opacity-80"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {hasSearchFilter
                      ? `No shelf books match "${searchQuery.trim()}"`
                      : 'Empty Bookshelf'}
                  </p>
                  {hasSearchFilter && onClearSearch ? (
                    <button
                      type="button"
                      onClick={onClearSearch}
                      className="mt-2 px-4 py-2 rounded-lg bg-[#524035] text-[#FAF6F0] text-xs font-medium cursor-pointer"
                    >
                      Clear search
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectViewMode('desk')}
                      className="mt-2 px-4 py-2 rounded-lg bg-[#524035] text-[#FAF6F0] text-xs font-medium cursor-pointer"
                    >
                      Writing Table
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Mobile Bookshelf (< 640px): Pair each book cleanly with its own shelf plank & controls */}
                  <div className="sm:hidden space-y-6 pt-2">
                    {archivedNotebooks.map((nb) => (
                      <div key={`mobile-shelf-${nb.id}`} className="flex flex-col items-center">
                        <div className="group pb-1">
                          <PhysicalNotebookCover
                            notebook={nb}
                            onClick={() => onOpenNotebook(nb.id)}
                            sizeVariant="shelf"
                          />
                        </div>
                        <div
                          className="w-full h-5 rounded-md border-t shadow-lg relative z-20"
                          style={shelfWoodPlankStyle}
                        />
                        <div className="flex items-center justify-center gap-2 pt-3 text-xs">
                          <button
                            type="button"
                            onClick={() => onCustomizeNotebook(nb.id)}
                            aria-label={`Notebook Studio for ${nb.title}`}
                            title="Notebook Studio"
                            className="p-2 min-w-[36px] min-h-[36px] rounded-lg border border-current/25 opacity-90 hover:opacity-100 hover:bg-black/5 cursor-pointer flex items-center justify-center"
                          >
                            <Settings2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleArchiveNotebook(nb.id, false)}
                            aria-label={`Return ${nb.title} to Writing Table`}
                            title="Return to Writing Table"
                            className="p-2 min-w-[36px] min-h-[36px] rounded-lg border border-current/25 opacity-90 hover:opacity-100 hover:bg-black/5 cursor-pointer flex items-center justify-center"
                          >
                            <ArchiveRestore className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Desktop Bookshelf (>= 640px): Horizontal gallery shelf & plank */}
                  <div className="hidden sm:block pt-2">
                    {/* Face-Out Display Shelf showing the Full Book Covers */}
                    <div className="flex flex-wrap items-end justify-start gap-9 px-6 pb-1">
                      {archivedNotebooks.map((nb) => (
                        <div
                          key={nb.id}
                          className="group flex flex-col items-center"
                        >
                          <PhysicalNotebookCover
                            notebook={nb}
                            onClick={() => onOpenNotebook(nb.id)}
                            sizeVariant="shelf"
                          />
                        </div>
                      ))}
                    </div>

                    {/* 2D Wooden Bookshelf Plank Ledge */}
                    <div
                      className="w-full h-6 rounded-md border-t shadow-lg relative z-20"
                      style={shelfWoodPlankStyle}
                    />

                    {/* Shelf Actions Row under each book */}
                    <div className="flex flex-wrap items-center justify-start gap-9 px-6 pt-3.5">
                      {archivedNotebooks.map((nb) => (
                        <div
                          key={`${nb.id}-actions`}
                          className="w-[206px] flex items-center justify-center gap-2 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => onCustomizeNotebook(nb.id)}
                            aria-label={`Notebook Studio for ${nb.title}`}
                            title="Notebook Studio"
                            className="p-2 min-w-[34px] min-h-[34px] rounded-lg border border-current/25 opacity-85 hover:opacity-100 hover:bg-black/5 cursor-pointer flex items-center justify-center"
                          >
                            <Settings2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleArchiveNotebook(nb.id, false)}
                            aria-label={`Return ${nb.title} to Writing Table`}
                            title="Return to Writing Table"
                            className="p-2 min-w-[34px] min-h-[34px] rounded-lg border border-current/25 opacity-85 hover:opacity-100 hover:bg-black/5 cursor-pointer flex items-center justify-center"
                          >
                            <ArchiveRestore className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
