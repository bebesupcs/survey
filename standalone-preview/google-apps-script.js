/**
 * 베베숲 고객 경험 & 브랜드 전환 설문조사 Google Apps Script
 * 완전 자동화 대시보드 & CRM 엔진 (2026 최신 개정판 - 6대 핵심 테마 & 동적 질문 연동)
 * 스프레드시트 ID: 1chXyMf9FfRXaO4LZIzB2Vj4K89MuwzSvilsOHOMX82s
 */

const SPREADSHEET_ID = '1chXyMf9FfRXaO4LZIzB2Vj4K89MuwzSvilsOHOMX82s';

// 📌 통합 관리 5대 핵심 시트명
const EXEC_REPORT_SHEET = '📑 임원보고_요약리포트';
const DASHBOARD_SHEET = '📊 베베숲_인사이트_대시보드';
const INTERVIEW_SHEET = '🎙️ 1대1_심층인터뷰_대상자';
const VOC_SHEET = '💬 고객_생생의견_VOC';
const RAW_DATA_SHEET = '📋 전체_응답_데이터';

const ALLOWED_SHEETS = [
  EXEC_REPORT_SHEET,
  DASHBOARD_SHEET,
  INTERVIEW_SHEET,
  VOC_SHEET,
  RAW_DATA_SHEET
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

// 🌐 실시간 라이브 설문에서 최신 질문과 섹션 목록을 자동으로 가져오는 함수 (비주얼 에디터 변경 실시간 동기화)
function getSurveyData() {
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
      return { questions, sections };
    }
  } catch (err) {
    Logger.log('Netlify 질문 로드 오류: ' + err.message);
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
 * 📑 [임원 보고용 요약 리포트 자동 생성 함수]
 * 대표님·이사님 보고용 원페이지 핵심 KPI, 6대 경영 인사이트 자동 요약,
 * 고객 세그먼트(육아/성인/반려동물) 교차 비교, 시각화 차트 3종, 최신 VOC TOP 5를 자동 생성합니다.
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

  // 컬럼 너비 (A~G 7열, 인쇄/PDF 보고서 최적화)
  sheet.setColumnWidth(1, 155); // A: 구분 / 세그먼트 / 항목
  sheet.setColumnWidth(2, 130); // B: 지표 / 응답수
  sheet.setColumnWidth(3, 125); // C: NPS / 비율
  sheet.setColumnWidth(4, 150); // D: 채널 / 상세
  sheet.setColumnWidth(5, 165); // E: 불만 / 요인
  sheet.setColumnWidth(6, 150); // F: 구매의향 / 비율
  sheet.setColumnWidth(7, 225); // G: 전략 시사점 / 제언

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

  // 헬퍼: 특정 문항의 옵션별 카운트 정렬 반환
  const babyKeywords = ['임신·출산 준비', '0~12개월 아이', '13~36개월 아이', '4세 이상 자녀'];
  const getColVal = (row, qId) => {
    const idx = findCol(qId);
    return idx >= 0 ? String(row[idx] || '').trim() : '';
  };
  const isBabyRow = row => {
    const q1 = getColVal(row, 'Q1');
    return babyKeywords.some(k => q1.includes(k));
  };
  const isPetRow = row => getColVal(row, 'Q1').includes('반려동물');
  const isAdultRow = row => {
    const q1 = getColVal(row, 'Q1');
    return q1.length > 0 && !babyKeywords.some(k => q1.includes(k));
  };

  const countTop = (targetRows, qId, isMulti) => {
    const idx = findCol(qId);
    if (idx < 0 || targetRows.length === 0) return [];
    const map = {};
    targetRows.forEach(r => {
      const raw = String(r[idx] || '').trim();
      if (!raw) return;
      const items = isMulti ? raw.split(',').map(s => s.trim()).filter(Boolean) : [raw];
      items.forEach(item => { map[item] = (map[item] || 0) + 1; });
    });
    return Object.keys(map)
      .map(k => ({ label: k, count: map[k], rate: Math.round((map[k] / targetRows.length) * 100) }))
      .sort((a, b) => b.count - a.count);
  };

  const calcNps = targetRows => {
    const idx = findCol('Q18');
    if (idx < 0 || targetRows.length === 0) return { nps: 0, avg: '0.0', promoters: 0, passives: 0, detractors: 0, n: 0 };
    const scores = targetRows.map(r => Number(r[idx])).filter(n => Number.isFinite(n) && n >= 0 && n <= 10);
    if (scores.length === 0) return { nps: 0, avg: '0.0', promoters: 0, passives: 0, detractors: 0, n: 0 };
    const promoters = scores.filter(n => n >= 9).length;
    const passives = scores.filter(n => n >= 7 && n <= 8).length;
    const detractors = scores.filter(n => n <= 6).length;
    return {
      nps: Math.round(((promoters - detractors) / scores.length) * 100),
      avg: (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1),
      promoters: Math.round((promoters / scores.length) * 100),
      passives: Math.round((passives / scores.length) * 100),
      detractors: Math.round((detractors / scores.length) * 100),
      n: scores.length
    };
  };

  const overallNps = calcNps(rows);
  const babyRows = rows.filter(isBabyRow);
  const adultRows = rows.filter(isAdultRow);
  const petRows = rows.filter(isPetRow);

  const babyPct = totalCount > 0 ? Math.round((babyRows.length / totalCount) * 100) : 0;
  const adultPct = totalCount > 0 ? Math.round((adultRows.length / totalCount) * 100) : 0;
  const petPct = totalCount > 0 ? Math.round((petRows.length / totalCount) * 100) : 0;

  const intIdx = findCol('Q25-interview') >= 0 ? findCol('Q25-interview') : findCol('Q24-interview');
  const interviewCount = (totalCount > 0 && intIdx >= 0)
    ? rows.filter(r => { const s = String(r[intIdx] || ''); return s.includes('네') || s.includes('적극 참여'); }).length
    : 0;
  const interviewPct = totalCount > 0 ? Math.round((interviewCount / totalCount) * 100) : 0;

  // ── 헤더 배너 ──
  sheet.getRange('A1:G1').merge()
    .setValue('📑 베베숲(Bebesup) 고객 경험 & 신사업 확장 설문 — 임원 보고용 요약 리포트')
    .setBackground('#0F172A').setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(14)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setRowHeight(1, 48);

  const nowStr = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm');
  sheet.getRange('A2:G2').merge()
    .setValue('보고 기준시각: ' + nowStr + ' (KST)   |   누적 응답: ' + totalCount + '건   |   라이브 설문: https://bebesupcs.github.io/survey/')
    .setBackground('#F8FAFC').setFontColor('#475569').setFontSize(9)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setRowHeight(2, 24);
  sheet.setRowHeight(3, 10);

  // ── 5대 핵심 경영 KPI 카드 (Row 4~6) ──
  sheet.getRange('A4:B4').merge().setValue('총 설문 응답자');
  sheet.getRange('A5:B5').merge().setValue(totalCount + ' 명');
  sheet.getRange('A6:B6').merge().setValue('실시간 자동 집계');
  styleCard(sheet, 'A4:B6', '#0F172A', '#F1F5F9');

  sheet.getRange('C4').setValue('순추천지수 (NPS)');
  sheet.getRange('C5').setValue((overallNps.nps >= 0 ? '+' : '') + overallNps.nps + ' 점');
  sheet.getRange('C6').setValue('추천 ' + overallNps.promoters + '% / 비추천 ' + overallNps.detractors + '%');
  styleCard(sheet, 'C4:C6', overallNps.nps >= 0 ? '#059669' : '#DC2626', '#ECFDF5');

  sheet.getRange('D4').setValue('추천 평균 평점');
  sheet.getRange('D5').setValue(overallNps.avg + ' / 10');
  sheet.getRange('D6').setValue('Q18 지인 추천 의향');
  styleCard(sheet, 'D4:D6', '#087768', '#F0FDF4');

  sheet.getRange('E4:F4').merge().setValue('고객 세그먼트 비중 (복수 포함)');
  sheet.getRange('E5:F5').merge().setValue('육아 ' + babyPct + '% · 성인 ' + adultPct + '% · 펫 ' + petPct + '%');
  sheet.getRange('E6:F6').merge().setValue('육아 ' + babyRows.length + '명 / 비육아 ' + adultRows.length + '명 / 반려동물 ' + petRows.length + '명');
  styleCard(sheet, 'E4:F6', '#0284C7', '#EFF6FF');
  sheet.getRange('E5').setFontSize(13);

  sheet.getRange('G4').setValue('1:1 심층 인터뷰 신청');
  sheet.getRange('G5').setValue(interviewCount + ' 명 (' + interviewPct + '%)');
  sheet.getRange('G6').setValue('정성 인터뷰 후보 풀');
  styleCard(sheet, 'G4:G6', '#7C3AED', '#F5F3FF');

  sheet.setRowHeight(4, 24);
  sheet.setRowHeight(5, 38);
  sheet.setRowHeight(6, 20);
  sheet.setRowHeight(7, 14);

  // ── SECTION 1: 6대 핵심 경영 인사이트 자동 요약 ──
  let r = 8;
  sheet.getRange(r, 1, 1, 7).merge()
    .setValue('📌 1. 핵심 경영 인사이트 자동 요약 (Executive Key Takeaways)')
    .setBackground('#087768').setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(11)
    .setVerticalAlignment('middle');
  sheet.setRowHeight(r, 32);
  r++;

  sheet.getRange(r, 1, 1, 7).setValues([['전략 영역', '핵심 발견 및 정량 근거 (자동 집계)', '', '', '', '경영 시사점 / 액션 포인트', '']]);
  sheet.getRange(r, 2, 1, 4).merge();
  sheet.getRange(r, 6, 1, 2).merge();
  sheet.getRange(r, 1, 1, 7).setBackground('#E2E8F0').setFontColor('#1E293B').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setRowHeight(r, 24);
  r++;

  const top1Str = list => list.length > 0 ? list[0].label + ' (' + list[0].rate + '%)' : '데이터 대기 중';
  const top2Str = list => list.length >= 2
    ? '① ' + list[0].label + ' (' + list[0].rate + '%), ② ' + list[1].label + ' (' + list[1].rate + '%)'
    : top1Str(list);

  const q1Top = countTop(rows, 'Q1', true);
  const q2Top = countTop(rows, 'Q2', true);
  const q3Top = countTop(rows, 'Q3', false);
  const q4Top = countTop(rows, 'Q4', false);
  const q6Top = countTop(rows, 'Q6', false);
  const q7MultiCnt = rows.filter(row => getColVal(row, 'Q7').includes('네')).length;
  const q7MultiPct = totalCount > 0 ? Math.round((q7MultiCnt / totalCount) * 100) : 0;
  const q8ChTop = countTop(rows, 'Q8-channel', false);
  const q11DiffCnt = rows.filter(row => { const v = getColVal(row, 'Q11'); return v.includes('어려운') || v.includes('어려움'); }).length;
  const q11DiffPct = totalCount > 0 ? Math.round((q11DiffCnt / totalCount) * 100) : 0;
  const q12Top = countTop(rows, 'Q12', true);
  const q16Top = countTop(rows, 'Q16', true);
  const q17Top = countTop(rows, 'Q17', true);
  const q22BabyTop = countTop(babyRows, 'Q22', false);
  const q22AdultTop = countTop(adultRows, 'Q22-adult', false);
  const q23BuyCnt = rows.filter(row => { const v = getColVal(row, 'Q23'); return v && !v.includes('의향이 없다') && !v.includes('물티슈만'); }).length;
  const q23BuyPct = totalCount > 0 ? Math.round((q23BuyCnt / totalCount) * 100) : 0;
  const q22PetBuyCnt = petRows.filter(row => { const v = getColVal(row, 'Q22-pet'); return v.includes('사용해 보고 싶다') || v.includes('고려하겠다'); }).length;
  const q22PetBuyPct = petRows.length > 0 ? Math.round((q22PetBuyCnt / petRows.length) * 100) : 0;
  const q9PetTop = countTop(petRows, 'Q9-1-pet', true);

  const takeaways = totalCount === 0 ? [
    ['① 고객 프로필 & 소비 규모', '설문 응답 수집 대기 중 (응답 유입 시 Q1·Q2·Q3 상위 지표가 자동 요약됩니다)', '타깃별 주력 사용처 및 대용량/정기구독 니즈 파악'],
    ['② 브랜드 경쟁력 & 구매 채널', '설문 응답 수집 대기 중 (응답 유입 시 주사용 브랜드·정착사유·주력채널 자동 산출)', '핵심 구매 채널 집중 및 세컨드 브랜드 이탈 방어'],
    ['③ 구매 탐색 & 선택 장벽', '설문 응답 수집 대기 중 (응답 유입 시 제품 선택 어려움 체감률 및 원인 1위 표시)', '상세페이지·라인업 가이드 개편으로 전환율 제고'],
    ['④ 베베숲 강점 & 개선 과제', '설문 응답 수집 대기 중 (응답 유입 시 만족 요인 TOP 2 및 불만 요인 TOP 2 표시)', '강점 소구 강화 및 최우선 품질/패키지 개선 착수'],
    ['⑤ 스킨케어·세제 확장 수용도', '설문 응답 수집 대기 중 (응답 유입 시 육아/성인별 브랜드 인식 및 구매의향률 산출)', '인지도 부족 vs 전문성 우려에 따른 맞춤 확장 전략'],
    ['⑥ 반려동물 신사업 기회', '설문 응답 수집 대기 중 (응답 유입 시 반려동물 고객 비중·구매의향·핵심기준 산출)', '펫 전용 물티슈 출시 타당성 및 핵심 소구점 검증']
  ] : [
    ['① 고객 프로필 & 소비 규모', '주 사용 대상 1위: ' + top1Str(q1Top) + ' / 최다 용도: ' + top1Str(q2Top) + ' / 주 소비주기: ' + top1Str(q3Top), '핵심 타깃(' + (q1Top[0] ? q1Top[0].label : '-') + ') 중심 패키지·구독 상품 최적화'],
    ['② 브랜드 경쟁력 & 구매 채널', '주사용 1위: ' + top1Str(q4Top) + ' / 정착사유 1위: ' + top1Str(q6Top) + ' / 타사 혼용(멀티유징): ' + q7MultiPct + '% / 주력 채널: ' + top1Str(q8ChTop), '주력 채널 프로모션 강화 및 멀티유징(타사 혼용) 수요 흡수'],
    ['③ 구매 탐색 & 선택 장벽', '제품 비교·선택 어려움 체감률: ' + q11DiffPct + '% (' + q11DiffCnt + '명) / 최다 어려움 원인: ' + top1Str(q12Top), q11DiffPct >= 30 ? '라인업 단순화 및 한눈에 비교 가이드(상세페이지) 시급' : '현재 정보 탐색 구조 양호, 주요 혼동 포인트만 보완'],
    ['④ 베베숲 강점 & 개선 과제', '만족 TOP 2: ' + top2Str(q16Top) + '\n불만/아쉬운 점 TOP 2: ' + top2Str(q17Top), '핵심 강점은 마케팅 메인 카피로 활용, 최다 불만 요인 우선 개선'],
    ['⑤ 스킨케어·세제 확장 수용도', '스킨케어·세제 구매 의향(조건부 포함): ' + q23BuyPct + '%\n육아 반응 1위: ' + top1Str(q22BabyTop) + ' / 성인 반응 1위: ' + top1Str(q22AdultTop), q23BuyPct >= 50 ? '체험키트·첫구매 혜택 중심 교차구매(Cross-sell) 적극 추진' : '물티슈 구매 고객 대상 인지도 제고 및 신뢰 구축 우선'],
    ['⑥ 반려동물 신사업 기회', '반려동물 고객 비중: ' + petPct + '% (' + petRows.length + '명) / 펫 물티슈 긍정·고려 의향: ' + q22PetBuyPct + '% / 최우선 기준: ' + top1Str(q9PetTop), petRows.length > 0 && q22PetBuyPct >= 50 ? '펫 전용 라인업 기획 유망 (최우선 소구점: ' + (q9PetTop[0] ? q9PetTop[0].label : '-') + ')' : '반려동물 응답 추가 확보 후 전용 라인업 사업성 재검토']
  ];

  for (let i = 0; i < takeaways.length; i++) {
    const rowIdx = r + i;
    sheet.getRange(rowIdx, 1).setValue(takeaways[i][0]).setFontWeight('bold').setFontColor('#0F172A').setBackground(i % 2 === 0 ? '#FFFFFF' : '#F8FAFC');
    sheet.getRange(rowIdx, 2, 1, 4).merge().setValue(takeaways[i][1]).setFontColor('#1E293B').setBackground(i % 2 === 0 ? '#FFFFFF' : '#F8FAFC');
    sheet.getRange(rowIdx, 6, 1, 2).merge().setValue(takeaways[i][2]).setFontColor('#087768').setFontWeight('bold').setBackground(i % 2 === 0 ? '#F0FDF4' : '#ECFDF5');
    sheet.getRange(rowIdx, 1, 1, 7).setFontSize(9).setWrap(true).setVerticalAlignment('middle')
      .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
    sheet.setRowHeight(rowIdx, 36);
  }
  r += takeaways.length;
  sheet.setRowHeight(r, 14);
  r++;

  // ── SECTION 2: 핵심 타깃 세그먼트별 교차 비교표 ──
  sheet.getRange(r, 1, 1, 7).merge()
    .setValue('🔀 2. 고객 세그먼트별 교차 비교 (육아·출산 vs 성인·일반 vs 반려동물)')
    .setBackground('#1E3A8A').setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(11)
    .setVerticalAlignment('middle');
  sheet.setRowHeight(r, 32);
  r++;

  const segHeaders = ['고객 세그먼트', '응답수 (비중)', 'NPS / 평균평점', '주력 구매 채널 1위', '최다 불만 요인 1위', '스킨·세제 구매의향', '세그먼트 핵심 특징'];
  sheet.getRange(r, 1, 1, 7).setValues([segHeaders])
    .setBackground('#E2E8F0').setFontColor('#1E293B').setFontWeight('bold').setFontSize(9)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setRowHeight(r, 24);
  r++;

  const buildSegRow = (name, segRows, noteText) => {
    const pct = totalCount > 0 ? Math.round((segRows.length / totalCount) * 100) : 0;
    const snps = calcNps(segRows);
    const ch1 = countTop(segRows, 'Q8-channel', false);
    const dis1 = countTop(segRows, 'Q17', true);
    const buyCnt = segRows.filter(row => { const v = getColVal(row, 'Q23'); return v && !v.includes('의향이 없다') && !v.includes('물티슈만'); }).length;
    const buyPct = segRows.length > 0 ? Math.round((buyCnt / segRows.length) * 100) : 0;
    return [
      name,
      segRows.length + '명 (' + pct + '%)',
      segRows.length > 0 ? ((snps.nps >= 0 ? '+' : '') + snps.nps + '점 / ' + snps.avg + '점') : '-',
      ch1.length > 0 ? ch1[0].label + ' (' + ch1[0].rate + '%)' : '-',
      dis1.length > 0 ? dis1[0].label + ' (' + dis1[0].rate + '%)' : '-',
      segRows.length > 0 ? buyPct + '% (' + buyCnt + '명)' : '-',
      noteText
    ];
  };

  const segData = [
    buildSegRow('👶 육아·출산 고객', babyRows, '아기 스킨케어·세제 교차구매 핵심 타깃'),
    buildSegRow('🧑 성인·1~2인가구 고객', adultRows, '일상 위생·가정용 생활용품 확장 타깃'),
    buildSegRow('🐾 반려동물 케어 고객', petRows, '펫 전용 물티슈 신사업 테스트 타깃')
  ];

  sheet.getRange(r, 1, segData.length, 7).setValues(segData)
    .setFontSize(9).setWrap(true).setVerticalAlignment('middle')
    .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
  sheet.getRange(r, 1, segData.length, 1).setFontWeight('bold').setBackground('#F8FAFC');
  sheet.getRange(r, 2, segData.length, 2).setHorizontalAlignment('center');
  sheet.getRange(r, 6, segData.length, 1).setHorizontalAlignment('center').setFontWeight('bold').setFontColor('#087768');
  for (let i = 0; i < segData.length; i++) sheet.setRowHeight(r + i, 32);
  r += segData.length;
  sheet.setRowHeight(r, 14);
  r++;

  // ── SECTION 3: 보고서 첨부용 핵심 요약 데이터 & 시각화 차트 3종 ──
  sheet.getRange(r, 1, 1, 7).merge()
    .setValue('📊 3. 주요 지표 시각화 요약 (보고서 차트 자동 연동)')
    .setBackground('#059669').setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(11)
    .setVerticalAlignment('middle');
  sheet.setRowHeight(r, 32);
  r++;

  // 차트용 요약 데이터 테이블 3개를 나란히(A:B, D:E, F:G) 배치
  const chartTableStart = r;
  sheet.getRange(r, 1, 1, 2).setValues([['고객 유형 (Q1)', '응답수']]).setBackground('#F1F5F9').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center');
  sheet.getRange(r, 4, 1, 2).setValues([['주력 구매 채널 (Q8)', '응답수']]).setBackground('#F1F5F9').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center');
  sheet.getRange(r, 6, 1, 2).setValues([['스킨·세제 구매의향 (Q23)', '응답수']]).setBackground('#F1F5F9').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center');
  sheet.setRowHeight(r, 22);

  const getOptsFor = qId => {
    const found = qList.find(q => q.id === qId);
    return found && Array.isArray(found.options) ? found.options : [];
  };

  const buildChartRows = (qId, isMulti) => {
    const opts = getOptsFor(qId);
    const counted = countTop(rows, qId, isMulti);
    const map = {};
    counted.forEach(c => { map[c.label] = c.count; });
    return opts.slice(0, 7).map(opt => [opt, map[opt] || 0]);
  };

  const c1Rows = buildChartRows('Q1', true);
  const c2Rows = buildChartRows('Q8-channel', false);
  const c3Rows = buildChartRows('Q23', false);
  const maxChartRows = Math.max(c1Rows.length, c2Rows.length, c3Rows.length, 4);

  if (c1Rows.length > 0) sheet.getRange(chartTableStart + 1, 1, c1Rows.length, 2).setValues(c1Rows).setFontSize(8).setBorder(true, true, true, true, true, true, '#E2E8F0', SpreadsheetApp.BorderStyle.SOLID);
  if (c2Rows.length > 0) sheet.getRange(chartTableStart + 1, 4, c2Rows.length, 2).setValues(c2Rows).setFontSize(8).setBorder(true, true, true, true, true, true, '#E2E8F0', SpreadsheetApp.BorderStyle.SOLID);
  if (c3Rows.length > 0) sheet.getRange(chartTableStart + 1, 6, c3Rows.length, 2).setValues(c3Rows).setFontSize(8).setBorder(true, true, true, true, true, true, '#E2E8F0', SpreadsheetApp.BorderStyle.SOLID);

  for (let i = 1; i <= maxChartRows; i++) sheet.setRowHeight(chartTableStart + i, 20);

  // 차트 영역 (테이블 바로 아래 14행 확보)
  const chartAnchorRow = chartTableStart + maxChartRows + 2;

  try {
    if (c1Rows.length > 0) {
      const chart1 = sheet.newChart()
        .setChartType(Charts.ChartType.PIE)
        .addRange(sheet.getRange(chartTableStart, 1, c1Rows.length + 1, 2))
        .setPosition(chartAnchorRow, 1, 0, 0)
        .setOption('title', '고객 유형 분포 (Q1)')
        .setOption('pieHole', 0.4)
        .setOption('width', 360)
        .setOption('height', 240)
        .setOption('legend', { position: 'right', textStyle: { fontSize: 9 } })
        .build();
      sheet.insertChart(chart1);
    }

    if (c2Rows.length > 0) {
      const chart2 = sheet.newChart()
        .setChartType(Charts.ChartType.BAR)
        .addRange(sheet.getRange(chartTableStart, 4, c2Rows.length + 1, 2))
        .setPosition(chartAnchorRow, 4, 0, 0)
        .setOption('title', '주력 구매 채널 (Q8-channel)')
        .setOption('colors', ['#0284C7'])
        .setOption('width', 350)
        .setOption('height', 240)
        .setOption('legend', { position: 'none' })
        .build();
      sheet.insertChart(chart2);
    }

    if (c3Rows.length > 0) {
      const chart3 = sheet.newChart()
        .setChartType(Charts.ChartType.COLUMN)
        .addRange(sheet.getRange(chartTableStart, 6, c3Rows.length + 1, 2))
        .setPosition(chartAnchorRow, 6, 0, 0)
        .setOption('title', '스킨케어·세제 구매 의향 (Q23)')
        .setOption('colors', ['#087768'])
        .setOption('width', 360)
        .setOption('height', 240)
        .setOption('legend', { position: 'none' })
        .build();
      sheet.insertChart(chart3);
    }
  } catch (chartErr) {
    Logger.log('차트 생성 참고: ' + chartErr.message);
  }

  r = chartAnchorRow + 13;

  // ── SECTION 4: 최신 고객 생생 제언 하이라이트 (TOP 5) ──
  sheet.getRange(r, 1, 1, 7).merge()
    .setValue('💬 4. 고객 생생 목소리 하이라이트 (최신 VOC TOP 5)')
    .setBackground('#D97706').setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(11)
    .setVerticalAlignment('middle');
  sheet.setRowHeight(r, 32);
  r++;

  sheet.getRange(r, 1, 1, 7).setValues([['구분 / 고객유형', 'NPS 점수', '추천·비추천 핵심 이유 (Q19)', '', '베베숲 개선점 및 신제품 제언 (Q24)', '', '']]);
  sheet.getRange(r, 3, 1, 2).merge();
  sheet.getRange(r, 5, 1, 3).merge();
  sheet.getRange(r, 1, 1, 7).setBackground('#FEF3C7').setFontColor('#92400E').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setRowHeight(r, 24);
  r++;

  const vocRows = rows
    .filter(row => getColVal(row, 'Q24') || getColVal(row, 'Q19'))
    .slice(-5)
    .reverse();

  if (vocRows.length === 0) {
    sheet.getRange(r, 1, 1, 7).merge()
      .setValue('아직 접수된 주관식 의견이 없습니다. 설문 응답이 쌓이면 최신 고객 제언 TOP 5가 이곳에 자동으로 표시됩니다.')
      .setFontColor('#64748B').setFontSize(9).setHorizontalAlignment('center').setVerticalAlignment('middle')
      .setBackground('#F8FAFC').setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
    sheet.setRowHeight(r, 34);
  } else {
    for (let i = 0; i < vocRows.length; i++) {
      const vr = vocRows[i];
      const rowIdx = r + i;
      const cType = getColVal(vr, 'Q1') || String(vr[3] || '-');
      const score = getColVal(vr, 'Q18') || '-';
      const q19 = getColVal(vr, 'Q19') || '-';
      const q24 = getColVal(vr, 'Q24') || '-';
      sheet.getRange(rowIdx, 1).setValue(cType);
      sheet.getRange(rowIdx, 2).setValue(score + '점').setHorizontalAlignment('center').setFontWeight('bold');
      sheet.getRange(rowIdx, 3, 1, 2).merge().setValue(q19);
      sheet.getRange(rowIdx, 5, 1, 3).merge().setValue(q24);
      sheet.getRange(rowIdx, 1, 1, 7).setFontSize(9).setWrap(true).setVerticalAlignment('middle')
        .setBackground(i % 2 === 0 ? '#FFFFFF' : '#FFFBEB')
        .setBorder(true, true, true, true, true, true, '#E2E8F0', SpreadsheetApp.BorderStyle.SOLID);
      sheet.setRowHeight(rowIdx, 36);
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

    if (data.action !== 'submit' || !data.id) {
      return json({ ok: false, error: 'Invalid payload' });
    }

    lock = LockService.getScriptLock();
    lock.waitLock(20000);

    const rawSheet = getOrCreate(book, RAW_DATA_SHEET);
    const interviewSheet = getOrCreate(book, INTERVIEW_SHEET);
    const vocSheet = getOrCreate(book, VOC_SHEET);

    // 중복 제출 방지 (동일 응답 ID)
    if (rawSheet.getLastRow() > 1 && rawSheet.getRange(2, 2, rawSheet.getLastRow() - 1, 1).createTextFinder(data.id).matchEntireCell(true).findNext()) {
      return json({ ok: true, id: data.id });
    }

    const surveyData = getSurveyData();
    const questions = Array.isArray(data.questions) && data.questions.length > 0 ? data.questions : surveyData.questions;
    const sections = surveyData.sections;
    const customerType = data.answers.Q13 || (Array.isArray(data.answers.Q1) ? data.answers.Q1.join(', ') : data.answers.Q1) || '';
    const submittedAt = data.submittedAt || Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');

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

    // 4. [📊 대시보드] & [📑 임원보고_요약리포트] 실시간 자동 갱신
    refreshDashboard(book, questions, sections);
    refreshExecutiveReport(book, questions, sections);

    return json({ ok: true, id: data.id });
  } catch (err) {
    return json({ ok: false, error: err.message || String(err) });
  } finally {
    if (lock && lock.hasLock()) lock.releaseLock();
  }
}
