/* 概率茶铺 · 轻量 Canvas 图表（无依赖） */
(function (global) {
  'use strict';
  const COLORS = ['#7FB069', '#8B5E3C', '#E5A93B', '#6FA8C7', '#D97757', '#B08BB0'];

  function setup(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.width, h = canvas.height;
    if (canvas.dataset.dpr !== String(dpr)) {
      canvas.style.width = '100%';
      canvas.dataset.dpr = String(dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    ctx.font = '11px "PingFang SC",sans-serif';
    return { ctx, w, h };
  }

  function frame(ctx, w, h, opt) {
    const pad = { l: opt.padLeft || 48, r: 14, t: 26, b: 34 };
    const pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
    const xmin = opt.xmin || 0, xmax = opt.xmax || 1;
    const ymin = opt.ymin || 0, ymax = opt.ymax || 1;
    const X = x => pad.l + (x - xmin) / (xmax - xmin || 1) * pw;
    const Y = y => pad.t + ph - (y - ymin) / (ymax - ymin || 1) * ph;
    ctx.strokeStyle = '#EFE3D2'; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = pad.t + ph * i / 4;
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      const val = ymax - (ymax - ymin) * i / 4;
      ctx.fillStyle = '#A08F7E'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(opt.fmtY ? opt.fmtY(val) : Math.round(val), pad.l - 6, y);
    }
    ctx.strokeStyle = '#CDB89E'; ctx.beginPath(); ctx.moveTo(pad.l, pad.t); ctx.lineTo(pad.l, pad.t + ph); ctx.lineTo(w - pad.r, pad.t + ph); ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = '#A08F7E';
    for (let i = 0; i <= 4; i++) {
      const x = xmin + (xmax - xmin) * i / 4;
      ctx.fillText(opt.fmtX ? opt.fmtX(x) : String(Math.round(x)), X(x), pad.t + ph + 7);
    }
    if (opt.title) { ctx.fillStyle = '#5E3D26'; ctx.font = 'bold 12px "PingFang SC",sans-serif'; ctx.textAlign = 'left'; ctx.fillText(opt.title, pad.l, 6); ctx.font = '11px "PingFang SC",sans-serif'; }
    return { X, Y, pw, ph, pad };
  }

  function legend(ctx, w, series) {
    let x = w - 12;
    ctx.textAlign = 'right'; ctx.textBaseline = 'top';
    for (let i = series.length - 1; i >= 0; i--) {
      if (!series[i].name) continue;
      ctx.fillStyle = series[i].color || COLORS[i % COLORS.length];
      ctx.fillText(series[i].name, x, 6);
      x -= ctx.measureText(series[i].name).width + 20;
    }
  }

  // 折线 / 阶梯图。series: [{name, points:[[x,y],...], color, step, dashed, width}]
  function line(canvas, opt) {
    const { ctx, w, h } = setup(canvas);
    const all = opt.series.flatMap(s => s.points || []);
    let xmax = opt.xmax;
    let ymax = opt.ymax;
    if (xmax == null) xmax = Math.max(1, ...all.map(p => p[0]));
    if (ymax == null) {
      ymax = Math.max(1, ...all.map(p => p[1]));
      ymax = ymax * 1.12;
    }
    const f = frame(ctx, w, h, { ...opt, xmax, ymax, ymin: opt.ymin || 0 });
    opt.series.forEach((s, idx) => {
      const pts = s.points || [];
      if (!pts.length) return;
      const color = s.color || COLORS[idx % COLORS.length];
      ctx.strokeStyle = color; ctx.lineWidth = s.width || 2;
      ctx.setLineDash(s.dashed ? [6, 5] : []);
      ctx.beginPath();
      pts.forEach((p, i) => {
        const px = f.X(p[0]), py = f.Y(p[1]);
        if (i === 0) ctx.moveTo(px, py);
        else if (s.step) { ctx.lineTo(px, f.Y(pts[i - 1][1])); ctx.lineTo(px, py); }
        else ctx.lineTo(px, py);
      });
      ctx.stroke(); ctx.setLineDash([]);
      if (s.dots) {
        ctx.fillStyle = color;
        pts.forEach(p => { ctx.beginPath(); ctx.arc(f.X(p[0]), f.Y(p[1]), 2.5, 0, Math.PI * 2); ctx.fill(); });
      }
    });
    if (opt.series.some(s => s.name)) legend(ctx, w, opt.series);
  }

  // 柱状图 + 叠加曲线。bars:[{x0,x1,h,color}] curves:[{points,color,dashed}]
  function hist(canvas, opt) {
    const { ctx, w, h } = setup(canvas);
    const bars = opt.bars || [];
    const ymax = opt.ymax || Math.max(0.001, ...bars.map(b => b.h), ...(opt.curves || []).flatMap(c => c.points.map(p => p[1]))) * 1.15;
    const f = frame(ctx, w, h, { ...opt, ymax, xmin: opt.xmin || 0, xmax: opt.xmax || 1 });
    bars.forEach(b => {
      const x0 = f.X(b.x0), x1 = f.X(b.x1);
      ctx.fillStyle = b.color || 'rgba(127,176,105,.65)';
      ctx.fillRect(x0 + 1, f.Y(b.h), Math.max(1, x1 - x0 - 2), f.Y(0) - f.Y(b.h));
    });
    (opt.curves || []).forEach(c => {
      ctx.strokeStyle = c.color || '#D97757'; ctx.lineWidth = 2.2; ctx.setLineDash(c.dashed ? [6, 5] : []);
      ctx.beginPath();
      c.points.forEach((p, i) => { if (i === 0) ctx.moveTo(f.X(p[0]), f.Y(p[1])); else ctx.lineTo(f.X(p[0]), f.Y(p[1])); });
      ctx.stroke(); ctx.setLineDash([]);
    });
    const legendSeries = [
      ...(opt.barName ? [{ name: opt.barName, color: 'rgba(127,176,105,.8)' }] : []),
      ...(opt.curves || []).filter(c => c.name).map(c => ({ name: c.name, color: c.color || '#D97757' }))
    ];
    if (legendSeries.length) legend(ctx, w, legendSeries);
  }

  // 双目标库存曲线：profit 折线 + shortage 折线（右轴百分比）
  function dual(canvas, opt) {
    const { ctx, w, h } = setup(canvas);
    const pad = { l: 52, r: 52, t: 30, b: 36 };
    const pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
    const xmin = 0, xmax = 250;
    const pmax = Math.max(...opt.points.map(p => p.profit), 1) * 1.1;
    const smax = 1;
    const X = x => pad.l + x / xmax * pw;
    const YP = y => pad.t + ph - y / pmax * ph;
    const YS = y => pad.t + ph - y / smax * ph;
    ctx.strokeStyle = '#EFE3D2'; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = pad.t + ph * i / 4;
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      ctx.fillStyle = '#7FB069'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText('¥' + Math.round(pmax - pmax * i / 4), pad.l - 5, y);
      ctx.fillStyle = '#D97757'; ctx.textAlign = 'left';
      ctx.fillText(Math.round(100 - 100 * i / 4) + '%', w - pad.r + 5, y);
    }
    ctx.fillStyle = '#A08F7E'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (let x = 0; x <= 250; x += 50) ctx.fillText(String(x), X(x), pad.t + ph + 7);
    if (opt.title) { ctx.fillStyle = '#5E3D26'; ctx.font = 'bold 12px "PingFang SC",sans-serif'; ctx.textAlign = 'left'; ctx.fillText(opt.title, pad.l, 6); }
    // 两条曲线
    [['profit', YP, '#7FB069'], ['shortage', YS, '#D97757']].forEach(([key, Y, color]) => {
      ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.beginPath();
      opt.points.forEach((p, i) => { if (i === 0) ctx.moveTo(X(p.stock), Y(p[key])); else ctx.lineTo(X(p.stock), Y(p[key])); });
      ctx.stroke();
    });
    // 标记最优点
    [[opt.bestProfit, YP, '#5C8A4A', '利润最大'], [opt.bestRisk, YS, '#B84C2E', '风险达标']].forEach(([pt, Y, color, label]) => {
      if (pt == null) return;
      const px = X(pt.stock), py = Y(pt.stock === undefined ? 0 : (label === '利润最大' ? pt.profit : pt.shortage));
      ctx.strokeStyle = color; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(px, pad.t + 18); ctx.lineTo(px, pad.t + ph); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.font = 'bold 11px "PingFang SC",sans-serif';
      ctx.fillText(label + ' ' + pt.stock + '杯', Math.min(w - 70, Math.max(60, px)), pad.t + 16);
    });
    legend(ctx, w, [{ name: '平均利润', color: '#7FB069' }, { name: '缺货率', color: '#D97757' }]);
  }

  global.Charts = { line, hist, dual, COLORS };
})(window);
