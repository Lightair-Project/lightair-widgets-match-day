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

// Match Day chat: each message on its own slanted plate, newest at the bottom, with a role tag.
var list = document.getElementById('list');

function shown(e, f) {
  if (Kit.kind(e) !== 'message' || !e.user) return false;
  if (f.hideCommands !== false && /^\s*!/.test(e.text || '')) return false;
  var hidden = String(f.hideUsers || '').toLowerCase().split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  return hidden.indexOf(Kit.name(e).toLowerCase()) < 0 && hidden.indexOf((e.user.login || '').toLowerCase()) < 0;
}

var TAGS = { host: 'HOST', mod: 'MOD', vip: 'VIP', sub: 'SUB' };

function build(e, f) {
  var d = document.createElement('div');
  d.className = 'cm';
  d.dataset.id = e.native_id || e.id;
  d.dataset.user = e.user.id;
  var b = f.showBadges !== false ? Kit.badge(e) : '';
  var host = b === 'host';
  var head = '';
  if (f.showPlatform !== false && e.platform) head += '<span class="pf" style="--ico:url(\'' + Kit.esc(Kit.icon(e.platform)) + '\')"></span>';
  if (b) head += '<span class="tg"' + (host ? ' style="background:var(--ac);color:#0A0F1E"' : '') + '>' + TAGS[b] + '</span>';
  var col = host ? 'var(--ac)' : MD.nameColour(Kit.name(e));
  d.innerHTML = '<div class="r">' + head + '<span class="n" style="color:' + col + '">' + Kit.esc(Kit.name(e)) + '</span></div><div class="t">' + Kit.message(e, '1.3em') + '</div>';
  return d;
}

// keep to the setting, and drop the oldest while the column is taller than the widget
function trim() {
  var max = Math.max(1, +Kit.fields().maxMessages || 8);
  while (list.children.length > max) list.removeChild(list.firstChild);
  while (list.children.length > 1 && list.scrollHeight > list.clientHeight) list.removeChild(list.firstChild);
}

function add(e, animate) {
  var f = Kit.fields();
  if (!shown(e, f)) return;
  var d = build(e, f);
  if (animate) d.classList.add('new');
  list.appendChild(d);
  trim();
  var life = +f.lifetime || 0;
  if (life > 0) {
    setTimeout(function () {
      d.classList.add('gone');
      setTimeout(function () { d.remove(); }, 220);
    }, life * 1000);
  }
}

function remove(e) {
  var k = e.kind || {};
  Array.prototype.slice.call(list.children).forEach(function (d) {
    if ((k.native_id && d.dataset.id === k.native_id) || (k.user_id && d.dataset.user === k.user_id)) d.remove();
  });
}

lightair.on('load', function (api) {
  list.innerHTML = '';
  if (!(+Kit.fields().lifetime > 0)) (api.recents || []).forEach(function (e) { add(e, false); });
});
lightair.on('event', function (e) {
  if (Kit.kind(e) === 'deletion') remove(e);
  else add(e, true);
});
