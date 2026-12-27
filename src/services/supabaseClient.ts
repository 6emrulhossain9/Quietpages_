import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';
import type {
  Notebook,
  NotebookLoan,
  NotebookPage,
  PublicNotebookRecord,
  PublicWriterProfile,
  UserProfile,
} from '../types/journal';
import {
  mergePublicNotebookFeeds,
  packShapesIntoTextBlocks,
  unpackShapesFromTextBlocks,
} from '../utils/journalLogic';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const supabaseAnonKey = (
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ||
  ''
).trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export interface AuthAccount {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  provider: 'google' | 'email';
}

const EMAIL_SESSION_STORAGE_KEY = 'daybook_email_auth_session_v1';
const LAST_AUTH_ACCOUNT_STORAGE_KEY = 'daybook_last_auth_account_v1';

export interface AuthSubscriptionMeta {
  resolved: boolean;
}

type AuthListener = (account: AuthAccount | null, meta: AuthSubscriptionMeta) => void;
const authListeners = new Set<AuthListener>();
let currentSupabaseUser: User | null = null;
let currentSupabaseSession: Session | null = null;
let supabaseAuthInitialized = !isSupabaseConfigured;
let lastNotifiedSignature: string | null = null;

function parseStoredAuthAccount(raw: string | null): AuthAccount | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.uid === 'string' && parsed.uid.length > 0) {
      const provider: 'google' | 'email' = parsed.provider === 'google' ? 'google' : 'email';
      const email = typeof parsed.email === 'string' ? parsed.email : null;
      return {
        uid: parsed.uid,
        email,
        displayName:
          typeof parsed.displayName === 'string' && parsed.displayName.trim()
            ? parsed.displayName
            : email
              ? email.split('@')[0]
              : 'Study Writer',
        emailVerified: Boolean(parsed.emailVerified ?? true),
        provider,
      };
    }
  } catch {
    // ignore malformed storage
  }
  return null;
}

function getStoredEmailSession(): AuthAccount | null {
  if (typeof window === 'undefined') return null;
  try {
    const parsed = parseStoredAuthAccount(localStorage.getItem(EMAIL_SESSION_STORAGE_KEY));
    if (parsed && parsed.email) {
      return { ...parsed, provider: 'email', emailVerified: true };
    }
  } catch {
    // ignore
  }
  return null;
}

function setStoredEmailSession(account: AuthAccount | null) {
  if (typeof window === 'undefined') return;
  try {
    if (account) {
      localStorage.setItem(EMAIL_SESSION_STORAGE_KEY, JSON.stringify(account));
    } else {
      localStorage.removeItem(EMAIL_SESSION_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

function getCachedAuthAccount(): AuthAccount | null {
  if (typeof window === 'undefined') return null;
  try {
    return parseStoredAuthAccount(localStorage.getItem(LAST_AUTH_ACCOUNT_STORAGE_KEY));
  } catch {
    return null;
  }
}

function setCachedAuthAccount(account: AuthAccount | null) {
  if (typeof window === 'undefined') return;
  try {
    if (account) {
      localStorage.setItem(LAST_AUTH_ACCOUNT_STORAGE_KEY, JSON.stringify(account));
    } else {
      localStorage.removeItem(LAST_AUTH_ACCOUNT_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

function isGoogleUser(user: User): boolean {
  const appMeta = user.app_metadata as { provider?: string; providers?: string[] } | undefined;
  return Boolean(
    appMeta?.provider === 'google' ||
      (Array.isArray(appMeta?.providers) && appMeta.providers.includes('google')) ||
      user.identities?.some((identity) => identity.provider === 'google'),
  );
}

function isEmailUserVerified(user: User): boolean {
  return Boolean(
    isGoogleUser(user) ||
      user.email_confirmed_at ||
      (user as { confirmed_at?: string | null }).confirmed_at,
  );
}

function userToAuthAccount(user: User): AuthAccount {
  const google = isGoogleUser(user);
  const meta = (user.user_metadata || {}) as {
    full_name?: string;
    name?: string;
    display_name?: string;
  };
  return {
    uid: user.id,
    email: user.email || null,
    displayName:
      meta.full_name ||
      meta.name ||
      meta.display_name ||
      (user.email ? user.email.split('@')[0] : 'Study Writer'),
    emailVerified: isEmailUserVerified(user),
    provider: google ? 'google' : 'email',
  };
}

export function getActiveAuthAccount(): AuthAccount | null {
  if (currentSupabaseUser && isEmailUserVerified(currentSupabaseUser)) {
    return userToAuthAccount(currentSupabaseUser);
  }
  return getStoredEmailSession();
}

/**
 * Synchronously returns the best known authenticated user snapshot on initial page load
 * so the main UI can render immediately without flashing a signed-out screen while Supabase
 * restores its session in the background.
 */
export function getInitialAuthSnapshot(): AuthAccount | null {
  return getActiveAuthAccount() || getCachedAuthAccount();
}

function buildAuthSignature(account: AuthAccount | null, resolved: boolean): string {
  if (!account) return `null|${resolved}`;
  return `${account.uid}|${account.email || ''}|${account.displayName || ''}|${account.provider}|${resolved}`;
}

function notifyAuthListeners(resolved = supabaseAuthInitialized) {
  const active = getActiveAuthAccount();
  const sig = buildAuthSignature(active, resolved);
  if (sig === lastNotifiedSignature) return;
  lastNotifiedSignature = sig;
  authListeners.forEach((cb) => {
    try {
      cb(active, { resolved });
    } catch {
      // ignore listener error
    }
  });
}

if (supabase) {
  const handleSessionChange = (session: Session | null) => {
    supabaseAuthInitialized = true;
    currentSupabaseSession = session;
    currentSupabaseUser = session?.user ?? null;

    if (currentSupabaseUser && isEmailUserVerified(currentSupabaseUser)) {
      const account = userToAuthAccount(currentSupabaseUser);
      if (account.provider === 'google') {
        setStoredEmailSession(null);
      }
      setCachedAuthAccount(account);
    } else {
      setCachedAuthAccount(getStoredEmailSession());
    }
    notifyAuthListeners(true);
  };

  supabase.auth
    .getSession()
    .then(({ data }) => {
      handleSessionChange(data.session ?? null);
    })
    .catch(() => {
      supabaseAuthInitialized = true;
      notifyAuthListeners(true);
    });

  supabase.auth.onAuthStateChange((_event, session) => {
    handleSessionChange(session ?? null);
  });
}

export async function signInWithGooglePopup(): Promise<AuthAccount> {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your Vercel environment variables.',
    );
  }
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });
  if (error) {
    throw error;
  }
  // Browser redirects to Google OAuth and returns to the app; return placeholder snapshot
  // only if redirect is handled asynchronously.
  const existing = getActiveAuthAccount();
  if (existing) return existing;
  return {
    uid: 'redirecting',
    email: null,
    displayName: 'Study Writer',
    emailVerified: false,
    provider: 'google',
  };
}

export interface EmailVerificationDispatchResult {
  email: string;
  firebaseEmailSent: boolean;
  smtpDelivered: boolean;
  firebaseProjectId: string;
  autoSignedIn?: boolean;
}

export async function sendEmailSignupVerificationCode(params: {
  email: string;
  password: string;
  displayName: string;
}): Promise<EmailVerificationDispatchResult> {
  const cleanEmail = params.email.trim().toLowerCase();
  const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;

  if (supabase) {
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password: params.password,
      options: {
        data: {
          full_name: params.displayName.trim(),
          display_name: params.displayName.trim(),
        },
        emailRedirectTo: redirectTo,
      },
    });

    if (error) {
      if (/already registered|user already exists/i.test(error.message)) {
        const resendRes = await supabase.auth.resend({
          type: 'signup',
          email: cleanEmail,
          options: { emailRedirectTo: redirectTo },
        });
        if (resendRes.error) {
          throw new Error(
            'An account with this email already exists. Try signing in instead, or check your inbox for the earlier confirmation email.',
          );
        }
        return {
          email: cleanEmail,
          firebaseEmailSent: true,
          smtpDelivered: false,
          firebaseProjectId: supabaseUrl,
        };
      }
      if (/error sending confirmation email/i.test(error.message)) {
        throw new Error(
          'Supabase could not send the confirmation email via your SMTP server. Check your SMTP host, port, credentials, and Supabase Auth Logs.',
        );
      }
      throw new Error(error.message || 'Could not create your account right now.');
    }

    // Supabase returns a synthetic user with empty identities when "Confirm email" is ON
    // and the email is already registered (it intentionally does NOT send another email).
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new Error(
        'An account with this email already exists. Please sign in instead or check your inbox for an earlier verification link.',
      );
    }

    if (data.user && data.session) {
      // "Confirm email" is disabled in Supabase, so the user is already signed in.
      currentSupabaseSession = data.session;
      currentSupabaseUser = data.user;
      const account = userToAuthAccount(data.user);
      setStoredEmailSession(account);
      setCachedAuthAccount(account);
      notifyAuthListeners(true);
      return {
        email: cleanEmail,
        firebaseEmailSent: true,
        smtpDelivered: true,
        firebaseProjectId: supabaseUrl,
        autoSignedIn: true,
      };
    }

    if (data.user) {
      return {
        email: cleanEmail,
        firebaseEmailSent: true,
        smtpDelivered: false,
        firebaseProjectId: supabaseUrl,
      };
    }

    throw new Error('Could not complete sign-up. Please check your Supabase Email Auth settings.');
  }

  // Fallback only when Supabase env vars are not configured (local/custom SMTP mode)
  const res = await fetch('/api/auth/email/send-code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not send verification email.');
  }

  return {
    email: cleanEmail,
    firebaseEmailSent: false,
    smtpDelivered: Boolean(data.smtpDelivered),
    firebaseProjectId: supabaseUrl,
  };
}

async function getAuthHeaders(includeJson = true): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (supabase) {
    try {
      const accessToken =
        currentSupabaseSession?.access_token ||
        (await supabase.auth.getSession()).data.session?.access_token;
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
    } catch {
      // fallback to session cookie if offline
    }
  }
  return headers;
}

export async function verifyEmailSignupCode(params: {
  email: string;
  code: string;
}): Promise<AuthAccount> {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanCode = params.code.trim();

  if (supabase) {
    // 1. Check if user already clicked the Supabase verification link
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (
        userData.user &&
        userData.user.email?.toLowerCase() === cleanEmail &&
        isEmailUserVerified(userData.user)
      ) {
        currentSupabaseUser = userData.user;
        const account = userToAuthAccount(userData.user);
        const headers = await getAuthHeaders(true);
        fetch('/api/auth/email/mark-verified', {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({ displayName: account.displayName }),
        }).catch(() => {});
        setStoredEmailSession(account);
        setCachedAuthAccount(account);
        notifyAuthListeners(true);
        return account;
      }
    } catch {
      // continue to OTP verification
    }

    // 2. Try Supabase native 6-digit signup OTP verification
    if (cleanCode.length === 6) {
      const { data, error } = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanCode,
        type: 'signup',
      });
      if (!error && data.user) {
        currentSupabaseUser = data.user;
        currentSupabaseSession = data.session ?? currentSupabaseSession;
        const account = userToAuthAccount(data.user);
        const headers = await getAuthHeaders(true);
        fetch('/api/auth/email/mark-verified', {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({ displayName: account.displayName }),
        }).catch(() => {});
        setStoredEmailSession(account);
        setCachedAuthAccount(account);
        notifyAuthListeners(true);
        return account;
      }
      if (error) {
        throw new Error(
          error.message ||
            'Invalid or expired verification code. Check your email for the 6-digit code or click the verification link.',
        );
      }
    }
    throw new Error(
      'Enter the 6-digit code from your email, or click the verification link in your inbox and press "I clicked the verification link".',
    );
  }

  // 3. Fallback to optional custom SMTP 6-digit verification code endpoint when Supabase is not configured
  const res = await fetch('/api/auth/email/verify-code', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: cleanEmail, code: cleanCode }),
  });
  const data = await res.json();
  if (!res.ok || !data.user) {
    throw new Error(
      data.error ||
        'Invalid verification code. Please check your email inbox for the 6-digit code or verification link.',
    );
  }
  const account: AuthAccount = {
    uid: data.user.uid,
    email: data.user.email,
    displayName: data.user.displayName,
    emailVerified: true,
    provider: 'email',
  };
  setStoredEmailSession(account);
  setCachedAuthAccount(account);
  notifyAuthListeners(true);
  return account;
}

export async function checkFirebaseEmailLinkVerified(email: string): Promise<AuthAccount> {
  const cleanEmail = email.trim().toLowerCase();
  if (!supabase) {
    throw new Error('No pending verification session found. Please enter your 6-digit code.');
  }
  await supabase.auth.refreshSession().catch(() => {});
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    throw new Error('No pending verification session found. Please click the verification link or sign in.');
  }
  if (!isEmailUserVerified(data.user)) {
    throw new Error(
      `Your email (${cleanEmail}) has not been verified yet. Please click the verification link sent to your email inbox first.`,
    );
  }
  currentSupabaseUser = data.user;
  const account = userToAuthAccount(data.user);
  const headers = await getAuthHeaders(true);
  fetch('/api/auth/email/mark-verified', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({ displayName: account.displayName }),
  }).catch(() => {});
  setStoredEmailSession(account);
  setCachedAuthAccount(account);
  notifyAuthListeners(true);
  return account;
}

export async function signInWithEmailPassword(params: {
  email: string;
  password: string;
}): Promise<AuthAccount> {
  const cleanEmail = params.email.trim().toLowerCase();

  // 1. Try Supabase Auth first
  if (supabase) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password: params.password,
    });
    if (!error && data.user) {
      if (isEmailUserVerified(data.user)) {
        currentSupabaseUser = data.user;
        currentSupabaseSession = data.session ?? null;
        const account = userToAuthAccount(data.user);
        const headers = await getAuthHeaders(true);
        fetch('/api/auth/email/mark-verified', {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({ displayName: account.displayName }),
        }).catch(() => {});
        setStoredEmailSession(account);
        setCachedAuthAccount(account);
        notifyAuthListeners(true);
        return account;
      }
      await supabase.auth.resend({ type: 'signup', email: cleanEmail }).catch(() => {});
      await supabase.auth.signOut().catch(() => {});
      throw new Error(
        'Please verify your email address via the link or 6-digit code sent to your inbox before signing in.',
      );
    }
    if (error) {
      if (/email not confirmed/i.test(error.message)) {
        await supabase.auth
          .resend({
            type: 'signup',
            email: cleanEmail,
            options: {
              emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
            },
          })
          .catch(() => {});
        throw new Error(
          'Your email is not confirmed yet. Check your inbox (and spam folder) for the confirmation email, or verify your SMTP settings in Supabase Auth Logs.',
        );
      }
      throw new Error(error.message || 'Invalid email or password.');
    }
  }

  // 2. Check optional custom SMTP server-verified email account when Supabase is not configured
  const res = await fetch('/api/auth/email/signin', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: cleanEmail, password: params.password }),
  });
  const data = await res.json();
  if (res.ok && data.user) {
    const account: AuthAccount = {
      uid: data.user.uid,
      email: data.user.email,
      displayName: data.user.displayName,
      emailVerified: true,
      provider: 'email',
    };
    setStoredEmailSession(account);
    setCachedAuthAccount(account);
    notifyAuthListeners(true);
    return account;
  }

  throw new Error(data.error || 'Invalid email or password.');
}

export async function signOutUser(): Promise<void> {
  setStoredEmailSession(null);
  setCachedAuthAccount(null);
  currentSupabaseUser = null;
  currentSupabaseSession = null;
  lastNotifiedSignature = null;
  await fetch('/api/auth/signout', {
    method: 'POST',
    credentials: 'same-origin',
  }).catch(() => {});
  if (supabase) {
    await supabase.auth.signOut().catch(() => {});
  }
  notifyAuthListeners(true);
}

export function subscribeToAuth(
  callback: (account: AuthAccount | null, meta: AuthSubscriptionMeta) => void,
): () => void {
  authListeners.add(callback);
  if (supabaseAuthInitialized) {
    callback(getActiveAuthAccount(), { resolved: true });
  }
  return () => {
    authListeners.delete(callback);
  };
}

export function isSampleNotebookId(id: string | undefined | null): boolean {
  if (!id) return false;
  return id.startsWith('sample-');
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : fallback;
  return s.slice(0, maxLen);
}

const ownerSyncQueues = new Map<string, Promise<void>>();

function enqueueOwnerSync(uid: string, task: () => Promise<void>): Promise<void> {
  const previous = ownerSyncQueues.get(uid) || Promise.resolve();
  const next = previous
    .catch(() => {})
    .then(task)
    .finally(() => {
      if (ownerSyncQueues.get(uid) === next) {
        ownerSyncQueues.delete(uid);
      }
    });
  ownerSyncQueues.set(uid, next);
  return next;
}

function mapProfileRow(d: Record<string, unknown>, uid: string, fallback: UserProfile): UserProfile {
  return {
    uid,
    displayName: clampStr(d.display_name, 120, fallback.displayName || 'Writer'),
    avatarUrl: clampStr(d.avatar_url, 400000, fallback.avatarUrl || ''),
    bio: clampStr(d.bio, 400, fallback.bio || ''),
    tableStyle: ['oak', 'walnut', 'modern', 'mahogany', 'banker-felt', 'carrara-marble'].includes(
      String(d.table_style),
    )
      ? (d.table_style as UserProfile['tableStyle'])
      : 'oak',
    bookshelfStyle: ['classic', 'dark', 'minimal', 'heritage-green', 'aged-pine', 'ebony-brass'].includes(
      String(d.bookshelf_style),
    )
      ? (d.bookshelf_style as UserProfile['bookshelfStyle'])
      : 'classic',
    theme: ['warm-ivory', 'soft-sage', 'coastal-slate', 'terracotta-sun', 'evening-study', 'midnight-indigo'].includes(
      String(d.theme),
    )
      ? (d.theme as UserProfile['theme'])
      : 'warm-ivory',
    soundEnabled: typeof d.sound_enabled === 'boolean' ? d.sound_enabled : true,
    soundVolume: typeof d.sound_volume === 'number' ? Math.max(0, Math.min(1, d.sound_volume)) : 0.5,
    animationMode: ['full', 'reduced', 'none'].includes(String(d.animation_mode))
      ? (d.animation_mode as UserProfile['animationMode'])
      : 'full',
    defaultPenColor: clampStr(d.default_pen_color, 32, '#2C2623'),
    defaultPageColor: clampStr(d.default_page_color, 32, '#FAF6F0'),
    defaultFontFamily: clampStr(d.default_font_family, 64, 'Caveat'),
    hasSeenRoomIntro: Boolean(d.has_seen_room_intro),
    createdAt: (d.created_at as string) || fallback.createdAt,
    updatedAt: (d.updated_at as string) || new Date().toISOString(),
  };
}

function mapNotebookRow(d: Record<string, unknown>): Notebook {
  return {
    id: String(d.id),
    ownerId: String(d.owner_id),
    title: String(d.title || 'Untitled Notebook'),
    description: String(d.description || ''),
    notebookType: (d.notebook_type as Notebook['notebookType']) || 'free',
    journalYear: typeof d.journal_year === 'number' ? d.journal_year : 2026,
    coverColor: String(d.cover_color || '#EFE6D8'),
    coverMaterial: (d.cover_material as Notebook['coverMaterial']) || 'linen',
    coverAccent: (d.cover_accent as Notebook['coverAccent']) || 'none',
    bindingStyle: (d.binding_style as Notebook['bindingStyle']) || 'spiral',
    defaultPaperStyle: (d.default_paper_style as Notebook['defaultPaperStyle']) || 'ruled',
    defaultPageColor: String(d.default_page_color || '#FAF6F0'),
    defaultFontFamily: String(d.default_font_family || 'Caveat'),
    coverElements: Array.isArray(d.cover_elements) ? (d.cover_elements as Notebook['coverElements']) : [],
    titleOffsetX: typeof d.title_offset_x === 'number' ? d.title_offset_x : 50,
    titleOffsetY: typeof d.title_offset_y === 'number' ? d.title_offset_y : 36,
    titleBgColor: typeof d.title_bg_color === 'string' && d.title_bg_color ? d.title_bg_color : undefined,
    titleTextColor: typeof d.title_text_color === 'string' && d.title_text_color ? d.title_text_color : undefined,
    hideTitleBox: Boolean(d.hide_title_box),
    pageCount: typeof d.page_count === 'number' ? d.page_count : 1,
    lastOpenedPage: typeof d.last_opened_page === 'number' ? d.last_opened_page : 1,
    lastViewedDate: String(d.last_viewed_date || ''),
    archived: Boolean(d.archived),
    deskPositionX: typeof d.desk_position_x === 'number' ? d.desk_position_x : 0,
    deskPositionZ: typeof d.desk_position_z === 'number' ? d.desk_position_z : 0,
    deskRotationY: typeof d.desk_rotation_y === 'number' ? d.desk_rotation_y : 0,
    bookmarkIds: Array.isArray(d.bookmark_ids) ? (d.bookmark_ids as string[]) : [],
    isPublic: Boolean(d.is_public),
    likesCount: typeof d.likes_count === 'number' ? d.likes_count : 0,
    likedBy: Array.isArray(d.liked_by) ? (d.liked_by as string[]) : [],
    authorName: String(d.author_name || ''),
    authorAvatarUrl: String(d.author_avatar_url || ''),
    authorBio: String(d.author_bio || ''),
    createdAt: (d.created_at as string) || new Date().toISOString(),
    updatedAt: (d.updated_at as string) || new Date().toISOString(),
  };
}

function mapPageRow(pd: Record<string, unknown>, fallbackPaperStyle: Notebook['defaultPaperStyle'], fallbackPageColor: string): NotebookPage {
  const rawBlocks = Array.isArray(pd.text_blocks) ? (pd.text_blocks as NotebookPage['textBlocks']) : [];
  const { textBlocks, shapes } = unpackShapesFromTextBlocks(rawBlocks);
  return {
    id: String(pd.id),
    notebookId: String(pd.notebook_id),
    ownerId: String(pd.owner_id),
    pageNumber: typeof pd.page_number === 'number' ? pd.page_number : 1,
    entryDate: String(pd.entry_date || ''),
    title: String(pd.title || ''),
    paperStyle: (pd.paper_style as NotebookPage['paperStyle']) || fallbackPaperStyle,
    pageColor: String(pd.page_color || fallbackPageColor),
    bookmarkTitle: String(pd.bookmark_title || ''),
    bookmarkColor: String(pd.bookmark_color || ''),
    bookmarkStyle: (pd.bookmark_style as NotebookPage['bookmarkStyle']) || 'none',
    textBlocks,
    shapes: Array.isArray(pd.shapes) && pd.shapes.length > 0 ? (pd.shapes as NotebookPage['shapes']) : shapes,
    strokes: Array.isArray(pd.strokes) ? (pd.strokes as NotebookPage['strokes']) : [],
    photos: Array.isArray(pd.photos) ? (pd.photos as NotebookPage['photos']) : [],
    wordCount: typeof pd.word_count === 'number' ? pd.word_count : 0,
    createdAt: (pd.created_at as string) || new Date().toISOString(),
    updatedAt: (pd.updated_at as string) || new Date().toISOString(),
  };
}

function hasDirectSupabaseSession(uid?: string): boolean {
  return Boolean(supabase && currentSupabaseUser && (!uid || currentSupabaseUser.id === uid));
}

export async function fetchServerCloudAccountState(uid: string): Promise<{
  profile?: UserProfile;
  notebooks?: Notebook[];
  pagesByNotebook?: Record<string, NotebookPage[]>;
  loans?: NotebookLoan[];
} | null> {
  try {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/cloud-sync/${encodeURIComponent(uid)}`, {
      credentials: 'same-origin',
      headers,
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json?.data) return null;
    return json.data;
  } catch {
    return null;
  }
}

export async function pushServerCloudAccountState(
  uid: string,
  payload: {
    profile?: UserProfile;
    notebooks?: Notebook[];
    pagesByNotebook?: Record<string, NotebookPage[]>;
    loans?: NotebookLoan[];
    upsertNotebook?: Notebook;
    deleteNotebookId?: string;
    upsertPage?: { notebookId: string; page: NotebookPage };
    deletePage?: { notebookId: string; pageId: string };
  },
): Promise<void> {
  return enqueueOwnerSync(uid, async () => {
    try {
      const cleanNotebooks = payload.notebooks
        ? payload.notebooks.filter((n) => !n.isSample && !isSampleNotebookId(n.id))
        : undefined;
      const cleanPages: Record<string, NotebookPage[]> | undefined = payload.pagesByNotebook
        ? Object.fromEntries(
            Object.entries(payload.pagesByNotebook).filter(([nbId]) => !isSampleNotebookId(nbId)),
          )
        : undefined;

      const headers = await getAuthHeaders(true);
      await fetch(`/api/cloud-sync/${encodeURIComponent(uid)}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          profile: payload.profile,
          notebooks: cleanNotebooks,
          pagesByNotebook: cleanPages,
          loans: payload.loans,
          upsertNotebook: payload.upsertNotebook,
          deleteNotebookId: payload.deleteNotebookId,
          upsertPage: payload.upsertPage,
          deletePage: payload.deletePage,
        }),
      });
    } catch {
      // ignore network error
    }
  });
}

export async function fetchOrCreateUserProfile(
  account: AuthAccount,
  defaultProfile: UserProfile,
): Promise<UserProfile> {
  if (supabase && hasDirectSupabaseSession(account.uid)) {
    try {
      const { data } = await supabase
        .from('profiles')
        .select('*')
        .eq('uid', account.uid)
        .maybeSingle();

      if (data) {
        return mapProfileRow(data as Record<string, unknown>, account.uid, {
          ...defaultProfile,
          displayName: account.displayName || defaultProfile.displayName,
        });
      }

      const created: UserProfile = {
        ...defaultProfile,
        uid: account.uid,
        displayName: clampStr(account.displayName || 'Journal Writer', 120, 'Journal Writer'),
      };
      await supabase.from('profiles').upsert({
        uid: created.uid,
        display_name: created.displayName,
        avatar_url: created.avatarUrl || '',
        bio: created.bio || '',
        table_style: created.tableStyle,
        bookshelf_style: created.bookshelfStyle,
        theme: created.theme,
        sound_enabled: created.soundEnabled,
        sound_volume: created.soundVolume,
        animation_mode: created.animationMode,
        default_pen_color: created.defaultPenColor,
        default_page_color: created.defaultPageColor,
        default_font_family: created.defaultFontFamily,
        has_seen_room_intro: created.hasSeenRoomIntro,
      });
      return created;
    } catch {
      // fallback to server cloud sync endpoint
    }
  }

  const serverState = await fetchServerCloudAccountState(account.uid);
  if (serverState?.profile) {
    return { ...defaultProfile, ...serverState.profile, uid: account.uid };
  }
  const emailProfile: UserProfile = {
    ...defaultProfile,
    uid: account.uid,
    displayName: clampStr(account.displayName || 'Journal Writer', 120, 'Journal Writer'),
  };
  await pushServerCloudAccountState(account.uid, { profile: emailProfile });
  return emailProfile;
}

export async function saveUserProfileToCloud(profile: UserProfile): Promise<void> {
  const active = getActiveAuthAccount();
  if (!active || active.uid !== profile.uid) return;

  if (supabase && hasDirectSupabaseSession(profile.uid)) {
    const { error } = await supabase.from('profiles').upsert({
      uid: profile.uid,
      display_name: clampStr(profile.displayName, 120, 'Journal Writer'),
      avatar_url: clampStr(profile.avatarUrl, 400000, ''),
      bio: clampStr(profile.bio, 400, ''),
      table_style: ['oak', 'walnut', 'modern', 'mahogany', 'banker-felt', 'carrara-marble'].includes(
        profile.tableStyle,
      )
        ? profile.tableStyle
        : 'oak',
      bookshelf_style: ['classic', 'dark', 'minimal', 'heritage-green', 'aged-pine', 'ebony-brass'].includes(
        profile.bookshelfStyle,
      )
        ? profile.bookshelfStyle
        : 'classic',
      theme: ['warm-ivory', 'soft-sage', 'coastal-slate', 'terracotta-sun', 'evening-study', 'midnight-indigo'].includes(
        profile.theme,
      )
        ? profile.theme
        : 'warm-ivory',
      sound_enabled: Boolean(profile.soundEnabled),
      sound_volume: Math.max(0, Math.min(1, Number(profile.soundVolume) || 0.5)),
      animation_mode: ['full', 'reduced', 'none'].includes(profile.animationMode)
        ? profile.animationMode
        : 'full',
      default_pen_color: clampStr(profile.defaultPenColor, 32, '#2C2623'),
      default_page_color: clampStr(profile.defaultPageColor, 32, '#FAF6F0'),
      default_font_family: clampStr(profile.defaultFontFamily, 64, 'Caveat'),
      has_seen_room_intro: Boolean(profile.hasSeenRoomIntro),
    });
    if (!error) return;
  }

  await pushServerCloudAccountState(profile.uid, { profile });
}

export async function fetchUserNotebooksFromCloud(uid: string): Promise<{
  notebooks: Notebook[];
  pagesByNotebook: Record<string, NotebookPage[]>;
  loans?: NotebookLoan[];
}> {
  if (supabase && hasDirectSupabaseSession(uid)) {
    try {
      const [nbRes, pagesRes, loansRes] = await Promise.all([
        supabase.from('notebooks').select('*').eq('owner_id', uid),
        supabase
          .from('notebook_pages')
          .select('*')
          .eq('owner_id', uid)
          .order('page_number', { ascending: true }),
        supabase.from('notebook_loans').select('loan').eq('owner_uid', uid),
      ]);

      if (!nbRes.error && Array.isArray(nbRes.data)) {
        const notebooks = nbRes.data
          .filter((row) => !isSampleNotebookId(String(row.id)))
          .map((row) => mapNotebookRow(row as Record<string, unknown>));

        const nbById = new Map(notebooks.map((nb) => [nb.id, nb]));
        const pagesByNotebook: Record<string, NotebookPage[]> = {};

        if (!pagesRes.error && Array.isArray(pagesRes.data)) {
          for (const pRow of pagesRes.data) {
            const nbId = String(pRow.notebook_id);
            const parent = nbById.get(nbId);
            if (!parent || isSampleNotebookId(nbId)) continue;
            const mapped = mapPageRow(
              pRow as Record<string, unknown>,
              parent.defaultPaperStyle,
              parent.defaultPageColor,
            );
            if (!pagesByNotebook[nbId]) pagesByNotebook[nbId] = [];
            pagesByNotebook[nbId].push(mapped);
          }
        }

        const loans =
          !loansRes.error && Array.isArray(loansRes.data)
            ? loansRes.data
                .map((r) => r.loan as NotebookLoan)
                .filter((l) => l && typeof l.id === 'string')
            : undefined;

        return { notebooks, pagesByNotebook, loans };
      }
    } catch {
      // fallback to server cloud sync endpoint
    }
  }

  const serverState = await fetchServerCloudAccountState(uid);
  const serverNotebooks = Array.isArray(serverState?.notebooks)
    ? serverState.notebooks.filter((n) => !n.isSample && !isSampleNotebookId(n.id))
    : [];
  const serverPages = serverState?.pagesByNotebook || {};
  return {
    notebooks: serverNotebooks,
    pagesByNotebook: serverPages,
    loans: serverState?.loans,
  };
}

export async function saveUserLoansToCloud(uid: string, loans: NotebookLoan[]): Promise<void> {
  if (!uid || uid === 'local-writer') return;
  await pushServerCloudAccountState(uid, { loans });
}

export async function upsertNotebookToCloud(nb: Notebook, _isNew: boolean): Promise<void> {
  if (nb.isSample || isSampleNotebookId(nb.id)) return;
  const active = getActiveAuthAccount();
  const ownerId = active?.uid || nb.ownerId;
  if (!ownerId || ownerId === 'local-writer') return;

  if (supabase && hasDirectSupabaseSession(ownerId)) {
    const { error } = await supabase.from('notebooks').upsert({
      id: nb.id,
      owner_id: ownerId,
      title: clampStr(nb.title, 120, 'Untitled Notebook') || 'Untitled Notebook',
      description: clampStr(nb.description, 500, ''),
      notebook_type: ['daily', 'free', 'notes'].includes(nb.notebookType) ? nb.notebookType : 'free',
      journal_year: Math.max(1970, Math.min(2100, Math.round(nb.journalYear || 2026))),
      cover_color: clampStr(nb.coverColor, 32, '#EFE6D8'),
      cover_material: ['linen', 'leather', 'kraft', 'buckram'].includes(nb.coverMaterial)
        ? nb.coverMaterial
        : 'linen',
      cover_accent: ['botanical', 'minimal-frame', 'celestial', 'monogram', 'none'].includes(
        nb.coverAccent,
      )
        ? nb.coverAccent
        : 'none',
      binding_style: ['spiral', 'top-bound', 'stitched', 'hardcover', 'softcover'].includes(nb.bindingStyle)
        ? nb.bindingStyle
        : 'spiral',
      default_paper_style: ['ruled', 'dotted', 'blank'].includes(nb.defaultPaperStyle)
        ? nb.defaultPaperStyle
        : 'ruled',
      default_page_color: clampStr(nb.defaultPageColor, 32, '#FAF6F0'),
      default_font_family: clampStr(nb.defaultFontFamily, 64, 'Caveat'),
      page_count: Math.max(1, Math.min(2000, Math.round(nb.pageCount || 1))),
      last_opened_page: Math.max(1, Math.min(2000, Math.round(nb.lastOpenedPage || 1))),
      last_viewed_date: clampStr(nb.lastViewedDate, 32, ''),
      archived: Boolean(nb.archived),
      desk_position_x: Math.max(-50, Math.min(50, Number(nb.deskPositionX) || 0)),
      desk_position_z: Math.max(-50, Math.min(50, Number(nb.deskPositionZ) || 0)),
      desk_rotation_y: Math.max(-10, Math.min(10, Number(nb.deskRotationY) || 0)),
      bookmark_ids: (nb.bookmarkIds || []).slice(0, 30).map((id) => clampStr(id, 128, 'page-1')),
      title_offset_x: Math.max(0, Math.min(100, Number(nb.titleOffsetX ?? 50) || 50)),
      title_offset_y: Math.max(0, Math.min(100, Number(nb.titleOffsetY ?? 36) || 36)),
      title_bg_color: clampStr(nb.titleBgColor || '', 32, ''),
      title_text_color: clampStr(nb.titleTextColor || '', 32, ''),
      hide_title_box: Boolean(nb.hideTitleBox),
      cover_elements: (nb.coverElements || []).slice(0, 30),
      is_public: Boolean(nb.isPublic),
      likes_count: Math.max(0, Math.round(Number(nb.likesCount) || 0)),
      liked_by: Array.isArray(nb.likedBy) ? nb.likedBy.slice(0, 500) : [],
      author_name: clampStr(nb.authorName || '', 120, ''),
      author_avatar_url: clampStr(nb.authorAvatarUrl || '', 400000, ''),
      author_bio: clampStr(nb.authorBio || '', 400, ''),
    });
    if (!error) return;
  }

  await pushServerCloudAccountState(ownerId, {
    upsertNotebook: { ...nb, ownerId },
  });
}

export async function upsertNotebookPageToCloud(
  page: NotebookPage,
  _isNew: boolean,
  parentNotebook?: Notebook,
): Promise<void> {
  if (isSampleNotebookId(page.notebookId)) return;
  const active = getActiveAuthAccount();
  const ownerId = active?.uid || page.ownerId;
  if (!ownerId || ownerId === 'local-writer') return;

  if (supabase && hasDirectSupabaseSession(ownerId)) {
    const packedBlocks = packShapesIntoTextBlocks(page.textBlocks || [], page.shapes);
    const writePage = () =>
      supabase.from('notebook_pages').upsert({
        id: page.id,
        notebook_id: page.notebookId,
        owner_id: ownerId,
        page_number: Math.max(1, Math.min(2000, Math.round(page.pageNumber || 1))),
        entry_date: clampStr(page.entryDate, 32, ''),
        title: clampStr(page.title, 200, ''),
        paper_style: ['ruled', 'dotted', 'blank'].includes(page.paperStyle) ? page.paperStyle : 'ruled',
        page_color: clampStr(page.pageColor, 32, '#FAF6F0'),
        bookmark_title: clampStr(page.bookmarkTitle, 120, ''),
        bookmark_color: clampStr(page.bookmarkColor, 32, ''),
        bookmark_style: ['satin', 'linen', 'velvet', 'none'].includes(page.bookmarkStyle)
          ? page.bookmarkStyle
          : 'none',
        text_blocks: packedBlocks.slice(0, 100),
        shapes: (page.shapes || []).slice(0, 100),
        strokes: (page.strokes || []).slice(0, 300),
        photos: (page.photos || []).slice(0, 30),
        word_count: Math.max(0, Math.min(500000, Math.round(page.wordCount || 0))),
      });

    const { error } = await writePage();
    if (!error) return;
    if (parentNotebook) {
      await upsertNotebookToCloud(parentNotebook, true);
      const retry = await writePage();
      if (!retry.error) return;
    }
  }

  await pushServerCloudAccountState(ownerId, {
    upsertPage: { notebookId: page.notebookId, page: { ...page, ownerId } },
  });
}

export async function deleteNotebookFromCloud(
  notebookId: string,
  _pageIds: string[],
  uid?: string,
): Promise<void> {
  const active = getActiveAuthAccount();
  const ownerId = uid || active?.uid;
  if (supabase && ownerId && hasDirectSupabaseSession(ownerId)) {
    await supabase.from('notebook_pages').delete().eq('notebook_id', notebookId).eq('owner_id', ownerId);
    await supabase.from('notebooks').delete().eq('id', notebookId).eq('owner_id', ownerId);
    await supabase.from('public_notebooks').delete().eq('notebook_id', notebookId).eq('owner_uid', ownerId);
    return;
  }
  if (ownerId && ownerId !== 'local-writer') {
    await pushServerCloudAccountState(ownerId, { deleteNotebookId: notebookId });
  }
}

export async function deleteNotebookPageFromCloud(
  notebookId: string,
  pageId: string,
  renumberedRemainingPages?: NotebookPage[],
): Promise<void> {
  const active = getActiveAuthAccount();
  const ownerId = active?.uid;
  if (supabase && ownerId && hasDirectSupabaseSession(ownerId)) {
    await supabase
      .from('notebook_pages')
      .delete()
      .eq('notebook_id', notebookId)
      .eq('id', pageId)
      .eq('owner_id', ownerId);
    if (Array.isArray(renumberedRemainingPages) && renumberedRemainingPages.length > 0) {
      for (const remaining of renumberedRemainingPages) {
        await supabase
          .from('notebook_pages')
          .update({ page_number: remaining.pageNumber })
          .eq('notebook_id', notebookId)
          .eq('id', remaining.id)
          .eq('owner_id', ownerId);
      }
    }
    return;
  }
  if (ownerId && ownerId !== 'local-writer') {
    await pushServerCloudAccountState(ownerId, { deletePage: { notebookId, pageId } });
  }
}

const VOTER_STORAGE_KEY = 'daybook_voter_id_v1';

export function getPersistentVoterId(currentUid?: string | null): string {
  if (currentUid && currentUid !== 'local-writer') {
    return currentUid;
  }
  if (typeof window === 'undefined') return 'guest-voter';
  try {
    let existing = localStorage.getItem(VOTER_STORAGE_KEY);
    if (!existing) {
      existing = `voter-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(VOTER_STORAGE_KEY, existing);
    }
    return existing;
  } catch {
    return 'guest-voter';
  }
}

function mapPublicNotebookRow(d: Record<string, unknown>): PublicNotebookRecord {
  const likedBy = Array.isArray(d.liked_by) ? (d.liked_by as string[]) : [];
  const likesCount = typeof d.likes_count === 'number' ? d.likes_count : likedBy.length;
  const nb = (d.notebook || {}) as Notebook;
  return {
    notebookId: String(d.notebook_id || ''),
    ownerUid: String(d.owner_uid || nb.ownerId || ''),
    authorName: String(d.author_name || nb.authorName || 'Writer'),
    authorAvatarUrl: String(d.author_avatar_url || nb.authorAvatarUrl || ''),
    authorBio: String(d.author_bio || nb.authorBio || ''),
    likesCount,
    likedBy,
    publishedAt: (d.published_at as string) || Date.now(),
    updatedAt: (d.updated_at as string) || Date.now(),
    notebook: {
      ...nb,
      isPublic: true,
      likesCount,
      likedBy,
    },
    pages: Array.isArray(d.pages) ? (d.pages as NotebookPage[]) : [],
  };
}

function buildWritersFromPublicBooks(
  publicNotebooks: PublicNotebookRecord[],
  existingWriters: PublicWriterProfile[] = [],
): PublicWriterProfile[] {
  const byUid = new Map<string, PublicWriterProfile>();
  for (const w of existingWriters) {
    byUid.set(w.uid, {
      ...w,
      publicBookCount: 0,
      totalLikesReceived: 0,
    });
  }
  for (const rec of publicNotebooks) {
    const prev = byUid.get(rec.ownerUid);
    if (!prev) {
      byUid.set(rec.ownerUid, {
        uid: rec.ownerUid,
        displayName: rec.authorName || 'Writer',
        avatarUrl: rec.authorAvatarUrl,
        bio: rec.authorBio,
        publicBookCount: 1,
        totalLikesReceived: rec.likesCount || 0,
        updatedAt: rec.updatedAt,
      });
    } else {
      prev.displayName = rec.authorName || prev.displayName;
      prev.avatarUrl = rec.authorAvatarUrl || prev.avatarUrl;
      prev.bio = rec.authorBio || prev.bio;
      prev.publicBookCount += 1;
      prev.totalLikesReceived += rec.likesCount || 0;
    }
  }
  return Array.from(byUid.values()).filter((w) => w.publicBookCount > 0);
}

export async function fetchSocialCommunityFeed(
  onServerFeedReady?: (seed: {
    publicNotebooks: PublicNotebookRecord[];
    writers: PublicWriterProfile[];
  }) => void,
): Promise<{
  publicNotebooks: PublicNotebookRecord[];
  writers: PublicWriterProfile[];
}> {
  let serverRecords: PublicNotebookRecord[] = [];
  let serverWriters: PublicWriterProfile[] = [];
  try {
    const res = await fetch('/api/social/feed');
    if (res.ok) {
      const data = await res.json();
      serverRecords = Array.isArray(data?.publicNotebooks) ? data.publicNotebooks : [];
      serverWriters = Array.isArray(data?.writers) ? data.writers : [];
      if (onServerFeedReady && (serverRecords.length > 0 || serverWriters.length > 0)) {
        const seededBooks = mergePublicNotebookFeeds([], serverRecords);
        onServerFeedReady({
          publicNotebooks: seededBooks,
          writers: buildWritersFromPublicBooks(seededBooks, serverWriters),
        });
      }
    }
  } catch {
    // ignore offline server feed failure
  }

  let dbRecords: PublicNotebookRecord[] = [];
  if (supabase) {
    try {
      const { data } = await supabase
        .from('public_notebooks')
        .select('*')
        .order('updated_at', { ascending: false });
      if (Array.isArray(data)) {
        dbRecords = data.map((row) => mapPublicNotebookRow(row as Record<string, unknown>));
      }
    } catch {
      // fallback to server feed
    }
  }

  const publicNotebooks = mergePublicNotebookFeeds(dbRecords, serverRecords);
  const writers = buildWritersFromPublicBooks(publicNotebooks, serverWriters);
  return { publicNotebooks, writers };
}

export async function syncPublicNotebookToSocial(params: {
  ownerUid?: string;
  authorName?: string;
  authorAvatarUrl?: string;
  authorBio?: string;
  notebook: Notebook;
  pages: NotebookPage[];
  profile?: UserProfile;
}): Promise<{
  ok: boolean;
  authRequired?: boolean;
  record?: PublicNotebookRecord | null;
  publicNotebooks?: PublicNotebookRecord[];
  writers?: PublicWriterProfile[];
}> {
  const active = getActiveAuthAccount();
  if (supabase && active && hasDirectSupabaseSession(active.uid)) {
    const nbId = params.notebook.id;
    try {
      if (!params.notebook.isPublic) {
        await supabase.from('public_notebooks').delete().eq('notebook_id', nbId).eq('owner_uid', active.uid);
        const merged = await fetchSocialCommunityFeed();
        return {
          ok: true,
          record: null,
          publicNotebooks: merged.publicNotebooks,
          writers: merged.writers,
        };
      }

      const { data: existing } = await supabase
        .from('public_notebooks')
        .select('liked_by')
        .eq('notebook_id', nbId)
        .maybeSingle();

      const likedBy = Array.isArray(existing?.liked_by)
        ? (existing.liked_by as string[])
        : Array.isArray(params.notebook.likedBy)
          ? params.notebook.likedBy
          : [];
      const likesCount = likedBy.length;
      const authorName = clampStr(
        params.authorName || params.notebook.authorName || active.displayName || 'Writer',
        120,
        'Writer',
      );
      const authorAvatarUrl = clampStr(
        params.authorAvatarUrl || params.notebook.authorAvatarUrl || '',
        400000,
        '',
      );
      const authorBio = clampStr(params.authorBio || params.notebook.authorBio || '', 400, '');

      const { data: savedRow, error } = await supabase
        .from('public_notebooks')
        .upsert({
          notebook_id: nbId,
          owner_uid: active.uid,
          author_name: authorName,
          author_avatar_url: authorAvatarUrl,
          author_bio: authorBio,
          likes_count: likesCount,
          liked_by: likedBy.slice(0, 500),
          notebook: {
            ...params.notebook,
            ownerId: active.uid,
            isPublic: true,
            likesCount,
            likedBy: likedBy.slice(0, 500),
            authorName,
            authorAvatarUrl,
            authorBio,
          },
          pages: (params.pages || []).slice(0, 200),
        })
        .select('*')
        .single();

      await supabase.from('public_writers').upsert({
        uid: active.uid,
        display_name: authorName,
        avatar_url: authorAvatarUrl,
        bio: authorBio,
      });

      if (!error && savedRow) {
        const merged = await fetchSocialCommunityFeed();
        return {
          ok: true,
          record: mapPublicNotebookRow(savedRow as Record<string, unknown>),
          publicNotebooks: merged.publicNotebooks,
          writers: merged.writers,
        };
      }
    } catch {
      // fallback to server endpoint
    }
  }

  try {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/social/notebooks/sync', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(params),
    });
    if (res.status === 401) {
      return { ok: false, authRequired: true };
    }
    if (res.ok) {
      const serverData = await res.json();
      const mergedFeed = await fetchSocialCommunityFeed();
      return {
        ok: Boolean(serverData.ok),
        record: serverData.record ?? null,
        publicNotebooks: mergedFeed.publicNotebooks,
        writers: mergedFeed.writers,
      };
    }
  } catch {
    // ignore network failure
  }
  return { ok: false };
}

export async function togglePublicNotebookLike(
  notebookId: string,
  voterId: string,
): Promise<{
  ok: boolean;
  authRequired?: boolean;
  likesCount: number;
  likedBy: string[];
  liked: boolean;
  publicNotebooks?: PublicNotebookRecord[];
  writers?: PublicWriterProfile[];
} | null> {
  if (supabase && currentSupabaseUser) {
    try {
      const { data, error } = await supabase.rpc('toggle_public_notebook_like', {
        p_notebook_id: notebookId,
      });
      if (!error && data && typeof data === 'object') {
        const resObj = data as {
          ok?: boolean;
          liked?: boolean;
          likesCount?: number;
          likedBy?: string[];
        };
        const merged = await fetchSocialCommunityFeed();
        return {
          ok: Boolean(resObj.ok ?? true),
          liked: Boolean(resObj.liked),
          likesCount: Number(resObj.likesCount) || 0,
          likedBy: Array.isArray(resObj.likedBy) ? resObj.likedBy : [],
          publicNotebooks: merged.publicNotebooks,
          writers: merged.writers,
        };
      }
    } catch {
      // fallback to server endpoint
    }
  }

  try {
    const headers = await getAuthHeaders(true);
    const res = await fetch(`/api/social/notebooks/${encodeURIComponent(notebookId)}/like`, {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({ voterId }),
    });
    if (res.status === 401) {
      return { ok: false, authRequired: true, likesCount: 0, likedBy: [], liked: false };
    }
    if (res.ok) {
      const result = await res.json();
      const merged = await fetchSocialCommunityFeed();
      return {
        ...result,
        publicNotebooks: merged.publicNotebooks,
        writers: merged.writers,
      };
    }
  } catch {
    // ignore network failure
  }
  return null;
}

export async function syncWriterProfileToSocial(profile: UserProfile): Promise<void> {
  if (supabase && hasDirectSupabaseSession(profile.uid)) {
    try {
      await supabase.from('public_writers').upsert({
        uid: profile.uid,
        display_name: clampStr(profile.displayName, 120, 'Study Writer'),
        avatar_url: clampStr(profile.avatarUrl, 400000, ''),
        bio: clampStr(profile.bio, 400, ''),
      });
    } catch {
      // continue to server endpoint
    }
  }
  try {
    const headers = await getAuthHeaders(true);
    await fetch('/api/social/profile', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
        bio: profile.bio,
      }),
    });
  } catch {
    // ignore offline error
  }
}

export async function createLoanOnServer(payload: {
  loan: NotebookLoan;
  notebook: Notebook;
  pages: NotebookPage[];
}): Promise<{ ok: boolean; authRequired?: boolean; error?: string }> {
  try {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/loans', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(payload),
    });
    if (res.status === 401) {
      return { ok: false, authRequired: true, error: 'Please sign in to lend a notebook.' };
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return { ok: false, error: data.error || 'Could not create shared loan.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to reach server to create shared loan.' };
  }
}

export async function revokeLoanOnServer(loanId: string): Promise<boolean> {
  try {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/loans/${encodeURIComponent(loanId)}/revoke`, {
      method: 'POST',
      credentials: 'same-origin',
      headers,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteLoanOnServer(loanId: string): Promise<boolean> {
  try {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/loans/${encodeURIComponent(loanId)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers,
    });
    return res.ok;
  } catch {
    return false;
  }
}
