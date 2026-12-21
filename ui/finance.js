(function () {
  'use strict';

  /* =========================================================
     CONSTANTES E PALETA
     ========================================================= */

  var MONTHS_FULL = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];

  var MONTHS_SHORT = [
    'jan', 'fev', 'mar', 'abr', 'mai', 'jun',
    'jul', 'ago', 'set', 'out', 'nov', 'dez'
  ];

  var PAYMENTS = ['Pix', 'Crédito', 'Débito', 'Boleto', 'Dinheiro'];

  var DEFAULT_CATEGORIES = [
    { id: 'fixed', name: 'Contas Fixas', color: '#e45824', stripe: '#d04b19', dot: '#ea5822', budget: 2400, system: true },
    { id: 'market', name: 'Mercado', color: '#256ef0', stripe: '#1a5cd8', dot: '#256ef0', budget: 1100, system: true },
    { id: 'health', name: 'Saúde', color: '#f0bc41', stripe: '#dea82d', dot: '#f0bc41', budget: 600, system: true },
    { id: 'other', name: 'Outros', color: '#f6f7f9', stripe: '#e2e4ea', dot: '#cfd2d8', budget: 1350, system: true, light: true }
  ];

  var SWATCHES = [
    { color: '#e45824', stripe: '#d04b19', dot: '#ea5822', label: 'Laranja' },
    { color: '#256ef0', stripe: '#1a5cd8', dot: '#256ef0', label: 'Azul' },
    { color: '#f0bc41', stripe: '#dea82d', dot: '#f0bc41', label: 'Amarelo' },
    { color: '#18a472', stripe: '#128d61', dot: '#18a472', label: 'Verde' },
    { color: '#7c5cf6', stripe: '#6847e0', dot: '#7c5cf6', label: 'Roxo' },
    { color: '#e54872', stripe: '#cc365e', dot: '#e54872', label: 'Rosa' },
    { color: '#0ea5b7', stripe: '#0b8c9c', dot: '#0ea5b7', label: 'Ciano' },
    { color: '#f6f7f9', stripe: '#e2e4ea', dot: '#cfd2d8', label: 'Cinza', light: true }
  ];

  var view = {
    month: null,
    category: 'all',
    payment: 'all',
    sort: 'date-desc',
    query: ''
  };

  /* =========================================================
     UTILITÁRIOS DE DATA, MOEDA E DADOS
     ========================================================= */

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function parseIso(iso) {
    var parts = String(iso || '').split('-');
    return {
      y: parseInt(parts[0], 10) || 2026,
      m: parseInt(parts[1], 10) || 1,
      d: parseInt(parts[2], 10) || 1
    };
  }

  function currentMonthKey() {
    var t = typeof today === 'function' ? today() : '2026-12-15';
    return String(t).slice(0, 7);
  }

  function activeMonthKey() {
    if (!view.month) view.month = currentMonthKey();
    return view.month;
  }

  function shiftMonthKey(ym, delta) {
    var parts = String(ym).split('-');
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10) - 1 + delta;
    var ny = y + Math.floor(m / 12);
    var nm = ((m % 12) + 12) % 12 + 1;
    return ny + '-' + pad2(nm);
  }

  function daysInMonth(ym) {
    var parts = String(ym).split('-');
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    return new Date(y, m, 0).getDate();
  }

  function formatMonthTitle(ym) {
    var parts = String(ym).split('-');
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    return (MONTHS_FULL[m - 1] || '') + ' ' + y;
  }

  function formatMonthName(ym) {
    var parts = String(ym).split('-');
    var m = parseInt(parts[1], 10);
    return (MONTHS_FULL[m - 1] || '').toLowerCase();
  }

  function formatMonthShort(ym) {
    var parts = String(ym).split('-');
    var m = parseInt(parts[1], 10);
    var label = MONTHS_SHORT[m - 1] || '';
    return label.charAt(0).toUpperCase() + label.slice(1);
  }

  function formatDateDay(iso) {
    var t = typeof today === 'function' ? today() : '';
    var yest = typeof shift === 'function' && t ? shift(t, -1) : '';
    var p = parseIso(iso);
    var shortStr = p.d + ' ' + (MONTHS_SHORT[p.m - 1] || '');
    if (iso === t) return 'Hoje · ' + shortStr;
    if (iso === yest) return 'Ontem · ' + shortStr;
    return shortStr;
  }

  function formatDateCompact(iso) {
    var p = parseIso(iso);
    return pad2(p.d) + '/' + pad2(p.m);
  }

  function makeId(prefix) {
    if (typeof uid === 'function') return uid();
    return (prefix || 'fin') + '-' + Math.random().toString(36).slice(2, 10);
  }

  function roundMoney(v) {
    var n = Number(v);
    if (!isFinite(n)) return 0;
    return Math.round(n * 100) / 100;
  }

  function fmtNumBR(v, decimals) {
    var n = roundMoney(v);
    var fixed = n.toFixed(decimals);
    var parts = fixed.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return decimals > 0 ? parts[0] + ',' + parts[1] : parts[0];
  }

  function fmtBRL(v) {
    return 'R$ ' + fmtNumBR(v, 2);
  }

  function fmtCardBRL(v) {
    var n = roundMoney(v);
    var isInt = Math.abs(n - Math.round(n)) < 0.005;
    return 'R$ ' + fmtNumBR(n, isInt ? 0 : 2);
  }

  function fmtCardBudget(v) {
    var n = roundMoney(v);
    var isInt = Math.abs(n - Math.round(n)) < 0.005;
    return fmtNumBR(n, isInt ? 0 : 2);
  }

  function fmtCompactBRL(v) {
    var n = roundMoney(v);
    if (n === 0) return 'R$ 0';
    if (n >= 1000) {
      var k = n / 1000;
      var str = k.toFixed(1).replace('.', ',');
      if (str.slice(-2) === ',0') str = str.slice(0, -2);
      return 'R$ ' + str + 'k';
    }
    return 'R$ ' + Math.round(n);
  }

  function parseMoney(raw) {
    if (typeof raw === 'number') return isFinite(raw) ? roundMoney(raw) : NaN;
    var s = String(raw || '').replace(/R\$/gi, '').replace(/\s+/g, '').trim();
    if (!s) return NaN;
    var hasComma = s.indexOf(',') !== -1;
    var hasDot = s.indexOf('.') !== -1;
    if (hasComma && hasDot) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
        s = s.replace(/\./g, '').replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (hasComma) {
      s = s.replace(',', '.');
    } else if (hasDot) {
      var dotParts = s.split('.');
      if (dotParts.length > 2 || (dotParts.length === 2 && dotParts[1].length === 3)) {
        s = s.replace(/\./g, '');
      }
    }
    if (!/^\d+(?:\.\d{1,2})?$/.test(s)) return NaN;
    var n = Number(s);
    return isFinite(n) ? roundMoney(n) : NaN;
  }

  function cloneDefaults() {
    return DEFAULT_CATEGORIES.map(function (c) {
      return {
        id: c.id,
        name: c.name,
        color: c.color,
        stripe: c.stripe,
        dot: c.dot,
        budget: c.budget,
        system: !!c.system,
        light: !!c.light
      };
    });
  }

  function ensureData() {
    if (typeof db === 'undefined' || !db || typeof db !== 'object') return;
    if (!Array.isArray(db.expenses)) db.expenses = [];
    if (typeof db.financeBudget !== 'number' || !isFinite(db.financeBudget)) {
      db.financeBudget = 5450;
    }
    if (!db.financeBudgets || typeof db.financeBudgets !== 'object') {
      db.financeBudgets = {};
    }
    if (!Array.isArray(db.financeCategories) || db.financeCategories.length === 0) {
      db.financeCategories = cloneDefaults();
    }
  }

  function getCategories() {
    ensureData();
    return db.financeCategories;
  }

  function getCategory(ref) {
    var cats = getCategories();
    var target = String(ref || '').trim();
    var lower = target.toLowerCase();
    for (var i = 0; i < cats.length; i++) {
      if (cats[i].id === target || cats[i].name.toLowerCase() === lower) {
        return cats[i];
      }
    }
    for (var j = 0; j < cats.length; j++) {
      if (cats[j].id === 'other') return cats[j];
    }
    return cats[cats.length - 1] || DEFAULT_CATEGORIES[3];
  }

  function getBudgetForMonth(ym) {
    ensureData();
    if (db.financeBudgets && typeof db.financeBudgets[ym] === 'number' && isFinite(db.financeBudgets[ym])) {
      return db.financeBudgets[ym];
    }
    return db.financeBudget;
  }

  function getExpensesForMonth(ym) {
    ensureData();
    var out = [];
    for (var i = 0; i < db.expenses.length; i++) {
      var e = db.expenses[i];
      if (e && String(e.date || '').slice(0, 7) === ym) {
        out.push(e);
      }
    }
    return out;
  }

  function summarizeMonth(ym) {
    var cats = getCategories();
    var list = getExpensesForMonth(ym);
    var byCat = {};
    var countByCat = {};
    for (var i = 0; i < cats.length; i++) {
      byCat[cats[i].id] = 0;
      countByCat[cats[i].id] = 0;
    }
    var total = 0;
    for (var j = 0; j < list.length; j++) {
      var e = list[j];
      var amt = roundMoney(e.amount);
      if (amt <= 0) continue;
      var cat = getCategory(e.category);
      byCat[cat.id] = roundMoney((byCat[cat.id] || 0) + amt);
      countByCat[cat.id] = (countByCat[cat.id] || 0) + 1;
      total = roundMoney(total + amt);
    }
    var budget = getBudgetForMonth(ym);
    return {
      month: ym,
      expenses: list,
      total: total,
      budget: budget,
      byCat: byCat,
      countByCat: countByCat
    };
  }

  function safeIcon(name, size) {
    if (typeof icon === 'function') return icon(name, size || 16);
    return '';
  }

  function safeEsc(val) {
    if (typeof esc === 'function') return esc(val);
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* =========================================================
     SEED — DADOS EXEMPLO RELATIVOS A today()
     ========================================================= */

  function seed() {
    var t = typeof today === 'function' ? today() : '2026-12-15';
    var p = parseIso(t);
    var curYm = t.slice(0, 7);

    function curDate(daysBack) {
      var maxBack = Math.max(0, p.d - 1);
      var clamped = Math.min(daysBack, maxBack);
      if (typeof shift === 'function') return shift(t, -clamped);
      return curYm + '-' + pad2(Math.max(1, p.d - clamped));
    }

    function pastDate(monthsBack, day) {
      var ym = shiftMonthKey(curYm, -monthsBack);
      var maxD = daysInMonth(ym);
      var d = Math.min(Math.max(1, day), maxD);
      return ym + '-' + pad2(d);
    }

    var expenses = [
      // Mês atual — total exato R$ 3.559 (Contas Fixas 2.139, Mercado 557, Saúde 240, Outros 623)
      { id: makeId('exp'), title: 'Aluguel e condomínio', amount: 1680, category: 'fixed', date: curDate(10), payment: 'Boleto', note: 'Parcela mensal apartamento' },
      { id: makeId('exp'), title: 'Energia elétrica', amount: 239, category: 'fixed', date: curDate(8), payment: 'Pix', note: 'Fatura residencial' },
      { id: makeId('exp'), title: 'Internet fibra e plano móvel', amount: 220, category: 'fixed', date: curDate(6), payment: 'Débito', note: 'Combo casa + celular' },

      { id: makeId('exp'), title: 'Supermercado da semana', amount: 312, category: 'market', date: curDate(4), payment: 'Crédito', note: 'Compras gerais da despensa' },
      { id: makeId('exp'), title: 'Feira orgânica e hortifruti', amount: 148, category: 'market', date: curDate(2), payment: 'Pix', note: 'Frutas, legumes e verduras' },
      { id: makeId('exp'), title: 'Padaria e café especial', amount: 97, category: 'market', date: curDate(0), payment: 'Débito', note: 'Grãos e pães artesanais' },

      { id: makeId('exp'), title: 'Farmácia e vitaminas', amount: 150, category: 'health', date: curDate(5), payment: 'Crédito', note: 'Reposição mensal' },
      { id: makeId('exp'), title: 'Consulta odontológica', amount: 90, category: 'health', date: curDate(3), payment: 'Pix', note: 'Revisão preventiva' },

      { id: makeId('exp'), title: 'Livros e papelaria', amount: 185, category: 'other', date: curDate(7), payment: 'Crédito', note: 'Leituras do mês' },
      { id: makeId('exp'), title: 'Jantar com amigos', amount: 170, category: 'other', date: curDate(1), payment: 'Pix', note: 'Restaurante no centro' },
      { id: makeId('exp'), title: 'Transporte e corridas', amount: 168, category: 'other', date: curDate(2), payment: 'Crédito', note: 'Deslocamentos da semana' },
      { id: makeId('exp'), title: 'Assinaturas digitais', amount: 100, category: 'other', date: curDate(9), payment: 'Crédito', note: 'Música e armazenamento' },

      // Mês -1 (Total: R$ 4.940)
      { id: makeId('exp'), title: 'Aluguel e condomínio', amount: 1680, category: 'fixed', date: pastDate(1, 5), payment: 'Boleto', note: 'Parcela mensal apartamento' },
      { id: makeId('exp'), title: 'Energia e internet', amount: 460, category: 'fixed', date: pastDate(1, 10), payment: 'Pix', note: 'Contas residenciais' },
      { id: makeId('exp'), title: 'Supermercado mensal', amount: 890, category: 'market', date: pastDate(1, 14), payment: 'Crédito', note: 'Compra grande do mês' },
      { id: makeId('exp'), title: 'Feira e açougue', amount: 290, category: 'market', date: pastDate(1, 22), payment: 'Débito', note: 'Reposição semanal' },
      { id: makeId('exp'), title: 'Exames laboratoriais', amount: 490, category: 'health', date: pastDate(1, 16), payment: 'Crédito', note: 'Check-up anual' },
      { id: makeId('exp'), title: 'Lazer, transporte e presentes', amount: 1130, category: 'other', date: pastDate(1, 25), payment: 'Crédito', note: 'Saídas e compras diversas' },

      // Mês -2 (Total: R$ 5.620 — acima da meta)
      { id: makeId('exp'), title: 'Aluguel e condomínio', amount: 1680, category: 'fixed', date: pastDate(2, 5), payment: 'Boleto', note: 'Parcela mensal apartamento' },
      { id: makeId('exp'), title: 'Energia, água e internet', amount: 500, category: 'fixed', date: pastDate(2, 11), payment: 'Pix', note: 'Utilidades do mês' },
      { id: makeId('exp'), title: 'Compras de supermercado', amount: 1320, category: 'market', date: pastDate(2, 17), payment: 'Crédito', note: 'Despensa e higiene' },
      { id: makeId('exp'), title: 'Consulta e medicamentos', amount: 780, category: 'health', date: pastDate(2, 19), payment: 'Crédito', note: 'Especialista e receita' },
      { id: makeId('exp'), title: 'Viagem de fim de semana', amount: 1340, category: 'other', date: pastDate(2, 24), payment: 'Crédito', note: 'Hospedagem e transporte' },

      // Mês -3 (Total: R$ 4.410)
      { id: makeId('exp'), title: 'Aluguel e condomínio', amount: 1680, category: 'fixed', date: pastDate(3, 5), payment: 'Boleto', note: '' },
      { id: makeId('exp'), title: 'Contas da casa', amount: 430, category: 'fixed', date: pastDate(3, 12), payment: 'Pix', note: 'Energia e internet' },
      { id: makeId('exp'), title: 'Supermercado e feira', amount: 1040, category: 'market', date: pastDate(3, 18), payment: 'Crédito', note: '' },
      { id: makeId('exp'), title: 'Farmácia', amount: 320, category: 'health', date: pastDate(3, 21), payment: 'Débito', note: '' },
      { id: makeId('exp'), title: 'Restaurantes e transporte', amount: 940, category: 'other', date: pastDate(3, 26), payment: 'Crédito', note: '' },

      // Mês -4 (Total: R$ 5.190)
      { id: makeId('exp'), title: 'Aluguel e condomínio', amount: 1680, category: 'fixed', date: pastDate(4, 5), payment: 'Boleto', note: '' },
      { id: makeId('exp'), title: 'Contas da casa', amount: 470, category: 'fixed', date: pastDate(4, 10), payment: 'Pix', note: '' },
      { id: makeId('exp'), title: 'Supermercado mensal', amount: 1260, category: 'market', date: pastDate(4, 15), payment: 'Crédito', note: '' },
      { id: makeId('exp'), title: 'Fisioterapia e farmácia', amount: 560, category: 'health', date: pastDate(4, 20), payment: 'Pix', note: '' },
      { id: makeId('exp'), title: 'Cursos, livros e lazer', amount: 1220, category: 'other', date: pastDate(4, 24), payment: 'Crédito', note: '' },

      // Mês -5 (Total: R$ 4.820)
      { id: makeId('exp'), title: 'Aluguel e condomínio', amount: 1680, category: 'fixed', date: pastDate(5, 5), payment: 'Boleto', note: '' },
      { id: makeId('exp'), title: 'Energia e internet', amount: 420, category: 'fixed', date: pastDate(5, 9), payment: 'Pix', note: '' },
      { id: makeId('exp'), title: 'Mercado e padaria', amount: 1150, category: 'market', date: pastDate(5, 16), payment: 'Crédito', note: '' },
      { id: makeId('exp'), title: 'Consulta médica', amount: 410, category: 'health', date: pastDate(5, 19), payment: 'Débito', note: '' },
      { id: makeId('exp'), title: 'Despesas diversas', amount: 1160, category: 'other', date: pastDate(5, 27), payment: 'Crédito', note: '' }
    ];

    return {
      financeBudget: 5450,
      financeBudgets: {},
      financeCategories: cloneDefaults(),
      expenses: expenses
    };
  }

  /* =========================================================
     BARRA SEGMENTADA LISTRADA
     ========================================================= */

  function buildCardBuckets(summary) {
    var cats = getCategories();
    // Mantém os 3 primeiros grupos principais + "Outros" agregando o restante para o card 285x220
    var primary = [];
    var otherCat = null;
    for (var i = 0; i < cats.length; i++) {
      if (cats[i].id === 'other') {
        otherCat = cats[i];
      } else {
        primary.push(cats[i]);
      }
    }
    if (!otherCat) {
      otherCat = DEFAULT_CATEGORIES[3];
    }

    var slots = primary.slice(0, 3).map(function (c) {
      return {
        id: c.id,
        name: c.name,
        color: c.color,
        stripe: c.stripe,
        dot: c.dot || c.color,
        amount: roundMoney(summary.byCat[c.id] || 0),
        filterId: c.id
      };
    });

    var otherSum = roundMoney(summary.byCat[otherCat.id] || 0);
    for (var k = 3; k < primary.length; k++) {
      otherSum = roundMoney(otherSum + (summary.byCat[primary[k].id] || 0));
    }

    slots.push({
      id: otherCat.id,
      name: otherCat.name,
      color: otherCat.color,
      stripe: otherCat.stripe,
      dot: otherCat.dot || '#cfd2d8',
      amount: otherSum,
      filterId: primary.length > 3 ? 'all' : otherCat.id
    });

    return slots;
  }

  function renderSegmentedBar(segments, total, budget, isLarge) {
    var active = segments.filter(function (s) { return s.amount > 0; });
    var denom = budget > 0 ? Math.max(budget, total) : (total || 1);
    var cls = isLarge ? 'fin-bar-track fin-bar-track--lg' : 'fin-bar-track';

    var html = '<div class="' + cls + '" role="img" aria-label="Distribuição de gastos do mês">';
    for (var i = 0; i < active.length; i++) {
      var seg = active[i];
      var pct = Math.max(1.5, (seg.amount / denom) * 100);
      var segCls = 'fin-bar-seg';
      if (i === 0) segCls += ' fin-bar-seg--first';
      if (i === active.length - 1) segCls += ' fin-bar-seg--last';
      var title = safeEsc(seg.name) + ': ' + fmtBRL(seg.amount);
      html += '<div class="' + segCls + '" ' +
        'style="width:' + pct.toFixed(2) + '%;--fin-c:' + safeEsc(seg.color) + ';--fin-s:' + safeEsc(seg.stripe) + '" ' +
        'title="' + title + '" ' +
        (isLarge ? 'data-fin-filter-cat="' + safeEsc(seg.id) + '"' : 'data-fin-go="' + safeEsc(seg.filterId || seg.id) + '"') +
        '></div>';
    }
    html += '</div>';
    return html;
  }

  /* =========================================================
     CARD DO INÍCIO — Gastos do mês (285x220 responsivo)
     ========================================================= */

  function card() {
    var ym = currentMonthKey();
    var summary = summarizeMonth(ym);
    var buckets = buildCardBuckets(summary);
    var isOver = summary.budget > 0 && summary.total > summary.budget;

    var legendHtml = buckets.map(function (b) {
      return '<button type="button" class="fin-leg-item" data-fin-go="' + safeEsc(b.filterId) + '" title="Ver ' + safeEsc(b.name) + ' em Finanças">' +
        '<span class="fin-dot" style="--fin-dot:' + safeEsc(b.dot) + '"></span>' +
        '<span class="fin-leg-text">' +
          '<span class="fin-leg-name">' + safeEsc(b.name) + '</span>' +
          '<span class="fin-leg-val">' + safeEsc(fmtCardBRL(b.amount)) + '</span>' +
        '</span>' +
      '</button>';
    }).join('');

    return '<section class="card fin-card" aria-label="Gastos do mês">' +
      '<div class="fin-card-head">' +
        '<span class="fin-card-title">Gastos do mês</span>' +
        '<div class="fin-card-actions">' +
          '<button type="button" class="fin-pill-btn" data-fin-add aria-label="Adicionar gasto">' +
            safeIcon('plus', 12) +
            '<span>Gasto</span>' +
          '</button>' +
          '<button type="button" class="round fin-card-go" data-fin-go="all" title="Abrir Finanças" aria-label="Abrir Finanças">' +
            safeIcon('arrow-up-right', 13) +
          '</button>' +
        '</div>' +
      '</div>' +

      '<div class="fin-card-hero">' +
        '<span class="fin-card-spent">' + safeEsc(fmtCardBRL(summary.total)) + '</span>' +
        '<span class="fin-card-budget' + (isOver ? ' fin-over' : '') + '">/' + safeEsc(fmtCardBudget(summary.budget)) + '</span>' +
      '</div>' +

      renderSegmentedBar(buckets, summary.total, summary.budget, false) +

      '<div class="fin-card-legend">' + legendHtml + '</div>' +
    '</section>';
  }

  /* =========================================================
     TELA FINANÇAS — FILTRAGEM E RENDERIZAÇÃO
     ========================================================= */

  function getFilteredExpenses(list) {
    var q = view.query.trim().toLowerCase();
    var out = list.filter(function (e) {
      var cat = getCategory(e.category);
      if (view.category !== 'all' && cat.id !== view.category) return false;
      if (view.payment !== 'all' && (e.payment || 'Pix') !== view.payment) return false;
      if (q) {
        var hay = (
          String(e.title || '') + ' ' +
          String(e.note || '') + ' ' +
          String(cat.name || '') + ' ' +
          String(e.payment || '')
        ).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    out.sort(function (a, b) {
      if (view.sort === 'date-asc') {
        return String(a.date || '').localeCompare(String(b.date || '')) || String(a.id).localeCompare(String(b.id));
      }
      if (view.sort === 'amount-desc') {
        return roundMoney(b.amount) - roundMoney(a.amount) || String(b.date || '').localeCompare(String(a.date || ''));
      }
      if (view.sort === 'amount-asc') {
        return roundMoney(a.amount) - roundMoney(b.amount) || String(b.date || '').localeCompare(String(a.date || ''));
      }
      // date-desc default
      return String(b.date || '').localeCompare(String(a.date || '')) || String(b.id).localeCompare(String(a.id));
    });

    return out;
  }

  function renderExpenseRow(e) {
    var cat = getCategory(e.category);
    var pay = e.payment || 'Pix';
    var badgeCls = 'fin-exp-badge' + (cat.light ? ' fin-exp-badge--light' : '');

    return '<div class="fin-exp-row">' +
      '<div class="fin-exp-left">' +
        '<div class="' + badgeCls + '" style="--fin-c:' + safeEsc(cat.color) + ';--fin-s:' + safeEsc(cat.stripe) + '">' +
          '<span class="fin-exp-badge-dot"></span>' +
        '</div>' +
        '<div class="fin-exp-body">' +
          '<div class="fin-exp-title">' + safeEsc(e.title) + '</div>' +
          '<div class="fin-exp-sub">' +
            '<span class="fin-exp-tag">' +
              '<span class="fin-dot" style="--fin-dot:' + safeEsc(cat.dot || cat.color) + '"></span>' +
              safeEsc(cat.name) +
            '</span>' +
            '<span>' + safeEsc(pay) + '</span>' +
            '<span>· ' + safeEsc(formatDateCompact(e.date)) + '</span>' +
            (e.note ? '<span class="fin-exp-note" title="' + safeEsc(e.note) + '">· ' + safeEsc(e.note) + '</span>' : '') +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="fin-exp-right">' +
        '<span class="fin-exp-amount">' + safeEsc(fmtBRL(e.amount)) + '</span>' +
        '<div class="fin-exp-actions">' +
          '<button type="button" class="fin-icon-btn" data-fin-edit-expense="' + safeEsc(e.id) + '" title="Editar gasto" aria-label="Editar gasto">' +
            safeIcon('pencil', 14) +
          '</button>' +
          '<button type="button" class="fin-icon-btn fin-icon-btn--danger" data-fin-del-expense="' + safeEsc(e.id) + '" title="Excluir gasto" aria-label="Excluir gasto">' +
            safeIcon('trash-2', 14) +
          '</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderExpensesListHtml(summary) {
    var filtered = getFilteredExpenses(summary.expenses);
    var hasFilter = view.category !== 'all' || view.payment !== 'all' || view.query.trim() !== '';

    if (filtered.length === 0) {
      return '<div class="fin-empty">' +
        '<div class="fin-empty-ico">' + safeIcon('wallet', 18) + '</div>' +
        '<div class="fin-empty-title">' + (hasFilter ? 'Nenhum gasto encontrado' : 'Sem gastos neste mês') + '</div>' +
        '<div class="fin-empty-sub">' +
          (hasFilter
            ? 'Tente ajustar a busca ou limpar os filtros ativos.'
            : 'Registre um novo gasto para acompanhar seu orçamento em tempo real.') +
        '</div>' +
        (hasFilter
          ? '<button type="button" class="fin-btn-secondary" data-fin-clear-filters>Limpar filtros</button>'
          : '<button type="button" class="primary fin-add-primary" data-fin-add>' + safeIcon('plus', 14) + '<span>Registrar gasto</span></button>') +
      '</div>';
    }

    // Se ordenado por valor, lista contínua; se por data, agrupa por dia
    if (view.sort === 'amount-desc' || view.sort === 'amount-asc') {
      return '<div class="fin-day-group">' + filtered.map(renderExpenseRow).join('') + '</div>';
    }

    var groups = [];
    var byDate = {};
    for (var i = 0; i < filtered.length; i++) {
      var item = filtered[i];
      var d = String(item.date || '');
      if (!byDate[d]) {
        byDate[d] = { date: d, items: [], sum: 0 };
        groups.push(byDate[d]);
      }
      byDate[d].items.push(item);
      byDate[d].sum = roundMoney(byDate[d].sum + roundMoney(item.amount));
    }

    return groups.map(function (g) {
      return '<div class="fin-day-group">' +
        '<div class="fin-day-head">' +
          '<span>' + safeEsc(formatDateDay(g.date)) + '</span>' +
          '<span class="fin-day-sum">' + safeEsc(fmtBRL(g.sum)) + '</span>' +
        '</div>' +
        g.items.map(renderExpenseRow).join('') +
      '</div>';
    }).join('');
  }

  function renderExpensesSubtitle(summary) {
    var filtered = getFilteredExpenses(summary.expenses);
    var sum = 0;
    for (var i = 0; i < filtered.length; i++) {
      sum = roundMoney(sum + roundMoney(filtered[i].amount));
    }
    var countLabel = filtered.length === 1 ? '1 lançamento' : filtered.length + ' lançamentos';
    return countLabel + ' · ' + fmtBRL(sum);
  }

  function renderHistoryCard(selectedYm) {
    var curYm = currentMonthKey();
    // Mostra os 6 meses até o mais recente entre mês atual e mês selecionado
    var anchor = selectedYm > curYm ? selectedYm : curYm;
    var months = [];
    var cats = getCategories();
    var maxVal = 0;
    var sumSix = 0;

    for (var i = 5; i >= 0; i--) {
      var ym = shiftMonthKey(anchor, -i);
      var s = summarizeMonth(ym);
      months.push(s);
      if (s.total > maxVal) maxVal = s.total;
      if (s.budget > maxVal) maxVal = s.budget;
      sumSix = roundMoney(sumSix + s.total);
    }

    var avgSix = roundMoney(sumSix / 6);
    var activeBudget = getBudgetForMonth(selectedYm);
    var scaleMax = Math.max(maxVal * 1.12, 100);
    // Base da barra fica 4px (padding-bottom da col) + 22px (pill do mês) + 7px (gap) = 33px do fundo
    var barMaxH = 96;
    var budgetLineBottom = activeBudget > 0 ? Math.min(barMaxH, Math.max(4, (activeBudget / scaleMax) * barMaxH)) + 33 : 0;

    var colsHtml = months.map(function (m) {
      var barH = m.total > 0 ? Math.max(6, Math.round((m.total / scaleMax) * barMaxH)) : 4;
      var isActive = m.month === selectedYm;
      var isOver = m.budget > 0 && m.total > m.budget;
      var stacksHtml = '';

      if (m.total > 0) {
        for (var c = 0; c < cats.length; c++) {
          var cat = cats[c];
          var val = m.byCat[cat.id] || 0;
          if (val <= 0) continue;
          var pct = (val / m.total) * 100;
          var stackColor = cat.light ? '#cfd3db' : cat.color;
          stacksHtml += '<span class="fin-chart-stack" style="height:' + pct.toFixed(2) + '%;--fin-c:' + safeEsc(stackColor) + '"></span>';
        }
      }

      var cls = 'fin-chart-col' + (isActive ? ' is-active' : '') + (isOver ? ' is-over' : '');
      var tip = formatMonthTitle(m.month) + ': ' + fmtBRL(m.total) + ' (meta ' + fmtBRL(m.budget) + ')';

      return '<button type="button" class="' + cls + '" data-fin-select-month="' + safeEsc(m.month) + '" title="' + safeEsc(tip) + '">' +
        '<span class="fin-chart-val">' + safeEsc(fmtCompactBRL(m.total)) + '</span>' +
        '<span class="fin-chart-bar-shell">' +
          '<span class="fin-chart-bar" style="height:' + barH + 'px">' + stacksHtml + '</span>' +
        '</span>' +
        '<span class="fin-chart-month">' + safeEsc(formatMonthShort(m.month)) + '</span>' +
      '</button>';
    }).join('');

    return '<section class="card fin-section-card fin-history-card">' +
      '<div class="fin-sec-head">' +
        '<div class="fin-sec-title-wrap">' +
          '<h2 class="fin-sec-title">Histórico mensal</h2>' +
          '<span class="fin-sec-sub">Últimos 6 meses · clique para abrir</span>' +
        '</div>' +
        '<div class="fin-history-badges">' +
          (activeBudget > 0
            ? '<span class="fin-history-meta"><span class="fin-history-dash"></span>Meta ' + safeEsc(fmtCardBRL(activeBudget)) + '</span>'
            : '') +
          '<span class="fin-history-meta">Média ' + safeEsc(fmtBRL(avgSix)) + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="fin-chart-wrap">' +
        '<div class="fin-chart-area">' +
          (activeBudget > 0
            ? '<div class="fin-chart-budget-line" style="bottom:' + budgetLineBottom.toFixed(1) + 'px"></div>'
            : '') +
          colsHtml +
        '</div>' +
      '</div>' +
    '</section>';
  }

  function renderOverviewCard(summary) {
    var cats = getCategories();
    var allSegments = cats.map(function (c) {
      return {
        id: c.id,
        name: c.name,
        color: c.color,
        stripe: c.stripe,
        amount: roundMoney(summary.byCat[c.id] || 0)
      };
    });

    var budget = summary.budget;
    var total = summary.total;
    var diff = roundMoney(budget - total);
    var isOver = budget > 0 && total > budget;
    var pctUsed = budget > 0 ? Math.round((total / budget) * 100) : 0;

    var badgeCls = 'fin-status-badge ' + (isOver ? 'fin-status-badge--over' : pctUsed >= 85 ? 'fin-status-badge--warn' : 'fin-status-badge--ok');
    var badgeTxt = budget <= 0
      ? 'Sem meta definida'
      : isOver
        ? pctUsed + '% · Acima da meta'
        : pctUsed + '% do orçamento';

    // Média diária
    var curYm = currentMonthKey();
    var t = typeof today === 'function' ? today() : '2026-12-15';
    var elapsedDays = summary.month === curYm ? Math.max(1, parseIso(t).d) : daysInMonth(summary.month);
    var dailyAvg = roundMoney(total / elapsedDays);

    // Comparação com mês anterior
    var prevSummary = summarizeMonth(shiftMonthKey(summary.month, -1));
    var prevDeltaTxt = '—';
    var prevHint = 'Sem base anterior';
    var prevValCls = 'fin-kpi-value';
    if (prevSummary.total > 0) {
      var pctDiff = ((total - prevSummary.total) / prevSummary.total) * 100;
      var sign = pctDiff > 0 ? '+' : '';
      prevDeltaTxt = sign + pctDiff.toFixed(1).replace('.', ',') + '%';
      prevHint = 'Mês ant.: ' + fmtBRL(prevSummary.total);
      prevValCls += pctDiff <= 0 ? ' fin-kpi-value--pos' : ' fin-kpi-value--neg';
    } else if (total > 0) {
      prevDeltaTxt = fmtBRL(total);
      prevHint = 'Mês ant.: R$ 0,00';
    }

    return '<section class="card fin-section-card fin-overview-card">' +
      '<div class="fin-sec-head">' +
        '<div class="fin-sec-title-wrap">' +
          '<h2 class="fin-sec-title">Orçamento de ' + safeEsc(formatMonthName(summary.month)) + '</h2>' +
          '<span class="fin-sec-sub">' + summary.expenses.length + (summary.expenses.length === 1 ? ' gasto registrado' : ' gastos registrados') + '</span>' +
        '</div>' +
        '<button type="button" class="fin-pill-btn" data-fin-edit-budget>' +
          safeIcon('pencil', 12) +
          '<span>Editar meta</span>' +
        '</button>' +
      '</div>' +

      '<div class="fin-hero-row">' +
        '<div class="fin-hero-nums">' +
          '<span class="fin-hero-total">' + safeEsc(fmtBRL(total)) + '</span>' +
          '<span class="fin-hero-of">de ' + safeEsc(fmtBRL(budget)) + '</span>' +
        '</div>' +
        '<span class="' + badgeCls + '">' + safeEsc(badgeTxt) + '</span>' +
      '</div>' +

      renderSegmentedBar(allSegments, total, budget, true) +

      '<div class="fin-kpi-strip">' +
        '<div class="fin-kpi-box">' +
          '<span class="fin-kpi-label">' + (isOver ? 'Excedente' : 'Disponível') + '</span>' +
          '<span class="fin-kpi-value ' + (isOver ? 'fin-kpi-value--neg' : 'fin-kpi-value--pos') + '">' +
            safeEsc(fmtBRL(Math.abs(diff))) +
          '</span>' +
          '<span class="fin-kpi-hint">' + (isOver ? 'Acima do planejado' : 'Livre no mês') + '</span>' +
        '</div>' +
        '<div class="fin-kpi-box">' +
          '<span class="fin-kpi-label">Média diária</span>' +
          '<span class="fin-kpi-value">' + safeEsc(fmtBRL(dailyAvg)) + '</span>' +
          '<span class="fin-kpi-hint">' + elapsedDays + (elapsedDays === 1 ? ' dia considerado' : ' dias considerados') + '</span>' +
        '</div>' +
        '<div class="fin-kpi-box">' +
          '<span class="fin-kpi-label">vs. mês anterior</span>' +
          '<span class="' + prevValCls + '">' + safeEsc(prevDeltaTxt) + '</span>' +
          '<span class="fin-kpi-hint">' + safeEsc(prevHint) + '</span>' +
        '</div>' +
      '</div>' +
    '</section>';
  }

  function renderCategoriesCard(summary) {
    var cats = getCategories();

    var rowsHtml = cats.map(function (c) {
      var spent = roundMoney(summary.byCat[c.id] || 0);
      var count = summary.countByCat[c.id] || 0;
      var sharePct = summary.total > 0 ? Math.round((spent / summary.total) * 100) : 0;
      var hasGoal = typeof c.budget === 'number' && c.budget > 0;
      var goalPct = hasGoal ? Math.round((spent / c.budget) * 100) : sharePct;
      var barW = Math.min(100, Math.max(spent > 0 ? 3 : 0, hasGoal ? (spent / c.budget) * 100 : sharePct));
      var overGoal = hasGoal && spent > c.budget;
      var isSelected = view.category === c.id;

      var metaText = count === 1 ? '1 lançamento' : count + ' lançamentos';
      if (hasGoal) metaText += ' · meta ' + fmtCardBRL(c.budget);

      var pctText = hasGoal ? goalPct + '% da meta' : sharePct + '% do total';

      return '<div class="fin-cat-row' + (isSelected ? ' is-selected' : '') + '">' +
        '<div class="fin-cat-top">' +
          '<button type="button" class="fin-cat-main" data-fin-filter-cat="' + safeEsc(isSelected ? 'all' : c.id) + '">' +
            '<span class="fin-cat-swatch" style="--fin-dot:' + safeEsc(c.dot || c.color) + '"></span>' +
            '<span class="fin-cat-info">' +
              '<span class="fin-cat-name">' + safeEsc(c.name) + '</span>' +
              '<span class="fin-cat-meta">' + safeEsc(metaText) + '</span>' +
            '</span>' +
          '</button>' +
          '<div class="fin-cat-right">' +
            '<div class="fin-cat-nums">' +
              '<span class="fin-cat-amount">' + safeEsc(fmtBRL(spent)) + '</span>' +
              '<span class="fin-cat-pct' + (overGoal ? ' is-over' : '') + '">' + safeEsc(pctText) + '</span>' +
            '</div>' +
            '<div class="fin-cat-actions">' +
              '<button type="button" class="fin-icon-btn" data-fin-edit-cat="' + safeEsc(c.id) + '" title="Editar categoria" aria-label="Editar categoria">' +
                safeIcon('pencil', 13) +
              '</button>' +
              (!c.system
                ? '<button type="button" class="fin-icon-btn fin-icon-btn--danger" data-fin-del-cat="' + safeEsc(c.id) + '" title="Excluir categoria" aria-label="Excluir categoria">' +
                    safeIcon('trash-2', 13) +
                  '</button>'
                : '') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="fin-cat-bar-bg">' +
          '<div class="fin-cat-bar-fill' + (overGoal ? ' is-over' : '') + '" style="width:' + barW.toFixed(1) + '%;--fin-c:' + safeEsc(c.light ? '#b8beca' : c.color) + ';--fin-s:' + safeEsc(c.light ? '#a5acb9' : c.stripe) + '"></div>' +
        '</div>' +
      '</div>';
    }).join('');

    return '<section class="card fin-section-card fin-cats-card">' +
      '<div class="fin-sec-head">' +
        '<div class="fin-sec-title-wrap">' +
          '<h2 class="fin-sec-title">Categorias</h2>' +
          '<span class="fin-sec-sub">Clique para filtrar os lançamentos</span>' +
        '</div>' +
        '<button type="button" class="fin-pill-btn" data-fin-add-cat>' +
          safeIcon('plus', 12) +
          '<span>Categoria</span>' +
        '</button>' +
      '</div>' +
      '<div class="fin-cat-list">' + rowsHtml + '</div>' +
    '</section>';
  }

  function renderExpensesCard(summary) {
    var cats = getCategories();
    var hasFilter = view.category !== 'all' || view.payment !== 'all' || view.query.trim() !== '';

    var chipsHtml = '<button type="button" class="fin-chip' + (view.category === 'all' ? ' is-active' : '') + '" data-fin-filter-cat="all">Todas</button>';
    for (var i = 0; i < cats.length; i++) {
      var c = cats[i];
      chipsHtml += '<button type="button" class="fin-chip' + (view.category === c.id ? ' is-active' : '') + '" data-fin-filter-cat="' + safeEsc(c.id) + '">' +
        '<span class="fin-dot" style="--fin-dot:' + safeEsc(c.dot || c.color) + '"></span>' +
        '<span>' + safeEsc(c.name) + '</span>' +
      '</button>';
    }
    if (hasFilter) {
      chipsHtml += '<button type="button" class="fin-chip fin-chip--clear" data-fin-clear-filters>Limpar filtros</button>';
    }

    var payOptions = '<option value="all"' + (view.payment === 'all' ? ' selected' : '') + '>Pagamento: Todos</option>';
    for (var p = 0; p < PAYMENTS.length; p++) {
      payOptions += '<option value="' + safeEsc(PAYMENTS[p]) + '"' + (view.payment === PAYMENTS[p] ? ' selected' : '') + '>' + safeEsc(PAYMENTS[p]) + '</option>';
    }

    return '<section class="card fin-section-card fin-expenses-card">' +
      '<div class="fin-sec-head">' +
        '<div class="fin-sec-title-wrap">' +
          '<h2 class="fin-sec-title">Gastos de ' + safeEsc(formatMonthName(summary.month)) + '</h2>' +
          '<span class="fin-sec-sub" data-fin-list-count>' + safeEsc(renderExpensesSubtitle(summary)) + '</span>' +
        '</div>' +
        '<button type="button" class="fin-pill-btn" data-fin-add>' +
          safeIcon('plus', 12) +
          '<span>Adicionar</span>' +
        '</button>' +
      '</div>' +

      '<div class="fin-toolbar">' +
        '<div class="fin-toolbar-top">' +
          '<div class="fin-search-wrap">' +
            '<span class="fin-search-ico">' + safeIcon('search', 14) + '</span>' +
            '<input type="search" class="fin-search-input" data-fin-search value="' + safeEsc(view.query) + '" placeholder="Buscar gasto, categoria ou observação..." aria-label="Buscar gastos">' +
          '</div>' +
          '<select class="fin-select" data-fin-filter-pay aria-label="Filtrar por forma de pagamento">' + payOptions + '</select>' +
          '<select class="fin-select" data-fin-sort aria-label="Ordenar gastos">' +
            '<option value="date-desc"' + (view.sort === 'date-desc' ? ' selected' : '') + '>Mais recentes</option>' +
            '<option value="date-asc"' + (view.sort === 'date-asc' ? ' selected' : '') + '>Mais antigos</option>' +
            '<option value="amount-desc"' + (view.sort === 'amount-desc' ? ' selected' : '') + '>Maior valor</option>' +
            '<option value="amount-asc"' + (view.sort === 'amount-asc' ? ' selected' : '') + '>Menor valor</option>' +
          '</select>' +
        '</div>' +
        '<div class="fin-chips">' + chipsHtml + '</div>' +
      '</div>' +

      '<div class="fin-list-wrap" data-fin-list-wrap>' +
        renderExpensesListHtml(summary) +
      '</div>' +
    '</section>';
  }

  function page() {
    var ym = activeMonthKey();
    var curYm = currentMonthKey();
    var summary = summarizeMonth(ym);

    return '<div class="fin-page">' +
      '<header class="fin-head">' +
        '<div class="fin-head-left">' +
          '<span class="fin-eyebrow">Controle pessoal</span>' +
          '<h1 class="fin-title">Finanças</h1>' +
        '</div>' +
        '<div class="fin-head-controls">' +
          '<div class="fin-month-nav" role="group" aria-label="Selecionar mês">' +
            '<button type="button" class="fin-month-btn" data-fin-month-prev title="Mês anterior" aria-label="Mês anterior">' +
              safeIcon('chevron-left', 16) +
            '</button>' +
            '<button type="button" class="fin-month-label" data-fin-month-today title="' + (ym === curYm ? 'Mês atual' : 'Voltar para o mês atual') + '">' +
              (ym === curYm ? '<span class="fin-month-dot"></span>' : '') +
              '<span>' + safeEsc(formatMonthTitle(ym)) + '</span>' +
            '</button>' +
            '<button type="button" class="fin-month-btn" data-fin-month-next title="Próximo mês" aria-label="Próximo mês">' +
              safeIcon('chevron-right', 16) +
            '</button>' +
          '</div>' +
          '<button type="button" class="fin-btn-secondary" data-fin-edit-budget>' +
            safeIcon('sliders-horizontal', 14) +
            '<span>Orçamento</span>' +
          '</button>' +
          '<button type="button" class="primary fin-add-primary" data-fin-add>' +
            safeIcon('plus', 15) +
            '<span>Novo gasto</span>' +
          '</button>' +
        '</div>' +
      '</header>' +

      '<div class="fin-summary-grid">' +
        renderOverviewCard(summary) +
        renderHistoryCard(ym) +
      '</div>' +

      '<div class="fin-main-grid">' +
        renderCategoriesCard(summary) +
        renderExpensesCard(summary) +
      '</div>' +
    '</div>';
  }

  /* =========================================================
     MODAIS — GASTO, ORÇAMENTO E CATEGORIAS
     ========================================================= */

  function openExpenseModal(existing, presetCategory, errorMsg) {
    ensureData();
    var cats = getCategories();
    var isEdit = !!(existing && existing.id);
    var defaultDate = existing && existing.date
      ? existing.date
      : (activeMonthKey() === currentMonthKey()
          ? (typeof today === 'function' ? today() : '2026-12-15')
          : activeMonthKey() + '-01');

    var selectedCat = existing && existing.category
      ? getCategory(existing.category).id
      : (presetCategory && presetCategory !== 'all' ? getCategory(presetCategory).id : cats[0].id);

    var selectedPay = (existing && existing.payment) || 'Pix';
    var amountStr = existing && existing.amount != null
      ? (typeof existing.amount === 'number' ? fmtNumBR(existing.amount, 2) : String(existing.amount))
      : '';

    var catOptions = cats.map(function (c) {
      return '<option value="' + safeEsc(c.id) + '"' + (c.id === selectedCat ? ' selected' : '') + '>' + safeEsc(c.name) + '</option>';
    }).join('');

    var payOptions = PAYMENTS.map(function (p) {
      return '<option value="' + safeEsc(p) + '"' + (p === selectedPay ? ' selected' : '') + '>' + safeEsc(p) + '</option>';
    }).join('');

    var fieldsHtml =
      (errorMsg ? '<div class="fin-form-err">' + safeEsc(errorMsg) + '</div>' : '') +
      '<label>Descrição' +
        '<input type="text" name="title" required maxlength="80" placeholder="Ex.: Supermercado da semana" value="' + safeEsc(existing ? existing.title : '') + '">' +
      '</label>' +
      '<div class="fin-form-row">' +
        '<label>Valor (R$)' +
          '<input type="text" name="amount" inputmode="decimal" required placeholder="0,00" value="' + safeEsc(amountStr) + '">' +
        '</label>' +
        '<label>Data' +
          '<input type="date" name="date" required value="' + safeEsc(defaultDate) + '">' +
        '</label>' +
      '</div>' +
      '<div class="fin-form-row">' +
        '<label>Categoria' +
          '<select name="category">' + catOptions + '</select>' +
        '</label>' +
        '<label>Pagamento' +
          '<select name="payment">' + payOptions + '</select>' +
        '</label>' +
      '</div>' +
      '<label>Observação (opcional)' +
        '<input type="text" name="note" maxlength="140" placeholder="Ex.: Cartão final 4820" value="' + safeEsc(existing ? existing.note || '' : '') + '">' +
      '</label>';

    modal(
      isEdit ? 'Editar gasto' : 'Novo gasto',
      fieldsHtml,
      function (data) {
        var title = String(data.title || '').trim();
        var amt = parseMoney(data.amount);
        var date = String(data.date || '').trim() || defaultDate;
        var catId = getCategory(data.category).id;
        var pay = String(data.payment || 'Pix').trim() || 'Pix';
        var note = String(data.note || '').trim();

        if (!title || !isFinite(amt) || amt <= 0) {
          openExpenseModal(
            {
              id: isEdit ? existing.id : null,
              title: title,
              amount: data.amount,
              date: date,
              category: catId,
              payment: pay,
              note: note
            },
            catId,
            !title ? 'Informe uma descrição para o gasto.' : 'Informe um valor válido maior que zero.'
          );
          return;
        }

        ensureData();
        if (isEdit) {
          for (var i = 0; i < db.expenses.length; i++) {
            if (db.expenses[i].id === existing.id) {
              db.expenses[i].title = title;
              db.expenses[i].amount = amt;
              db.expenses[i].date = date;
              db.expenses[i].category = catId;
              db.expenses[i].payment = pay;
              db.expenses[i].note = note;
              break;
            }
          }
        } else {
          db.expenses.unshift({
            id: makeId('exp'),
            title: title,
            amount: amt,
            date: date,
            category: catId,
            payment: pay,
            note: note
          });
        }

        if (view.month) {
          var newYm = date.slice(0, 7);
          if (newYm && /^\d{4}-\d{2}$/.test(newYm)) {
            view.month = newYm;
          }
        }
        save();
      },
      isEdit ? 'Salvar alterações' : 'Adicionar gasto'
    );
  }

  function openBudgetModal(errorMsg) {
    ensureData();
    var ym = activeMonthKey();
    var currentVal = getBudgetForMonth(ym);
    var hasCustomMonth = !!(db.financeBudgets && typeof db.financeBudgets[ym] === 'number');

    var fieldsHtml =
      (errorMsg ? '<div class="fin-form-err">' + safeEsc(errorMsg) + '</div>' : '') +
      '<label>Orçamento mensal (R$)' +
        '<input type="text" name="budget" inputmode="decimal" required placeholder="5.450,00" value="' + safeEsc(fmtNumBR(currentVal, 2)) + '">' +
      '</label>' +
      '<label>Aplicar em' +
        '<select name="scope">' +
          '<option value="default"' + (!hasCustomMonth ? ' selected' : '') + '>Padrão para todos os meses</option>' +
          '<option value="month"' + (hasCustomMonth ? ' selected' : '') + '>Somente em ' + safeEsc(formatMonthTitle(ym)) + '</option>' +
        '</select>' +
      '</label>' +
      '<div class="fin-form-hint">O card Gastos do mês e a linha de meta do histórico acompanham este valor.</div>';

    modal(
      'Definir orçamento',
      fieldsHtml,
      function (data) {
        var val = parseMoney(data.budget);
        if (!isFinite(val) || val <= 0) {
          openBudgetModal('Informe um orçamento válido maior que zero.');
          return;
        }
        ensureData();
        if (data.scope === 'month') {
          db.financeBudgets[ym] = val;
        } else {
          db.financeBudget = val;
          if (db.financeBudgets && db.financeBudgets[ym] != null) {
            delete db.financeBudgets[ym];
          }
        }
        save();
      },
      'Salvar orçamento'
    );
  }

  function findSwatch(colorHex) {
    for (var i = 0; i < SWATCHES.length; i++) {
      if (SWATCHES[i].color.toLowerCase() === String(colorHex || '').toLowerCase()) {
        return SWATCHES[i];
      }
    }
    return SWATCHES[0];
  }

  function openCategoryModal(existing, errorMsg) {
    ensureData();
    var isEdit = !!(existing && existing.id);
    var pickedColor = existing && existing.color ? existing.color : SWATCHES[3].color;
    var budgetStr = existing && existing.budget > 0 ? fmtNumBR(existing.budget, 2) : '';

    var swatchesHtml = SWATCHES.map(function (sw) {
      var picked = sw.color.toLowerCase() === pickedColor.toLowerCase();
      return '<button type="button" class="fin-swatch-btn' + (picked ? ' is-picked' : '') + '" ' +
        'style="--fin-sw:' + safeEsc(sw.dot) + '" ' +
        'data-fin-pick-color="' + safeEsc(sw.color) + '" ' +
        'title="' + safeEsc(sw.label) + '" aria-label="Cor ' + safeEsc(sw.label) + '">' +
        (picked ? safeIcon('check', 13) : '') +
      '</button>';
    }).join('');

    var fieldsHtml =
      (errorMsg ? '<div class="fin-form-err">' + safeEsc(errorMsg) + '</div>' : '') +
      '<label>Nome da categoria' +
        '<input type="text" name="name" required maxlength="32" placeholder="Ex.: Transporte, Lazer, Estudos" value="' + safeEsc(existing ? existing.name : '') + '">' +
      '</label>' +
      '<label>Meta mensal da categoria (R$, opcional)' +
        '<input type="text" name="budget" inputmode="decimal" placeholder="Ex.: 600,00" value="' + safeEsc(budgetStr) + '">' +
      '</label>' +
      '<div class="fin-color-field">' +
        '<span class="fin-field-label">Cor da categoria</span>' +
        '<input type="hidden" name="color" value="' + safeEsc(pickedColor) + '" data-fin-color-input>' +
        '<div class="fin-swatches">' + swatchesHtml + '</div>' +
      '</div>';

    modal(
      isEdit ? 'Editar categoria' : 'Nova categoria',
      fieldsHtml,
      function (data) {
        var name = String(data.name || '').trim();
        var rawBudget = String(data.budget || '').trim();
        var goal = rawBudget ? parseMoney(rawBudget) : 0;
        var sw = findSwatch(data.color || pickedColor);

        if (!name) {
          openCategoryModal(existing, 'Informe um nome para a categoria.');
          return;
        }
        if (rawBudget && (!isFinite(goal) || goal < 0)) {
          openCategoryModal(existing, 'Informe uma meta válida ou deixe o campo em branco.');
          return;
        }

        ensureData();
        if (isEdit) {
          for (var i = 0; i < db.financeCategories.length; i++) {
            if (db.financeCategories[i].id === existing.id) {
              db.financeCategories[i].name = name;
              db.financeCategories[i].budget = goal;
              db.financeCategories[i].color = sw.color;
              db.financeCategories[i].stripe = sw.stripe;
              db.financeCategories[i].dot = sw.dot;
              db.financeCategories[i].light = !!sw.light;
              break;
            }
          }
        } else {
          db.financeCategories.push({
            id: makeId('cat'),
            name: name,
            color: sw.color,
            stripe: sw.stripe,
            dot: sw.dot,
            budget: goal,
            system: false,
            light: !!sw.light
          });
        }
        save();
      },
      isEdit ? 'Salvar categoria' : 'Criar categoria'
    );
  }

  function add(presetCategory) {
    if (route === 'home') {
      view.month = currentMonthKey();
      view.category = 'all';
    }
    openExpenseModal(null, presetCategory || (view.category !== 'all' ? view.category : null));
  }

  /* =========================================================
     DELEGAÇÃO DE EVENTOS (data-fin-*)
     ========================================================= */

  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest(
      '[data-fin-add], [data-fin-go], [data-fin-month-prev], [data-fin-month-next], ' +
      '[data-fin-month-today], [data-fin-select-month], [data-fin-edit-budget], ' +
      '[data-fin-edit-expense], [data-fin-del-expense], [data-fin-filter-cat], ' +
      '[data-fin-clear-filters], [data-fin-add-cat], [data-fin-edit-cat], ' +
      '[data-fin-del-cat], [data-fin-pick-color]'
    ) : null;

    if (!el) return;

    if (el.hasAttribute('data-fin-add')) {
      ev.preventDefault();
      add(el.getAttribute('data-fin-cat'));
      return;
    }

    if (el.hasAttribute('data-fin-go')) {
      ev.preventDefault();
      var catTarget = el.getAttribute('data-fin-go') || 'all';
      view.month = currentMonthKey();
      view.category = catTarget;
      view.query = '';
      if (typeof go === 'function') go('finance');
      return;
    }

    if (el.hasAttribute('data-fin-month-prev')) {
      ev.preventDefault();
      view.month = shiftMonthKey(activeMonthKey(), -1);
      if (typeof render === 'function') render();
      return;
    }

    if (el.hasAttribute('data-fin-month-next')) {
      ev.preventDefault();
      view.month = shiftMonthKey(activeMonthKey(), 1);
      if (typeof render === 'function') render();
      return;
    }

    if (el.hasAttribute('data-fin-month-today')) {
      ev.preventDefault();
      view.month = currentMonthKey();
      if (typeof render === 'function') render();
      return;
    }

    if (el.hasAttribute('data-fin-select-month')) {
      ev.preventDefault();
      var ym = el.getAttribute('data-fin-select-month');
      if (ym && /^\d{4}-\d{2}$/.test(ym)) {
        view.month = ym;
        if (typeof render === 'function') render();
      }
      return;
    }

    if (el.hasAttribute('data-fin-edit-budget')) {
      ev.preventDefault();
      openBudgetModal();
      return;
    }

    if (el.hasAttribute('data-fin-edit-expense')) {
      ev.preventDefault();
      var editId = el.getAttribute('data-fin-edit-expense');
      ensureData();
      var found = null;
      for (var i = 0; i < db.expenses.length; i++) {
        if (db.expenses[i].id === editId) {
          found = db.expenses[i];
          break;
        }
      }
      if (found) openExpenseModal(found);
      return;
    }

    if (el.hasAttribute('data-fin-del-expense')) {
      ev.preventDefault();
      var delId = el.getAttribute('data-fin-del-expense');
      ensureData();
      var target = null;
      for (var j = 0; j < db.expenses.length; j++) {
        if (db.expenses[j].id === delId) {
          target = db.expenses[j];
          break;
        }
      }
      if (!target) return;
      var msg = 'Deseja excluir "' + target.title + '" (' + fmtBRL(target.amount) + ')? Esta ação não pode ser desfeita.';
      confirmAction('Excluir gasto', msg, function () {
        ensureData();
        db.expenses = db.expenses.filter(function (item) { return item.id !== delId; });
        save();
      });
      return;
    }

    if (el.hasAttribute('data-fin-filter-cat')) {
      ev.preventDefault();
      view.category = el.getAttribute('data-fin-filter-cat') || 'all';
      if (typeof render === 'function') render();
      return;
    }

    if (el.hasAttribute('data-fin-clear-filters')) {
      ev.preventDefault();
      view.category = 'all';
      view.payment = 'all';
      view.query = '';
      if (typeof render === 'function') render();
      return;
    }

    if (el.hasAttribute('data-fin-add-cat')) {
      ev.preventDefault();
      openCategoryModal(null);
      return;
    }

    if (el.hasAttribute('data-fin-edit-cat')) {
      ev.preventDefault();
      var catId = el.getAttribute('data-fin-edit-cat');
      var cat = getCategory(catId);
      if (cat) openCategoryModal(cat);
      return;
    }

    if (el.hasAttribute('data-fin-del-cat')) {
      ev.preventDefault();
      var rmCatId = el.getAttribute('data-fin-del-cat');
      var rmCat = getCategory(rmCatId);
      if (!rmCat || rmCat.system) return;
      confirmAction(
        'Excluir categoria',
        'Deseja excluir a categoria "' + rmCat.name + '"? Os gastos vinculados serão movidos para "Outros".',
        function () {
          ensureData();
          for (var k = 0; k < db.expenses.length; k++) {
            if (db.expenses[k].category === rmCatId) {
              db.expenses[k].category = 'other';
            }
          }
          db.financeCategories = db.financeCategories.filter(function (c) { return c.id !== rmCatId; });
          if (view.category === rmCatId) view.category = 'all';
          save();
        }
      );
      return;
    }

    if (el.hasAttribute('data-fin-pick-color')) {
      ev.preventDefault();
      var hex = el.getAttribute('data-fin-pick-color');
      var wrap = el.closest('.fin-swatches');
      var form = el.closest('form');
      if (form) {
        var input = form.querySelector('[data-fin-color-input]');
        if (input) input.value = hex;
      }
      if (wrap) {
        var btns = wrap.querySelectorAll('[data-fin-pick-color]');
        for (var b = 0; b < btns.length; b++) {
          var isMe = btns[b] === el;
          btns[b].classList.toggle('is-picked', isMe);
          btns[b].innerHTML = isMe ? safeIcon('check', 13) : '';
        }
      }
    }
  });

  document.addEventListener('change', function (ev) {
    var el = ev.target;
    if (!el || !el.matches) return;

    if (el.matches('[data-fin-filter-pay]')) {
      view.payment = el.value || 'all';
      if (typeof render === 'function') render();
      return;
    }

    if (el.matches('[data-fin-sort]')) {
      view.sort = el.value || 'date-desc';
      if (typeof render === 'function') render();
    }
  });

  document.addEventListener('input', function (ev) {
    var el = ev.target;
    if (!el || !el.matches || !el.matches('[data-fin-search]')) return;

    view.query = el.value || '';
    var summary = summarizeMonth(activeMonthKey());
    var listWrap = document.querySelector('[data-fin-list-wrap]');
    var countEl = document.querySelector('[data-fin-list-count]');
    if (listWrap) listWrap.innerHTML = renderExpensesListHtml(summary);
    if (countEl) countEl.textContent = renderExpensesSubtitle(summary);
  });

  window.Finance = {
    seed: seed,
    card: card,
    page: page,
    add: add
  };
})();
