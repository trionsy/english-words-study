/* 单词快刷 app.js —— 纯静态，无构建 */
(function () {
  "use strict";

  // ---------- 数据准备 ----------
  var UNITS = DATA.units;
  var WORDS = DATA.words;            // {u,w,t,pos,posEn,cn}
  var GAPS = DATA.questions;         // type A 原始选词填空

  var WORD_MAP = {};                  // key: u + '|' + w
  WORDS.forEach(function (w) { WORD_MAP[w.u + "|" + w.w] = w; });

  var ALL_WORD_KEYS = WORDS.map(function (w) { return w.u + "|" + w.w; });

  // ---------- 干扰词抽取 ----------
  function pickDistractors(correctKey, n, excludeKeys) {
    // 优先从其他单元抽，避免同形/近形混淆；不足再全库补
    var correct = WORD_MAP[correctKey];
    var pool = ALL_WORD_KEYS.filter(function (k) {
      if (k === correctKey) return false;
      if (excludeKeys && excludeKeys.indexOf(k) >= 0) return false;
      var w = WORD_MAP[k];
      if (w.w.toLowerCase() === correct.w.toLowerCase()) return false;
      return true;
    });
    // 其他单元优先
    var others = pool.filter(function (k) { return WORD_MAP[k].u !== correct.u; });
    var same = pool.filter(function (k) { return WORD_MAP[k].u === correct.u; });
    shuffle(others); shuffle(same);
    var out = others.concat(same).slice(0, n);
    // 若不足 n 个（池小），循环补齐不同词
    var i = 0;
    while (out.length < n && pool.length > 0) {
      var cand = pool[i % pool.length];
      if (out.indexOf(cand) < 0) out.push(cand);
      i++;
      if (i > 200) break;
    }
    return out;
  }

  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  // ---------- 构建三种题型 ----------
  var QUESTIONS = [];

  // 题型A：选词填空（句子挖空，4 选 1）
  GAPS.forEach(function (g) {
    var correctKey = g.u + "|" + g.wkey;
    var distractors = pickDistractors(correctKey, 3);
    var options = [correctKey].concat(distractors);
    shuffle(options);
    QUESTIONS.push({
      id: "A" + g.id, type: "A", u: g.u,
      stem: g.sentence,
      options: options.map(function (k) { return WORD_MAP[k].w; }),
      answerIdx: options.indexOf(correctKey),
      answerWord: g.answer,          // 展示用（含变形）
      wordKey: correctKey,
      cn: g.cn
    });
  });

  // 题型B：词义选择（给英文单词选中文释义）
  WORDS.forEach(function (w, idx) {
    var key = w.u + "|" + w.w;
    // 干扰：从其他单元抽 3 个中文释义（去重）
    var distractorCns = [];
    var pool = ALL_WORD_KEYS.filter(function (k) {
      var ww = WORD_MAP[k];
      return ww.w.toLowerCase() !== w.w.toLowerCase() && distractorCns.indexOf(ww.cn) < 0;
    });
    shuffle(pool);
    for (var i = 0; i < pool.length && distractorCns.length < 3; i++) {
      distractorCns.push(WORD_MAP[pool[i]].cn);
    }
    var options = [w.cn].concat(distractorCns);
    shuffle(options);
    QUESTIONS.push({
      id: "B" + (idx + 1), type: "B", u: w.u,
      stemWord: w.w,
      options: options,
      answerIdx: options.indexOf(w.cn),
      answerWord: w.w,
      wordKey: key,
      cn: w.cn
    });
  });

  // 题型C：汉译英（给中文提示选英文单词）
  WORDS.forEach(function (w, idx) {
    var key = w.u + "|" + w.w;
    var distractors = pickDistractors(key, 3);
    var options = [key].concat(distractors);
    shuffle(options);
    QUESTIONS.push({
      id: "C" + (idx + 1), type: "C", u: w.u,
      stemCn: w.cn, stemPos: w.pos,
      options: options.map(function (k) { return WORD_MAP[k].w; }),
      answerIdx: options.indexOf(key),
      answerWord: w.w,
      wordKey: key,
      cn: w.cn
    });
  });

  var TOTAL_WORDS = WORDS.length;

  // ---------- 状态 ----------
  var LS_KEY = "vocab-quiz-zaizuoyingyu-v1";
  var state = {
    mode: "seq",            // seq | rand | wrong
    type: "all",            // all | A | B | C
    units: UNITS.map(function (u) { return u.id; }),
    queue: [],              // 本轮题目 id 列表
    pos: 0,
    answered: 0,
    correct: 0,
    wrongSet: {},           // id -> {n: 错误次数}
    current: null,
    locked: false,
    navCollapsed: false
  };

  function saveState() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({
        mode: state.mode, type: state.type, units: state.units,
        wrongSet: state.wrongSet, navCollapsed: state.navCollapsed,
        answered: state.answered, correct: state.correct,
        queueIds: state.queue.map(function (q) { return q.id; }),
        pos: state.pos
      }));
    } catch (e) { /* 隐私模式下忽略 */ }
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return;
      var s = JSON.parse(raw);
      if (s.mode) state.mode = s.mode;
      if (s.type) state.type = s.type;
      if (s.units && s.units.length) state.units = s.units;
      if (s.wrongSet) state.wrongSet = s.wrongSet;
      if (typeof s.navCollapsed === "boolean") state.navCollapsed = s.navCollapsed;
      if (typeof s.answered === "number") state.answered = s.answered;
      if (typeof s.correct === "number") state.correct = s.correct;
      if (s.queueIds && s.queueIds.length) {
        var byId = {};
        QUESTIONS.forEach(function (q) { byId[q.id] = q; });
        var q = s.queueIds.map(function (id) { return byId[id]; }).filter(Boolean);
        if (q.length) { state.queue = q; state.pos = Math.min(s.pos || 0, q.length - 1); return; }
      }
    } catch (e) { /* 损坏则重置 */ }
  }

  // ---------- DOM ----------
  var $ = function (id) { return document.getElementById(id); };
  var el = {
    topbar: $("topbar"), btnCollapse: $("btn-collapse"),
    filterPanel: $("filter-panel"), modeSeg: $("mode-seg"), typeSeg: $("type-seg"),
    unitChips: $("unit-chips"), btnAllUnits: $("btn-all-units"),
    filterSummary: $("filter-summary"), savedHint: $("saved-hint"),
    statAnswered: $("stat-answered"), statTotal: $("stat-total"),
    statAcc: $("stat-acc"), statWrong: $("stat-wrong"),
    miniBar: $("mini-bar"),
    progressFill: $("progress-fill"), progressText: $("progress-text"),
    card: $("card"), qTags: $("q-tags"), qStatus: $("q-status"),
    qBody: $("q-body"), options: $("options"),
    explainBox: $("explain-box"), explainTitle: $("explain-title"), explainContent: $("explain-content"),
    btnNext: $("btn-next"),
    wrongbook: $("wrongbook"), wbCount: $("wb-count"), wbList: $("wb-list"),
    wbSection: $("wrongbook"),
    btnWbRedo: $("btn-wb-redo"), btnWbClear: $("btn-wb-clear"),
    donePage: $("done-page"), doneSummary: $("done-summary"),
    doneWrongN: $("done-wrong-n"),
    btnAgain: $("btn-again"), btnRedoWrong: $("btn-redo-wrong"), btnReset: $("btn-reset"),
    btnDoneAgain: $("btn-done-again"), btnDoneWrong: $("btn-done-wrong")
  };

  var TYPE_LABEL = { A: "选词填空", B: "词义选择", C: "汉译英" };

  function unitTheme(uid) {
    for (var i = 0; i < UNITS.length; i++) if (UNITS[i].id === uid) return UNITS[i].theme;
    return "";
  }

  // ---------- 队列构建 ----------
  function buildQueue() {
    var pool = QUESTIONS.filter(function (q) {
      if (state.type !== "all" && q.type !== state.type) return false;
      if (state.units.indexOf(q.u) < 0) return false;
      if (state.mode === "wrong" && !state.wrongSet[q.id]) return false;
      return true;
    });
    if (state.mode === "rand") shuffle(pool);
    state.queue = pool;
    state.pos = 0;
    state.answered = 0; state.correct = 0;
  }

  // ---------- 渲染 ----------
  function renderStats() {
    el.statAnswered.textContent = state.answered;
    el.statTotal.textContent = state.queue.length;
    el.statWrong.textContent = Object.keys(state.wrongSet).length;
    el.statAcc.textContent = state.answered > 0
      ? Math.round(state.correct / state.answered * 100) + "%" : "--";
    var pct = state.queue.length ? (state.pos / state.queue.length * 100) : 0;
    el.miniBar.style.width = pct + "%";
    el.progressFill.style.width = pct + "%";
    el.progressText.textContent = state.queue.length
      ? "第 " + Math.min(state.pos + 1, state.queue.length) + " 题 / 共 " + state.queue.length + " 题"
      : "暂无题目（请调整筛选）";
  }

  function renderChips() {
    el.unitChips.innerHTML = "";
    UNITS.forEach(function (u) {
      var b = document.createElement("button");
      b.className = "chip" + (state.units.indexOf(u.id) >= 0 ? " on" : "");
      b.textContent = "U" + u.id;
      b.title = u.theme;
      b.onclick = function () {
        var i = state.units.indexOf(u.id);
        if (i >= 0) {
          if (state.units.length === 1) return; // 至少保留一个单元
          state.units.splice(i, 1);
        } else state.units.push(u.id);
        saveState(); renderChips(); restart(false);
      };
      el.unitChips.appendChild(b);
    });
    var nWrong = Object.keys(state.wrongSet).length;
    el.filterSummary.textContent = "当前筛选：" +
      (state.type === "all" ? "全部题型" : TYPE_LABEL[state.type]) +
      " · " + state.units.length + " 个单元 · " +
      (state.mode === "seq" ? "顺序刷" : state.mode === "rand" ? "随机刷" : "只看错题（" + nWrong + "）") +
      " · 词库共 " + TOTAL_WORDS + " 词 / " + QUESTIONS.length + " 题";
  }

  function renderSeg() {
    Array.prototype.forEach.call(el.modeSeg.children, function (b) {
      b.classList.toggle("on", b.dataset.mode === state.mode);
    });
    Array.prototype.forEach.call(el.typeSeg.children, function (b) {
      b.classList.toggle("on", b.dataset.type === state.type);
    });
  }

  function renderNavCollapsed() {
    el.topbar.classList.toggle("collapsed", state.navCollapsed);
    el.filterPanel.classList.toggle("collapsed", state.navCollapsed);
  }

  function stemHTML(q) {
    if (q.type === "A") {
      return '<div class="q-type-label">选词填空：选出能填入空格的正确单词（必要时注意形式变化）</div>' +
        '<div class="q-stem">' + q.stem.replace(/_{2,}/g, '<span class="blank">&nbsp;</span>') + '</div>';
    }
    if (q.type === "B") {
      return '<div class="q-type-label">词义选择：选出该单词的正确中文释义</div>' +
        '<div class="q-stem"><span class="word-big">' + q.stemWord + '</span></div>';
    }
    return '<div class="q-type-label">汉译英：选出与中文提示对应的英文单词</div>' +
      '<div class="q-stem"><span class="cn-hint">' + q.stemCn + '</span></div>';
  }

  function optionText(q, opt) {
    if (q.type === "B") return opt;
    return '<span style="font-family:Consolas,monospace;font-weight:600">' + opt + '</span>';
  }

  function renderQuestion() {
    el.donePage.classList.add("hidden");
    var q = state.queue[state.pos];
    state.current = q;
    state.locked = false;

    if (!q) {
      el.card.classList.add("hidden");
      showDone();
      renderStats();
      return;
    }
    el.card.classList.remove("hidden");

    el.qTags.innerHTML =
      '<span class="tag t' + q.type + '">' + q.type + " " + TYPE_LABEL[q.type] + "</span>" +
      '<span class="tag">Unit ' + q.u + "</span>" +
      '<span class="tag" style="background:#f8fafc;color:#64748b">' + unitTheme(q.u) + "</span>";
    el.qStatus.textContent = "";
    el.qStatus.className = "q-status";

    el.qBody.innerHTML = stemHTML(q);

    el.options.innerHTML = "";
    q.options.forEach(function (opt, i) {
      var b = document.createElement("button");
      b.className = "opt";
      b.innerHTML = '<span class="opt-key">' + "ABCD"[i] + "</span><span>" + optionText(q, opt) + "</span>";
      b.onclick = function () { answer(i, b); };
      el.options.appendChild(b);
    });

    el.explainBox.classList.add("hidden");
    el.explainBox.classList.remove("ok", "bad");
    el.btnNext.classList.add("hidden");
    renderStats();
  }

  function explainHTML(q, chosenIdx, isCorrect) {
    var w = WORD_MAP[q.wordKey];
    var wordCn = w ? w.cn : q.cn;
    var head = '<div><span class="ex-word">' + q.answerWord + "</span>" +
      (w ? '<span class="ex-pos">' + w.pos + " " + w.posEn + "</span>" : "") + "</div>";
    var cnLine = '<div class="ex-cn"><b>释义：</b>' + wordCn + "</div>";
    var sent = "";
    if (q.type === "A") {
      sent = '<div class="ex-sent"><b>完整句子：</b>' + q.stem.replace(/_{2,}/g, '<b style="color:#16a34a">' + q.answerWord + "</b>") + "</div>" +
        '<div class="ex-trans"><b>整句翻译：</b>' + q.cn + "</div>";
    } else if (q.type === "C") {
      sent = '<div class="ex-sent"><b>正确单词：</b>' + q.answerWord + "（" + q.stemCn + "）</div>";
    } else {
      sent = '<div class="ex-sent"><b>正确释义：</b>' + q.cn + "</div>";
    }
    var tip = isCorrect ? "✅ 回答正确！" : "❌ 回答错误。正确答案是：" + q.answerWord;
    return '<div style="margin-bottom:6px;font-weight:700">' + tip + "</div>" + head + cnLine + sent;
  }

  function answer(idx, btn) {
    if (state.locked) return;
    if (!state.current) return;
    state.locked = true;
    var q = state.current;
    var isCorrect = idx === q.answerIdx;

    // 标记选项
    var opts = el.options.children;
    for (var i = 0; i < opts.length; i++) {
      opts[i].disabled = true;
      if (i === q.answerIdx) opts[i].classList.add("correct");
    }
    if (!isCorrect) btn.classList.add("wrong");

    // 统计
    state.answered++;
    if (isCorrect) {
      state.correct++;
      el.qStatus.textContent = "✔ 正确";
      el.qStatus.classList.add("ok");
      if (state.wrongSet[q.id]) delete state.wrongSet[q.id]; // 答对移出错题本
    } else {
      el.qStatus.textContent = "✘ 错误";
      el.qStatus.classList.add("bad");
      state.wrongSet[q.id] = (state.wrongSet[q.id] || 0) + 1;
    }

    // 解析
    el.explainBox.classList.remove("hidden");
    el.explainBox.classList.add(isCorrect ? "ok" : "bad");
    el.explainTitle.textContent = isCorrect ? "解析（答对了）" : "解析（答错了）";
    el.explainContent.innerHTML = explainHTML(q, idx, isCorrect);

    el.btnNext.classList.remove("hidden");
    el.btnNext.focus();
    saveState();
    renderStats();
    renderWrongbook();
  }

  function next() {
    if (state.pos + 1 >= state.queue.length) {
      showDone();
      renderStats();
      return;
    }
    state.pos++;
    saveState();
    renderQuestion();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function showDone() {
    el.card.classList.add("hidden");
    el.donePage.classList.remove("hidden");
    var acc = state.answered ? Math.round(state.correct / state.answered * 100) : 0;
    el.doneSummary.textContent = "本轮共答 " + state.answered + " 题，答对 " + state.correct +
      " 题，正确率 " + acc + "%。错题本现有 " + Object.keys(state.wrongSet).length + " 题。";
    el.doneWrongN.textContent = Object.keys(state.wrongSet).length;
    renderStats();
  }

  function renderWrongbook() {
    var ids = Object.keys(state.wrongSet);
    el.wbCount.textContent = ids.length ? "（" + ids.length + " 题，答对后自动移出）" : "（空）";
    if (!ids.length) {
      el.wbSection.classList.add("hidden");
      return;
    }
    el.wbSection.classList.remove("hidden");
    el.wbList.innerHTML = "";
    ids.forEach(function (id) {
      var q = null;
      for (var i = 0; i < QUESTIONS.length; i++) if (QUESTIONS[i].id === id) { q = QUESTIONS[i]; break; }
      if (!q) return;
      var d = document.createElement("div");
      d.className = "wb-item";
      var line1 = '<span class="wb-word">' + q.answerWord + "</span> <span class='wb-meta'>[" + q.type + " " + TYPE_LABEL[q.type] + " · Unit " + q.u + " · 错 " + state.wrongSet[id] + " 次]</span>";
      var line2 = "";
      if (q.type === "A") line2 = '<div class="wb-sent">' + q.stem.replace(/_{2,}/g, "____") + "</div>";
      else if (q.type === "C") line2 = '<div class="wb-sent">提示：' + q.stemCn + "</div>";
      else line2 = '<div class="wb-sent">释义：' + q.cn + "</div>";
      d.innerHTML = line1 + line2;
      el.wbList.appendChild(d);
    });
  }

  function restart(fresh) {
    buildQueue();
    saveState();
    renderSeg(); renderChips(); renderStats(); renderWrongbook();
    renderQuestion();
    if (fresh !== false) window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ---------- 事件 ----------
  el.btnCollapse.onclick = function () {
    state.navCollapsed = !state.navCollapsed;
    saveState(); renderNavCollapsed();
    if (state.navCollapsed) window.scrollTo({ top: 0, behavior: "smooth" });
  };

  el.modeSeg.onclick = function (e) {
    var b = e.target.closest("button"); if (!b) return;
    state.mode = b.dataset.mode;
    restart(true);
  };
  el.typeSeg.onclick = function (e) {
    var b = e.target.closest("button"); if (!b) return;
    state.type = b.dataset.type;
    restart(true);
  };
  el.btnAllUnits.onclick = function () {
    state.units = UNITS.map(function (u) { return u.id; });
    saveState(); renderChips(); restart(true);
  };

  el.btnNext.onclick = next;
  el.btnAgain.onclick = function () { restart(true); };
  el.btnDoneAgain.onclick = function () { restart(true); };

  function redoWrong() {
    if (!Object.keys(state.wrongSet).length) { alert("错题本是空的，先去做题吧！"); return; }
    state.mode = "wrong";
    restart(true);
  }
  el.btnRedoWrong.onclick = redoWrong;
  el.btnDoneWrong.onclick = redoWrong;
  el.btnWbRedo.onclick = redoWrong;

  el.btnWbClear.onclick = function () {
    if (!confirm("确定清空错题本吗？")) return;
    state.wrongSet = {};
    saveState(); renderWrongbook(); renderStats(); renderChips();
  };

  el.btnReset.onclick = function () {
    if (!confirm("确定清空全部进度与错题本吗？此操作不可恢复。")) return;
    state.wrongSet = {};
    state.answered = 0; state.correct = 0;
    try { localStorage.removeItem(LS_KEY); } catch (e) {}
    restart(true);
    el.savedHint.textContent = "已清空";
  };

  // 键盘快捷键：1-4 / A-D 选择，Enter/→ 下一题
  document.addEventListener("keydown", function (e) {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    var k = e.key.toLowerCase();
    var map = { "1": 0, "2": 1, "3": 2, "4": 3, "a": 0, "b": 1, "c": 2, "d": 3 };
    if (state.current && !state.locked && map[k] !== undefined) {
      var opts = el.options.children;
      if (opts[map[k]]) opts[map[k]].click();
    } else if ((e.key === "Enter" || e.key === "ArrowRight") && state.locked) {
      next();
    }
  });

  // ---------- 启动 ----------
  loadState();
  renderNavCollapsed();
  renderSeg();
  renderChips();
  if (!state.queue.length) buildQueue();
  renderWrongbook();
  renderQuestion();
  renderStats();
})();