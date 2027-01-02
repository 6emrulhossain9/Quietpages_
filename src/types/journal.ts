export type NotebookType = 'daily' | 'free' | 'notes';

export type BindingStyle = 'spiral' | 'top-bound' | 'stitched' | 'hardcover' | 'softcover';

export type CoverMaterial = 'linen' | 'leather' | 'kraft' | 'buckram';

export type CoverAccent = 'botanical' | 'minimal-frame' | 'celestial' | 'monogram' | 'none';

export type PaperStyle = 'ruled' | 'dotted' | 'blank';

export type TableStyle =
  | 'oak'
  | 'walnut'
  | 'modern'
  | 'mahogany'
  | 'banker-felt'
  | 'carrara-marble';

export type BookshelfStyle =
  | 'classic'
  | 'dark'
  | 'minimal'
  | 'heritage-green'
  | 'aged-pine'
  | 'ebony-brass';

export type ThemeStyle =
  | 'warm-ivory'
  | 'soft-sage'
  | 'coastal-slate'
  | 'terracotta-sun'
  | 'evening-study'
  | 'midnight-indigo';

export type AnimationMode = 'full' | 'reduced' | 'none';

export type BookmarkStyle = 'satin' | 'linen' | 'velvet' | 'none';

export type PenInstrumentType =
  | 'fountain'
  | 'ballpoint'
  | 'gel'
  | 'finetip'
  | 'marker'
  | 'pencil';

export type ActiveToolMode = 'write' | 'draw' | 'shape' | 'eraser' | 'select';

export type ShapeKind = 'rectangle' | 'circle' | 'line' | 'arrow' | 'diamond' | 'star';

export type StudyViewMode = 'welcome' | 'desk' | 'bookshelf' | 'notebook';

export type SyncStatus = 'saved' | 'saving' | 'offline' | 'error';

export type CoverElementKind = 'text' | 'photo' | 'sticker' | 'backdrop';

export type CoverStickerId =
  | 'wax-seal'
  | 'botanical-sprig'
  | 'celestial-moon'
  | 'vintage-postmark'
  | 'ex-libris'
  | 'brass-compass';

export interface CoverElement {
  id: string;
  kind: CoverElementKind;
  x: number; // percentage 8..92 of cover width (center X)
  y: number; // percentage 8..92 of cover height (center Y)
  width: number; // percentage 14..88 of cover width
  rotation: number; // degrees -45..45
  text?: string;
  fontFamily?: string;
  fontSize?: number; // px on preview card (e.g. 12..28)
  color?: string;
  dataUrl?: string;
  stickerId?: CoverStickerId;
  objectFit?: 'cover' | 'contain';
  positionX?: number; // focal point X percentage 0..100 (default 50)
  positionY?: number; // focal point Y percentage 0..100 (default 50)
  scale?: number; // zoom factor 1..2.5 (default 1)
  opacity?: number; // opacity 0.2..1 (default 1)
  blendMode?: 'normal' | 'multiply' | 'soft-light';
  prompt?: string; // optional prompt metadata for AI-generated covers
}

export interface NotebookLoan {
  id: string;
  notebookId: string;
  notebookTitle: string;
  recipientName: string;
  recipientEmail?: string;
  note?: string;
  allowExportPdf: boolean;
  createdAt: number; // epoch ms
  expiresAt: number; // epoch ms
  revoked: boolean;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  avatarUrl?: string;
  bio?: string;
  tableStyle: TableStyle;
  bookshelfStyle: BookshelfStyle;
  theme: ThemeStyle;
  soundEnabled: boolean;
  soundVolume: number;
  animationMode: AnimationMode;
  defaultPenColor: string;
  defaultPageColor: string;
  defaultFontFamily: string;
  hasSeenRoomIntro: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TypedTextBlock {
  id: string;
  text: string;
  x: number; // percentage 0..90 of page width
  y: number; // percentage 0..90 of page height
  width: number; // percentage 20..92 of page width
  fontFamily: string;
  fontSize: number; // px, e.g. 20..36
  color: string; // hex color preserved per block
  underlined: boolean;
  align: 'left' | 'center' | 'right';
  layerOrder: number;
  createdAt: number;
}

export interface PlacedShape {
  id: string;
  kind: ShapeKind;
  x: number; // percentage 2..90 of page width
  y: number; // percentage 2..90 of page height
  width: number; // percentage 6..88 of page width
  height: number; // percentage 4..85 of page height
  color: string; // stroke hex color
  fillColor: string; // 'transparent' or soft tint hex
  strokeWidth: number; // px 1.5..6
  dashed: boolean;
  rotation: number; // degrees
  layerOrder: number;
  createdAt: number;
}

export interface StrokePoint {
  x: number; // normalized 0..1000 canvas coordinate
  y: number; // normalized 0..1300 canvas coordinate
  pressure: number; // 0.1..1.0
}

export interface PenStroke {
  id: string;
  instrument: PenInstrumentType;
  color: string;
  size: number; // base width in px
  opacity: number; // 0.15..1.0
  points: StrokePoint[];
  layerOrder: number;
  createdAt: number;
}

export interface PlacedPhoto {
  id: string;
  dataUrl: string;
  caption: string;
  x: number; // percentage 2..85
  y: number; // percentage 4..85
  width: number; // percentage 16..75
  aspectRatio: number; // width / height
  rotation: number; // degrees -180..180
  hasBorder: boolean;
  hasTape: boolean;
  tapeColor: string;
  layerOrder: number;
  createdAt: number;
}

export interface NotebookPage {
  id: string;
  notebookId: string;
  ownerId: string;
  pageNumber: number;
  entryDate: string; // YYYY-MM-DD for Daily Journal or ''
  title: string;
  paperStyle: PaperStyle;
  pageColor: string;
  bookmarkTitle: string;
  bookmarkColor: string;
  bookmarkStyle: BookmarkStyle;
  textBlocks: TypedTextBlock[];
  shapes?: PlacedShape[];
  strokes: PenStroke[];
  photos: PlacedPhoto[];
  wordCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Notebook {
  id: string;
  ownerId: string;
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
  titleOffsetX?: number; // percentage 15..85 default 50
  titleOffsetY?: number; // percentage 15..85 default 36
  titleBgColor?: string;
  titleTextColor?: string;
  hideTitleBox?: boolean;
  pageCount: number;
  lastOpenedPage: number;
  lastViewedDate: string;
  archived: boolean;
  deskPositionX: number;
  deskPositionZ: number;
  deskRotationY: number;
  bookmarkIds: string[];
  isPublic?: boolean;
  likesCount?: number;
  likedBy?: string[];
  authorName?: string;
  authorAvatarUrl?: string;
  authorBio?: string;
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SharedLoanPayload {
  loan: NotebookLoan;
  notebook: Notebook;
  pages: NotebookPage[];
}

export interface PublicNotebookRecord {
  notebookId: string;
  ownerUid: string;
  authorName: string;
  authorAvatarUrl?: string;
  authorBio?: string;
  likesCount: number;
  likedBy: string[];
  publishedAt: number | string;
  updatedAt: number | string;
  notebook: Notebook;
  pages: NotebookPage[];
}

export interface PublicWriterProfile {
  uid: string;
  displayName: string;
  avatarUrl?: string;
  bio?: string;
  publicBookCount: number;
  publicBooksCount?: number;
  totalLikesReceived: number;
  totalLikesCount?: number;
  updatedAt: number | string;
}

export interface PenConfig {
  instrument: PenInstrumentType;
  color: string;
  size: number;
  opacity: number;
  fontFamily: string;
  fontSize: number;
  underlined: boolean;
  strikethrough?: boolean;
  bold?: boolean;
  italic?: boolean;
  align: 'left' | 'center' | 'right';
  activeShapeKind?: ShapeKind;
  shapeDashed?: boolean;
  shapeFilled?: boolean;
}

export type SummaryFormat = 'points' | 'paragraph' | 'actions';

export interface JournalSummaryResult {
  overview: string;
  points?: string[];
  actionItems?: string[];
  format?: SummaryFormat;
  themes: string[];
  highlights: Array<{
    pageNumber: number;
    note: string;
  }>;
}

export interface SanctuarySettings {
  userName: string;
  theme: ThemeStyle;
  tableStyle: TableStyle;
  bookshelfStyle: BookshelfStyle;
  soundEnabled: boolean;
  soundVolume: number;
  reducedMotion: boolean;
  defaultViewMode: StudyViewMode;
}

export type PageData = NotebookPage;


