import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  Cloud,
  HelpCircle,
  LogIn,
  LogOut,
  Menu,
  Palette,
  Plus,
  Search,
  Settings,
  User as UserIcon,
  X,
} from 'lucide-react';
import type {
  BindingStyle,
  CoverAccent,
  CoverMaterial,
  Notebook,
  NotebookLoan,
  NotebookPage,
  NotebookType,
  PaperStyle,
  PublicNotebookRecord,
  PublicWriterProfile,
  SharedLoanPayload,
  StudyViewMode,
  SyncStatus,
  UserProfile,
} from './types/journal';
import { createSampleStarterData } from './utils/samplePhotos';
import {
  type AuthAccount,
  createLoanOnServer,
  deleteLoanOnServer,
  deleteNotebookFromCloud,
  deleteNotebookPageFromCloud,
  fetchOrCreateUserProfile,
  fetchSocialCommunityFeed,
  fetchUserNotebooksFromCloud,
  getInitialAuthSnapshot,
  getPersistentVoterId,
  isSampleNotebookId,
  revokeLoanOnServer,
  saveUserLoansToCloud,
  saveUserProfileToCloud,
  sendEmailSignupVerificationCode,
  signInWithEmailPassword,
  signInWithGooglePopup,
  signOutUser,
  subscribeToAuth,
  syncPublicNotebookToSocial,
  syncWriterProfileToSocial,
  togglePublicNotebookLike,
  upsertNotebookPageToCloud,
  upsertNotebookToCloud,
  verifyEmailSignupCode,
} from './services/supabaseClient';
import { soundEngine } from './utils/soundEffects';
import {
  buildServerLoanShareUrl,
  clampPageNumber,
  extractLoanIdFromLocation,
  filterNotebooksByQuery,
  formatPersonalizedDaybookTitle,
  getLocalDateIso,
  getThemePalette,
  isLoanActive,
  isOwnerLoanPreviewSession,
} from './utils/journalLogic';
import { StudySanctuary2D } from './components/StudySanctuary2D';
import { NotebookSpreadView } from './components/NotebookSpreadView';
import { WelcomeCoverScreen } from './components/WelcomeCoverScreen';
import {
  AppSettingsModal,
  AuthChoiceModal,
  CreateNotebookModal,
  HelpSupportModal,
  NotebookSettingsModal,
} from './components/NotebookModals';

const GUEST_STORAGE_KEY = 'daybook_guest_state_v1';
const LEGACY_LOCAL_STORAGE_KEY = 'daybook_local_state_v1';
const ENTERED_STORAGE_KEY = 'daybook_entered_desk_v1';
const LOANS_STORAGE_KEY = 'daybook_loans_v1';
const LAST_ROUTE_STORAGE_KEY = 'daybook_last_route_v1';

interface ParsedAppRoute {
  viewMode: StudyViewMode;
  notebookId: string | null;
  pageNumber: number;
  settingsOpen: boolean;
  settingsTab: 'appearance' | 'settings' | 'profile';
}

function parseAppRouteFromUrl(
  pathname: string,
  search: string,
  fallbackToStorage = true,
  hasCachedAuth = false,
): ParsedAppRoute {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search || '');
  const rawPage = Number(params.get('page'));
  const pageNumber = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

  if (extractLoanIdFromLocation(cleanPath, search)) {
    return { viewMode: 'notebook', notebookId: null, pageNumber, settingsOpen: false, settingsTab: 'appearance' };
  }
  if (cleanPath === '/welcome') {
    if (hasCachedAuth) {
      return { viewMode: 'desk', notebookId: null, pageNumber: 1, settingsOpen: false, settingsTab: 'appearance' };
    }
    return { viewMode: 'welcome', notebookId: null, pageNumber: 1, settingsOpen: false, settingsTab: 'appearance' };
  }
  if (cleanPath === '/table' || cleanPath === '/desk') {
    return { viewMode: 'desk', notebookId: null, pageNumber: 1, settingsOpen: false, settingsTab: 'appearance' };
  }
  if (cleanPath === '/shelf' || cleanPath === '/bookshelf') {
    return { viewMode: 'bookshelf', notebookId: null, pageNumber: 1, settingsOpen: false, settingsTab: 'appearance' };
  }
  if (cleanPath === '/profile') {
    return { viewMode: 'desk', notebookId: null, pageNumber: 1, settingsOpen: true, settingsTab: 'profile' };
  }
  if (cleanPath === '/appearance') {
    return { viewMode: 'desk', notebookId: null, pageNumber: 1, settingsOpen: true, settingsTab: 'appearance' };
  }
  if (cleanPath === '/settings') {
    return { viewMode: 'desk', notebookId: null, pageNumber: 1, settingsOpen: true, settingsTab: 'settings' };
  }
  if (cleanPath.startsWith('/notebook/')) {
    const rawId = cleanPath.slice('/notebook/'.length);
    const decodedId = rawId ? decodeURIComponent(rawId) : null;
    if (decodedId) {
      return {
        viewMode: 'notebook',
        notebookId: decodedId,
        pageNumber,
        settingsOpen: false,
        settingsTab: 'appearance',
      };
    }
  }

  const sceneParam = params.get('scene');
  if (sceneParam === 'desk' || sceneParam === 'bookshelf') {
    return { viewMode: sceneParam, notebookId: null, pageNumber: 1, settingsOpen: false, settingsTab: 'appearance' };
  }
  if (params.get('autostart') === '1') {
    return { viewMode: 'desk', notebookId: null, pageNumber: 1, settingsOpen: false, settingsTab: 'appearance' };
  }

  if (fallbackToStorage && typeof window !== 'undefined') {
    try {
      const savedRoute = localStorage.getItem(LAST_ROUTE_STORAGE_KEY);
      if (savedRoute && savedRoute.startsWith('/') && savedRoute !== '/' && !savedRoute.startsWith('/welcome')) {
        const [savedPath, savedSearch = ''] = savedRoute.split('?');
        return parseAppRouteFromUrl(savedPath, savedSearch ? `?${savedSearch}` : '', false, hasCachedAuth);
      }
      if (hasCachedAuth || localStorage.getItem(ENTERED_STORAGE_KEY) === 'true') {
        return { viewMode: 'desk', notebookId: null, pageNumber: 1, settingsOpen: false, settingsTab: 'appearance' };
      }
    } catch {
      // ignore storage read error
    }
  }

  if (hasCachedAuth) {
    return { viewMode: 'desk', notebookId: null, pageNumber: 1, settingsOpen: false, settingsTab: 'appearance' };
  }

  return { viewMode: 'welcome', notebookId: null, pageNumber: 1, settingsOpen: false, settingsTab: 'appearance' };
}

function buildUrlForState(opts: {
  viewMode: StudyViewMode;
  openedNotebookId: string | null;
  pageNumber: number;
  settingsOpen: boolean;
  settingsTab: 'appearance' | 'settings' | 'profile';
}): string {
  if (opts.settingsOpen) {
    if (opts.settingsTab === 'profile') return '/profile';
    if (opts.settingsTab === 'appearance') return '/appearance';
    return '/settings';
  }
  if (opts.viewMode === 'notebook' && opts.openedNotebookId) {
    const pg = Math.max(1, Math.floor(opts.pageNumber || 1));
    return `/notebook/${encodeURIComponent(opts.openedNotebookId)}?page=${pg}`;
  }
  if (opts.viewMode === 'bookshelf') return '/shelf';
  if (opts.viewMode === 'desk') return '/table';
  return '/welcome';
}

const DEFAULT_PROFILE: UserProfile = {
  uid: 'local-writer',
  displayName: 'Study Writer',
  tableStyle: 'oak',
  bookshelfStyle: 'classic',
  theme: 'warm-ivory',
  soundEnabled: true,
  soundVolume: 0.45,
  animationMode: 'full',
  defaultPenColor: '#2C2623',
  defaultPageColor: '#FAF6F0',
  defaultFontFamily: 'Caveat',
  hasSeenRoomIntro: true,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function loadGuestDataFromLocal(): {
  profile: UserProfile;
  notebooks: Notebook[];
  pagesByNotebook: Record<string, NotebookPage[]>;
} {
  if (typeof window !== 'undefined') {
    try {
      const raw =
        localStorage.getItem(GUEST_STORAGE_KEY) ||
        localStorage.getItem(LEGACY_LOCAL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.notebooks) && parsed.pagesByNotebook) {
          return {
            profile: { ...DEFAULT_PROFILE, ...(parsed.profile || {}), uid: 'local-writer' } as UserProfile,
            notebooks: parsed.notebooks as Notebook[],
            pagesByNotebook: parsed.pagesByNotebook as Record<string, NotebookPage[]>,
          };
        }
      }
    } catch {
      // fallback to starter data
    }
  }
  const starter = createSampleStarterData('local-writer');
  return {
    profile: DEFAULT_PROFILE,
    notebooks: starter.notebooks,
    pagesByNotebook: starter.pagesByNotebook,
  };
}

function loadUserCacheFromLocal(account: AuthAccount): {
  profile: UserProfile;
  notebooks: Notebook[];
  pagesByNotebook: Record<string, NotebookPage[]>;
  hasCache: boolean;
} {
  const fallbackProfile: UserProfile = {
    ...DEFAULT_PROFILE,
    uid: account.uid,
    displayName: account.displayName || account.email?.split('@')[0] || 'Study Writer',
  };
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(`daybook_user_cache_${account.uid}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.notebooks)) {
          const cleanNotebooks = (parsed.notebooks as Notebook[]).filter(
            (n) => !isSampleNotebookId(n.id) && !n.isSample,
          );
          return {
            profile: { ...fallbackProfile, ...(parsed.profile || {}), uid: account.uid } as UserProfile,
            notebooks: cleanNotebooks,
            pagesByNotebook: (parsed.pagesByNotebook || {}) as Record<string, NotebookPage[]>,
            hasCache: true,
          };
        }
      }
    } catch {
      // ignore malformed user cache
    }
  }
  return {
    profile: fallbackProfile,
    notebooks: [],
    pagesByNotebook: {},
    hasCache: false,
  };
}

export default function App() {
  // Synchronously hydrate cached auth + workspace on frame 1 so refreshes show the main interface immediately
  const initialCachedAuth = useMemo<AuthAccount | null>(() => getInitialAuthSnapshot(), []);

  const initialRoute = useMemo<ParsedAppRoute>(() => {
    if (typeof window === 'undefined') {
      return {
        viewMode: initialCachedAuth ? 'desk' : 'welcome',
        notebookId: null,
        pageNumber: 1,
        settingsOpen: false,
        settingsTab: 'appearance',
      };
    }
    return parseAppRouteFromUrl(
      window.location.pathname,
      window.location.search,
      true,
      Boolean(initialCachedAuth),
    );
  }, [initialCachedAuth]);

  const [viewMode, setViewMode] = useState<StudyViewMode>(initialRoute.viewMode);

  const [currentUser, setCurrentUser] = useState<AuthAccount | null>(initialCachedAuth);
  const [authResolved, setAuthResolved] = useState(false);
  const [feedResolved, setFeedResolved] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('saved');

  const initialData = useMemo(() => {
    if (initialCachedAuth) {
      return loadUserCacheFromLocal(initialCachedAuth);
    }
    return { ...loadGuestDataFromLocal(), hasCache: false };
  }, [initialCachedAuth]);

  const [profile, setProfile] = useState<UserProfile>(initialData.profile);
  const [notebooks, setNotebooks] = useState<Notebook[]>(initialData.notebooks);
  const [pagesByNotebook, setPagesByNotebook] = useState<Record<string, NotebookPage[]>>(
    initialData.pagesByNotebook,
  );

  // Notebook Lending passes
  const [loans, setLoans] = useState<NotebookLoan[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(LOANS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed as NotebookLoan[];
        }
      } catch {
        // ignore
      }
    }
    return [];
  });
  const [activeLoan, setActiveLoan] = useState<NotebookLoan | null>(null);
  const [lockedLoanNotebook, setLockedLoanNotebook] = useState<Notebook | null>(null);
  // Ephemeral in-memory holder for external borrowed notebooks: NEVER merged into personal workspace, localStorage, or cloud sync
  const [activeBorrowedRecord, setActiveBorrowedRecord] = useState<{
    loan: NotebookLoan;
    notebook: Notebook;
    pages: NotebookPage[];
  } | null>(null);

  // Social Platform State: Public Community Books, Writers, Active Public Reader Book & Voter ID
  const [publicNotebooks, setPublicNotebooks] = useState<PublicNotebookRecord[]>([]);
  const [publicWriters, setPublicWriters] = useState<PublicWriterProfile[]>([]);
  const [activePublicRecord, setActivePublicRecord] = useState<PublicNotebookRecord | null>(null);
  const [returnToProfileOnClose, setReturnToProfileOnClose] = useState(false);

  const currentVoterId = useMemo(
    () => getPersistentVoterId(currentUser?.uid),
    [currentUser?.uid],
  );

  const profileRef = useRef(profile);
  profileRef.current = profile;
  const notebooksRef = useRef(notebooks);
  notebooksRef.current = notebooks;
  const pagesRef = useRef(pagesByNotebook);
  pagesRef.current = pagesByNotebook;
  const loansRef = useRef(loans);
  loansRef.current = loans;
  const currentUserRef = useRef<AuthAccount | null>(currentUser);
  currentUserRef.current = currentUser;

  const [openedNotebookId, setOpenedNotebookId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const loanId = extractLoanIdFromLocation(window.location.pathname, window.location.search);
      if (loanId) {
        return null;
      }
      if (initialRoute.notebookId) {
        return initialRoute.notebookId;
      }
    }
    return null;
  });

  const [activeNotebookPage, setActiveNotebookPage] = useState<number>(initialRoute.pageNumber || 1);
  const [selectedArchivedId, setSelectedArchivedId] = useState<string | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Modals & Navigation Popovers
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showAppSettingsModal, setShowAppSettingsModal] = useState(initialRoute.settingsOpen);
  const [appSettingsInitialTab, setAppSettingsInitialTab] = useState<
    'appearance' | 'settings' | 'profile'
  >(initialRoute.settingsTab);
  const [settingsNotebookId, setSettingsNotebookId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [isProfileDropdownOpen, setIsProfileDropdownOpen] = useState(false);
  const profileDropdownRef = useRef<HTMLDivElement | null>(null);
  const [showHelpModal, setShowHelpModal] = useState(false);

  // Global Ctrl+K / Cmd+K shortcut for Study search + Escape & click-outside dismissal for Profile dropdown
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (viewMode === 'desk' || viewMode === 'bookshelf') {
          e.preventDefault();
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }
      } else if (e.key === 'Escape') {
        setIsProfileDropdownOpen(false);
        setShowHelpModal(false);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (
        isProfileDropdownOpen &&
        profileDropdownRef.current &&
        !profileDropdownRef.current.contains(e.target as Node)
      ) {
        setIsProfileDropdownOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [viewMode, isProfileDropdownOpen]);

  const refreshSocialCommunityFeed = useCallback(async () => {
    try {
      const feed = await fetchSocialCommunityFeed((seed) => {
        setPublicNotebooks(seed.publicNotebooks);
        setPublicWriters(seed.writers);
      });
      setPublicNotebooks(feed.publicNotebooks);
      setPublicWriters(feed.writers);
    } finally {
      setFeedResolved(true);
    }
  }, []);

  useEffect(() => {
    void refreshSocialCommunityFeed();
  }, [refreshSocialCommunityFeed]);

  useEffect(() => {
    if (showAppSettingsModal && appSettingsInitialTab === 'profile') {
      void refreshSocialCommunityFeed();
    }
  }, [showAppSettingsModal, appSettingsInitialTab, refreshSocialCommunityFeed]);

  // If reloaded directly onto /notebook/:publicBookId, match it once social feed resolves
  useEffect(() => {
    if (
      viewMode === 'notebook' &&
      openedNotebookId &&
      !activePublicRecord &&
      !activeBorrowedRecord &&
      !activeLoan &&
      !lockedLoanNotebook &&
      !notebooks.some((n) => n.id === openedNotebookId)
    ) {
      const match = publicNotebooks.find((r) => r.notebookId === openedNotebookId);
      if (match) {
        setActivePublicRecord(match);
      } else if (authResolved && feedResolved) {
        setOpenedNotebookId(null);
        setViewMode('desk');
      }
    }
  }, [
    viewMode,
    openedNotebookId,
    activePublicRecord,
    activeBorrowedRecord,
    activeLoan,
    lockedLoanNotebook,
    notebooks,
    publicNotebooks,
    authResolved,
    feedResolved,
  ]);

  const buildLockedLoanShell = useCallback((loan: NotebookLoan): Notebook => ({
    id: loan.notebookId,
    ownerId: 'loan-locked',
    title: loan.notebookTitle || 'Shared Notebook',
    description: '',
    notebookType: 'free',
    journalYear: new Date().getFullYear(),
    coverColor: '#524035',
    coverMaterial: 'linen',
    coverAccent: 'none',
    bindingStyle: 'hardcover',
    defaultPaperStyle: 'ruled',
    defaultPageColor: '#FAF6F0',
    defaultFontFamily: 'Caveat',
    pageCount: 0,
    lastOpenedPage: 1,
    lastViewedDate: '',
    archived: false,
    deskPositionX: 0,
    deskPositionZ: 0,
    deskRotationY: 0,
    bookmarkIds: [],
    createdAt: new Date(loan.createdAt || Date.now()).toISOString(),
    updatedAt: new Date().toISOString(),
  }), []);

  // Apply a server-backed shared loan payload strictly into ephemeral borrowed state
  // (NEVER mutating personal notebooks, pagesByNotebook, loans, localStorage, or cloud sync)
  const applySharedLoanPayload = useCallback((payload: SharedLoanPayload) => {
    if (!payload || !payload.loan || !payload.notebook) return;
    setActivePublicRecord(null);
    setLockedLoanNotebook(null);
    setActiveBorrowedRecord({
      loan: payload.loan,
      notebook: payload.notebook,
      pages: Array.isArray(payload.pages) ? payload.pages : [],
    });
    setActiveLoan(payload.loan);
    setOpenedNotebookId(payload.notebook.id);
    setActiveNotebookPage(1);
    setViewMode('notebook');
  }, []);

  // Fetch and validate a server-backed shared loan from the current URL (/l/<code> or ?loan=<id>)
  const loadSharedLoanFromCurrentUrl = useCallback(async (isCancelled?: () => boolean) => {
    if (typeof window === 'undefined') return;
    const loanId = extractLoanIdFromLocation(window.location.pathname, window.location.search);
    if (!loanId) return;

    const lockWithLoan = (loan: NotebookLoan) => {
      setActiveBorrowedRecord(null);
      setActivePublicRecord(null);
      setLockedLoanNotebook(buildLockedLoanShell(loan));
      setActiveLoan(loan);
      setOpenedNotebookId(loan.notebookId);
      setViewMode('notebook');
    };

    const buildMissingLoan = (): NotebookLoan => ({
      id: loanId,
      notebookId: `missing-${loanId}`,
      notebookTitle: 'Shared Notebook',
      recipientName: 'Reader',
      note: '',
      allowExportPdf: false,
      createdAt: Date.now() - 1000,
      expiresAt: Date.now() - 1000,
      revoked: true,
    });

    try {
      const res = await fetch(`/api/loans/${encodeURIComponent(loanId)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (isCancelled?.()) return;
      if (res.ok) {
        const serverPayload = (await res.json()) as SharedLoanPayload;
        if (serverPayload?.loan && serverPayload?.notebook) {
          applySharedLoanPayload(serverPayload);
          return;
        }
      } else if (res.status === 410) {
        const errPayload = (await res.json().catch(() => ({}))) as { loan?: NotebookLoan };
        const expiredLoan: NotebookLoan = errPayload.loan || {
          ...buildMissingLoan(),
          notebookId: `expired-${loanId}`,
        };
        lockWithLoan(expiredLoan);
        return;
      } else {
        lockWithLoan(buildMissingLoan());
        return;
      }
    } catch {
      // Offline fallback ONLY if the current user already owns this notebook locally
      if (isCancelled?.()) return;
      const localFound = loansRef.current.find((l) => l.id === loanId);
      const ownsNotebookLocally = Boolean(
        localFound && notebooksRef.current.some((n) => n.id === localFound.notebookId),
      );
      if (localFound && ownsNotebookLocally) {
        setActiveBorrowedRecord(null);
        setActivePublicRecord(null);
        if (!isLoanActive(localFound, Date.now())) {
          setLockedLoanNotebook(buildLockedLoanShell(localFound));
        } else {
          setLockedLoanNotebook(null);
        }
        setActiveLoan(localFound);
        setOpenedNotebookId(localFound.notebookId);
        setViewMode('notebook');
        return;
      }
      lockWithLoan(buildMissingLoan());
    }
  }, [applySharedLoanPayload, buildLockedLoanShell]);

  // Load server-backed shared loan on mount (/l/<code> or ?loan=<loanId>)
  useEffect(() => {
    let cancelled = false;
    void loadSharedLoanFromCurrentUrl(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [loadSharedLoanFromCurrentUrl]);

  // Live expiration & server-side revocation watchdog while reading an external borrowed book:
  // immediately purges lent pages from memory when the loan expires or is revoked by the owner.
  useEffect(() => {
    if (!activeBorrowedRecord) return;
    let cancelled = false;
    const currentLoan = activeBorrowedRecord.loan;

    const purgeAndLock = (nextLoan: NotebookLoan) => {
      if (cancelled) return;
      const lockedLoan: NotebookLoan = {
        ...nextLoan,
        allowExportPdf: false,
      };
      setActiveBorrowedRecord(null);
      setLockedLoanNotebook(buildLockedLoanShell(lockedLoan));
      setActiveLoan(lockedLoan);
    };

    const remainingMs = currentLoan.expiresAt - Date.now();
    if (remainingMs <= 0 || currentLoan.revoked) {
      purgeAndLock({ ...currentLoan, revoked: Boolean(currentLoan.revoked) });
      return;
    }

    const expiryTimer = window.setTimeout(() => {
      purgeAndLock(currentLoan);
    }, Math.min(remainingMs + 120, 2147483000));

    const revalidateLoan = async () => {
      if (cancelled) return;
      try {
        const res = await fetch(`/api/loans/${encodeURIComponent(currentLoan.id)}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (cancelled) return;
        if (res.status === 410 || res.status === 404) {
          const errPayload = (await res.json().catch(() => ({}))) as { loan?: NotebookLoan };
          purgeAndLock(
            errPayload.loan || {
              ...currentLoan,
              revoked: true,
              expiresAt: Math.min(currentLoan.expiresAt, Date.now() - 1000),
            },
          );
        }
      } catch {
        // Ignore transient offline hiccups; local expiry timer still enforces time limit
      }
    };

    const pollInterval = window.setInterval(() => {
      void revalidateLoan();
    }, 15000);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void revalidateLoan();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      window.clearTimeout(expiryTimer);
      window.clearInterval(pollInterval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [activeBorrowedRecord, buildLockedLoanShell]);

  // Persist Guest state ONLY when signed out; persist per-user cache when signed in
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (!currentUser) {
        if (profile.uid === 'local-writer') {
          localStorage.setItem(
            GUEST_STORAGE_KEY,
            JSON.stringify({
              profile,
              notebooks,
              pagesByNotebook,
            }),
          );
        }
      } else if (profile.uid === currentUser.uid) {
        // Avoid overwriting a non-empty per-user cache with an empty array before initial cloud sync completes
        if (!authResolved && notebooks.length === 0) return;
        localStorage.setItem(
          `daybook_user_cache_${currentUser.uid}`,
          JSON.stringify({
            profile,
            notebooks: notebooks.filter((n) => !isSampleNotebookId(n.id) && !n.isSample),
            pagesByNotebook,
          }),
        );
      }
    } catch {
      // storage quota guard
    }
  }, [currentUser, authResolved, profile, notebooks, pagesByNotebook]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(LOANS_STORAGE_KEY, JSON.stringify(loans));
    } catch {
      // storage quota guard
    }
  }, [loans]);

  // Dynamic URL Routing Synchronization (/welcome, /table, /shelf, /notebook/:id?page=N, /profile, /settings)
  const skipNextHistoryPushRef = useRef(false);
  const lastSyncedUrlRef = useRef<string>('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (extractLoanIdFromLocation(window.location.pathname, window.location.search)) return;
    // Never overwrite Supabase OAuth PKCE (?code=) or email confirmation (#access_token= / ?token_hash=)
    // callback parameters before Supabase finishes consuming them.
    const urlSearchParams = new URLSearchParams(window.location.search);
    const urlHashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const hasPendingSupabaseCallback =
      !authResolved &&
      Boolean(
        urlSearchParams.get('code') ||
          urlSearchParams.get('token_hash') ||
          urlSearchParams.get('error') ||
          urlSearchParams.get('error_description') ||
          urlHashParams.get('access_token') ||
          urlHashParams.get('refresh_token') ||
          urlHashParams.get('error') ||
          urlHashParams.get('error_description'),
      );
    if (hasPendingSupabaseCallback) return;
    // Do not overwrite /notebook/:id while waiting for cloud notebooks / public feed to finish loading
    const awaitingOpenedNotebook =
      viewMode === 'notebook' &&
      Boolean(openedNotebookId) &&
      !activePublicRecord &&
      !notebooks.some((n) => n.id === openedNotebookId) &&
      (!authResolved || !feedResolved);
    if (awaitingOpenedNotebook) return;

    const targetUrl = buildUrlForState({
      viewMode,
      openedNotebookId,
      pageNumber: activeNotebookPage,
      settingsOpen: showAppSettingsModal,
      settingsTab: appSettingsInitialTab,
    });

    try {
      localStorage.setItem(LAST_ROUTE_STORAGE_KEY, targetUrl);
    } catch {
      // ignore storage quota errors
    }

    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (currentFull !== targetUrl) {
      if (skipNextHistoryPushRef.current) {
        skipNextHistoryPushRef.current = false;
      } else {
        const sameResource =
          lastSyncedUrlRef.current &&
          lastSyncedUrlRef.current.split('?')[0] === targetUrl.split('?')[0];
        if (!lastSyncedUrlRef.current || sameResource) {
          window.history.replaceState({}, '', targetUrl);
        } else {
          window.history.pushState({}, '', targetUrl);
        }
      }
    }
    lastSyncedUrlRef.current = targetUrl;
  }, [
    viewMode,
    openedNotebookId,
    activeNotebookPage,
    showAppSettingsModal,
    appSettingsInitialTab,
    activePublicRecord,
    notebooks,
    authResolved,
    feedResolved,
  ]);

  // Browser Back / Forward navigation via popstate
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      if (extractLoanIdFromLocation(window.location.pathname, window.location.search)) {
        void loadSharedLoanFromCurrentUrl();
        return;
      }
      const parsed = parseAppRouteFromUrl(window.location.pathname, window.location.search, false);
      skipNextHistoryPushRef.current = true;
      setShowAppSettingsModal(parsed.settingsOpen);
      setAppSettingsInitialTab(parsed.settingsTab);
      if (parsed.viewMode === 'notebook' && parsed.notebookId) {
        setActiveBorrowedRecord(null);
        setActiveLoan(null);
        setLockedLoanNotebook(null);
        setOpenedNotebookId(parsed.notebookId);
        setActiveNotebookPage(parsed.pageNumber);
        setViewMode('notebook');
      } else {
        setActivePublicRecord(null);
        setActiveBorrowedRecord(null);
        setActiveLoan(null);
        setLockedLoanNotebook(null);
        setOpenedNotebookId(null);
        setViewMode(parsed.viewMode);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [loadSharedLoanFromCurrentUrl]);

  const authSyncRunIdRef = useRef(0);
  const lastCloudSyncedUidRef = useRef<string | null>(null);

  useEffect(() => {
    const unsub = subscribeToAuth(async (user, meta) => {
      const runId = ++authSyncRunIdRef.current;
      const prevUser = currentUserRef.current;

      if (!user) {
        // Never clear a cached authenticated UI until Firebase has genuinely finished checking its session
        if (!meta.resolved) return;

        lastCloudSyncedUidRef.current = null;
        if (prevUser) {
          setCurrentUser(null);
          const guestData = loadGuestDataFromLocal();
          setProfile(guestData.profile);
          setNotebooks(guestData.notebooks);
          setPagesByNotebook(guestData.pagesByNotebook);
          setActivePublicRecord(null);
          setActiveBorrowedRecord(null);
          setActiveLoan(null);
          setLockedLoanNotebook(null);
          setOpenedNotebookId((currId) => {
            if (currId && !guestData.notebooks.some((n) => n.id === currId)) {
              setViewMode('desk');
              return null;
            }
            return currId;
          });
        }
        setAuthResolved(true);
        return;
      }

      // Only update currentUser state when identity metadata actually changed to avoid unnecessary re-renders
      setCurrentUser((existing) => {
        if (
          existing &&
          existing.uid === user.uid &&
          existing.email === user.email &&
          existing.displayName === user.displayName &&
          existing.emailVerified === user.emailVerified &&
          existing.provider === user.provider
        ) {
          return existing;
        }
        return user;
      });
      setShowAuthModal(false);

      // Avoid duplicate cloud syncs if we already synced this exact account in this session
      if (lastCloudSyncedUidRef.current === user.uid) {
        setAuthResolved(true);
        return;
      }
      lastCloudSyncedUidRef.current = user.uid;

      const isSeamlessSameUserRestore = prevUser?.uid === user.uid;

      // If switching accounts (or signing in from guest), immediately hydrate per-user cache before cloud fetch
      if (!isSeamlessSameUserRestore) {
        const cached = loadUserCacheFromLocal(user);
        setProfile(cached.profile);
        if (cached.hasCache) {
          setNotebooks(cached.notebooks);
          setPagesByNotebook(cached.pagesByNotebook);
        }
      }

      try {
        const cloudProfile = await fetchOrCreateUserProfile(user, {
          ...profileRef.current,
          uid: user.uid,
          displayName:
            user.displayName ||
            (profileRef.current.displayName !== 'Study Writer'
              ? profileRef.current.displayName
              : user.email?.split('@')[0] || 'Study Writer'),
        });
        if (runId !== authSyncRunIdRef.current) return;
        setProfile(cloudProfile);

        const cloudData = await fetchUserNotebooksFromCloud(user.uid);
        if (runId !== authSyncRunIdRef.current) return;

        if (cloudData.notebooks.length > 0) {
          setNotebooks(cloudData.notebooks);
          setPagesByNotebook(cloudData.pagesByNotebook);
          if (cloudData.loans && cloudData.loans.length > 0) {
            setLoans(cloudData.loans);
          }
        } else {
          // Check per-user local cache first before falling back to an empty desk
          const cached = loadUserCacheFromLocal(user);
          if (cached.notebooks.length > 0) {
            setNotebooks(cached.notebooks);
            setPagesByNotebook(cached.pagesByNotebook);
            for (const nb of cached.notebooks) {
              if (runId !== authSyncRunIdRef.current) return;
              await upsertNotebookToCloud({ ...nb, ownerId: user.uid }, true);
              for (const pg of cached.pagesByNotebook[nb.id] || []) {
                if (runId !== authSyncRunIdRef.current) return;
                await upsertNotebookPageToCloud({ ...pg, ownerId: user.uid }, true);
              }
            }
          } else {
            // Signed-in users never inherit sample demo books; they get their own clean desk
            setNotebooks([]);
            setPagesByNotebook({});
          }
        }

        localStorage.setItem(ENTERED_STORAGE_KEY, 'true');
        setViewMode((prev) => (prev === 'welcome' ? 'desk' : prev));
        setSyncStatus('saved');
      } catch {
        if (runId !== authSyncRunIdRef.current) return;
        setSyncStatus('offline');
      } finally {
        if (runId === authSyncRunIdRef.current) {
          setAuthResolved(true);
        }
      }
    });
    return () => unsub();
  }, []);

  // Per-entity debounce map so saving a page never cancels a notebook or profile save
  const syncTimersMapRef = useRef<Map<string, number>>(new Map());
  const triggerCloudSync = useCallback((key: string, task: () => Promise<void>, immediate = false) => {
    if (!navigator.onLine) {
      setSyncStatus('offline');
      return;
    }
    setSyncStatus('saving');
    const existing = syncTimersMapRef.current.get(key);
    if (existing) {
      window.clearTimeout(existing);
    }
    if (immediate) {
      task()
        .then(() => setSyncStatus('saved'))
        .catch(() => setSyncStatus('error'));
      return;
    }
    const timerId = window.setTimeout(async () => {
      syncTimersMapRef.current.delete(key);
      try {
        await task();
        setSyncStatus('saved');
      } catch {
        setSyncStatus('error');
      }
    }, 180);
    syncTimersMapRef.current.set(key, timerId);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const oauthErr =
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error');
    if (oauthErr) {
      setAuthError(oauthErr);
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGooglePopup();
      localStorage.setItem(ENTERED_STORAGE_KEY, 'true');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In was cancelled or blocked.';
      setAuthError(
        msg.includes('popup-closed')
          ? 'Sign-in popup was closed before completing.'
          : msg,
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSendEmailCode = async (data: {
    email: string;
    password: string;
    displayName: string;
  }) => {
    setAuthError(null);
    return sendEmailSignupVerificationCode(data);
  };

  const handleVerifyEmailCode = async (data: { email: string; code: string }) => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await verifyEmailSignupCode(data);
      localStorage.setItem(ENTERED_STORAGE_KEY, 'true');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleEmailSignIn = async (data: { email: string; password: string }) => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithEmailPassword(data);
      localStorage.setItem(ENTERED_STORAGE_KEY, 'true');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleJustOpenStudyRoom = () => {
    localStorage.setItem(ENTERED_STORAGE_KEY, 'true');
    setViewMode('desk');
  };

  const handleSignOut = async () => {
    lastCloudSyncedUidRef.current = null;
    await signOutUser();
    setCurrentUser(null);
    const guestData = loadGuestDataFromLocal();
    setProfile(guestData.profile);
    setNotebooks(guestData.notebooks);
    setPagesByNotebook(guestData.pagesByNotebook);
    setActivePublicRecord(null);
    setActiveBorrowedRecord(null);
    setActiveLoan(null);
    setLockedLoanNotebook(null);
    if (openedNotebookId && !guestData.notebooks.some((n) => n.id === openedNotebookId)) {
      setOpenedNotebookId(null);
      setViewMode('desk');
    }
  };

  const promptSignInForAction = useCallback((message: string) => {
    setAuthError(message);
    setShowAuthModal(true);
  }, []);

  const handleUpdateProfile = (patch: Partial<UserProfile>) => {
    const next: UserProfile = {
      ...profileRef.current,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    profileRef.current = next;
    setProfile(next);

    if (currentUser) {
      triggerCloudSync(
        `profile:${currentUser.uid}`,
        () => saveUserProfileToCloud({ ...next, uid: currentUser.uid }),
        true,
      );
      if (
        patch.displayName !== undefined ||
        patch.avatarUrl !== undefined ||
        patch.bio !== undefined
      ) {
        void syncWriterProfileToSocial({ ...next, uid: currentUser.uid }).then(() => {
          void refreshSocialCommunityFeed();
        });
      }
    }
  };

  const handleToggleNotebookPublic = useCallback(
    async (notebookId: string, nextIsPublic: boolean) => {
      if (!currentUser) {
        promptSignInForAction('Please sign in to publish notebooks publicly.');
        return;
      }
      const targetNb = notebooksRef.current.find((n) => n.id === notebookId);
      if (!targetNb) return;

      const updatedNb: Notebook = {
        ...targetNb,
        ownerId: currentUser.uid,
        isPublic: nextIsPublic,
        authorName: profileRef.current.displayName || 'Study Writer',
        authorAvatarUrl: profileRef.current.avatarUrl,
        authorBio: profileRef.current.bio,
        updatedAt: new Date().toISOString(),
      };

      const nbPages = pagesRef.current[notebookId] || [];
      const res = await syncPublicNotebookToSocial({
        ownerUid: currentUser.uid,
        authorName: profileRef.current.displayName || 'Study Writer',
        authorAvatarUrl: profileRef.current.avatarUrl,
        authorBio: profileRef.current.bio,
        notebook: updatedNb,
        pages: nbPages,
      });

      if (res.authRequired) {
        promptSignInForAction('Please sign in to publish notebooks publicly.');
        return;
      }

      const nextNotebooks = notebooksRef.current.map((n) => (n.id === notebookId ? updatedNb : n));
      notebooksRef.current = nextNotebooks;
      setNotebooks(nextNotebooks);

      triggerCloudSync(
        `nb:${notebookId}`,
        () => upsertNotebookToCloud(updatedNb, false),
        true,
      );

      if (res.publicNotebooks) setPublicNotebooks(res.publicNotebooks);
      if (res.writers) setPublicWriters(res.writers);
    },
    [currentUser, promptSignInForAction, triggerCloudSync],
  );

  const handleToggleLikePublicBook = useCallback(
    async (notebookId: string) => {
      if (!currentUser) {
        promptSignInForAction('Please sign in to like public notebooks.');
        return;
      }
      const res = await togglePublicNotebookLike(notebookId, currentUser.uid);
      if (!res) return;
      if (res.authRequired) {
        promptSignInForAction('Please sign in to like public notebooks.');
        return;
      }
      if (res.publicNotebooks) setPublicNotebooks(res.publicNotebooks);
      if (res.writers) setPublicWriters(res.writers);

      // Update local notebook likesCount if it belongs to current user
      setNotebooks((prev) =>
        prev.map((nb) =>
          nb.id === notebookId
            ? { ...nb, likesCount: res.likesCount, likedBy: res.likedBy }
            : nb,
        ),
      );

      // Update activePublicRecord if currently reading this book
      setActivePublicRecord((prev) =>
        prev && prev.notebookId === notebookId
          ? {
              ...prev,
              likesCount: res.likesCount,
              likedBy: res.likedBy,
              notebook: {
                ...prev.notebook,
                likesCount: res.likesCount,
                likedBy: res.likedBy,
              },
            }
          : prev,
      );
    },
    [currentUser, promptSignInForAction],
  );

  const handleCreateNotebook = (data: {
    title: string;
    description: string;
    notebookType: NotebookType;
    journalYear: number;
    coverColor: string;
    coverMaterial: CoverMaterial;
    coverAccent: CoverAccent;
    bindingStyle: BindingStyle;
    defaultPaperStyle: PaperStyle;
    defaultPageColor?: string;
    defaultFontFamily?: string;
    coverElements?: Notebook['coverElements'];
    titleOffsetX?: number;
    titleOffsetY?: number;
    titleBgColor?: string;
    titleTextColor?: string;
    hideTitleBox?: boolean;
    isPublic?: boolean;
  }) => {
    if (data.isPublic && !currentUser) {
      promptSignInForAction('Please sign in to publish a public notebook.');
      return;
    }

    const nowIso = new Date().toISOString();
    const ownerId = currentUser?.uid || profileRef.current.uid;
    const nbId = `nb-${Date.now()}`;
    const firstPageId = `pg-${Date.now()}-1`;
    const todayStr = getLocalDateIso();
    const localNow = new Date();
    const dailyYear = data.journalYear || localNow.getFullYear();
    const dailyMonth = localNow.getMonth() + 1;
    const maxDay = new Date(dailyYear, dailyMonth, 0).getDate();
    const dailyDay = Math.min(localNow.getDate(), maxDay);
    const dailyInitialDate = `${dailyYear}-${String(dailyMonth).padStart(2, '0')}-${String(dailyDay).padStart(2, '0')}`;

    const newNotebook: Notebook = {
      id: nbId,
      ownerId,
      title: data.title,
      description: data.description,
      notebookType: data.notebookType,
      journalYear: data.journalYear,
      coverColor: data.coverColor,
      coverMaterial: data.coverMaterial,
      coverAccent: data.coverAccent,
      bindingStyle: data.bindingStyle,
      defaultPaperStyle: data.defaultPaperStyle,
      defaultPageColor: data.defaultPageColor || profileRef.current.defaultPageColor || '#FAF6F0',
      defaultFontFamily: data.defaultFontFamily || profileRef.current.defaultFontFamily || 'Caveat',
      coverElements: Array.isArray(data.coverElements) ? data.coverElements : [],
      titleOffsetX: data.titleOffsetX ?? 52,
      titleOffsetY: data.titleOffsetY ?? 42,
      ...(data.titleBgColor ? { titleBgColor: data.titleBgColor } : {}),
      ...(data.titleTextColor ? { titleTextColor: data.titleTextColor } : {}),
      hideTitleBox: Boolean(data.hideTitleBox),
      isPublic: Boolean(data.isPublic && currentUser),
      likesCount: 0,
      likedBy: [],
      authorName: profileRef.current.displayName || 'Study Writer',
      authorAvatarUrl: profileRef.current.avatarUrl,
      authorBio: profileRef.current.bio,
      pageCount: 1,
      lastOpenedPage: 1,
      lastViewedDate: data.notebookType === 'daily' ? dailyInitialDate : todayStr,
      archived: false,
      deskPositionX: 0,
      deskPositionZ: 0,
      deskRotationY: 0,
      bookmarkIds: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const firstPage: NotebookPage = {
      id: firstPageId,
      notebookId: nbId,
      ownerId,
      pageNumber: 1,
      entryDate: data.notebookType === 'daily' ? dailyInitialDate : todayStr,
      title: '',
      paperStyle: data.defaultPaperStyle,
      pageColor: data.defaultPageColor || profileRef.current.defaultPageColor || '#FAF6F0',
      bookmarkTitle: '',
      bookmarkColor: '',
      bookmarkStyle: 'none',
      textBlocks: [
        {
          id: `tb-${Date.now()}`,
          text: '',
          x: 7,
          y: 6,
          width: 86,
          fontFamily: data.defaultFontFamily || profileRef.current.defaultFontFamily || 'Caveat',
          fontSize: 25,
          color: profileRef.current.defaultPenColor || '#2C2623',
          underlined: false,
          align: 'left',
          layerOrder: 1,
          createdAt: Date.now(),
        },
      ],
      strokes: [],
      photos: [],
      wordCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const nextNotebooks = [...notebooksRef.current, newNotebook];
    notebooksRef.current = nextNotebooks;
    setNotebooks(nextNotebooks);

    const nextPagesByNotebook = { ...pagesRef.current, [nbId]: [firstPage] };
    pagesRef.current = nextPagesByNotebook;
    setPagesByNotebook(nextPagesByNotebook);

    setShowCreateModal(false);
    setViewMode('desk');

    if (newNotebook.isPublic && currentUser) {
      void syncPublicNotebookToSocial({
        ownerUid: currentUser.uid,
        authorName: profileRef.current.displayName || 'Study Writer',
        authorAvatarUrl: profileRef.current.avatarUrl,
        authorBio: profileRef.current.bio,
        notebook: newNotebook,
        pages: [firstPage],
      }).then((res) => {
        if (res.publicNotebooks) setPublicNotebooks(res.publicNotebooks);
        if (res.writers) setPublicWriters(res.writers);
      });
    }

    if (currentUser) {
      triggerCloudSync(
        `create-nb:${nbId}`,
        async () => {
          await upsertNotebookToCloud(newNotebook, true);
          await upsertNotebookPageToCloud(firstPage, true);
        },
        true,
      );
    }
  };

  const handleOpenNotebookById = (notebookId: string) => {
    const nb = notebooksRef.current.find((n) => n.id === notebookId);
    const totalPages = (pagesRef.current[notebookId] || []).length;
    soundEngine.playBookOpen(profile.soundEnabled, profile.soundVolume);
    setActivePublicRecord(null);
    setActiveBorrowedRecord(null);
    setActiveLoan(null);
    setLockedLoanNotebook(null);
    setOpenedNotebookId(notebookId);
    setActiveNotebookPage(clampPageNumber(nb?.lastOpenedPage || 1, totalPages || 1));
    setIsMobileSidebarOpen(false);
    setViewMode('notebook');
  };

  const handleUpdateNotebookMeta = useCallback(
    (notebookId: string, patch: Partial<Notebook>) => {
      if (patch.isPublic === true && !currentUser) {
        promptSignInForAction('Please sign in to publish notebooks publicly.');
        return;
      }

      const existingNb = notebooksRef.current.find((nb) => nb.id === notebookId);
      if (!existingNb) return;

      const updatedNotebook: Notebook = {
        ...existingNb,
        ...patch,
        ownerId: currentUser?.uid || existingNb.ownerId,
        updatedAt: new Date().toISOString(),
      };

      const nextNotebooks = notebooksRef.current.map((nb) =>
        nb.id === notebookId ? updatedNotebook : nb,
      );
      notebooksRef.current = nextNotebooks;
      setNotebooks(nextNotebooks);

      if (currentUser) {
        triggerCloudSync(
          `nb:${notebookId}`,
          () => upsertNotebookToCloud(updatedNotebook, false),
          true,
        );
      }

      let updatedPagesForSocial = pagesRef.current[notebookId] || [];
      if (patch.defaultPageColor) {
        const nextPageColor = patch.defaultPageColor;
        const existingPages = pagesRef.current[notebookId] || [];
        const nextPages = existingPages.map((pg) => ({
          ...pg,
          pageColor: nextPageColor,
          ownerId: currentUser?.uid || pg.ownerId,
          updatedAt: new Date().toISOString(),
        }));
        updatedPagesForSocial = nextPages;
        const nextPagesMap = { ...pagesRef.current, [notebookId]: nextPages };
        pagesRef.current = nextPagesMap;
        setPagesByNotebook(nextPagesMap);

        if (currentUser) {
          for (const nextPg of nextPages) {
            triggerCloudSync(`page:${nextPg.id}`, () => upsertNotebookPageToCloud(nextPg, false));
          }
        }
      }

      if (currentUser && (patch.isPublic !== undefined || updatedNotebook.isPublic)) {
        const mergedNb: Notebook = {
          ...updatedNotebook,
          authorName: profileRef.current.displayName || 'Study Writer',
          authorAvatarUrl: profileRef.current.avatarUrl,
          authorBio: profileRef.current.bio,
        };
        void syncPublicNotebookToSocial({
          ownerUid: currentUser.uid,
          authorName: profileRef.current.displayName || 'Study Writer',
          authorAvatarUrl: profileRef.current.avatarUrl,
          authorBio: profileRef.current.bio,
          notebook: mergedNb,
          pages: updatedPagesForSocial,
        }).then((res) => {
          if (res.publicNotebooks) setPublicNotebooks(res.publicNotebooks);
          if (res.writers) setPublicWriters(res.writers);
        });
      }
    },
    [currentUser, promptSignInForAction, triggerCloudSync],
  );

  const handleUpdatePage = useCallback(
    (notebookId: string, updatedPage: NotebookPage) => {
      const list = pagesRef.current[notebookId] || [];
      const normalizedPage: NotebookPage = {
        ...updatedPage,
        ownerId: currentUser?.uid || updatedPage.ownerId,
      };
      const nextList = list.map((p) => (p.id === normalizedPage.id ? normalizedPage : p));
      const nextPagesMap = { ...pagesRef.current, [notebookId]: nextList };
      pagesRef.current = nextPagesMap;
      setPagesByNotebook(nextPagesMap);

      const bookmarkIds = nextList
        .filter((p) => Boolean(p.bookmarkStyle && p.bookmarkStyle !== 'none'))
        .map((p) => p.id);

      const existingNb = notebooksRef.current.find((n) => n.id === notebookId);
      let updatedNb: Notebook | null = null;
      if (existingNb) {
        updatedNb = {
          ...existingNb,
          bookmarkIds,
          pageCount: nextList.length,
          updatedAt: new Date().toISOString(),
        };
        const nextNotebooks = notebooksRef.current.map((n) =>
          n.id === notebookId ? updatedNb! : n,
        );
        notebooksRef.current = nextNotebooks;
        setNotebooks(nextNotebooks);
      }

      if (currentUser) {
        if (updatedNb) {
          const nbSnapshot = updatedNb;
          triggerCloudSync(`nb:${notebookId}`, () => upsertNotebookToCloud(nbSnapshot, false));
        }
        triggerCloudSync(`page:${normalizedPage.id}`, () =>
          upsertNotebookPageToCloud(normalizedPage, false),
        );
      }
    },
    [currentUser, triggerCloudSync],
  );

  const handleAddPageToNotebook = useCallback(
    (notebookId: string, entryDate = ''): NotebookPage => {
      const nb = notebooksRef.current.find((n) => n.id === notebookId);
      const existingPages = pagesRef.current[notebookId] || [];
      const nextNum = existingPages.length + 1;
      const nowIso = new Date().toISOString();
      const todayStr = getLocalDateIso();

      const newPage: NotebookPage = {
        id: `pg-${Date.now()}-${nextNum}`,
        notebookId,
        ownerId: currentUser?.uid || profileRef.current.uid,
        pageNumber: nextNum,
        entryDate: entryDate || todayStr,
        title: '',
        paperStyle: nb?.defaultPaperStyle || 'ruled',
        pageColor: nb?.defaultPageColor || '#FAF6F0',
        bookmarkTitle: '',
        bookmarkColor: '',
        bookmarkStyle: 'none',
        textBlocks: [
          {
            id: `tb-${Date.now()}`,
            text: '',
            x: 7,
            y: 6,
            width: 86,
            fontFamily: nb?.defaultFontFamily || 'Caveat',
            fontSize: 25,
            color: profileRef.current.defaultPenColor || '#2C2623',
            underlined: false,
            align: 'left',
            layerOrder: 1,
            createdAt: Date.now(),
          },
        ],
        strokes: [],
        photos: [],
        wordCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const updatedList = [...existingPages, newPage];
      const nextPagesMap = { ...pagesRef.current, [notebookId]: updatedList };
      pagesRef.current = nextPagesMap;
      setPagesByNotebook(nextPagesMap);

      handleUpdateNotebookMeta(notebookId, {
        pageCount: updatedList.length,
        lastOpenedPage: nextNum,
        lastViewedDate: entryDate || nb?.lastViewedDate || todayStr,
      });

      if (currentUser) {
        triggerCloudSync(`page:${newPage.id}`, () => upsertNotebookPageToCloud(newPage, true), true);
      }

      return newPage;
    },
    [currentUser, handleUpdateNotebookMeta, triggerCloudSync],
  );

  const handleDeletePageFromNotebook = useCallback(
    (notebookId: string, pageId: string) => {
      const existing = pagesRef.current[notebookId] || [];
      if (existing.length <= 1) return;
      const deletedPage = existing.find((p) => p.id === pageId);
      const filtered = existing
        .filter((p) => p.id !== pageId)
        .map((p, idx) => ({ ...p, pageNumber: idx + 1 }));

      const nextPageNum = clampPageNumber(
        deletedPage ? Math.min(deletedPage.pageNumber, filtered.length) : 1,
        filtered.length,
      );

      const nextPagesMap = { ...pagesRef.current, [notebookId]: filtered };
      pagesRef.current = nextPagesMap;
      setPagesByNotebook(nextPagesMap);
      setActiveNotebookPage(nextPageNum);

      handleUpdateNotebookMeta(notebookId, {
        pageCount: filtered.length,
        lastOpenedPage: nextPageNum,
      });

      if (currentUser) {
        triggerCloudSync(
          `del-page:${pageId}`,
          () => deleteNotebookPageFromCloud(notebookId, pageId, filtered),
          true,
        );
      }
    },
    [currentUser, handleUpdateNotebookMeta, triggerCloudSync],
  );

  const handleDeleteEntireNotebook = (notebookId: string) => {
    const targetNb = notebooksRef.current.find((n) => n.id === notebookId);
    const pageIds = (pagesRef.current[notebookId] || []).map((p) => p.id);
    const nextNotebooks = notebooksRef.current.filter((n) => n.id !== notebookId);
    notebooksRef.current = nextNotebooks;
    setNotebooks(nextNotebooks);

    const nextPages = { ...pagesRef.current };
    delete nextPages[notebookId];
    pagesRef.current = nextPages;
    setPagesByNotebook(nextPages);

    if (openedNotebookId === notebookId) {
      setOpenedNotebookId(null);
      setViewMode('desk');
    }
    if (selectedArchivedId === notebookId) {
      setSelectedArchivedId(null);
    }
    setSettingsNotebookId(null);

    if (targetNb?.isPublic && currentUser) {
      void syncPublicNotebookToSocial({
        ownerUid: currentUser.uid,
        authorName: profileRef.current.displayName || 'Study Writer',
        notebook: { ...targetNb, isPublic: false },
        pages: [],
      }).then((res) => {
        if (res.publicNotebooks) setPublicNotebooks(res.publicNotebooks);
        if (res.writers) setPublicWriters(res.writers);
      });
    }

    if (currentUser) {
      triggerCloudSync(
        `del-nb:${notebookId}`,
        () => deleteNotebookFromCloud(notebookId, pageIds, currentUser.uid),
        true,
      );
    }
  };

  // Lending handlers (server-backed, authenticated owner-only)
  const handleCreateLoan = useCallback(
    async (loan: NotebookLoan): Promise<boolean> => {
      if (!currentUser) {
        promptSignInForAction('Please sign in to lend or share notebooks.');
        return false;
      }
      const nb = notebooksRef.current.find((n) => n.id === loan.notebookId);
      const nbPages = pagesRef.current[loan.notebookId] || [];
      if (!nb) return false;

      const serverRes = await createLoanOnServer({
        loan,
        notebook: nb,
        pages: nbPages,
      });
      if (serverRes.authRequired) {
        promptSignInForAction('Please sign in to lend or share notebooks.');
        return false;
      }
      if (!serverRes.ok) {
        return false;
      }

      const next = [loan, ...loansRef.current];
      loansRef.current = next;
      setLoans(next);
      saveUserLoansToCloud(currentUser.uid, next).catch(() => {});
      return true;
    },
    [currentUser, promptSignInForAction],
  );

  const handleRevokeLoan = useCallback(
    (loanId: string) => {
      if (!currentUser) {
        promptSignInForAction('Please sign in to manage notebook loans.');
        return;
      }
      const next = loansRef.current.map((l) => (l.id === loanId ? { ...l, revoked: true } : l));
      loansRef.current = next;
      setLoans(next);
      setActiveLoan((prev) => (prev && prev.id === loanId ? { ...prev, revoked: true } : prev));
      saveUserLoansToCloud(currentUser.uid, next).catch(() => {});
      void revokeLoanOnServer(loanId);
    },
    [currentUser, promptSignInForAction],
  );

  const handleDeleteLoan = useCallback(
    (loanId: string) => {
      if (!currentUser) {
        promptSignInForAction('Please sign in to manage notebook loans.');
        return;
      }
      const next = loansRef.current.filter((l) => l.id !== loanId);
      loansRef.current = next;
      setLoans(next);
      setActiveLoan((prev) => (prev && prev.id === loanId ? null : prev));
      saveUserLoansToCloud(currentUser.uid, next).catch(() => {});
      void deleteLoanOnServer(loanId);
    },
    [currentUser, promptSignInForAction],
  );

  const handleClearInactiveLoans = useCallback(() => {
    if (!currentUser) {
      promptSignInForAction('Please sign in to manage notebook loans.');
      return;
    }
    const nowMs = Date.now();
    const prev = loansRef.current;
    const inactive = prev.filter((l) => !isLoanActive(l, nowMs));
    const activeOnly = prev.filter((l) => isLoanActive(l, nowMs));
    loansRef.current = activeOnly;
    setLoans(activeOnly);
    for (const item of inactive) {
      void deleteLoanOnServer(item.id);
    }
    saveUserLoansToCloud(currentUser.uid, activeOnly).catch(() => {});
  }, [currentUser, promptSignInForAction]);

  const handleCopyLoanShareUrl = useCallback((loan: NotebookLoan) => {
    const shareUrl = buildServerLoanShareUrl(
      window.location.origin,
      window.location.pathname,
      loan.id,
    );
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
  }, []);

  const openGeneralSettingsModal = (
    tab: 'appearance' | 'settings' | 'profile' = 'appearance',
  ) => {
    if (tab === 'profile') {
      void refreshSocialCommunityFeed();
    }
    setAppSettingsInitialTab(tab);
    setShowAppSettingsModal(true);
    setIsProfileDropdownOpen(false);
    setIsMobileSidebarOpen(false);
  };

  const activeNotebooks = useMemo(() => notebooks.filter((n) => !n.archived), [notebooks]);
  const archivedNotebooks = useMemo(() => notebooks.filter((n) => n.archived), [notebooks]);
  const filteredNotebooks = useMemo(
    () => filterNotebooksByQuery(notebooks, searchQuery),
    [notebooks, searchQuery],
  );

  const openedNotebook = useMemo(
    () =>
      activePublicRecord?.notebook ||
      activeBorrowedRecord?.notebook ||
      lockedLoanNotebook ||
      notebooks.find((n) => n.id === openedNotebookId) ||
      null,
    [activePublicRecord, activeBorrowedRecord, lockedLoanNotebook, notebooks, openedNotebookId],
  );
  const settingsNotebook = useMemo(
    () => notebooks.find((n) => n.id === settingsNotebookId) || null,
    [notebooks, settingsNotebookId],
  );

  const pal = getThemePalette(profile.theme);

  // 1. Welcome Cover Screen
  if (viewMode === 'welcome') {
    return (
      <WelcomeCoverScreen
        isSigningIn={isSigningIn}
        authError={authError}
        onSignInWithGoogle={handleGoogleSignIn}
        onSendEmailCode={handleSendEmailCode}
        onVerifyEmailCode={handleVerifyEmailCode}
        onSignInWithEmail={handleEmailSignIn}
        onJustOpenStudyRoom={handleJustOpenStudyRoom}
      />
    );
  }

  // 2. Open Notebook Reading & Writing Experience (A4 Physical Notebook View)
  if (viewMode === 'notebook' && openedNotebook) {
    const isExternalBorrowedSession = Boolean(activeBorrowedRecord || lockedLoanNotebook);
    const isExternalReadOnly = Boolean(isExternalBorrowedSession || activePublicRecord);
    const isOwnerPreview = isOwnerLoanPreviewSession({
      activeLoan,
      hasExternalBorrowedRecord: Boolean(activeBorrowedRecord),
      hasLockedLoanShell: Boolean(lockedLoanNotebook),
      ownedNotebookIds: notebooks.map((n) => n.id),
    });

    const nbPages = activePublicRecord
      ? activePublicRecord.pages
      : activeBorrowedRecord
        ? activeBorrowedRecord.pages
        : lockedLoanNotebook
          ? []
          : pagesByNotebook[openedNotebook.id] || [];
    const isLikedByCurrent =
      Boolean(activePublicRecord) &&
      Boolean(currentUser?.uid) &&
      Array.isArray(activePublicRecord?.likedBy) &&
      activePublicRecord!.likedBy.includes(currentUser!.uid);

    return (
      <>
        <NotebookSpreadView
          notebook={openedNotebook}
          pages={nbPages}
          initialPageNumber={activeNotebookPage}
          syncStatus={syncStatus}
          soundEnabled={profile.soundEnabled}
          soundVolume={profile.soundVolume}
          animationMode={profile.animationMode}
          theme={profile.theme}
          loans={isExternalReadOnly ? [] : loans}
          activeLoan={activeLoan}
          publicRecord={activePublicRecord}
          isLikedByCurrentUser={isLikedByCurrent}
          isSignedIn={Boolean(currentUser)}
          onRequireSignIn={promptSignInForAction}
          onToggleLikePublicBook={handleToggleLikePublicBook}
          onCreateLoan={isExternalReadOnly ? undefined : handleCreateLoan}
          onRevokeLoan={isExternalReadOnly ? undefined : handleRevokeLoan}
          onDeleteLoan={isExternalReadOnly ? undefined : handleDeleteLoan}
          onSelectActiveLoan={isOwnerPreview ? setActiveLoan : undefined}
          onPageNumberChange={(pgNum) => {
            setActiveNotebookPage(pgNum);
          }}
          onCloseNotebook={() => {
            const shouldReturnToProfile = returnToProfileOnClose;
            setActivePublicRecord(null);
            setActiveBorrowedRecord(null);
            setReturnToProfileOnClose(false);
            setActiveLoan(null);
            setLockedLoanNotebook(null);
            setOpenedNotebookId(null);
            if (extractLoanIdFromLocation(window.location.pathname, window.location.search)) {
              window.history.replaceState({}, '', '/table');
            }
            setViewMode(
              !isExternalBorrowedSession && openedNotebook.archived && !shouldReturnToProfile
                ? 'bookshelf'
                : 'desk',
            );
            if (shouldReturnToProfile) {
              setAppSettingsInitialTab('profile');
              setShowAppSettingsModal(true);
            }
          }}
          onOpenNotebookSettings={
            isExternalReadOnly ? () => {} : () => setSettingsNotebookId(openedNotebook.id)
          }
          onUpdateNotebookMeta={
            isExternalReadOnly
              ? () => {}
              : (patch) => handleUpdateNotebookMeta(openedNotebook.id, patch)
          }
          onUpdatePage={
            isExternalReadOnly
              ? () => {}
              : (updatedPage) => handleUpdatePage(openedNotebook.id, updatedPage)
          }
          onAddPage={
            isExternalReadOnly
              ? () => nbPages[0]
              : (entryDate) => handleAddPageToNotebook(openedNotebook.id, entryDate)
          }
          onDeletePage={
            isExternalReadOnly
              ? () => {}
              : (pageId) => handleDeletePageFromNotebook(openedNotebook.id, pageId)
          }
        />

        {!isExternalReadOnly && settingsNotebook && (
          <NotebookSettingsModal
            notebook={settingsNotebook}
            theme={profile.theme}
            onClose={() => setSettingsNotebookId(null)}
            onSave={(id, updates) => handleUpdateNotebookMeta(id, updates)}
            onDelete={(id) => handleDeleteEntireNotebook(id)}
          />
        )}

        <AuthChoiceModal
          isOpen={showAuthModal}
          theme={profile.theme}
          isSigningIn={isSigningIn}
          authError={authError}
          onClose={() => setShowAuthModal(false)}
          onSignInWithGoogle={handleGoogleSignIn}
          onSendEmailCode={handleSendEmailCode}
          onVerifyEmailCode={handleVerifyEmailCode}
          onSignInWithEmail={handleEmailSignIn}
        />
      </>
    );
  }

  // 3. Calm 2D Study Sanctuary (Writing Table or Archive Bookshelf)
  return (
    <div className={`relative w-full h-full overflow-hidden flex flex-col ${pal.backdropBg} ${pal.textPrimary}`}>
      {/* Top Bar */}
      <header
        className={`fixed top-0 left-0 right-0 z-30 flex items-center justify-between gap-3 px-3 sm:px-6 py-2.5 border-b transition-colors ${pal.modalHeaderBg} ${pal.border} ${pal.textPrimary}`}
      >
        {/* Left Zone: Wordmark + Mobile Sidebar Button */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            aria-label="Open Navigation Menu"
            onClick={() => setIsMobileSidebarOpen(true)}
            className="md:hidden p-2 rounded-lg border border-current/20 hover:bg-black/5 cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          <a
            href="#desk"
            data-testid="study-daybook-title"
            onClick={(e) => {
              e.preventDefault();
              setSelectedArchivedId(null);
              setViewMode('desk');
            }}
            className="text-xl sm:text-2xl font-bold tracking-tight whitespace-nowrap shrink-0 max-w-[54vw] sm:max-w-[260px] truncate"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {formatPersonalizedDaybookTitle(
              profile.displayName,
              Boolean(currentUser),
              currentUser?.email,
            )}
          </a>
        </div>

        {/* Center Zone: Segmented Table/Shelf Switcher + Book Search (Desktop md+) */}
        <div className="hidden md:flex items-center justify-center gap-3 flex-1 max-w-2xl min-w-0">
          <nav
            aria-label="Study Sanctuary Views"
            className={`flex items-center gap-1 p-1 rounded-full border ${pal.panelBg} ${pal.borderSubtle} shrink-0`}
          >
            <button
              type="button"
              onClick={() => {
                setSelectedArchivedId(null);
                setViewMode('desk');
              }}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                viewMode === 'desk'
                  ? `${pal.primaryBtn} shadow-xs`
                  : 'opacity-80 hover:opacity-100'
              }`}
            >
              Table ({activeNotebooks.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('bookshelf');
              }}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                viewMode === 'bookshelf'
                  ? `${pal.primaryBtn} shadow-xs`
                  : 'opacity-80 hover:opacity-100'
              }`}
            >
              Shelf ({archivedNotebooks.length})
            </button>
          </nav>

          {/* Search Books Input */}
          <div
            data-testid="study-search-wrapper"
            className={`relative flex items-center gap-2 px-3 py-1.5 rounded-full border ${pal.inputBg} ${pal.border} w-52 lg:w-64 transition-colors focus-within:ring-2 focus-within:ring-[#8A5A36]/35`}
          >
            <Search className="w-3.5 h-3.5 opacity-60 shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              data-testid="study-search-input"
              aria-label="Search books"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  if (searchQuery) {
                    setSearchQuery('');
                  } else {
                    e.currentTarget.blur();
                  }
                }
              }}
              placeholder="Search books..."
              className={`w-full min-w-0 bg-transparent text-xs ${pal.textPrimary} placeholder:opacity-55 focus:outline-none focus-visible:outline-none`}
            />
            {searchQuery ? (
              <button
                type="button"
                data-testid="study-search-clear-btn"
                aria-label="Clear search"
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                className="w-4 h-4 rounded-full flex items-center justify-center opacity-65 hover:opacity-100 cursor-pointer shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            ) : (
              <kbd className={`hidden lg:inline-block px-1.5 py-0.5 rounded border ${pal.borderSubtle} ${pal.panelBg} text-[10px] font-mono opacity-65 shrink-0`}>
                Ctrl K
              </kbd>
            )}
          </div>
        </div>

        {/* Right Zone: Sync, Login (if guest), Profile Dropdown, and Circular + Create */}
        <div className="flex items-center gap-2 shrink-0">
          <span
            className="hidden lg:flex items-center opacity-75 mr-0.5"
            title={syncStatus === 'saving' ? 'Saving' : 'Saved'}
          >
            {syncStatus === 'saving' ? (
              <Cloud className="w-4 h-4" />
            ) : (
              <Check className="w-4 h-4 text-emerald-700" />
            )}
          </span>

          {!currentUser && (
            <button
              type="button"
              data-testid="top-login-btn"
              onClick={() => {
                setAuthError(null);
                setShowAuthModal(true);
              }}
              aria-label="Login"
              title="Sign In"
              className={`px-3 py-1.5 min-h-[36px] rounded-full border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${pal.secondaryBtn}`}
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Login</span>
            </button>
          )}

          {/* Circular Profile Button & Dropdown Menu */}
          <div ref={profileDropdownRef} className="relative">
            <button
              type="button"
              data-testid="open-profile-tab-btn"
              onClick={() => setIsProfileDropdownOpen((prev) => !prev)}
              aria-label="Account & Settings menu"
              aria-expanded={isProfileDropdownOpen}
              aria-haspopup="menu"
              title={profile.displayName ? `${profile.displayName} — Account & Settings` : 'Account & Settings'}
              className={`w-9 h-9 rounded-full overflow-hidden border p-0 flex items-center justify-center shrink-0 transition-transform hover:scale-105 cursor-pointer ${pal.secondaryBtn}`}
            >
              {profile.avatarUrl ? (
                <img
                  src={profile.avatarUrl}
                  alt={profile.displayName || 'Profile'}
                  className="w-full h-full object-cover"
                />
              ) : currentUser ? (
                <span className="w-full h-full bg-[#524035] text-[#FAF6F0] text-xs font-bold flex items-center justify-center">
                  {(currentUser.email || profile.displayName || 'D')[0].toUpperCase()}
                </span>
              ) : (
                <UserIcon className="w-4 h-4" />
              )}
            </button>

            {isProfileDropdownOpen && (
              <div
                data-testid="profile-dropdown-menu"
                role="menu"
                aria-label="Profile & Settings menu"
                className={`absolute right-0 mt-2.5 w-64 rounded-[16px] border ${pal.modalBg} ${pal.border} ${pal.textPrimary} shadow-2xl overflow-hidden z-50`}
              >
                {/* Header: Avatar + Writer Name + Email */}
                <div className="px-4 py-3.5 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full overflow-hidden bg-[#524035] text-[#FAF6F0] flex items-center justify-center text-sm font-bold shrink-0 border border-black/15">
                    {profile.avatarUrl ? (
                      <img
                        src={profile.avatarUrl}
                        alt={profile.displayName || 'Profile'}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>
                        {(currentUser?.email || profile.displayName || 'D')[0].toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate">
                      {profile.displayName || 'Study Writer'}
                    </div>
                    <div className={`text-[11px] truncate ${pal.textSecondary}`}>
                      {currentUser?.email || 'Guest workspace'}
                    </div>
                  </div>
                </div>

                <div className={`border-t ${pal.borderSubtle}`} />

                {/* Navigation Items */}
                <div className="py-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="dropdown-my-profile-btn"
                    onClick={() => openGeneralSettingsModal('profile')}
                    className={`w-full px-4 py-2.5 text-xs font-medium flex items-center gap-3 hover:bg-black/5 transition-colors cursor-pointer text-left`}
                  >
                    <UserIcon className="w-4 h-4 opacity-75 shrink-0" />
                    <span>My Profile</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="dropdown-settings-btn"
                    onClick={() => openGeneralSettingsModal('settings')}
                    className={`w-full px-4 py-2.5 text-xs font-medium flex items-center gap-3 hover:bg-black/5 transition-colors cursor-pointer text-left`}
                  >
                    <Settings className="w-4 h-4 opacity-75 shrink-0" />
                    <span>Settings</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="dropdown-appearance-btn"
                    onClick={() => openGeneralSettingsModal('appearance')}
                    className={`w-full px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-3 hover:bg-black/5 transition-colors cursor-pointer text-left`}
                  >
                    <span className="flex items-center gap-3">
                      <Palette className="w-4 h-4 opacity-75 shrink-0" />
                      <span>Appearance</span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="dropdown-help-btn"
                    onClick={() => {
                      setIsProfileDropdownOpen(false);
                      setShowHelpModal(true);
                    }}
                    className={`w-full px-4 py-2.5 text-xs font-medium flex items-center gap-3 hover:bg-black/5 transition-colors cursor-pointer text-left`}
                  >
                    <HelpCircle className="w-4 h-4 opacity-75 shrink-0" />
                    <span>Help &amp; Support</span>
                  </button>
                </div>

                <div className={`border-t ${pal.borderSubtle}`} />

                <div className="py-1.5">
                  {currentUser ? (
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="dropdown-signout-btn"
                      onClick={() => {
                        setIsProfileDropdownOpen(false);
                        void handleSignOut();
                      }}
                      className="w-full px-4 py-2.5 text-xs font-semibold text-[#9C3D35] hover:bg-[#9C3D35]/10 flex items-center gap-3 transition-colors cursor-pointer text-left"
                    >
                      <LogOut className="w-4 h-4 shrink-0" />
                      <span>Sign Out</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="dropdown-signin-btn"
                      onClick={() => {
                        setIsProfileDropdownOpen(false);
                        setAuthError(null);
                        setShowAuthModal(true);
                      }}
                      className={`w-full px-4 py-2.5 text-xs font-semibold flex items-center gap-3 hover:bg-black/5 transition-colors cursor-pointer text-left`}
                    >
                      <LogIn className="w-4 h-4 opacity-80 shrink-0" />
                      <span>Sign In</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="new-notebook-top-btn"
            onClick={() => setShowCreateModal(true)}
            aria-label="New Notebook"
            title="New Notebook"
            className={`w-9 h-9 text-xs font-semibold rounded-full transition-transform hover:scale-105 shrink-0 cursor-pointer flex items-center justify-center shadow-xs ${pal.primaryBtn}`}
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Collapsible Mobile Sidebar Drawer (< 768px) */}
      {isMobileSidebarOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex md:hidden"
          onClick={() => setIsMobileSidebarOpen(false)}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            aria-label="Mobile Study Sanctuary Sidebar"
            className={`w-72 max-w-[85vw] h-full p-5 flex flex-col justify-between overflow-y-auto shadow-2xl border-r ${pal.modalBg} ${pal.border} ${pal.textPrimary}`}
          >
            <div className="space-y-5">
              <div className={`flex items-center justify-between pb-3 border-b ${pal.borderSubtle}`}>
                <span
                  className="text-2xl font-bold block truncate"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {formatPersonalizedDaybookTitle(
                    profile.displayName,
                    Boolean(currentUser),
                    currentUser?.email,
                  )}
                </span>
                <button
                  type="button"
                  aria-label="Close Sidebar Menu"
                  onClick={() => setIsMobileSidebarOpen(false)}
                  className={`p-1.5 rounded-lg ${pal.textSecondary} cursor-pointer`}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-1.5">
                <span className={`text-[10px] font-semibold uppercase tracking-wider ${pal.textMuted} block`}>
                  Views
                </span>
                {(
                  [
                    {
                      id: 'desk',
                      label: `Writing Table (${activeNotebooks.length})`,
                    },
                    {
                      id: 'bookshelf',
                      label: `Bookshelf (${archivedNotebooks.length})`,
                    },
                  ] as const
                ).map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => {
                      setSelectedArchivedId(null);
                      setViewMode(sc.id);
                      setIsMobileSidebarOpen(false);
                    }}
                    className={`w-full p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      viewMode === sc.id
                        ? `${pal.primaryBtn}`
                        : `${pal.cardBg} ${pal.textPrimary} ${pal.border}`
                    }`}
                  >
                    <div className="text-xs font-semibold">{sc.label}</div>
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                <span className={`text-[10px] font-semibold uppercase tracking-wider ${pal.textMuted} block`}>
                  Notebooks
                </span>
                <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
                  {notebooks.map((nb) => (
                    <button
                      key={nb.id}
                      type="button"
                      onClick={() => handleOpenNotebookById(nb.id)}
                      className={`w-full px-3 py-2 rounded-lg ${pal.cardBg} border ${pal.borderSubtle} text-xs flex items-center justify-between gap-2 cursor-pointer`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span
                          className="w-3 h-4 rounded-xs shrink-0 border border-black/20"
                          style={{ backgroundColor: nb.coverColor }}
                        />
                        <span className="font-medium truncate">{nb.title}</span>
                      </span>
                      <span className={`text-[10px] ${pal.textMuted} shrink-0`}>
                        {nb.archived ? 'Shelf' : 'Desk'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className={`pt-4 border-t ${pal.borderSubtle} space-y-2 text-xs`}>
              {!currentUser && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileSidebarOpen(false);
                    setAuthError(null);
                    setShowAuthModal(true);
                  }}
                  className={`w-full py-2 px-3 rounded-lg font-medium flex items-center justify-center gap-2 cursor-pointer ${pal.secondaryBtn}`}
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Login</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => openGeneralSettingsModal('profile')}
                className={`w-full py-2 px-3 rounded-lg font-medium flex items-center justify-center gap-2 cursor-pointer ${pal.primaryBtn}`}
              >
                <UserIcon className="w-3.5 h-3.5" />
                <span>My Profile</span>
              </button>
              <button
                type="button"
                onClick={() => openGeneralSettingsModal('settings')}
                className={`w-full py-2 px-3 rounded-lg font-medium flex items-center justify-center gap-2 cursor-pointer ${pal.secondaryBtn}`}
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Settings</span>
              </button>
              <button
                type="button"
                onClick={() => openGeneralSettingsModal('appearance')}
                className={`w-full py-2 px-3 rounded-lg font-medium flex items-center justify-center gap-2 cursor-pointer ${pal.secondaryBtn}`}
              >
                <Palette className="w-3.5 h-3.5" />
                <span>Appearance</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsMobileSidebarOpen(false);
                  setShowHelpModal(true);
                }}
                className={`w-full py-2 px-3 rounded-lg font-medium flex items-center justify-center gap-2 cursor-pointer ${pal.secondaryBtn}`}
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>Help &amp; Support</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main 2D Study Sanctuary */}
      <main className="w-full flex-1 overflow-hidden">
        <StudySanctuary2D
          viewMode={viewMode}
          notebooks={filteredNotebooks}
          tableStyle={profile.tableStyle}
          bookshelfStyle={profile.bookshelfStyle}
          theme={profile.theme}
          selectedArchivedId={selectedArchivedId}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onClearSearch={() => setSearchQuery('')}
          onSelectViewMode={(mode) => setViewMode(mode)}
          onOpenNotebook={handleOpenNotebookById}
          onCustomizeNotebook={(id) => setSettingsNotebookId(id)}
          onToggleArchiveNotebook={(id, archived) => {
            handleUpdateNotebookMeta(id, { archived });
          }}
          onSelectArchivedNotebook={(id) => setSelectedArchivedId(id)}
          onCreateNotebookClick={() => setShowCreateModal(true)}
          onClearSamples={() => {
            setNotebooks((prev) => prev.filter((n) => !n.isSample));
          }}
        />
      </main>

      {/* Create Notebook Modal */}
      <CreateNotebookModal
        isOpen={showCreateModal}
        theme={profile.theme}
        onClose={() => setShowCreateModal(false)}
        onCreate={handleCreateNotebook}
      />

      {/* Individual Notebook Studio & Settings Modal */}
      {settingsNotebook && (
        <NotebookSettingsModal
          notebook={settingsNotebook}
          theme={profile.theme}
          onClose={() => setSettingsNotebookId(null)}
          onSave={(id, updates) => handleUpdateNotebookMeta(id, updates)}
          onDelete={(id) => handleDeleteEntireNotebook(id)}
        />
      )}

      {/* Dedicated Study & Appearance Modal OR Full-Screen Social Platform Profile View */}
      <AppSettingsModal
        isOpen={showAppSettingsModal}
        initialTab={appSettingsInitialTab}
        profile={profile}
        userEmail={currentUser?.email || null}
        notebooks={notebooks}
        pagesByNotebook={pagesByNotebook}
        loans={loans}
        publicNotebooks={publicNotebooks}
        publicWriters={publicWriters}
        currentVoterId={currentVoterId}
        onClose={() => setShowAppSettingsModal(false)}
        onUpdateProfile={handleUpdateProfile}
        onToggleNotebookPublic={handleToggleNotebookPublic}
        onToggleLikePublicBook={handleToggleLikePublicBook}
        onOpenPublicNotebook={(record) => {
          setShowAppSettingsModal(false);
          setReturnToProfileOnClose(true);
          setActiveBorrowedRecord(null);
          setActiveLoan(null);
          setLockedLoanNotebook(null);
          setActivePublicRecord(record);
          setOpenedNotebookId(record.notebookId);
          setActiveNotebookPage(1);
          soundEngine.playBookOpen(profile.soundEnabled, profile.soundVolume);
          setViewMode('notebook');
        }}
        onOpenOwnNotebook={(nbId) => {
          setShowAppSettingsModal(false);
          setActivePublicRecord(null);
          setActiveBorrowedRecord(null);
          setActiveLoan(null);
          setLockedLoanNotebook(null);
          handleOpenNotebookById(nbId);
        }}
        onOpenLoginModal={() => {
          setAuthError(null);
          setShowAuthModal(true);
        }}
        onSignOut={handleSignOut}
        onRevokeLoan={handleRevokeLoan}
        onDeleteLoan={handleDeleteLoan}
        onClearInactiveLoans={handleClearInactiveLoans}
        onCopyLoanShareUrl={handleCopyLoanShareUrl}
        onOpenLoanNotebook={(loan) => {
          if (!notebooks.some((n) => n.id === loan.notebookId)) return;
          setShowAppSettingsModal(false);
          setActivePublicRecord(null);
          setActiveBorrowedRecord(null);
          setLockedLoanNotebook(null);
          setActiveLoan(loan);
          setOpenedNotebookId(loan.notebookId);
          setActiveNotebookPage(1);
          setViewMode('notebook');
        }}
      />

      {/* Auth Choice Modal (Google or Email Sign-In / Verified Sign-Up) */}
      <AuthChoiceModal
        isOpen={showAuthModal}
        theme={profile.theme}
        isSigningIn={isSigningIn}
        authError={authError}
        onClose={() => setShowAuthModal(false)}
        onSignInWithGoogle={handleGoogleSignIn}
        onSendEmailCode={handleSendEmailCode}
        onVerifyEmailCode={handleVerifyEmailCode}
        onSignInWithEmail={handleEmailSignIn}
      />

      {/* Help & Shortcuts Modal */}
      <HelpSupportModal
        isOpen={showHelpModal}
        theme={profile.theme}
        onClose={() => setShowHelpModal(false)}
      />
    </div>
  );
}
