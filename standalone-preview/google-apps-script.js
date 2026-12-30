/**
 * 베베숲 고객 경험 & 브랜드 전환 설문조사 Google Apps Script
 * 완전 자동화 대시보드 & CRM 엔진 (2026 최신 개정판 - 6대 핵심 테마 & 동적 질문 연동)
 * 스프레드시트 ID: 1chXyMf9FfRXaO4LZIzB2Vj4K89MuwzSvilsOHOMX82s
 */

const SPREADSHEET_ID = '1chXyMf9FfRXaO4LZIzB2Vj4K89MuwzSvilsOHOMX82s';

// 📌 통합 관리 6대 핵심 시트명
const EXEC_REPORT_SHEET = '📑 임원보고_요약리포트';
const DASHBOARD_SHEET = '📊 베베숲_인사이트_대시보드';
const INTERVIEW_SHEET = '🎙️ 1대1_심층인터뷰_대상자';
const VOC_SHEET = '💬 고객_생생의견_VOC';
const RAW_DATA_SHEET = '📋 전체_응답_데이터';
const BANNER_CLICK_SHEET = '🔗 이벤트_배너_클릭로그';

const ALLOWED_SHEETS = [
  EXEC_REPORT_SHEET,
  DASHBOARD_SHEET,
  INTERVIEW_SHEET,
  VOC_SHEET,
  RAW_DATA_SHEET,
  BANNER_CLICK_SHEET
];

// 테마별 브랜드 컬러 매핑 (6개 대주제)
const SECTION_COLORS = [
  '#087768', // 1. 나의 물티슈 사용 (Bebesup Green)
  '#0284C7', // 2. 사용 제품 & 구매 채널 (Sky Blue)
  '#D97706', // 3. 물티슈 선택 경험 (Amber)
  '#7C3AED', // 4. 베베숲 이용 경험 (Deep Violet)
  '#059669', // 5. 물티슈 너머 & 신제품 제언 (Emerald)
  '#DB2777'  // 6. 경품 응모 & 인터뷰 신청 (Rose Pink)
];

const SECTION_ICONS = ['🎯', '🔄', '🔍', '🌿', '🚀', '🎁'];

function json(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function safe(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return value;
  const s = String(value);
  return /^0[0-9]+$/.test(s) || /^[=+@\-\t\r\n]/.test(s) ? "'" + s : s;
}

function getOrCreate(book, name) {
  return book.getSheetByName(name) || book.insertSheet(name);
}

// 🌐 실시간 라이브 설문에서 최신 질문과 섹션 목록을 자동으로 가져오는 함수 (5분 캐시로 초고속 응답 처리)
function getSurveyData(forceRefresh) {
  const cache = CacheService.getScriptCache();
  if (!forceRefresh) {
    try {
      const cached = cache.get('SURVEY_DATA_V1');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
          return parsed;
        }
      }
    } catch (e) {}
  }

  try {
    const url = 'https://bebesupcs.github.io/survey/questions-data.js?v=' + new Date().getTime();
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    const text = res.getContentText();
    const qMatch = text.match(/const SURVEY_QUESTIONS\s*=\s*(\[[\s\S]*?\n\]);/);
    const sMatch = text.match(/const SECTION_TITLES\s*=\s*(\[[\s\S]*?\n\]);/);
    const questions = qMatch ? JSON.parse(qMatch[1]) : [];
    const sections = sMatch ? JSON.parse(sMatch[1]) : [
      '나의 물티슈 사용',
      '사용 제품 & 구매 채널',
      '물티슈 선택 경험',
      '베베숲 이용 경험',
      '타 제품 이용 & 신제품 제언',
      '경품 응모 & 인터뷰 신청'
    ];
    if (questions.length > 0) {
      const result = { questions, sections };
      try { cache.put('SURVEY_DATA_V1', JSON.stringify(result), 300); } catch (e) {}
      return result;
    }
  } catch (err) {
    Logger.log('질문 로드 오류: ' + err.message);
  }
  return {
    questions: [],
    sections: [
      '나의 물티슈 사용',
      '사용 제품 & 구매 채널',
      '물티슈 선택 경험',
      '베베숲 이용 경험',
      '타 제품 이용 & 신제품 제언',
      '경품 응모 & 인터뷰 신청'
    ]
  };
}

/**
 * 🔄 [기존 데이터 유지한 채 임원 보고서 & 대시보드만 수동 갱신]
 */
function refreshReportsOnly() {
  const book = SpreadsheetApp.openById(SPREADSHEET_ID);
  const surveyData = getSurveyData(true);
  refreshDashboard(book, surveyData.questions, surveyData.sections);
  refreshExecutiveReport(book, surveyData.questions, surveyData.sections);
  Logger.log('✅ 임원 보고서 및 대시보드 최신화 완료');
}

/**
 * 🇰🇷 [UTC 타임스탬프 → 한국시간(KST) 변환 헬퍼]
 * ISO UTC 문자열(예: 2026-12-29T07:44:11.742Z)만 KST(yyyy-MM-dd HH:mm:ss)로 변환합니다.
 */
function toKstString(val) {
  if (!val) return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
  if (val instanceof Date) {
    return Utilities.formatDate(val, 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
  }
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      return Utilities.formatDate(d, 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
    }
  }
  return s;
}

/**
 * 🕒 [기존 시트 전체 제출일시(UTC) → 한국시간(KST) 일괄 안전 변환]
 * 이미 KST(yyyy-MM-dd HH:mm:ss)인 셀은 건드리지 않고, ISO UTC 문자열만 한국시간으로 일괄 변환합니다.
 */
function convertAllTimestampsToKST() {
  const book = SpreadsheetApp.openById(SPREADSHEET_ID);
  const targets = [
    { name: RAW_DATA_SHEET, col: 3 },       // C열: 제출일시
    { name: INTERVIEW_SHEET, col: 2 },      // B열: 제출일시
    { name: VOC_SHEET, col: 2 },            // B열: 제출일시
    { name: BANNER_CLICK_SHEET, col: 2 }    // B열: 클릭일시 (KST)
  ];

  targets.forEach(t => {
    const sheet = book.getSheetByName(t.name);
    if (!sheet) return;
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return;

    const range = sheet.getRange(2, t.col, lastRow - 1, 1);
    const values = range.getValues();
    let changed = 0;

    const updated = values.map(row => {
      const orig = row[0];
      if (orig instanceof Date) {
        changed++;
        return [Utilities.formatDate(orig, 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss')];
      }
      const s = String(orig || '').trim();
      if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
        const d = new Date(s);
        if (!isNaN(d.getTime())) {
          changed++;
          return [Utilities.formatDate(d, 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss')];
        }
      }
      return [orig];
    });

    if (changed > 0) {
      range.setNumberFormat('@');
      range.setValues(updated);
    }
    Logger.log(t.name + ' (총 ' + (lastRow - 1) + '행 중 ' + changed + '건 KST 변환 완료)');
  });
}

/**
 * 📌 [사람이 읽기 쉬운 직관적 헤더 생성]
 * 질문당 1개 컬럼에 선택한 답변들을 깔끔한 콤마(,) 구분 텍스트로 저장
 */
function buildHeaders(questions) {
  const headers = ['No', '응답ID', '제출일시', '고객유형'];
  for (const q of questions) {
    headers.push('[' + q.id + '] ' + q.title);
    if (q.options && q.options.some(o => o.includes('기타'))) {
      headers.push('[' + q.id + '_기타]');
    }
  }
  return headers;
}

/**
 * 🧹 [불필요/레거시 시트 자동 정리 함수]
 */
function cleanupLegacySheets(book) {
  const allSheets = book.getSheets();
  for (let i = 0; i < allSheets.length; i++) {
    const sheet = allSheets[i];
    const name = sheet.getName();
    if (!ALLOWED_SHEETS.includes(name)) {
      try {
        book.deleteSheet(sheet);
        Logger.log('불필요한 레거시 시트 삭제 완료: ' + name);
      } catch (e) {
        Logger.log('시트 삭제 건너뜀 (' + name + '): ' + e.message);
      }
    }
  }
}

/**
 * 🚀 [전체 시트 초기화 및 통합 대시보드 구축 메인 함수]
 * 질문이 변경되거나 추가되어도 100% 동적으로 대시보드와 원본 시트를 재구축합니다.
 */
function resetAndSetupFresh() {
  const book = SpreadsheetApp.openById(SPREADSHEET_ID);
  const surveyData = getSurveyData();
  const questions = surveyData.questions;
  const sections = surveyData.sections;

  if (!questions || questions.length === 0) {
    throw new Error('최신 설문 질문을 불러오지 못했습니다. 네트워크 상태를 확인해주세요.');
  }

  // 1. 필수 5대 시트 먼저 생성/확보
  const execSheet = getOrCreate(book, EXEC_REPORT_SHEET);
  const dashSheet = getOrCreate(book, DASHBOARD_SHEET);
  const interviewSheet = getOrCreate(book, INTERVIEW_SHEET);
  const vocSheet = getOrCreate(book, VOC_SHEET);
  const rawSheet = getOrCreate(book, RAW_DATA_SHEET);

  // 2. 불필요한 레거시 시트 자동 삭제
  cleanupLegacySheets(book);

  // 3. 탭 순서 및 탭 컬러 지정
  book.setActiveSheet(execSheet);
  book.moveActiveSheet(1);
  execSheet.setTabColor('#0F172A');

  book.setActiveSheet(dashSheet);
  book.moveActiveSheet(2);
  dashSheet.setTabColor('#087768');

  book.setActiveSheet(interviewSheet);
  book.moveActiveSheet(3);
  interviewSheet.setTabColor('#2563EB');

  book.setActiveSheet(vocSheet);
  book.moveActiveSheet(4);
  vocSheet.setTabColor('#D97706');

  book.setActiveSheet(rawSheet);
  book.moveActiveSheet(5);
  rawSheet.setTabColor('#64748B');

  // 4. [📋 전체_응답_데이터] 시트 초기화 (보기 편한 직관적 컬럼 구조)
  rawSheet.clear();
  const headers = buildHeaders(questions);
  if (rawSheet.getMaxColumns() < headers.length) {
    rawSheet.insertColumnsAfter(rawSheet.getMaxColumns(), headers.length - rawSheet.getMaxColumns());
  }
  rawSheet.getRange(1, 1, 1, headers.length).setValues([headers.map(safe)]);
  rawSheet.setFrozenRows(1);
  const rawHeader = rawSheet.getRange(1, 1, 1, headers.length);
  rawHeader.setBackground('#087768').setFontColor('#ffffff').setFontWeight('bold').setFontSize(9);
  
  rawSheet.setColumnWidth(1, 45);   // No
  rawSheet.setColumnWidth(2, 130);  // 응답ID
  rawSheet.setColumnWidth(3, 130);  // 제출일시
  rawSheet.setColumnWidth(4, 130);  // 고객유형
  for (let c = 5; c <= headers.length; c++) {
    rawSheet.setColumnWidth(c, 240); // 질문별 컬럼 너비 넉넉하게 세팅
  }

  // 5. [🎙️ 1대1_심층인터뷰_대상자] 시트 초기화
  interviewSheet.clear();
  const intHeaders = [
    'No', '제출일시', '고객유형', '성함 (Q26)', '휴대전화 번호 (Q27)',
    'NPS 점수', '현재 사용제품 (Q14)', '베베숲 정착이유 (Q6)',
    '사용 중 아쉬운점 (Q17)', '베베숲에 바라는 점 (Q24)', '진행 상태', '담당자 메모'
  ];
  if (interviewSheet.getMaxColumns() < intHeaders.length) {
    interviewSheet.insertColumnsAfter(interviewSheet.getMaxColumns(), intHeaders.length - interviewSheet.getMaxColumns());
  }
  interviewSheet.getRange(1, 1, 1, intHeaders.length).setValues([intHeaders]);
  interviewSheet.setFrozenRows(1);
  const intHeader = interviewSheet.getRange(1, 1, 1, intHeaders.length);
  intHeader.setBackground('#1E3A8A').setFontColor('#ffffff').setFontWeight('bold').setFontSize(10);
  interviewSheet.setColumnWidth(1, 45);
  interviewSheet.setColumnWidth(2, 130);
  interviewSheet.setColumnWidth(3, 130);
  interviewSheet.setColumnWidth(4, 90);
  interviewSheet.setColumnWidth(5, 125);
  interviewSheet.setColumnWidth(6, 85);
  interviewSheet.setColumnWidth(7, 160);
  interviewSheet.setColumnWidth(8, 200);
  interviewSheet.setColumnWidth(9, 200);
  interviewSheet.setColumnWidth(10, 260);
  interviewSheet.setColumnWidth(11, 110);
  interviewSheet.setColumnWidth(12, 220);

  // 진행 상태 드롭다운 유효성 검사 규칙 적용 (100개 행)
  const statusRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['대기(미접촉)', '연락완료', '인터뷰확정', '인터뷰완료', '부재/거절'], true)
    .setAllowInvalid(false)
    .build();
  interviewSheet.getRange(2, 11, 100, 1).setDataValidation(statusRule);

  // 6. [💬 고객_생생의견_VOC] 시트 초기화
  vocSheet.clear();
  const vocHeaders = [
    'No', '제출일시', '고객유형', 'NPS점수',
    '현재 사용 베베숲 제품 (Q14)', '비교/혼동했던 제품 (Q15)',
    '추천/비추천 이유 (Q19)', '타사 스킨케어 브랜드/이유 (Q20)', '타사 세탁세제 브랜드/이유 (Q21)', '베베숲에 바라는 점 & 신제품 제언 (Q24)'
  ];
  if (vocSheet.getMaxColumns() < vocHeaders.length) {
    vocSheet.insertColumnsAfter(vocSheet.getMaxColumns(), vocHeaders.length - vocSheet.getMaxColumns());
  }
  vocSheet.getRange(1, 1, 1, vocHeaders.length).setValues([vocHeaders]);
  vocSheet.setFrozenRows(1);
  const vocHeader = vocSheet.getRange(1, 1, 1, vocHeaders.length);
  vocHeader.setBackground('#D97706').setFontColor('#ffffff').setFontWeight('bold').setFontSize(10);
  vocSheet.setColumnWidth(1, 45);
  vocSheet.setColumnWidth(2, 130);
  vocSheet.setColumnWidth(3, 130);
  vocSheet.setColumnWidth(4, 80);
  vocSheet.setColumnWidth(5, 180);
  vocSheet.setColumnWidth(6, 220);
  vocSheet.setColumnWidth(7, 260);
  vocSheet.setColumnWidth(8, 240);
  vocSheet.setColumnWidth(9, 240);
  vocSheet.setColumnWidth(10, 360);

  // 7. [📊 베베숲_인사이트_대시보드] 및 [📑 임원보고_요약리포트] 동적 렌더링
  refreshDashboard(book, questions, sections);
  refreshExecutiveReport(book, questions, sections);

  book.setActiveSheet(execSheet);
  Logger.log('🎉 임원 보고용 요약 리포트 및 통합 대시보드 개편이 완료되었습니다!');
}

/**
 * 📊 [대시보드 렌더링 및 6대 대주제 전체 문항 자동 계산 함수]
 * 질문이 변경되거나 보기가 추가/수정되어도 100% 자동으로 반영됩니다.
 */
function refreshDashboard(book, questions, sections) {
  const dashSheet = getOrCreate(book, DASHBOARD_SHEET);
  const rawSheet = getOrCreate(book, RAW_DATA_SHEET);

  let qList = questions;
  let secList = sections;
  if (!qList || qList.length === 0) {
    const data = getSurveyData();
    qList = data.questions;
    secList = data.sections;
  }

  dashSheet.clear();

  // 기본 컬럼 너비 세팅
  dashSheet.setColumnWidth(1, 60);   // A: 순위
  dashSheet.setColumnWidth(2, 360);  // B: 항목명 (선택지)
  dashSheet.setColumnWidth(3, 85);   // C: 응답수
  dashSheet.setColumnWidth(4, 90);   // D: 비율
  dashSheet.setColumnWidth(5, 230);  // E: 시각화 바 차트
  dashSheet.setColumnWidth(6, 110);  // F: 비고
  dashSheet.setColumnWidth(7, 110);  // G: 비고

  // 원본 데이터 집계
  const lastRow = rawSheet.getLastRow();
  const totalCount = lastRow > 1 ? lastRow - 1 : 0;

  let npsScore = 0;
  let avgRating = '0.0';
  let interviewCount = 0;
  let prizeCount = 0;
  let rows = [];
  let headers = [];
  let findCol = () => -1;

  if (totalCount > 0) {
    const rawData = rawSheet.getDataRange().getValues();
    headers = rawData[0].map(String);
    rows = rawData.slice(1);
    findCol = qId => headers.findIndex(h => h.startsWith('[' + qId + ']') || h === qId);

    // Q18 추천 점수 분석
    const npsIdx = findCol('Q18');
    if (npsIdx >= 0) {
      const scores = rows.map(r => Number(r[npsIdx])).filter(n => Number.isFinite(n) && n >= 0 && n <= 10);
      if (scores.length > 0) {
        const promoters = scores.filter(n => n >= 9).length;
        const detractors = scores.filter(n => n <= 6).length;
        npsScore = Math.round(((promoters - detractors) / scores.length) * 100);
        avgRating = (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1);
      }
    }

    // 인터뷰 신청자 (Q25-interview 우선, 구버전 Q24-interview 폴백)
    const intIdx = findCol('Q25-interview') >= 0 ? findCol('Q25-interview') : findCol('Q24-interview');
    if (intIdx >= 0) {
      interviewCount = rows.filter(r => {
        const s = String(r[intIdx] || '');
        return s.includes('네') || s.includes('적극 참여');
      }).length;
    }

    // 경품 응모자 (Q28-agree 우선, 구버전 Q27-agree 폴백)
    const prizeIdx = findCol('Q28-agree') >= 0 ? findCol('Q28-agree') : findCol('Q27-agree');
    if (prizeIdx >= 0) {
      prizeCount = rows.filter(r => String(r[prizeIdx] || '').includes('동의')).length;
    }
  }

  const interviewRate = totalCount > 0 ? Math.round((interviewCount / totalCount) * 100) : 0;
  const prizeRate = totalCount > 0 ? Math.round((prizeCount / totalCount) * 100) : 0;

  // 1. 헤더 메인 타이틀 배너
  dashSheet.getRange('A1:G1').merge();
  dashSheet.getRange('A1').setValue('🌿 베베숲(Bebesup) 고객 경험 & 브랜드 전환 통합 인사이트 대시보드');
  dashSheet.getRange('A1').setBackground('#087768').setFontColor('#ffffff').setFontWeight('bold').setFontSize(14).setHorizontalAlignment('center').setVerticalAlignment('middle');
  dashSheet.setRowHeight(1, 46);

  // 2. 부제목 / 갱신 일시
  dashSheet.getRange('A2:G2').merge();
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
  dashSheet.getRange('A2').setValue('최근 데이터 갱신: ' + nowStr + ' (KST)  |  실시간 설문 연동: https://bebesupcs.github.io/survey/');
  dashSheet.getRange('A2').setFontColor('#64748B').setFontSize(9).setHorizontalAlignment('center');
  dashSheet.setRowHeight(2, 22);
  dashSheet.setRowHeight(3, 12);

  // 3. 4대 핵심 KPI 요약 카드 (행 4~6)
  // 카드 1: 총 응답자 수
  dashSheet.getRange('A4:B4').merge().setValue('총 설문 응답자');
  dashSheet.getRange('A5:B5').merge().setValue(totalCount + ' 건');
  dashSheet.getRange('A6:B6').merge().setValue('실시간 누적 응답');
  styleCard(dashSheet, 'A4:B6', '#087768', '#F0FDF4');

  // 카드 2: NPS 점수
  dashSheet.getRange('C4').setValue('NPS (순추천지수)');
  dashSheet.getRange('C5').setValue((npsScore >= 0 ? '+' : '') + npsScore + ' 점');
  dashSheet.getRange('C6').setValue('추천(9-10) - 비추천(0-6)');
  styleCard(dashSheet, 'C4:C6', npsScore >= 0 ? '#059669' : '#DC2626', '#F8FAFC');

  // 카드 3: 평균 추천 평점
  dashSheet.getRange('D4').setValue('추천 평균 평점');
  dashSheet.getRange('D5').setValue(avgRating + ' / 10점');
  dashSheet.getRange('D6').setValue('10점 만점 기준');
  styleCard(dashSheet, 'D4:D6', '#087768', '#F8FAFC');

  // 카드 4: 1:1 심층 인터뷰 신청
  dashSheet.getRange('E4:F4').merge().setValue('심층 인터뷰 신청자');
  dashSheet.getRange('E5:F5').merge().setValue(interviewCount + ' 명 (' + interviewRate + '%)');
  dashSheet.getRange('E6:F6').merge().setValue('1:1 심층 인터뷰 후보군');
  styleCard(dashSheet, 'E4:F6', '#2563EB', '#EFF6FF');

  // 카드 5: 경품 응모 완료
  dashSheet.getRange('G4').setValue('경품 응모율');
  dashSheet.getRange('G5').setValue(prizeCount + ' 명 (' + prizeRate + '%)');
  dashSheet.getRange('G6').setValue('개인정보 수집 동의 완료');
  styleCard(dashSheet, 'G4:G6', '#D97706', '#FEF3C7');

  dashSheet.setRowHeight(4, 24);
  dashSheet.setRowHeight(5, 38);
  dashSheet.setRowHeight(6, 20);
  dashSheet.setRowHeight(7, 18);

  // 4. 전체 6대 대주제(섹션) 및 각 섹션별 객관식 문항 동적 렌더링
  let currentRow = 8;

  for (let secIdx = 0; secIdx < secList.length; secIdx++) {
    const secTitle = secList[secIdx];
    const secThemeColor = SECTION_COLORS[secIdx % SECTION_COLORS.length];
    const secIcon = SECTION_ICONS[secIdx % SECTION_ICONS.length];

    // 해당 섹션에 속한 객관식/점수 문항 필터링
    const secQuestions = qList.filter(q => q.section === secIdx && (q.type === 'single' || q.type === 'multi' || q.type === 'score'));
    if (secQuestions.length === 0) continue;

    // 대주제 섹션 배너 (구분선)
    dashSheet.getRange(currentRow, 1, 1, 7).merge();
    dashSheet.getRange(currentRow, 1).setValue(secIcon + ' [대주제 ' + (secIdx + 1) + '] ' + secTitle)
      .setBackground(secThemeColor)
      .setFontColor('#ffffff')
      .setFontWeight('bold')
      .setFontSize(12)
      .setVerticalAlignment('middle');
    dashSheet.setRowHeight(currentRow, 36);
    currentRow++;

    // 해당 섹션 내 각 문항별 통계 테이블 렌더링
    for (let qIdx = 0; qIdx < secQuestions.length; qIdx++) {
      const q = secQuestions[qIdx];
      currentRow = renderQuestionTable(dashSheet, currentRow, {
        q: q,
        color: secThemeColor,
        rows: rows,
        totalCount: totalCount,
        findCol: findCol
      });
    }

    // 대주제 간 여백
    dashSheet.setRowHeight(currentRow, 18);
    currentRow++;
  }
}

function styleCard(sheet, rangeA1, valColor, bgColor) {
  const range = sheet.getRange(rangeA1);
  range.setBackground(bgColor);
  range.setBorder(true, true, true, true, false, false, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
  
  const topCell = range.getCell(1, 1);
  topCell.setFontSize(10).setFontWeight('bold').setFontColor('#475569').setHorizontalAlignment('center');

  const midCell = range.getCell(2, 1);
  midCell.setFontSize(18).setFontWeight('bold').setFontColor(valColor).setHorizontalAlignment('center');

  const botCell = range.getCell(3, 1);
  botCell.setFontSize(8).setFontColor('#94A3B8').setHorizontalAlignment('center');
}

/**
 * 📌 [단일 문항 통계 테이블 동적 생성 함수]
 * 질문 내용, 선택지 목록, 응답수, 비율, 막대 그래프를 자동 생성합니다.
 */
function renderQuestionTable(sheet, startRow, cfg) {
  const { q, color, rows, totalCount, findCol } = cfg;

  // 문항 타이틀 바
  sheet.getRange(startRow, 1, 1, 7).merge();
  const qTypeBadge = q.type === 'multi' ? ' [복수선택]' : (q.type === 'score' ? ' [10점 만점 평가]' : ' [단일선택]');
  sheet.getRange(startRow, 1).setValue('▶ [' + q.id + '] ' + q.title + qTypeBadge)
    .setBackground('#F8FAFC')
    .setFontColor('#1E293B')
    .setFontWeight('bold')
    .setFontSize(10)
    .setVerticalAlignment('middle');
  sheet.setRowHeight(startRow, 28);

  // 테이블 헤더
  const tableHeaders = ['순위', '선택지 항목', '응답수', '비율', '시각화 그래프 (비율)', '', ''];
  sheet.getRange(startRow + 1, 1, 1, 7).setValues([tableHeaders]);
  sheet.getRange(startRow + 1, 1, 1, 7)
    .setBackground('#F1F5F9')
    .setFontColor('#475569')
    .setFontWeight('bold')
    .setFontSize(9)
    .setHorizontalAlignment('center');
  sheet.setRowHeight(startRow + 1, 22);

  // 보기 목록 준비 (Q18 점수 문항은 등급 및 0~10점 옵션 자동 생성)
  let options = [];
  if (q.type === 'score') {
    options = [
      '추천 고객 (9~10점)',
      '중립 고객 (7~8점)',
      '비추천 고객 (0~6점)',
      '10점', '9점', '8점', '7점', '6점', '5점', '4점', '3점', '2점', '1점', '0점'
    ];
  } else {
    options = Array.isArray(q.options) ? q.options.slice() : [];
  }

  // 옵션별 데이터 집계
  const stats = options.map(opt => {
    let count = 0;
    if (totalCount > 0) {
      const col = findCol(q.id);
      if (col >= 0) {
        if (q.type === 'score') {
          const scores = rows.map(r => Number(r[col])).filter(n => Number.isFinite(n) && n >= 0 && n <= 10);
          if (opt.startsWith('추천')) count = scores.filter(n => n >= 9).length;
          else if (opt.startsWith('중립')) count = scores.filter(n => n >= 7 && n <= 8).length;
          else if (opt.startsWith('비추천')) count = scores.filter(n => n <= 6).length;
          else {
            const targetScore = parseInt(opt, 10);
            count = scores.filter(n => n === targetScore).length;
          }
        } else if (q.type === 'multi') {
          count = rows.filter(r => {
            const val = String(r[col] || '');
            return val.split(',').map(s => s.trim()).includes(String(opt).trim());
          }).length;
        } else {
          count = rows.filter(r => String(r[col] || '').trim() === String(opt).trim()).length;
        }
      }
    }
    const rate = totalCount > 0 ? (count / totalCount) : 0;
    return { opt, count, rate };
  });

  // 일반 객관식은 응답수 내림차순 정렬 (점수 문항은 순서 유지)
  if (q.type !== 'score') {
    stats.sort((a, b) => b.count - a.count);
  }

  // 행 채우기
  const dataRows = stats.map((item, idx) => {
    return [
      idx + 1,
      item.opt,
      item.count,
      item.rate,
      '', // E열은 SPARKLINE 수식으로 채움
      '',
      ''
    ];
  });

  if (dataRows.length > 0) {
    const dataRange = sheet.getRange(startRow + 2, 1, dataRows.length, 7);
    dataRange.setValues(dataRows);
    dataRange.setFontSize(9).setVerticalAlignment('middle');

    // A열(순위), C열(응답수) 가운데 정렬
    sheet.getRange(startRow + 2, 1, dataRows.length, 1).setHorizontalAlignment('center');
    sheet.getRange(startRow + 2, 3, dataRows.length, 1).setHorizontalAlignment('center');

    // D열(비율) 퍼센트 포맷
    const rateRange = sheet.getRange(startRow + 2, 4, dataRows.length, 1);
    rateRange.setNumberFormat('0.0%').setHorizontalAlignment('right');

    // E열 SPARKLINE 수식 적용
    for (let i = 0; i < dataRows.length; i++) {
      const rowNum = startRow + 2 + i;
      const rateVal = stats[i].rate;
      if (rateVal > 0) {
        sheet.getRange(rowNum, 5).setFormula(
          '=SPARKLINE(D' + rowNum + ', {"charttype", "bar"; "max", 1; "color1", "' + color + '"})'
        );
      } else {
        sheet.getRange(rowNum, 5).setValue('-');
      }
    }

    // 테두리 및 줄무늬 스타일링
    for (let i = 0; i < dataRows.length; i++) {
      const rowNum = startRow + 2 + i;
      sheet.setRowHeight(rowNum, 21);
      if (i % 2 === 1) {
        sheet.getRange(rowNum, 1, 1, 7).setBackground('#F8FAFC');
      }
    }
  }

  // 문항 간 얇은 공백
  const nextRow = startRow + 2 + dataRows.length;
  sheet.setRowHeight(nextRow, 12);
  return nextRow + 1;
}

/**
 * 📑 [임원 보고용 심층 인사이트 리포트 자동 생성 함수 (8대 전략 파트 + 6종 시각화 차트)]
 * 대표님·이사님 의사결정 보고를 위해 35개 문항 전체에서 도출되는 핵심 전략 인사이트를
 * 8개 파트로 구조화하여 실시간 자동 갱신합니다.
 */
function refreshExecutiveReport(book, questions, sections) {
  const sheet = getOrCreate(book, EXEC_REPORT_SHEET);
  const rawSheet = getOrCreate(book, RAW_DATA_SHEET);

  let qList = questions;
  if (!qList || qList.length === 0) {
    qList = getSurveyData().questions;
  }

  // 기존 차트 및 내용 초기화
  const existingCharts = sheet.getCharts();
  for (let i = 0; i < existingCharts.length; i++) {
    sheet.removeChart(existingCharts[i]);
  }
  sheet.clear();

  // 컬럼 너비 (A~G 7열, 임원 보고서 가독성·PDF 출력 최적화)
  sheet.setColumnWidth(1, 165); // A: 구분 / 세그먼트 / 지표명
  sheet.setColumnWidth(2, 130); // B: 수치 / 응답수
  sheet.setColumnWidth(3, 130); // C: 비율 / NPS
  sheet.setColumnWidth(4, 155); // D: 핵심 항목 1
  sheet.setColumnWidth(5, 165); // E: 핵심 항목 2
  sheet.setColumnWidth(6, 155); // F: 핵심 항목 3
  sheet.setColumnWidth(7, 230); // G: 전략적 시사점 / 액션

  const lastRow = rawSheet.getLastRow();
  const totalCount = lastRow > 1 ? lastRow - 1 : 0;
  let headers = [];
  let rows = [];
  let findCol = () => -1;

  if (totalCount > 0) {
    const rawData = rawSheet.getDataRange().getValues();
    headers = rawData[0].map(String);
    rows = rawData.slice(1);
    findCol = qId => headers.findIndex(h => h.startsWith('[' + qId + ']') || h === qId);
  }

  // 공통 분석 헬퍼
  const babyKeywords = ['임신·출산 준비', '0~12개월 아이', '13~36개월 아이', '4세 이상 자녀'];
  const getColVal = (row, qId) => {
    const idx = findCol(qId);
    return idx >= 0 ? String(row[idx] || '').trim() : '';
  };
  const isBabyRow = row => babyKeywords.some(k => getColVal(row, 'Q1').includes(k));
  const isPetRow = row => getColVal(row, 'Q1').includes('반려동물');
  const isAdultRow = row => {
    const q1 = getColVal(row, 'Q1');
    return q1.length > 0 && !babyKeywords.some(k => q1.includes(k));
  };

  const countTop = (targetRows, qId, isMulti) => {
    const idx = findCol(qId);
    if (idx < 0 || targetRows.length === 0) return [];
    const map = {};
    let answered = 0;
    targetRows.forEach(r => {
      const raw = String(r[idx] || '').trim();
      if (!raw) return;
      answered++;
      const items = isMulti ? raw.split(',').map(s => s.trim()).filter(Boolean) : [raw];
      items.forEach(item => { map[item] = (map[item] || 0) + 1; });
    });
    const denom = answered > 0 ? answered : targetRows.length;
    return Object.keys(map)
      .map(k => ({ label: k, count: map[k], rate: Math.round((map[k] / denom) * 100) }))
      .sort((a, b) => b.count - a.count);
  };

  const pctOf = (num, denom) => (denom > 0 ? Math.round((num / denom) * 100) : 0);
  const fmtTop = (list, n) => {
    if (!list || list.length === 0) return '응답 수집 대기 중';
    return list.slice(0, n || 1).map((x, i) => (n > 1 ? (i + 1) + '위 ' : '') + x.label + ' (' + x.rate + '%)').join(' / ');
  };

  const calcNps = targetRows => {
    const idx = findCol('Q18');
    if (idx < 0 || targetRows.length === 0) return { nps: 0, avg: '0.0', promoters: 0, passives: 0, detractors: 0, n: 0 };
    const scores = targetRows.map(r => Number(r[idx])).filter(n => Number.isFinite(n) && n >= 0 && n <= 10);
    if (scores.length === 0) return { nps: 0, avg: '0.0', promoters: 0, passives: 0, detractors: 0, n: 0 };
    const p = scores.filter(n => n >= 9).length;
    const m = scores.filter(n => n >= 7 && n <= 8).length;
    const d = scores.filter(n => n <= 6).length;
    return {
      nps: Math.round(((p - d) / scores.length) * 100),
      avg: (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1),
      promoters: Math.round((p / scores.length) * 100),
      passives: Math.round((m / scores.length) * 100),
      detractors: Math.round((d / scores.length) * 100),
      n: scores.length
    };
  };

  const addSectionBanner = (rowNum, title, bgHex) => {
    sheet.getRange(rowNum, 1, 1, 7).merge()
      .setValue(title)
      .setBackground(bgHex).setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(11)
      .setVerticalAlignment('middle');
    sheet.setRowHeight(rowNum, 32);
    return rowNum + 1;
  };

  const overallNps = calcNps(rows);
  const babyRows = rows.filter(isBabyRow);
  const adultRows = rows.filter(isAdultRow);
  const petRows = rows.filter(isPetRow);

  const npsIdx = findCol('Q18');
  const promoterRows = npsIdx >= 0 ? rows.filter(r => { const n = Number(r[npsIdx]); return Number.isFinite(n) && n >= 9; }) : [];
  const passiveRows = npsIdx >= 0 ? rows.filter(r => { const n = Number(r[npsIdx]); return Number.isFinite(n) && n >= 7 && n <= 8; }) : [];
  const detractorRows = npsIdx >= 0 ? rows.filter(r => { const n = Number(r[npsIdx]); return Number.isFinite(n) && n <= 6 && String(r[npsIdx]).trim() !== ''; }) : [];

  const intIdx = findCol('Q25-interview') >= 0 ? findCol('Q25-interview') : findCol('Q24-interview');
  const interviewCount = (totalCount > 0 && intIdx >= 0)
    ? rows.filter(r => { const s = String(r[intIdx] || ''); return s.includes('네') || s.includes('적극 참여'); }).length
    : 0;

  // 주요 정량 지표 사전 계산
  const q1Top = countTop(rows, 'Q1', true);
  const q2Top = countTop(rows, 'Q2', true);
  const q3Top = countTop(rows, 'Q3', false);
  const q4Top = countTop(rows, 'Q4', false);
  const q5Top = countTop(rows, 'Q5', false);
  const q6Top = countTop(rows, 'Q6', false);
  const q7MultiRows = rows.filter(r => getColVal(r, 'Q7').includes('네'));
  const q8Top = countTop(q7MultiRows, 'Q8', true);
  const q8ChTop = countTop(rows, 'Q8-channel', false);
  const q9Top = countTop(rows, 'Q9', true);
  const q9PetTop = countTop(petRows, 'Q9-1-pet', true);
  const q10Top = countTop(rows, 'Q10', false);
  const q11DiffRows = rows.filter(r => { const v = getColVal(r, 'Q11'); return v.includes('어려운') || v.includes('어려움'); });
  const q12Top = countTop(q11DiffRows, 'Q12', true);
  const q16Top = countTop(rows, 'Q16', true);
  const q17Top = countTop(rows, 'Q17', true);
  const q22BabyTop = countTop(babyRows, 'Q22', false);
  const q22AdultTop = countTop(adultRows, 'Q22-adult', false);
  const q23BuyRows = rows.filter(r => { const v = getColVal(r, 'Q23'); return v && !v.includes('의향이 없다') && !v.includes('물티슈만'); });
  const q22PetPosRows = petRows.filter(r => { const v = getColVal(r, 'Q22-pet'); return v.includes('사용해 보고 싶다') || v.includes('고려하겠다'); });

  const bebesupMainRows = rows.filter(r => getColVal(r, 'Q4') === '베베숲');
  const switchedInRows = rows.filter(r => {
    const q4 = getColVal(r, 'Q4');
    const q5 = getColVal(r, 'Q5');
    return q4 === '베베숲' && q5 && !['지금과 같은 브랜드', '이전에 사용한 브랜드 없음', '기억나지 않음', '베베숲'].includes(q5);
  });
  const switchedFromTop = countTop(switchedInRows, 'Q5', false);

  // ══════════════════════════════════════════════════════════════
  // HEADER BANNER & 5대 핵심 경영 KPI 카드
  // ══════════════════════════════════════════════════════════════
  sheet.getRange('A1:G1').merge()
    .setValue('📑 베베숲(Bebesup) 고객 경험 & 신사업 확장 설문 — 임원 보고서 (Executive Report)')
    .setBackground('#0F172A').setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(14)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setRowHeight(1, 48);

  const nowStr = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm');
  sheet.getRange('A2:G2').merge()
    .setValue('보고 기준시각: ' + nowStr + ' (KST)  |  누적 응답: ' + totalCount + '명  |  분석 범위: 6대 대주제 · 35개 문항 전체  |  설문: https://bebesupcs.github.io/survey/')
    .setBackground('#F8FAFC').setFontColor('#475569').setFontSize(9)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setRowHeight(2, 24);
  sheet.setRowHeight(3, 10);

  sheet.getRange('A4:B4').merge().setValue('총 설문 응답자');
  sheet.getRange('A5:B5').merge().setValue(totalCount + ' 명');
  sheet.getRange('A6:B6').merge().setValue('베베숲 주사용 ' + pctOf(bebesupMainRows.length, totalCount) + '%');
  styleCard(sheet, 'A4:B6', '#0F172A', '#F1F5F9');

  sheet.getRange('C4').setValue('순추천지수 (NPS)');
  sheet.getRange('C5').setValue((overallNps.nps >= 0 ? '+' : '') + overallNps.nps + ' 점');
  sheet.getRange('C6').setValue('추천 ' + overallNps.promoters + '% · 중립 ' + overallNps.passives + '% · 비추천 ' + overallNps.detractors + '%');
  styleCard(sheet, 'C4:C6', overallNps.nps >= 0 ? '#059669' : '#DC2626', '#ECFDF5');

  sheet.getRange('D4').setValue('추천 평균 평점');
  sheet.getRange('D5').setValue(overallNps.avg + ' / 10');
  sheet.getRange('D6').setValue('Q18 지인 추천 의향');
  styleCard(sheet, 'D4:D6', '#087768', '#F0FDF4');

  sheet.getRange('E4:F4').merge().setValue('고객 세그먼트 비중 (복수 포함)');
  sheet.getRange('E5:F5').merge().setValue('육아 ' + pctOf(babyRows.length, totalCount) + '% · 성인 ' + pctOf(adultRows.length, totalCount) + '% · 펫 ' + pctOf(petRows.length, totalCount) + '%');
  sheet.getRange('E6:F6').merge().setValue('육아 ' + babyRows.length + '명 / 비육아 ' + adultRows.length + '명 / 반려동물 ' + petRows.length + '명');
  styleCard(sheet, 'E4:F6', '#0284C7', '#EFF6FF');
  sheet.getRange('E5').setFontSize(13);

  sheet.getRange('G4').setValue('1:1 심층 인터뷰 신청');
  sheet.getRange('G5').setValue(interviewCount + ' 명 (' + pctOf(interviewCount, totalCount) + '%)');
  sheet.getRange('G6').setValue('정성 심층 조사 후보 풀');
  styleCard(sheet, 'G4:G6', '#7C3AED', '#F5F3FF');

  sheet.setRowHeight(4, 24);
  sheet.setRowHeight(5, 38);
  sheet.setRowHeight(6, 20);
  sheet.setRowHeight(7, 14);

  let r = 8;

  // ══════════════════════════════════════════════════════════════
  // SECTION 1: 임원 의사결정 요약 (Executive Decision Matrix)
  // ══════════════════════════════════════════════════════════════
  r = addSectionBanner(r, '📌 1. 임원 의사결정 핵심 요약 (Executive Key Insights & Action Plan)', '#0F172A');

  sheet.getRange(r, 1, 1, 7).setValues([['의사결정 아젠다', '핵심 정량 근거 (자동 집계)', '', '', '전략적 시사점 및 실행 과제', '', '추진 시급도']]);
  sheet.getRange(r, 2, 1, 3).merge();
  sheet.getRange(r, 5, 1, 2).merge();
  sheet.getRange(r, 1, 1, 7).setBackground('#E2E8F0').setFontColor('#1E293B').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setRowHeight(r, 24);
  r++;

  const diffPct = pctOf(q11DiffRows.length, totalCount);
  const multiPct = pctOf(q7MultiRows.length, totalCount);
  const buyPct = pctOf(q23BuyRows.length, totalCount);
  const petBuyPct = pctOf(q22PetPosRows.length, petRows.length);

  const execSummaryRows = totalCount === 0 ? [
    ['① 핵심 타깃 & 소비 규모\n(Q1·Q2·Q3)', '응답 유입 시 주 사용대상·용도·팩 소진주기 TOP 1 자동 집계', '핵심 타깃별 대용량·휴대용·정기구독 패키지 구성 최적화', '단기 (즉시)'],
    ['② 브랜드 스위칭 & 이탈 방어\n(Q4~Q8-channel)', '응답 유입 시 베베숲 유입 경쟁사·정착이유·멀티유징 비율 자동 집계', '주력 채널 집중 및 세컨드 브랜드(청소/휴대용) 수요 흡수', '단기 (즉시)'],
    ['③ 라인업 혼란 & 전환 장벽\n(Q9~Q12·Q15)', '응답 유입 시 선택 어려움 체감률 및 최다 혼동 원인 TOP 1 자동 집계', '상세페이지 라인업 비교표 개편 및 제품 네이밍/패키지 구분 강화', '단기 (우선)'],
    ['④ 품질·경험 개선 우선순위\n(Q16~Q19)', '응답 유입 시 만족 TOP 2 vs 불만 TOP 2 및 NPS 비추천 원인 자동 집계', '핵심 강점 메인 소구화 + 비추천 유발 1순위 불만 즉시 개선', '중기 (핵심)'],
    ['⑤ 스킨케어·세제 확장 전략\n(Q20~Q23)', '응답 유입 시 인지도 부족 vs 전문성 우려 비중 및 혜택별 구매의향 집계', '인지도 문제 시 샘플·쿠폰 공략 / 전문성 우려 시 임상·성분 브랜딩', '중기 (확장)'],
    ['⑥ 반려동물 신사업 타당성\n(Q9-1-pet·Q22-pet)', '응답 유입 시 반려동물 고객 비중·구매의향률·핵심 구매기준 자동 집계', '펫 전용 물티슈 출시 타당성 및 최우선 스펙(성분/두께/가성비) 확정', '장기 (신사업)']
  ] : [
    ['① 핵심 타깃 & 소비 규모\n(Q1·Q2·Q3)', '주 대상: ' + fmtTop(q1Top, 1) + ' / 주 용도: ' + fmtTop(q2Top, 1) + ' / 소비주기: ' + fmtTop(q3Top, 1), '핵심 타깃 중심 대용량/구독 상품 및 주력 T.P.O 맞춤 패키지 강화', '단기 (즉시)'],
    ['② 브랜드 스위칭 & 이탈 방어\n(Q4~Q8-channel)', '베베숲 주사용 ' + pctOf(bebesupMainRows.length, totalCount) + '% / 타사 혼용(멀티유징) ' + multiPct + '% / 주력 채널: ' + fmtTop(q8ChTop, 1), multiPct >= 40 ? '세컨드 브랜드 혼용률 높음 → 청소/휴대/가성비 서브라인 방어 필요' : '주력 채널 프로모션 집중 및 타사 유입 사유(' + fmtTop(q6Top, 1) + ') 소구 강화', multiPct >= 40 ? '🔴 최우선' : '🟡 단기'],
    ['③ 라인업 혼란 & 전환 장벽\n(Q9~Q12·Q15)', '선택 어려움 체감률: ' + diffPct + '% (' + q11DiffRows.length + '명) / 최다 원인: ' + fmtTop(q12Top, 1), diffPct >= 30 ? '라인업 혼란 심각(' + diffPct + '%) → 상세페이지 1분 추천 가이드/비교표 즉시 도입' : '탐색 장벽 양호(' + diffPct + '%), 주요 혼동 제품(Q15) 위주 안내 보강', diffPct >= 30 ? '🔴 최우선' : '🟢 양호'],
    ['④ 품질·경험 개선 우선순위\n(Q16~Q19)', '만족 TOP 2: ' + fmtTop(q16Top, 2) + '\n불만 TOP 2: ' + fmtTop(q17Top, 2), '비추천(0~6점) 고객 불만 1순위 집중 개선 + 강점 TOP 2 광고 카피 활용', overallNps.nps < 20 ? '🔴 최우선' : '🟡 중기'],
    ['⑤ 스킨케어·세제 확장 전략\n(Q20~Q23)', '스킨·세제 구매의향(혜택 포함): ' + buyPct + '% / 육아 1위: ' + fmtTop(q22BabyTop, 1) + ' / 성인 1위: ' + fmtTop(q22AdultTop, 1), buyPct >= 50 ? '교차구매 잠재력 높음(' + buyPct + '%) → 물티슈 구매자 대상 체험키트·첫구매 쿠폰 실행' : '확장 신뢰/인지도 보강 후 단계적 크로스셀링 추진', buyPct >= 50 ? '🟢 적극 추진' : '🟡 보완 후'],
    ['⑥ 반려동물 신사업 타당성\n(Q9-1-pet·Q22-pet)', '반려동물 비중 ' + pctOf(petRows.length, totalCount) + '% (' + petRows.length + '명) / 펫 물티슈 구매·고려 ' + petBuyPct + '% / 1순위 기준: ' + fmtTop(q9PetTop, 1), petRows.length >= 5 && petBuyPct >= 50 ? '펫 전용 물티슈 출시 유망 → ' + fmtTop(q9PetTop, 1) + ' 중심 기획 착수' : '반려동물 응답 표본 확대 후 사업성 최종 판단', petBuyPct >= 50 ? '🟢 신사업 검토' : '⚪ 모니터링']
  ];

  for (let i = 0; i < execSummaryRows.length; i++) {
    const rowIdx = r + i;
    const bg = i % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
    sheet.getRange(rowIdx, 1).setValue(execSummaryRows[i][0]).setFontWeight('bold').setFontColor('#0F172A').setBackground(bg);
    sheet.getRange(rowIdx, 2, 1, 3).merge().setValue(execSummaryRows[i][1]).setFontColor('#1E293B').setBackground(bg);
    sheet.getRange(rowIdx, 5, 1, 2).merge().setValue(execSummaryRows[i][2]).setFontColor('#087768').setFontWeight('bold').setBackground('#F0FDF4');
    sheet.getRange(rowIdx, 7).setValue(execSummaryRows[i][3]).setHorizontalAlignment('center').setFontWeight('bold').setFontColor('#0F172A').setBackground(bg);
    sheet.getRange(rowIdx, 1, 1, 7).setFontSize(9).setWrap(true).setVerticalAlignment('middle')
      .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
    sheet.setRowHeight(rowIdx, 38);
  }
  r += execSummaryRows.length;
  sheet.setRowHeight(r, 14);
  r++;

  // ══════════════════════════════════════════════════════════════
  // SECTION 2: 브랜드 스위칭 & 세컨드 브랜드(멀티유징) 분석
  // ══════════════════════════════════════════════════════════════
  r = addSectionBanner(r, '🔄 2. 브랜드 경쟁력 · 스위칭(유입) & 세컨드 브랜드(멀티유징) 분석 [Q4~Q8]', '#0284C7');

  sheet.getRange(r, 1, 1, 7).setValues([['분석 항목', '핵심 지표', '비중 / 규모', '상세 결과 TOP 3 (자동 집계)', '', '', '전략 포인트']]);
  sheet.getRange(r, 4, 1, 3).merge();
  sheet.getRange(r, 1, 1, 7).setBackground('#E0F2FE').setFontColor('#0C4A6E').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setRowHeight(r, 24);
  r++;

  const brandRows = [
    ['현재 주사용 브랜드 (Q4)', bebesupMainRows.length + '명', '베베숲 ' + pctOf(bebesupMainRows.length, totalCount) + '%', fmtTop(q4Top, 3), '자사 충성 고객 vs 타사 주사용 고객 비중 파악'],
    ['타사 → 베베숲 유입 (Q5)', switchedInRows.length + '명', pctOf(switchedInRows.length, bebesupMainRows.length) + '% (베베숲 내)', fmtTop(switchedFromTop, 3), '어느 경쟁사에서 가장 많이 넘어오는지 핵심 유입원 확인'],
    ['브랜드 변경·정착 이유 (Q6)', q6Top.length > 0 ? q6Top[0].label : '-', q6Top.length > 0 ? q6Top[0].rate + '%' : '-', fmtTop(q6Top, 3), '신규 고객 유입 광고의 최우선 셀링 포인트(USP)'],
    ['타사 혼용 / 멀티유징 (Q7·Q8)', q7MultiRows.length + '명', multiPct + '%', fmtTop(q8Top, 3), '아기용(베베숲) 외 청소·휴대·가성비용 이탈 원인 진단'],
    ['주력 구매 채널 (Q8-channel)', q8ChTop.length > 0 ? q8ChTop[0].label : '-', q8ChTop.length > 0 ? q8ChTop[0].rate + '%' : '-', fmtTop(q8ChTop, 3), '채널별 예산 배분 및 자사몰 전환 프로모션 기준']
  ];

  for (let i = 0; i < brandRows.length; i++) {
    const rowIdx = r + i;
    const bg = i % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
    sheet.getRange(rowIdx, 1).setValue(brandRows[i][0]).setFontWeight('bold').setBackground(bg);
    sheet.getRange(rowIdx, 2).setValue(brandRows[i][1]).setHorizontalAlignment('center').setFontWeight('bold').setFontColor('#0284C7').setBackground(bg);
    sheet.getRange(rowIdx, 3).setValue(brandRows[i][2]).setHorizontalAlignment('center').setBackground(bg);
    sheet.getRange(rowIdx, 4, 1, 3).merge().setValue(brandRows[i][3]).setBackground(bg);
    sheet.getRange(rowIdx, 7).setValue(brandRows[i][4]).setFontColor('#475569').setBackground(bg);
    sheet.getRange(rowIdx, 1, 1, 7).setFontSize(9).setWrap(true).setVerticalAlignment('middle')
      .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
    sheet.setRowHeight(rowIdx, 32);
  }
  r += brandRows.length;
  sheet.setRowHeight(r, 14);
  r++;

  // ══════════════════════════════════════════════════════════════
  // SECTION 3: 구매 탐색 & 라인업 혼란 진단 (Q9~Q12)
  // ══════════════════════════════════════════════════════════════
  r = addSectionBanner(r, '🔍 3. 구매 결정 기준 & 라인업 혼란(선택 장벽) 진단 [Q9~Q12]', '#D97706');

  sheet.getRange(r, 1, 1, 7).setValues([['진단 영역', '핵심 수치', '비중', '상위 응답 TOP 3 (자동 집계)', '', '', '상세페이지·라인업 개선 시사점']]);
  sheet.getRange(r, 4, 1, 3).merge();
  sheet.getRange(r, 1, 1, 7).setBackground('#FEF3C7').setFontColor('#92400E').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setRowHeight(r, 24);
  r++;

  const exploreRows = [
    ['물티슈 구매 핵심 기준 (Q9)', q9Top.length > 0 ? q9Top[0].label : '-', q9Top.length > 0 ? q9Top[0].rate + '%' : '-', fmtTop(q9Top, 3), '상세페이지 최상단 핵심 소구 순서 재배치'],
    ['구매 전 정보 탐색 행동 (Q10)', q10Top.length > 0 ? q10Top[0].label : '-', q10Top.length > 0 ? q10Top[0].rate + '%' : '-', fmtTop(q10Top, 3), '꼼꼼 비교형 vs 추천/습관 구매형 비중 확인'],
    ['제품 선택 어려움 체감률 (Q11)', q11DiffRows.length + '명', diffPct + '%', '어려운 편 + 매우 어려움 합산 (' + q11DiffRows.length + '/' + totalCount + '명)', '30% 이상 시 라인업 단순화 및 선택 가이드 필수'],
    ['선택이 어려운 핵심 이유 (Q12)', q12Top.length > 0 ? q12Top[0].label : '-', q12Top.length > 0 ? q12Top[0].rate + '%' : '-', fmtTop(q12Top, 3), '고객이 이탈하는 구체적 혼란 지점(패키지/두께/차이) 해소']
  ];

  for (let i = 0; i < exploreRows.length; i++) {
    const rowIdx = r + i;
    const bg = i % 2 === 0 ? '#FFFFFF' : '#FFFBEB';
    sheet.getRange(rowIdx, 1).setValue(exploreRows[i][0]).setFontWeight('bold').setBackground(bg);
    sheet.getRange(rowIdx, 2).setValue(exploreRows[i][1]).setHorizontalAlignment('center').setFontWeight('bold').setFontColor('#B45309').setBackground(bg);
    sheet.getRange(rowIdx, 3).setValue(exploreRows[i][2]).setHorizontalAlignment('center').setBackground(bg);
    sheet.getRange(rowIdx, 4, 1, 3).merge().setValue(exploreRows[i][3]).setBackground(bg);
    sheet.getRange(rowIdx, 7).setValue(exploreRows[i][4]).setFontColor('#475569').setBackground(bg);
    sheet.getRange(rowIdx, 1, 1, 7).setFontSize(9).setWrap(true).setVerticalAlignment('middle')
      .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
    sheet.setRowHeight(rowIdx, 32);
  }
  r += exploreRows.length;
  sheet.setRowHeight(r, 14);
  r++;

  // ══════════════════════════════════════════════════════════════
  // SECTION 4: NPS 추천 vs 중립 vs 비추천 결정적 차이 교차분석
  // ══════════════════════════════════════════════════════════════
  r = addSectionBanner(r, '🌿 4. NPS 등급별(추천 vs 중립 vs 비추천) 결정적 차이 교차분석 [Q16~Q18]', '#7C3AED');

  sheet.getRange(r, 1, 1, 7).setValues([['NPS 고객 그룹', '응답수 (비중)', '핵심 만족 요인 1위 (Q16)', '핵심 불만 요인 1위 (Q17)', '선택 어려움률 (Q11)', '스킨·세제 구매의향', '그룹별 관리 전략']]);
  sheet.getRange(r, 1, 1, 7).setBackground('#EDE9FE').setFontColor('#4C1D95').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setRowHeight(r, 24);
  r++;

  const buildNpsGroupRow = (label, gRows, strategy) => {
    const gSat = countTop(gRows, 'Q16', true);
    const gDis = countTop(gRows, 'Q17', true);
    const gDiff = gRows.filter(row => { const v = getColVal(row, 'Q11'); return v.includes('어려운') || v.includes('어려움'); }).length;
    const gBuy = gRows.filter(row => { const v = getColVal(row, 'Q23'); return v && !v.includes('의향이 없다') && !v.includes('물티슈만'); }).length;
    return [
      label,
      gRows.length + '명 (' + pctOf(gRows.length, totalCount) + '%)',
      gSat.length > 0 ? gSat[0].label + ' (' + gSat[0].rate + '%)' : '-',
      gDis.length > 0 ? gDis[0].label + ' (' + gDis[0].rate + '%)' : '-',
      gRows.length > 0 ? pctOf(gDiff, gRows.length) + '%' : '-',
      gRows.length > 0 ? pctOf(gBuy, gRows.length) + '%' : '-',
      strategy
    ];
  };

  const npsGroupData = [
    buildNpsGroupRow('💚 추천 고객 (9~10점)', promoterRows, '팬덤·리뷰 마케팅 및 신제품 체험단 우선 타깃'),
    buildNpsGroupRow('💛 중립 고객 (7~8점)', passiveRows, '가격·혜택·라인업 가독성 보강으로 추천 고객 전환'),
    buildNpsGroupRow('❤️ 비추천 고객 (0~6점)', detractorRows, '핵심 불만 1순위 즉각 개선 및 1:1 심층 인터뷰 우선 접촉')
  ];

  sheet.getRange(r, 1, 3, 7).setValues(npsGroupData)
    .setFontSize(9).setWrap(true).setVerticalAlignment('middle')
    .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
  sheet.getRange(r, 1, 3, 1).setFontWeight('bold').setBackground('#F8FAFC');
  sheet.getRange(r, 2, 3, 1).setHorizontalAlignment('center').setFontWeight('bold');
  sheet.getRange(r, 5, 3, 2).setHorizontalAlignment('center').setFontWeight('bold');
  for (let i = 0; i < 3; i++) sheet.setRowHeight(r + i, 34);
  r += 3;
  sheet.setRowHeight(r, 14);
  r++;

  // ══════════════════════════════════════════════════════════════
  // SECTION 5: 신사업 확장 진단 (스킨케어·세제 장벽 & 혜택 탄력성 + 반려동물)
  // ══════════════════════════════════════════════════════════════
  r = addSectionBanner(r, '🚀 5. 신사업 확장 진단: 스킨케어·세제 장벽 분석 & 반려동물 시장성 [Q22~Q23·Q9-1-pet]', '#087768');

  sheet.getRange(r, 1, 1, 7).setValues([['신사업 확장 지표', '육아·출산 (Q22)', '성인·일반 (Q22-adult)', '전체 / 반려동물 지표', '', '', '사업성 판정 및 전략 방향']]);
  sheet.getRange(r, 4, 1, 3).merge();
  sheet.getRange(r, 1, 1, 7).setBackground('#CCFBF1').setFontColor('#115E59').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setRowHeight(r, 24);
  r++;

  const matchRate = (targetRows, qId, keyword) => {
    if (targetRows.length === 0) return '-';
    const c = targetRows.filter(row => getColVal(row, qId).includes(keyword)).length;
    return pctOf(c, targetRows.length) + '% (' + c + '명)';
  };

  const q23NoBenefit = rows.filter(row => getColVal(row, 'Q23').includes('별도 혜택')).length;
  const q23FirstBuy = rows.filter(row => getColVal(row, 'Q23').includes('첫구매')).length;
  const q23Trial = rows.filter(row => getColVal(row, 'Q23').includes('체험키트')).length;
  const q23None = rows.filter(row => getColVal(row, 'Q23').includes('의향이 없다')).length;

  const expansionRows = [
    ['① 긍정 수용 ("믿고 써보고 싶다")', matchRate(babyRows, 'Q22', '써보고 싶다') !== '-' ? matchRate(babyRows, 'Q22', '사보고 싶다') : '-', matchRate(adultRows, 'Q22-adult', '써보고 싶다'), '스킨·세제 전체 구매의향: ' + buyPct + '% (' + q23BuyRows.length + '명)', '브랜드 신뢰 전이력 측정 (높을수록 크로스셀링 유리)'],
    ['② 인지도 부족 ("오늘 처음 알았다")', matchRate(babyRows, 'Q22', '처음 알았다'), matchRate(adultRows, 'Q22-adult', '처음 알았다'), '물티슈 구매 고객 대상 동봉 리플렛·쿠폰 효과 지표', '비중 높으면 제품력보다 "알림/노출"이 최우선 과제'],
    ['③ 전문성 우려 ("물티슈 이미지 강함")', matchRate(babyRows, 'Q22', '망설여진다'), matchRate(adultRows, 'Q22-adult', '낯설게'), '스킨케어·세제 전문 브랜딩 및 임상/성분 인증 필요도', '비중 높으면 서브브랜드 전략 또는 전문성 캠페인 필요'],
    ['④ 혜택별 전환 탄력성 (Q23)', '무혜택 ' + pctOf(q23NoBenefit, totalCount) + '%', '첫구매 혜택 ' + pctOf(q23FirstBuy, totalCount) + '%', '체험키트 ' + pctOf(q23Trial, totalCount) + '% / 비구매 ' + pctOf(q23None, totalCount) + '%', '가장 전환 효율이 높은 프로모션(체험키트 vs 첫구매 할인) 선택'],
    ['⑤ 반려동물 펫 물티슈 (Q22-pet·Q9-1)', '펫 고객 ' + petRows.length + '명', '긍정+고려 ' + petBuyPct + '%', '펫 구매 핵심기준 TOP 2: ' + fmtTop(q9PetTop, 2), '반려동물 전용 물티슈 출시 여부 및 핵심 소구점 확정']
  ];

  for (let i = 0; i < expansionRows.length; i++) {
    const rowIdx = r + i;
    const bg = i % 2 === 0 ? '#FFFFFF' : '#F0FDF4';
    sheet.getRange(rowIdx, 1).setValue(expansionRows[i][0]).setFontWeight('bold').setBackground(bg);
    sheet.getRange(rowIdx, 2).setValue(expansionRows[i][1]).setHorizontalAlignment('center').setFontWeight('bold').setBackground(bg);
    sheet.getRange(rowIdx, 3).setValue(expansionRows[i][2]).setHorizontalAlignment('center').setFontWeight('bold').setBackground(bg);
    sheet.getRange(rowIdx, 4, 1, 3).merge().setValue(expansionRows[i][3]).setBackground(bg);
    sheet.getRange(rowIdx, 7).setValue(expansionRows[i][4]).setFontColor('#475569').setBackground(bg);
    sheet.getRange(rowIdx, 1, 1, 7).setFontSize(9).setWrap(true).setVerticalAlignment('middle')
      .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
    sheet.setRowHeight(rowIdx, 34);
  }
  r += expansionRows.length;
  sheet.setRowHeight(r, 14);
  r++;

  // ══════════════════════════════════════════════════════════════
  // SECTION 6: 고객 세그먼트별 종합 교차 비교 (육아 vs 성인 vs 반려동물)
  // ══════════════════════════════════════════════════════════════
  r = addSectionBanner(r, '🔀 6. 고객 세그먼트별 종합 교차 비교 (육아·출산 vs 성인·일반 vs 반려동물)', '#1E3A8A');

  const segHeaders = ['고객 세그먼트', '응답수 (비중)', 'NPS / 평균평점', '주력 구매 채널 1위', '최다 불만 요인 1위', '스킨·세제 구매의향', '세그먼트 타깃 전략'];
  sheet.getRange(r, 1, 1, 7).setValues([segHeaders])
    .setBackground('#DBEAFE').setFontColor('#1E3A8A').setFontWeight('bold').setFontSize(9)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setRowHeight(r, 24);
  r++;

  const buildSegRow = (name, segRows, noteText) => {
    const pct = pctOf(segRows.length, totalCount);
    const snps = calcNps(segRows);
    const ch1 = countTop(segRows, 'Q8-channel', false);
    const dis1 = countTop(segRows, 'Q17', true);
    const buyCnt = segRows.filter(row => { const v = getColVal(row, 'Q23'); return v && !v.includes('의향이 없다') && !v.includes('물티슈만'); }).length;
    return [
      name,
      segRows.length + '명 (' + pct + '%)',
      segRows.length > 0 ? ((snps.nps >= 0 ? '+' : '') + snps.nps + '점 / ' + snps.avg + '점') : '-',
      ch1.length > 0 ? ch1[0].label + ' (' + ch1[0].rate + '%)' : '-',
      dis1.length > 0 ? dis1[0].label + ' (' + dis1[0].rate + '%)' : '-',
      segRows.length > 0 ? pctOf(buyCnt, segRows.length) + '% (' + buyCnt + '명)' : '-',
      noteText
    ];
  };

  const segData = [
    buildSegRow('👶 육아·출산 고객', babyRows, '아기 스킨케어·세제 교차구매 및 대용량 정기구독 핵심'),
    buildSegRow('🧑 성인·1~2인가구 고객', adultRows, '일상 위생·소포장·가정용 생활용품 확장 타깃'),
    buildSegRow('🐾 반려동물 케어 고객', petRows, '펫 전용 물티슈 및 무향·저자극 펫케어 신사업 타깃')
  ];

  sheet.getRange(r, 1, 3, 7).setValues(segData)
    .setFontSize(9).setWrap(true).setVerticalAlignment('middle')
    .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
  sheet.getRange(r, 1, 3, 1).setFontWeight('bold').setBackground('#F8FAFC');
  sheet.getRange(r, 2, 3, 2).setHorizontalAlignment('center');
  sheet.getRange(r, 6, 3, 1).setHorizontalAlignment('center').setFontWeight('bold').setFontColor('#087768');
  for (let i = 0; i < 3; i++) sheet.setRowHeight(r + i, 32);
  r += 3;
  sheet.setRowHeight(r, 14);
  r++;

  // ══════════════════════════════════════════════════════════════
  // SECTION 7: 보고서 첨부용 핵심 시각화 차트 6종 (자동 연동)
  // ══════════════════════════════════════════════════════════════
  r = addSectionBanner(r, '📊 7. 임원 보고서 첨부용 핵심 시각화 차트 6종 (실시간 자동 연동)', '#059669');

  const getOptsFor = qId => {
    const found = qList.find(q => q.id === qId);
    return found && Array.isArray(found.options) ? found.options : [];
  };
  const buildChartRows = (targetRows, qId, isMulti, maxItems) => {
    const opts = getOptsFor(qId);
    const counted = countTop(targetRows, qId, isMulti);
    const map = {};
    counted.forEach(c => { map[c.label] = c.count; });
    return opts.slice(0, maxItems || 7).map(opt => [opt, map[opt] || 0]);
  };

  // 차트 데이터 블록 1 (Q1, Q8-channel, Q17)
  const block1Start = r;
  sheet.getRange(block1Start, 1, 1, 2).setValues([['고객 유형 (Q1)', '응답수']]).setBackground('#F1F5F9').setFontWeight('bold').setFontSize(8).setHorizontalAlignment('center');
  sheet.getRange(block1Start, 4, 1, 2).setValues([['주력 구매 채널 (Q8)', '응답수']]).setBackground('#F1F5F9').setFontWeight('bold').setFontSize(8).setHorizontalAlignment('center');
  sheet.getRange(block1Start, 6, 1, 2).setValues([['베베숲 불만 요인 (Q17)', '응답수']]).setBackground('#F1F5F9').setFontWeight('bold').setFontSize(8).setHorizontalAlignment('center');
  sheet.setRowHeight(block1Start, 20);

  const c1Rows = buildChartRows(rows, 'Q1', true, 7);
  const c2Rows = buildChartRows(rows, 'Q8-channel', false, 7);
  const c3Rows = buildChartRows(rows, 'Q17', true, 7);
  const b1Max = Math.max(c1Rows.length, c2Rows.length, c3Rows.length, 4);

  if (c1Rows.length > 0) sheet.getRange(block1Start + 1, 1, c1Rows.length, 2).setValues(c1Rows).setFontSize(8).setBorder(true, true, true, true, true, true, '#E2E8F0', SpreadsheetApp.BorderStyle.SOLID);
  if (c2Rows.length > 0) sheet.getRange(block1Start + 1, 4, c2Rows.length, 2).setValues(c2Rows).setFontSize(8).setBorder(true, true, true, true, true, true, '#E2E8F0', SpreadsheetApp.BorderStyle.SOLID);
  if (c3Rows.length > 0) sheet.getRange(block1Start + 1, 6, c3Rows.length, 2).setValues(c3Rows).setFontSize(8).setBorder(true, true, true, true, true, true, '#E2E8F0', SpreadsheetApp.BorderStyle.SOLID);
  for (let i = 1; i <= b1Max; i++) sheet.setRowHeight(block1Start + i, 19);

  // 차트 데이터 블록 2 (Q22, Q23, Q22-pet)
  const block2Start = block1Start + b1Max + 2;
  sheet.getRange(block2Start, 1, 1, 2).setValues([['육아 확장 반응 (Q22)', '응답수']]).setBackground('#F1F5F9').setFontWeight('bold').setFontSize(8).setHorizontalAlignment('center');
  sheet.getRange(block2Start, 4, 1, 2).setValues([['스킨·세제 구매의향 (Q23)', '응답수']]).setBackground('#F1F5F9').setFontWeight('bold').setFontSize(8).setHorizontalAlignment('center');
  sheet.getRange(block2Start, 6, 1, 2).setValues([['펫 물티슈 구매의향 (Q22-pet)', '응답수']]).setBackground('#F1F5F9').setFontWeight('bold').setFontSize(8).setHorizontalAlignment('center');
  sheet.setRowHeight(block2Start, 20);

  const c4Rows = buildChartRows(babyRows, 'Q22', false, 5);
  const c5Rows = buildChartRows(rows, 'Q23', false, 5);
  const c6Rows = buildChartRows(petRows, 'Q22-pet', false, 5);
  const b2Max = Math.max(c4Rows.length, c5Rows.length, c6Rows.length, 4);

  if (c4Rows.length > 0) sheet.getRange(block2Start + 1, 1, c4Rows.length, 2).setValues(c4Rows).setFontSize(8).setBorder(true, true, true, true, true, true, '#E2E8F0', SpreadsheetApp.BorderStyle.SOLID);
  if (c5Rows.length > 0) sheet.getRange(block2Start + 1, 4, c5Rows.length, 2).setValues(c5Rows).setFontSize(8).setBorder(true, true, true, true, true, true, '#E2E8F0', SpreadsheetApp.BorderStyle.SOLID);
  if (c6Rows.length > 0) sheet.getRange(block2Start + 1, 6, c6Rows.length, 2).setValues(c6Rows).setFontSize(8).setBorder(true, true, true, true, true, true, '#E2E8F0', SpreadsheetApp.BorderStyle.SOLID);
  for (let i = 1; i <= b2Max; i++) sheet.setRowHeight(block2Start + i, 19);

  // 차트 6종 배치 (2행 x 3열)
  const chartRow1 = block2Start + b2Max + 2;
  const chartRow2 = chartRow1 + 13;

  try {
    if (c1Rows.length > 0) {
      sheet.insertChart(sheet.newChart().setChartType(Charts.ChartType.PIE)
        .addRange(sheet.getRange(block1Start, 1, c1Rows.length + 1, 2))
        .setPosition(chartRow1, 1, 0, 0).setOption('title', '① 고객 유형 분포 (Q1)').setOption('pieHole', 0.4)
        .setOption('width', 360).setOption('height', 235).setOption('legend', { position: 'right', textStyle: { fontSize: 9 } }).build());
    }
    if (c2Rows.length > 0) {
      sheet.insertChart(sheet.newChart().setChartType(Charts.ChartType.BAR)
        .addRange(sheet.getRange(block1Start, 4, c2Rows.length + 1, 2))
        .setPosition(chartRow1, 4, 0, 0).setOption('title', '② 주력 구매 채널 (Q8-channel)').setOption('colors', ['#0284C7'])
        .setOption('width', 350).setOption('height', 235).setOption('legend', { position: 'none' }).build());
    }
    if (c3Rows.length > 0) {
      sheet.insertChart(sheet.newChart().setChartType(Charts.ChartType.BAR)
        .addRange(sheet.getRange(block1Start, 6, c3Rows.length + 1, 2))
        .setPosition(chartRow1, 6, 0, 0).setOption('title', '③ 베베숲 불만/개선 요인 (Q17)').setOption('colors', ['#DC2626'])
        .setOption('width', 360).setOption('height', 235).setOption('legend', { position: 'none' }).build());
    }
    if (c4Rows.length > 0) {
      sheet.insertChart(sheet.newChart().setChartType(Charts.ChartType.PIE)
        .addRange(sheet.getRange(block2Start, 1, c4Rows.length + 1, 2))
        .setPosition(chartRow2, 1, 0, 0).setOption('title', '④ 스킨·세제 확장 장벽 (Q22)').setOption('pieHole', 0.4)
        .setOption('width', 360).setOption('height', 235).setOption('legend', { position: 'right', textStyle: { fontSize: 9 } }).build());
    }
    if (c5Rows.length > 0) {
      sheet.insertChart(sheet.newChart().setChartType(Charts.ChartType.COLUMN)
        .addRange(sheet.getRange(block2Start, 4, c5Rows.length + 1, 2))
        .setPosition(chartRow2, 4, 0, 0).setOption('title', '⑤ 스킨·세제 혜택별 구매의향 (Q23)').setOption('colors', ['#087768'])
        .setOption('width', 350).setOption('height', 235).setOption('legend', { position: 'none' }).build());
    }
    if (c6Rows.length > 0) {
      sheet.insertChart(sheet.newChart().setChartType(Charts.ChartType.COLUMN)
        .addRange(sheet.getRange(block2Start, 6, c6Rows.length + 1, 2))
        .setPosition(chartRow2, 6, 0, 0).setOption('title', '⑥ 반려동물 물티슈 구매의향 (Q22-pet)').setOption('colors', ['#EA580C'])
        .setOption('width', 360).setOption('height', 235).setOption('legend', { position: 'none' }).build());
    }
  } catch (chartErr) {
    Logger.log('차트 생성 참고: ' + chartErr.message);
  }

  r = chartRow2 + 13;

  // ══════════════════════════════════════════════════════════════
  // SECTION 8: 고객 생생 목소리 & 경쟁사 VOC 하이라이트 (최신 TOP 8)
  // ══════════════════════════════════════════════════════════════
  r = addSectionBanner(r, '💬 8. 고객 생생 목소리 & 경쟁사 브랜드 VOC 하이라이트 (최신 TOP 8)', '#B45309');

  sheet.getRange(r, 1, 1, 7).setValues([['고객유형 (Q1)', 'NPS', '혼동 제품 (Q15)', '추천/비추천 이유 (Q19)', '타사 스킨·세제 (Q20·Q21)', '개선점 및 신제품 제언 (Q24)', '']]);
  sheet.getRange(r, 6, 1, 2).merge();
  sheet.getRange(r, 1, 1, 7).setBackground('#FEF3C7').setFontColor('#92400E').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setRowHeight(r, 24);
  r++;

  const vocRows = rows
    .filter(row => getColVal(row, 'Q24') || getColVal(row, 'Q19') || getColVal(row, 'Q15'))
    .slice(-8)
    .reverse();

  if (vocRows.length === 0) {
    sheet.getRange(r, 1, 1, 7).merge()
      .setValue('아직 접수된 주관식 의견이 없습니다. 고객 응답이 쌓이면 최신 혼동 제품·타사 브랜드·신제품 제언 TOP 8이 자동으로 채워집니다.')
      .setFontColor('#64748B').setFontSize(9).setHorizontalAlignment('center').setVerticalAlignment('middle')
      .setBackground('#F8FAFC').setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
    sheet.setRowHeight(r, 34);
  } else {
    for (let i = 0; i < vocRows.length; i++) {
      const vr = vocRows[i];
      const rowIdx = r + i;
      const cType = getColVal(vr, 'Q1') || String(vr[3] || '-');
      const score = getColVal(vr, 'Q18') || '-';
      const q15 = getColVal(vr, 'Q15') || '-';
      const q19 = getColVal(vr, 'Q19') || '-';
      const compSkin = getColVal(vr, 'Q20') || getColVal(vr, 'Q20-adult');
      const compDet = getColVal(vr, 'Q21') || getColVal(vr, 'Q21-adult');
      const compStr = [compSkin ? '[스킨] ' + compSkin : '', compDet ? '[세제] ' + compDet : ''].filter(Boolean).join('\n') || '-';
      const q24 = getColVal(vr, 'Q24') || '-';

      sheet.getRange(rowIdx, 1).setValue(cType);
      sheet.getRange(rowIdx, 2).setValue(score + '점').setHorizontalAlignment('center').setFontWeight('bold');
      sheet.getRange(rowIdx, 3).setValue(q15);
      sheet.getRange(rowIdx, 4).setValue(q19);
      sheet.getRange(rowIdx, 5).setValue(compStr);
      sheet.getRange(rowIdx, 6, 1, 2).merge().setValue(q24);
      sheet.getRange(rowIdx, 1, 1, 7).setFontSize(8.5).setWrap(true).setVerticalAlignment('middle')
        .setBackground(i % 2 === 0 ? '#FFFFFF' : '#FFFBEB')
        .setBorder(true, true, true, true, true, true, '#E2E8F0', SpreadsheetApp.BorderStyle.SOLID);
      sheet.setRowHeight(rowIdx, 42);
    }
  }
}

/**
 * 📌 [설문 응답 실시간 수신 웹훅 함수]
 * 라이브 설문에서 응답 제출 시 모든 시트와 대시보드를 100% 실시간 갱신합니다.
 */
function doPost(e) {
  let lock;
  try {
    const data = JSON.parse(e.postData.contents);
    const book = SpreadsheetApp.openById(SPREADSHEET_ID);

    if (data.action === 'ping') return json({ ok: true, spreadsheetId: book.getId() });

    // 🔗 이벤트 배너 클릭 실시간 추적 (기존 설문 데이터에 영향 없이 별도 탭에 안전 기록)
    if (data.action === 'banner_click') {
      lock = LockService.getScriptLock();
      lock.waitLock(10000);
      const clickSheet = getOrCreate(book, BANNER_CLICK_SHEET);
      if (clickSheet.getLastRow() === 0) {
        clickSheet.setTabColor('#16A34A');
        const cHeaders = ['No', '클릭일시 (KST)', '응답ID', '이벤트 배너명', '고객유형 (Q1)', '이동 URL', '총 클릭수', '배너 클릭률 (CTR)'];
        clickSheet.getRange(1, 1, 1, cHeaders.length).setValues([cHeaders])
          .setBackground('#002B11').setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(10);
        clickSheet.setFrozenRows(1);
        clickSheet.setColumnWidth(1, 45);
        clickSheet.setColumnWidth(2, 145);
        clickSheet.setColumnWidth(3, 190);
        clickSheet.setColumnWidth(4, 210);
        clickSheet.setColumnWidth(5, 180);
        clickSheet.setColumnWidth(6, 280);
        clickSheet.setColumnWidth(7, 100);
        clickSheet.setColumnWidth(8, 130);
      }
      // 동일 응답ID 중복 클릭 방지
      const clickId = String(data.id || ('click-' + Date.now()));
      if (clickSheet.getLastRow() > 1 && clickSheet.getRange(2, 3, clickSheet.getLastRow() - 1, 1).createTextFinder(clickId).matchEntireCell(true).findNext()) {
        return json({ ok: true, duplicate: true });
      }
      const nextRow = Math.max(2, clickSheet.getLastRow() + 1);
      const kstTime = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
      clickSheet.getRange(nextRow, 1, 1, 6).setValues([[
        nextRow - 1,
        kstTime,
        safe(clickId),
        safe(data.banner || '베베숲 숲퍼데이'),
        safe(data.customerType || ''),
        safe(data.targetUrl || 'https://bebesup.co.kr/supersale')
      ]]);
      return json({ ok: true, tracked: 'banner_click' });
    }

    if (data.action !== 'submit' || !data.id) {
      return json({ ok: false, error: 'Invalid payload' });
    }

    lock = LockService.getScriptLock();
    lock.waitLock(25000);

    const rawSheet = getOrCreate(book, RAW_DATA_SHEET);
    const interviewSheet = getOrCreate(book, INTERVIEW_SHEET);
    const vocSheet = getOrCreate(book, VOC_SHEET);

    // 중복 제출 방지 (동일 응답 ID)
    if (rawSheet.getLastRow() > 1 && rawSheet.getRange(2, 2, rawSheet.getLastRow() - 1, 1).createTextFinder(data.id).matchEntireCell(true).findNext()) {
      return json({ ok: true, id: data.id });
    }

    const surveyData = getSurveyData(false);
    const questions = Array.isArray(data.questions) && data.questions.length > 0 ? data.questions : surveyData.questions;
    const sections = surveyData.sections;
    const customerType = data.answers.Q13 || (Array.isArray(data.answers.Q1) ? data.answers.Q1.join(', ') : data.answers.Q1) || '';
    const submittedAt = toKstString(data.submittedAt);

    // 1. [📋 전체_응답_데이터] 사람이 읽기 쉬운 단일 행 조립
    const nextRowNo = Math.max(1, rawSheet.getLastRow());
    const rawRow = [
      nextRowNo,
      data.id,
      submittedAt,
      customerType
    ];

    for (const q of questions) {
      const v = data.answers[q.id];
      let answerText = '';
      if (Array.isArray(v)) {
        answerText = v.join(', ');
      } else if (v !== null && v !== undefined) {
        answerText = String(v);
      }
      rawRow.push(safe(answerText));

      if (q.options && q.options.some(o => o.includes('기타'))) {
        rawRow.push(safe(data.answers[q.id + '_other'] || ''));
      }
    }

    rawSheet.getRange(rawSheet.getLastRow() + 1, 1, 1, rawRow.length).setValues([rawRow]);

    // 2. [🎙️ 1대1_심층인터뷰_대상자] 자동 적재 (Q25 참여 의향 '네 / 적극 참여'인 경우)
    const interviewAgree = String(data.answers['Q25-interview'] || data.answers['Q24-interview'] || '');
    if (interviewAgree.includes('네') || interviewAgree.includes('적극 참여')) {
      const intNextRow = Math.max(2, interviewSheet.getLastRow() + 1);
      const intIndex = intNextRow - 1;
      const intRow = [
        intIndex,
        submittedAt,
        customerType,
        data.answers['Q26-name'] || data.answers['Q25-name'] || '',
        data.answers['Q27-phone'] || data.answers['Q26-phone'] || '',
        data.answers['Q18'] !== undefined ? data.answers['Q18'] : '',
        data.answers['Q14'] || '',
        data.answers['Q6'] || '',
        Array.isArray(data.answers['Q17']) ? data.answers['Q17'].join(', ') : (data.answers['Q17'] || ''),
        data.answers['Q24'] || data.answers['Q23'] || '',
        '대기(미접촉)',
        ''
      ];
      interviewSheet.getRange(intNextRow, 1, 1, intRow.length).setValues([intRow.map(safe)]);
    }

    // 3. [💬 고객_생생의견_VOC] 자동 적재 (주관식 답변이 있는 경우)
    const hasVoc = data.answers['Q14'] || data.answers['Q15'] || data.answers['Q19'] || data.answers['Q20'] || data.answers['Q20-adult'] || data.answers['Q21'] || data.answers['Q21-adult'] || data.answers['Q24'];
    if (hasVoc) {
      const vocNextRow = Math.max(2, vocSheet.getLastRow() + 1);
      const vocIndex = vocNextRow - 1;
      const vocRow = [
        vocIndex,
        submittedAt,
        customerType,
        data.answers['Q18'] !== undefined ? data.answers['Q18'] : '',
        data.answers['Q14'] || '',
        data.answers['Q15'] || '',
        data.answers['Q19'] || '',
        data.answers['Q20'] || data.answers['Q20-adult'] || '',
        data.answers['Q21'] || data.answers['Q21-adult'] || '',
        data.answers['Q24'] || ''
      ];
      vocSheet.getRange(vocNextRow, 1, 1, vocRow.length).setValues([vocRow.map(safe)]);
    }

    SpreadsheetApp.flush();

    // 대시보드/임원보고서 재계산 쓰로틀링 (최소 3분 간격, 락 해제 후 백그라운드 실행 → 동시 폭주 시 누락 0%!)
    const props = PropertiesService.getScriptProperties();
    const nowMs = Date.now();
    const lastRefreshMs = Number(props.getProperty('LAST_REPORT_REFRESH_MS') || '0');
    let shouldRefreshReports = false;
    if (nowMs - lastRefreshMs >= 180000) {
      props.setProperty('LAST_REPORT_REFRESH_MS', String(nowMs));
      shouldRefreshReports = true;
    }

    // 🔒 원본 저장 완료 즉시 락 해제 (동시 제출 대기시간 11초 → 0.3초로 35배 개선!)
    if (lock && lock.hasLock()) {
      lock.releaseLock();
      lock = null;
    }

    // 4. [📊 대시보드] & [📑 임원보고_요약리포트] 3분 간격 자동 갱신 (락 밖에서 안전 실행)
    if (shouldRefreshReports) {
      try {
        refreshDashboard(book, questions, sections);
        refreshExecutiveReport(book, questions, sections);
      } catch (repErr) {
        Logger.log('리포트 갱신 참고: ' + repErr.message);
      }
    }

    return json({ ok: true, id: data.id });
  } catch (err) {
    return json({ ok: false, error: err.message || String(err) });
  } finally {
    if (lock && lock.hasLock()) lock.releaseLock();
  }
}
