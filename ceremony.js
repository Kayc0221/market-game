// 賽季頒獎典禮：課堂看板上的全螢幕動畫回顧。
// 所有數字都從看板資料（action: 'dashboard'）現場算出來；主要排名規則與排行榜相同（含缺交懲罰）。
window.Ceremony = (() => {
  const t = (k, v) => window.I18N.t(k, v);
  const { esc, signed, money, medal, md, dirHits, standings, assetStandings } = window.MPG;
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- 計算 ----------
  const ties = (rows, score, better) => {
    if (!rows.length) return [];
    const best = rows.reduce((b, r) => (better(score(r), score(b)) ? r : b), rows[0]);
    return rows.filter(r => Math.abs(score(r) - score(best)) < 1e-9);
  };

  function compute(data) {
    const settled = data.weeks.filter(w => w.status === 'settled');
    if (!settled.length) return null;
    const last = settled[settled.length - 1];
    const first = data.weeks[0];
    const board = data.board;
    const split = data.roundSplit;

    // 市場回顧：以 9/4 收盤為 100
    const market = ['spx', 'ixic'].map(k => {
      const path = [first.startClose[k]].concat(settled.map(w => w.endClose[k]));
      const byRet = settled.map(w => ({ week: w.week, r: w[k] }));
      return {
        k, path, index: path.map(v => v / path[0] * 100),
        total: (path[path.length - 1] / path[0] - 1) * 100,
        best: byRet.reduce((a, b) => (b.r > a.r ? b : a)),
        worst: byRet.reduce((a, b) => (b.r < a.r ? b : a)),
      };
    });

    // 全班數據（只算已結算、兩個指數都有填的預測）
    const preds = settled.flatMap(w => (data.weekPreds[w.week] || []).filter(p => p.error != null).map(p => ({ ...p, week: w.week, w })));
    const hits = preds.reduce((a, p) => a + dirHits(p, p.w), 0);
    const weekAvg = settled.map(w => {
      const ps = (data.weekPreds[w.week] || []).filter(p => p.error != null);
      return ps.length >= 3 ? { week: w.week, n: ps.length, avg: ps.reduce((a, p) => a + p.error, 0) / ps.length } : null;
    }).filter(Boolean);
    const stats = {
      preds: preds.length,
      players: new Set(preds.map(p => p.name)).size,
      dirRate: preds.length ? hits / (preds.length * 2) * 100 : 0,
      bestWeek: weekAvg.length ? weekAvg.reduce((a, b) => (b.avg < a.avg ? b : a)) : null,
    };

    // 每位同學的統計
    const people = board.map(b => {
      const mine = preds.filter(p => p.name === b.name);
      const h = mine.reduce((a, p) => a + dirHits(p, p.w), 0);
      const podiums = Object.values(data.highlights || {}).reduce((a, top) => a + (top.some(x => x.name === b.name) ? 1 : 0), 0);
      return { name: b.name, n: mine.length, hits: h, rate: mine.length ? h / (mine.length * 2) : 0, submitted: b.submitted.length, podiums };
    });

    const awards = [];
    const push = (key, icon, winners, stat) => { if (winners.length) awards.push({ key, icon, winners, stat }); };

    // 📅 全勤獎：交最多週
    const att = ties(people.filter(p => p.submitted > 0), p => p.submitted, (a, b) => a > b);
    push('attend', '📅', att.map(p => p.name), att.length && t('cer.attendStat', { n: att[0].submitted }));

    // 🧭 方向大師：猜對漲跌比例最高（至少交 5 週，不夠的話放寬到交最多週數的一半）
    const maxN = Math.max(0, ...people.map(p => p.n));
    const minN = Math.min(5, Math.max(1, Math.ceil(maxN / 2)));
    const dirPool = people.filter(p => p.n >= minN);
    const dir = ties(dirPool, p => p.rate * 1000 + p.hits, (a, b) => a > b);
    push('dir', '🧭', dir.map(p => p.name), dir.length && t('cer.dirStat', { h: dir[0].hits, n: dir[0].n * 2, p: Math.round(dir[0].rate * 100), m: minN }));

    // 🎯 神準一擊：全季單週誤差最小
    const snipe = ties(preds, p => p.error, (a, b) => a < b);
    push('snipe', '🎯', [...new Set(snipe.map(p => p.name))], snipe.length && t('cer.snipeStat', {
      w: snipe[0].week, e: snipe[0].error.toFixed(2), ps: signed(snipe[0].spx), as: signed(snipe[0].w.spx), pi: signed(snipe[0].ixic), ai: signed(snipe[0].w.ixic),
    }));

    // 🥉 頒獎台常客：登上每週前三名最多次
    const pod = ties(people.filter(p => p.podiums > 0), p => p.podiums, (a, b) => a > b);
    push('podium', '🏅', pod.map(p => p.name), pod.length && t('cer.podiumStat', { n: pod[0].podiums }));

    // 💰 投資之王：模擬資產最高
    if (data.trading) {
      const assets = assetStandings(board, last.week);
      const kings = assets.filter(r => r.rank === 1);
      push('invest', '💰', kings.map(r => r.name), kings.length && t('cer.investStat', {
        m: money(kings[0].equity, 2), p: signed((kings[0].equity / data.trading.startingCash - 1) * 100),
      }));
    }

    // 🏁 R1、R2 冠軍與 🚀 進步獎
    const r1 = standings(board, w => w <= split && w <= last.week);
    push('r1', '🥇', r1.ranked.filter(r => r.rank === 1).map(r => r.name), r1.ranked.length && t('cer.roundStat', { a: r1.ranked[0].avg.toFixed(2) }));
    const hasR2 = settled.some(w => w.week > split);
    if (hasR2) {
      const r2 = standings(board, w => w > split);
      push('r2', '🥇', r2.ranked.filter(r => r.rank === 1).map(r => r.name), r2.ranked.length && t('cer.roundStat', { a: r2.ranked[0].avg.toFixed(2) }));
      const climb = r2.ranked.map(r => {
        const before = r1.ranked.find(x => x.name === r.name);
        const p = people.find(x => x.name === r.name);
        return before && p && p.n > 0 ? { name: r.name, from: before.rank, to: r.rank, up: before.rank - r.rank } : null;
      }).filter(x => x && x.up > 0);
      const best = ties(climb, x => x.up, (a, b) => a > b);
      push('climb', '🚀', best.map(x => x.name), best.length && (best.length === 1
        ? t('cer.climbStat', { a: best[0].from, b: best[0].to, n: best[0].up })
        : best.map(x => t('cer.climbEach', { name: esc(x.name), a: x.from, b: x.to })).join('<br>') + '<br>' + t('cer.climbUp', { n: best[0].up })));
    }

    // 🏆 全季總冠軍：全季平均誤差（含缺交懲罰）
    const season = standings(board, () => true).ranked;
    const podium = [1, 2, 3].map(rank => season.filter(r => r.rank === rank));

    return { start: first.start, last, total: data.weeks.length, settled: settled.length, market, stats, awards, podium, season, roster: board.length };
  }

  // ---------- 畫面 ----------
  let root = null, slides = [], idx = 0, step = 0, enteredFullscreen = false, model = null, source = null;

  const counter = (value, decimals = 0, prefix = '', suffix = '') =>
    `<span class="cer-count" data-to="${value}" data-dec="${decimals}" data-pre="${esc(prefix)}" data-suf="${esc(suffix)}">${prefix}${value < 0 ? '−' : ''}${Math.abs(+value).toFixed(decimals)}${suffix}</span>`;

  function marketSvg(m) {
    const W = 800, H = 300, pad = 24;
    const all = m.market.flatMap(x => x.index);
    const lo = Math.min(...all), hi = Math.max(...all);
    const n = m.market[0].index.length;
    const x = i => pad + i * (W - pad * 2) / (n - 1);
    const y = v => H - pad - (v - lo) / ((hi - lo) || 1) * (H - pad * 2);
    const base = y(100);
    const line = (s, cls) => `<path class="cer-line ${cls}" d="${s.index.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/>`;
    const end = (s, cls) => `<circle class="cer-dot ${cls}" cx="${x(n - 1)}" cy="${y(s.index[n - 1])}" r="6"/>`;
    return `<svg class="cer-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('cer.marketTitle'))}">
      <line class="cer-base" x1="${pad}" x2="${W - pad}" y1="${base}" y2="${base}"/>
      ${line(m.market[0], 'spx')}${line(m.market[1], 'ixic')}${end(m.market[0], 'spx')}${end(m.market[1], 'ixic')}
    </svg>`;
  }

  function buildSlides(m) {
    const out = [];
    const names = list => list.map(n => `<span class="cer-name">${esc(n)}</span>`).join('');

    // 0. 開場
    out.push({ steps: 1, html: `
      <div class="cer-kicker">${t('cer.kicker')}</div>
      <h1 class="cer-title">🏆 ${t('cer.title')}</h1>
      <p class="cer-sub">${t('cer.sub', { n: m.roster, w: m.last.week })}${m.settled < m.total ? `<br><span class="cer-note">${t('cer.provisional', { w: m.last.week, t: m.total })}</span>` : ''}</p>
      <p class="cer-hint">${t('cer.start')}</p>` });

    // 1. 市場回顧
    const mk = s => `<div class="cer-mk ${s.k}"><div class="cer-mk-name"><i></i>${s.k === 'spx' ? 'S&amp;P 500' : 'NASDAQ'}</div>
      <div class="cer-mk-total ${s.total >= 0 ? 'up' : 'down'}">${counter(s.total, 2, s.total > 0 ? '+' : '', '%')}</div>
      <div class="cer-mk-row">${t('cer.bestWeek', { w: s.best.week, r: signed(s.best.r) })}</div>
      <div class="cer-mk-row">${t('cer.worstWeek', { w: s.worst.week, r: signed(s.worst.r) })}</div></div>`;
    out.push({ steps: 1, html: `
      <div class="cer-kicker">${t('cer.chapter', { n: 1 })}</div>
      <h2 class="cer-h2">${t('cer.marketTitle')}</h2>
      <p class="cer-sub small">${t('cer.marketSub', { a: md(m.start), b: md(m.last.end) })}</p>
      <div class="cer-market">${marketSvg(m)}<div class="cer-mks">${mk(m.market[0])}${mk(m.market[1])}</div></div>` });

    // 2. 全班數據
    const s = m.stats;
    out.push({ steps: 1, html: `
      <div class="cer-kicker">${t('cer.chapter', { n: 2 })}</div>
      <h2 class="cer-h2">${t('cer.classTitle')}</h2>
      <div class="cer-stats">
        <div><b>${counter(s.preds)}</b><span>${t('cer.statPreds')}</span></div>
        <div><b>${counter(s.players)}</b><span>${t('cer.statPlayers')}</span></div>
        <div><b>${counter(s.dirRate, 0, '', '%')}</b><span>${t('cer.statDir')}</span></div>
        ${s.bestWeek ? `<div><b>W${s.bestWeek.week}</b><span>${t('cer.statBestWeek', { e: s.bestWeek.avg.toFixed(2) })}</span></div>` : ''}
      </div>` });

    // 3. 特別獎：先出獎項，再揭曉得主
    m.awards.forEach((a, i) => {
      const [title, desc] = t('cer.award.' + a.key);
      out.push({ steps: 2, confettiAt: 1, small: true, html: `
        <div class="cer-kicker">${t('cer.awardNo', { n: i + 1, t: m.awards.length })}</div>
        <div class="cer-award-icon">${a.icon}</div>
        <h2 class="cer-h2">${esc(title)}</h2>
        <p class="cer-sub small">${esc(desc)}</p>
        <div class="cer-card"><div class="cer-card-in">
          <div class="cer-card-front">?</div>
          <div class="cer-card-back">${names(a.winners)}<div class="cer-stat">${a.stat || ''}</div></div>
        </div></div>` });
    });

    // 4. 全季總冠軍頒獎台：第三 → 第二 → 第一
    const ped = (rank, list) => `<div class="cer-ped r${rank}">
        <div class="cer-ped-who">${list.length ? list.map(r => `<span class="cer-name">${esc(r.name)}</span>`).join('') + `<span class="cer-ped-avg">${t('cer.avgErr', { a: list[0].avg.toFixed(2) })}</span>` : '<span class="cer-ped-avg">—</span>'}</div>
        <div class="cer-ped-bar"><span>${medal(rank)}</span></div></div>`;
    out.push({ steps: 4, confettiAt: 3, big: true, html: `
      <div class="cer-kicker">${t('cer.grandKicker')}</div>
      <h2 class="cer-h2">🏆 ${t('cer.grandTitle')}</h2>
      <p class="cer-sub small">${t('cer.grandSub')}</p>
      <div class="cer-podium">${ped(2, m.podium[1])}${ped(1, m.podium[0])}${ped(3, m.podium[2])}</div>
      <p class="cer-gift">🎁 ${t('cer.gift')}</p>` });

    // 5. 謝幕
    out.push({ steps: 1, html: `
      <h1 class="cer-title">${t('cer.thanks')}</h1>
      <p class="cer-sub">${t('cer.thanksSub', { n: m.stats.preds })}</p>
      <ol class="cer-final">${m.season.slice(0, 8).map((r, i) => `<li style="--i:${i}"><span>${medal(r.rank)}</span><span class="cer-final-name">${esc(r.name)}</span><span>${r.avg.toFixed(2)}</span></li>`).join('')}</ol>` });
    return out;
  }

  function render() {
    const s = slides[idx];
    const stage = root.querySelector('.cer-stage');
    stage.className = `cer-stage${s.big ? ' big' : ''}`;
    stage.innerHTML = `<section class="cer-slide">${s.html}</section>`;
    const el = stage.firstElementChild;
    requestAnimationFrame(() => { el.classList.add('active'); applyStep(el, false); });
    root.querySelector('.cer-dots').innerHTML = slides.map((_, i) => `<i class="${i === idx ? 'on' : i < idx ? 'done' : ''}"></i>`).join('');
    root.querySelector('.cer-prev').disabled = idx === 0 && step === 0;
    root.querySelector('.cer-next').textContent = idx === slides.length - 1 ? '✕' : '›';
    runCounters(el);
  }

  function applyStep(el, celebrate) {
    for (let i = 1; i <= 3; i++) el.classList.toggle('s' + i, step >= i);
    const s = slides[idx];
    if (celebrate && s.confettiAt === step) confetti(s.big);
  }

  function runCounters(el) {
    el.querySelectorAll('.cer-count').forEach(c => {
      const to = +c.dataset.to, dec = +c.dataset.dec, pre = c.dataset.pre, suf = c.dataset.suf;
      const fmt = v => pre + (v < 0 ? '−' : '') + Math.abs(v).toFixed(dec) + suf;
      if (reduceMotion()) { c.textContent = fmt(to); return; }
      const start = performance.now(), dur = 1400;
      const tick = now => {
        const k = Math.min(1, (now - start) / dur), e = 1 - Math.pow(1 - k, 3);
        c.textContent = fmt(to * e);
        if (k < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  function confetti(big) {
    if (reduceMotion() || typeof window.confetti !== 'function') return;
    const colors = ['#ffd25e', '#ffb02e', '#ffffff', '#3987e5', '#eb6834'];
    if (!big) { window.confetti({ particleCount: 70, spread: 70, origin: { y: 0.6 }, colors, zIndex: 9999 }); return; }
    const end = Date.now() + 2200;
    (function frame() {
      window.confetti({ particleCount: 6, angle: 60, spread: 60, origin: { x: 0, y: 0.7 }, colors, zIndex: 9999 });
      window.confetti({ particleCount: 6, angle: 120, spread: 60, origin: { x: 1, y: 0.7 }, colors, zIndex: 9999 });
      if (Date.now() < end) requestAnimationFrame(frame);
    })();
    window.confetti({ particleCount: 160, spread: 100, origin: { y: 0.45 }, colors, zIndex: 9999 });
  }

  function next() {
    const s = slides[idx];
    if (step < s.steps - 1) { step++; applyStep(root.querySelector('.cer-slide'), true); root.querySelector('.cer-prev').disabled = false; return; }
    if (idx < slides.length - 1) { idx++; step = 0; render(); } else close();
  }
  function prev() {
    if (step > 0) { step--; applyStep(root.querySelector('.cer-slide'), false); root.querySelector('.cer-prev').disabled = idx === 0 && step === 0; return; }
    if (idx > 0) { idx--; step = slides[idx].steps - 1; render(); }
  }

  function onKey(e) {
    if (!root) return;
    const k = e.key;
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(k)) next();
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) prev();
    else if (k === 'Escape') close();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation(); // 不要讓看板自己的方向鍵（切換週次）反應
  }

  function open(data) {
    source = data;
    model = compute(data);
    if (!model) { alert(t('d.noWeeks')); return; }
    slides = buildSlides(model);
    idx = 0; step = 0;
    root = document.createElement('div');
    root.className = 'cer';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', t('cer.title'));
    root.innerHTML = `
      <div class="cer-bg" aria-hidden="true"></div>
      <div class="cer-stage"></div>
      <button class="cer-close" aria-label="${esc(t('cer.close'))}">✕</button>
      <div class="cer-nav">
        <button class="cer-prev" aria-label="${esc(t('cer.prev'))}">‹</button>
        <div class="cer-dots" aria-hidden="true"></div>
        <button class="cer-next" aria-label="${esc(t('cer.next'))}">›</button>
      </div>`;
    document.body.appendChild(root);
    document.body.classList.add('cer-open');
    root.querySelector('.cer-close').addEventListener('click', close);
    root.querySelector('.cer-prev').addEventListener('click', e => { e.stopPropagation(); prev(); });
    root.querySelector('.cer-next').addEventListener('click', e => { e.stopPropagation(); next(); });
    root.querySelector('.cer-stage').addEventListener('click', next);
    document.addEventListener('keydown', onKey, true);
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().then(() => { enteredFullscreen = true; }).catch(() => {});
    }
    render();
    root.querySelector('.cer-next').focus();
  }

  function close() {
    if (!root) return;
    document.removeEventListener('keydown', onKey, true);
    root.remove(); root = null;
    document.body.classList.remove('cer-open');
    if (enteredFullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    enteredFullscreen = false;
  }

  // 頒獎中切換語言：重建投影片，停在同一頁
  document.addEventListener('langchange', () => {
    if (!root || !source) return;
    model = compute(source);
    slides = buildSlides(model);
    render();
    applyStep(root.querySelector('.cer-slide'), false);
  });

  return { compute, open, close };
})();
