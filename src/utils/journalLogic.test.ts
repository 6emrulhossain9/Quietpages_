import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOKSHELF_OPTIONS,
  buildPageWithDocumentState,
  calculateNotebookWordCount,
  calculatePageWordCount,
  clampCoverElement,
  clampPhotoTransform,
  clampShapeTransform,
  computeIntelligentDeskPositions,
  computeNotebookSpineThickness,
  countWordsInText,
  formatHandwrittenDate,
  formatLoanRemainingTime,
  getBookshelfThemeStyles,
  getCalendarDaysForMonth,
  getPageDocumentState,
  getTableSurfaceStyle,
  getThemePalette,
  isLoanActive,
  packShapesIntoTextBlocks,
  stripHtmlToPlainText,
  TABLE_OPTIONS,
  THEME_OPTIONS,
  unpackShapesFromTextBlocks,
} from './journalLogic';
import type {
  CoverElement,
  Notebook,
  NotebookLoan,
  NotebookPage,
  PlacedPhoto,
  PlacedShape,
} from '../types/journal';

test('countWordsInText and calculatePageWordCount count words accurately', () => {
  assert.equal(countWordsInText(''), 0);
  assert.equal(countWordsInText('   '), 0);
  assert.equal(countWordsInText('A Peaceful Day'), 3);
  assert.equal(countWordsInText('Today was such a calm day.\nLife feels brighter!'), 9);

  const pageWords = calculatePageWordCount({
    title: 'A Peaceful Day',
    textBlocks: [
      {
        id: 'tb1',
        text: 'Today was such a calm day.',
        x: 8,
        y: 14,
        width: 84,
        fontFamily: 'Caveat',
        fontSize: 24,
        color: '#2C2623',
        underlined: false,
        align: 'left',
        layerOrder: 1,
        createdAt: 1,
      },
      {
        id: 'tb2',
        text: 'Read a good book and enjoyed the little things.',
        x: 8,
        y: 35,
        width: 84,
        fontFamily: 'Caveat',
        fontSize: 24,
        color: '#3B4D7A',
        underlined: true,
        align: 'left',
        layerOrder: 2,
        createdAt: 2,
      },
    ],
  });
  assert.equal(pageWords, 3 + 6 + 9);

  const totalNotebookWords = calculateNotebookWordCount([
    { title: 'Entry One', textBlocks: [] },
    {
      title: 'Entry Two',
      textBlocks: [
        {
          id: 'tb3',
          text: 'Four words right here',
          x: 0,
          y: 0,
          width: 80,
          fontFamily: 'Caveat',
          fontSize: 22,
          color: '#000',
          underlined: false,
          align: 'left',
          layerOrder: 1,
          createdAt: 1,
        },
      ],
    },
  ]);
  assert.equal(totalNotebookWords, 2 + 2 + 4);
});

test('getPageDocumentState and buildPageWithDocumentState manage per-page document flow and rich HTML', () => {
  const page: NotebookPage = {
    id: 'p1',
    notebookId: 'nb1',
    ownerId: 'u1',
    pageNumber: 1,
    entryDate: '2026-11-10',
    title: 'Morning Notes',
    paperStyle: 'ruled',
    pageColor: '#FAF6F0',
    bookmarkTitle: '',
    bookmarkColor: '',
    bookmarkStyle: 'none',
    textBlocks: [
      {
        id: 'tb1',
        text: 'First paragraph.',
        x: 7,
        y: 12,
        width: 86,
        fontFamily: 'Dancing Script',
        fontSize: 26,
        color: '#3B4D7A',
        underlined: false,
        align: 'left',
        layerOrder: 1,
        createdAt: 1,
      },
      {
        id: 'tb2',
        text: 'Second paragraph.',
        x: 7,
        y: 30,
        width: 86,
        fontFamily: 'Dancing Script',
        fontSize: 26,
        color: '#3B4D7A',
        underlined: false,
        align: 'left',
        layerOrder: 2,
        createdAt: 2,
      },
    ],
    strokes: [],
    photos: [],
    wordCount: 6,
    createdAt: '',
    updatedAt: '',
  };

  const docState = getPageDocumentState(page);
  assert.equal(docState.text, 'First paragraph.\n\nSecond paragraph.');
  assert.equal(docState.fontFamily, 'Dancing Script');
  assert.equal(docState.color, '#3B4D7A');

  const updatedPage = buildPageWithDocumentState(page, {
    htmlContent:
      '<div><b>First</b> paragraph.</div><div><span style="color:#9E3B33">Highlighted</span> line.</div>',
    fontFamily: 'Kalam',
    color: '#48704C',
  });
  const roundTrip = getPageDocumentState(updatedPage);
  assert.equal(roundTrip.fontFamily, 'Kalam');
  assert.equal(roundTrip.color, '#48704C');
  assert.ok(roundTrip.htmlContent.includes('#9E3B33'));
  assert.equal(stripHtmlToPlainText(roundTrip.htmlContent), 'First paragraph.\nHighlighted line.');
  assert.equal(updatedPage.wordCount, 2 + 4);
});

test('clampCoverElement and loan expiration helpers enforce boundaries and timeframes', () => {
  const el: CoverElement = {
    id: 'ce-1',
    kind: 'text',
    x: 140,
    y: -20,
    width: 120,
    rotation: 85,
    text: 'Autumn 2026',
  };
  const clamped = clampCoverElement(el);
  assert.equal(clamped.x, 90);
  assert.equal(clamped.y, 10);
  assert.equal(clamped.width, 88);
  assert.equal(clamped.rotation, 45);

  const now = 1_700_000_000_000;
  const activeLoan: NotebookLoan = {
    id: 'loan-1',
    notebookId: 'nb-1',
    notebookTitle: 'My Journal',
    recipientName: 'Clara',
    allowExportPdf: false,
    createdAt: now - 60_000,
    expiresAt: now + 3_600_000,
    revoked: false,
  };
  assert.equal(isLoanActive(activeLoan, now), true);
  assert.equal(formatLoanRemainingTime(activeLoan.expiresAt, now), '1h 0m left');

  // After expiration
  assert.equal(isLoanActive(activeLoan, now + 3_600_001), false);
  assert.equal(formatLoanRemainingTime(activeLoan.expiresAt, now + 3_600_001), 'Expired');

  // When revoked early
  assert.equal(isLoanActive({ ...activeLoan, revoked: true }, now), false);
});

test('clampShapeTransform and packShapesIntoTextBlocks / unpackShapesFromTextBlocks round-trip shapes', () => {
  const rawShape: PlacedShape = {
    id: 'sh1',
    kind: 'rectangle',
    x: 120,
    y: -15,
    width: 150,
    height: 110,
    color: '#3B4D7A',
    fillColor: 'transparent',
    strokeWidth: 12,
    dashed: true,
    rotation: 380,
    layerOrder: 1,
    createdAt: 1,
  };
  const clamped = clampShapeTransform(rawShape);
  assert.ok(clamped.width <= 88 && clamped.width >= 4);
  assert.ok(clamped.height <= 84 && clamped.height >= 2);
  assert.ok(clamped.strokeWidth <= 8 && clamped.strokeWidth >= 1.5);
  assert.equal(clamped.rotation, 20);

  const packed = packShapesIntoTextBlocks([], [clamped]);
  assert.equal(packed.length, 1);
  assert.equal(calculatePageWordCount({ title: 'Title', textBlocks: packed }), 1);

  const unpacked = unpackShapesFromTextBlocks(packed);
  assert.equal(unpacked.textBlocks.length, 0);
  assert.equal(unpacked.shapes.length, 1);
  assert.equal(unpacked.shapes[0].id, 'sh1');
  assert.equal(unpacked.shapes[0].kind, 'rectangle');
});

test('formatHandwrittenDate formats ISO dates into readable handwritten labels', () => {
  assert.equal(formatHandwrittenDate(''), '');
  assert.equal(formatHandwrittenDate('2026-11-10'), 'Nov 10, 2026');
  assert.equal(formatHandwrittenDate('2026-01-05'), 'Jan 5, 2026');
  assert.equal(formatHandwrittenDate('Sunday Morning'), 'Sunday Morning');
});

test('computeNotebookSpineThickness increases monotonically with pageCount', () => {
  const thin = computeNotebookSpineThickness(2, 'spiral');
  const medium = computeNotebookSpineThickness(24, 'spiral');
  const thick = computeNotebookSpineThickness(80, 'spiral');
  assert.ok(thin < medium, `Expected ${thin} < ${medium}`);
  assert.ok(medium < thick, `Expected ${medium} < ${thick}`);

  const hardcover = computeNotebookSpineThickness(24, 'hardcover');
  const softcover = computeNotebookSpineThickness(24, 'softcover');
  assert.ok(hardcover > softcover, 'Hardcover should have thicker boards than softcover');
});

test('computeIntelligentDeskPositions prevents notebook collisions on the desk', () => {
  const makeNb = (id: string, archived = false): Notebook => ({
    id,
    ownerId: 'u1',
    title: `Notebook ${id}`,
    description: '',
    notebookType: 'free',
    journalYear: 2026,
    coverColor: '#D8CFC4',
    coverMaterial: 'linen',
    coverAccent: 'botanical',
    bindingStyle: 'spiral',
    defaultPaperStyle: 'ruled',
    defaultPageColor: '#FAF6F0',
    defaultFontFamily: 'Caveat',
    pageCount: 6,
    lastOpenedPage: 1,
    lastViewedDate: '',
    archived,
    deskPositionX: 0,
    deskPositionZ: 0,
    deskRotationY: 0,
    bookmarkIds: [],
    createdAt: '',
    updatedAt: '',
  });

  const positions = computeIntelligentDeskPositions([
    makeNb('n1'),
    makeNb('n2'),
    makeNb('n3'),
    makeNb('n4'),
    makeNb('n5', true),
  ]);

  assert.equal(positions.length, 4);
  for (let i = 0; i < positions.length; i++) {
    for (let j = i + 1; j < positions.length; j++) {
      const dist = Math.hypot(positions[i].x - positions[j].x, positions[i].z - positions[j].z);
      assert.ok(dist >= 1.4, `Notebooks ${i} and ${j} are too close: ${dist}`);
    }
  }
});

test('getCalendarDaysForMonth maps date-based entries to calendar cells', () => {
  const samplePage: NotebookPage = {
    id: 'p1',
    notebookId: 'nb1',
    ownerId: 'u1',
    pageNumber: 3,
    entryDate: '2026-11-08',
    title: 'A Peaceful Day',
    paperStyle: 'ruled',
    pageColor: '#FAF6F0',
    bookmarkTitle: '',
    bookmarkColor: '',
    bookmarkStyle: 'none',
    textBlocks: [],
    strokes: [],
    photos: [],
    wordCount: 42,
    createdAt: '',
    updatedAt: '',
  };

  const cells = getCalendarDaysForMonth(2026, 10, [samplePage]);
  assert.equal(cells.length, 42);
  const nov8 = cells.find((c) => c.dateStr === '2026-11-08');
  assert.ok(nov8);
  assert.equal(nov8.hasEntry, true);
  assert.equal(nov8.pageNumber, 3);
  assert.equal(nov8.entryTitle, 'A Peaceful Day');
});

test('clampPhotoTransform keeps freeform photos within safe page bounds and angle range', () => {
  const raw: PlacedPhoto = {
    id: 'ph1',
    dataUrl: 'data:image/png;base64,abc',
    caption: 'Sunset',
    x: 150,
    y: -20,
    width: 120,
    aspectRatio: 1.33,
    rotation: 545,
    hasBorder: true,
    hasTape: true,
    tapeColor: '#E6D7B9',
    layerOrder: 3,
    createdAt: 1,
  };
  const clamped = clampPhotoTransform(raw);
  assert.ok(clamped.width <= 78 && clamped.width >= 14);
  assert.ok(clamped.x >= 1 && clamped.x <= 96);
  assert.ok(clamped.y >= 2 && clamped.y <= 88);
  assert.ok(clamped.rotation >= -180 && clamped.rotation <= 180);
});

test('encodeLoanSharePayload, decodeLoanSharePayload, and buildMinimalPdfBinary work deterministically', async () => {
  const { encodeLoanSharePayload, decodeLoanSharePayload, buildMinimalPdfBinary } = await import(
    './journalLogic'
  );

  const loan: NotebookLoan = {
    id: 'loan-portable-1',
    notebookId: 'nb-shared-1',
    notebookTitle: 'Kyoto Field Notes',
    recipientName: 'Clara Vance',
    allowExportPdf: true,
    createdAt: 1_700_000_000_000,
    expiresAt: 1_700_086_400_000,
    revoked: false,
  };
  const nb: Notebook = {
    id: 'nb-shared-1',
    ownerId: 'u1',
    title: 'Kyoto Field Notes',
    description: 'Tea houses and moss gardens',
    notebookType: 'daily',
    journalYear: 2026,
    coverColor: '#7A8B7B',
    coverMaterial: 'linen',
    coverAccent: 'none',
    bindingStyle: 'hardcover',
    defaultPaperStyle: 'ruled',
    defaultPageColor: '#FAF6F0',
    defaultFontFamily: 'Caveat',
    pageCount: 1,
    lastOpenedPage: 1,
    lastViewedDate: '2026-11-10',
    archived: false,
    deskPositionX: 0,
    deskPositionZ: 0,
    deskRotationY: 0,
    bookmarkIds: [],
    createdAt: '',
    updatedAt: '',
  };
  const pg: NotebookPage = {
    id: 'p1',
    notebookId: 'nb-shared-1',
    ownerId: 'u1',
    pageNumber: 1,
    entryDate: '2026-11-10',
    title: 'Philosopher Path',
    paperStyle: 'ruled',
    pageColor: '#FAF6F0',
    bookmarkTitle: 'Favorite Walk',
    bookmarkColor: '#9C3D35',
    bookmarkStyle: 'satin',
    textBlocks: [],
    strokes: [],
    photos: [],
    wordCount: 2,
    createdAt: '',
    updatedAt: '',
  };

  const encoded = encodeLoanSharePayload({ loan, notebook: nb, pages: [pg] });
  assert.ok(encoded.length > 20);
  const decoded = decodeLoanSharePayload(encoded);
  assert.ok(decoded);
  assert.equal(decoded.loan.id, 'loan-portable-1');
  assert.equal(decoded.notebook.title, 'Kyoto Field Notes');
  assert.equal(decoded.pages.length, 1);
  assert.equal(decoded.pages[0].title, 'Philosopher Path');

  const pdfBytes = buildMinimalPdfBinary([
    { dataBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), widthPx: 794, heightPx: 1123 },
  ]);
  const pdfText = new TextDecoder().decode(pdfBytes);
  assert.ok(pdfText.startsWith('%PDF-1.4'));
  assert.ok(pdfText.includes('/Type /Catalog'));
  assert.ok(pdfText.trimEnd().endsWith('%%EOF'));
});

test('extractSummaryPageInput handles plain text, rich HTML, and sketch-only pages', async () => {
  const { extractSummaryPageInput } = await import('./journalLogic');
  const richOnlyPage: NotebookPage = {
    id: 'pg-rich',
    notebookId: 'nb1',
    ownerId: 'u1',
    pageNumber: 2,
    entryDate: '2026-11-12',
    title: 'Evening Tea',
    paperStyle: 'ruled',
    pageColor: '#FAF6F0',
    bookmarkTitle: '',
    bookmarkColor: '',
    bookmarkStyle: 'none',
    textBlocks: [
      {
        id: '__rich_html__',
        text: '<div><b>Warm tea</b> by the window.</div>',
        x: 0,
        y: 0,
        width: 80,
        fontFamily: 'Caveat',
        fontSize: 24,
        color: '#2C2623',
        underlined: false,
        align: 'left',
        layerOrder: 98,
        createdAt: 1,
      },
    ],
    strokes: [
      {
        id: 's1',
        instrument: 'fountain',
        color: '#2C2623',
        size: 3,
        opacity: 1,
        points: [{ x: 10, y: 10, pressure: 0.5 }],
        layerOrder: 1,
        createdAt: 1,
      },
    ],
    photos: [],
    wordCount: 5,
    createdAt: '',
    updatedAt: '',
  };

  const extracted = extractSummaryPageInput(richOnlyPage);
  assert.equal(extracted.pageNumber, 2);
  assert.equal(extracted.title, 'Evening Tea');
  assert.equal(extracted.textContent, 'Warm tea by the window.');
  assert.equal(extracted.strokeCount, 1);

  const visualPage: NotebookPage = {
    ...richOnlyPage,
    textBlocks: [],
    photos: [
      {
        id: 'ph1',
        dataUrl: 'data:image/jpeg;base64,abc',
        caption: 'Sunset',
        x: 10,
        y: 20,
        width: 40,
        aspectRatio: 1.33,
        rotation: 0,
        hasBorder: true,
        hasTape: false,
        tapeColor: '#E8D8BE',
        layerOrder: 2,
        createdAt: 1,
      },
    ],
  };
  const extractedVisual = extractSummaryPageInput(visualPage);
  assert.ok(extractedVisual.textContent.includes('1 photograph'));
});

test('all 6 themes, 6 table surfaces, and 6 bookshelf styles produce distinct visual styles', () => {
  assert.equal(THEME_OPTIONS.length, 6);
  assert.equal(TABLE_OPTIONS.length, 6);
  assert.equal(BOOKSHELF_OPTIONS.length, 6);

  const roomBgs = new Set(THEME_OPTIONS.map((t) => getThemePalette(t.id).studyRoomBg));
  const surroundBgs = new Set(THEME_OPTIONS.map((t) => getThemePalette(t.id).notebookSurroundBg));
  assert.equal(roomBgs.size, 6, 'Every theme must have a distinct studyRoomBg');
  assert.equal(surroundBgs.size, 6, 'Every theme must have a distinct notebookSurroundBg');

  assert.equal(getThemePalette('evening-study').isDark, true);
  assert.equal(getThemePalette('midnight-indigo').isDark, true);
  assert.equal(getThemePalette('warm-ivory').isDark, false);

  const tableColors = new Set(
    TABLE_OPTIONS.map((tb) => getTableSurfaceStyle(tb.id, false).surfaceStyle.backgroundColor),
  );
  assert.equal(tableColors.size, 6, 'Every table surface must have a distinct color/texture');

  const feltTable = getTableSurfaceStyle('banker-felt', false);
  assert.equal(feltTable.actionTextColor, '#F3F7F2');

  const shelfColors = new Set(
    BOOKSHELF_OPTIONS.map(
      (sh) => getBookshelfThemeStyles(sh.id, false).cabinetStyle.backgroundColor,
    ),
  );
  assert.equal(shelfColors.size, 6, 'Every bookshelf timber style must have a distinct background');

  const greenShelf = getBookshelfThemeStyles('heritage-green', false);
  assert.equal(greenShelf.cabinetStyle.color, '#F3F7F2');
});

test('polishSpokenTranscript cleans disfluencies, capitalizes sentences, and formats spoken punctuation', async () => {
  const { polishSpokenTranscript } = await import('./journalLogic');
  assert.equal(polishSpokenTranscript(''), '');
  assert.equal(
    polishSpokenTranscript('um today i walked by the river comma and i felt very calm'),
    'Today I walked by the river, and I felt very calm.',
  );
  assert.equal(
    polishSpokenTranscript("uh i'm grateful for the the quiet morning period it feels like a fresh start"),
    "I'm grateful for the quiet morning. It feels like a fresh start.",
  );
  assert.equal(
    polishSpokenTranscript("i've been reading a wonderful novel new paragraph the characters feel alive"),
    "I've been reading a wonderful novel\n\nThe characters feel alive.",
  );
});

test('toggleNotebookLikeState and computeWriterSocialStats manage likes and public/private counts', async () => {
  const { toggleNotebookLikeState, computeWriterSocialStats } = await import('./journalLogic');
  const first = toggleNotebookLikeState(['voter-a'], 'voter-b');
  assert.equal(first.liked, true);
  assert.equal(first.likesCount, 2);
  assert.deepEqual(first.likedBy, ['voter-a', 'voter-b']);

  const second = toggleNotebookLikeState(first.likedBy, 'voter-b');
  assert.equal(second.liked, false);
  assert.equal(second.likesCount, 1);
  assert.deepEqual(second.likedBy, ['voter-a']);

  const stats = computeWriterSocialStats(
    [
      {
        id: 'nb-pub',
        ownerId: 'u1',
        title: 'Public Poems',
        description: '',
        notebookType: 'free',
        journalYear: 2026,
        coverColor: '#7A8B7B',
        coverMaterial: 'linen',
        coverAccent: 'none',
        bindingStyle: 'hardcover',
        defaultPaperStyle: 'ruled',
        defaultPageColor: '#FAF6F0',
        defaultFontFamily: 'Caveat',
        pageCount: 1,
        lastOpenedPage: 1,
        lastViewedDate: '',
        archived: false,
        deskPositionX: 0,
        deskPositionZ: 0,
        deskRotationY: 0,
        bookmarkIds: [],
        isPublic: true,
        likesCount: 4,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'nb-priv',
        ownerId: 'u1',
        title: 'Private Diary',
        description: '',
        notebookType: 'daily',
        journalYear: 2026,
        coverColor: '#D8CFC4',
        coverMaterial: 'linen',
        coverAccent: 'none',
        bindingStyle: 'spiral',
        defaultPaperStyle: 'ruled',
        defaultPageColor: '#FAF6F0',
        defaultFontFamily: 'Caveat',
        pageCount: 1,
        lastOpenedPage: 1,
        lastViewedDate: '',
        archived: false,
        deskPositionX: 0,
        deskPositionZ: 0,
        deskRotationY: 0,
        bookmarkIds: [],
        isPublic: false,
        likesCount: 0,
        createdAt: '',
        updatedAt: '',
      },
    ],
    {
      'nb-pub': [
        {
          id: 'p1',
          notebookId: 'nb-pub',
          ownerId: 'u1',
          pageNumber: 1,
          entryDate: '2026-11-10',
          title: 'Autumn Wind',
          paperStyle: 'ruled',
          pageColor: '#FAF6F0',
          bookmarkTitle: '',
          bookmarkColor: '',
          bookmarkStyle: 'none',
          textBlocks: [
            {
              id: 'tb1',
              text: 'Golden leaves drift across the stone courtyard.',
              x: 7,
              y: 12,
              width: 86,
              fontFamily: 'Caveat',
              fontSize: 24,
              color: '#2C2623',
              underlined: false,
              align: 'left',
              layerOrder: 1,
              createdAt: 1,
            },
          ],
          strokes: [],
          photos: [],
          wordCount: 9,
          createdAt: '',
          updatedAt: '',
        },
      ],
    },
    { 'nb-pub': 7 },
  );

  assert.equal(stats.publicBooksCount, 1);
  assert.equal(stats.privateBooksCount, 1);
  assert.equal(stats.totalLikesReceived, 7);
  assert.equal(stats.totalPagesCount, 1);
  assert.equal(stats.totalWordsCount, 9);
});

test('computeNotebookSpineThickness supports top-bound and computeRadialRingLayout guarantees zero overlap', async () => {
  const { computeRadialRingLayout, computeRadialFanPositions } = await import('./journalLogic');
  const topBoundThin = computeNotebookSpineThickness(2, 'top-bound');
  const topBoundThick = computeNotebookSpineThickness(60, 'top-bound');
  assert.ok(topBoundThin > 0.05 && topBoundThick > topBoundThin);

  const layout = computeRadialRingLayout(900);
  assert.ok(layout.r2Radius - layout.r1Radius >= 66);
  assert.ok(layout.r3Radius - layout.r2Radius >= 64);

  // Simulate Ring 1 (6 spokes around circle) + Ring 2 (7 seamless shape items) + Ring 3 (11 seamless ink items)
  const r1Angles = [-90, -30, 30, 90, 150, 210];
  const r1Items = r1Angles.map((deg) => ({
    x: Math.cos((deg * Math.PI) / 180) * layout.r1Radius,
    y: Math.sin((deg * Math.PI) / 180) * layout.r1Radius,
    w: 48,
    h: 40,
  }));
  const r2Items = computeRadialFanPositions(
    -90,
    7,
    layout.r2Radius,
    layout.ring2AngularStepDeg,
  ).map((p) => ({ ...p, w: 50, h: 38 }));
  const r3Items = computeRadialFanPositions(
    -90,
    11,
    layout.r3Radius,
    layout.ring3AngularStepDeg,
  ).map((p) => ({ ...p, w: 46, h: 36 }));

  const assertNoOverlap = (
    listA: Array<{ x: number; y: number; w: number; h: number }>,
    listB: Array<{ x: number; y: number; w: number; h: number }>,
    sameList: boolean,
  ) => {
    for (let i = 0; i < listA.length; i++) {
      for (let j = sameList ? i + 1 : 0; j < listB.length; j++) {
        const dx = Math.abs(listA[i].x - listB[j].x);
        const dy = Math.abs(listA[i].y - listB[j].y);
        const minW = (listA[i].w + listB[j].w) / 2;
        const minH = (listA[i].h + listB[j].h) / 2;
        assert.ok(
          dx >= minW || dy >= minH,
          `Overlap detected between (${listA[i].x.toFixed(1)},${listA[i].y.toFixed(1)}) and (${listB[j].x.toFixed(1)},${listB[j].y.toFixed(1)})`,
        );
      }
    }
  };

  assertNoOverlap(r1Items, r1Items, true);
  assertNoOverlap(r2Items, r2Items, true);
  assertNoOverlap(r3Items, r3Items, true);
  assertNoOverlap(r1Items, r2Items, false);
  assertNoOverlap(r2Items, r3Items, false);
});

test('buildFactualSummaryFallback generates concrete, non-poetic summaries grounded in real page content', async () => {
  const { buildFactualSummaryFallback } = await import('./journalLogic');
  const summary = buildFactualSummaryFallback('Project Architecture', [
    {
      pageNumber: 1,
      entryDate: '2026-11-10',
      title: 'Database Migration',
      textContent: 'Migrated PostgreSQL schema and indexed user sessions for faster login lookups.',
      strokeCount: 0,
    },
    {
      pageNumber: 2,
      entryDate: '2026-11-12',
      title: 'API Caching',
      textContent: 'Configured Redis caching layer for database queries and verified cache invalidation.',
      strokeCount: 2,
    },
  ]);

  assert.ok(summary.overview.includes('Project Architecture'));
  assert.ok(summary.overview.includes('2 active pages'));
  assert.ok(summary.overview.includes('2026-11-10 to 2026-11-12'));
  assert.ok(!summary.overview.toLowerCase().includes('quiet reflection'));
  assert.ok(summary.themes.some((t) => t.toLowerCase() === 'database'));
  assert.equal(summary.highlights.length, 2);
  assert.ok(summary.highlights[0].note.includes('Database Migration'));
  assert.ok(summary.highlights[1].note.includes('API Caching'));
});

test('mergePublicNotebookFeeds merges Firestore and server records and excludes private removals', async () => {
  const { mergePublicNotebookFeeds } = await import('./journalLogic');
  const baseNb: Notebook = {
    id: 'nb-1',
    ownerId: 'u1',
    title: 'Field Notes',
    description: '',
    notebookType: 'free',
    journalYear: 2026,
    coverColor: '#7A8B7B',
    coverMaterial: 'linen',
    coverAccent: 'none',
    bindingStyle: 'top-bound',
    defaultPaperStyle: 'ruled',
    defaultPageColor: '#FAF6F0',
    defaultFontFamily: 'Caveat',
    titleBgColor: '#FAF7F2',
    titleTextColor: '#2C241E',
    pageCount: 1,
    lastOpenedPage: 1,
    lastViewedDate: '',
    archived: false,
    deskPositionX: 0,
    deskPositionZ: 0,
    deskRotationY: 0,
    bookmarkIds: [],
    isPublic: true,
    createdAt: '',
    updatedAt: '2026-11-10T00:00:00Z',
  };

  const merged = mergePublicNotebookFeeds(
    [
      {
        notebookId: 'nb-1',
        ownerUid: 'u1',
        authorName: 'Alice',
        likesCount: 1,
        likedBy: ['v1'],
        publishedAt: 1000,
        updatedAt: 2000,
        notebook: baseNb,
        pages: [],
      },
      {
        notebookId: 'nb-private',
        ownerUid: 'u1',
        authorName: 'Alice',
        likesCount: 0,
        likedBy: [],
        publishedAt: 1000,
        updatedAt: 2000,
        notebook: { ...baseNb, id: 'nb-private', isPublic: false },
        pages: [],
      },
    ],
    [
      {
        notebookId: 'nb-1',
        ownerUid: 'u1',
        authorName: 'Alice B.',
        likesCount: 2,
        likedBy: ['v1', 'v2'],
        publishedAt: 1000,
        updatedAt: 3000,
        notebook: { ...baseNb, title: 'Field Notes Revised' },
        pages: [],
      },
    ],
    new Set(['nb-private']),
  );

  assert.equal(merged.length, 1);
  assert.equal(merged[0].notebook.title, 'Field Notes Revised');
  assert.equal(merged[0].likesCount, 2);
  assert.deepEqual(merged[0].likedBy, ['v1', 'v2']);
});

test('formatPersonalizedDaybookTitle personalizes first name when signed in and falls back cleanly for guests', async () => {
  const { formatPersonalizedDaybookTitle } = await import('./journalLogic');
  assert.equal(formatPersonalizedDaybookTitle('Emrul Hasan', true, 'emrul@example.com'), "Emrul's Daybook");
  assert.equal(formatPersonalizedDaybookTitle('Daybook Writer', true, 'emrul.hasan@example.com'), "Emrul's Daybook");
  assert.equal(formatPersonalizedDaybookTitle('Emrul Hasan', false, 'emrul@example.com'), 'Daybook');
  assert.equal(formatPersonalizedDaybookTitle('', true, ''), 'Daybook');
});

test('extractRichLinesForPdf and stripHtmlToPlainText preserve interactive checklists and strikethrough lines', async () => {
  const { extractRichLinesForPdf, stripHtmlToPlainText } = await import('./journalLogic');
  const html =
    '<div class="daybook-check-item" data-checked="true"><input type="checkbox" class="daybook-checkbox" checked="checked"><span class="daybook-check-text">Pack camera</span></div>' +
    '<div class="daybook-check-item" data-checked="false"><input type="checkbox" class="daybook-checkbox"><span class="daybook-check-text">Charge batteries</span></div>' +
    '<div><s>Old route plan</s></div>';

  const lines = extractRichLinesForPdf(html);
  assert.equal(lines.length, 3);
  assert.deepEqual(lines[0], {
    text: 'Pack camera',
    isCheckbox: true,
    checked: true,
    strikethrough: true,
  });
  assert.deepEqual(lines[1], {
    text: 'Charge batteries',
    isCheckbox: true,
    checked: false,
    strikethrough: false,
  });
  assert.deepEqual(lines[2], {
    text: 'Old route plan',
    isCheckbox: false,
    checked: false,
    strikethrough: true,
  });

  const plain = stripHtmlToPlainText(html);
  assert.ok(plain.includes('[x] Pack camera'));
  assert.ok(plain.includes('[ ] Charge batteries'));
});

test('buildFactualSummaryFallback populates points, actionItems, and respects requested format', async () => {
  const { buildFactualSummaryFallback } = await import('./journalLogic');
  const result = buildFactualSummaryFallback(
    'Trip Prep',
    [
      {
        pageNumber: 1,
        entryDate: '2026-11-18',
        title: 'Packing',
        textContent: '[x] Book tickets\n[ ] Renew passport\nMeet at 8am',
        strokeCount: 0,
      },
    ],
    'actions',
  );
  assert.equal(result.format, 'actions');
  assert.ok(Array.isArray(result.points) && result.points.length >= 1);
  assert.ok(Array.isArray(result.actionItems) && result.actionItems.includes('Renew passport'));
});

test('6-item Format radial Ring 2 layout maintains zero overlap across all format buttons including Strike & Checklist', async () => {
  const { computeRadialRingLayout, computeRadialFanPositions } = await import('./journalLogic');
  const layout = computeRadialRingLayout(900);
  const formatRingItems = computeRadialFanPositions(
    -30,
    6,
    layout.r2Radius,
    layout.ring2AngularStepDeg,
  ).map((p) => ({ ...p, w: 50, h: 38 }));

  for (let i = 0; i < formatRingItems.length; i++) {
    for (let j = i + 1; j < formatRingItems.length; j++) {
      const dx = Math.abs(formatRingItems[i].x - formatRingItems[j].x);
      const dy = Math.abs(formatRingItems[i].y - formatRingItems[j].y);
      assert.ok(dx >= 50 || dy >= 38, `Format Ring 2 items ${i} and ${j} overlap`);
    }
  }
});

test('filterNotebooksByQuery filters notebooks case-insensitively by title and exposes 4 pastel highlight swatches', async () => {
  const { filterNotebooksByQuery, PAGE_HIGHLIGHT_SWATCHES } = await import('./journalLogic');
  const sample = [
    { id: '1', title: 'Kyoto Field Notes' },
    { id: '2', title: 'Daily Gratitude' },
    { id: '3', title: 'Field Sketchbook' },
  ];
  assert.equal(filterNotebooksByQuery(sample, '').length, 3);
  assert.equal(filterNotebooksByQuery(sample, '   ').length, 3);
  assert.deepEqual(
    filterNotebooksByQuery(sample, 'field').map((b) => b.id),
    ['1', '3'],
  );
  assert.deepEqual(
    filterNotebooksByQuery(sample, 'KYOTO').map((b) => b.id),
    ['1'],
  );
  assert.equal(filterNotebooksByQuery(sample, 'nonexistent').length, 0);
  assert.equal(PAGE_HIGHLIGHT_SWATCHES.length, 4);
});

test('extractPagePhotoSources extracts dataUrl, external url/src, and photoUrls in layerOrder', async () => {
  const { extractPagePhotoSources } = await import('./journalLogic');
  const extracted = extractPagePhotoSources({
    photos: [
      {
        id: 'ph-2',
        url: 'https://example.com/garden.jpg',
        caption: 'Garden',
        layerOrder: 5,
      },
      {
        id: 'ph-1',
        dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        caption: 'Morning',
        layerOrder: 2,
      },
    ],
    photoUrls: ['https://example.com/tea.png', 'https://example.com/garden.jpg'],
  });

  assert.equal(extracted.length, 3);
  assert.equal(extracted[0].id, 'ph-1');
  assert.equal(extracted[0].dataUrl, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==');
  assert.equal(extracted[1].dataUrl, 'https://example.com/tea.png');
  assert.equal(extracted[2].id, 'ph-2');
  assert.equal(extracted[2].dataUrl, 'https://example.com/garden.jpg');
});

test('parseStreamingSummaryText incrementally parses Bullet Points, Paragraph, and Action Items streams', async () => {
  const { parseStreamingSummaryText } = await import('./journalLogic');

  const pointsRes = parseStreamingSummaryText(
    '- Visited the Kyoto botanical conservatory.\n- Pressed three olive leaves.\nThemes: Botany, Kyoto, Travel\nPage 1: Recorded morning garden walk.',
    'points',
  );
  assert.equal(pointsRes.format, 'points');
  assert.deepEqual(pointsRes.points, [
    'Visited the Kyoto botanical conservatory.',
    'Pressed three olive leaves.',
  ]);
  assert.deepEqual(pointsRes.themes, ['Botany', 'Kyoto', 'Travel']);
  assert.deepEqual(pointsRes.highlights, [
    { pageNumber: 1, note: 'Recorded morning garden walk.' },
  ]);

  const paraRes = parseStreamingSummaryText(
    'Today focused on the morning conservatory visit and pressing olive leaves for the field notebook.\n\nThemes: Conservatory, Leaves\nPage 2: Sketched leaf veins.',
    'paragraph',
  );
  assert.equal(paraRes.format, 'paragraph');
  assert.equal(
    paraRes.overview,
    'Today focused on the morning conservatory visit and pressing olive leaves for the field notebook.',
  );
  assert.deepEqual(paraRes.themes, ['Conservatory', 'Leaves']);

  const actionsRes = parseStreamingSummaryText(
    '- [ ] Order archival mounting tape\n- [ ] Export illustrated field notes to PDF\nThemes: Supplies, Export',
    'actions',
  );
  assert.equal(actionsRes.format, 'actions');
  assert.deepEqual(actionsRes.actionItems, [
    'Order archival mounting tape',
    'Export illustrated field notes to PDF',
  ]);
});

test('sanitizeRichTextHtml strips scripts, event handlers, and unsafe CSS while preserving formatting', async () => {
  const { sanitizeRichTextHtml } = await import('./htmlSanitizer');

  const malicious =
    '<div><b>Safe</b> <script>window.__xss=1</script><img src=x onerror="alert(1)"><svg onload="alert(2)"></svg><span style="color: #2C2623; background-image: url(javascript:alert(3)); width: expression(alert(4))">Styled</span></div>';
  const cleaned = sanitizeRichTextHtml(malicious);
  assert.ok(cleaned.includes('<b>Safe</b>'));
  assert.ok(cleaned.includes('Styled'));
  assert.ok(!cleaned.toLowerCase().includes('<script'));
  assert.ok(!cleaned.toLowerCase().includes('onerror'));
  assert.ok(!cleaned.toLowerCase().includes('onload'));
  assert.ok(!cleaned.toLowerCase().includes('javascript:'));
  assert.ok(!cleaned.toLowerCase().includes('expression('));
  assert.ok(!cleaned.toLowerCase().includes('<svg'));
  assert.ok(!cleaned.toLowerCase().includes('<img'));

  const checkboxHtml =
    '<div class="daybook-check-item" data-checked="true"><input type="checkbox" class="daybook-checkbox" checked="checked" onclick="evil()"><span>Done</span></div>';
  const cleanedCheckbox = sanitizeRichTextHtml(checkboxHtml);
  assert.ok(cleanedCheckbox.includes('class="daybook-check-item"'));
  assert.ok(cleanedCheckbox.includes('data-checked="true"'));
  assert.ok(cleanedCheckbox.includes('type="checkbox"'));
  assert.ok(!cleanedCheckbox.toLowerCase().includes('onclick'));
});

test('calendar date validation, local ISO formatting, page clamping, and server-backed loan URLs', async () => {
  const {
    isValidCalendarDateIso,
    formatHandwrittenDate,
    getLocalDateIso,
    clampPageNumber,
    buildServerLoanShareUrl,
    generateShortLoanId,
    extractLoanIdFromLocation,
  } = await import('./journalLogic');

  assert.equal(isValidCalendarDateIso('2024-02-29'), true);
  assert.equal(isValidCalendarDateIso('2026-02-29'), false);
  assert.equal(isValidCalendarDateIso('2026-02-31'), false);
  assert.equal(isValidCalendarDateIso('2026-13-01'), false);
  assert.equal(isValidCalendarDateIso('2026-11-10'), true);
  assert.equal(formatHandwrittenDate('2026-02-31'), '2026-02-31');
  assert.notEqual(formatHandwrittenDate('2026-02-31'), 'Feb 31, 2026');
  assert.equal(formatHandwrittenDate('2026-11-10'), 'Nov 10, 2026');

  const localIso = getLocalDateIso(new Date(2026, 0, 5, 23, 59, 0));
  assert.equal(localIso, '2026-01-05');

  assert.equal(clampPageNumber(0, 4), 1);
  assert.equal(clampPageNumber(-3, 4), 1);
  assert.equal(clampPageNumber(5, 4), 4);
  assert.equal(clampPageNumber(2.9, 4), 2);
  assert.equal(clampPageNumber(Number.NaN, 4), 1);
  assert.equal(clampPageNumber(3, 0), 1);

  const shortId = generateShortLoanId(8);
  assert.match(shortId, /^[a-z2-9]{8}$/);
  const shareUrl = buildServerLoanShareUrl('https://quietpages.example', '/table', shortId);
  assert.equal(shareUrl, `https://quietpages.example/l/${shortId}`);
  assert.ok(!shareUrl.includes('#s='), 'Server-backed loan URL must never embed raw payload in #s=');
  assert.equal(extractLoanIdFromLocation(`/l/${shortId}`, ''), shortId);
  assert.equal(extractLoanIdFromLocation('/', `?loan=${shortId}`), shortId);
  assert.equal(extractLoanIdFromLocation('/table', ''), null);
});

test('canExportOrPrintNotebook and isOwnerLoanPreviewSession strictly isolate borrowed and public sessions', async () => {
  const { canExportOrPrintNotebook, isOwnerLoanPreviewSession } = await import('./journalLogic');

  // Owner editing/reading own notebook -> export/print allowed
  assert.equal(
    canExportOrPrintNotebook({
      isBorrowedSession: false,
      isBorrowedExpired: false,
      isPublicCommunityView: false,
      allowExportPdf: false,
    }),
    true,
  );

  // Public community book -> NEVER printable/exportable
  assert.equal(
    canExportOrPrintNotebook({
      isBorrowedSession: false,
      isBorrowedExpired: false,
      isPublicCommunityView: true,
      allowExportPdf: true,
    }),
    false,
  );

  // Active borrowed loan with PDF disabled -> NEVER printable/exportable
  assert.equal(
    canExportOrPrintNotebook({
      isBorrowedSession: true,
      isBorrowedExpired: false,
      isPublicCommunityView: false,
      allowExportPdf: false,
    }),
    false,
  );

  // Active borrowed loan with PDF explicitly enabled -> allowed while active
  assert.equal(
    canExportOrPrintNotebook({
      isBorrowedSession: true,
      isBorrowedExpired: false,
      isPublicCommunityView: false,
      allowExportPdf: true,
    }),
    true,
  );

  // Expired/revoked borrowed loan -> NEVER printable/exportable even if allowExportPdf was true
  assert.equal(
    canExportOrPrintNotebook({
      isBorrowedSession: true,
      isBorrowedExpired: true,
      isPublicCommunityView: false,
      allowExportPdf: true,
    }),
    false,
  );

  // External borrower opening a shared loan link -> NEVER treated as owner preview
  assert.equal(
    isOwnerLoanPreviewSession({
      activeLoan: { notebookId: 'nb-1' },
      hasExternalBorrowedRecord: true,
      hasLockedLoanShell: false,
      ownedNotebookIds: ['nb-1'],
    }),
    false,
  );

  // Locked/expired loan shell -> NEVER treated as owner preview
  assert.equal(
    isOwnerLoanPreviewSession({
      activeLoan: { notebookId: 'nb-1' },
      hasExternalBorrowedRecord: false,
      hasLockedLoanShell: true,
      ownedNotebookIds: ['nb-1'],
    }),
    false,
  );

  // Borrower whose workspace does NOT own the notebook -> NEVER treated as owner preview
  assert.equal(
    isOwnerLoanPreviewSession({
      activeLoan: { notebookId: 'nb-lender' },
      hasExternalBorrowedRecord: false,
      hasLockedLoanShell: false,
      ownedNotebookIds: ['nb-mine'],
    }),
    false,
  );

  // Signed-in owner previewing their own notebook from Settings/Lend modal -> owner preview allowed
  assert.equal(
    isOwnerLoanPreviewSession({
      activeLoan: { notebookId: 'nb-mine' },
      hasExternalBorrowedRecord: false,
      hasLockedLoanShell: false,
      ownedNotebookIds: ['nb-mine'],
    }),
    true,
  );
});

test('mergeSpeechTranscriptSegments deduplicates boundary repeats and computeVoiceWaveformBars maps symmetrical mic energy', async () => {
  const { mergeSpeechTranscriptSegments, computeVoiceWaveformBars } = await import(
    './journalLogic'
  );

  // Clean non-overlapping append
  assert.equal(
    mergeSpeechTranscriptSegments('Today was quiet', 'and the rain stopped'),
    'Today was quiet and the rain stopped',
  );

  // Deduplicates overlapping phrase emitted on SpeechRecognition restart
  assert.equal(
    mergeSpeechTranscriptSegments('I walked to the park', 'to the park at sunset'),
    'I walked to the park at sunset',
  );

  // Case & punctuation insensitive boundary overlap
  assert.equal(
    mergeSpeechTranscriptSegments('Hello world.', 'World is bright today'),
    'Hello world. is bright today',
  );

  // Empty inputs
  assert.equal(mergeSpeechTranscriptSegments('', 'Fresh thought'), 'Fresh thought');
  assert.equal(mergeSpeechTranscriptSegments('Existing thought', '   '), 'Existing thought');

  // Waveform mapping: silence yields calm low baseline and 0 energy
  const silentBins = new Uint8Array(64).fill(0);
  const silentWave = computeVoiceWaveformBars(silentBins, 9);
  assert.equal(silentWave.bars.length, 9);
  assert.equal(silentWave.energy, 0);
  assert.ok(silentWave.bars.every((b) => b >= 0.16 && b <= 0.3));

  // Active speech produces symmetrical bars with elevated center energy
  const activeBins = new Uint8Array(64).fill(180);
  const activeWave = computeVoiceWaveformBars(activeBins, 9);
  assert.equal(activeWave.bars.length, 9);
  assert.ok(activeWave.energy > 0.7);
  assert.equal(activeWave.bars[0], activeWave.bars[8]);
  assert.equal(activeWave.bars[1], activeWave.bars[7]);
  assert.ok(activeWave.bars[4] >= activeWave.bars[0]);
});

test('computeTimeDomainRms, sanitizeVoiceTranscriptResult, and formatLiveVoiceDraft prevent silence hallucinations and format live speech', async () => {
  const {
    computeTimeDomainRms,
    sanitizeVoiceTranscriptResult,
    formatLiveVoiceDraft,
  } = await import('./journalLogic');

  // Time-domain RMS: flat 128 line is silent (0); strong wave produces clear RMS > 0.2
  assert.equal(computeTimeDomainRms(new Uint8Array(128).fill(128)), 0);
  const loudSamples = new Uint8Array(128).map((_, idx) => (idx % 2 === 0 ? 196 : 60));
  assert.ok(computeTimeDomainRms(loudSamples) > 0.45);

  // Silence tokens & common STT hallucinations must return empty string when no browser speech was heard
  assert.equal(sanitizeVoiceTranscriptResult('[[NO_SPEECH]]', false), '');
  assert.equal(sanitizeVoiceTranscriptResult('[silence]', false), '');
  assert.equal(sanitizeVoiceTranscriptResult('(background noise)', false), '');
  assert.equal(sanitizeVoiceTranscriptResult('Thank you for watching.', false), '');
  assert.equal(sanitizeVoiceTranscriptResult('The audio contains only silence.', false), '');
  assert.equal(sanitizeVoiceTranscriptResult('...', false), '');

  // Real spoken sentences pass through cleanly without bracket noise
  assert.equal(
    sanitizeVoiceTranscriptResult('[background noise] Today I finished chapter two.', false),
    'Today I finished chapter two.',
  );
  // If user genuinely said "Thank you" and browser captured it, preserve it
  assert.equal(sanitizeVoiceTranscriptResult('Thank you.', true), 'Thank you.');

  // Live voice draft formats natural punctuation & capitalization in real time without forcing premature end periods
  assert.equal(
    formatLiveVoiceDraft("today i'm feeling calm comma and i walked outside"),
    "Today I'm feeling calm, and I walked outside",
  );
  assert.equal(
    formatLiveVoiceDraft('first thought period second thought question mark'),
    'First thought. Second thought?',
  );
});

test('computeFloat32Rms, downsampleFloat32ToInt16Pcm, and int16PcmToBase64 prepare 16kHz PCM for live streaming', async () => {
  const {
    computeFloat32Rms,
    downsampleFloat32ToInt16Pcm,
    int16PcmToBase64,
  } = await import('./journalLogic');

  assert.equal(computeFloat32Rms(new Float32Array(256)), 0);
  const loud = new Float32Array(256).fill(0.5);
  assert.equal(computeFloat32Rms(loud), 0.5);

  // Downsample 48kHz -> 16kHz (3:1 ratio)
  const samples48k = new Float32Array(480);
  for (let i = 0; i < samples48k.length; i++) {
    samples48k[i] = i % 2 === 0 ? 0.5 : -0.5;
  }
  const pcm16 = downsampleFloat32ToInt16Pcm(samples48k, 48000, 16000);
  assert.equal(pcm16.length, 160);

  // Clamp out-of-range inputs safely to Int16 bounds
  const clipped = downsampleFloat32ToInt16Pcm(new Float32Array([2.5, -2.5, 0]), 16000, 16000);
  assert.equal(clipped[0], 32767);
  assert.equal(clipped[1], -32768);
  assert.equal(clipped[2], 0);

  // Base64 round-trip matches exact little-endian byte length
  const b64 = int16PcmToBase64(clipped);
  assert.ok(b64.length > 0);
  const decodedBytes = Buffer.from(b64, 'base64');
  assert.equal(decodedBytes.length, clipped.byteLength);
  assert.equal(decodedBytes.readInt16LE(0), 32767);
  assert.equal(decodedBytes.readInt16LE(2), -32768);
  assert.equal(decodedBytes.readInt16LE(4), 0);
});

test('cover backdrop helpers manage full-bleed covers cleanly without disturbing stickers or loan hashes', async () => {
  const logic = await import('./journalLogic');
  const sanitizer = await import('./htmlSanitizer');

  assert.equal(sanitizer.sanitizeImageUrl('data:image/jpeg;base64,/9j/4AAQ=='), 'data:image/jpeg;base64,/9j/4AAQ==');
  assert.equal(sanitizer.sanitizeImageUrl('javascript:alert(1)'), '');
  assert.equal(sanitizer.sanitizeImageUrl('data:image/svg+xml;base64,PHN2Zz4='), '');

  const baseElements: CoverElement[] = [
    {
      id: 'txt-1',
      kind: 'text',
      x: 50,
      y: 80,
      width: 60,
      rotation: 0,
      text: 'Travel 2026',
    },
  ];
  const withBackdrop = logic.upsertCoverBackdrop(baseElements, {
    dataUrl: `data:image/jpeg;base64,${'A'.repeat(16000)}`,
    objectFit: 'cover',
    positionX: 120,
    positionY: -5,
    scale: 3,
    opacity: 0.1,
    blendMode: 'multiply',
    prompt: 'Pressed olive leaves',
  });
  assert.equal(withBackdrop.length, 2);
  const backdrop = logic.getCoverBackdrop(withBackdrop);
  assert.ok(backdrop);
  assert.equal(backdrop.id, logic.COVER_BACKDROP_ID);
  assert.equal(backdrop.positionX, 100);
  assert.equal(backdrop.positionY, 0);
  assert.equal(backdrop.scale, 2.5);
  assert.equal(backdrop.opacity, 0.2);
  assert.equal(backdrop.blendMode, 'multiply');

  // Updating replaces existing backdrop instead of duplicating
  const updated = logic.upsertCoverBackdrop(withBackdrop, {
    dataUrl: backdrop.dataUrl || '',
    objectFit: 'contain',
    scale: 1.2,
  });
  assert.equal(updated.length, 2);
  assert.equal(logic.getCoverBackdrop(updated)?.objectFit, 'contain');
  assert.equal(logic.getCoverBackdrop(updated)?.scale, 1.2);

  // Removing backdrop preserves floating text/sticker elements
  const removed = logic.removeCoverBackdrop(updated);
  assert.equal(removed.length, 1);
  assert.equal(removed[0].id, 'txt-1');
  assert.equal(logic.getCoverBackdrop(removed), null);

  // Oversized backdrops are stripped from URL-hash loan payloads
  const encoded = logic.encodeLoanSharePayload({
    loan: {
      id: 'loan-9',
      notebookId: 'nb-1',
      notebookTitle: 'Cover Test',
      recipientName: 'Sam',
      allowExportPdf: false,
      createdAt: 1000,
      expiresAt: 2000,
      revoked: false,
    },
    notebook: {
      id: 'nb-1',
      ownerId: 'u-1',
      title: 'Cover Test',
      description: '',
      notebookType: 'free',
      journalYear: 2026,
      coverColor: '#EFE6D8',
      coverMaterial: 'linen',
      coverAccent: 'none',
      bindingStyle: 'spiral',
      defaultPaperStyle: 'ruled',
      defaultPageColor: '#FAF6F0',
      defaultFontFamily: 'Caveat',
      coverElements: withBackdrop,
      pageCount: 1,
      lastOpenedPage: 1,
      lastViewedDate: '',
      archived: false,
      deskPositionX: 0,
      deskPositionZ: 0,
      deskRotationY: 0,
      bookmarkIds: [],
      createdAt: '',
      updatedAt: '',
    },
    pages: [],
  });
  const decoded = logic.decodeLoanSharePayload(encoded);
  assert.ok(decoded);
  assert.equal(decoded.notebook.coverElements?.length, 1);
  assert.equal(decoded.notebook.coverElements?.[0].id, 'txt-1');
});
