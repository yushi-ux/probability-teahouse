/* 概率茶铺 · 概率实验室 + 概率小课堂数据 */
(function (global) {
  'use strict';
  const P = global.Prob, C = global.Charts;
  const $ = id => document.getElementById(id);
  let exp3Cache = null, exp4Cache = null;

  function seed() {
    const v = parseInt($('seedInput').value, 10);
    return isFinite(v) ? v : 20261219;
  }
  function pct(x, d) { return (x * 100).toFixed(d == null ? 2 : d) + '%'; }
  function num(x, d) { return Number(x).toFixed(d == null ? 2 : d); }
  function rowsHtml(rows) {
    return rows.map(r => `<div class="row"><span>${r[0]}</span><b>${r[1]}</b></div>`).join('');
  }
  function tableHtml(head, rows) {
    return '<table><thead><tr>' + head.map(h => `<th>${h}</th>`).join('') + '</tr></thead><tbody>' +
      rows.map(r => '<tr>' + r.map(v => `<td>${v}</td>`).join('') + '</tr>').join('') + '</tbody></table>';
  }
  function download(name, content) {
    const blob = new Blob(['\ufeff' + content], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------- 实验一：到达路径与指数间隔 ---------- */
  function runExp1() {
    const lambda = parseFloat($('exp1Lambda').value), hours = parseFloat($('exp1Hours').value);
    const base = seed();
    const series = [];
    for (let s = 0; s < 5; s++) {
      const res = P.generateArrivals(base + s * 7919, lambda, hours, 'single');
      let cnt = 0;
      const pts = [[0, 0]];
      res.arrivals.forEach(a => { cnt++; pts.push([a.minute, cnt]); });
      pts.push([hours * 60, cnt]);
      series.push({ name: s === 0 ? '模拟到达路径' : null, points: pts, step: true, color: C.COLORS[s % C.COLORS.length], width: s === 0 ? 2.4 : 1.2 });
    }
    series.push({ name: '理论均值 λt', points: [[0, 0], [hours * 60, lambda * hours]], dashed: true, color: '#8B5E3C', width: 2.4 });
    C.line($('exp1Path'), { series, xmin: 0, xmax: hours * 60, title: '累计到达批次（5 条随机路径）', fmtX: v => Math.round(v / 60) + 'h' });

    // 指数间隔：频率密度直方图 vs 理论密度（每分钟）
    const arrivals = P.generateArrivals(base, lambda, hours, 'single').arrivals;
    const gaps = [];
    let prev = 0;
    arrivals.forEach(a => { gaps.push(a.minute - prev); prev = a.minute; });
    const binW = 2, maxT = Math.min(30, Math.max(12, 6 * 60 / lambda));
    const bins = [];
    for (let t = 0; t < maxT; t += binW) {
      const count = gaps.filter(g => g >= t && g < t + binW).length;
      bins.push({ x0: t, x1: t + binW, h: count / (gaps.length * binW) });
    }
    const curve = [];
    for (let t = 0; t <= maxT; t += 0.25) curve.push([t, P.expDensity(t / 60, lambda) / 60]);
    C.hist($('exp1Interval'), {
      bars: bins, barName: '经验间隔频率密度', xmin: 0, xmax: maxT, fmtY: v => v.toFixed(2),
      curves: [{ points: curve, name: '理论指数密度', color: '#D97757' }],
      title: '相邻到达间隔（分钟）'
    });
    const meanGap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    $('exp1Stats').innerHTML = rowsHtml([
      ['到达率 λ', lambda + ' 批/小时　（平均间隔 ' + num(60 / lambda, 2) + ' 分钟）'],
      ['该路径实际到达批次', arrivals.length + ' 批　（理论期望 ' + num(lambda * hours, 1) + ' 批）'],
      ['经验平均间隔', num(meanGap, 2) + ' 分钟　（理论 1/λ = ' + num(60 / lambda, 2) + ' 分钟）'],
      ['理论分布', '窗口到达数 M ~ Poisson(' + num(lambda * hours, 1) + ')，间隔 T ~ Exp(' + lambda + '/小时)']
    ]);
  }

  /* ---------- 实验二：窗口长度 ---------- */
  function runExp2() {
    const mode = $('exp2Mode').value, cap = parseInt($('exp2Cap').value, 10);
    const lambda = P.MODES[mode].lambdaFor100;
    const windows = [0.5, 1, 2, 5, 10];
    const rng = P.createRng(seed() + 31);
    const N = 2000;
    const rows = [];
    const barFixed = [], barAdapt = [];
    windows.forEach((w, i) => {
      const mu = lambda * w;
      const theoryMean = mu * P.MODES[mode].EK;
      const theoryVar = mu * P.MODES[mode].EK2;
      let sum = 0, sum2 = 0, overFixed = 0, overAdapt = 0;
      const adaptCap = Math.round(theoryMean);
      for (let n = 0; n < N; n++) {
        const D = P.simulateDemand(rng, lambda, w, mode);
        sum += D; sum2 += D * D;
        if (D > cap) overFixed++;
        if (D > adaptCap) overAdapt++;
      }
      const mean = sum / N, variance = sum2 / N - mean * mean;
      rows.push([w + ' 小时', num(theoryMean, 1), num(mean, 2), num(theoryVar, 1), num(variance, 1), pct(overFixed / N), adaptCap, pct(overAdapt / N)]);
      barFixed.push({ x0: i + 0.1, x1: i + 0.55, h: overFixed / N, color: 'rgba(139,94,60,.7)' });
      barAdapt.push({ x0: i + 0.6, x1: i + 1.05, h: overAdapt / N, color: 'rgba(127,176,105,.8)' });
    });
    $('exp2Table').innerHTML = '<div class="table-wrap">' + tableHtml(
      ['窗口', '理论均值', '经验均值', '理论方差', '经验方差', '固定容量' + cap + '超载率', '按均值容量', '调整后超载率'], rows) + '</div>';
    C.hist($('exp2Chart'), {
      bars: [...barFixed, ...barAdapt], xmin: 0, xmax: windows.length + 0.1, fmtY: v => Math.round(v * 100) + '%',
      curves: [], title: '超载率对照（棕：固定容量；绿：按均值调整容量）'
    });
  }

  /* ---------- 实验三：同均值批量对照 ---------- */
  function runExp3() {
    const days = parseInt($('exp3Days').value, 10), base = seed() + 101;
    const modes = ['single', 'pair', 'mixed'];
    const demands = {}, stats = [];
    const modelColors = { single: '#7FB069', pair: '#8B5E3C', mixed: '#E5A93B' };
    modes.forEach((mode, idx) => {
      const rng = P.createRng(base + idx * 104729);
      const lambda = P.MODES[mode].lambdaFor100;
      const arr = new Array(days);
      let sum = 0, sum2 = 0, over120 = 0;
      for (let d = 0; d < days; d++) {
        const D = P.simulateDemand(rng, lambda, 10, mode);
        arr[d] = D; sum += D; sum2 += D * D;
        if (D > 120) over120++;
      }
      demands[mode] = arr;
      const dist = P.demandDistribution(lambda, 10, mode);
      stats.push({
        mode,
        theoryMean: dist.mean, theoryVar: dist.variance,
        mean: sum / days, variance: sum2 / days - Math.pow(sum / days, 2),
        over120: over120 / days, theory120: P.theoreticalTail(120, lambda, 10, mode)
      });
    });
    exp3Cache = { demands, days, seed: base };

    // 频数直方图（经验） + 理论曲线
    const bw = 5, bins = [];
    for (let x = 40; x <= 170; x += bw) {
      bins.push({ x0: x, x1: x + bw, h: demands.single.filter(d => d >= x && d < x + bw).length / days, color: 'rgba(127,176,105,.45)' });
    }
    const theoryCurves = modes.map(mode => {
      const dist = P.demandDistribution(P.MODES[mode].lambdaFor100, 10, mode);
      const pts = [];
      for (let n = 40; n <= 170; n += 2) {
        let p = 0;
        for (let k = n; k < n + bw && k <= dist.maxN; k++) p += dist.probs[k];
        pts.push([n, p]);
      }
      return { points: pts, name: P.MODES[mode].name + '（理论）', color: modelColors[mode] };
    });
    C.hist($('exp3Hist'), { bars: bins, barName: '单人经验频数', curves: theoryCurves, xmin: 40, xmax: 175, fmtY: v => v.toFixed(3), title: '日需求频数分布（模拟 ' + days + ' 天）' });

    // 缺货概率经验曲线 + 理论曲线
    const curves = modes.map(mode => {
      const pts = [];
      for (let s = 0; s <= 250; s += 2) {
        let miss = 0;
        for (let d = 0; d < days; d++) if (demands[mode][d] > s) miss++;
        pts.push([s, miss / days]);
      }
      return { points: pts, name: P.MODES[mode].name + '（模拟）', color: modelColors[mode], width: 2 };
    });
    const theoryLines = modes.map(mode => {
      const pts = [];
      for (let s = 80; s <= 250; s += 2) pts.push([s, P.theoreticalTail(s, P.MODES[mode].lambdaFor100, 10, mode)]);
      return { points: pts, name: null, color: modelColors[mode], dashed: true, width: 1 };
    });
    C.line($('exp3Curve'), { series: [...curves, ...theoryLines], xmin: 80, xmax: 250, ymax: 1, title: '缺货概率曲线（实线：模拟；虚线：理论）', fmtY: v => Math.round(v * 100) + '%', legend: true });

    $('exp3Table').innerHTML = tableHtml(
      ['购买方式', '理论均值', '模拟均值', '理论方差', '模拟方差', '备 120 杯模拟缺货率', '理论缺货率'],
      stats.map(s => [P.MODES[s.mode].name, num(s.theoryMean), num(s.mean), num(s.theoryVar), num(s.variance), pct(s.over120), pct(s.theory120)]));
  }

  /* ---------- 实验四：库存决策 ---------- */
  function runExp4() {
    const mode = $('exp4Mode').value, days = parseInt($('exp4Days').value, 10);
    const lambda = P.MODES[mode].lambdaFor100;
    const rng = P.createRng(seed() + 777);
    const demands = new Array(days);
    for (let d = 0; d < days; d++) demands[d] = P.simulateDemand(rng, lambda, 10, mode);
    const points = [];
    for (let s = 0; s <= 250; s++) {
      let profit = 0, miss = 0;
      for (let d = 0; d < days; d++) {
        const D = demands[d];
        profit += P.profit(s, D);
        if (D > s) miss++;
      }
      points.push({ stock: s, profit: profit / days, shortage: miss / days });
    }
    let bestProfit = points[0];
    points.forEach(p => { if (p.profit > bestProfit.profit) bestProfit = p; });
    const bestRisk = points.find(p => p.shortage <= 0.05);
    const theoryBestRisk = P.minStockForRisk(lambda, 10, mode, 0.05);
    const cost = 5 * points[0].stock;
    exp4Cache = { mode, days, seed: seed() + 777, points };

    C.dual($('exp4Chart'), { points, bestProfit, bestRisk, title: mode + ' 模式：备货量 → 平均利润 / 缺货率' });
    $('exp4Stats').innerHTML = rowsHtml([
      ['模型', P.MODES[mode].name + '　λ = ' + lambda + ' 批/小时，日均需求 100 杯'],
      ['利润最大备货量', '<b>' + bestProfit.stock + ' 杯</b>　平均利润 ¥' + num(bestProfit.profit) + '　缺货率 ' + pct(bestProfit.shortage)],
      ['风险达标最小备货量', bestRisk ? '<b>' + bestRisk.stock + ' 杯</b>　缺货率 ' + pct(bestRisk.shortage) + '（理论值 ' + theoryBestRisk + ' 杯）' : '250 杯内未达标'],
      ['两个目标为何不同', '多备一杯增加 ¥5 成本，只有以至少 5% 的概率被卖出时才可能回本；利润与风险的权衡点自然不同。']
    ]);
  }

  /* ---------- 课堂表格 ---------- */
  function fillClass() {
    const rows = [100, 110, 120].map(stock => [
      stock + ' 杯',
      pct(P.theoreticalTail(stock, 10, 10, 'single')),
      pct(P.theoreticalTail(stock, 5, 10, 'pair')),
      pct(P.theoreticalTail(stock, 5, 10, 'mixed'))
    ]);
    $('classTailTable').innerHTML = '<div class="table-wrap">' + tableHtml(['备货量', '单人购买', '固定双人购买', '随机团购'], rows) + '</div>';
  }

  /* ---------- 导出 ---------- */
  function exp3Csv() {
    if (!exp3Cache) return global.App.toast('请先运行实验三');
    const { demands, days, seed: sd } = exp3Cache;
    const lines = ['seed,day,single,pair,mixed'];
    for (let d = 0; d < days; d++) lines.push([sd, d + 1, demands.single[d], demands.pair[d], demands.mixed[d]].join(','));
    download('probability-teahouse-exp3-seed' + sd + '.csv', lines.join('\n'));
    global.App.toast('实验三数据已导出（' + days + ' 天）');
  }
  function exp4Csv() {
    if (!exp4Cache) return global.App.toast('请先运行实验四');
    const { mode, seed: sd, points, days } = exp4Cache;
    const lines = ['seed,' + sd + ',model,' + mode + ',days,' + days, 'stock,avg_profit,shortage_rate'];
    points.forEach(p => lines.push([p.stock, p.profit.toFixed(2), p.shortage.toFixed(6)].join(',')));
    download('probability-teahouse-exp4-' + mode + '.csv', lines.join('\n'));
    global.App.toast('实验四数据已导出');
  }

  function init() {
    document.querySelectorAll('.lab-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.lab-tab').forEach(b => b.classList.toggle('active', b === btn));
        ['1', '2', '3', '4'].forEach(i => { $('exp' + i).hidden = i !== btn.dataset.exp; });
      });
    });
    $('btnRandomSeed').addEventListener('click', () => { $('seedInput').value = Math.floor(Math.random() * 90000000) + 10000000; global.App.toast('已更换随机种子，重新运行实验即可复现'); });
    $('btnExp1').addEventListener('click', runExp1);
    $('btnExp2').addEventListener('click', runExp2);
    $('btnExp3').addEventListener('click', runExp3);
    $('btnExp4').addEventListener('click', runExp4);
    $('btnExp3Csv').addEventListener('click', exp3Csv);
    $('btnExp4Csv').addEventListener('click', exp4Csv);
    fillClass();
    runExp1();
  }

  global.Lab = { init, runExp1, runExp2, runExp3, runExp4, fillClass };
})(window);
