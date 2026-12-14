const CONTACT_CONFIG = Object.freeze({
  SHEET_NAME: '포트폴리오 문의',
  TIME_ZONE: 'Asia/Seoul',
  DAILY_LIMIT: 20,
  MESSAGE_MAX_LENGTH: 500,
  NAME_MAX_LENGTH: 40,
  RESULT_CACHE_SECONDS: 600,
  ALLOWED_TYPES: ['협업 제안', '질문', '기타']
});

/**
 * 최초 한 번 직접 실행합니다.
 * 현재 스프레드시트와 실행 계정의 이메일을 안전하게 Script Properties에 저장합니다.
 */
function setup() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error('문의 저장용 구글 시트에서 Apps Script를 열었는지 확인해 주세요.');
  }

  const notificationEmail = Session.getEffectiveUser().getEmail();
  if (!notificationEmail) {
    throw new Error('알림을 받을 이메일 주소를 확인할 수 없습니다.');
  }

  const properties = PropertiesService.getScriptProperties();
  properties.setProperties({
    SPREADSHEET_ID: spreadsheet.getId(),
    NOTIFICATION_EMAIL: notificationEmail
  });

  const sheet = getOrCreateInquirySheet_(spreadsheet);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, 5).setValues([
      ['접수 일시', '이름', '문의 종류', '내용', '이메일 알림']
    ]);
    sheet.getRange(1, 1, 1, 5).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }

  // 최초 실행 때 메일 권한도 함께 요청되도록 확인합니다.
  MailApp.getRemainingDailyQuota();
  console.log('설정 완료: ' + spreadsheet.getName() + ' / ' + notificationEmail);
}

/** GitHub Pages에서 보내는 문의를 처리합니다. */
function doPost(e) {
  let requestId = '';
  let result;

  try {
    const payload = parsePayload_(e);
    requestId = validateRequestId_(payload.requestId);
    setCachedResult_(requestId, { status: 'pending' });
    result = saveInquiryAndNotify_(payload);
  } catch (error) {
    result = {
      status: 'error',
      code: error.code || 'SERVER_ERROR',
      message: error.message || '전송 중 오류가 발생했습니다.'
    };
  }

  if (requestId) setCachedResult_(requestId, result);
  return jsonOutput_(result);
}

/**
 * 브라우저가 POST 처리 결과만 확인하는 읽기 전용 JSONP 주소입니다.
 * 이름과 문의 내용은 반환하지 않습니다.
 */
function doGet(e) {
  const parameters = e && e.parameter ? e.parameter : {};
  const callback = String(parameters.callback || '');
  const requestId = String(parameters.requestId || '');

  if (parameters.action !== 'status' ||
      !/^[A-Za-z_$][0-9A-Za-z_$]{0,100}$/.test(callback) ||
      !/^[A-Za-z0-9_-]{16,80}$/.test(requestId)) {
    return ContentService.createTextOutput('/* 잘못된 요청 */')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }

  const cached = CacheService.getScriptCache().get(cacheKey_(requestId));
  const result = cached ? JSON.parse(cached) : { status: 'pending' };
  return ContentService.createTextOutput(callback + '(' + JSON.stringify(result) + ');')
    .setMimeType(ContentService.MimeType.JAVASCRIPT);
}

function saveInquiryAndNotify_(payload) {
  const data = validateInquiry_(payload);

  // 봇이 채우는 숨김 입력칸입니다. 사람에게는 보이지 않습니다.
  if (data.website) {
    return { status: 'success', message: '전송됨' };
  }

  const config = getStoredConfig_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    throw contactError_('BUSY', '요청이 많습니다. 잠시 후 다시 시도해 주세요.');
  }

  let sheet;
  let row;

  try {
    const properties = PropertiesService.getScriptProperties();
    const today = Utilities.formatDate(new Date(), CONTACT_CONFIG.TIME_ZONE, 'yyyy-MM-dd');
    const savedDate = properties.getProperty('DAILY_DATE');
    const savedCount = savedDate === today
      ? Number(properties.getProperty('DAILY_COUNT') || 0)
      : 0;

    if (savedCount >= CONTACT_CONFIG.DAILY_LIMIT) {
      throw contactError_('DAILY_LIMIT', '오늘의 문의 접수가 마감되었습니다. 내일 다시 보내 주세요.');
    }

    const spreadsheet = SpreadsheetApp.openById(config.spreadsheetId);
    sheet = getOrCreateInquirySheet_(spreadsheet);
    row = sheet.getLastRow() + 1;
    sheet.getRange(row, 1, 1, 5).setValues([[
      new Date(),
      safeSheetText_(data.name),
      data.type,
      safeSheetText_(data.message),
      '전송 중'
    ]]);

    properties.setProperties({
      DAILY_DATE: today,
      DAILY_COUNT: String(savedCount + 1)
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  try {
    if (MailApp.getRemainingDailyQuota() < 1) {
      throw new Error('메일 발송 한도가 남아 있지 않습니다.');
    }

    MailApp.sendEmail({
      to: config.notificationEmail,
      subject: '[포트폴리오 문의] ' + data.type + ' · ' + data.name,
      body: [
        '포트폴리오에 새 문의가 도착했습니다.',
        '',
        '이름: ' + data.name,
        '문의 종류: ' + data.type,
        '',
        '내용:',
        data.message,
        '',
        '접수 시각: ' + Utilities.formatDate(new Date(), CONTACT_CONFIG.TIME_ZONE, 'yyyy-MM-dd HH:mm:ss')
      ].join('\n'),
      name: '포트폴리오 문의 알림'
    });

    sheet.getRange(row, 5).setValue('전송됨');
    return { status: 'success', message: '전송됨' };
  } catch (error) {
    sheet.getRange(row, 5).setValue('메일 실패');
    return {
      status: 'error',
      code: 'EMAIL_FAILED',
      message: '시트에는 저장됐지만 이메일 알림에 실패했습니다.'
    };
  }
}

function validateInquiry_(payload) {
  const name = String(payload.name || '').trim().replace(/\s+/g, ' ');
  const type = String(payload.type || '').trim();
  const message = String(payload.message || '').trim();
  const website = String(payload.website || '').trim();

  if (!name || name.length > CONTACT_CONFIG.NAME_MAX_LENGTH) {
    throw contactError_('INVALID_NAME', '이름은 1자 이상 40자 이하로 입력해 주세요.');
  }
  if (CONTACT_CONFIG.ALLOWED_TYPES.indexOf(type) === -1) {
    throw contactError_('INVALID_TYPE', '문의 종류를 다시 선택해 주세요.');
  }
  if (!message || message.length > CONTACT_CONFIG.MESSAGE_MAX_LENGTH) {
    throw contactError_('INVALID_MESSAGE', '내용은 1자 이상 500자 이하로 입력해 주세요.');
  }

  return { name: name, type: type, message: message, website: website };
}

function parsePayload_(e) {
  if (!e || !e.postData || !e.postData.contents) {
    throw contactError_('EMPTY_REQUEST', '전송된 내용이 없습니다.');
  }
  if (e.contentLength > 10000) {
    throw contactError_('REQUEST_TOO_LARGE', '전송 내용이 너무 큽니다.');
  }

  try {
    return JSON.parse(e.postData.contents);
  } catch (error) {
    throw contactError_('INVALID_JSON', '전송 형식을 확인해 주세요.');
  }
}

function validateRequestId_(value) {
  const requestId = String(value || '');
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(requestId)) {
    throw contactError_('INVALID_REQUEST_ID', '요청 번호가 올바르지 않습니다.');
  }
  return requestId;
}

function getStoredConfig_() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = properties.getProperty('SPREADSHEET_ID');
  const notificationEmail = properties.getProperty('NOTIFICATION_EMAIL');
  if (!spreadsheetId || !notificationEmail) {
    throw contactError_('NOT_CONFIGURED', 'Apps Script 편집기에서 setup 함수를 먼저 실행해 주세요.');
  }
  return { spreadsheetId: spreadsheetId, notificationEmail: notificationEmail };
}

function getOrCreateInquirySheet_(spreadsheet) {
  return spreadsheet.getSheetByName(CONTACT_CONFIG.SHEET_NAME) ||
    spreadsheet.insertSheet(CONTACT_CONFIG.SHEET_NAME);
}

function safeSheetText_(value) {
  const text = String(value);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function contactError_(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function cacheKey_(requestId) {
  return 'contact-result:' + requestId;
}

function setCachedResult_(requestId, result) {
  CacheService.getScriptCache().put(
    cacheKey_(requestId),
    JSON.stringify(result),
    CONTACT_CONFIG.RESULT_CACHE_SECONDS
  );
}

function jsonOutput_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
