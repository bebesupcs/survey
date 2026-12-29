/**
 * Bebesup Customer Experience & Brand Strategy Survey - Application Engine (app.js)
 */

(function () {
  const STORAGE_KEY = "bebesup_survey_prod_v20261110_clean";

  // Purge any legacy stale storage keys to prevent cached option mismatches
  try {
    [
      "bebesup_survey_strategy_v4",
      "bebesup_survey_preview_v2",
      "bebesup_survey_answers_v1",
      "bebesup_survey_data_v1"
    ].forEach(k => {
      localStorage.removeItem(k);
    });
  } catch (e) {}

  // State
  let answers = {};
  let currentSection = 0;
  let isCompleted = false;

  // DOM Elements
  const stepListEl = document.getElementById("step-list");
  const stepMetaEl = document.getElementById("step-meta");
  const stepTitleMetaEl = document.getElementById("step-title-meta");
  const progressTrackEl = document.getElementById("progress-indicator");
  const sectionContentEl = document.getElementById("section-content");
  const prevBtn = document.getElementById("prev-btn");
  const nextBtn = document.getElementById("next-btn");
  const errorAlertEl = document.getElementById("error-alert");

  // Sanitize stored answers strictly against current SURVEY_QUESTIONS definition
  function sanitizeAnswers() {
    if (!answers || typeof answers !== "object") {
      answers = {};
      return;
    }
    if (typeof SURVEY_QUESTIONS !== "undefined" && Array.isArray(SURVEY_QUESTIONS)) {
      SURVEY_QUESTIONS.forEach(q => {
        const val = answers[q.id];
        if (val === undefined || val === null) return;

        if (q.type === "multi") {
          const validOptions = q.options || [];
          if (Array.isArray(val)) {
            answers[q.id] = val.filter(v => validOptions.includes(v));
          } else {
            answers[q.id] = [];
          }
        } else if (q.type === "single") {
          const validOptions = q.options || [];
          if (typeof val !== "string" || !validOptions.includes(val)) {
            delete answers[q.id];
          }
        } else if (q.type === "score") {
          const validOptions = q.options || [];
          if (!validOptions.includes(String(val))) {
            delete answers[q.id];
          }
        } else if (q.type === "text") {
          if (Array.isArray(val)) {
            answers[q.id] = val.join(", ");
          }
        }
      });
    }
  }

  // Load from LocalStorage if available
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      answers = JSON.parse(saved);
      sanitizeAnswers();
    }
  } catch (e) {
    console.warn("Storage load error", e);
  }

  // Helper: Check if question is visible
  function isQuestionVisible(q) {
    if (q.condition && q.condition.type) {
      const cond = q.condition;
      if (cond.type === "none") return true;

      const babyOpts = ["임신·출산 준비", "0~12개월 아이", "13~36개월 아이", "4세 이상 자녀"];

      if (cond.type === "baby") {
        const q1 = answers.Q1 || [];
        return Array.isArray(q1) ? (q1.length === 0 || q1.some(opt => babyOpts.includes(opt))) : true;
      }
      if (cond.type === "adult") {
        const q1 = answers.Q1 || [];
        return Array.isArray(q1) && q1.length > 0 && !q1.some(opt => babyOpts.includes(opt));
      }
      if (cond.type === "pet") {
        const q1 = answers.Q1 || [];
        return Array.isArray(q1) && q1.includes("반려동물");
      }
      if (cond.type === "pet_only") {
        const q1 = answers.Q1 || [];
        return Array.isArray(q1) && q1.length === 1 && q1[0] === "반려동물";
      }
      if (cond.type === "brand_changed") {
        if (!answers.Q5) return false;
        if (["지금과 같은 브랜드", "이전에 사용한 브랜드 없음", "기억나지 않음"].includes(answers.Q5)) return false;
        const q4Val = answers.Q4 === "기타 브랜드" ? (answers.Q4_other || "").trim() : answers.Q4;
        const q5Val = answers.Q5 === "기타 브랜드" ? (answers.Q5_other || "").trim() : answers.Q5;
        return q4Val !== q5Val;
      }
      if (cond.type === "custom" && cond.targetId && Array.isArray(cond.values) && cond.values.length > 0) {
        const targetVal = answers[cond.targetId];
        const selectedList = Array.isArray(targetVal) ? targetVal : (targetVal !== undefined && targetVal !== null && targetVal !== "" ? [String(targetVal)] : []);
        const hasMatch = selectedList.some(v => cond.values.includes(v));
        if (cond.operator === "not_in") {
          return selectedList.length > 0 && !hasMatch;
        }
        return hasMatch;
      }
    }

    if (typeof SURVEY_CONDITIONS !== "undefined" && SURVEY_CONDITIONS[q.id]) {
      return SURVEY_CONDITIONS[q.id](answers);
    }
    return true;
  }

  // Helper: Get list of active sections
  function getActiveSections() {
    const active = [];
    for (let s = 0; s < SECTION_TITLES.length; s++) {
      const qs = SURVEY_QUESTIONS.filter(q => q.section === s && isQuestionVisible(q));
      if (qs.length > 0) {
        active.push(s);
      }
    }
    return active;
  }

  // Helper: Get current outer step info
  function getCurrentStepInfo() {
    const stepIdx = SURVEY_STEPS.findIndex(s => s.sections.includes(currentSection));
    const stepNum = stepIdx !== -1 ? stepIdx + 1 : 1;
    const stepObj = SURVEY_STEPS[stepIdx] || SURVEY_STEPS[0];
    return { stepNum, totalSteps: SURVEY_STEPS.length, stepObj };
  }

  // Update Sidebar & Progress
  function updateNavigationUI() {
    const activeSections = getActiveSections();
    const activeIdx = activeSections.indexOf(currentSection);
    const { stepNum, totalSteps, stepObj } = getCurrentStepInfo();

    // Step Meta (01 / 06)
    stepMetaEl.textContent = `0${stepNum} / 0${totalSteps}`;
    stepTitleMetaEl.textContent = stepObj.label;

    // Progress Bar
    const progressPercent = Math.min(100, Math.round(((stepNum - 1) / (totalSteps - 1)) * 100));
    progressTrackEl.style.width = `${progressPercent}%`;

    // Sidebar Step Highlight
    const lis = stepListEl.querySelectorAll("li");
    lis.forEach((li, idx) => {
      li.className = "";
      if (idx + 1 === stepNum) {
        li.classList.add("active");
      } else if (idx + 1 < stepNum) {
        li.classList.add("completed");
      }
    });

    // Buttons
    prevBtn.disabled = activeIdx <= 0;
    const isLastSection = activeIdx === activeSections.length - 1;
    nextBtn.textContent = isLastSection ? "의견 제출하기 ✓" : "다음으로 →";
  }

  // Format Phone Number: 010-XXXX-XXXX
  function formatPhoneNumber(val) {
    const cleaned = (val || "").replace(/[^0-9]/g, "");
    if (cleaned.length <= 3) return cleaned;
    if (cleaned.length <= 7) return `${cleaned.slice(0, 3)}-${cleaned.slice(3)}`;
    return `${cleaned.slice(0, 3)}-${cleaned.slice(3, 7)}-${cleaned.slice(7, 11)}`;
  }

  // Save State
  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(answers));
    } catch (e) {}
  }

  // Toast Notification
  let toastTimer = null;
  function showToast(msg) {
    if (!msg) return;
    let container = document.getElementById("toast-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "toast-container";
      container.className = "toast-popup-container";
      container.innerHTML = `
        <div class="toast-popup">
          <span class="toast-icon">!</span>
          <span class="toast-msg"></span>
        </div>
      `;
      document.body.appendChild(container);
    }
    const msgEl = container.querySelector(".toast-msg");
    if (msgEl) msgEl.textContent = msg;

    container.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      container.classList.remove("show");
    }, 3200);
  }

  // Highlight Question with Shake / Pulse Effect & Smooth Scroll
  function highlightQuestion(qid, msg) {
    // Remove previous highlights
    document.querySelectorAll(".field-error-highlight").forEach(el => {
      el.classList.remove("field-error-highlight");
    });

    if (qid) {
      const field = document.getElementById("field-" + qid);
      if (field) {
        // Trigger reflow to restart animation if already applied
        void field.offsetWidth;
        field.classList.add("field-error-highlight");
        field.scrollIntoView({ behavior: "smooth", block: "center" });

        // Remove highlight on next user interaction with this field
        const removeHighlight = () => {
          field.classList.remove("field-error-highlight");
          field.removeEventListener("input", removeHighlight, true);
          field.removeEventListener("change", removeHighlight, true);
          field.removeEventListener("click", removeHighlight, true);
        };
        field.addEventListener("input", removeHighlight, true);
        field.addEventListener("change", removeHighlight, true);
        field.addEventListener("click", removeHighlight, true);
      }
    }

    if (msg) {
      showToast(msg);
    }
  }

  // Show Error Alert (Kept for fallback, does NOT jump scroll to top)
  function showError(msg) {
    if (!msg) {
      errorAlertEl.style.display = "none";
      errorAlertEl.textContent = "";
      return;
    }
    errorAlertEl.textContent = msg;
    errorAlertEl.style.display = "block";
    showToast(msg);
  }

  // Render Current Section
  function renderSection() {
    showError(null);
    updateNavigationUI();

    const activeSections = getActiveSections();
    if (!activeSections.includes(currentSection)) {
      currentSection = activeSections[0] || 0;
    }

    const qs = SURVEY_QUESTIONS.filter(q => q.section === currentSection && isQuestionVisible(q));

    let html = "";

    // Section 0 Welcome Banner
    if (currentSection === 0) {
      const intro = typeof SURVEY_INTRO !== 'undefined' ? SURVEY_INTRO : {
        headline: "평소 물티슈를\n어떻게 사용하고 계신가요?",
        description: "안녕하세요, 베베숲입니다. 저희가 더 좋은 제품을 만들고 앞으로 고객님께 꼭 필요한 브랜드로 변화하기 위해 소중한 고객님의 솔직하고 가감 없는 생각을 듣고자 합니다. 정답은 없습니다. 평소 경험과 가장 가까운 답변을 편하게 선택해주세요.",
        benefitTitle: "🎁 설문 참여자 전원 경품 추첨 & 인터뷰 혜택",
        benefitText: "설문에 응답해주신 모든 분 중 추첨을 통해 경품을 드리며, 1:1 심층 인터뷰(약 30분)에 참여해주시는 분께는 <strong>시그니처 블랙 20팩 & 홈&스킨 선물박스</strong>을 선물로 드립니다.",
        estimatedTime: "예상 소요 시간 약 3분"
      };

      const headlineHtml = (intro.headline || "평소 물티슈를<br/>어떻게 사용하고 계신가요?").replace(/\n/g, "<br/>");
      const descHtml = (intro.description || "").replace(/\n/g, "<br/>");
      const benefitTitle = intro.benefitTitle || "🎁 설문 참여자 전원 경품 추첨 & 인터뷰 혜택";
      const benefitText = intro.benefitText || "";
      const estimatedTime = intro.estimatedTime || "예상 소요 시간 약 3분";

      html += `
        <h2>${headlineHtml}</h2>
        <p class="muted">${descHtml}</p>
        ${estimatedTime ? `<div class="intro-time-pill">⏱️ ${estimatedTime}</div>` : ""}
        <div class="benefit-card">
          <strong class="benefit-card-title">${benefitTitle}</strong>
          <div class="benefit-body">${benefitText}</div>
        </div>
      `;
    } else {
      const { stepObj } = getCurrentStepInfo();
      html += `<h2>${stepObj.label}</h2>`;
    }

    // Render Each Question
    qs.forEach((q) => {
      html += renderQuestion(q);
    });

    sectionContentEl.innerHTML = html;
    bindQuestionEvents();
  }

  // Render HTML for single question
  function renderQuestion(q) {
    const val = answers[q.id];
    const otherVal = answers[q.id + "_other"] || "";

    let badges = [];
    if (q.required) badges.push("필수");
    if (q.type === "multi") {
      badges.push(q.max ? `최대 ${q.max}개 선택` : "복수 선택");
    }

    let hintHtml = q.hint ? `<div class="question-hint">${q.hint}</div>` : "";

    let privacyBoxHtml = "";
    if (q.id && q.id.endsWith("-agree")) {
      privacyBoxHtml = `<div class="privacy-box">${PRIVACY_TERMS.general}</div>`;
    }

    let bodyHtml = "";

    switch (q.type) {
      case "single":
        const validSingleOpts = q.options || [];
        const currentSingleVal = (val && validSingleOpts.includes(val)) ? val : "";
        if (!currentSingleVal) delete answers[q.id];
        bodyHtml = `
          <div class="choices" data-qid="${q.id}" data-type="single">
            ${q.options.map(opt => {
              const checked = currentSingleVal === opt;
              const isOther = opt.includes("기타");
              return `
                <div>
                  <label class="choice ${checked ? "selected" : ""}">
                    <input type="radio" name="${q.id}" value="${opt}" ${checked ? "checked" : ""} />
                    <span>${opt}</span>
                  </label>
                  ${isOther && checked ? `
                    <div class="other-input-wrap">
                      <input type="text" data-other-for="${q.id}" placeholder="직접 브랜드명 또는 의견을 적어주세요" value="${otherVal}" />
                    </div>
                  ` : ""}
                </div>
              `;
            }).join("")}
          </div>
        `;
        break;

      case "multi":
        const validOpts = q.options || [];
        const selectedArr = (Array.isArray(val) ? val : []).filter(v => validOpts.includes(v));
        answers[q.id] = selectedArr;
        bodyHtml = `
          <div class="choices" data-qid="${q.id}" data-type="multi" data-max="${q.max || 99}">
            ${q.options.map(opt => {
              const checked = selectedArr.includes(opt);
              const isOther = opt.includes("기타");
              return `
                <div>
                  <label class="choice ${checked ? "selected" : ""}">
                    <input type="checkbox" name="${q.id}" value="${opt}" ${checked ? "checked" : ""} />
                    <span>${opt}</span>
                  </label>
                  ${isOther && checked ? `
                    <div class="other-input-wrap">
                      <input type="text" data-other-for="${q.id}" placeholder="직접 의견을 적어주세요" value="${otherVal}" />
                    </div>
                  ` : ""}
                </div>
              `;
            }).join("")}
          </div>
        `;
        break;

      case "text":
        bodyHtml = `
          <div class="text-input-wrap">
            <textarea data-qid="${q.id}" placeholder="내용을 편하게 적어주세요.">${val || ""}</textarea>
          </div>
        `;
        break;

      case "phone":
        bodyHtml = `
          <div class="text-input-wrap">
            <input type="tel" data-qid="${q.id}" placeholder="010-1234-5678" maxlength="13" value="${formatPhoneNumber(val || "")}" />
          </div>
        `;
        break;

      case "score":
        bodyHtml = `
          <div class="score-grid" data-qid="${q.id}">
            ${q.options.map(score => {
              const selected = val === score;
              return `
                <button type="button" class="score-btn ${selected ? "selected" : ""}" data-score="${score}">
                  ${score}
                </button>
              `;
            }).join("")}
          </div>
          <div class="score-scale-labels">
            <span>1점 · 전혀 추천하지 않음</span>
            <span>10점 · 적극 추천함</span>
          </div>
        `;
        break;
    }

    return `
      <fieldset id="field-${q.id}">
        <legend>
          <small>${q.id} ${badges.map(b => `<b>${b}</b>`).join(" ")}</small>
          ${q.title}
        </legend>
        ${hintHtml}
        ${privacyBoxHtml}
        ${bodyHtml}
      </fieldset>
    `;
  }

  // Bind Events for Form Elements
  function bindQuestionEvents() {
    sectionContentEl.querySelectorAll(".choices[data-type='single'] input[type='radio']").forEach(radio => {
      radio.addEventListener("change", (e) => {
        const qid = e.target.name;
        answers[qid] = e.target.value;
        saveState();
        renderSection();
      });
    });

    sectionContentEl.querySelectorAll(".choices[data-type='multi'] input[type='checkbox']").forEach(cb => {
      cb.addEventListener("change", (e) => {
        const parent = e.target.closest(".choices");
        const qid = parent.dataset.qid;
        const max = parseInt(parent.dataset.max, 10) || 99;
        const q = SURVEY_QUESTIONS.find(item => item.id === qid);
        const validOpts = q && q.options ? q.options : [];

        // Always sanitize current answers against currently valid options
        let current = (Array.isArray(answers[qid]) ? answers[qid] : []).filter(v => validOpts.includes(v));

        if (e.target.checked) {
          if (current.length >= max && !current.includes(e.target.value)) {
            e.target.checked = false;
            highlightQuestion(qid, `최대 ${max}개까지만 선택하실 수 있습니다.`);
            return;
          }
          if (!current.includes(e.target.value)) {
            current.push(e.target.value);
          }
        } else {
          current = current.filter(v => v !== e.target.value);
        }

        answers[qid] = current;
        saveState();
        renderSection();
      });
    });

    sectionContentEl.querySelectorAll(".text-input-wrap textarea").forEach(tx => {
      tx.addEventListener("input", (e) => {
        const qid = e.target.dataset.qid;
        answers[qid] = e.target.value;
        saveState();
      });
    });

    sectionContentEl.querySelectorAll(".text-input-wrap input[type='tel']").forEach(inp => {
      inp.addEventListener("input", (e) => {
        const qid = e.target.dataset.qid;
        const formatted = formatPhoneNumber(e.target.value);
        e.target.value = formatted;
        answers[qid] = formatted;
        saveState();
      });
    });

    sectionContentEl.querySelectorAll("input[data-other-for]").forEach(inp => {
      inp.addEventListener("input", (e) => {
        const qid = e.target.dataset.otherFor;
        answers[qid + "_other"] = e.target.value;
        saveState();
      });
    });

    sectionContentEl.querySelectorAll(".score-grid button").forEach(btn => {
      btn.addEventListener("click", (e) => {
        const grid = e.target.closest(".score-grid");
        const qid = grid.dataset.qid;
        const score = e.target.dataset.score;
        answers[qid] = score;
        saveState();
        renderSection();
      });
    });
  }

  // Validate Current Section
  function validateCurrentSection() {
    const qs = SURVEY_QUESTIONS.filter(q => q.section === currentSection && isQuestionVisible(q));

    for (const q of qs) {
      let val = answers[q.id];

      if (q.type === "single") {
        const validOpts = q.options || [];
        if (val && !validOpts.includes(val)) {
          delete answers[q.id];
          val = undefined;
        }
        if (q.required && (!val || typeof val !== "string" || !val.trim())) {
          return { qid: q.id, msg: `${q.id} 문항에 응답해주세요.` };
        }
      } else if (q.type === "multi") {
        const validOpts = q.options || [];
        val = (Array.isArray(val) ? val : []).filter(v => validOpts.includes(v));
        answers[q.id] = val;

        if (q.required && val.length === 0) {
          return { qid: q.id, msg: `${q.id} 문항에 최소 1개 이상 선택해주세요.` };
        }
        if (q.max && val.length > q.max) {
          return { qid: q.id, msg: `${q.id} 문항은 최대 ${q.max}개까지 선택 가능합니다.` };
        }
      } else if (q.type === "score") {
        const validOpts = q.options || [];
        if (val && !validOpts.includes(String(val))) {
          delete answers[q.id];
          val = undefined;
        }
        if (q.required && (val === undefined || val === null || val === "")) {
          return { qid: q.id, msg: `${q.id} 문항에 응답해주세요.` };
        }
      } else if (q.required) {
        if (val === undefined || val === null || val === "" || (typeof val === "string" && !val.trim())) {
          return { qid: q.id, msg: `${q.id} 문항에 응답해주세요.` };
        }
        if (Array.isArray(val) && val.length === 0) {
          return { qid: q.id, msg: `${q.id} 문항에 최소 1개 이상 선택해주세요.` };
        }
      }

      if (q.type === "phone" && val) {
        const cleaned = val.replace(/[^0-9]/g, "");
        if (!/^(010\d{8}|01[16789]\d{7,8})$/.test(cleaned)) {
          return { qid: q.id, msg: "휴대전화 번호를 정확히 입력해주세요. (예: 010-1234-5678)" };
        }
      }

      if (q.id && q.id.endsWith("-agree") && val === "동의하지 않습니다") {
        return { qid: q.id, msg: "경품 추첨 및 당첨 안내를 위해 개인정보 수집·이용 동의가 필요합니다." };
      }

      const isOtherChecked = Array.isArray(val) ? val.some(v => typeof v === 'string' && v.includes("기타")) : (typeof val === "string" && val.includes("기타"));
      if (isOtherChecked) {
        const otherVal = (answers[q.id + "_other"] || "").trim();
        if (!otherVal) {
          return { qid: q.id, msg: `${q.id} 문항의 기타 직접 입력란을 작성해주세요.` };
        }
      }
    }

    return null;
  }

  // Next Button Click Handler
  nextBtn.addEventListener("click", () => {
    const error = validateCurrentSection();
    if (error) {
      highlightQuestion(error.qid, error.msg);
      return;
    }

    const activeSections = getActiveSections();
    const activeIdx = activeSections.indexOf(currentSection);

    if (activeIdx < activeSections.length - 1) {
      currentSection = activeSections[activeIdx + 1];
      renderSection();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      submitSurvey();
    }
  });

  // Prev Button Click Handler
  prevBtn.addEventListener("click", () => {
    const activeSections = getActiveSections();
    const activeIdx = activeSections.indexOf(currentSection);

    if (activeIdx > 0) {
      currentSection = activeSections[activeIdx - 1];
      renderSection();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });

  // Survey Submit Completion
  // Survey Submit Completion
  async function submitSurvey() {
    // 현재 화면 조건상 숨겨진 문항의 잔여(이전 선택) 답변은 제출 전 완전 제거
    SURVEY_QUESTIONS.forEach(q => {
      if (!isQuestionVisible(q)) {
        delete answers[q.id];
        delete answers[q.id + "_other"];
      }
    });
    saveState();

    isCompleted = true;
    prevBtn.style.display = "none";
    nextBtn.style.display = "none";
    progressTrackEl.style.width = "100%";

    // Show temporary submitting indicator
    sectionContentEl.innerHTML = `
      <div class="success-card" style="padding: 60px 20px;">
        <div class="eyebrow">SUBMITTING</div>
        <h2>소중한 의견을 안전하게 저장하고 있습니다...</h2>
        <p style="color:var(--text-muted); margin-top:12px;">잠시만 기다려주세요.</p>
      </div>
    `;
    window.scrollTo({ top: 0, behavior: "smooth" });

    // Send to Google Sheets immediately in background (non-blocking for instant UX)
    const respId = `bebesup-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const gasUrl = "https://script.google.com/macros/s/AKfycbzRi-LZcXlrzGYtUaSzfOvYNwbSDku7kphfKX7smZXotDkEUhv_yFaB4v5NwaGfsqt-/exec";
    try {
      const payload = {
        action: "submit",
        id: respId,
        submittedAt: new Date().toISOString(),
        version: "20261229_v2",
        answers: answers,
        questions: SURVEY_QUESTIONS
      };
      const payloadStr = JSON.stringify(payload);

      if (location.hostname === "bebesup-survey.netlify.app") {
        fetch("/api/submit", {
          method: "POST",
          keepalive: true,
          headers: { "Content-Type": "application/json" },
          body: payloadStr
        }).catch(() => {
          fetch(gasUrl, {
            method: "POST",
            mode: "no-cors",
            keepalive: true,
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: payloadStr
          }).catch(err => console.warn("GAS fallback err:", err));
        });
      } else {
        // GitHub Pages & 기타 환경: 불필요한 404 왕복 없이 Google Apps Script로 즉시 전송
        fetch(gasUrl, {
          method: "POST",
          mode: "no-cors",
          keepalive: true,
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: payloadStr
        }).catch(err => console.warn("GAS submit err:", err));
      }
    } catch (e) {
      console.warn("Spreadsheet submit error:", e);
    }

    // 제출 전송 즉시 브라우저 임시 저장소(localStorage)에서 개인정보/응답 흔적 자동 삭제
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) {}

    // 짧은 저장 애니메이션(0.7초) 후 즉시 완료 화면 전환
    await new Promise(resolve => setTimeout(resolve, 700));

    const escapeHtml = (str) => String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

    const summaryItemsHtml = SURVEY_QUESTIONS.map(q => {
      const val = answers[q.id];
      if (val === undefined || val === null || val === "" || (Array.isArray(val) && val.length === 0)) {
        return "";
      }
      const otherVal = (answers[q.id + "_other"] || "").trim();
      let answerHtml = "";
      if (Array.isArray(val)) {
        answerHtml = `<div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:6px;">` +
          val.map(v => `<span style="display:inline-block; background:#edf7f3; color:#087768; font-weight:600; font-size:13px; padding:4px 10px; border-radius:999px; border:1px solid #cce7dd;">${escapeHtml(v)}</span>`).join("") +
          `</div>`;
      } else if (q.type === "score") {
        answerHtml = `<div style="margin-top:6px;"><span style="display:inline-block; background:#087768; color:#fff; font-weight:700; font-size:13px; padding:4px 12px; border-radius:999px;">${escapeHtml(val)}점 / 10점</span></div>`;
      } else {
        answerHtml = `<div style="margin-top:6px; font-size:14px; color:#173a31; font-weight:600; line-height:1.5; white-space:pre-wrap;">${escapeHtml(val)}</div>`;
      }
      if (otherVal) {
        answerHtml += `<div style="margin-top:6px; font-size:13px; color:#4b635b; background:#fff; border:1px dashed #c8dbd4; border-radius:8px; padding:6px 10px;">기타 입력: ${escapeHtml(otherVal)}</div>`;
      }
      return `
        <div style="padding:12px 14px; background:#ffffff; border:1px solid #e3ece8; border-radius:10px; margin-bottom:10px;">
          <div style="font-size:12px; color:#5a746c; font-weight:600; line-height:1.4;">
            <span style="display:inline-block; background:#e6f4ef; color:#087768; font-weight:800; padding:1px 7px; border-radius:6px; margin-right:6px;">${escapeHtml(q.id)}</span>
            ${escapeHtml(q.title)}
          </div>
          ${answerHtml}
        </div>
      `;
    }).filter(Boolean).join("");

    const interviewKey = Object.keys(answers).find(k => k.endsWith("-interview"));
    const interviewVal = interviewKey && typeof answers[interviewKey] === "string" ? answers[interviewKey] : "";
    const interviewJoined = interviewVal.includes("네") || interviewVal.includes("적극 참여");
    const declinedAll = interviewVal.includes("둘 다 참여하지");

    const noticeItems = [];
    if (!declinedAll) {
      noticeItems.push(`
        <div class="success-notice-item">
          <span class="notice-ico">🎁</span>
          <div>설문 참여 경품 당첨자에 한해 입력해주신 연락처로 개별 안내드립니다.</div>
        </div>
      `);
    }
    if (interviewJoined) {
      noticeItems.push(`
        <div class="success-notice-item">
          <span class="notice-ico">🎙️</span>
          <div>
            1:1 심층 인터뷰 대상자로 선정되실 경우 별도로 연락드리겠습니다.
            <span class="success-notice-sub">선정 고객 혜택: 프리미엄 선물 세트 3종 중 택1 증정</span>
          </div>
        </div>
      `);
    }

    sectionContentEl.innerHTML = `
      <div class="success-card">
        <div class="eyebrow">THANK YOU</div>
        <h2>소중한 의견 진심으로 감사드립니다.</h2>
        <p class="success-lead">
          남겨주신 솔직한 이야기는 베베숲이 더 나은 제품과 브랜드로<br/>
          성장하는 데 가장 소중한 밑거름이 됩니다.
        </p>

        ${noticeItems.length > 0 ? `<div class="success-notice-box">${noticeItems.join("")}</div>` : ""}

        <a id="sooperday-promo-banner" class="promo-event-banner" href="https://bebesup.co.kr/supersale?utm_source=survey&utm_medium=banner&utm_campaign=sooperday_202612" target="_blank" rel="noopener noreferrer">
          <div class="promo-event-img-wrap">
            <img src="./sooper-sale-banner.jpg" alt="베베숲 숲퍼세일" />
          </div>
          <div class="promo-event-content">
            <div class="promo-event-badge">🌿 12/28 ~ 12/30 한정 프로모션</div>
            <h3 class="promo-event-title">베베숲 숲퍼데이</h3>
            <div class="promo-event-benefits">
              <span class="promo-benefit-pill">20% 할인</span>
              <span class="promo-benefit-plus">+</span>
              <span class="promo-benefit-pill">20% 적립</span>
            </div>
            <p class="promo-event-sub">12/28~12/30 단 3일간, 숲퍼데이 더블 혜택도 함께 만나보세요.</p>
            <span class="promo-event-cta">혜택 바로 보기 →</span>
          </div>
        </a>
        
        <div class="success-actions">
          <button type="button" class="btn secondary" id="reset-survey-btn">🔄 처음부터 다시 작성</button>
        </div>

        <details style="margin:24px auto 0; max-width:540px; text-align:left; background:#f6faf8; border:1px solid #d5e5de; border-radius:14px; padding:15px 18px;">
          <summary style="cursor:pointer; font-weight:700; color:#173a31; font-size:14px;">📋 내가 작성한 응답 내용 확인하기</summary>
          <div style="margin-top:14px;">
            ${summaryItemsHtml || '<p style="font-size:13px; color:#64748b;">작성된 응답이 없습니다.</p>'}
          </div>
        </details>
      </div>
    `;

    let bannerClickSent = false;
    const promoBannerEl = document.getElementById("sooperday-promo-banner");
    if (promoBannerEl) {
      promoBannerEl.addEventListener("click", () => {
        if (bannerClickSent) return;
        bannerClickSent = true;
        try {
          const clickPayload = JSON.stringify({
            action: "banner_click",
            id: respId,
            banner: "베베숲 숲퍼데이 (12/28~12/30)",
            customerType: Array.isArray(answers.Q1) ? answers.Q1.join(", ") : "",
            targetUrl: promoBannerEl.href,
            clickedAt: new Date().toISOString()
          });
          fetch(gasUrl, {
            method: "POST",
            mode: "no-cors",
            keepalive: true,
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: clickPayload
          }).catch(() => {});
        } catch (e) {}
      });
    }

    document.getElementById("reset-survey-btn").addEventListener("click", () => {
      if (confirm("정말로 답변을 초기화하고 처음부터 다시 작성하시겠습니까?")) {
        localStorage.removeItem(STORAGE_KEY);
        answers = {};
        currentSection = 0;
        prevBtn.style.display = "inline-flex";
        nextBtn.style.display = "inline-flex";
        renderSection();
      }
    });

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Initial Run
  renderSection();
})();
