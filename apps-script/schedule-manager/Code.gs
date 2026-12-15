const SCHEDULE_CONFIG = Object.freeze({
  SHEET_NAME: '일정',
  MEMBER_SHEET_NAME: '회원',
  SESSION_SHEET_NAME: '세션',
  TIME_ZONE: 'Asia/Seoul',
  REQUEST_CACHE_SECONDS: 600,
  REQUEST_MAX_LENGTH: 20000,
  LIST_MAX_ITEMS: 100,
  PUBLIC_MAX_ITEMS: 10,
  TITLE_MAX_LENGTH: 60,
  SUBJECT_MAX_LENGTH: 20,
  MEMO_MAX_LENGTH: 300,
  SESSION_TTL_MILLISECONDS: 7 * 24 * 60 * 60 * 1000,
  MEMBER_ID_MIN_LENGTH: 4,
  MEMBER_ID_MAX_LENGTH: 30,
  DISPLAY_NAME_MAX_LENGTH: 20,
  PASSWORD_MIN_LENGTH: 8,
  PASSWORD_MAX_LENGTH: 72,
  SIGNUP_DAILY_LIMIT: 20,
  ADMIN_EMAIL_PROPERTY: 'SCHEDULE_ADMIN_EMAIL',
  ALLOWED_TYPES: ['수업', '과제', '시험', '공부', '개인'],
  ALLOWED_PRIORITIES: ['높음', '보통', '낮음'],
  ALLOWED_STATUSES: ['예정', '완료'],
  ALLOWED_SOURCES: ['앱', '채팅'],
  HEADERS: [
    'ID',
    '제목',
    '종류',
    '과목',
    '시작',
    '마감',
    '중요도',
    '상태',
    '메모',
    '등록 경로',
    '포트폴리오 공개',
    '만든 시각',
    '수정 시각'
  ],
  MEMBER_HEADERS: [
    '회원 ID',
    '표시 이름',
    '비밀번호 해시',
    '비밀번호 소금',
    '상태',
    '가입 시각',
    '승인 시각',
    '마지막 로그인'
  ],
  SESSION_HEADERS: [
    '토큰 해시',
    '회원 ID',
    '만료 시각',
    '만든 시각'
  ]
});

/**
 * 최초 한 번 직접 실행합니다.
 * 현재 스프레드시트 ID와 관리용 키를 Script Properties에 저장하고
 * `일정` 시트의 열을 준비합니다.
 */
function setupScheduleApp() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error('일정관리 구글 시트에서 Apps Script를 열었는지 확인해 주세요.');
  }

  spreadsheet.setSpreadsheetTimeZone(SCHEDULE_CONFIG.TIME_ZONE);

  const properties = PropertiesService.getScriptProperties();
  const existingApiKey = properties.getProperty('SCHEDULE_API_KEY');
  const apiKey = existingApiKey || createSecureKey_();
  const existingPasswordPepper = properties.getProperty('SCHEDULE_PASSWORD_PEPPER');
  const passwordPepper = existingPasswordPepper || createSecureKey_();

  properties.setProperties({
    SCHEDULE_SPREADSHEET_ID: spreadsheet.getId(),
    SCHEDULE_API_KEY: apiKey,
    SCHEDULE_PASSWORD_PEPPER: passwordPepper
  });

  const sheet = getOrCreateScheduleSheet_(spreadsheet);
  ensureScheduleHeaders_(sheet);
  formatScheduleSheet_(sheet);
  const memberSheet = getOrCreateSheet_(spreadsheet, SCHEDULE_CONFIG.MEMBER_SHEET_NAME);
  ensureHeaders_(memberSheet, SCHEDULE_CONFIG.MEMBER_HEADERS, '회원');
  formatMemberSheet_(memberSheet);
  const sessionSheet = getOrCreateSheet_(spreadsheet, SCHEDULE_CONFIG.SESSION_SHEET_NAME);
  ensureHeaders_(sessionSheet, SCHEDULE_CONFIG.SESSION_HEADERS, '세션');
  formatSessionSheet_(sessionSheet);

  console.log('설정 완료: ' + spreadsheet.getName() + ' / 시트 탭: ' + SCHEDULE_CONFIG.SHEET_NAME);
  if (!existingApiKey) {
    console.log('관리용 키(지금 복사해 안전한 곳에 보관): ' + apiKey);
  } else {
    console.log('기존 관리용 키를 유지했습니다. 프로젝트 설정의 Script Properties에서 확인할 수 있습니다.');
  }
}

/**
 * 관리용 키가 유출되었을 때만 직접 실행합니다.
 * 실행하는 즉시 기존 키를 사용할 수 없게 됩니다.
 */
function rotateScheduleApiKey() {
  const properties = PropertiesService.getScriptProperties();
  if (!properties.getProperty('SCHEDULE_SPREADSHEET_ID')) {
    throw new Error('setupScheduleApp 함수를 먼저 실행해 주세요.');
  }

  const apiKey = createSecureKey_();
  properties.setProperty('SCHEDULE_API_KEY', apiKey);
  console.log('새 관리용 키(지금 복사해 안전한 곳에 보관): ' + apiKey);
}

/**
 * 프로젝트 설정의 Script Properties에 SCHEDULE_ADMIN_EMAIL을 추가한 뒤
 * 최초 한 번 직접 실행해 이메일 형식과 메일 권한을 확인합니다.
 */
function setupAdminNotificationEmail() {
  const properties = PropertiesService.getScriptProperties();
  const email = String(properties.getProperty(SCHEDULE_CONFIG.ADMIN_EMAIL_PROPERTY) || '').trim();
  if (!isValidEmail_(email)) {
    throw new Error(
      '프로젝트 설정 > 스크립트 속성에 SCHEDULE_ADMIN_EMAIL 속성과 받을 이메일 주소를 먼저 추가해 주세요.'
    );
  }

  const remainingQuota = MailApp.getRemainingDailyQuota();
  console.log('관리자 알림 이메일 설정 완료: ' + maskEmail_(email));
  console.log('남은 일일 메일 한도: ' + remainingQuota);
}

/**
 * 공개 일정, 요청 처리 결과, 서비스 상태를 제공합니다.
 * GitHub Pages에서는 callback을 붙인 JSONP 방식으로 읽을 수 있습니다.
 */
function doGet(e) {
  const parameters = e && e.parameter ? e.parameter : {};
  const action = String(parameters.action || 'health');

  try {
    if (action === 'public') {
      return outputForGet_(parameters, {
        ok: true,
        data: {
          schedules: listPublicSchedules_(),
          timeZone: SCHEDULE_CONFIG.TIME_ZONE
        }
      });
    }

    if (action === 'status') {
      const requestId = validateRequestId_(parameters.requestId);
      const cached = CacheService.getScriptCache().get(cacheKey_(requestId));
      const result = cached
        ? JSON.parse(cached)
        : scheduleErrorResult_('RESULT_NOT_FOUND', '처리 결과를 찾을 수 없습니다. 다시 요청해 주세요.');
      return outputForGet_(parameters, result);
    }

    if (action === 'health') {
      return outputForGet_(parameters, {
        ok: true,
        data: {
          service: 'student-schedule-api',
          version: '2.0.0',
          configured: isConfigured_(),
          timeZone: SCHEDULE_CONFIG.TIME_ZONE
        }
      });
    }

    throw scheduleError_('UNKNOWN_ACTION', '지원하지 않는 요청입니다.');
  } catch (error) {
    return outputForGet_(parameters, errorToResult_(error));
  }
}

/**
 * 전체 일정 조회·등록·수정·삭제 요청을 처리합니다.
 * 브라우저 요청 예시:
 * {
 *   "action": "create",
 *   "requestId": "브라우저가 만든 16~80자 요청 번호",
 *   "apiKey": "Script Properties의 관리용 키",
 *   "data": { ...일정 내용... }
 * }
 */
function doPost(e) {
  let requestId = '';
  let result;

  try {
    const payload = parsePayload_(e);
    requestId = validateRequestId_(payload.requestId);

    const cached = CacheService.getScriptCache().get(cacheKey_(requestId));
    if (cached) {
      return jsonOutput_(JSON.parse(cached));
    }

    setCachedResult_(requestId, { ok: false, pending: true });
    const action = String(payload.action || '');
    if (action === 'signup') {
      result = withScheduleLock_(function () {
        return signupMember_(payload.data || {});
      });
    } else if (action === 'login') {
      result = withScheduleLock_(function () {
        return loginMember_(payload.data || {});
      });
    } else {
      const actor = authenticateRequest_(payload);
      result = routePrivateRequest_(payload, actor);
    }
  } catch (error) {
    result = errorToResult_(error);
  }

  if (requestId) {
    setCachedResult_(requestId, result);
  }
  return jsonOutput_(result);
}

function routePrivateRequest_(payload, actor) {
  const action = String(payload.action || '');

  if (action === 'session') {
    return { ok: true, data: { member: actor.member || null } };
  }

  if (action === 'logout') {
    if (payload.sessionToken) revokeSession_(payload.sessionToken);
    return { ok: true, data: { loggedOut: true } };
  }

  if (action === 'list') {
    return {
      ok: true,
      data: {
        schedules: listSchedules_(payload.filters || {}),
        timeZone: SCHEDULE_CONFIG.TIME_ZONE
      }
    };
  }

  if (action === 'create') {
    return withScheduleLock_(function () {
      const input = Object.assign({}, payload.data || {});
      if (actor.kind === 'member') input.source = '앱';
      return { ok: true, data: { schedule: createSchedule_(input) } };
    });
  }

  if (action === 'update') {
    return withScheduleLock_(function () {
      return { ok: true, data: { schedule: updateSchedule_(payload.data || {}) } };
    });
  }

  if (action === 'delete') {
    return withScheduleLock_(function () {
      deleteSchedule_(payload.id || (payload.data && payload.data.id));
      return { ok: true, data: { deleted: true } };
    });
  }

  throw scheduleError_('UNKNOWN_ACTION', '지원하지 않는 요청입니다.');
}

function signupMember_(input) {
  const memberId = validateMemberId_(input.memberId);
  const displayName = validateDisplayName_(input.displayName);
  const password = validatePassword_(input.password);
  const sheet = getMemberSheet_();

  if (findMemberRow_(sheet, memberId, true)) {
    throw scheduleError_('MEMBER_EXISTS', '이미 사용 중인 아이디입니다.');
  }
  enforceSignupDailyLimit_();

  const salt = createSecureKey_();
  const now = new Date();
  sheet.appendRow([
    safeSheetText_(memberId),
    safeSheetText_(displayName),
    hashPassword_(password, salt),
    salt,
    '승인 대기',
    now,
    '',
    ''
  ]);
  SpreadsheetApp.flush();
  const notificationSent = sendApprovalRequestEmail_({
    memberId: memberId,
    displayName: displayName,
    joinedAt: now
  });

  return {
    ok: true,
    data: {
      member: {
        memberId: memberId,
        displayName: displayName,
        status: '승인 대기'
      },
      message: notificationSent
        ? '회원가입이 완료되어 관리자에게 승인 요청 메일을 보냈습니다.'
        : '회원가입은 완료되었지만 관리자 알림 이메일이 설정되지 않았습니다.'
    }
  };
}

function sendApprovalRequestEmail_(member) {
  const properties = PropertiesService.getScriptProperties();
  const adminEmail = String(properties.getProperty(SCHEDULE_CONFIG.ADMIN_EMAIL_PROPERTY) || '').trim();
  if (!isValidEmail_(adminEmail)) {
    console.warn('관리자 알림 이메일이 없습니다. setupAdminNotificationEmail 함수를 실행해 주세요.');
    return false;
  }

  const sheet = getMemberSheet_();
  const spreadsheetUrl = sheet.getParent().getUrl() + '#gid=' + sheet.getSheetId();
  const joinedAtText = Utilities.formatDate(member.joinedAt, SCHEDULE_CONFIG.TIME_ZONE, 'yyyy-MM-dd HH:mm:ss');
  const safeMemberId = escapeHtml_(member.memberId);
  const safeDisplayName = escapeHtml_(member.displayName);
  const safeJoinedAt = escapeHtml_(joinedAtText);
  const safeSheetUrl = escapeHtml_(spreadsheetUrl);

  try {
    MailApp.sendEmail({
      to: adminEmail,
      subject: '[Plan:D] 새 회원 승인 요청 - ' + member.displayName,
      body: [
      '새 회원가입 승인 요청이 도착했습니다.',
      '',
      '아이디: ' + member.memberId,
      '표시 이름: ' + member.displayName,
      '가입 시각: ' + joinedAtText,
      '',
      '회원 시트를 열고 상태 열을 승인으로 바꾸면 로그인이 허용됩니다.',
      spreadsheetUrl
      ].join('\n'),
      htmlBody: [
      '<div style="font-family:Arial,sans-serif;line-height:1.6;color:#24232a">',
      '<h2 style="margin:0 0 16px">새 회원 승인 요청</h2>',
      '<table style="border-collapse:collapse;width:100%;max-width:520px">',
      '<tr><th style="padding:10px;border:1px solid #ddd;text-align:left;background:#ebe7f7">아이디</th><td style="padding:10px;border:1px solid #ddd">' + safeMemberId + '</td></tr>',
      '<tr><th style="padding:10px;border:1px solid #ddd;text-align:left;background:#ebe7f7">표시 이름</th><td style="padding:10px;border:1px solid #ddd">' + safeDisplayName + '</td></tr>',
      '<tr><th style="padding:10px;border:1px solid #ddd;text-align:left;background:#ebe7f7">가입 시각</th><td style="padding:10px;border:1px solid #ddd">' + safeJoinedAt + '</td></tr>',
      '</table>',
      '<p>회원 시트의 <strong>상태</strong>를 <strong>승인</strong>으로 바꾸면 로그인이 허용됩니다.</p>',
      '<p><a href="' + safeSheetUrl + '" style="display:inline-block;padding:11px 16px;color:#fff;background:#7657dc;border-radius:999px;text-decoration:none">회원 시트 열기</a></p>',
      '<p style="font-size:12px;color:#666">비밀번호는 메일에 포함되지 않습니다.</p>',
      '</div>'
      ].join(''),
      name: 'Plan:D 일정관리'
    });
    return true;
  } catch (error) {
    console.error('가입 승인 요청 메일을 보내지 못했습니다.', error);
    return false;
  }
}

function enforceSignupDailyLimit_() {
  const properties = PropertiesService.getScriptProperties();
  const dateKey = Utilities.formatDate(new Date(), SCHEDULE_CONFIG.TIME_ZONE, 'yyyyMMdd');
  const propertyKey = 'SCHEDULE_SIGNUP_COUNT_' + dateKey;
  const count = Number(properties.getProperty(propertyKey) || 0);
  if (count >= SCHEDULE_CONFIG.SIGNUP_DAILY_LIMIT) {
    throw scheduleError_('SIGNUP_LIMIT', '오늘의 회원가입 요청 한도를 초과했습니다. 내일 다시 시도해 주세요.');
  }
  properties.setProperty(propertyKey, String(count + 1));
}

function loginMember_(input) {
  const memberId = validateMemberId_(input.memberId);
  const password = validatePassword_(input.password);
  const sheet = getMemberSheet_();
  const rowNumber = findMemberRow_(sheet, memberId, true);
  if (!rowNumber) {
    throw scheduleError_('LOGIN_FAILED', '아이디 또는 비밀번호를 확인해 주세요.');
  }

  const member = rowToMember_(sheet.getRange(rowNumber, 1, 1, SCHEDULE_CONFIG.MEMBER_HEADERS.length).getValues()[0]);
  if (!secureEquals_(hashPassword_(password, member.salt), member.passwordHash)) {
    throw scheduleError_('LOGIN_FAILED', '아이디 또는 비밀번호를 확인해 주세요.');
  }
  if (member.status === '승인 대기') {
    throw scheduleError_('PENDING_APPROVAL', '아직 관리자 승인 대기 중입니다.');
  }
  if (member.status !== '승인') {
    throw scheduleError_('ACCOUNT_BLOCKED', '이 계정은 로그인할 수 없습니다. 관리자에게 문의해 주세요.');
  }

  const now = new Date();
  if (!member.approvedAt) sheet.getRange(rowNumber, 7).setValue(now);
  sheet.getRange(rowNumber, 8).setValue(now);
  const sessionToken = createSession_(member.memberId);
  SpreadsheetApp.flush();

  return {
    ok: true,
    data: {
      sessionToken: sessionToken,
      expiresAt: new Date(now.getTime() + SCHEDULE_CONFIG.SESSION_TTL_MILLISECONDS).toISOString(),
      member: memberToResponse_(member)
    }
  };
}

function authenticateSession_(value) {
  const token = String(value || '');
  if (!/^[A-Za-z0-9_-]{40,160}$/.test(token)) {
    throw scheduleError_('LOGIN_REQUIRED', '로그인이 필요합니다.');
  }

  const sheet = getSessionSheet_();
  cleanupExpiredSessions_(sheet);
  const tokenHash = hashToken_(token);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) throw scheduleError_('SESSION_EXPIRED', '로그인이 만료되었습니다. 다시 로그인해 주세요.');

  const rows = sheet.getRange(2, 1, lastRow - 1, SCHEDULE_CONFIG.SESSION_HEADERS.length).getValues();
  for (let index = 0; index < rows.length; index += 1) {
    if (!secureEquals_(String(rows[index][0] || ''), tokenHash)) continue;
    const expiresAt = toDateFromSheet_(rows[index][2], '세션 만료');
    if (expiresAt.getTime() <= Date.now()) {
      sheet.deleteRow(index + 2);
      throw scheduleError_('SESSION_EXPIRED', '로그인이 만료되었습니다. 다시 로그인해 주세요.');
    }
    return getApprovedMember_(String(rows[index][1] || ''));
  }

  throw scheduleError_('SESSION_EXPIRED', '로그인이 만료되었습니다. 다시 로그인해 주세요.');
}

function createSession_(memberId) {
  const sheet = getSessionSheet_();
  cleanupExpiredSessions_(sheet);
  revokeMemberSessions_(sheet, memberId);
  const token = createSecureKey_() + createSecureKey_();
  const now = new Date();
  sheet.appendRow([
    hashToken_(token),
    safeSheetText_(memberId),
    new Date(now.getTime() + SCHEDULE_CONFIG.SESSION_TTL_MILLISECONDS),
    now
  ]);
  return token;
}

function revokeSession_(value) {
  const token = String(value || '');
  if (!token) return;
  const sheet = getSessionSheet_();
  const tokenHash = hashToken_(token);
  for (let row = sheet.getLastRow(); row >= 2; row -= 1) {
    if (secureEquals_(String(sheet.getRange(row, 1).getValue() || ''), tokenHash)) {
      sheet.deleteRow(row);
    }
  }
}

function revokeMemberSessions_(sheet, memberId) {
  for (let row = sheet.getLastRow(); row >= 2; row -= 1) {
    if (String(sheet.getRange(row, 2).getValue() || '').toLowerCase() === memberId) {
      sheet.deleteRow(row);
    }
  }
}

function cleanupExpiredSessions_(sheet) {
  const now = Date.now();
  for (let row = sheet.getLastRow(); row >= 2; row -= 1) {
    const expiresAt = new Date(sheet.getRange(row, 3).getValue());
    if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= now) sheet.deleteRow(row);
  }
}

function getApprovedMember_(memberId) {
  const sheet = getMemberSheet_();
  const rowNumber = findMemberRow_(sheet, memberId, true);
  if (!rowNumber) throw scheduleError_('ACCOUNT_NOT_FOUND', '회원 정보를 찾을 수 없습니다.');
  const member = rowToMember_(sheet.getRange(rowNumber, 1, 1, SCHEDULE_CONFIG.MEMBER_HEADERS.length).getValues()[0]);
  if (member.status !== '승인') {
    throw scheduleError_('ACCOUNT_BLOCKED', '관리자 승인이 취소되었거나 계정을 사용할 수 없습니다.');
  }
  return memberToResponse_(member);
}

function findMemberRow_(sheet, memberId, allowMissing) {
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const ids = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
    for (let index = 0; index < ids.length; index += 1) {
      if (String(ids[index][0] || '').toLowerCase() === memberId) return index + 2;
    }
  }
  if (allowMissing) return 0;
  throw scheduleError_('ACCOUNT_NOT_FOUND', '회원 정보를 찾을 수 없습니다.');
}

function rowToMember_(row) {
  return {
    memberId: String(row[0] || '').toLowerCase(),
    displayName: String(row[1] || ''),
    passwordHash: String(row[2] || ''),
    salt: String(row[3] || ''),
    status: String(row[4] || ''),
    joinedAt: row[5] ? new Date(row[5]) : null,
    approvedAt: row[6] ? new Date(row[6]) : null,
    lastLoginAt: row[7] ? new Date(row[7]) : null
  };
}

function memberToResponse_(member) {
  return {
    memberId: member.memberId,
    displayName: member.displayName,
    status: member.status
  };
}

function validateMemberId_(value) {
  const memberId = String(value || '').trim().toLowerCase();
  const pattern = /^[a-z0-9][a-z0-9._-]+$/;
  if (
    memberId.length < SCHEDULE_CONFIG.MEMBER_ID_MIN_LENGTH ||
    memberId.length > SCHEDULE_CONFIG.MEMBER_ID_MAX_LENGTH ||
    !pattern.test(memberId)
  ) {
    throw scheduleError_('INVALID_MEMBER_ID', '아이디는 영문 소문자와 숫자, 점, 밑줄, 하이픈을 사용해 4~30자로 입력해 주세요.');
  }
  return memberId;
}

function validateDisplayName_(value) {
  const displayName = normalizeSingleLine_(value);
  if (!displayName || displayName.length > SCHEDULE_CONFIG.DISPLAY_NAME_MAX_LENGTH) {
    throw scheduleError_('INVALID_DISPLAY_NAME', '표시 이름은 1~20자로 입력해 주세요.');
  }
  return displayName;
}

function validatePassword_(value) {
  const password = String(value || '');
  if (
    password.length < SCHEDULE_CONFIG.PASSWORD_MIN_LENGTH ||
    password.length > SCHEDULE_CONFIG.PASSWORD_MAX_LENGTH
  ) {
    throw scheduleError_('INVALID_PASSWORD', '비밀번호는 8~72자로 입력해 주세요.');
  }
  return password;
}

function hashPassword_(password, salt) {
  const pepper = getStoredConfig_().passwordPepper;
  return digestText_(pepper + ':' + salt + ':' + password);
}

function hashToken_(token) {
  return digestText_(getStoredConfig_().passwordPepper + ':session:' + token);
}

function digestText_(value) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(value),
    Utilities.Charset.UTF_8
  );
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/g, '');
}

function secureEquals_(leftValue, rightValue) {
  const left = String(leftValue || '');
  const right = String(rightValue || '');
  let difference = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return difference === 0;
}

function createSchedule_(input) {
  const schedule = validateSchedule_(input, null);
  const now = new Date();
  schedule.id = Utilities.getUuid();
  schedule.createdAt = now;
  schedule.updatedAt = now;

  const sheet = getScheduleSheet_();
  const nextRow = sheet.getLastRow() + 1;
  sheet.getRange(nextRow, 1, 1, SCHEDULE_CONFIG.HEADERS.length)
    .setValues([scheduleToRow_(schedule)]);
  sheet.getRange(nextRow, 11).insertCheckboxes();
  sheet.getRange(nextRow, 11).setValue(schedule.isPublic);
  SpreadsheetApp.flush();

  return scheduleToResponse_(schedule);
}

function updateSchedule_(input) {
  const id = validateScheduleId_(input.id);
  const sheet = getScheduleSheet_();
  const rowNumber = findScheduleRow_(sheet, id);
  const existing = rowToSchedule_(sheet.getRange(rowNumber, 1, 1, SCHEDULE_CONFIG.HEADERS.length).getValues()[0]);
  const schedule = validateSchedule_(input, existing);

  schedule.id = existing.id;
  schedule.createdAt = existing.createdAt;
  schedule.updatedAt = new Date();

  sheet.getRange(rowNumber, 1, 1, SCHEDULE_CONFIG.HEADERS.length)
    .setValues([scheduleToRow_(schedule)]);
  sheet.getRange(rowNumber, 11).insertCheckboxes();
  sheet.getRange(rowNumber, 11).setValue(schedule.isPublic);
  SpreadsheetApp.flush();

  return scheduleToResponse_(schedule);
}

function deleteSchedule_(value) {
  const id = validateScheduleId_(value);
  const sheet = getScheduleSheet_();
  const rowNumber = findScheduleRow_(sheet, id);
  sheet.deleteRow(rowNumber);
  SpreadsheetApp.flush();
}

function listSchedules_(filters) {
  const schedules = readAllSchedules_();
  const type = filters.type ? validateChoice_('종류', filters.type, SCHEDULE_CONFIG.ALLOWED_TYPES) : '';
  const status = filters.status ? validateChoice_('상태', filters.status, SCHEDULE_CONFIG.ALLOWED_STATUSES) : '';
  const source = filters.source ? validateChoice_('등록 경로', filters.source, SCHEDULE_CONFIG.ALLOWED_SOURCES) : '';
  const from = filters.from ? parseDate_(filters.from, '조회 시작') : null;
  const to = filters.to ? parseDate_(filters.to, '조회 종료') : null;
  const limit = normalizeLimit_(filters.limit, SCHEDULE_CONFIG.LIST_MAX_ITEMS);

  return schedules
    .filter(function (schedule) {
      if (type && schedule.type !== type) return false;
      if (status && schedule.status !== status) return false;
      if (source && schedule.source !== source) return false;
      if (from && schedule.due < from) return false;
      if (to && schedule.start > to) return false;
      return true;
    })
    .sort(function (left, right) {
      return left.start.getTime() - right.start.getTime();
    })
    .slice(0, limit)
    .map(scheduleToResponse_);
}

function listPublicSchedules_() {
  const today = startOfDay_(new Date());
  return readAllSchedules_()
    .filter(function (schedule) {
      return schedule.isPublic && schedule.due >= today;
    })
    .sort(function (left, right) {
      return left.start.getTime() - right.start.getTime();
    })
    .slice(0, SCHEDULE_CONFIG.PUBLIC_MAX_ITEMS)
    .map(function (schedule) {
      return {
        id: schedule.id,
        title: schedule.title,
        type: schedule.type,
        subject: schedule.subject,
        start: schedule.start.toISOString(),
        due: schedule.due.toISOString(),
        status: schedule.status,
        source: schedule.source
      };
    });
}

function readAllSchedules_() {
  const sheet = getScheduleSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  return sheet.getRange(2, 1, lastRow - 1, SCHEDULE_CONFIG.HEADERS.length)
    .getValues()
    .filter(function (row) { return Boolean(row[0]); })
    .map(rowToSchedule_);
}

function validateSchedule_(input, existing) {
  const merged = existing ? {
    title: hasOwn_(input, 'title') ? input.title : existing.title,
    type: hasOwn_(input, 'type') ? input.type : existing.type,
    subject: hasOwn_(input, 'subject') ? input.subject : existing.subject,
    start: hasOwn_(input, 'start') ? input.start : existing.start,
    due: hasOwn_(input, 'due') ? input.due : existing.due,
    priority: hasOwn_(input, 'priority') ? input.priority : existing.priority,
    status: hasOwn_(input, 'status') ? input.status : existing.status,
    memo: hasOwn_(input, 'memo') ? input.memo : existing.memo,
    source: hasOwn_(input, 'source') ? input.source : existing.source,
    isPublic: hasOwn_(input, 'isPublic') ? input.isPublic : existing.isPublic
  } : {
    title: input.title,
    type: input.type || '개인',
    subject: input.subject || '',
    start: input.start || new Date(),
    due: input.due || '',
    priority: input.priority || '보통',
    status: input.status || '예정',
    memo: input.memo || '',
    source: input.source || '앱',
    isPublic: input.isPublic || false
  };

  const title = normalizeSingleLine_(merged.title);
  const subject = normalizeSingleLine_(merged.subject || '');
  const memo = String(merged.memo || '').trim();
  const type = validateChoice_('일정 종류', merged.type, SCHEDULE_CONFIG.ALLOWED_TYPES);
  const priority = validateChoice_('중요도', merged.priority || '보통', SCHEDULE_CONFIG.ALLOWED_PRIORITIES);
  const status = validateChoice_('상태', merged.status || '예정', SCHEDULE_CONFIG.ALLOWED_STATUSES);
  const source = validateChoice_('등록 경로', merged.source || '앱', SCHEDULE_CONFIG.ALLOWED_SOURCES);
  const start = parseDate_(merged.start || new Date(), '시작');
  const due = parseDate_(merged.due || new Date(start.getTime() + 60 * 60 * 1000), '마감');

  if (!title || title.length > SCHEDULE_CONFIG.TITLE_MAX_LENGTH) {
    throw scheduleError_('INVALID_TITLE', '제목은 1자 이상 60자 이하로 입력해 주세요.');
  }
  if (subject.length > SCHEDULE_CONFIG.SUBJECT_MAX_LENGTH) {
    throw scheduleError_('INVALID_SUBJECT', '과목은 20자 이하로 입력해 주세요.');
  }
  if (memo.length > SCHEDULE_CONFIG.MEMO_MAX_LENGTH) {
    throw scheduleError_('INVALID_MEMO', '메모는 300자 이하로 입력해 주세요.');
  }
  if (due.getTime() < start.getTime()) {
    throw scheduleError_('INVALID_DATE_RANGE', '마감 시각은 시작 시각보다 같거나 늦어야 합니다.');
  }

  return {
    title: title,
    type: type,
    subject: subject,
    start: start,
    due: due,
    priority: priority,
    status: status,
    memo: memo,
    source: source,
    isPublic: normalizeBoolean_(merged.isPublic)
  };
}

function scheduleToRow_(schedule) {
  return [
    safeSheetText_(schedule.id),
    safeSheetText_(schedule.title),
    schedule.type,
    safeSheetText_(schedule.subject),
    schedule.start,
    schedule.due,
    schedule.priority,
    schedule.status,
    safeSheetText_(schedule.memo),
    schedule.source,
    schedule.isPublic,
    schedule.createdAt,
    schedule.updatedAt
  ];
}

function rowToSchedule_(row) {
  return {
    id: String(row[0] || ''),
    title: String(row[1] || ''),
    type: String(row[2] || ''),
    subject: String(row[3] || ''),
    start: toDateFromSheet_(row[4], '시작'),
    due: toDateFromSheet_(row[5], '마감'),
    priority: String(row[6] || '보통'),
    status: String(row[7] || '예정'),
    memo: String(row[8] || ''),
    source: String(row[9] || '앱'),
    isPublic: normalizeBoolean_(row[10]),
    createdAt: toDateFromSheet_(row[11], '만든 시각'),
    updatedAt: toDateFromSheet_(row[12], '수정 시각')
  };
}

function scheduleToResponse_(schedule) {
  return {
    id: schedule.id,
    title: schedule.title,
    type: schedule.type,
    subject: schedule.subject,
    start: schedule.start.toISOString(),
    due: schedule.due.toISOString(),
    priority: schedule.priority,
    status: schedule.status,
    memo: schedule.memo,
    source: schedule.source,
    isPublic: schedule.isPublic,
    createdAt: schedule.createdAt.toISOString(),
    updatedAt: schedule.updatedAt.toISOString()
  };
}

function getStoredConfig_() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = properties.getProperty('SCHEDULE_SPREADSHEET_ID');
  const apiKey = properties.getProperty('SCHEDULE_API_KEY');
  const passwordPepper = properties.getProperty('SCHEDULE_PASSWORD_PEPPER');
  if (!spreadsheetId || !apiKey || !passwordPepper) {
    throw scheduleError_('NOT_CONFIGURED', 'Apps Script 편집기에서 setupScheduleApp 함수를 먼저 실행해 주세요.');
  }
  return { spreadsheetId: spreadsheetId, apiKey: apiKey, passwordPepper: passwordPepper };
}

function isConfigured_() {
  const properties = PropertiesService.getScriptProperties();
  return Boolean(
    properties.getProperty('SCHEDULE_SPREADSHEET_ID') &&
    properties.getProperty('SCHEDULE_API_KEY') &&
    properties.getProperty('SCHEDULE_PASSWORD_PEPPER')
  );
}

function authenticate_(value) {
  const config = getStoredConfig_();
  const provided = String(value || '');
  if (!provided || provided !== config.apiKey) {
    throw scheduleError_('UNAUTHORIZED', '관리용 키가 올바르지 않습니다.');
  }
}

function authenticateRequest_(payload) {
  const providedApiKey = String(payload.apiKey || '');
  if (providedApiKey) {
    authenticate_(providedApiKey);
    return { kind: 'apiKey', member: null };
  }

  return {
    kind: 'member',
    member: authenticateSession_(payload.sessionToken)
  };
}

function getScheduleSheet_() {
  const config = getStoredConfig_();
  const spreadsheet = SpreadsheetApp.openById(config.spreadsheetId);
  const sheet = spreadsheet.getSheetByName(SCHEDULE_CONFIG.SHEET_NAME);
  if (!sheet) {
    throw scheduleError_('SHEET_NOT_FOUND', '일정 시트를 찾을 수 없습니다. setupScheduleApp 함수를 다시 실행해 주세요.');
  }
  ensureScheduleHeaders_(sheet);
  return sheet;
}

function getMemberSheet_() {
  const config = getStoredConfig_();
  const spreadsheet = SpreadsheetApp.openById(config.spreadsheetId);
  const sheet = spreadsheet.getSheetByName(SCHEDULE_CONFIG.MEMBER_SHEET_NAME);
  if (!sheet) {
    throw scheduleError_('MEMBER_SHEET_NOT_FOUND', 'setupScheduleApp 함수를 다시 실행해 회원 시트를 준비해 주세요.');
  }
  ensureHeaders_(sheet, SCHEDULE_CONFIG.MEMBER_HEADERS, '회원');
  return sheet;
}

function getSessionSheet_() {
  const config = getStoredConfig_();
  const spreadsheet = SpreadsheetApp.openById(config.spreadsheetId);
  const sheet = spreadsheet.getSheetByName(SCHEDULE_CONFIG.SESSION_SHEET_NAME);
  if (!sheet) {
    throw scheduleError_('SESSION_SHEET_NOT_FOUND', 'setupScheduleApp 함수를 다시 실행해 세션 시트를 준비해 주세요.');
  }
  ensureHeaders_(sheet, SCHEDULE_CONFIG.SESSION_HEADERS, '세션');
  return sheet;
}

function getOrCreateScheduleSheet_(spreadsheet) {
  return spreadsheet.getSheetByName(SCHEDULE_CONFIG.SHEET_NAME) ||
    spreadsheet.insertSheet(SCHEDULE_CONFIG.SHEET_NAME);
}

function getOrCreateSheet_(spreadsheet, name) {
  return spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
}

function ensureScheduleHeaders_(sheet) {
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, SCHEDULE_CONFIG.HEADERS.length)
      .setValues([SCHEDULE_CONFIG.HEADERS]);
    return;
  }

  const current = sheet.getRange(1, 1, 1, SCHEDULE_CONFIG.HEADERS.length).getValues()[0];
  const matches = SCHEDULE_CONFIG.HEADERS.every(function (header, index) {
    return String(current[index] || '') === header;
  });
  if (!matches) {
    throw scheduleError_(
      'HEADER_MISMATCH',
      '일정 시트의 첫 줄이 예상한 열 구성과 다릅니다. 기존 데이터를 확인해 주세요.'
    );
  }
}

function ensureHeaders_(sheet, headers, label) {
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    return;
  }

  const current = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  const matches = headers.every(function (header, index) {
    return String(current[index] || '') === header;
  });
  if (!matches) {
    throw scheduleError_('HEADER_MISMATCH', label + ' 시트의 첫 줄이 예상한 열 구성과 다릅니다.');
  }
}

function formatScheduleSheet_(sheet) {
  const columnWidths = [220, 240, 90, 100, 150, 150, 90, 90, 280, 100, 120, 150, 150];
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, SCHEDULE_CONFIG.HEADERS.length)
    .setFontWeight('bold')
    .setBackground('#DCD5F5')
    .setFontColor('#24232A')
    .setHorizontalAlignment('center');

  columnWidths.forEach(function (width, index) {
    sheet.setColumnWidth(index + 1, width);
  });

  const dataRows = Math.max(sheet.getMaxRows() - 1, 1);
  sheet.getRange(2, 5, dataRows, 2).setNumberFormat('yyyy-mm-dd hh:mm');
  sheet.getRange(2, 12, dataRows, 2).setNumberFormat('yyyy-mm-dd hh:mm:ss');
  sheet.getRange(2, 11, dataRows, 1).insertCheckboxes();
}

function formatMemberSheet_(sheet) {
  const widths = [150, 130, 260, 220, 100, 160, 160, 160];
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, SCHEDULE_CONFIG.MEMBER_HEADERS.length)
    .setFontWeight('bold')
    .setBackground('#DCD5F5')
    .setFontColor('#24232A')
    .setHorizontalAlignment('center');
  widths.forEach(function (width, index) { sheet.setColumnWidth(index + 1, width); });
  const rows = Math.max(sheet.getMaxRows() - 1, 1);
  sheet.getRange(2, 6, rows, 3).setNumberFormat('yyyy-mm-dd hh:mm:ss');
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['승인 대기', '승인', '거절'], true)
    .setAllowInvalid(false)
    .build();
  sheet.getRange(2, 5, rows, 1).setDataValidation(rule);
}

function formatSessionSheet_(sheet) {
  const widths = [260, 150, 170, 170];
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, SCHEDULE_CONFIG.SESSION_HEADERS.length)
    .setFontWeight('bold')
    .setBackground('#E8E8E8')
    .setFontColor('#24232A');
  widths.forEach(function (width, index) { sheet.setColumnWidth(index + 1, width); });
  const rows = Math.max(sheet.getMaxRows() - 1, 1);
  sheet.getRange(2, 3, rows, 2).setNumberFormat('yyyy-mm-dd hh:mm:ss');
  if (!sheet.isSheetHidden()) sheet.hideSheet();
}

function findScheduleRow_(sheet, id) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    throw scheduleError_('SCHEDULE_NOT_FOUND', '해당 일정을 찾을 수 없습니다.');
  }

  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
  for (let index = 0; index < ids.length; index += 1) {
    if (String(ids[index][0]) === id) return index + 2;
  }
  throw scheduleError_('SCHEDULE_NOT_FOUND', '해당 일정을 찾을 수 없습니다.');
}

function withScheduleLock_(callback) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    throw scheduleError_('BUSY', '다른 일정을 처리 중입니다. 잠시 후 다시 시도해 주세요.');
  }

  try {
    return callback();
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}

function parsePayload_(e) {
  if (!e || !e.postData || !e.postData.contents) {
    throw scheduleError_('EMPTY_REQUEST', '전송된 내용이 없습니다.');
  }
  if (Number(e.contentLength || 0) > SCHEDULE_CONFIG.REQUEST_MAX_LENGTH) {
    throw scheduleError_('REQUEST_TOO_LARGE', '전송 내용이 너무 큽니다.');
  }

  try {
    return JSON.parse(e.postData.contents);
  } catch (error) {
    throw scheduleError_('INVALID_JSON', '전송 형식을 확인해 주세요.');
  }
}

function validateRequestId_(value) {
  const requestId = String(value || '');
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(requestId)) {
    throw scheduleError_('INVALID_REQUEST_ID', '요청 번호가 올바르지 않습니다.');
  }
  return requestId;
}

function validateScheduleId_(value) {
  const id = String(value || '');
  if (!/^[A-Za-z0-9_-]{10,80}$/.test(id)) {
    throw scheduleError_('INVALID_ID', '일정 ID가 올바르지 않습니다.');
  }
  return id;
}

function validateChoice_(label, value, allowed) {
  const normalized = String(value || '').trim();
  if (allowed.indexOf(normalized) === -1) {
    throw scheduleError_('INVALID_VALUE', label + ' 값을 다시 확인해 주세요.');
  }
  return normalized;
}

function parseDate_(value, label) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(String(value || ''));
  if (!Number.isFinite(date.getTime())) {
    throw scheduleError_('INVALID_DATE', label + ' 날짜와 시간을 확인해 주세요.');
  }
  const year = date.getFullYear();
  if (year < 2020 || year > 2100) {
    throw scheduleError_('INVALID_DATE', label + ' 연도는 2020년부터 2100년 사이여야 합니다.');
  }
  return date;
}

function toDateFromSheet_(value, label) {
  return parseDate_(value, label);
}

function normalizeSingleLine_(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function normalizeBoolean_(value) {
  return value === true || String(value).toLowerCase() === 'true';
}

function normalizeLimit_(value, maximum) {
  const parsed = Number(value || maximum);
  if (!Number.isFinite(parsed)) return maximum;
  return Math.max(1, Math.min(Math.floor(parsed), maximum));
}

function startOfDay_(date) {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  return result;
}

function safeSheetText_(value) {
  const text = String(value || '');
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function isValidEmail_(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}

function maskEmail_(value) {
  const parts = String(value || '').split('@');
  if (parts.length !== 2) return '설정됨';
  const local = parts[0];
  const visible = local.slice(0, Math.min(2, local.length));
  return visible + '***@' + parts[1];
}

function escapeHtml_(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function createSecureKey_() {
  return [Utilities.getUuid(), Utilities.getUuid()].join('').replace(/-/g, '');
}

function hasOwn_(object, key) {
  return Object.prototype.hasOwnProperty.call(object || {}, key);
}

function cacheKey_(requestId) {
  return 'schedule-result:' + requestId;
}

function setCachedResult_(requestId, result) {
  CacheService.getScriptCache().put(
    cacheKey_(requestId),
    JSON.stringify(result),
    SCHEDULE_CONFIG.REQUEST_CACHE_SECONDS
  );
}

function outputForGet_(parameters, value) {
  const callback = String(parameters.callback || '');
  if (!callback) return jsonOutput_(value);
  if (!/^[A-Za-z_$][0-9A-Za-z_$]{0,100}$/.test(callback)) {
    return ContentService.createTextOutput('/* 잘못된 callback */')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(callback + '(' + JSON.stringify(value) + ');')
    .setMimeType(ContentService.MimeType.JAVASCRIPT);
}

function jsonOutput_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

function scheduleError_(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function scheduleErrorResult_(code, message) {
  return { ok: false, error: { code: code, message: message } };
}

function errorToResult_(error) {
  return scheduleErrorResult_(
    error && error.code ? error.code : 'SERVER_ERROR',
    error && error.message ? error.message : '일정을 처리하는 중 오류가 발생했습니다.'
  );
}
