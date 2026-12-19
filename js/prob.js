/* 概率茶铺 · 概率论核心引擎
 * 泊松过程 / 复合泊松模型 / 理论分布 / 风险决策
 * 无外部依赖，可离线运行
 */
(function (global) {
  'use strict';

  /* ---------- 1. 可复现随机数 ---------- */
  function createRng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------- 2. 数学基础 ---------- */
  // Lanczos 近似的 log Gamma，用于稳定计算泊松概率
  const LANCZOS = [
    676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012,
    9.9843695780195716e-6, 1.5056327351493116e-7
  ];
  function logGamma(z) {
    if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
    z -= 1;
    let x = 0.99999999999980993;
    for (let i = 0; i < LANCZOS.length; i++) x += LANCZOS[i] / (z + i + 1);
    const t = z + LANCZOS.length - 0.5;
    return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
  }

  function poissonPMF(k, mu) {
    k = Math.floor(k);
    if (k < 0 || mu < 0) return 0;
    if (mu === 0) return k === 0 ? 1 : 0;
    return Math.exp(k * Math.log(mu) - mu - logGamma(k + 1));
  }

  function poissonCDF(k, mu) {
    k = Math.floor(k);
    if (k < 0) return 0;
    let sum = 0;
    for (let i = 0; i <= k; i++) sum += poissonPMF(i, mu);
    return Math.min(1, sum);
  }

  // P(X > k)，k 为整数
  function poissonTail(k, mu) {
    return Math.max(0, Math.min(1, 1 - poissonCDF(k, mu)));
  }

  // 泊松随机数：小均值用 Knuth 乘积法，大均值用 PTRS 拒绝法
  function poissonSample(rng, mu) {
    if (!isFinite(mu) || mu <= 0) return 0;
    if (mu < 30) {
      const L = Math.exp(-mu);
      let k = 0, p = 1;
      do { k++; p *= rng(); } while (p > L);
      return k - 1;
    }
    const b = 0.931 + 2.53 * Math.sqrt(mu);
    const a = -0.059 + 0.02483 * b;
    const invAlpha = 1.1239 + 1.1328 / (b - 3.4);
    const vR = 0.9277 - 3.6224 / (b - 2);
    for (;;) {
      const U = rng() - 0.5;
      const V = rng();
      const us = 0.5 - Math.abs(U);
      const k = Math.floor((2 * a / us + b) * U + mu + 0.43);
      if (us >= 0.07 && V <= vR) return k;
      if (k < 0 || (us < 0.013 && V > us)) continue;
      if (Math.log(V * invAlpha / (a / (us * us) + b)) <= -mu + k * Math.log(mu) - logGamma(k + 1)) return k;
    }
  }

  // 标准正态 CDF（Abramowitz-Stegun 近似）
  function normalCDF(z) {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const d = 0.3989422804014327 * Math.exp(-z * z / 2);
    const p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return z >= 0 ? 1 - p : p;
  }

  function expDensity(t, lambda) {
    return t < 0 ? 0 : lambda * Math.exp(-lambda * t);
  }

  /* ---------- 3. 购买批量模型（复合泊松） ---------- */
  // 日均需求 100 杯、营业 10 小时：三种模型均值相同、方差不同
  const MODES = {
    single: {
      id: 'single', name: '单人购买', short: '每批 1 杯',
      dist: [[1, 1]], EK: 1, EK2: 1,
      lambdaFor100: 10, desc: '每批只买 1 杯，到达批次 M 服从泊松分布，需求 D = M。'
    },
    pair: {
      id: 'pair', name: '固定双人购买', short: '每批 2 杯',
      dist: [[2, 1]], EK: 2, EK2: 4,
      lambdaFor100: 5, desc: '每批固定买 2 杯，D = 2M，方差比单人更大。'
    },
    mixed: {
      id: 'mixed', name: '随机团购购买', short: '每批 1 或 3 杯',
      dist: [[1, 0.5], [3, 0.5]], EK: 2, EK2: 5,
      lambdaFor100: 5, desc: '每批 1 杯或 3 杯各占一半，均值不变但方差最大。'
    }
  };

  function sampleK(rng, mode) {
    const dist = MODES[mode].dist;
    const u = rng();
    let acc = 0;
    for (let i = 0; i < dist.length; i++) {
      acc += dist[i][1];
      if (u < acc) return dist[i][0];
    }
    return dist[dist.length - 1][0];
  }

  /* ---------- 4. 订单流生成（泊松过程） ---------- */
  // 相邻到达间隔 T ~ Exp(λ)，用 -ln(U)/λ 生成；单位换算为分钟
  function generateArrivals(seed, lambdaPerHour, hours, mode) {
    const rng = createRng(seed);
    const arrivals = [];
    if (!isFinite(lambdaPerHour) || lambdaPerHour <= 0 || !isFinite(hours) || hours <= 0) {
      return { arrivals, D: 0, batches: 0, lambda: lambdaPerHour, hours, mode, seed };
    }
    const endMin = hours * 60;
    let t = 0;
    while (true) {
      const u = Math.max(rng(), 1e-12);
      t += (-Math.log(u) / lambdaPerHour) * 60;
      if (t > endMin) break;
      arrivals.push({ minute: t, k: sampleK(rng, mode) });
    }
    const D = arrivals.reduce((s, a) => s + a.k, 0);
    return { arrivals, D, batches: arrivals.length, lambda: lambdaPerHour, hours, mode, seed };
  }

  // 快速模拟一天总需求（不生成逐单动画数据，用于 10000 天实验）
  function simulateDemand(rng, lambdaPerHour, hours, mode) {
    if (!isFinite(lambdaPerHour) || lambdaPerHour <= 0 || !isFinite(hours) || hours <= 0) return 0;
    const M = poissonSample(rng, lambdaPerHour * hours);
    let D = 0;
    for (let i = 0; i < M; i++) D += sampleK(rng, mode);
    return D;
  }

  /* ---------- 5. 需求分布（理论值） ---------- */
  const distCache = {};
  // 用 Panjer 递推求复合泊松分布：P(D=n) = (μ/n) Σ k·p_k·P(D=n-k)
  function demandDistribution(lambdaPerHour, hours, mode) {
    const mu = lambdaPerHour * hours;
    if (!isFinite(mu) || mu <= 0 || !MODES[mode]) {
      return { probs: new Float64Array(1), maxN: 0, mean: 0, variance: 0, mu, mode, total: 1 };
    }
    const key = [mu.toFixed(6), mode].join('|');
    if (distCache[key]) return distCache[key];

    const maxN = Math.max(600, Math.ceil(mu * MODES[mode].EK + 20 * Math.sqrt(mu * MODES[mode].EK2) + 50));
    const probs = new Float64Array(maxN + 1);
    const dist = MODES[mode].dist;

    if (mode === 'single') {
      for (let n = 0; n <= maxN; n++) probs[n] = poissonPMF(n, mu);
    } else if (mode === 'pair') {
      probs[0] = poissonPMF(0, mu);
      for (let n = 2; n <= maxN; n += 2) probs[n] = poissonPMF(n / 2, mu);
    } else {
      probs[0] = Math.exp(-mu);
      for (let n = 1; n <= maxN; n++) {
        let s = 0;
        for (let j = 0; j < dist.length; j++) {
          const k = dist[j][0];
          if (k <= n) s += k * dist[j][1] * probs[n - k];
        }
        probs[n] = mu * s / n;
      }
    }

    let mean = 0, variance = 0, total = 0;
    for (let n = 0; n <= maxN; n++) {
      mean += n * probs[n];
      variance += n * n * probs[n];
      total += probs[n];
    }
    variance -= mean * mean;
    const result = { probs, maxN, mean, variance, mu, mode, total };
    distCache[key] = result;
    return result;
  }

  // 理论缺货概率 P(D > C)
  function theoreticalTail(stock, lambdaPerHour, hours, mode) {
    if (!isFinite(stock)) return 0;
    const dist = demandDistribution(lambdaPerHour, hours, mode);
    if (!dist.maxN) return 0;
    const C = Math.max(0, Math.floor(stock));
    if (C > dist.maxN) return 0;
    let cdf = 0;
    for (let n = 0; n <= C; n++) cdf += dist.probs[n];
    return Math.max(0, Math.min(1, 1 - cdf));
  }

  // 满足缺货概率不超过 alpha 的最小备货量
  function minStockForRisk(lambdaPerHour, hours, mode, alpha, maxStock) {
    maxStock = maxStock || 250;
    alpha = alpha == null ? 0.05 : alpha;
    for (let C = 0; C <= maxStock; C++) {
      if (theoreticalTail(C, lambdaPerHour, hours, mode) <= alpha) return C;
    }
    return null;
  }

  /* ---------- 6. 经营结算 ---------- */
  function profit(stock, demand) {
    return 12 * Math.min(demand, stock) - 5 * stock;
  }
  function settle(stock, demand) {
    const sold = Math.min(demand, stock);
    const left = Math.max(stock - demand, 0);
    const unmet = Math.max(demand - stock, 0);
    return {
      stock, demand, sold, left, unmet,
      shortage: demand > stock,
      revenue: 12 * sold,
      cost: 5 * stock,
      profit: 12 * sold - 5 * stock
    };
  }

  /* ---------- 7. 七天的客流配置 ---------- */
  const DAYS = [
    { day: 1, title: '按均值备货够吗？', lambda: 10, mode: 'single', hours: 10, hint: '每小时平均 10 批、每批 1 杯。平均需求 100 杯，备 100 杯够吗？' },
    { day: 2, title: '同样的备货，不同的利润', lambda: 10, mode: 'single', hours: 10, hint: '参数不变但客流重新生成。随机数不同，今天的实际需求也会不同。' },
    { day: 3, title: '到达率提高了', lambda: 15, mode: 'single', hours: 10, hint: '每小时平均 15 批、每批 1 杯，平均需求变成 150 杯。' },
    { day: 4, title: '结伴购买来了', lambda: 5, mode: 'pair', hours: 10, hint: '每小时平均 5 批、每批 2 杯。平均需求仍是 100 杯，风险却变了。' },
    { day: 5, title: '批量大小随机', lambda: 5, mode: 'mixed', hours: 10, hint: '每小时平均 5 批，每批 1 杯或 3 杯各半。均值还是 100 杯。' },
    { day: 6, title: '寻找 5% 风险线', lambda: 10, mode: 'single', hours: 10, hint: '分别测试单人与双人模式，找出缺货概率不超过 5% 的最小备货量。' },
    { day: 7, title: '一万天的长期检验', lambda: 10, mode: 'single', hours: 10, hint: '选定模型和备货量，重复模拟 10,000 天，比较利润、缺货率与浪费。' }
  ];

  const PRICE = 12, COST = 5, OPEN_HOURS = 10, START_CASH = 2000;

  global.Prob = {
    createRng, logGamma, poissonPMF, poissonCDF, poissonTail, poissonSample,
    normalCDF, expDensity, MODES, MODES_LIST: [MODES.single, MODES.pair, MODES.mixed],
    generateArrivals, simulateDemand, demandDistribution, theoreticalTail,
    minStockForRisk, settle, profit, DAYS, PRICE, COST, OPEN_HOURS, START_CASH
  };
})(window);
