// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Match Day's theme and small helpers, shared by every widget in the pack.
var MD = (function () {
  var root = document.documentElement;
  function theme(f) {
    var ang = Math.max(0, Math.min(20, f.slant == null ? 12 : +f.slant));
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--ang', ang + 'deg');
    set('--s', String(Math.max(0.8, Math.min(1.3, (+f.textSize || 100) / 100))));
    set('--po', String(Math.max(0.4, Math.min(1, (f.plateOpacity == null ? 90 : +f.plateOpacity) / 100))));
    set('--ac', f.accent || '#C6FF3D');
    set('--ca', f.teamAColour || f.homeColor || '#FF6B2C');
    set('--cb', f.teamBColour || f.awayColor || '#22D3EE');
  }
  Kit.onFields(theme);

  // text that steps down in size (to about 60%) before it is cut with an ellipsis
  function textWidth(el) {
    var r = document.createRange();
    r.selectNodeContents(el);
    return r.getBoundingClientRect().width;
  }
  var fitted = [];
  function fit(el, min) {
    if (fitted.indexOf(el) < 0) fitted.push(el);
    el.style.fontSize = '';
    var size = parseFloat(getComputedStyle(el).fontSize), lo = size * (min || 0.6);
    while (textWidth(el) > el.clientWidth - 1 && size > lo) {
      size -= 1;
      el.style.fontSize = size + 'px';
    }
  }
  // the fonts load after the first fit: fit again once they have
  function refit() { fitted.forEach(function (el) { fit(el); }); }
  if (document.fonts) {
    if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', refit);
    if (document.fonts.ready) document.fonts.ready.then(refit);
  }

  // the stand-in emblems of the design: a shield for team A, a ring with a wave for team B
  function emblem(side, colour, size) {
    var s = size || 62;
    var body = side === 'b'
      ? '<circle cx="32" cy="32" r="28" fill="#0A0F1E"/><path d="M14 36c6-8 12 8 18 0s12 8 18 0" stroke="' + colour + '" stroke-width="6" fill="none"/>'
      : '<path d="M32 4l24 14v28L32 60 8 46V18z" fill="#0A0F1E"/><path d="M20 38l12-14 12 14" stroke="' + colour + '" stroke-width="6" fill="none"/>';
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 64 64" aria-hidden="true" style="flex:none">' + body + '</svg>';
  }
  // a picked logo file if there is one, else the stand-in
  function logo(src, side, colour, size) {
    var s = size || 62;
    if (src) return '<img alt="" src="' + Kit.esc(lightair.file(src)) + '" style="width:' + s + 'px;height:' + s + 'px;object-fit:contain;flex:none">';
    return emblem(side, colour, s);
  }

  var NAMES = ['#7DE9FA', '#D8FF7A', '#FFB08A', '#C9B6FF', '#FF9EB8', '#FFD27A'];
  function nameColour(n) {
    var s = String(n || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }
  function months(text) {
    var m = /(\d+)\s*months?/i.exec(String(text || ''));
    return m ? m[1] : '';
  }
  function num(n) { return Math.round(+n || 0).toLocaleString('en-US'); }
  // the tag and the value an event shows in a list
  function tag(e) {
    var k = Kit.kind(e);
    return { follow: 'FOLLOW', sub: 'SUB', paid: 'GIFT', cheer: 'BITS', raid: 'RAID', redeem: 'REDEEM' }[k] || '';
  }
  function value(e) {
    var k = Kit.kind(e);
    if (k === 'sub') { var mo = months(Kit.amount(e) || e.headline); return mo ? mo + ' mo' : ''; }
    if (k === 'paid') return Kit.amount(e);
    if (k === 'cheer') return e.paid && e.paid.amount != null ? num(e.paid.amount) : Kit.amount(e);
    if (k === 'raid') return String((e.kind && e.kind.viewers) || 0);
    if (k === 'redeem') return e.paid && e.paid.amount ? num(e.paid.amount) : '';
    return '';
  }
  // is a value money or bits (shown in the accent) rather than a count (muted)
  function hot(e) { var k = Kit.kind(e); return k === 'paid' || k === 'cheer'; }
  // the lines of a long-text setting
  function lines(text) {
    return String(text || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
  }
  return { fit: fit, emblem: emblem, logo: logo, nameColour: nameColour, months: months, num: num, tag: tag, value: value, hot: hot, lines: lines };
})();

// Match Day scoreboard (a skin of Lightair's scoreboard): team blocks with names and logos, the
// score of each, the round, the round clock and the series pips. Lightair keeps the score, round
// and clock in storage (the buttons); the series score is kept here.
var el = function (id) { return document.getElementById(id); };
var last = {};
var board = el('board');

function need(f) { return Math.max(1, Math.ceil((+f.bestOf || 3) / 2)); }

function clockMs(f) {
  var len = Math.max(0, +f.roundSeconds || 0) * 1000;
  var run = Kit.get('clockRunning', false) && Kit.get('clockSince', 0) ? Date.now() - Kit.get('clockSince', 0) : 0;
  var used = (+Kit.get('clockUsed', 0) || 0) + run;
  return { ms: len > 0 ? len - used : used, len: len };
}

function setScore(id, v, animate) {
  var node = el(id);
  if (last[id] === v) return;
  var first = last[id] === undefined;
  last[id] = v;
  var reduce = document.documentElement.classList.contains('reduce-motion');
  if (first || !animate || reduce) { node.textContent = v; MD.fit(node, 0.5); return; }
  node.classList.remove('flip');
  void node.offsetWidth;
  node.classList.add('flip');
  setTimeout(function () { node.textContent = v; MD.fit(node, 0.5); }, 90);
}

function team(id, side, f) {
  var name = side === 'a' ? f.homeName : f.awayName;
  var colour = side === 'a' ? f.homeColor || '#FF6B2C' : f.awayColor || '#22D3EE';
  var logo = side === 'a' ? f.homeLogo : f.awayLogo;
  var key = (name || '') + '|' + colour + '|' + (logo || '');
  var node = el(id);
  if (node.getAttribute('data-k') === key) return;
  node.setAttribute('data-k', key);
  var mark = MD.logo(logo, side, colour, 62);
  var label = '<span class="disp name">' + Kit.esc(name || '') + '</span>';
  node.innerHTML = side === 'a' ? mark + label : label + mark;
  MD.fit(node.querySelector('.name'), 0.6);
}

function pips(f) {
  var n = need(f), a = Math.min(n, +Kit.get('seriesA', 0) || 0), b = Math.min(n, +Kit.get('seriesB', 0) || 0), h = '', i;
  for (i = 0; i < n; i++) h += '<span class="pip" style="' + (i < a ? 'background:var(--ca)' : '') + '"></span>';
  h += '<span class="pip gap"></span>';
  for (i = 0; i < n; i++) h += '<span class="pip" style="' + (i < b ? 'background:var(--cb)' : '') + '"></span>';
  el('pips').innerHTML = h;
}

function mmss(ms) {
  var s = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
}

function tick() {
  var f = Kit.fields(), c = el('clk');
  if (f.showClock === false) { c.style.display = 'none'; return; }
  c.style.display = '';
  var t = clockMs(f);
  c.textContent = mmss(t.ms);
  c.classList.toggle('out', t.len > 0 && t.ms <= 0);
}

function draw() {
  var f = Kit.fields();
  team('ta', 'a', f);
  team('tb', 'b', f);
  setScore('sa', String(Kit.get('home', 0)), true);
  setScore('sb', String(Kit.get('away', 0)), true);
  el('rl').textContent = (f.periodLabel || 'Round') + ' ' + Kit.get('period', 1);
  pips(f);
  tick();
}

lightair.on('button', function (name) {
  var f = Kit.fields(), n = need(f);
  var clamp = function (v) { return Math.max(0, Math.min(n, v)); };
  var a = +Kit.get('seriesA', 0) || 0, b = +Kit.get('seriesB', 0) || 0;
  if (name === 'seriesAUp') Kit.put('seriesA', clamp(a + 1));
  else if (name === 'seriesADown') Kit.put('seriesA', clamp(a - 1));
  else if (name === 'seriesBUp') Kit.put('seriesB', clamp(b + 1));
  else if (name === 'seriesBDown') Kit.put('seriesB', clamp(b - 1));
  else if (name === 'seriesReset') { Kit.put('seriesA', 0); Kit.put('seriesB', 0); }
  else return;
  draw();
});
Kit.onFields(draw);
lightair.on('storage', draw);
lightair.on('load', function () { draw(); board.classList.add('on'); });
setInterval(tick, 250);
