import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_PROXY_IMAGE_MIMES,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  createRateLimiter,
  createSignedSessionToken,
  escapeHtml,
  generateSixDigitCode,
  hashPasswordScrypt,
  isPrivateOrBlockedIp,
  isValidLoanId,
  legacySha256PasswordHash,
  parseCookieHeader,
  sanitizeSharedLoanDeliveryPayload,
  verifyPasswordHash,
  verifySignedSessionToken,
} from './securityUtils';

test('scrypt password hashing verifies valid passwords, rejects wrong ones, and supports legacy SHA-256 rehash', () => {
  const hashed = hashPasswordScrypt('QuietPages#2026');
  assert.ok(hashed.startsWith('scrypt$'));

  const ok = verifyPasswordHash('QuietPages#2026', hashed);
  assert.equal(ok.valid, true);
  assert.equal(ok.needsRehash, false);

  const wrong = verifyPasswordHash('WrongPassword', hashed);
  assert.equal(wrong.valid, false);

  const legacy = legacySha256PasswordHash('LegacyPass123');
  const legacyOk = verifyPasswordHash('LegacyPass123', legacy);
  assert.equal(legacyOk.valid, true);
  assert.equal(legacyOk.needsRehash, true);

  const legacyWrong = verifyPasswordHash('OtherPass', legacy);
  assert.equal(legacyWrong.valid, false);
});

test('generateSixDigitCode produces 6-digit numeric strings and escapeHtml escapes markup', () => {
  for (let i = 0; i < 30; i += 1) {
    const code = generateSixDigitCode();
    assert.match(code, /^\d{6}$/);
    const num = Number(code);
    assert.ok(num >= 100000 && num <= 999999);
  }

  assert.equal(
    escapeHtml('<script>alert("x")</script> & \'test\''),
    '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;test&#39;',
  );
});

test('signed session tokens validate signature, expiry, and cookie serialization', () => {
  const secret = 'test-secret-key-for-unit-tests-only';
  const token = createSignedSessionToken(
    {
      uid: 'email-abc123',
      email: 'writer@example.com',
      provider: 'email',
    },
    secret,
    60,
  );

  const verified = verifySignedSessionToken(token, secret);
  assert.ok(verified);
  assert.equal(verified.uid, 'email-abc123');
  assert.equal(verified.email, 'writer@example.com');
  assert.equal(verified.provider, 'email');

  // Tampered token must fail
  const tampered = `${token.slice(0, -4)}AAAA`;
  assert.equal(verifySignedSessionToken(tampered, secret), null);

  // Wrong secret must fail
  assert.equal(verifySignedSessionToken(token, 'other-secret'), null);

  // Expired token must fail
  const expired = createSignedSessionToken(
    { uid: 'u1', email: 'a@b.com', provider: 'email' },
    secret,
    -10,
  );
  assert.equal(verifySignedSessionToken(expired, secret), null);

  const setCookie = buildSessionCookieHeader(token, true);
  assert.ok(setCookie.includes('HttpOnly'));
  assert.ok(setCookie.includes('SameSite=Lax'));
  assert.ok(setCookie.includes('Secure'));

  const clearCookie = buildClearSessionCookieHeader(false);
  assert.ok(clearCookie.includes('Max-Age=0'));
  assert.ok(clearCookie.includes('HttpOnly'));

  const parsed = parseCookieHeader(`foo=bar; qp_session=${encodeURIComponent(token)}`);
  assert.equal(parsed.foo, 'bar');
  assert.equal(parsed.qp_session, token);
});

test('isPrivateOrBlockedIp blocks loopback, RFC1918, cloud metadata, and IPv6-mapped internal addresses', () => {
  const blocked = [
    '127.0.0.1',
    '127.255.255.254',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.10',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    '::ffff:7f00:1',
    '::ffff:a9fe:a9fe',
    'not-an-ip',
  ];
  for (const ip of blocked) {
    assert.equal(isPrivateOrBlockedIp(ip), true, `Expected ${ip} to be blocked`);
  }

  const allowed = ['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:4700:4700::1111'];
  for (const ip of allowed) {
    assert.equal(isPrivateOrBlockedIp(ip), false, `Expected ${ip} to be allowed`);
  }
});

test('ALLOWED_PROXY_IMAGE_MIMES allows raster formats and blocks SVG/HTML', () => {
  assert.equal(ALLOWED_PROXY_IMAGE_MIMES.has('image/png'), true);
  assert.equal(ALLOWED_PROXY_IMAGE_MIMES.has('image/jpeg'), true);
  assert.equal(ALLOWED_PROXY_IMAGE_MIMES.has('image/webp'), true);
  assert.equal(ALLOWED_PROXY_IMAGE_MIMES.has('image/svg+xml'), false);
  assert.equal(ALLOWED_PROXY_IMAGE_MIMES.has('text/html'), false);
});

test('createRateLimiter enforces max requests per window and resets after window', async () => {
  const limiter = createRateLimiter({ windowMs: 60, maxRequests: 2 });
  assert.equal(limiter('ip-1').allowed, true);
  assert.equal(limiter('ip-1').allowed, true);
  const third = limiter('ip-1');
  assert.equal(third.allowed, false);
  assert.ok(third.retryAfterSec >= 1);
  // Separate key is unaffected
  assert.equal(limiter('ip-2').allowed, true);
  // After window expires, allowed again
  await new Promise((resolve) => setTimeout(resolve, 75));
  assert.equal(limiter('ip-1').allowed, true);
});

test('isValidLoanId and sanitizeSharedLoanDeliveryPayload protect loan routing and strip lender metadata', () => {
  assert.equal(isValidLoanId('k9m2p7q4'), true);
  assert.equal(isValidLoanId('loan_1700000000-ab12'), true);
  assert.equal(isValidLoanId('../etc/passwd'), false);
  assert.equal(isValidLoanId('ab'), false);
  assert.equal(isValidLoanId('has spaces'), false);
  assert.equal(isValidLoanId(''), false);

  const sanitized = sanitizeSharedLoanDeliveryPayload({
    loan: { id: 'k9m2p7q4', notebookId: 'nb-1', expiresAt: Date.now() + 60_000 },
    notebook: {
      id: 'nb-1',
      ownerId: 'uid-lender-secret-123',
      ownerUid: 'uid-lender-secret-123',
      likedBy: ['uid-a', 'uid-b'],
      title: 'Private Travel Journal',
    },
    pages: [
      {
        id: 'pg-1',
        ownerId: 'uid-lender-secret-123',
        ownerUid: 'uid-lender-secret-123',
        title: 'Day 1',
      },
    ],
    updatedAt: 1700000000000,
  });

  assert.equal(sanitized.notebook.ownerId, 'shared-lender');
  assert.equal('ownerUid' in sanitized.notebook, false);
  assert.equal('likedBy' in sanitized.notebook, false);
  assert.equal(sanitized.notebook.title, 'Private Travel Journal');
  assert.equal(sanitized.pages[0].ownerId, 'shared-lender');
  assert.equal('ownerUid' in sanitized.pages[0], false);
});

test('image URL, notebook ID, cover element, and CSRF origin security helpers block unsafe inputs', async () => {
  const sec = await import('./securityUtils');

  assert.equal(sec.isValidNotebookId('nb-2026_alpha'), true);
  assert.equal(sec.isValidNotebookId('../bad'), false);
  assert.equal(sec.isValidNotebookId('bad id with space'), false);
  assert.equal(sec.isValidNotebookId(''), false);

  assert.equal(sec.isSafeImageUrl('https://example.com/cover.jpg'), true);
  assert.equal(sec.isSafeImageUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(sec.isSafeImageUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(sec.isSafeImageUrl('javascript:alert(1)'), false);
  assert.equal(sec.isSafeImageUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(sec.isSafeImageUrl('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(sec.sanitizeImageUrl('javascript:alert(1)'), '');

  const sanitizedCovers = sec.sanitizeCoverElements([
    {
      id: '__cover_backdrop__',
      kind: 'backdrop',
      dataUrl: 'data:image/jpeg;base64,/9j/4AAQ==',
      objectFit: 'contain',
      positionX: 150,
      positionY: -10,
      scale: 4,
      opacity: 0.05,
      blendMode: 'multiply',
      prompt: 'Botanical linen',
    },
    {
      id: 'evil-photo',
      kind: 'photo',
      dataUrl: 'javascript:alert(1)',
    },
    {
      id: 'evil-svg',
      kind: 'backdrop',
      dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=',
    },
    {
      id: 'note-1',
      kind: 'text',
      text: 'Summer Notes',
      x: 50,
      y: 70,
      width: 60,
      rotation: 99,
      fontFamily: 'Caveat;url(x)',
    },
  ]);

  assert.equal(sanitizedCovers.length, 2);
  assert.equal(sanitizedCovers[0].kind, 'backdrop');
  assert.equal(sanitizedCovers[0].positionX, 100);
  assert.equal(sanitizedCovers[0].positionY, 0);
  assert.equal(sanitizedCovers[0].scale, 2.5);
  assert.equal(sanitizedCovers[0].opacity, 0.2);
  assert.equal(sanitizedCovers[0].blendMode, 'multiply');
  assert.equal(sanitizedCovers[1].kind, 'text');
  assert.equal(sanitizedCovers[1].rotation, 45);
  assert.equal(String(sanitizedCovers[1].fontFamily).includes(';'), false);

  assert.equal(sec.isSameOriginRequest(undefined, 'localhost:3000'), true);
  assert.equal(sec.isSameOriginRequest('http://localhost:3000', 'localhost:3000'), true);
  assert.equal(sec.isSameOriginRequest('https://evil.example', 'localhost:3000'), false);
  assert.equal(sec.isSameOriginRequest('https://app.example.com', 'app.example.com'), true);
});
