/* 概率茶铺 · 游戏主逻辑 */
(function (global) {
  'use strict';
  const P = global.Prob, C = global.Charts;
  const $ = id => document.getElementById(id);
  const SAVE_KEY = 'probteahouse.save.v1';
  const BASE_MS = 75000; // 1 倍速下一个营业日约 75 秒（放慢节奏，便于看清每位顾客的动画）
  const state = {
    day: 1, cash: P.START_CASH, history: [], runSeed: 20261219,
    current: null, anim: null
  };
  let toastTimer = null;

  function toast(msg) {
    const el = $('toast'); el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }
  function money(n) { return '¥' + Math.round(n).toLocaleString('zh-CN'); }
  function pct(x, d) { return (x * 100).toFixed(d == null ? 2 : d) + '%'; }

  /* ---------- 存档 ---------- */
  function load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        state.day = Math.max(1, Math.min(7, s.day || 1));
        state.cash = isFinite(s.cash) ? s.cash : P.START_CASH;
        state.history = Array.isArray(s.history) ? s.history : [];
        state.runSeed = s.runSeed || 20261219;
      }
    } catch (e) { /* 存储不可用时仍可完整游玩一局 */ }
  }
  function save() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ day: state.day, cash: state.cash, history: state.history, runSeed: state.runSeed }));
    } catch (e) { /* 忽略存储失败 */ }
  }

  /* ---------- 导航 ---------- */
  function show(page) {
    document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + page));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.nav === page));
    if (page === 'home') renderHome();
    if (page === 'decision') { if (!state.current || state.current.day !== state.day) startDay(); renderDecision(); }
    if (page === 'class') global.Lab.fillClass();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------- 首页 ---------- */
  function renderHome() {
    $('walletAmount').textContent = money(state.cash);
    $('homeDay').textContent = '第 ' + state.day + ' 天 / 共 7 天';
    const profits = state.history.map(h => h.profit);
    $('homeProfit').textContent = money(profits.reduce((a, b) => a + b, 0));
    $('homeBest').textContent = money(profits.length ? Math.max(...profits) : 0);
    $('homeRisk').textContent = state.history.length
      ? pct(state.history.filter(h => h.shortage).length / state.history.length, 0) : '—';
    $('btnStart').textContent = state.day > 1 ? `继续第 ${state.day} 天 →` : '开始七天挑战 →';
    if (!state.history.length) {
      $('historyList').innerHTML = '<p class="muted">还没有经营记录，开始第一天吧。</p>';
    } else {
      $('historyList').innerHTML = '<table><thead><tr><th>天数</th><th>客流模型</th><th>备货</th><th>实际需求</th><th>未满足</th><th>利润</th><th>预测风险</th></tr></thead><tbody>' +
        state.history.slice().reverse().map(h =>
          `<tr><td>第 ${h.day} 天</td><td>${P.MODES[h.mode].short}</td><td>${h.stock} 杯</td><td>${h.demand} 杯</td><td>${h.unmet} 杯</td><td><b>${money(h.profit)}</b></td><td>${h.forecast}%</td></tr>`
        ).join('') + '</tbody></table>';
    }
  }

  /* ---------- 备货决策 ---------- */
  function startDay() {
    const cfg = P.DAYS[state.day - 1];
    const mode = state.day === 6 ? 'single' : cfg.mode;
    const lambda = state.day === 6 ? 10 : cfg.lambda;
    const orders = P.generateArrivals(state.runSeed + state.day * 123457, lambda, cfg.hours, mode);
    state.current = { day: state.day, cfg, mode, lambda, orders, stock: null, forecast: null };
  }

  function renderDecision() {
    const cur = state.current, cfg = cur.cfg;
    $('dayLabel').textContent = `DAY ${cur.day} / 7`;
    $('dayTitle').textContent = cfg.title;
    $('dayHint').textContent = cfg.hint;
    $('dayBadge').textContent = ['🍵', '🔁', '📈', '👯', '🎲', '🎯', '🧪'][cur.day - 1];
    $('paramRow').innerHTML = [
      ['营业时间', '10:00 – 20:00（10 小时）'],
      ['到达率 λ', cur.lambda + ' 批 / 小时'],
      ['每批购买量', P.MODES[cur.mode].short],
      ['理论日均需求', (cur.lambda * 10 * P.MODES[cur.mode].EK) + ' 杯']
    ].map(p => `<div class="param"><small>${p[0]}</small><strong>${p[1]}</strong></div>`).join('');
    const switchBox = $('modeSwitch');
    switchBox.hidden = cur.day !== 6;
    if (cur.day === 6) {
      document.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === cur.mode));
      $('challengeText').textContent = '切换两种模式，分别试算备货量，找出缺货概率不超过 5% 的最小备货量（理论答案：单人 117 杯、双人 124 杯）。';
    } else if (cur.day === 7) {
      $('challengeText').textContent = '选定模型和备货量，结算页会用同一模型重复模拟 10,000 天，检验长期平均利润与缺货率。';
    } else {
      $('challengeText').textContent = cfg.hint;
    }
    const maxStock = Math.min(250, Math.floor(state.cash / P.COST));
    const slider = $('stockSlider');
    slider.max = Math.max(1, maxStock);
    const preferred = cur.day === 1 ? 100 : Math.min(maxStock, Math.round(cur.lambda * 10 * P.MODES[cur.mode].EK));
    slider.value = Math.min(maxStock, preferred);
    updateDecisionPreview();
  }

  function updateDecisionPreview() {
    const cur = state.current;
    if (!cur) return;
    const Cstock = parseInt($('stockSlider').value, 10);
    const cost = P.COST * Cstock;
    const lambda = cur.lambda, mode = cur.mode;
    const mean = lambda * 10 * P.MODES[mode].EK;
    const variance = lambda * 10 * P.MODES[mode].EK2;
    const tail = P.theoreticalTail(Cstock, lambda, 10, mode);
    const riskC = P.minStockForRisk(lambda, 10, mode, 0.05);
    $('stockOut').textContent = Cstock + ' 杯';
    $('costPreview').textContent = money(cost);
    $('balancePreview').textContent = money(state.cash - cost);
    $('profitPreview').textContent = money(P.profit(Cstock, Cstock));
    $('theoryPreview').innerHTML = `<b>理论预览：</b> E(D) = ${num(mean, 0)} 杯，Var(D) = ${num(variance, 0)} 杯²。当前备货 ${Cstock} 杯的理论缺货概率 P(D &gt; C) = <b>${pct(tail)}</b>。把缺货率压到 5% 以下，理论最少需要 <b>${riskC == null ? '超过 250' : riskC + ' 杯'}</b>。`;
    $('btnOpenShop').disabled = cost > state.cash;
    if (cost > state.cash) $('btnOpenShop').textContent = '资金不足，请减少备货量';
    else $('btnOpenShop').textContent = '确认备货，开门营业 →';
  }
  function num(x, d) { return Number(x).toFixed(d == null ? 2 : d); }

  /* ---------- 营业动画 ---------- */
  function openShop() {
    const cur = state.current;
    const stock = parseInt($('stockSlider').value, 10);
    const forecast = parseFloat($('forecastInput').value);
    if (!isFinite(forecast) || forecast < 0 || forecast > 100) { toast('请填写 0–100 之间的缺货概率预测'); return; }
    if (P.COST * stock > state.cash) { toast('资金不足'); return; }
    cur.stock = stock; cur.forecast = forecast;
    state.cash -= P.COST * stock;
    save();
    show('business');
    startAnimation();
  }

  function startAnimation() {
    const cur = state.current;
    state.anim = {
      elapsed: 0, last: 0, speed: 1, paused: false, idx: 0,
      sold: 0, stock: cur.stock, revenue: 0, unmet: 0, demand: 0, batches: 0, lost: 0,
      history: [[0, 0, cur.stock, 0]], recent: [], customers: [], raf: 0
    };
    document.querySelectorAll('.speed-btn').forEach(b => b.classList.toggle('active', b.dataset.speed === '1'));
    $('btnPause').textContent = '⏸ 暂停';
    updateLive();
    drawScene(0);
    drawLiveCharts();
    const a = state.anim;
    a.raf = requestAnimationFrame(function step(ts) {
      if (!state.anim || state.anim !== a) return;
      if (!a.last) a.last = ts;
      const dt = Math.min(100, ts - a.last);
      a.last = ts;
      if (!a.paused) {
        a.elapsed += dt * a.speed;
        const minute = Math.min(600, a.elapsed / BASE_MS * 600);
        processUntil(minute);
        drawScene(minute);
        if (Math.floor(minute / 5) !== Math.floor((minute - dt * a.speed / BASE_MS * 600) / 5)) drawLiveCharts();
        updateLive();
        if (minute >= 600) { finishDay(); return; }
      }
      a.raf = requestAnimationFrame(step);
    });
  }

  // 每位顾客是一段有时长的动画：入场 → 走向柜台 → 气泡 → 制作/售罄 → 结果 → 离开
  // 全部由营业分钟驱动，暂停/倍速自然生效；动画结束后才真正结算该顾客
  // 阶段时长单位为营业分钟；1 倍速下 1 营业分钟 = 125ms，生命周期约 20 分钟 ≈ 2.5 秒
  const WALK_IN = 4, WAIT = 5, MAKE = 5, RESULT = 3, WALK_OUT = 3;
  const CUSTOMER_LIFE = WALK_IN + WAIT + MAKE + RESULT + WALK_OUT; // 约 20 营业分钟

  function processUntil(minute) {
    const a = state.anim, arr = state.current.orders.arrivals;
    while (a.idx < arr.length && arr[a.idx].minute <= minute) {
      const order = arr[a.idx++];
      const need = order.k;
      // 关键：即使库存耗尽也继续生成顾客，并按"到达那一刻"的库存记录结果，
      // 用于统计当天真实需求 D 与缺货程度；动画只是回放这个过程。
      const sold = Math.min(need, a.stock);
      a.stock -= sold;
      a.demand += need;
      a.batches++;
      const customer = {
        id: a.batches,
        start: order.minute,   // 入场时刻（营业分钟）
        need, sold,
        unmet: need - sold,
        color: ['#7FB069', '#E5A93B', '#6FA8C7', '#D97757', '#B08BB0'][(a.batches - 1) % 5],
        settled: false
      };
      a.customers.push(customer);
      if (a.recent.length >= 6) a.recent.shift();
      a.recent.push(customer);
    }
    // 动画走到"结果"阶段时结算收益/流失，保证金币动画和结算同步
    for (const c of a.customers) {
      if (c.settled) continue;
      const age = minute - c.start;
      if (age >= WALK_IN + WAIT + MAKE) {
        c.settled = true;
        a.sold += c.sold;
        a.revenue += c.sold * P.PRICE;
        a.unmet += c.unmet;
        if (c.sold === 0) a.lost++;   // 完全没买到 → 流失顾客 +1
      }
    }
    // 只保留仍在动画中的顾客，避免数组无限增长
    a.customers = a.customers.filter(c => minute - c.start < CUSTOMER_LIFE + 0.2);
    // 阶梯图按结算后的累计值记录
    const last = a.history[a.history.length - 1];
    if (!last || minute - last[0] >= 3) {
      a.history.push([minute, a.batches, a.stock, a.revenue]);
    }
  }

  function updateLive() {
    const a = state.anim; if (!a) return;
    const minute = Math.min(600, a.elapsed / BASE_MS * 600);
    const h = 10 + Math.floor(minute / 60), m = Math.floor(minute % 60);
    $('clock').textContent = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    $('liveStock').textContent = a.stock + ' 杯';
    $('liveSold').textContent = a.sold + ' 杯';
    $('liveRevenue').textContent = money(a.revenue);
    $('liveBatches').textContent = a.batches + ' 批';
    $('liveUnmet').textContent = a.unmet + ' 杯';
    $('liveLost').textContent = a.lost + ' 位';
    $('liveDemand').textContent = a.demand + ' 杯';
    $('stockBar').style.width = (a.stock / Math.max(1, state.current.stock) * 100) + '%';
    if (a.recent.length) {
      const r = a.recent[a.recent.length - 1];
      const age = minute - r.start;
      let stage;
      if (age < WALK_IN) stage = '正从校园道路走向茶铺…';
      else if (age < WALK_IN + WAIT) stage = `想要 ${r.need} 杯，正在点单。`;
      else if (age < WALK_IN + WAIT + MAKE) stage = r.sold > 0 ? '店员正在制作奶茶…' : '查看库存中…';
      else if (r.sold === 0) stage = `售罄！这位顾客没买到，失望离开（流失 +1）。`;
      else if (r.unmet > 0) stage = `交付 ${r.sold} 杯，还差 ${r.unmet} 杯未满足。`;
      else stage = `完成 ${r.sold} 杯，金币入账 ¥${r.sold * P.PRICE}。`;
      $('liveNote').textContent = `第 ${r.id} 批顾客：${stage}`;
    }
  }

  function drawLiveCharts() {
    const a = state.anim; if (!a) return;
    const pts = a.history;
    C.line($('chartArrivals'), { series: [{ points: pts.map(p => [p[0], p[1]]), step: true, color: '#7FB069' }], xmax: 600, title: '累计到达批次', fmtX: v => Math.round(v / 60) + 'h' });
    C.line($('chartStock'), { series: [{ points: pts.map(p => [p[0], p[2]]), step: true, color: '#8B5E3C' }], xmax: 600, title: '剩余库存（杯）', fmtX: v => Math.round(v / 60) + 'h' });
    C.line($('chartRevenue'), { series: [{ points: pts.map(p => [p[0], p[3]]), step: true, color: '#E5A93B' }], xmax: 600, title: '营业额（元）', fmtX: v => Math.round(v / 60) + 'h' });
  }

  /* 卡通场景绘制 */
  function roundRect(ctx, x, y, w, h, r, fill) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  }
  function drawPerson(ctx, x, y, color, scale, mood) {
    ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
    // 腿（走路时摆动）
    const walk = mood === 'walk' ? Math.sin(Date.now() / 70) * 5 : 0;
    ctx.strokeStyle = '#5E4632'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-5, 20); ctx.lineTo(-6 + walk, 38); ctx.moveTo(5, 20); ctx.lineTo(6 - walk, 38); ctx.stroke();
    // 头发与头
    ctx.fillStyle = '#4A382C'; ctx.beginPath(); ctx.arc(0, -38, 13, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#F6D2B4'; ctx.beginPath(); ctx.arc(0, -28, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#4A382C';
    if (mood === 'sad') {
      // 失望：八字眉 + 下垂眼 + 撇嘴
      ctx.fillRect(-7, -32, 4, 1.5); ctx.fillRect(3, -32, 4, 1.5);
      ctx.fillRect(-5, -29, 2, 2); ctx.fillRect(3, -29, 2, 2);
      ctx.beginPath(); ctx.arc(0, -22, 4, Math.PI * 1.15, Math.PI * 1.85); ctx.strokeStyle = '#4A382C'; ctx.lineWidth = 1.5; ctx.stroke();
    } else {
      ctx.fillRect(-5, -30, 2, 2); ctx.fillRect(3, -30, 2, 2);
      if (mood === 'happy') { ctx.beginPath(); ctx.arc(0, -25, 4, 0.15 * Math.PI, 0.85 * Math.PI); ctx.strokeStyle = '#4A382C'; ctx.lineWidth = 1.5; ctx.stroke(); }
    }
    // 身体
    ctx.fillStyle = color; roundRect(ctx, -13, -14, 26, 36, 8, color);
    ctx.strokeStyle = '#F6D2B4'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(-11, -6); ctx.lineTo(-18, 8 + walk); ctx.moveTo(11, -6); ctx.lineTo(18, 8 - walk); ctx.stroke();
    ctx.restore();
  }

  // 气泡：文字 + 小尾巴
  function drawBubble(ctx, x, y, text, color, w) {
    w = w || (ctx.measureText(text).width + 30);
    ctx.font = 'bold 13px "PingFang SC",sans-serif';
    roundRect(ctx, x - w / 2, y - 16, w, 30, 13, '#FFFDF8');
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 6, y + 14); ctx.lineTo(x, y + 22); ctx.lineTo(x + 6, y + 14); ctx.fillStyle = '#FFFDF8'; ctx.fill();
    ctx.strokeStyle = color; ctx.beginPath(); ctx.moveTo(x - 6, y + 14); ctx.lineTo(x, y + 22); ctx.lineTo(x + 6, y + 14); ctx.stroke();
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y);
  }

  // 金币飘字
  function drawCoinPop(ctx, x, y, text, progress) {
    ctx.save(); ctx.globalAlpha = Math.max(0, 1 - progress);
    ctx.fillStyle = '#E5A93B'; ctx.beginPath(); ctx.arc(x, y - progress * 46, 15, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#B8862A'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#FFF8EC'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('¥', x, y - progress * 46);
    ctx.fillStyle = '#5C8A4A'; ctx.font = 'bold 15px "PingFang SC",sans-serif';
    ctx.fillText(text, x + 34, y - progress * 46);
    ctx.restore();
  }
  function drawScene(minute) {
    const cv = $('shopCanvas'), ctx = cv.getContext('2d'), w = cv.width, h = cv.height;
    const a = state.anim; if (!a) return;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#FFF9ED'); g.addColorStop(1, '#F4E6CE');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(127,176,105,.13)';
    for (let x = 20; x < w; x += 56) for (let y = 18; y < 170; y += 46) { ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill(); }
    // 招牌
    roundRect(ctx, 310, 18, 280, 50, 16, '#8B5E3C');
    ctx.fillStyle = '#FFF3DC'; ctx.font = 'bold 27px "PingFang SC",sans-serif'; ctx.textAlign = 'center'; ctx.fillText('概率茶铺', 450, 52);
    // 遮阳棚
    for (let i = 0; i < 9; i++) { ctx.fillStyle = i % 2 ? '#DCEBD2' : '#A9CF92'; ctx.fillRect(80 + i * 82, 76, 82, 30); }
    // 背景窗
    roundRect(ctx, 105, 114, 250, 140, 14, '#E4F0DB');
    ctx.strokeStyle = '#B9D3A8'; ctx.lineWidth = 3; ctx.strokeRect(105, 114, 250, 140);
    // 货架杯子
    const ratio = a.stock / Math.max(1, state.current.stock);
    for (let i = 0; i < 12; i++) {
      const on = i < Math.ceil(ratio * 12);
      ctx.globalAlpha = on ? 1 : .18;
      ctx.fillStyle = i % 3 === 0 ? '#E5A93B' : i % 3 === 1 ? '#7FB069' : '#D97757';
      roundRect(ctx, 126 + (i % 6) * 37, 145 + Math.floor(i / 6) * 52, 22, 28, 5, ctx.fillStyle);
      ctx.fillStyle = '#FFF8EC'; ctx.fillRect(129 + (i % 6) * 37, 141 + Math.floor(i / 6) * 52, 16, 5);
      ctx.globalAlpha = 1;
    }
    // 柜台
    roundRect(ctx, 60, 300, 780, 54, 14, '#8B5E3C');
    roundRect(ctx, 60, 340, 780, 20, 8, '#6B462C');
    ctx.fillStyle = '#FFF3DC'; ctx.font = 'bold 16px "PingFang SC",sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('今日备货 ' + state.current.stock + ' 杯', 80, 332);
    ctx.textAlign = 'right'; ctx.fillText('已售 ' + a.sold + ' 杯  ·  未满足 ' + a.unmet + ' 杯', 820, 332);
    // 绿植
    ctx.font = '42px serif'; ctx.textAlign = 'center'; ctx.fillText('🌿', 28, 300); ctx.fillText('🪴', 850, 300);

    // 店员：柜台后有顾客处于"制作"阶段时摇杯
    const making = a.customers.find(c => { const age = minute - c.start; return c.sold > 0 && age >= WALK_IN + WAIT && age < WALK_IN + WAIT + MAKE; });
    const clerkX = 450, clerkY = 292;
    ctx.save();
    ctx.fillStyle = '#F2E2CC'; ctx.beginPath(); ctx.arc(clerkX, clerkY - 40, 13, 0, Math.PI * 2); ctx.fill(); // 帽子
    ctx.fillStyle = '#F6D2B4'; ctx.beginPath(); ctx.arc(clerkX, clerkY - 26, 11, 0, Math.PI * 2); ctx.fill(); // 脸
    ctx.fillStyle = '#4A382C'; ctx.fillRect(clerkX - 5, clerkY - 28, 2, 2); ctx.fillRect(clerkX + 3, clerkY - 28, 2, 2);
    ctx.fillStyle = '#7FB069'; roundRect(ctx, clerkX - 12, clerkY - 14, 24, 30, 7, '#7FB069'); // 围裙
    if (making) {
      const shake = Math.sin(Date.now() / 60) * 6;
      ctx.strokeStyle = '#F6D2B4'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(clerkX - 10, clerkY - 6); ctx.lineTo(clerkX - 16 + shake, clerkY - 20);
      ctx.moveTo(clerkX + 10, clerkY - 6); ctx.lineTo(clerkX + 16 + shake, clerkY - 20); ctx.stroke();
      ctx.fillStyle = '#F3E2CE'; roundRect(ctx, clerkX - 8 + shake, clerkY - 28, 16, 16, 4, '#F3E2CE'); // 杯子
      ctx.font = 'bold 11px "PingFang SC",sans-serif'; ctx.fillStyle = '#8B5E3C'; ctx.textAlign = 'center';
      ctx.fillText('制作中…', clerkX, clerkY + 28);
    }
    ctx.restore();

    // 顾客动画：按阶段从校园道路走向柜台 → 点单气泡 → 结果 → 离开
    const roadY = 300;
    a.customers.forEach((c) => {
      const age = minute - c.start;
      if (age < 0 || age > CUSTOMER_LIFE) return;
      // 排队错位：每位顾客站在不同 x，避免重叠
      const slot = (c.id - 1) % 5;
      const counterX = 200 + slot * 120;
      let x, mood = 'normal', bubble = null, coin = null, soldOut = null, sad = null;
      const t1 = WALK_IN, t2 = t1 + WAIT, t3 = t2 + MAKE, t4 = t3 + RESULT;
      if (age < t1) {
        // 1. 从校园道路走向奶茶店
        const p = age / t1;
        x = 880 - p * (880 - counterX);
        mood = 'walk';
        bubble = '走向茶铺…';
      } else if (age < t2) {
        // 2. 头顶出现需求气泡
        x = counterX;
        bubble = '要 ' + c.need + ' 杯 🧋';
      } else if (age < t3) {
        // 3. 店员制作 / 查库存
        x = counterX;
        bubble = c.sold > 0 ? '制作中…' : '查库存…';
      } else if (age < t4) {
        // 4/5. 获得奶茶 + 金币动画；缺货则售罄 + 失望
        x = counterX;
        if (c.sold > 0) {
          mood = 'happy';
          bubble = c.unmet > 0 ? '得到 ' + c.sold + ' 杯' : '谢谢！';
          coin = { text: '+' + c.sold * P.PRICE, progress: (age - t3) / RESULT };
          if (c.unmet > 0) sad = '还差 ' + c.unmet + ' 杯';
        } else {
          mood = 'sad';
          soldOut = true;
          sad = '😞';
        }
      } else {
        // 6/离开. 顾客离开，流失顾客在此飘字提示
        const p = (age - t4) / WALK_OUT;
        x = counterX + p * (880 - counterX);
        if (c.sold === 0) { mood = 'sad'; sad = '流失 +1'; }
      }
      drawPerson(ctx, x, roadY, c.color, 1.05, mood);
      if (bubble) drawBubble(ctx, x, roadY - 92, bubble, c.sold === 0 && age >= t3 ? '#D97757' : '#5C8A4A');
      if (coin) drawCoinPop(ctx, x, roadY - 128, coin.text, coin.progress);
      if (soldOut) {
        roundRect(ctx, x - 32, roadY - 132, 64, 26, 8, '#D97757');
        ctx.fillStyle = '#FFF8EC'; ctx.font = 'bold 13px "PingFang SC",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('售罄!', x, roadY - 119);
      }
      if (sad && !coin) {
        ctx.font = 'bold 14px "PingFang SC",sans-serif'; ctx.fillStyle = '#D97757'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(sad, x, roadY - 60);
      }
    });
    // 时间进度
    ctx.fillStyle = 'rgba(139,94,60,.18)'; roundRect(ctx, 80, 375, 740, 16, 8, 'rgba(139,94,60,.18)');
    ctx.fillStyle = '#7FB069'; roundRect(ctx, 80, 375, Math.max(4, 740 * minute / 600), 16, 8, '#7FB069');
    ctx.fillStyle = '#8B5E3C'; ctx.font = '12px "PingFang SC",sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('10:00', 80, 408); ctx.fillText('15:00', 450, 408); ctx.fillText('20:00', 820, 408);
    if (a.paused) { ctx.fillStyle = 'rgba(62,51,41,.55)'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#FFF8EC'; ctx.font = 'bold 40px "PingFang SC",sans-serif'; ctx.fillText('⏸ 已暂停', w / 2, h / 2); }
  }

  /* ---------- 结算 ---------- */
  function finishDay() {
    if (!state.anim || state.current.stock == null) return;
    const a = state.anim, cur = state.current;
    cancelAnimationFrame(a.raf);
    const orders = cur.orders;
    processUntil(600);
    const result = P.settle(cur.stock, orders.D);
    // 跳至结算时，末尾顾客动画可能未完成；直接用订单数据精确计算流失人数，
    // 保证"即使库存耗尽也继续记录每位顾客"的统计不受动画播放进度影响。
    let remain = cur.stock, lost = 0;
    orders.arrivals.forEach(o => {
      const s = Math.min(o.k, remain);
      remain -= s;
      if (s === 0) lost++;
    });
    state.cash += result.revenue;
    const record = Object.assign({}, result, {
      day: cur.day, mode: cur.mode, lambda: cur.lambda,
      forecast: cur.forecast, seed: orders.seed,
      batches: orders.arrivals.length, lost: lost,
      theoretical: P.theoreticalTail(cur.stock, cur.lambda, 10, cur.mode)
    });
    state.history.push(record);
    state.anim = null;
    save();
    renderSettle(record);
    show('settle');
  }

  function renderSettle(r) {
    $('settleDayLabel').textContent = 'DAY ' + r.day + ' / 7 结算';
    $('settleTitle').textContent = '今日利润 ' + money(r.profit);
    $('settleStory').textContent = `实际到店需求 ${r.demand} 杯（${r.batches} 批订单），你准备了 ${r.stock} 杯。` +
      (r.shortage ? `缺货了：${r.unmet} 杯需求没有被满足。` : r.left ? `恰好全部售罄还有 ${r.left} 杯原料报废。` : '恰好售罄，一杯不多一杯不少。');
    $('settleMetrics').innerHTML = [
      ['销量', r.sold + ' 杯'], ['剩余报废', r.left + ' 杯'], ['未满足需求', r.unmet + ' 杯'],
      ['流失顾客', (r.lost || 0) + ' 位'], ['销售收入', money(r.revenue)], ['是否缺货', r.shortage ? '是 ⚠️' : '否 ✓']
    ].map((m, i) => `<div class="metric ${i === 2 && r.unmet > 0 ? 'hot' : ''}"><small>${m[0]}</small><strong>${m[1]}</strong></div>`).join('');

    const slider = $('trySlider');
    slider.value = Math.min(250, Math.max(0, r.stock));
    renderTry(r);

    $('forecastCompare').innerHTML =
      `<div class="row"><span>你的预测缺货概率</span><b>${r.forecast}%</b></div>` +
      `<div class="row"><span>该备货量的理论概率</span><b>${pct(r.theoretical)}</b></div>` +
      `<div class="row"><span>今天实际是否缺货</span><b>${r.shortage ? '是（单次结果）' : '否（单次结果）'}</b></div>` +
      `<div class="row"><span>本局订单种子</span><b>${r.seed}</b></div>`;

    const cur = state.current;
    const theoryRows = [
      ['当前模型', P.MODES[r.mode].name],
      ['理论缺货概率', pct(r.theoretical)],
      ['理论均值 / 方差', num(r.lambda * 10 * P.MODES[r.mode].EK, 0) + ' 杯 / ' + num(r.lambda * 10 * P.MODES[r.mode].EK2, 0) + ' 杯²'],
      ['5% 风险理论备货', (P.minStockForRisk(r.lambda, 10, r.mode, 0.05) || '>250') + ' 杯']
    ];
    if (r.day === 6 || r.day === 4) {
      const other = r.mode === 'single' ? 'pair' : 'single';
      const lam = r.mode === 'single' ? 5 : 10;
      theoryRows.push(['另一模型 ' + P.MODES[other].name, '备 ' + r.stock + ' 杯时缺货率 ' + pct(P.theoreticalTail(r.stock, lam, 10, other))]);
    }
    if (r.day === 7) {
      const rng = P.createRng(r.seed + 99991);
      let sum = 0, miss = 0, waste = 0;
      const N = 10000;
      for (let i = 0; i < N; i++) {
        const D = P.simulateDemand(rng, r.lambda, 10, r.mode);
        sum += P.profit(r.stock, D);
        if (D > r.stock) miss++;
        waste += Math.max(r.stock - D, 0);
      }
      theoryRows.push(['10,000 天平均利润', money(sum / N)]);
      theoryRows.push(['10,000 天缺货率', pct(miss / N)]);
      theoryRows.push(['10,000 天平均浪费', num(waste / N, 1) + ' 杯']);
    }
    $('settleTheory').innerHTML = theoryRows.map(t => `<div class="row"><span>${t[0]}</span><b>${t[1]}</b></div>`).join('');
    $('btnNextDay').textContent = r.day >= 7 ? '完成挑战，返回首页 →' : '继续第 ' + (r.day + 1) + ' 天 →';
  }

  function renderTry(r) {
    const s = parseInt($('trySlider').value, 10);
    const t = P.settle(s, r.demand);
    $('tryOut').textContent = s + ' 杯';
    $('tryResult').innerHTML = [
      ['利润', money(t.profit)], ['销量', t.sold + ' 杯'], ['报废', t.left + ' 杯'], ['未满足', t.unmet + ' 杯']
    ].map(x => `<div><small>${x[0]}</small><strong>${x[1]}</strong></div>`).join('');
    const pts = [];
    for (let c = 0; c <= 250; c++) pts.push([c, P.profit(c, r.demand)]);
    C.line($('chartProfit'), {
      series: [
        { points: pts, color: '#7FB069', width: 2.5 },
        { points: [[s, t.profit]], color: '#D97757', dots: true, width: 1 }
      ],
      xmax: 250, title: `同一批订单 D=${r.demand} 时的利润曲线`,
      fmtY: v => '¥' + Math.round(v)
    });
    $('optimalHint').textContent = `对这一批订单，利润最高的备货量正好是实际需求 ${r.demand} 杯（利润 ${money(P.profit(r.demand, r.demand))}）。但开店时你并不知道 D——这正是风险决策的难点。`;
  }

  /* ---------- 事件绑定 ---------- */
  function bind() {
    document.querySelectorAll('[data-nav]').forEach(el => el.addEventListener('click', () => show(el.dataset.nav)));
    document.querySelectorAll('.brand').forEach(el => el.addEventListener('keydown', e => { if (e.key === 'Enter') show('home'); }));
    $('stockSlider').addEventListener('input', updateDecisionPreview);
    document.querySelectorAll('.quick-picks button').forEach(b => b.addEventListener('click', () => {
      $('stockSlider').value = Math.min(parseInt($('stockSlider').max, 10), parseInt(b.dataset.stock, 10));
      updateDecisionPreview();
    }));
    document.querySelectorAll('.mode-btn').forEach(b => b.addEventListener('click', () => {
      const mode = b.dataset.mode;
      if (state.current.mode === mode) return;
      state.current.mode = mode;
      state.current.lambda = mode === 'single' ? 10 : 5;
      state.current.orders = P.generateArrivals(state.runSeed + state.day * 123457 + (mode === 'single' ? 0 : 5555), state.current.lambda, 10, mode);
      renderDecision();
      toast('已切换到' + P.MODES[mode].name + '，客流已重新生成');
    }));
    $('btnOpenShop').addEventListener('click', openShop);
    $('btnPause').addEventListener('click', () => {
      if (!state.anim) return;
      state.anim.paused = !state.anim.paused;
      $('btnPause').textContent = state.anim.paused ? '▶ 继续' : '⏸ 暂停';
      drawScene(Math.min(600, state.anim.elapsed / BASE_MS * 600));
    });
    document.querySelectorAll('.speed-btn').forEach(b => b.addEventListener('click', () => {
      if (!state.anim) return;
      state.anim.speed = parseInt(b.dataset.speed, 10);
      document.querySelectorAll('.speed-btn').forEach(x => x.classList.toggle('active', x === b));
    }));
    $('btnSkip').addEventListener('click', () => { if (state.anim) { state.anim.elapsed = BASE_MS; processUntil(600); finishDay(); } });
    $('trySlider').addEventListener('input', () => renderTry(state.history[state.history.length - 1]));
    $('btnNextDay').addEventListener('click', () => {
      const last = state.history[state.history.length - 1];
      if (last.day >= 7) { state.day = 7; save(); show('home'); toast('七天挑战完成！可以进入概率实验室做更多实验。'); return; }
      state.day = last.day + 1;
      state.current = null;
      save();
      show('decision');
    });
    $('btnReset').addEventListener('click', () => {
      if (!confirm('确定重置存档吗？所有经营记录和资金将清零。')) return;
      localStorage.removeItem(SAVE_KEY);
      state.day = 1; state.cash = P.START_CASH; state.history = []; state.current = null;
      renderHome(); toast('存档已重置');
    });
  }

  function init() {
    load(); bind(); global.Lab.init(); renderHome();
    if (!state.current || state.current.day !== state.day) startDay();
    renderDecision();
    // 支持通过 ?page=lab / class 等参数直达页面，方便分享具体章节
    const target = new URLSearchParams(location.search).get('page');
    if (target && ['home', 'decision', 'lab', 'class'].indexOf(target) >= 0) show(target);
  }

  global.App = { init, show, toast, state };
  document.addEventListener('DOMContentLoaded', init);
})(window);
