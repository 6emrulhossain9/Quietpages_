import express from 'express';
import crypto from 'crypto';
import dns from 'dns/promises';
import fs from 'fs';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import { GoogleGenAI } from '@google/genai';
import {
  ALLOWED_PROXY_IMAGE_MIMES,
  SESSION_COOKIE_NAME,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  createRateLimiter,
  createSignedSessionToken,
  escapeHtml,
  generateSixDigitCode,
  getOrCreateSessionSecret,
  hashPasswordScrypt,
  isPrivateOrBlockedIp,
  isSameOriginRequest,
  isValidLoanId,
  isValidNotebookId,
  parseCookieHeader,
  sanitizeCoverElements,
  sanitizeImageUrl,
  sanitizeSharedLoanDeliveryPayload,
  verifyPasswordHash,
  verifySignedSessionToken,
  verifySupabaseAccessToken,
  writeJsonAtomic,
} from './securityUtils.ts';
import {
  getServerSupabaseConfig,
  getSupabaseAdminClient,
} from './supabaseAdmin.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SHARED_LOANS_FILE = path.join(ROOT_DIR, '.shared_loans_store.json');
const CLOUD_ACCOUNTS_FILE = path.join(ROOT_DIR, '.cloud_accounts_store.json');
const PUBLIC_SOCIAL_FILE = path.join(ROOT_DIR, '.public_social_store.json');
const SESSION_SECRET = getOrCreateSessionSecret(ROOT_DIR);

// Cached module-scope Gemini clients (recreated only if GEMINI_API_KEY env value changes).
let cachedGeminiKey = '';
let cachedGeminiAi: GoogleGenAI | null = null;
let cachedGeminiAudioAi: GoogleGenAI | null = null;

function getGeminiApiKey(): string | null {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return key;
}

function getGeminiClients(apiKey: string): { ai: GoogleGenAI; audioAi: GoogleGenAI } {
  if (cachedGeminiKey !== apiKey || !cachedGeminiAi || !cachedGeminiAudioAi) {
    cachedGeminiKey = apiKey;
    cachedGeminiAi = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    // Audio transcription (gemini-3.5-transcribe) requires v1beta on @google/genai >= 3.0.0.
    cachedGeminiAudioAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return { ai: cachedGeminiAi, audioAi: cachedGeminiAudioAi };
}

function formatServerGeminiError(
  err: unknown,
  fallbackMessage: string,
): { status: number; message: string; isTransient: boolean } {
  const errObj = err as { status?: number; message?: string };
  let cleanMsg = err instanceof Error ? err.message : fallbackMessage;
  const extractInnerMessage = (raw: string): string => {
    const trimmed = raw.trim();
    const jsonCandidate = trimmed.startsWith('{')
      ? trimmed
      : trimmed.match(/\{[\s\S]*\}/)?.[0];
    if (!jsonCandidate) return raw;
    try {
      const inner = JSON.parse(jsonCandidate) as {
        error?: { message?: string; status?: string; code?: number };
        message?: string;
      };
      if (inner?.error?.message) return String(inner.error.message);
      if (inner?.message) return String(inner.message);
    } catch {
      // ignore malformed JSON snippet
    }
    return raw;
  };
  let prev = '';
  for (let depth = 0; depth < 3 && cleanMsg !== prev; depth += 1) {
    prev = cleanMsg;
    cleanMsg = extractInnerMessage(cleanMsg);
  }
  cleanMsg = cleanMsg.replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim();
  const status = errObj?.status && errObj.status >= 400 ? errObj.status : 502;
  const isTransient =
    status === 429 ||
    status === 503 ||
    /UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|try again later/i.test(cleanMsg);
  if (
    status === 400 && /API_KEY_INVALID|api key/i.test(cleanMsg) ||
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|PERMISSION_DENIED/i.test(cleanMsg)
  ) {
    return {
      status: status >= 400 ? status : 403,
      isTransient: false,
      message: `Gemini API key issue (${cleanMsg}). Please verify GEMINI_API_KEY in Vercel Environment Variables.`,
    };
  }
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(cleanMsg)) {
    return {
      status: 429,
      isTransient: true,
      message: `Gemini rate or quota limit reached (${cleanMsg}). Please wait a moment.`,
    };
  }
  return { status, isTransient, message: cleanMsg || fallbackMessage };
}

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

interface StoredPublicNotebookRecord {
  notebookId: string;
  ownerUid: string;
  authorName: string;
  authorAvatarUrl?: string;
  authorBio?: string;
  notebook: Record<string, unknown>;
  pages: Array<Record<string, unknown>>;
  likesCount: number;
  likedBy: string[];
  publishedAt: number | string;
  updatedAt: number | string;
}

interface StoredWriterProfileRecord {
  uid: string;
  displayName: string;
  avatarUrl?: string;
  bio?: string;
  updatedAt: number | string;
}

interface PublicSocialFileSchema {
  publicNotebooks: Record<string, StoredPublicNotebookRecord>;
  writers: Record<string, StoredWriterProfileRecord>;
}

interface StoredSharedLoanRecord {
  ownerUid?: string;
  loan: {
    id: string;
    notebookId: string;
    notebookTitle: string;
    recipientName: string;
    recipientEmail?: string;
    note?: string;
    allowExportPdf: boolean;
    createdAt: number;
    expiresAt: number;
    revoked: boolean;
  };
  notebook: Record<string, unknown>;
  pages: Array<Record<string, unknown>>;
  updatedAt: number;
}

interface EmailAccountRecord {
  uid: string;
  email: string;
  displayName: string;
  passwordHash: string;
  verified: boolean;
  verificationCode?: string;
  verificationExpiresAt?: number;
  verificationAttempts?: number;
  lastCodeSentAt?: number;
  createdAt: number;
}

interface CloudUserDataRecord {
  uid: string;
  profile?: Record<string, unknown>;
  notebooks?: Array<Record<string, unknown>>;
  pagesByNotebook?: Record<string, Array<Record<string, unknown>>>;
  loans?: Array<Record<string, unknown>>;
  updatedAt: number;
}

interface CloudAccountsFileSchema {
  emailUsers: Record<string, EmailAccountRecord>;
  userData: Record<string, CloudUserDataRecord>;
}

// Local-only fallback caches (used only when Supabase service env vars are not yet configured)
let localSocialCache: PublicSocialFileSchema | null = null;
let localLoansCache: Record<string, StoredSharedLoanRecord> | null = null;
let localCloudCache: CloudAccountsFileSchema | null = null;

function getLocalSocialStore(): PublicSocialFileSchema {
  if (localSocialCache) return localSocialCache;
  if (!IS_SERVERLESS) {
    try {
      if (fs.existsSync(PUBLIC_SOCIAL_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(PUBLIC_SOCIAL_FILE, 'utf-8'));
        if (parsed && typeof parsed === 'object' && parsed.publicNotebooks) {
          localSocialCache = {
            publicNotebooks: parsed.publicNotebooks || {},
            writers: parsed.writers || {},
          };
          return localSocialCache;
        }
      }
    } catch {
      // ignore corrupt cache
    }
  }
  localSocialCache = { writers: {}, publicNotebooks: {} };
  return localSocialCache;
}

function saveLocalSocialStore(store: PublicSocialFileSchema) {
  localSocialCache = store;
  if (!IS_SERVERLESS) {
    writeJsonAtomic(PUBLIC_SOCIAL_FILE, store);
  }
}

function getLocalLoansStore(): Record<string, StoredSharedLoanRecord> {
  if (localLoansCache) return localLoansCache;
  if (!IS_SERVERLESS) {
    try {
      if (fs.existsSync(SHARED_LOANS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(SHARED_LOANS_FILE, 'utf-8'));
        if (parsed && typeof parsed === 'object') {
          localLoansCache = parsed as Record<string, StoredSharedLoanRecord>;
          return localLoansCache;
        }
      }
    } catch {
      // ignore corrupt cache
    }
  }
  localLoansCache = {};
  return localLoansCache;
}

function saveLocalLoansStore(store: Record<string, StoredSharedLoanRecord>) {
  localLoansCache = store;
  if (!IS_SERVERLESS) {
    writeJsonAtomic(SHARED_LOANS_FILE, store);
  }
}

function getLocalCloudStore(): CloudAccountsFileSchema {
  if (localCloudCache) return localCloudCache;
  if (!IS_SERVERLESS) {
    try {
      if (fs.existsSync(CLOUD_ACCOUNTS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(CLOUD_ACCOUNTS_FILE, 'utf-8'));
        if (parsed && typeof parsed === 'object') {
          localCloudCache = {
            emailUsers: parsed.emailUsers || {},
            userData: parsed.userData || {},
          };
          return localCloudCache;
        }
      }
    } catch {
      // ignore corrupt cache
    }
  }
  localCloudCache = { emailUsers: {}, userData: {} };
  return localCloudCache;
}

function saveLocalCloudStore(store: CloudAccountsFileSchema) {
  localCloudCache = store;
  if (!IS_SERVERLESS) {
    writeJsonAtomic(CLOUD_ACCOUNTS_FILE, store);
  }
}

function makeUidFromEmail(email: string): string {
  const clean = email.trim().toLowerCase();
  const hash = crypto.createHash('sha256').update(clean).digest('hex').slice(0, 20);
  return `usr_${hash}`;
}

async function sendVerificationCodeEmail(
  recipientEmail: string,
  displayName: string,
  code: string,
): Promise<boolean> {
  const smtpHost = process.env.SMTP_HOST;
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  if (!smtpHost || !smtpUser || !smtpPass) {
    return false;
  }
  try {
    const port = Number(process.env.SMTP_PORT || 587);
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port,
      secure: port === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });
    await transporter.sendMail({
      from: process.env.SMTP_FROM || `"Daybook" <${smtpUser}>`,
      to: recipientEmail,
      subject: 'Your Daybook Verification Code',
      text: `Hello ${displayName},\n\nYour 6-digit verification code for Daybook is: ${code}\n\nThis code expires in 15 minutes.`,
      html: `<div style="font-family: Georgia, serif; max-width: 460px; margin: 0 auto; padding: 28px; background: #FAF6F0; border: 1px solid #DFD5C6; border-radius: 14px; color: #2C241E;">
        <h2 style="margin: 0 0 12px; font-size: 24px;">Daybook</h2>
        <p style="margin: 0 0 16px; font-size: 15px; line-height: 1.5;">Hello ${escapeHtml(displayName)},</p>
        <p style="margin: 0 0 16px; font-size: 15px; line-height: 1.5;">Use the 6-digit verification code below to complete your Daybook sign-up:</p>
        <div style="padding: 14px 20px; background: #EFE6D8; border-radius: 10px; text-align: center; font-family: monospace; font-size: 26px; font-weight: bold; letter-spacing: 6px; color: #3A2E27;">${escapeHtml(code)}</div>
        <p style="margin: 16px 0 0; font-size: 12px; color: #6B5D52;">This code expires in 15 minutes.</p>
      </div>`,
    });
    return true;
  } catch {
    return false;
  }
}

export function sanitizeServerVoiceTranscript(rawText: string, hasBrowserDraft: boolean): string {
  if (!rawText || typeof rawText !== 'string') return '';
  const cleaned = rawText
    .replace(/\[\[\s*NO[_\s-]*SPEECH\s*\]\]/gi, ' ')
    .replace(
      /\[(?:silence|silent|no speech|no audio|inaudible|unintelligible|blank[_\s]?audio|music|applause|background noise|ambient noise|noise|breathing|cough|laughter|static)\]/gi,
      ' ',
    )
    .replace(
      /\((?:silence|silent|no speech|no audio|inaudible|unintelligible|blank[_\s]?audio|music|applause|background noise|ambient noise|noise|breathing|cough|laughter|static)\)/gi,
      ' ',
    )
    .replace(/<(?:silence|no speech|nospeech|noise)>/gi, ' ')
    .replace(/^["'`“”]+|["'`“”]+$/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned) return '';
  if (
    !/[a-z0-9\u00C0-\u024F\u0400-\u04FF\u0600-\u06FF\u0900-\u097F\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/i.test(
      cleaned,
    )
  ) {
    return '';
  }
  const normalized = cleaned
    .toLowerCase()
    .replace(/[^a-z0-9\s/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (
    /^(?:the audio (?:contains|has) (?:only )?(?:silence|no speech|background noise)|there is no (?:speech|spoken|audio)|no (?:speech|spoken words|audio) (?:detected|heard|found)|cannot transcribe|unable to transcribe)/i.test(
      normalized,
    )
  ) {
    return '';
  }
  const hallucinations = new Set([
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
    'no spoken words',
  ]);
  if (!hasBrowserDraft && hallucinations.has(normalized)) {
    return '';
  }
  return cleaned;
}

function polishSpokenTranscriptLocal(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw.trim();
  if (!text) return '';
  text = text
    .replace(/\b(new paragraph|next paragraph)\b/gi, '\n\n')
    .replace(/\b(new line|next line)\b/gi, '\n')
    .replace(/\s+\b(period|full stop)\b/gi, '.')
    .replace(/\s+\b(comma)\b/gi, ',')
    .replace(/\s+\b(question mark)\b/gi, '?')
    .replace(/\s+\b(exclamation mark|exclamation point)\b/gi, '!')
    .replace(/\b(um+|uh+|erm+|er+|hmm+)\b[,\s]*/gi, '')
    .replace(/\b(\w+)\s+\1\b/gi, '$1')
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([.,!?;:])([A-Za-z])/g, '$1 $2')
    .replace(/\bi\b/g, 'I')
    .replace(/\bi'(m|ve|ll|d)\b/gi, (_m, suffix: string) => `I'${suffix.toLowerCase()}`)
    .trim();
  if (!text) return '';
  text = text.replace(/(^|[.!?]\s+|\n+)([a-z])/g, (_m, p1: string, p2: string) => `${p1}${p2.toUpperCase()}`);
  if (!/[.!?…"”']$/.test(text)) {
    text += '.';
  }
  return text;
}

function mapProfileRowToApi(row: Record<string, unknown>, uid: string): Record<string, unknown> {
  return {
    uid: (row.uid as string) || uid,
    displayName: row.display_name || 'Study Writer',
    avatarUrl: row.avatar_url || '',
    bio: row.bio || '',
    tableStyle: row.table_style || 'oak',
    bookshelfStyle: row.bookshelf_style || 'classic',
    theme: row.theme || 'warm-ivory',
    soundEnabled: typeof row.sound_enabled === 'boolean' ? row.sound_enabled : true,
    soundVolume: typeof row.sound_volume === 'number' ? row.sound_volume : 0.5,
    animationMode: row.animation_mode || 'full',
    defaultPenColor: row.default_pen_color || '#2C2623',
    defaultPageColor: row.default_page_color || '#FAF6F0',
    defaultFontFamily: row.default_font_family || 'Caveat',
    hasSeenRoomIntro: Boolean(row.has_seen_room_intro),
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

function mapProfileApiToRow(profile: Record<string, unknown>, uid: string): Record<string, unknown> {
  return {
    uid,
    display_name: String(profile.displayName || 'Study Writer').slice(0, 120),
    avatar_url: sanitizeImageUrl(profile.avatarUrl, 400_000),
    bio: String(profile.bio || '').slice(0, 400),
    table_style: ['oak', 'walnut', 'modern', 'mahogany', 'banker-felt', 'carrara-marble'].includes(
      String(profile.tableStyle),
    )
      ? String(profile.tableStyle)
      : 'oak',
    bookshelf_style: ['classic', 'dark', 'minimal', 'heritage-green', 'aged-pine', 'ebony-brass'].includes(
      String(profile.bookshelfStyle),
    )
      ? String(profile.bookshelfStyle)
      : 'classic',
    theme: ['warm-ivory', 'soft-sage', 'coastal-slate', 'terracotta-sun', 'evening-study', 'midnight-indigo'].includes(
      String(profile.theme),
    )
      ? String(profile.theme)
      : 'warm-ivory',
    sound_enabled: typeof profile.soundEnabled === 'boolean' ? profile.soundEnabled : true,
    sound_volume: Math.max(0, Math.min(1, Number(profile.soundVolume ?? 0.5))),
    animation_mode: ['full', 'reduced', 'none'].includes(String(profile.animationMode))
      ? String(profile.animationMode)
      : 'full',
    default_pen_color: String(profile.defaultPenColor || '#2C2623').slice(0, 32),
    default_page_color: String(profile.defaultPageColor || '#FAF6F0').slice(0, 32),
    default_font_family: String(profile.defaultFontFamily || 'Caveat').slice(0, 64),
    has_seen_room_intro: Boolean(profile.hasSeenRoomIntro),
  };
}

function mapNotebookRowToApi(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    ownerId: row.owner_id,
    title: row.title || 'Untitled Notebook',
    description: row.description || '',
    notebookType: row.notebook_type || 'free',
    journalYear: typeof row.journal_year === 'number' ? row.journal_year : 2026,
    coverColor: row.cover_color || '#EFE6D8',
    coverMaterial: row.cover_material || 'linen',
    coverAccent: row.cover_accent || 'none',
    bindingStyle: row.binding_style || 'spiral',
    defaultPaperStyle: row.default_paper_style || 'ruled',
    defaultPageColor: row.default_page_color || '#FAF6F0',
    defaultFontFamily: row.default_font_family || 'Caveat',
    coverElements: Array.isArray(row.cover_elements) ? row.cover_elements : [],
    titleOffsetX: typeof row.title_offset_x === 'number' ? row.title_offset_x : 50,
    titleOffsetY: typeof row.title_offset_y === 'number' ? row.title_offset_y : 36,
    titleBgColor: row.title_bg_color || '',
    titleTextColor: row.title_text_color || '',
    hideTitleBox: Boolean(row.hide_title_box),
    pageCount: typeof row.page_count === 'number' ? row.page_count : 1,
    lastOpenedPage: typeof row.last_opened_page === 'number' ? row.last_opened_page : 1,
    lastViewedDate: row.last_viewed_date || '',
    archived: Boolean(row.archived),
    deskPositionX: typeof row.desk_position_x === 'number' ? row.desk_position_x : 0,
    deskPositionZ: typeof row.desk_position_z === 'number' ? row.desk_position_z : 0,
    deskRotationY: typeof row.desk_rotation_y === 'number' ? row.desk_rotation_y : 0,
    bookmarkIds: Array.isArray(row.bookmark_ids) ? row.bookmark_ids : [],
    isPublic: Boolean(row.is_public),
    likesCount: typeof row.likes_count === 'number' ? row.likes_count : 0,
    likedBy: Array.isArray(row.liked_by) ? row.liked_by : [],
    authorName: row.author_name || '',
    authorAvatarUrl: row.author_avatar_url || '',
    authorBio: row.author_bio || '',
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

function mapNotebookApiToRow(nb: Record<string, unknown>, ownerId: string): Record<string, unknown> {
  return {
    id: String(nb.id || '').slice(0, 128),
    owner_id: ownerId,
    title: String(nb.title || 'Untitled Notebook').slice(0, 120) || 'Untitled Notebook',
    description: String(nb.description || '').slice(0, 500),
    notebook_type: ['daily', 'free', 'notes'].includes(String(nb.notebookType))
      ? String(nb.notebookType)
      : 'free',
    journal_year: Math.max(1970, Math.min(2100, Math.round(Number(nb.journalYear) || 2026))),
    cover_color: String(nb.coverColor || '#EFE6D8').slice(0, 32),
    cover_material: ['linen', 'leather', 'kraft', 'buckram'].includes(String(nb.coverMaterial))
      ? String(nb.coverMaterial)
      : 'linen',
    cover_accent: ['botanical', 'minimal-frame', 'celestial', 'monogram', 'none'].includes(
      String(nb.coverAccent),
    )
      ? String(nb.coverAccent)
      : 'none',
    binding_style: ['spiral', 'top-bound', 'stitched', 'hardcover', 'softcover'].includes(
      String(nb.bindingStyle),
    )
      ? String(nb.bindingStyle)
      : 'spiral',
    default_paper_style: ['ruled', 'dotted', 'blank'].includes(String(nb.defaultPaperStyle))
      ? String(nb.defaultPaperStyle)
      : 'ruled',
    default_page_color: String(nb.defaultPageColor || '#FAF6F0').slice(0, 32),
    default_font_family: String(nb.defaultFontFamily || 'Caveat').slice(0, 64),
    cover_elements: sanitizeCoverElements(nb.coverElements),
    title_offset_x: Math.max(0, Math.min(100, Number(nb.titleOffsetX ?? 50))),
    title_offset_y: Math.max(0, Math.min(100, Number(nb.titleOffsetY ?? 36))),
    title_bg_color: String(nb.titleBgColor || '').slice(0, 32),
    title_text_color: String(nb.titleTextColor || '').slice(0, 32),
    hide_title_box: Boolean(nb.hideTitleBox),
    page_count: Math.max(1, Math.min(2000, Math.round(Number(nb.pageCount) || 1))),
    last_opened_page: Math.max(1, Math.min(2000, Math.round(Number(nb.lastOpenedPage) || 1))),
    last_viewed_date: String(nb.lastViewedDate || '').slice(0, 32),
    archived: Boolean(nb.archived),
    desk_position_x: Math.max(-50, Math.min(50, Number(nb.deskPositionX) || 0)),
    desk_position_z: Math.max(-50, Math.min(50, Number(nb.deskPositionZ) || 0)),
    desk_rotation_y: Math.max(-10, Math.min(10, Number(nb.deskRotationY) || 0)),
    bookmark_ids: Array.isArray(nb.bookmarkIds) ? nb.bookmarkIds.slice(0, 30) : [],
    is_public: Boolean(nb.isPublic),
    likes_count: Math.max(0, Math.round(Number(nb.likesCount) || 0)),
    liked_by: Array.isArray(nb.likedBy) ? nb.likedBy.slice(0, 500) : [],
    author_name: String(nb.authorName || '').slice(0, 120),
    author_avatar_url: sanitizeImageUrl(nb.authorAvatarUrl, 400_000),
    author_bio: String(nb.authorBio || '').slice(0, 400),
  };
}

function mapPageRowToApi(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    notebookId: row.notebook_id,
    ownerId: row.owner_id,
    pageNumber: typeof row.page_number === 'number' ? row.page_number : 1,
    entryDate: row.entry_date || '',
    title: row.title || '',
    paperStyle: row.paper_style || 'ruled',
    pageColor: row.page_color || '#FAF6F0',
    bookmarkTitle: row.bookmark_title || '',
    bookmarkColor: row.bookmark_color || '',
    bookmarkStyle: row.bookmark_style || 'none',
    textBlocks: Array.isArray(row.text_blocks) ? row.text_blocks : [],
    shapes: Array.isArray(row.shapes) ? row.shapes : [],
    strokes: Array.isArray(row.strokes) ? row.strokes : [],
    photos: Array.isArray(row.photos) ? row.photos : [],
    wordCount: typeof row.word_count === 'number' ? row.word_count : 0,
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

function mapPageApiToRow(
  page: Record<string, unknown>,
  notebookId: string,
  ownerId: string,
): Record<string, unknown> {
  return {
    id: String(page.id || '').slice(0, 128),
    notebook_id: notebookId,
    owner_id: ownerId,
    page_number: Math.max(1, Math.min(2000, Math.round(Number(page.pageNumber) || 1))),
    entry_date: String(page.entryDate || '').slice(0, 32),
    title: String(page.title || '').slice(0, 200),
    paper_style: ['ruled', 'dotted', 'blank'].includes(String(page.paperStyle))
      ? String(page.paperStyle)
      : 'ruled',
    page_color: String(page.pageColor || '#FAF6F0').slice(0, 32),
    bookmark_title: String(page.bookmarkTitle || '').slice(0, 120),
    bookmark_color: String(page.bookmarkColor || '').slice(0, 32),
    bookmark_style: ['satin', 'linen', 'velvet', 'none'].includes(String(page.bookmarkStyle))
      ? String(page.bookmarkStyle)
      : 'none',
    text_blocks: Array.isArray(page.textBlocks) ? page.textBlocks.slice(0, 100) : [],
    shapes: Array.isArray(page.shapes) ? page.shapes.slice(0, 100) : [],
    strokes: Array.isArray(page.strokes) ? page.strokes.slice(0, 300) : [],
    photos: Array.isArray(page.photos) ? page.photos.slice(0, 30) : [],
    word_count: Math.max(0, Math.min(500000, Math.round(Number(page.wordCount) || 0))),
  };
}

function mapPublicNotebookRowToApi(row: Record<string, unknown>): StoredPublicNotebookRecord {
  const likedBy = Array.isArray(row.liked_by) ? (row.liked_by as string[]) : [];
  const likesCount = typeof row.likes_count === 'number' ? row.likes_count : likedBy.length;
  const nb = (row.notebook && typeof row.notebook === 'object' ? row.notebook : {}) as Record<
    string,
    unknown
  >;
  return {
    notebookId: String(row.notebook_id || ''),
    ownerUid: String(row.owner_uid || ''),
    authorName: String(row.author_name || 'Writer'),
    authorAvatarUrl: (row.author_avatar_url as string) || '',
    authorBio: (row.author_bio as string) || '',
    likesCount,
    likedBy,
    publishedAt: (row.published_at as string) || Date.now(),
    updatedAt: (row.updated_at as string) || Date.now(),
    notebook: {
      ...nb,
      isPublic: true,
      likesCount,
      likedBy,
    },
    pages: Array.isArray(row.pages) ? (row.pages as Array<Record<string, unknown>>) : [],
  };
}

function buildFeedFromArrays(
  publicNotebooks: StoredPublicNotebookRecord[],
  writersList: StoredWriterProfileRecord[],
) {
  const sortedBooks = [...publicNotebooks].sort((a, b) => {
    const tA = typeof a.updatedAt === 'number' ? a.updatedAt : Date.parse(String(a.updatedAt)) || 0;
    const tB = typeof b.updatedAt === 'number' ? b.updatedAt : Date.parse(String(b.updatedAt)) || 0;
    return tB - tA;
  });

  const writersMap: Record<
    string,
    {
      uid: string;
      displayName: string;
      avatarUrl?: string;
      bio?: string;
      publicBookCount: number;
      totalLikesReceived: number;
      updatedAt: number | string;
    }
  > = {};

  for (const w of writersList) {
    writersMap[w.uid] = {
      uid: w.uid,
      displayName: w.displayName,
      avatarUrl: w.avatarUrl,
      bio: w.bio,
      publicBookCount: 0,
      totalLikesReceived: 0,
      updatedAt: w.updatedAt,
    };
  }

  for (const rec of sortedBooks) {
    if (!writersMap[rec.ownerUid]) {
      writersMap[rec.ownerUid] = {
        uid: rec.ownerUid,
        displayName: rec.authorName || 'Writer',
        avatarUrl: rec.authorAvatarUrl,
        bio: rec.authorBio,
        publicBookCount: 0,
        totalLikesReceived: 0,
        updatedAt: rec.updatedAt,
      };
    }
    writersMap[rec.ownerUid].publicBookCount += 1;
    writersMap[rec.ownerUid].totalLikesReceived += Number(rec.likesCount) || 0;
  }

  const writers = Object.values(writersMap).filter((w) => w.publicBookCount > 0);
  return { publicNotebooks: sortedBooks, writers };
}

export function createApiApp(): express.Express {
  const app = express();

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '15mb' }));

  // Reject cross-origin state-changing requests authenticated solely via session cookie.
  app.use((req, res, next) => {
    const method = req.method.toUpperCase();
    if (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') {
      const authHeader = req.headers.authorization;
      const hasBearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ');
      const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
      if (!hasBearer && origin) {
        const forwardedHost =
          typeof req.headers['x-forwarded-host'] === 'string'
            ? req.headers['x-forwarded-host']
            : undefined;
        const host = forwardedHost || req.headers.host;
        if (!isSameOriginRequest(origin, host)) {
          res.status(403).json({ error: 'Cross-origin request blocked.' });
          return;
        }
      }
    }
    next();
  });

  const authRateLimiter = createRateLimiter({ windowMs: 15 * 60_000, maxRequests: 25 });
  const proxyRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 60 });
  const aiRateLimiter = createRateLimiter({ windowMs: 5 * 60_000, maxRequests: 35 });
  const mutationRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 90 });

  const getClientIp = (req: express.Request): string => {
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.trim()) {
      return fwd.split(',')[0].trim();
    }
    return req.socket?.remoteAddress || 'unknown';
  };

  const isSecureRequest = (req: express.Request): boolean =>
    Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.VERCEL);

  const fetchEmailAccount = async (cleanEmail: string): Promise<EmailAccountRecord | null> => {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data, error } = await sb
        .from('email_accounts')
        .select('*')
        .eq('email', cleanEmail)
        .maybeSingle();
      if (error || !data) return null;
      return {
        uid: data.uid,
        email: data.email,
        displayName: data.display_name,
        passwordHash: data.password_hash || '',
        verified: Boolean(data.verified),
        verificationCode: data.verification_code || undefined,
        verificationExpiresAt: data.verification_expires_at ? Number(data.verification_expires_at) : undefined,
        verificationAttempts: Number(data.verification_attempts || 0),
        lastCodeSentAt: data.last_code_sent_at ? Number(data.last_code_sent_at) : undefined,
        createdAt: Number(data.created_at || Date.now()),
      };
    }
    return getLocalCloudStore().emailUsers[cleanEmail] || null;
  };

  const saveEmailAccount = async (record: EmailAccountRecord): Promise<void> => {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { error } = await sb.from('email_accounts').upsert({
        email: record.email,
        uid: record.uid,
        display_name: record.displayName,
        password_hash: record.passwordHash,
        verified: record.verified,
        verification_code: record.verificationCode ?? null,
        verification_expires_at: record.verificationExpiresAt ?? null,
        verification_attempts: record.verificationAttempts ?? 0,
        last_code_sent_at: record.lastCodeSentAt ?? null,
        created_at: record.createdAt,
      });
      if (error) {
        throw new Error('Could not persist email account.');
      }
      return;
    }
    const store = getLocalCloudStore();
    store.emailUsers[record.email] = record;
    saveLocalCloudStore(store);
  };

  const resolveRequestIdentity = async (
    req: express.Request,
  ): Promise<{ uid: string; email: string; provider: 'google' | 'email'; displayName?: string } | null> => {
    // 1. Check Authorization: Bearer <Supabase Auth Access Token>
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      const sbCfg = getServerSupabaseConfig();
      const verifyKey = sbCfg.anonKey || sbCfg.serviceRoleKey;
      if (token && sbCfg.url && verifyKey) {
        const verified = await verifySupabaseAccessToken(token, sbCfg.url, verifyKey);
        if (verified) {
          return {
            uid: verified.uid,
            email: verified.email,
            provider: verified.provider,
            displayName: verified.displayName,
          };
        }
      }
    }

    // 2. Check signed HttpOnly session cookie (custom SMTP 6-digit flow)
    const cookies = parseCookieHeader(req.headers.cookie);
    const sessionToken = cookies[SESSION_COOKIE_NAME];
    if (sessionToken) {
      const session = verifySignedSessionToken(sessionToken, SESSION_SECRET);
      if (session) {
        if (session.provider === 'email') {
          const emailRecord = await fetchEmailAccount(session.email.toLowerCase());
          if (emailRecord && emailRecord.verified && emailRecord.uid === session.uid) {
            return {
              uid: emailRecord.uid,
              email: emailRecord.email,
              provider: 'email',
              displayName: emailRecord.displayName,
            };
          }
        } else {
          return {
            uid: session.uid,
            email: session.email,
            provider: session.provider,
          };
        }
      }
    }
    return null;
  };

  const buildFeedPayload = async () => {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const [booksRes, writersRes] = await Promise.all([
        sb.from('public_notebooks').select('*').order('updated_at', { ascending: false }),
        sb.from('public_writers').select('*'),
      ]);
      const publicNotebooks = Array.isArray(booksRes.data)
        ? booksRes.data.map((r) => mapPublicNotebookRowToApi(r as Record<string, unknown>))
        : [];
      const writersList: StoredWriterProfileRecord[] = Array.isArray(writersRes.data)
        ? writersRes.data.map((w) => ({
            uid: String(w.uid || ''),
            displayName: String(w.display_name || 'Study Writer'),
            avatarUrl: (w.avatar_url as string) || '',
            bio: (w.bio as string) || '',
            updatedAt: (w.updated_at as string) || Date.now(),
          }))
        : [];
      return buildFeedFromArrays(publicNotebooks, writersList);
    }

    const social = getLocalSocialStore();
    return buildFeedFromArrays(
      Object.values(social.publicNotebooks),
      Object.values(social.writers),
    );
  };

  // --- Social Platform: Public Books, Likes & Writer Profiles ---
  app.get('/api/social/feed', async (_req, res) => {
    try {
      res.json(await buildFeedPayload());
    } catch {
      res.json({ publicNotebooks: [], writers: [] });
    }
  });

  app.get('/api/social/notebooks/:notebookId', async (req, res) => {
    const { notebookId } = req.params;
    if (!isValidNotebookId(notebookId)) {
      res.status(400).json({ error: 'Invalid notebook id' });
      return;
    }
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data } = await sb
        .from('public_notebooks')
        .select('*')
        .eq('notebook_id', notebookId)
        .maybeSingle();
      if (!data) {
        res.status(404).json({ error: 'Public notebook not found' });
        return;
      }
      res.json({ ok: true, record: mapPublicNotebookRowToApi(data as Record<string, unknown>) });
      return;
    }

    const record = getLocalSocialStore().publicNotebooks[notebookId];
    if (!record) {
      res.status(404).json({ error: 'Public notebook not found' });
      return;
    }
    res.json({ ok: true, record });
  });

  app.post('/api/social/notebooks/sync', async (req, res) => {
    const rl = mutationRateLimiter(`social-sync:${getClientIp(req)}`);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }
    try {
      const identity = await resolveRequestIdentity(req);
      if (!identity) {
        res.status(401).json({ error: 'Please sign in to publish or update public notebooks.' });
        return;
      }

      const { authorName, authorAvatarUrl, authorBio, notebook, pages } = req.body as {
        authorName?: string;
        authorAvatarUrl?: string;
        authorBio?: string;
        notebook?: Record<string, unknown>;
        pages?: Array<Record<string, unknown>>;
      };

      const nbId = notebook && typeof notebook.id === 'string' ? notebook.id.trim() : '';
      if (!isValidNotebookId(nbId)) {
        res.status(400).json({ error: 'Missing or invalid notebook id' });
        return;
      }

      const cleanOwner = identity.uid;
      const isPublic = Boolean(notebook?.isPublic);
      const sb = getSupabaseAdminClient();

      if (sb) {
        const { data: existing } = await sb
          .from('public_notebooks')
          .select('owner_uid, liked_by, pages, published_at')
          .eq('notebook_id', nbId)
          .maybeSingle();

        if (existing && existing.owner_uid !== cleanOwner) {
          res.status(403).json({ error: 'You do not have permission to modify this public notebook.' });
          return;
        }

        if (!isPublic) {
          if (existing) {
            await sb.from('public_notebooks').delete().eq('notebook_id', nbId);
          }
          res.json({ ok: true, record: null, ...(await buildFeedPayload()) });
          return;
        }

        const likedBy = Array.isArray(existing?.liked_by) ? (existing.liked_by as string[]) : [];
        const likesCount = likedBy.length;
        const cleanAuthorName = (
          authorName ||
          (notebook?.authorName as string) ||
          identity.displayName ||
          'Study Writer'
        )
          .trim()
          .slice(0, 120);
        const cleanAvatar = sanitizeImageUrl(authorAvatarUrl || notebook?.authorAvatarUrl, 400_000);
        const cleanBio = String(authorBio || notebook?.authorBio || '').slice(0, 400);
        const nextPages = Array.isArray(pages)
          ? pages.slice(0, 200)
          : Array.isArray(existing?.pages)
            ? existing.pages
            : [];
        const nextNotebook = {
          ...notebook,
          ownerId: cleanOwner,
          coverElements: sanitizeCoverElements(notebook?.coverElements),
          isPublic: true,
          likesCount,
          likedBy,
          authorName: cleanAuthorName,
          authorAvatarUrl: cleanAvatar,
          authorBio: cleanBio,
        };

        const { data: savedRow, error } = await sb
          .from('public_notebooks')
          .upsert({
            notebook_id: nbId,
            owner_uid: cleanOwner,
            author_name: cleanAuthorName,
            author_avatar_url: cleanAvatar,
            author_bio: cleanBio,
            notebook: nextNotebook,
            pages: nextPages,
            likes_count: likesCount,
            liked_by: likedBy,
          })
          .select('*')
          .single();

        if (error) {
          res.status(500).json({ error: 'Could not sync public notebook' });
          return;
        }

        await sb.from('public_writers').upsert({
          uid: cleanOwner,
          display_name: cleanAuthorName,
          avatar_url: cleanAvatar,
          bio: cleanBio,
        });

        res.json({
          ok: true,
          record: mapPublicNotebookRowToApi(savedRow as Record<string, unknown>),
          ...(await buildFeedPayload()),
        });
        return;
      }

      // Local fallback when Supabase server env vars aren't configured
      const socialStore = getLocalSocialStore();
      const existing = socialStore.publicNotebooks[nbId];
      if (existing && existing.ownerUid !== cleanOwner) {
        res.status(403).json({ error: 'You do not have permission to modify this public notebook.' });
        return;
      }
      if (!isPublic) {
        if (existing) {
          delete socialStore.publicNotebooks[nbId];
          saveLocalSocialStore(socialStore);
        }
        res.json({ ok: true, record: null, ...(await buildFeedPayload()) });
        return;
      }

      const likedBy = Array.isArray(existing?.likedBy) ? existing.likedBy : [];
      const likesCount = likedBy.length;
      const cleanAuthorName = (authorName || (notebook?.authorName as string) || identity.displayName || 'Study Writer')
        .trim()
        .slice(0, 120);

      const cleanLocalAvatar = sanitizeImageUrl(authorAvatarUrl || notebook?.authorAvatarUrl, 400_000);
      const updatedRecord: StoredPublicNotebookRecord = {
        notebookId: nbId,
        ownerUid: cleanOwner,
        authorName: cleanAuthorName,
        authorAvatarUrl: cleanLocalAvatar || undefined,
        authorBio: (authorBio || (notebook?.authorBio as string | undefined) || '').slice(0, 400),
        notebook: {
          ...notebook,
          ownerId: cleanOwner,
          coverElements: sanitizeCoverElements(notebook?.coverElements),
          isPublic: true,
          likesCount,
          likedBy,
          authorName: cleanAuthorName,
          authorAvatarUrl: cleanLocalAvatar || undefined,
          authorBio: (authorBio || (notebook?.authorBio as string | undefined) || '').slice(0, 400),
        },
        pages: Array.isArray(pages) ? pages.slice(0, 200) : existing?.pages || [],
        likesCount,
        likedBy,
        publishedAt: existing?.publishedAt || Date.now(),
        updatedAt: Date.now(),
      };

      socialStore.publicNotebooks[nbId] = updatedRecord;
      socialStore.writers[cleanOwner] = {
        uid: cleanOwner,
        displayName: cleanAuthorName,
        avatarUrl: updatedRecord.authorAvatarUrl,
        bio: updatedRecord.authorBio,
        updatedAt: Date.now(),
      };
      saveLocalSocialStore(socialStore);
      res.json({ ok: true, record: updatedRecord, ...(await buildFeedPayload()) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not sync public notebook',
      });
    }
  });

  app.post('/api/social/notebooks/:notebookId/like', async (req, res) => {
    const rl = mutationRateLimiter(`social-like:${getClientIp(req)}`);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }
    try {
      const identity = await resolveRequestIdentity(req);
      if (!identity) {
        res.status(401).json({ error: 'Please sign in to like public notebooks.' });
        return;
      }

      const { notebookId } = req.params;
      if (!isValidNotebookId(notebookId)) {
        res.status(400).json({ error: 'Invalid notebook id' });
        return;
      }
      const cleanVoter = identity.uid;
      const sb = getSupabaseAdminClient();

      if (sb) {
        const { data: existing } = await sb
          .from('public_notebooks')
          .select('owner_uid, liked_by, notebook')
          .eq('notebook_id', notebookId)
          .maybeSingle();

        if (!existing) {
          res.status(404).json({ error: 'Public notebook not found' });
          return;
        }

        const uniqueSet = new Set(Array.isArray(existing.liked_by) ? (existing.liked_by as string[]) : []);
        let liked = false;
        if (uniqueSet.has(cleanVoter)) {
          uniqueSet.delete(cleanVoter);
          liked = false;
        } else {
          if (uniqueSet.size >= 500) {
            res.status(400).json({ error: 'Like limit reached for this notebook.' });
            return;
          }
          uniqueSet.add(cleanVoter);
          liked = true;
        }

        const nextLikedBy = Array.from(uniqueSet);
        const nextLikesCount = nextLikedBy.length;
        const nextNotebook = {
          ...((existing.notebook as Record<string, unknown>) || {}),
          likesCount: nextLikesCount,
          likedBy: nextLikedBy,
        };

        await sb
          .from('public_notebooks')
          .update({
            liked_by: nextLikedBy,
            likes_count: nextLikesCount,
            notebook: nextNotebook,
          })
          .eq('notebook_id', notebookId);

        // Mirror likes count on owner's notebook row if it exists
        await sb
          .from('notebooks')
          .update({
            liked_by: nextLikedBy,
            likes_count: nextLikesCount,
          })
          .eq('id', notebookId)
          .eq('owner_id', existing.owner_uid);

        res.json({
          ok: true,
          liked,
          likesCount: nextLikesCount,
          likedBy: nextLikedBy,
          ...(await buildFeedPayload()),
        });
        return;
      }

      // Local fallback
      const socialStore = getLocalSocialStore();
      const record = socialStore.publicNotebooks[notebookId];
      if (!record) {
        res.status(404).json({ error: 'Public notebook not found' });
        return;
      }
      const uniqueSet = new Set(Array.isArray(record.likedBy) ? record.likedBy : []);
      let liked = false;
      if (uniqueSet.has(cleanVoter)) {
        uniqueSet.delete(cleanVoter);
        liked = false;
      } else {
        if (uniqueSet.size >= 500) {
          res.status(400).json({ error: 'Like limit reached for this notebook.' });
          return;
        }
        uniqueSet.add(cleanVoter);
        liked = true;
      }
      const nextLikedBy = Array.from(uniqueSet);
      const nextLikesCount = nextLikedBy.length;
      record.likedBy = nextLikedBy;
      record.likesCount = nextLikesCount;
      record.notebook = { ...record.notebook, likesCount: nextLikesCount, likedBy: nextLikedBy };
      record.updatedAt = Date.now();

      const cloudStore = getLocalCloudStore();
      const ownerData = cloudStore.userData[record.ownerUid];
      if (ownerData && Array.isArray(ownerData.notebooks)) {
        ownerData.notebooks = ownerData.notebooks.map((nb) =>
          nb.id === notebookId ? { ...nb, likesCount: nextLikesCount, likedBy: nextLikedBy } : nb,
        );
        saveLocalCloudStore(cloudStore);
      }

      saveLocalSocialStore(socialStore);
      res.json({
        ok: true,
        liked,
        likesCount: nextLikesCount,
        likedBy: nextLikedBy,
        ...(await buildFeedPayload()),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not update like',
      });
    }
  });

  app.post('/api/social/profile', async (req, res) => {
    const rl = mutationRateLimiter(`social-profile:${getClientIp(req)}`);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }
    try {
      const identity = await resolveRequestIdentity(req);
      if (!identity) {
        res.status(401).json({ error: 'Please sign in to update your public writer profile.' });
        return;
      }

      const { displayName, avatarUrl, bio } = req.body as {
        displayName?: string;
        avatarUrl?: string;
        bio?: string;
      };
      const cleanUid = identity.uid;
      const cleanName = (displayName || identity.displayName || 'Study Writer').trim().slice(0, 120);
      const cleanBio = typeof bio === 'string' ? bio.slice(0, 400) : '';
      const cleanAvatar = sanitizeImageUrl(avatarUrl, 400_000);

      const sb = getSupabaseAdminClient();
      if (sb) {
        await sb.from('public_writers').upsert({
          uid: cleanUid,
          display_name: cleanName,
          avatar_url: cleanAvatar,
          bio: cleanBio,
        });

        const { data: ownedBooks } = await sb
          .from('public_notebooks')
          .select('notebook_id, notebook')
          .eq('owner_uid', cleanUid);

        if (Array.isArray(ownedBooks)) {
          for (const row of ownedBooks) {
            await sb
              .from('public_notebooks')
              .update({
                author_name: cleanName,
                author_avatar_url: cleanAvatar,
                author_bio: cleanBio,
                notebook: {
                  ...((row.notebook as Record<string, unknown>) || {}),
                  authorName: cleanName,
                  authorAvatarUrl: cleanAvatar,
                  authorBio: cleanBio,
                },
              })
              .eq('notebook_id', row.notebook_id);
          }
        }
        res.json({ ok: true, ...(await buildFeedPayload()) });
        return;
      }

      const socialStore = getLocalSocialStore();
      socialStore.writers[cleanUid] = {
        uid: cleanUid,
        displayName: cleanName,
        avatarUrl: cleanAvatar,
        bio: cleanBio,
        updatedAt: Date.now(),
      };
      for (const rec of Object.values(socialStore.publicNotebooks)) {
        if (rec.ownerUid === cleanUid) {
          rec.authorName = cleanName;
          rec.authorAvatarUrl = cleanAvatar;
          rec.authorBio = cleanBio;
          rec.notebook = {
            ...rec.notebook,
            authorName: cleanName,
            authorAvatarUrl: cleanAvatar,
            authorBio: cleanBio,
          };
        }
      }
      saveLocalSocialStore(socialStore);
      res.json({ ok: true, ...(await buildFeedPayload()) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not update social profile',
      });
    }
  });

  // --- Whisper Flow-style Voice Transcription & Dictation Polishing Endpoint ---
  app.post('/api/journal/transcribe', async (req, res) => {
    const rl = aiRateLimiter(`transcribe:${getClientIp(req)}`);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Too many transcription requests. Please wait a moment.' });
      return;
    }
    try {
      const { audioBase64, mimeType, rawTranscript, mode } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        rawTranscript?: string;
        mode?: 'live' | 'final';
      };

      const isLiveChunkMode = mode === 'live';
      const browserDraft = sanitizeServerVoiceTranscript(rawTranscript || '', true);
      const hasBrowserDraft = Boolean(browserDraft);
      const fallbackPolished = sanitizeServerVoiceTranscript(
        polishSpokenTranscriptLocal(browserDraft),
        hasBrowserDraft,
      );
      const hasAudioInput =
        typeof audioBase64 === 'string' && audioBase64.length > 64;
      const apiKey = getGeminiApiKey();

      if (!apiKey) {
        if (fallbackPolished) {
          res.json({
            ok: true,
            text: fallbackPolished,
            source: 'local-polisher',
          });
          return;
        }
        res.status(503).json({
          error:
            'Voice transcription requires GEMINI_API_KEY in Vercel Environment Variables.',
        });
        return;
      }

      const { ai, audioAi } = getGeminiClients(apiKey);
      let audioTranscript = '';
      let lastSttError: unknown = null;
      let sttSaidNoSpeech = false;

      if (hasAudioInput && audioBase64) {
        const cleanBase64 = audioBase64.includes(',')
          ? audioBase64.split(',')[1]
          : audioBase64;
        const normalizedMime = (mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
        const sttPrompt =
          'Transcribe ONLY clear human speech heard in this audio. Never guess, invent, or hallucinate words during silence, breathing, clicks, typing, or background noise. If there is no clear human speech, output the exact token [[NO_SPEECH]] and nothing else. Otherwise output only the exact spoken words with natural punctuation and capitalization, removing only filler hesitations (um, uh) and accidental immediate word repeats.';

        const sttAttempts: Array<{
          label: string;
          run: (signal: AbortSignal) => Promise<string>;
        }> = [
          {
            label: 'gemini-3.5-transcribe',
            run: async (signal) => {
              const interaction = await audioAi.interactions.create(
                {
                  model: 'gemini-3.5-transcribe',
                  input: [
                    {
                      type: 'audio',
                      mime_type: normalizedMime,
                      data: cleanBase64,
                    },
                    {
                      type: 'text',
                      text: sttPrompt,
                    },
                  ],
                  store: false,
                },
                { signal },
              );
              return (interaction.output_text || '').trim();
            },
          },
          {
            label: 'gemini-3.5-flash-lite',
            run: async (signal) => {
              const interaction = await ai.interactions.create(
                {
                  model: 'gemini-3.5-flash-lite',
                  input: [
                    {
                      type: 'audio',
                      mime_type: normalizedMime,
                      data: cleanBase64,
                    },
                    {
                      type: 'text',
                      text: sttPrompt,
                    },
                  ],
                  generation_config: { thinking_level: 'minimal' },
                  store: false,
                },
                { signal },
              );
              return (interaction.output_text || '').trim();
            },
          },
        ];

        for (const attempt of sttAttempts) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), isLiveChunkMode ? 9000 : 16000);
          try {
            const rawStt = await attempt.run(controller.signal);
            if (/\[\[\s*NO[_\s-]*SPEECH\s*\]\]/i.test(rawStt)) {
              sttSaidNoSpeech = true;
              audioTranscript = '';
              lastSttError = null;
              break;
            }
            const cleanStt = sanitizeServerVoiceTranscript(rawStt, hasBrowserDraft);
            if (cleanStt) {
              audioTranscript = cleanStt;
              lastSttError = null;
              break;
            }
            lastSttError = null;
          } catch (err) {
            lastSttError = err;
          } finally {
            clearTimeout(timer);
          }
        }
      }

      const primaryTranscript = audioTranscript || browserDraft;
      if (!primaryTranscript) {
        if (lastSttError && !sttSaidNoSpeech) {
          const formatted = formatServerGeminiError(
            lastSttError,
            'Could not transcribe audio right now. Please try again.',
          );
          res.status(formatted.status).json({ error: formatted.message });
          return;
        }
        res.json({ ok: true, text: '', source: 'empty' });
        return;
      }

      if (isLiveChunkMode || audioTranscript) {
        res.json({
          ok: true,
          text: primaryTranscript,
          source: audioTranscript
            ? isLiveChunkMode
              ? 'gemini-3.5-transcribe-live'
              : 'gemini-3.5-transcribe'
            : 'live-draft',
        });
        return;
      }

      const polishModels: Array<{
        model: 'gemini-3.5-flash-lite' | 'gemini-helium';
        thinkingLevel: 'minimal' | 'low';
        timeoutMs: number;
      }> = [
        {
          model: 'gemini-3.5-flash-lite',
          thinkingLevel: 'minimal',
          timeoutMs: 4200,
        },
        {
          model: 'gemini-helium',
          thinkingLevel: 'low',
          timeoutMs: 6500,
        },
      ];

      for (const candidate of polishModels) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), candidate.timeoutMs);
        try {
          const polishResp = await ai.interactions.create(
            {
              model: candidate.model,
              input: `Format this spoken dictation with accurate punctuation and capitalization. Strictly preserve the speaker's exact words, meaning, and sentence order—do NOT rewrite, paraphrase, embellish, or invent any words. Remove only filler sounds ("um", "uh") and accidental immediate word repeats, and convert spoken punctuation commands ("comma", "period", "question mark", "exclamation point", "new line", "new paragraph"). If the input contains no actual spoken words, output [[NO_SPEECH]]. Return ONLY the cleaned text with no quotes or commentary.\n\nTranscript:\n${primaryTranscript}`,
              generation_config: {
                thinking_level: candidate.thinkingLevel,
              },
              store: false,
            },
            { signal: controller.signal },
          );
          const rawPolished = (polishResp.output_text || '').trim();
          if (/\[\[\s*NO[_\s-]*SPEECH\s*\]\]/i.test(rawPolished)) {
            res.json({ ok: true, text: '', source: 'empty' });
            return;
          }
          const polished = sanitizeServerVoiceTranscript(rawPolished, hasBrowserDraft);
          if (polished) {
            res.json({
              ok: true,
              text: polished,
              source: 'gemini-whisper-flow',
            });
            return;
          }
        } catch {
          // Try next polishing model or local polisher
        } finally {
          clearTimeout(timer);
        }
      }

      const finalFallback = sanitizeServerVoiceTranscript(
        polishSpokenTranscriptLocal(primaryTranscript) || fallbackPolished,
        hasBrowserDraft,
      );
      res.json({
        ok: true,
        text: finalFallback,
        source: finalFallback ? 'local-polisher' : 'empty',
      });
    } catch (err) {
      const raw = (req.body as { rawTranscript?: string })?.rawTranscript || '';
      const safeFallback = sanitizeServerVoiceTranscript(polishSpokenTranscriptLocal(raw), Boolean(raw.trim()));
      if (safeFallback) {
        res.json({
          ok: true,
          text: safeFallback,
          source: 'local-polisher',
        });
        return;
      }
      const formatted = formatServerGeminiError(
        err,
        'Voice transcription failed. Please try again.',
      );
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // --- Email Sign-Up (optional custom SMTP 6-digit code) & Sign-In ---
  app.post('/api/auth/email/send-code', async (req, res) => {
    const rl = authRateLimiter(`auth:${getClientIp(req)}`);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Too many authentication attempts. Please wait a few minutes.' });
      return;
    }
    try {
      const { email, password, displayName } = req.body as {
        email?: string;
        password?: string;
        displayName?: string;
      };
      const cleanEmail = (email || '').trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (!password || password.length < 6) {
        res.status(400).json({ error: 'Password must be at least 6 characters.' });
        return;
      }

      const existing = await fetchEmailAccount(cleanEmail);
      if (existing && existing.verified) {
        res.status(400).json({
          error: 'An account with this email already exists. Please sign in instead.',
        });
        return;
      }
      if (existing?.lastCodeSentAt && Date.now() - existing.lastCodeSentAt < 25_000) {
        res.status(429).json({
          error: 'Please wait a few seconds before requesting another verification code.',
        });
        return;
      }

      const code = generateSixDigitCode();
      const cleanName = (displayName || cleanEmail.split('@')[0] || 'Writer').trim().slice(0, 80);
      const uid = existing?.uid || makeUidFromEmail(cleanEmail);
      await saveEmailAccount({
        uid,
        email: cleanEmail,
        displayName: cleanName,
        passwordHash: hashPasswordScrypt(password),
        verified: false,
        verificationCode: code,
        verificationExpiresAt: Date.now() + 15 * 60_000,
        verificationAttempts: 0,
        lastCodeSentAt: Date.now(),
        createdAt: existing?.createdAt || Date.now(),
      });

      const smtpDelivered = await sendVerificationCodeEmail(cleanEmail, cleanName, code);
      res.json({ ok: true, email: cleanEmail, smtpDelivered });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not send verification email.',
      });
    }
  });

  app.post('/api/auth/email/verify-code', async (req, res) => {
    const rl = authRateLimiter(`auth:${getClientIp(req)}`);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Too many verification attempts. Please wait a few minutes.' });
      return;
    }
    try {
      const { email, code } = req.body as { email?: string; code?: string };
      const cleanEmail = (email || '').trim().toLowerCase();
      const cleanCode = (code || '').trim();
      const record = await fetchEmailAccount(cleanEmail);

      if (!record || !record.verificationCode) {
        res.status(404).json({ error: 'No pending sign-up found for this email.' });
        return;
      }
      if (record.verificationExpiresAt && Date.now() > record.verificationExpiresAt) {
        delete record.verificationCode;
        delete record.verificationExpiresAt;
        await saveEmailAccount(record);
        res.status(400).json({ error: 'Verification code has expired. Request a new code.' });
        return;
      }
      if ((record.verificationAttempts || 0) >= 5) {
        delete record.verificationCode;
        delete record.verificationExpiresAt;
        await saveEmailAccount(record);
        res.status(429).json({ error: 'Too many invalid attempts. Please request a new verification code.' });
        return;
      }

      const providedBuf = Buffer.from(cleanCode, 'utf-8');
      const expectedBuf = Buffer.from(record.verificationCode, 'utf-8');
      const isCodeMatch =
        providedBuf.length === expectedBuf.length &&
        crypto.timingSafeEqual(providedBuf, expectedBuf);

      if (!isCodeMatch) {
        record.verificationAttempts = (record.verificationAttempts || 0) + 1;
        await saveEmailAccount(record);
        res.status(400).json({ error: 'Invalid 6-digit verification code.' });
        return;
      }

      record.verified = true;
      delete record.verificationCode;
      delete record.verificationExpiresAt;
      delete record.verificationAttempts;
      await saveEmailAccount(record);

      const sessionToken = createSignedSessionToken(
        { uid: record.uid, email: record.email, provider: 'email' },
        SESSION_SECRET,
      );
      res.setHeader('Set-Cookie', buildSessionCookieHeader(sessionToken, isSecureRequest(req)));

      res.json({
        ok: true,
        user: {
          uid: record.uid,
          email: record.email,
          displayName: record.displayName,
          emailVerified: true,
        },
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Verification failed.',
      });
    }
  });

  app.post('/api/auth/email/signin', async (req, res) => {
    const rl = authRateLimiter(`auth:${getClientIp(req)}`);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes.' });
      return;
    }
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      const cleanEmail = (email || '').trim().toLowerCase();
      const record = await fetchEmailAccount(cleanEmail);

      if (!record || !record.verified) {
        res.status(401).json({
          error: 'No verified account found for this email. Please sign up first.',
        });
        return;
      }
      const check = verifyPasswordHash(password || '', record.passwordHash);
      if (!check.valid) {
        res.status(401).json({ error: 'Incorrect password. Please try again.' });
        return;
      }
      if (check.needsRehash && password) {
        record.passwordHash = hashPasswordScrypt(password);
        await saveEmailAccount(record);
      }

      const sessionToken = createSignedSessionToken(
        { uid: record.uid, email: record.email, provider: 'email' },
        SESSION_SECRET,
      );
      res.setHeader('Set-Cookie', buildSessionCookieHeader(sessionToken, isSecureRequest(req)));

      res.json({
        ok: true,
        user: {
          uid: record.uid,
          email: record.email,
          displayName: record.displayName,
          emailVerified: true,
        },
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Sign-in failed.',
      });
    }
  });

  app.post('/api/auth/email/mark-verified', async (req, res) => {
    try {
      const authHeader = req.headers.authorization || '';
      const accessToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const sbCfg = getServerSupabaseConfig();
      const verifyKey = sbCfg.anonKey || sbCfg.serviceRoleKey;
      const verified =
        accessToken && sbCfg.url && verifyKey
          ? await verifySupabaseAccessToken(accessToken, sbCfg.url, verifyKey)
          : null;
      if (!verified || !verified.emailVerified || !verified.email) {
        res.status(401).json({ error: 'Verified Supabase authentication token required.' });
        return;
      }

      const cleanEmail = verified.email.trim().toLowerCase();
      const { displayName } = req.body as { displayName?: string };
      const cleanDisplayName = (
        displayName ||
        verified.displayName ||
        cleanEmail.split('@')[0] ||
        'Writer'
      )
        .trim()
        .slice(0, 80);

      const existing = await fetchEmailAccount(cleanEmail);
      await saveEmailAccount({
        uid: verified.uid,
        email: cleanEmail,
        displayName: cleanDisplayName,
        passwordHash: existing?.passwordHash || '',
        verified: true,
        createdAt: existing?.createdAt || Date.now(),
      });

      const sessionToken = createSignedSessionToken(
        { uid: verified.uid, email: cleanEmail, provider: 'email' },
        SESSION_SECRET,
      );
      res.setHeader('Set-Cookie', buildSessionCookieHeader(sessionToken, isSecureRequest(req)));
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Could not update verification status.' });
    }
  });

  app.post('/api/auth/signout', (req, res) => {
    res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
    res.json({ ok: true });
  });

  app.get('/api/auth/session', async (req, res) => {
    const identity = await resolveRequestIdentity(req);
    if (!identity) {
      res.json({ ok: true, user: null });
      return;
    }
    res.json({ ok: true, user: identity });
  });

  // --- Cloud Account Sync Store (Authenticated Owner Only, backed by Supabase Postgres) ---
  app.get('/api/cloud-sync/:uid', async (req, res) => {
    const { uid } = req.params;
    if (!uid) {
      res.status(400).json({ error: 'Missing uid' });
      return;
    }
    const identity = await resolveRequestIdentity(req);
    if (!identity) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (identity.uid !== uid) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const sb = getSupabaseAdminClient();
    if (sb) {
      const [profileRes, nbRes, pagesRes, loansRes] = await Promise.all([
        sb.from('profiles').select('*').eq('uid', uid).maybeSingle(),
        sb.from('notebooks').select('*').eq('owner_id', uid),
        sb.from('notebook_pages').select('*').eq('owner_id', uid).order('page_number', { ascending: true }),
        sb.from('notebook_loans').select('loan').eq('owner_uid', uid),
      ]);

      const pagesByNotebook: Record<string, Array<Record<string, unknown>>> = {};
      if (Array.isArray(pagesRes.data)) {
        for (const pRow of pagesRes.data) {
          const mapped = mapPageRowToApi(pRow as Record<string, unknown>);
          const nbId = String(mapped.notebookId || '');
          if (!pagesByNotebook[nbId]) pagesByNotebook[nbId] = [];
          pagesByNotebook[nbId].push(mapped);
        }
      }

      const data = {
        uid,
        profile: profileRes.data
          ? mapProfileRowToApi(profileRes.data as Record<string, unknown>, uid)
          : undefined,
        notebooks: Array.isArray(nbRes.data)
          ? nbRes.data.map((n) => mapNotebookRowToApi(n as Record<string, unknown>))
          : [],
        pagesByNotebook,
        loans: Array.isArray(loansRes.data)
          ? loansRes.data.map((r) => r.loan).filter(Boolean)
          : [],
        updatedAt: Date.now(),
      };
      res.json({ ok: true, data });
      return;
    }

    const data = getLocalCloudStore().userData[uid] || null;
    res.json({ ok: true, data });
  });

  app.post('/api/cloud-sync/:uid', async (req, res) => {
    const rl = mutationRateLimiter(`cloud-sync:${getClientIp(req)}`);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Too many sync requests. Please wait a moment.' });
      return;
    }
    try {
      const { uid } = req.params;
      if (!uid || uid.length > 128) {
        res.status(400).json({ error: 'Missing uid' });
        return;
      }
      const identity = await resolveRequestIdentity(req);
      if (!identity) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }
      if (identity.uid !== uid) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }

      const {
        profile,
        notebooks,
        pagesByNotebook,
        loans,
        upsertNotebook,
        deleteNotebookId,
        upsertPage,
        deletePage,
      } = req.body as {
        profile?: Record<string, unknown>;
        notebooks?: Array<Record<string, unknown>>;
        pagesByNotebook?: Record<string, Array<Record<string, unknown>>>;
        loans?: Array<Record<string, unknown>>;
        upsertNotebook?: Record<string, unknown>;
        deleteNotebookId?: string;
        upsertPage?: { notebookId: string; page: Record<string, unknown> };
        deletePage?: { notebookId: string; pageId: string };
      };

      const sb = getSupabaseAdminClient();
      if (sb) {
        const failIfError = (err: { message?: string } | null, label: string) => {
          if (err) {
            throw new Error(`Sync failed (${label})`);
          }
        };

        if (profile) {
          const { error } = await sb.from('profiles').upsert(mapProfileApiToRow(profile, uid));
          failIfError(error, 'profile');
        }
        if (Array.isArray(notebooks)) {
          for (const nb of notebooks.slice(0, 200)) {
            if (typeof nb.id === 'string' && !nb.id.startsWith('sample-')) {
              const { error } = await sb.from('notebooks').upsert(mapNotebookApiToRow(nb, uid));
              failIfError(error, 'notebook');
            }
          }
        }
        if (pagesByNotebook && typeof pagesByNotebook === 'object') {
          for (const [nbId, list] of Object.entries(pagesByNotebook)) {
            if (nbId.startsWith('sample-') || !Array.isArray(list)) continue;
            for (const pg of list.slice(0, 500)) {
              if (typeof pg.id === 'string') {
                const { error } = await sb
                  .from('notebook_pages')
                  .upsert(mapPageApiToRow(pg, nbId, uid));
                failIfError(error, 'page');
              }
            }
          }
        }
        if (upsertNotebook && typeof upsertNotebook.id === 'string' && !upsertNotebook.id.startsWith('sample-')) {
          const { error } = await sb.from('notebooks').upsert(mapNotebookApiToRow(upsertNotebook, uid));
          failIfError(error, 'upsertNotebook');
        }
        if (deleteNotebookId && typeof deleteNotebookId === 'string') {
          const { error: e1 } = await sb.from('notebook_pages').delete().eq('notebook_id', deleteNotebookId).eq('owner_id', uid);
          failIfError(e1, 'deletePages');
          const { error: e2 } = await sb.from('notebooks').delete().eq('id', deleteNotebookId).eq('owner_id', uid);
          failIfError(e2, 'deleteNotebook');
          await sb.from('public_notebooks').delete().eq('notebook_id', deleteNotebookId).eq('owner_uid', uid);
        }
        if (
          upsertPage &&
          upsertPage.notebookId &&
          !upsertPage.notebookId.startsWith('sample-') &&
          upsertPage.page &&
          typeof upsertPage.page.id === 'string'
        ) {
          const { error } = await sb
            .from('notebook_pages')
            .upsert(mapPageApiToRow(upsertPage.page, upsertPage.notebookId, uid));
          failIfError(error, 'upsertPage');
        }
        if (deletePage && deletePage.notebookId && deletePage.pageId) {
          const { error: delErr } = await sb
            .from('notebook_pages')
            .delete()
            .eq('notebook_id', deletePage.notebookId)
            .eq('id', deletePage.pageId)
            .eq('owner_id', uid);
          failIfError(delErr, 'deletePage');
          const { data: remaining } = await sb
            .from('notebook_pages')
            .select('id, page_number')
            .eq('notebook_id', deletePage.notebookId)
            .eq('owner_id', uid)
            .order('page_number', { ascending: true });
          if (Array.isArray(remaining)) {
            for (let idx = 0; idx < remaining.length; idx += 1) {
              if (remaining[idx].page_number !== idx + 1) {
                await sb
                  .from('notebook_pages')
                  .update({ page_number: idx + 1 })
                  .eq('notebook_id', deletePage.notebookId)
                  .eq('id', remaining[idx].id)
                  .eq('owner_id', uid);
              }
            }
          }
        }
        res.json({ ok: true, updatedAt: Date.now() });
        return;
      }

      // Local fallback
      const cloudStore = getLocalCloudStore();
      const existing: CloudUserDataRecord = cloudStore.userData[uid] || {
        uid,
        updatedAt: Date.now(),
      };
      let nextNotebooks = notebooks !== undefined ? notebooks : existing.notebooks || [];
      const nextPagesByNotebook: Record<string, Array<Record<string, unknown>>> =
        pagesByNotebook !== undefined
          ? { ...pagesByNotebook }
          : { ...(existing.pagesByNotebook || {}) };

      if (upsertNotebook && typeof upsertNotebook.id === 'string') {
        const idx = nextNotebooks.findIndex((n) => n.id === upsertNotebook.id);
        nextNotebooks =
          idx >= 0
            ? nextNotebooks.map((n) => (n.id === upsertNotebook.id ? { ...upsertNotebook, ownerId: uid } : n))
            : [...nextNotebooks, { ...upsertNotebook, ownerId: uid }];
      }
      if (deleteNotebookId && typeof deleteNotebookId === 'string') {
        nextNotebooks = nextNotebooks.filter((n) => n.id !== deleteNotebookId);
        delete nextPagesByNotebook[deleteNotebookId];
      }
      if (upsertPage && upsertPage.notebookId && upsertPage.page && typeof upsertPage.page.id === 'string') {
        const list = nextPagesByNotebook[upsertPage.notebookId] || [];
        const pIdx = list.findIndex((p) => p.id === upsertPage.page.id);
        nextPagesByNotebook[upsertPage.notebookId] =
          pIdx >= 0
            ? list.map((p) => (p.id === upsertPage.page.id ? { ...upsertPage.page, ownerId: uid } : p))
            : [...list, { ...upsertPage.page, ownerId: uid }];
      }
      if (deletePage && deletePage.notebookId && deletePage.pageId) {
        const list = nextPagesByNotebook[deletePage.notebookId] || [];
        nextPagesByNotebook[deletePage.notebookId] = list
          .filter((p) => p.id !== deletePage.pageId)
          .map((p, idx) => ({ ...p, pageNumber: idx + 1 }));
      }

      cloudStore.userData[uid] = {
        uid,
        profile: profile !== undefined ? profile : existing.profile,
        notebooks: nextNotebooks,
        pagesByNotebook: nextPagesByNotebook,
        loans: loans !== undefined ? loans : existing.loans,
        updatedAt: Date.now(),
      };
      saveLocalCloudStore(cloudStore);
      res.json({ ok: true, updatedAt: cloudStore.userData[uid].updatedAt });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not sync account data',
      });
    }
  });

  // --- Shared Notebook Loans Endpoints ---
  app.post('/api/loans', async (req, res) => {
    try {
      const identity = await resolveRequestIdentity(req);
      if (!identity) {
        res.status(401).json({ error: 'Please sign in to lend or share a notebook.' });
        return;
      }

      const { loan, notebook, pages } = req.body as {
        loan?: StoredSharedLoanRecord['loan'];
        notebook?: Record<string, unknown>;
        pages?: Array<Record<string, unknown>>;
      };

      if (
        !loan ||
        !isValidLoanId(loan.id) ||
        !Number.isFinite(loan.expiresAt) ||
        !notebook ||
        !Array.isArray(pages)
      ) {
        res.status(400).json({ error: 'Invalid loan payload' });
        return;
      }

      const maxExpiresAt = Date.now() + 366 * 24 * 60 * 60 * 1000;
      const clampedExpiresAt = Math.min(Math.floor(loan.expiresAt), maxExpiresAt);
      const safeLoanNotebook = {
        ...notebook,
        coverElements: sanitizeCoverElements(notebook.coverElements),
        authorAvatarUrl: sanitizeImageUrl(notebook.authorAvatarUrl, 400_000) || undefined,
      };
      const safeLoan = { ...loan, revoked: Boolean(loan.revoked), expiresAt: clampedExpiresAt };

      const sb = getSupabaseAdminClient();
      if (sb) {
        const { data: existing } = await sb
          .from('notebook_loans')
          .select('owner_uid')
          .eq('id', loan.id)
          .maybeSingle();

        if (existing && existing.owner_uid && existing.owner_uid !== identity.uid) {
          res.status(403).json({ error: 'Cannot overwrite another user’s shared loan.' });
          return;
        }

        const { error } = await sb.from('notebook_loans').upsert({
          id: loan.id,
          owner_uid: identity.uid,
          notebook_id: String(loan.notebookId || notebook.id || '').slice(0, 128),
          loan: safeLoan,
          notebook: safeLoanNotebook,
          pages: pages.slice(0, 200),
          revoked: Boolean(loan.revoked),
          expires_at: clampedExpiresAt,
        });
        if (error) {
          res.status(500).json({ error: 'Could not save loan' });
          return;
        }
        res.json({ ok: true, loanId: loan.id });
        return;
      }

      const loansStore = getLocalLoansStore();
      const existing = loansStore[loan.id];
      if (existing && existing.ownerUid && existing.ownerUid !== identity.uid) {
        res.status(403).json({ error: 'Cannot overwrite another user’s shared loan.' });
        return;
      }
      loansStore[loan.id] = {
        ownerUid: identity.uid,
        loan: safeLoan,
        notebook: safeLoanNotebook,
        pages: pages.slice(0, 200),
        updatedAt: Date.now(),
      };
      saveLocalLoansStore(loansStore);
      res.json({ ok: true, loanId: loan.id });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Could not save loan' });
    }
  });

  app.get('/api/loans/:loanId', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');

    const { loanId } = req.params;
    if (!isValidLoanId(loanId)) {
      res.status(404).json({ error: 'Shared notebook pass not found' });
      return;
    }

    let record: StoredSharedLoanRecord | null = null;
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data } = await sb
        .from('notebook_loans')
        .select('*')
        .eq('id', loanId)
        .maybeSingle();
      if (data) {
        record = {
          ownerUid: data.owner_uid,
          loan: {
            ...(data.loan as StoredSharedLoanRecord['loan']),
            revoked: Boolean(data.revoked),
            expiresAt: Number(data.expires_at),
          },
          notebook: (data.notebook as Record<string, unknown>) || {},
          pages: Array.isArray(data.pages) ? (data.pages as Array<Record<string, unknown>>) : [],
          updatedAt: data.updated_at ? Date.parse(String(data.updated_at)) || Date.now() : Date.now(),
        };
      }
    } else {
      record = getLocalLoansStore()[loanId] || null;
    }

    if (!record) {
      res.status(404).json({ error: 'Shared notebook pass not found' });
      return;
    }

    const isExpired = !Number.isFinite(record.loan.expiresAt) || Date.now() > record.loan.expiresAt;
    const isRevoked = Boolean(record.loan.revoked);

    if (isRevoked || isExpired) {
      res.status(410).json({
        error: isRevoked ? 'This notebook loan has been revoked.' : 'This notebook loan has expired.',
        expired: isExpired,
        revoked: isRevoked,
        loan: {
          id: record.loan.id,
          notebookId: record.loan.notebookId,
          notebookTitle: record.loan.notebookTitle,
          recipientName: record.loan.recipientName,
          allowExportPdf: false,
          createdAt: record.loan.createdAt,
          expiresAt: record.loan.expiresAt,
          revoked: isRevoked,
        },
      });
      return;
    }

    res.json(
      sanitizeSharedLoanDeliveryPayload({
        loan: record.loan as unknown as Record<string, unknown>,
        notebook: record.notebook,
        pages: record.pages,
        updatedAt: record.updatedAt,
      }),
    );
  });

  app.post('/api/loans/:loanId/revoke', async (req, res) => {
    const identity = await resolveRequestIdentity(req);
    if (!identity) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const { loanId } = req.params;
    if (!isValidLoanId(loanId)) {
      res.status(400).json({ error: 'Invalid loan id' });
      return;
    }
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data: existing } = await sb
        .from('notebook_loans')
        .select('owner_uid, loan')
        .eq('id', loanId)
        .maybeSingle();
      if (!existing) {
        res.json({ ok: true });
        return;
      }
      if (existing.owner_uid && existing.owner_uid !== identity.uid) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      await sb
        .from('notebook_loans')
        .update({
          revoked: true,
          loan: { ...((existing.loan as Record<string, unknown>) || {}), revoked: true },
        })
        .eq('id', loanId);
      res.json({ ok: true });
      return;
    }

    const loansStore = getLocalLoansStore();
    const record = loansStore[loanId];
    if (!record) {
      res.json({ ok: true });
      return;
    }
    if (record.ownerUid && record.ownerUid !== identity.uid) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    record.loan.revoked = true;
    record.updatedAt = Date.now();
    saveLocalLoansStore(loansStore);
    res.json({ ok: true });
  });

  app.delete('/api/loans/:loanId', async (req, res) => {
    const identity = await resolveRequestIdentity(req);
    if (!identity) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const { loanId } = req.params;
    if (!isValidLoanId(loanId)) {
      res.status(400).json({ error: 'Invalid loan id' });
      return;
    }
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data: existing } = await sb
        .from('notebook_loans')
        .select('owner_uid')
        .eq('id', loanId)
        .maybeSingle();
      if (existing && existing.owner_uid && existing.owner_uid !== identity.uid) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      await sb.from('notebook_loans').delete().eq('id', loanId);
      res.json({ ok: true });
      return;
    }

    const loansStore = getLocalLoansStore();
    const record = loansStore[loanId];
    if (record) {
      if (record.ownerUid && record.ownerUid !== identity.uid) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      delete loansStore[loanId];
      saveLocalLoansStore(loansStore);
    }
    res.json({ ok: true });
  });

  // --- SSRF-safe Same-Origin Image Proxy for PDF Canvas Embedding ---
  const validateSafeProxyTarget = async (
    rawUrl: string,
  ): Promise<{ ok: true; url: URL } | { ok: false; status: number; error: string }> => {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      return { ok: false, status: 400, error: 'Invalid image URL.' };
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      return { ok: false, status: 400, error: 'Only http and https URLs are supported.' };
    }
    if (parsedUrl.username || parsedUrl.password) {
      return { ok: false, status: 403, error: 'Credentials in image URL are not permitted.' };
    }
    const hostname = parsedUrl.hostname.toLowerCase();
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname === 'metadata.google.internal'
    ) {
      return { ok: false, status: 403, error: 'Blocked local host.' };
    }
    try {
      if (net.isIP(hostname)) {
        if (isPrivateOrBlockedIp(hostname)) {
          return { ok: false, status: 403, error: 'Blocked private IP address.' };
        }
      } else {
        const resolved = await dns.lookup(hostname, { all: true });
        if (!resolved.length || resolved.some((entry) => isPrivateOrBlockedIp(entry.address))) {
          return { ok: false, status: 403, error: 'Blocked host resolution.' };
        }
      }
    } catch {
      return { ok: false, status: 400, error: 'Unable to resolve image host.' };
    }
    return { ok: true, url: parsedUrl };
  };

  app.get('/api/media/proxy', async (req, res) => {
    const rl = proxyRateLimiter(`proxy:${getClientIp(req)}`);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Too many image proxy requests. Please wait a moment.' });
      return;
    }

    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 2048) {
      res.status(400).json({ error: 'Missing or invalid url parameter.' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    try {
      let currentUrlStr = rawUrl;
      let upstream: Response | null = null;

      for (let hop = 0; hop <= 3; hop += 1) {
        const check = await validateSafeProxyTarget(currentUrlStr);
        if (!check.ok) {
          res.status(check.status).json({ error: check.error });
          return;
        }
        const attempt = await fetch(check.url.toString(), {
          signal: controller.signal,
          redirect: 'manual',
          headers: {
            Accept: 'image/png,image/jpeg,image/webp,image/gif,image/avif;q=0.9,*/*;q=0.1',
            'User-Agent': 'Daybook-Media-Proxy/1.0',
          },
        });
        if (attempt.status >= 300 && attempt.status < 400) {
          const location = attempt.headers.get('location');
          if (!location || hop === 3) {
            res.status(400).json({ error: 'Too many redirects or missing redirect target.' });
            return;
          }
          currentUrlStr = new URL(location, check.url).toString();
          continue;
        }
        upstream = attempt;
        break;
      }

      if (!upstream) {
        res.status(502).json({ error: 'Unable to fetch remote image.' });
        return;
      }
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: `Upstream image returned ${upstream.status}.` });
        return;
      }
      const contentType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED_PROXY_IMAGE_MIMES.has(contentType)) {
        res.status(415).json({ error: 'Only raster image formats (PNG, JPEG, WebP, GIF, AVIF) are supported.' });
        return;
      }
      const contentLengthHeader = Number(upstream.headers.get('content-length') || 0);
      if (contentLengthHeader > 8 * 1024 * 1024) {
        res.status(413).json({ error: 'Image exceeds 8MB proxy limit.' });
        return;
      }
      const buffer = Buffer.from(await upstream.arrayBuffer());
      if (buffer.byteLength > 8 * 1024 * 1024) {
        res.status(413).json({ error: 'Image exceeds 8MB proxy limit.' });
        return;
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.send(buffer);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch remote image.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  // --- Server-side Gemini endpoint for Notebook / Page Reflections & Summaries ---
  app.post('/api/journal/summarize', async (req, res) => {
    const rl = aiRateLimiter(`summarize:${getClientIp(req)}`);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Too many summary requests. Please wait a moment.' });
      return;
    }
    const wantsStream =
      req.body?.stream !== false ||
      Boolean(req.headers.accept && req.headers.accept.includes('text/event-stream'));

    const formatGeminiError = (err: unknown) =>
      formatServerGeminiError(err, 'Unable to generate notebook summary right now.');

    try {
      const { notebookTitle, scope, format, pages, includeHandwriting } = req.body as {
        notebookTitle?: string;
        scope?: 'page' | 'selected' | 'notebook';
        format?: 'points' | 'paragraph' | 'actions';
        stream?: boolean;
        pages?: Array<{
          pageNumber: number;
          entryDate?: string;
          title?: string;
          textContent: string;
          strokeCount?: number;
          handwritingPreviewDataUrl?: string;
        }>;
        includeHandwriting?: boolean;
      };
      const requestedFormat: 'points' | 'paragraph' | 'actions' =
        format === 'paragraph' || format === 'actions' ? format : 'points';

      if (!pages || !Array.isArray(pages) || pages.length === 0) {
        res.status(400).json({ error: 'Please select at least one page with content to summarize.' });
        return;
      }

      const apiKey = getGeminiApiKey();
      if (!apiKey) {
        const msg =
          'Gemini API key is not configured. Please add GEMINI_API_KEY to your Vercel Environment Variables to summarize entries.';
        if (wantsStream) {
          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('Connection', 'keep-alive');
          res.flushHeaders?.();
          res.write(`data: ${JSON.stringify({ type: 'error', error: msg })}\n\n`);
          res.end();
          return;
        }
        res.status(503).json({ error: msg });
        return;
      }

      const boundedPages = pages.slice(0, 120);
      const combinedText = boundedPages
        .map((p) => {
          const header = `Page ${p.pageNumber}${p.entryDate ? ` (${p.entryDate})` : ''}${p.title ? ` — "${String(p.title).slice(0, 200)}"` : ''}`;
          const strokesNote =
            includeHandwriting && p.strokeCount && p.strokeCount > 0
              ? ` [${p.strokeCount} drawn strokes]`
              : '';
          const cleanBody = typeof p.textContent === 'string' ? p.textContent.slice(0, 12000) : '';
          return `${header}${strokesNote}:\n${cleanBody || '(Blank or visual-only page)'}`;
        })
        .join('\n\n---\n\n');

      const { ai } = getGeminiClients(apiKey);
      const inputBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
      > = [];

      if (includeHandwriting) {
        const sketchedPages = pages
          .filter((p) => p.handwritingPreviewDataUrl?.startsWith('data:image/'))
          .slice(0, 3);
        for (const pageWithCanvas of sketchedPages) {
          if (pageWithCanvas.handwritingPreviewDataUrl) {
            const [meta, base64Data] = pageWithCanvas.handwritingPreviewDataUrl.split(',');
            const mimeMatch = meta.match(/data:(image\/[a-zA-Z0-9+.-]+);base64/);
            if (base64Data && mimeMatch) {
              inputBlocks.push({
                type: 'image',
                mime_type: mimeMatch[1],
                data: base64Data,
              });
            }
          }
        }
      }

      const formatInstructions: Record<'points' | 'paragraph' | 'actions', string> = {
        points:
          'Output 3 to 6 concise, factual bullet points starting each line with "- ". Do NOT include an intro heading. After the bullet points, add:\nThemes: topic1, topic2, topic3\nand up to 4 single-line notes formatted exactly as:\nPage <number>: <1-sentence factual highlight>',
        paragraph:
          'Output ONE cohesive, direct 2-4 sentence summary paragraph first (plain prose, no bullet points, no markdown headings). After a blank line, add:\nThemes: topic1, topic2, topic3\nand up to 4 single-line notes formatted exactly as:\nPage <number>: <1-sentence factual highlight>',
        actions:
          'Output 2 to 6 concrete action items, unchecked tasks, or next steps extracted from these pages, starting each line with "- [ ] ". Do NOT include an intro heading. After the items, add:\nThemes: topic1, topic2, topic3\nand up to 4 single-line notes formatted exactly as:\nPage <number>: <1-sentence factual highlight>',
      };

      const summaryPrompt = `Give a clear, objective, factual summary of these ${scope || 'notebook'} pages from "${notebookTitle || 'Daybook'}". State the concrete facts, events, tasks, ideas, subjects, and details actually written or drawn in the pages—do NOT use poetic or vague filler phrasing.\n\nFormat instructions:\n${formatInstructions[requestedFormat]}\n\nPages:\n${combinedText}`;

      inputBlocks.push({ type: 'text', text: summaryPrompt });

      const modelCandidates: Array<{
        model: 'gemini-helium' | 'gemini-3.5-flash-lite' | 'gemini-4-hydrogen';
        thinkingLevel: 'minimal' | 'low';
        firstChunkTimeoutMs: number;
      }> = [
        { model: 'gemini-helium', thinkingLevel: 'minimal', firstChunkTimeoutMs: 10000 },
        { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal', firstChunkTimeoutMs: 10000 },
        { model: 'gemini-4-hydrogen', thinkingLevel: 'low', firstChunkTimeoutMs: 14000 },
      ];

      if (wantsStream) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();
        res.write(': stream-open\n\n');

        let clientClosed = false;
        let activeAttemptController: AbortController | null = null;
        res.on('close', () => {
          if (!res.writableEnded) {
            clientClosed = true;
            activeAttemptController?.abort(new Error('Client disconnected'));
          }
        });

        try {
          let emittedAnyChunk = false;
          let lastError: unknown = null;

          for (let i = 0; i < modelCandidates.length; i += 1) {
            if (clientClosed) break;
            const candidate = modelCandidates[i];
            const attemptController = new AbortController();
            activeAttemptController = attemptController;
            let timedOutWaitingForChunk = false;
            const firstChunkTimer = setTimeout(() => {
              if (!emittedAnyChunk) {
                timedOutWaitingForChunk = true;
                attemptController.abort(new Error('Gemini model response timed out'));
              }
            }, candidate.firstChunkTimeoutMs);
            const totalAttemptTimer = setTimeout(() => {
              timedOutWaitingForChunk = true;
              attemptController.abort(new Error('Gemini streaming response timed out'));
            }, 30000);

            try {
              const streamResponse = await ai.interactions.create(
                {
                  model: candidate.model,
                  input: inputBlocks,
                  system_instruction:
                    'You are an accurate, fast, factual notebook summarizer. Follow the requested output structure immediately from the first token with zero preamble.',
                  generation_config: {
                    thinking_level: candidate.thinkingLevel,
                  },
                  stream: true,
                  store: false,
                },
                { signal: attemptController.signal },
              );

              for await (const event of streamResponse) {
                if (clientClosed) break;
                if (
                  event.event_type === 'step.delta' &&
                  event.delta.type === 'text' &&
                  event.delta.text
                ) {
                  if (!emittedAnyChunk) clearTimeout(firstChunkTimer);
                  emittedAnyChunk = true;
                  res.write(`data: ${JSON.stringify({ type: 'chunk', text: event.delta.text })}\n\n`);
                }
              }
              lastError = null;
              break;
            } catch (candidateErr) {
              lastError = candidateErr;
              const formatted = formatGeminiError(candidateErr);
              const hasNext = i + 1 < modelCandidates.length;
              const isModelUnavailable =
                formatted.status === 404 ||
                formatted.isTransient ||
                timedOutWaitingForChunk;
              const canRetry = !emittedAnyChunk && !clientClosed && hasNext && isModelUnavailable;
              if (canRetry) {
                await new Promise((r) => setTimeout(r, 200));
                continue;
              }
              if (timedOutWaitingForChunk && !clientClosed) {
                throw new Error('Gemini summary timed out while waiting for a response. Please try again.');
              }
              throw candidateErr;
            } finally {
              clearTimeout(firstChunkTimer);
              clearTimeout(totalAttemptTimer);
              if (activeAttemptController === attemptController) {
                activeAttemptController = null;
              }
            }
          }

          if (lastError && !emittedAnyChunk) throw lastError;
          if (!clientClosed) {
            res.write(`data: ${JSON.stringify({ type: 'done', format: requestedFormat })}\n\n`);
            res.end();
          }
        } catch (streamErr) {
          if (!clientClosed) {
            const { message } = formatGeminiError(streamErr);
            const cleanMessage = /aborted/i.test(message)
              ? 'Gemini summary request timed out. Please try again.'
              : message;
            res.write(`data: ${JSON.stringify({ type: 'error', error: cleanMessage })}\n\n`);
            res.end();
          }
        }
        return;
      }

      let rawText = '{}';
      for (let i = 0; i < modelCandidates.length; i += 1) {
        const candidate = modelCandidates[i];
        const controller = new AbortController();
        let timedOut = false;
        const timeoutHandle = setTimeout(() => {
          timedOut = true;
          controller.abort(new Error('Gemini summary request timed out'));
        }, 16000);
        try {
          const interaction = await ai.interactions.create(
            {
              model: candidate.model,
              input: inputBlocks,
              system_instruction:
                'You are an accurate, factual notebook summarizer. Extract concrete events, decisions, tasks, facts, and topics directly from the provided pages.',
              generation_config: {
                thinking_level: candidate.thinkingLevel,
              },
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: {
                  type: 'object',
                  required: ['overview', 'points', 'actionItems', 'themes', 'highlights'],
                  properties: {
                    overview: { type: 'string' },
                    points: { type: 'array', items: { type: 'string' } },
                    actionItems: { type: 'array', items: { type: 'string' } },
                    themes: { type: 'array', items: { type: 'string' } },
                    highlights: {
                      type: 'array',
                      items: {
                        type: 'object',
                        required: ['pageNumber', 'note'],
                        properties: {
                          pageNumber: { type: 'integer' },
                          note: { type: 'string' },
                        },
                      },
                    },
                  },
                },
              },
              store: false,
            },
            { signal: controller.signal },
          );
          rawText = (interaction.output_text ?? '{}')
            .trim()
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();
          break;
        } catch (candidateErr) {
          const formatted = formatGeminiError(candidateErr);
          const isModelUnavailable =
            formatted.status === 404 || formatted.isTransient || timedOut;
          if (isModelUnavailable && i + 1 < modelCandidates.length) {
            await new Promise((r) => setTimeout(r, 200));
            continue;
          }
          if (timedOut) {
            throw new Error('Gemini summary request timed out. Please try again.');
          }
          throw candidateErr;
        } finally {
          clearTimeout(timeoutHandle);
        }
      }

      const parsed = JSON.parse(rawText || '{}') as {
        overview?: string;
        points?: string[];
        actionItems?: string[];
        themes?: string[];
        highlights?: Array<{ pageNumber: number; note: string }>;
      };
      res.json({
        overview: parsed.overview || '',
        points: Array.isArray(parsed.points) ? parsed.points : [],
        actionItems: Array.isArray(parsed.actionItems) ? parsed.actionItems : [],
        format: requestedFormat,
        themes: Array.isArray(parsed.themes) ? parsed.themes : [],
        highlights: Array.isArray(parsed.highlights) ? parsed.highlights : [],
      });
    } catch (error) {
      const { status, message } = formatGeminiError(error);
      if (!res.headersSent) {
        res.status(status).json({ error: message });
      }
    }
  });

  return app;
}
