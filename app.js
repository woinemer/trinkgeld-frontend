// Oberfläche der Trinkgeld-App. Statische Seite, spricht per fetch mit der Apps-Script-API.
// Jede Berechtigung wird auf dem Server geprüft; die Oberfläche blendet nur aus, was man ohnehin nicht darf.
(function () {
  'use strict';

  var TG = window.TG, KONFIG = window.TG_KONFIG || {};
  var RANG = { user: 1, admin: 2, superadmin: 3 };
  var ROLLEN = { user: 'User', admin: 'Admin', superadmin: 'Superadmin' };
  var MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  var STATUS = { entwurf: 'Entwurf', geprueft: 'geprüft', freigegeben: 'freigegeben' };

  var zustand = { token: null, benutzer: null };
  try { zustand.token = sessionStorage.getItem('tg_token'); } catch (e) { /* ohne Speicher: Anmeldung gilt bis zum Neuladen */ }

  // ------------------------------------------------------------ Hell/Dunkel: folgt dem Gerät, per Knopf umschaltbar
  var wurzel = document.documentElement;
  function istDunkel() {
    var t = wurzel.getAttribute('data-thema');
    if (t) return t === 'dunkel';
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }
  try { var gemerkt = localStorage.getItem('tg_thema'); if (gemerkt === 'hell' || gemerkt === 'dunkel') wurzel.setAttribute('data-thema', gemerkt); } catch (e) { /* ohne Speicher gilt die Geräteeinstellung */ }
  function themaKnopf() {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'thema';
    function beschrifte() { b.textContent = istDunkel() ? '☀ Hell' : '☾ Dunkel'; b.setAttribute('aria-label', istDunkel() ? 'Auf helle Ansicht umschalten' : 'Auf dunkle Ansicht umschalten'); }
    b.addEventListener('click', function () {
      var neu = istDunkel() ? 'hell' : 'dunkel';
      wurzel.setAttribute('data-thema', neu);
      try { localStorage.setItem('tg_thema', neu); } catch (e) { /* egal */ }
      beschrifte();
    });
    beschrifte();
    return b;
  }

  // ------------------------------------------------------------ DOM-Hilfen (kein innerHTML, alles als Text)
  function h(tag, props) {
    var el = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      var v = props[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'required') el[k] = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) haenge(el, arguments[i]);
    return el;
  }
  function haenge(el, kind) {
    if (kind === null || kind === undefined || kind === false) return;
    if (Array.isArray(kind)) { kind.forEach(function (k) { haenge(el, k); }); return; }
    el.appendChild(typeof kind === 'string' || typeof kind === 'number' ? document.createTextNode(String(kind)) : kind);
  }
  function leere(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  var zaehler = 0;
  function feld(titel, eingabe, hilfe) {
    var id = 'f' + (++zaehler);
    eingabe.id = id;
    return h('div', { class: 'feld' }, h('label', { for: id, text: titel }), eingabe, hilfe ? h('div', { class: 'klein leise', text: hilfe }) : null);
  }
  function auswahl(optionen, wert, leerText) {
    var s = h('select', {});
    if (leerText !== undefined) s.appendChild(h('option', { value: '', text: leerText }));
    optionen.forEach(function (o) { s.appendChild(h('option', { value: o[0], text: o[1], selected: String(o[0]) === String(wert) })); });
    return s;
  }
  function meldung(art, inhalt) { return h('div', { class: 'meldung ' + art, role: art === 'fehler' ? 'alert' : 'status' }, inhalt); }
  function kl(k) { return k ? (((k.zahl ? 'zahl ' : '') + (k.klasse || '')).trim() || null) : null; }
  function tabelle(kopf, zeilen, fuss) {
    return h('div', { class: 'tabelle-rahmen' }, h('table', {},
      h('thead', {}, h('tr', {}, kopf.map(function (k) { return h('th', { class: kl(k), text: k.t }); }))),
      h('tbody', {}, zeilen.map(function (z) {
        return h('tr', {}, z.map(function (w, i) { return h('td', { class: kl(kopf[i]) }, w); }));
      })),
      // fuss: eine Summenzeile oder mehrere (Liste von Zeilen)
      fuss ? h('tfoot', {}, (Array.isArray(fuss[0]) ? fuss : [fuss]).map(function (f) {
        return h('tr', {}, f.map(function (w, i) { return h('td', { class: kl(kopf[i]) }, w); }));
      })) : null));
  }

  // ------------------------------------------------------------ Formatierung
  function tausender(s) { return s.replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function euro(cent) {
    var neg = cent < 0; cent = Math.abs(cent);
    var c = cent % 100;
    return (neg ? '−' : '') + tausender(String(Math.floor(cent / 100))) + ',' + (c < 10 ? '0' : '') + c + ' €';
  }
  function euroB(bruch, stellen) {
    var t = TG.Bruch.von(bruch).durch(100).alsText(stellen === undefined ? 2 : stellen).replace('-', '−');
    var teile = t.split(',');
    return tausender(teile[0]) + (teile[1] ? ',' + teile[1] : '') + ' €';
  }
  function zahlB(bruch, stellen) { return TG.Bruch.von(bruch).alsText(stellen).replace('-', '−'); }
  function std(min) { return TG.Zeit.textAusMinuten(min); }
  function prozent(bp) { return String(bp / 100).replace('.', ',') + ' %'; }
  function monatName(m) { return MONATE[parseInt(m.slice(5), 10) - 1] + ' ' + m.slice(0, 4); }
  function zeit(ms) {
    if (!ms) return '';
    return new Date(ms).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
  }
  function aktuellerMonat() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  function vormonat() { var d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  // "14.385,22" -> 1438522. Gibt null zurück, wenn es kein Betrag ist.
  function centAusText(t) {
    t = String(t).trim().replace(/\s|€/g, '');
    var m = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(t);
    if (!m) return null;
    var cent = parseInt(m[1].replace(/\./g, ''), 10) * 100 + (m[2] ? parseInt((m[2] + '0').slice(0, 2), 10) : 0);
    return Number.isSafeInteger(cent) ? cent : null;
  }
  // "40:00", "-1:30", "8" -> Minuten
  function minutenAusEingabe(t, mitVorzeichen) {
    t = String(t).trim().replace('−', '-');
    var neg = false;
    if (t.charAt(0) === '-' || t.charAt(0) === '+') { neg = t.charAt(0) === '-'; t = t.slice(1); }
    if (neg && !mitVorzeichen) return null;
    if (/^\d{1,4}$/.test(t)) t += ':00';
    var m = TG.Zeit.minutenAusText(t);
    return m === null ? null : (neg ? -m : m);
  }

  // ------------------------------------------------------------ API
  function ApiFehler(f) { this.code = f.code; this.message = f.text; this.daten = f.daten; }
  ApiFehler.prototype = Object.create(Error.prototype);

  // Nach Änderungen an einer Abrechnung liefert der Server den neuen Stand gleich mit; baueMonat holt ihn hier ab.
  var mitgeliefert = null;
  function api(aktion, daten) {
    var danach = (daten && typeof daten.monat === 'string' && aktion !== 'abrechnungLies' && aktion !== 'abrechnungAnlegen' && aktion !== 'stammdatenLies')
      ? { aktion: 'abrechnungLies', daten: { monat: daten.monat } } : undefined;
    if (aktion === 'abrechnungLies' && mitgeliefert && mitgeliefert.monat === daten.monat && Date.now() - mitgeliefert.zeit < 4000) {
      var fertig = mitgeliefert.daten; mitgeliefert = null;
      return Promise.resolve(fertig);
    }
    mitgeliefert = null;
    if (!KONFIG.apiUrl) return Promise.reject(new ApiFehler({ code: 'konfig', text: 'Die Adresse der API fehlt in config.js.' }));
    return fetch(KONFIG.apiUrl, {
      method: 'POST', redirect: 'follow', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // vermeidet die CORS-Voranfrage bei Apps Script
      body: JSON.stringify({ aktion: aktion, daten: daten || {}, token: zustand.token, danach: danach })
    }).then(function (r) {
      if (!r.ok) throw new ApiFehler({ code: 'netz', text: 'Der Server antwortet nicht (' + r.status + ').' });
      return r.json();
    }, function () {
      throw new ApiFehler({ code: 'netz', text: 'Keine Verbindung zum Server.' });
    }).then(function (j) {
      if (j.ok) {
        if (danach && j.danach) mitgeliefert = { monat: danach.daten.monat, daten: j.danach, zeit: Date.now() };
        return j.daten;
      }
      if (j.fehler.code === 'nicht_angemeldet' && zustand.token) { vergissAnmeldung(); zeige(); }
      throw new ApiFehler(j.fehler);
    });
  }
  function merkeAnmeldung(token, benutzer) {
    zustand.token = token; zustand.benutzer = benutzer;
    try { sessionStorage.setItem('tg_token', token); } catch (e) { /* egal */ }
  }
  function vergissAnmeldung() {
    zustand.token = null; zustand.benutzer = null;
    try { sessionStorage.removeItem('tg_token'); } catch (e) { /* egal */ }
  }
  function darf(rolle) { return zustand.benutzer && RANG[zustand.benutzer.rolle] >= RANG[rolle]; }

  // Knopf, der während des Aufrufs gesperrt ist und Fehler in "ziel" anzeigt
  function knopf(text, klasse, ziel, tun) {
    var b = h('button', { type: 'button', class: klasse || null, text: text });
    b.addEventListener('click', function () {
      if (ziel) leere(ziel);
      b.disabled = true;
      Promise.resolve().then(tun).catch(function (e) {
        if (ziel) ziel.appendChild(meldung('fehler', e.message || 'Unbekannter Fehler.'));
        else window.alert(e.message);
      }).then(function () { b.disabled = false; });
    });
    return b;
  }
  function formular(ziel, tun, kinder) {
    var f = h('form', { novalidate: true }, kinder);
    f.addEventListener('submit', function (ev) {
      ev.preventDefault();
      leere(ziel);
      var knoepfe = f.querySelectorAll('button');
      knoepfe.forEach(function (b) { b.disabled = true; });
      Promise.resolve().then(tun).catch(function (e) { ziel.appendChild(meldung('fehler', e.message || 'Unbekannter Fehler.')); })
        .then(function () { knoepfe.forEach(function (b) { b.disabled = false; }); });
    });
    return f;
  }
  function dialog(titel, baue) {
    var d = h('dialog', {});
    var zu = function () { d.close(); d.remove(); };
    var fehler = h('div', {});
    d.appendChild(h('h2', { text: titel }));
    d.appendChild(baue(zu, fehler));
    d.addEventListener('cancel', function () { d.remove(); });
    document.body.appendChild(d);
    d.showModal();
    return d;
  }

  // ------------------------------------------------------------ Rahmen und Wegweiser
  var app = document.getElementById('app');

  function rahmen(inhalt, schmal) {
    leere(app);
    document.body.className = zustand.benutzer ? '' : 'dunkel';
    if (zustand.benutzer) {
      var weg = location.hash.replace(/^#\/?/, '').split('/')[0];
      var eintrag = function (ziel, text) { return h('a', { href: '#/' + ziel, class: (weg === ziel || (ziel === '' && weg === 'monat')) ? 'aktiv' : null, text: text }); };
      app.appendChild(h('header', { class: 'kopf' }, h('div', { class: 'innen' },
        h('span', { class: 'marke' }, KONFIG.logo ? h('img', { class: 'logo', src: KONFIG.logo, alt: '' }) : null, 'Trinkgeld · ' + (KONFIG.betrieb || '')),
        h('nav', {}, eintrag('', 'Abrechnungen'), darf('admin') ? eintrag('mitarbeiter', 'Mitarbeiter') : null,
          darf('superadmin') ? [eintrag('einstellungen', 'Einstellungen'), eintrag('benutzer', 'Benutzer'), eintrag('protokoll', 'Protokoll')] : null,
          eintrag('konto', 'Konto')),
        h('span', { class: 'wer', text: zustand.benutzer.name + ' (' + ROLLEN[zustand.benutzer.rolle] + ')' }), themaKnopf())));
    }
    // auf den Seiten ohne Anmeldung steht das Logo über der Karte auf dunklem Grund
    var main = h('main', { class: schmal ? 'schmal' : null },
      (!zustand.benutzer && KONFIG.logo) ? h('img', { class: 'logo', src: KONFIG.logo, alt: KONFIG.betrieb || '' }) : null, inhalt, zustand.benutzer ? null : h('div', { class: 'thema-zeile' }, themaKnopf()));
    app.appendChild(main);
    return main;
  }
  function ladeSeite(titel) { return rahmen([h('h1', { text: titel }), h('p', { class: 'leise', text: 'Wird geladen …' })]); }
  function fehlerSeite(titel, e) { rahmen([h('h1', { text: titel }), meldung('fehler', e.message)]); }

  var SEITEN = {};
  function zeige() {
    var hash = location.hash.replace(/^#\/?/, '');
    var teile = hash.split('?')[0].split('/');
    if (teile[0] === 'passwort') return seitePasswortSetzen(hash);
    if (teile[0] === 'vergessen') return seiteVergessen();
    if (!zustand.token) return seiteAnmelden();
    if (!zustand.benutzer) {
      rahmen(h('p', { class: 'lade', text: 'Wird geladen …' }));
      return api('ich').then(function (d) { zustand.benutzer = d.benutzer; zeige(); }, function (e) {
        if (e.code !== 'nicht_angemeldet') rahmen(meldung('fehler', e.message), true);
      });
    }
    var seite = SEITEN[teile[0]] || SEITEN[''];
    seite(teile.slice(1));
  }
  window.addEventListener('hashchange', zeige);

  // ------------------------------------------------------------ Anmeldung
  function seiteAnmelden() {
    var fehler = h('div', {});
    var email = h('input', { type: 'email', autocomplete: 'username', required: true });
    var pw = h('input', { type: 'password', autocomplete: 'current-password', required: true });
    rahmen(h('div', { class: 'karte' },
      h('h1', { text: 'Trinkgeld' }), h('p', { class: 'leise', text: KONFIG.betrieb || '' }),
      formular(fehler, function () {
        return api('anmelden', { email: email.value, passwort: pw.value }).then(function (d) {
          merkeAnmeldung(d.token, d.benutzer);
          zeige();
        });
      }, [fehler, feld('E-Mail', email), feld('Passwort', pw),
        h('div', { class: 'knoepfe' }, h('button', { type: 'submit', class: 'haupt', text: 'Anmelden' })),
        h('p', { class: 'klein' }, h('a', { href: '#/vergessen', text: 'Passwort vergessen?' }))])), true);
    email.focus();
  }

  function seiteVergessen() {
    var fehler = h('div', {});
    var email = h('input', { type: 'email', autocomplete: 'username', required: true });
    var karte = h('div', { class: 'karte' });
    karte.appendChild(h('h1', { text: 'Passwort vergessen' }));
    karte.appendChild(formular(fehler, function () {
      return api('passwortVergessen', { email: email.value }).then(function () {
        leere(karte);
        karte.appendChild(h('h1', { text: 'Passwort vergessen' }));
        karte.appendChild(meldung('info', 'Wenn es zu dieser Adresse ein Konto gibt, ist jetzt eine Mail mit einem Link unterwegs. Der Link gilt 1 Stunde.'));
        karte.appendChild(h('p', {}, h('a', { href: '#/', text: 'Zur Anmeldung' })));
      });
    }, [fehler, feld('E-Mail', email),
      h('div', { class: 'knoepfe' }, h('button', { type: 'submit', class: 'haupt', text: 'Link schicken' })),
      h('p', { class: 'klein' }, h('a', { href: '#/', text: 'Zurück zur Anmeldung' }))]));
    rahmen(karte, true);
  }

  var linkToken = null;
  function seitePasswortSetzen(hash) {
    var m = /[?&]token=([0-9a-f]+)/.exec(hash);
    if (m) {
      linkToken = m[1];
      // Token aus Adresszeile und Verlauf nehmen
      history.replaceState(null, '', location.pathname + '#/passwort');
    }
    vergissAnmeldung();
    var fehler = h('div', {});
    var pw1 = h('input', { type: 'password', autocomplete: 'new-password', required: true });
    var pw2 = h('input', { type: 'password', autocomplete: 'new-password', required: true });
    var karte = h('div', { class: 'karte' }, h('h1', { text: 'Passwort festlegen' }));
    if (!linkToken) {
      karte.appendChild(meldung('fehler', 'Der Link ist unvollständig. Bitte den Link aus der Mail noch einmal öffnen.'));
      karte.appendChild(h('p', {}, h('a', { href: '#/', text: 'Zur Anmeldung' })));
    } else {
      karte.appendChild(formular(fehler, function () {
        if (pw1.value !== pw2.value) throw new Error('Die beiden Passwörter sind nicht gleich.');
        return api('passwortSetzen', { token: linkToken, passwort: pw1.value }).then(function () {
          linkToken = null;
          leere(karte);
          karte.appendChild(h('h1', { text: 'Passwort festgelegt' }));
          karte.appendChild(meldung('gut', 'Das Passwort ist gespeichert. Du kannst dich jetzt anmelden.'));
          karte.appendChild(h('p', {}, h('a', { href: '#/', text: 'Zur Anmeldung' })));
        });
      }, [fehler, feld('Neues Passwort', pw1, 'Mindestens 12 Zeichen. Am besten ein Satz oder ein Passwort aus dem Passwortmanager.'),
        feld('Passwort wiederholen', pw2),
        h('div', { class: 'knoepfe' }, h('button', { type: 'submit', class: 'haupt', text: 'Speichern' }))]));
    }
    rahmen(karte, true);
  }

  SEITEN.konto = function () {
    var fehler = h('div', {}), alt = h('input', { type: 'password', autocomplete: 'current-password' });
    var pw1 = h('input', { type: 'password', autocomplete: 'new-password' }), pw2 = h('input', { type: 'password', autocomplete: 'new-password' });
    var aus = h('div', {});
    rahmen([h('h1', { text: 'Konto' }),
      h('div', { class: 'karte' }, h('p', {}, zustand.benutzer.name + ' · ' + zustand.benutzer.email + ' · ' + ROLLEN[zustand.benutzer.rolle]), aus,
        h('div', { class: 'knoepfe' }, knopf('Abmelden', '', aus, function () {
          return api('abmelden').catch(function () {}).then(function () { vergissAnmeldung(); location.hash = '#/'; zeige(); });
        }))),
      h('div', { class: 'karte' }, h('h2', { text: 'Passwort ändern' }), formular(fehler, function () {
        if (pw1.value !== pw2.value) throw new Error('Die beiden neuen Passwörter sind nicht gleich.');
        return api('passwortAendern', { altesPasswort: alt.value, neuesPasswort: pw1.value }).then(function (d) {
          merkeAnmeldung(d.token, zustand.benutzer);
          alt.value = pw1.value = pw2.value = '';
          fehler.appendChild(meldung('gut', 'Das Passwort ist geändert. Andere Sitzungen wurden beendet.'));
        });
      }, [fehler, feld('Bisheriges Passwort', alt), feld('Neues Passwort', pw1, 'Mindestens 12 Zeichen.'), feld('Neues Passwort wiederholen', pw2),
        h('div', { class: 'knoepfe' }, h('button', { type: 'submit', class: 'haupt', text: 'Passwort ändern' }))]))]);
  };

  // ------------------------------------------------------------ Übersicht
  SEITEN[''] = function () {
    ladeSeite('Abrechnungen');
    api('abrechnungListe').then(function (d) {
      var fehler = h('div', {});
      var monat = h('input', { type: 'month', value: vormonat(), required: true });
      rahmen([h('h1', { text: 'Abrechnungen' }),
        h('div', { class: 'karte' }, h('h2', { text: 'Neuen Monat anlegen' }), formular(fehler, function () {
          return api('abrechnungAnlegen', { monat: monat.value }).then(function (r) { location.hash = '#/monat/' + r.monat; });
        }, [fehler, h('div', { class: 'reihe' }, feld('Monat', monat),
          h('div', { class: 'fest' }, h('button', { type: 'submit', class: 'haupt', text: 'Anlegen' })))])),
        h('div', { class: 'karte' }, h('h2', { text: 'Vorhandene Monate' }),
          d.abrechnungen.length ? tabelle([{ t: 'Monat' }, { t: 'Status' }, { t: 'Trinkgeld', zahl: true }, { t: 'erstellt von' }, { t: 'freigegeben von' }],
            d.abrechnungen.map(function (a) {
              return [h('a', { href: '#/monat/' + a.monat, text: monatName(a.monat) }), h('span', { class: 'marke-status ' + a.status, text: STATUS[a.status] }),
                a.gesamtsummeCent === null ? '–' : euro(a.gesamtsummeCent), a.erstelltVon, a.freigegebenVon || '–'];
            })) : h('p', { class: 'leise', text: 'Noch keine Abrechnung angelegt.' }))]);
    }, function (e) { fehlerSeite('Abrechnungen', e); });
  };

  // ------------------------------------------------------------ Monat
  SEITEN.monat = function (teile) {
    var monat = teile[0];
    if (!/^\d{4}-\d{2}$/.test(monat || '')) { location.hash = '#/'; return; }
    var titel = 'Trinkgeld ' + monatName(monat);
    ladeSeite(titel);
    api('abrechnungLies', { monat: monat }).then(function (d) { baueMonat(monat, d); }, function (e) { fehlerSeite(titel, e); });
  };

  function schritt(nr, titel, zustandKlasse, inhalt) {
    return h('section', { class: 'karte ' + (zustandKlasse || '') },
      h('div', { class: 'schritt-kopf' }, h('span', { class: 'nummer', text: String(nr) }), h('h2', { text: titel })), inhalt);
  }

  function baueMonat(monat, d) {
    var neu = function () { return api('abrechnungLies', { monat: monat }).then(function (x) { baueMonat(monat, x); }); };
    var k = d.kopf, offen = k.status !== 'freigegeben', erg = d.ergebnis;
    var teile = [];
    teile.push(h('p', { class: 'klein' }, h('a', { href: '#/', text: '← alle Abrechnungen' })));
    teile.push(h('h1', {}, 'Trinkgeld ' + monatName(monat) + ' ', h('span', { class: 'marke-status ' + k.status, text: STATUS[k.status] })));
    teile.push(h('p', { class: 'leise klein', text: 'erstellt von ' + k.erstelltVonName + ' am ' + zeit(k.erstelltAm) +
      (k.geprueftVonName ? ' · geprüft von ' + k.geprueftVonName + ' am ' + zeit(k.geprueftAm) : '') +
      (k.freigegebenVonName ? ' · freigegeben von ' + k.freigegebenVonName + ' am ' + zeit(k.freigegebenAm) : '') }));
    if (!offen) teile.push(meldung('info', 'Dieser Monat ist freigegeben und gesperrt. Angezeigt wird der gespeicherte Stand von der Freigabe.'));
    (k.verlauf || []).forEach(function (v) {
      teile.push(meldung('warn', 'Am ' + zeit(v.zeit) + ' von ' + v.vonName + ' wieder geöffnet. Begründung: ' + v.begruendung));
    });

    // ---- 1 Export
    var f1 = h('div', {});
    var datei = h('input', { type: 'file', accept: '.xlsx,.xls' });
    var s1 = [f1];
    if (d.import) {
      s1.push(h('p', {}, 'Export eingelesen: ' + d.import.zeilen + ' Zeilen aus ' + d.import.quelle +
        (d.import.handbearbeitet ? ' (von Hand bearbeitete Datei)' : '') + '.'));
      if (d.import.warnungen.length) {
        s1.push(meldung('warn', [h('strong', { text: d.import.warnungen.length + ' Auffälligkeit(en) im Export. Nichts wurde korrigiert:' }),
          h('ul', {}, d.import.warnungen.map(function (w) { return h('li', { text: w.text }); }))]));
      }
    }
    if (offen) {
      s1.push(feld(d.import ? 'Anderen Export hochladen (ersetzt den bisherigen)' : 'Stundenexport des Monats (XLSX)', datei));
      s1.push(h('div', { class: 'knoepfe' }, knopf('Hochladen', d.import ? '' : 'haupt', f1, function () {
        if (!datei.files || !datei.files[0]) throw new Error('Bitte zuerst eine Datei auswählen.');
        return datei.files[0].arrayBuffer().then(function (puffer) {
          var wb = window.XLSX.read(puffer, { type: 'array' });
          var tab = TG.Import.blattZuTabelle(wb.Sheets[wb.SheetNames[0]], window.XLSX);
          TG.Import.lese(tab);   // schon hier prüfen: klare Meldung, bevor etwas gesendet wird
          return api('importHochladen', { monat: monat, tabelle: tab });
        }).then(neu);
      })));
    }
    teile.push(schritt(1, 'Stundenexport', d.import ? 'erledigt' : 'offen', s1));

    // ---- 2 Summe: eingetippt oder, im Tagesmodus, aus der Tagesliste
    var tagesAn = !!(d.zusatz.tagesTrinkgeld && d.zusatz.tagesTrinkgeld.aktiv), s2 = [];
    if (tagesAn) {
      s2.push(h('p', {}, 'Gesamtsumme aus der Tagesliste: ', h('strong', { text: euro(k.summeAusTagenCent) }),
        d.zusatz.sonderlisten.length ? h('span', { class: 'leise', text: ' (ohne die Tage der eigenen Listen)' }) : null));
    } else if (offen) {
      var f2 = h('div', {});
      var summe = h('input', { type: 'text', inputmode: 'decimal', value: k.gesamtsummeCent === null ? '' : euro(k.gesamtsummeCent).replace(' €', ''), placeholder: 'z. B. 14.385,22' });
      s2.push(formular(f2, function () {
        var cent = centAusText(summe.value);
        if (cent === null || cent <= 0) throw new Error('Bitte einen Betrag in Euro eingeben, z. B. 14.385,22.');
        return api('summeSetzen', { monat: monat, gesamtsummeCent: cent }).then(neu);
      }, [f2, h('div', { class: 'reihe' }, feld('Gezählte Summe in Euro', summe),
        h('div', { class: 'fest' }, h('button', { type: 'submit', class: k.gesamtsummeCent === null ? 'haupt' : null, text: 'Speichern' })))]));
    } else {
      s2.push(h('p', { text: k.gesamtsummeCent === null ? '–' : euro(k.gesamtsummeCent) }));
    }
    if (offen || d.zusatz.tagesTrinkgeld) s2.push(baueTagesliste(monat, d, offen, neu));
    teile.push(schritt(2, 'Gesamtsumme Trinkgeld', (tagesAn || k.gesamtsummeCent !== null) ? 'erledigt' : (d.import ? 'offen' : ''), s2));

    if (d.import && (offen || d.zusatz.sonderlisten.length || d.zusatz.topfZuschlaege.length)) teile.push(baueZusaetze(monat, d, offen, neu));

    if (!erg) {
      teile.push(meldung('info', d.grund || 'Es fehlen noch Angaben.'));
      rahmen(teile);
      return;
    }

    // ---- 3 Klärung
    var abt = {}, ma = {};
    d.stammdaten.einstellungen.abteilungen.forEach(function (a) { abt[a.id] = a; });
    d.stammdaten.mitarbeiter.forEach(function (m) { ma[m.id] = m; });
    var unbekannt = (erg.fehler.filter(function (x) { return x.code === 'unbekannte_mitarbeiter'; })[0] || {}).mitarbeiter || [];
    var andere = erg.fehler.filter(function (x) { return x.code !== 'unbekannte_mitarbeiter'; });
    if (!erg.ok || d.vorschlaege.length) {
      var s3 = [];
      if (andere.length) {
        s3.push(meldung('fehler', [h('strong', { text: 'Die Berechnung ist gestoppt:' }),
          h('ul', {}, andere.map(function (x) { return h('li', { text: x.text }); }))]));
        s3.push(baueZuordnen(monat, andere, d, neu));
      }
      // Was schon vorgeschlagen ist, wird nicht noch einmal abgefragt
      var vorgeschlagen = {};
      d.vorschlaege.forEach(function (v) { vorgeschlagen[v.personalNr] = true; });
      var nochOffen = unbekannt.filter(function (u) { return !vorgeschlagen[u.personalNr]; });
      if (nochOffen.length && offen) s3.push(baueEinordnen(monat, nochOffen, d, abt, neu));
      if (d.vorschlaege.length) s3.push(baueVorschlaege(monat, d, abt, ma, neu));
      teile.push(schritt(3, 'Klären', 'offen', s3));
    }
    if (!erg.ok) { rahmen(teile); return; }

    // ---- 4 Ergebnis: zuerst, was in die Taschen kommt; die Rechnung dahinter steht aufklappbar darunter
    var kt = erg.kontrolle;
    // ältere gespeicherte Stände kennen das Feld noch nicht
    if (typeof kt.minutenDifferenz !== 'number') kt.minutenDifferenz = kt.minutenVerteilung - kt.minutenExport;
    var s4 = [];
    var pruefOk = kt.pruefungen.every(function (p) { return p.ok; });
    if (!pruefOk) s4.push(meldung('fehler', 'Eine Kontrollsumme stimmt nicht. Bitte nicht auszahlen.'));
    erg.warnungen.forEach(function (w) { s4.push(meldung('warn', w.text)); });
    s4.push(h('div', { class: 'kennzahlen gross' },
      kennzahl('Zu verteilen', euro(kt.zuVerteilenCent)),
      kennzahl('In die Taschen', euro(kt.summeAuszahlungCent), 'tasche'),
      kt.zuschussBetriebCent ? kennzahl('Zuschuss Betrieb', euro(kt.zuschussBetriebCent)) : kennzahl('Rest Trinkgeld', euro(kt.restTrinkgeldCent)),
      kennzahl('Abzüge', euro(kt.summeAbzuegeCent)),
      kennzahl('Kontrollsummen', pruefOk ? '✓ stimmen' : '✗ Fehler', pruefOk ? 'gut' : 'schlecht')));

    s4.push(h('div', { class: 'kontrollzeilen' },
      h('div', {}, h('strong', { text: 'Trinkgeld: ' }), euro(kt.zuVerteilenCent) + ' zu verteilen = ' + euro(kt.summeAuszahlungCent) + ' in die Taschen + ' + euro(kt.summeAbzuegeCent) + ' Abzüge' +
        (kt.zuschussBetriebCent ? ' − ' + euro(kt.zuschussBetriebCent) + ' Zuschuss Betrieb' : ' + ' + euro(kt.restTrinkgeldCent) + ' Rest') + (pruefOk ? ' ✓' : ' ✗')),
      h('div', {}, h('strong', { text: 'Stunden: ' }), std(kt.minutenExport) + ' laut Export ' + (kt.minutenDifferenz < 0 ? '− ' : '+ ') + std(Math.abs(kt.minutenDifferenz || 0)) + ' durch Regeln = ' + std(kt.minutenVerteilung) + ' in der Verteilung' + (pruefOk ? ' ✓' : ' ✗'))));
    var gruppen = taschenGruppen(erg, abt, ma);
    s4.push(h('h3', { text: 'In die Taschen' }));
    gruppen.forEach(function (g) {
      s4.push(h('h4', { class: 'gruppe' }, g.abteilung.name, h('span', { class: 'leise', text: ' · ' + g.personen.length + ' Personen · ' + euro(g.summeCent) })));
      s4.push(tabelle([{ t: 'Name' }, { t: 'Stunden', zahl: true }, { t: 'Trinkgeld exakt', zahl: true, klasse: 'neben' }, { t: 'gerundet', zahl: true, klasse: 'neben' }, { t: 'Abzug', zahl: true }, { t: 'In die Tasche', zahl: true, klasse: 'tasche' }, { t: '' }],
        g.personen.map(function (x) {
          var p = x.p, urlaub = p.sonderzeitTage && p.sonderzeitTage.Urlaub;
          return [[p.name, x.hinweise.map(function (t) { return h('span', { class: 'hinweis', text: t }); })],
            std(x.minuten), euroB(p.betragExaktCent, 2), euro(p.gerundetCent), p.abzugCent ? euro(p.abzugCent) : '–', euro(p.auszahlungCent),
            offen ? h('button', { type: 'button', class: 'mini', text: 'Ändern', onclick: function () { dialogPerson(monat, p, d, abt, urlaub, neu); } }) : null];
        }), ['Summe ' + g.abteilung.name, std(g.minuten), '', euro(g.gerundetCent), g.abzugCent ? euro(g.abzugCent) : '–', euro(g.summeCent), '']));
    });
    if (offen && darf('admin')) {
      var ohne = d.stammdaten.mitarbeiter.filter(function (m) { return m.aktiv && !erg.personen.some(function (p) { return p.mitarbeiterId === m.id; }); });
      if (ohne.length) {
        var wahl = auswahl(ohne.map(function (m) { return [m.id, m.name]; }), '', '– Person wählen –');
        s4.push(h('div', { class: 'reihe' }, feld('Person ohne Stunden im Export ergänzen (manueller Zuschlag)', wahl),
          h('div', { class: 'fest' }, h('button', { type: 'button', text: 'Stunden eintragen', onclick: function () {
            if (!wahl.value) return;
            var m = ma[wahl.value];
            dialogPerson(monat, { mitarbeiterId: m.id, name: m.name, abzugCent: 0, abzugKommentar: '' }, d, abt, 0, neu);
          } }))));
      }
    }

    // ---- Details: die Rechnung dahinter
    var det = [];
    det.push(h('div', { class: 'kennzahlen' },
      kennzahl(erg.tagesmodus ? 'Trinkgeld Monat (aus Tagesliste)' : 'Trinkgeld Monat', euro(kt.gesamtsummeCent)),
      kt.summeSonderlistenCent ? kennzahl('Sonderlisten', euro(kt.summeSonderlistenCent)) : null,
      kt.summeZuschlaegeCent ? kennzahl('Topf-Zuschläge', euro(kt.summeZuschlaegeCent)) : null,
      kennzahl('Summe der exakten Beträge', euroB(kt.summeExaktCent)),
      kennzahl('Summe gerundet', euro(kt.summeGerundetCent)),
      kennzahl('Stunden laut Export', std(kt.minutenExport)),
      kennzahl('Stunden in der Verteilung', std(kt.minutenVerteilung))));
    det.push(h('ul', { class: 'pruef' }, kt.pruefungen.map(function (p) { return h('li', { class: p.ok ? null : 'nein', text: p.name }); })));
    if (erg.hinweise.length) {
      det.push(meldung('info', [h('strong', { text: 'Hinweise:' }), h('ul', {}, erg.hinweise.map(function (x) { return h('li', { text: x.text }); }))]));
    }
    if (kt.differenzen.length) {
      det.push(h('h3', { text: 'Angewendete Regeln (erklären die Differenz zwischen Export und Verteilung)' }));
      det.push(tabelle([{ t: 'Name' }, { t: 'Abteilung' }, { t: 'Regel' }, { t: 'Stunden', zahl: true }], kt.differenzen.map(function (x) {
        return [x.name, abt[x.abteilung].name + (x.liste !== 'haupt' ? ' · ' + x.listeName : ''), x.text, (x.deltaMin > 0 ? '+' : '') + std(x.deltaMin).replace('-', '−')];
      })));
    }
    var abtTabelle = function (a) {
      var tg = a.tagesgenau === true;
      return tabelle([{ t: 'Name' }, { t: 'Std. Export', zahl: true }, { t: 'Std. gewertet', zahl: true }, { t: 'Stufe', zahl: true }, { t: 'bew. Std.', zahl: true }].concat(tg ? [{ t: 'Tagesfaktor', zahl: true }] : [], [{ t: 'Betrag exakt', zahl: true }]),
        a.zeilen.map(function (z) {
          return [[z.name, z.regeln.map(function (r) { return h('span', { class: 'hinweis', text: r.text }); })],
            std(z.minutenExport), std(z.minuten), z.faktorProzent + ' %', zahlB(TG.Bruch.von(z.bewerteteMinuten).durch(60), 2)].concat(tg ? [z.tagesfaktor === null ? '–' : zahlB(z.tagesfaktor, 4)] : [], [euroB(z.betragCent, 4)]);
        }), ['Summe', '', std(a.summeMinuten), '', zahlB(TG.Bruch.von(a.summeBewerteteMinuten).durch(60), 2)].concat(tg ? [''] : [], [euroB(a.summeBetragCent)]));
    };
    var abtTitel = function (a) {
      return a.name + ' · ' + prozent(a.anteilBp) + ' · Topf ' + euroB(a.topfCent) + (a.zuschlagCent ? ' (inkl. Zuschlag ' + euro(a.zuschlagCent) + ')' : '') + ' · ' + satzText(a);
    };
    erg.abteilungen.forEach(function (a) {
      det.push(h('h3', { text: abtTitel(a) }));
      det.push(tagesTeile(a));
      det.push(abtTabelle(a));
    });
    erg.sonderlisten.forEach(function (l) {
      det.push(h('h2', { class: 'zwischen', text: l.name + ' · ' + tageText(l.tage) + ' · ' + euro(l.gesamtsummeCent) }));
      l.abteilungen.forEach(function (a) {
        if (!a.zeilen.length) return;
        det.push(h('h3', { text: abtTitel(a) }));
        det.push(tagesTeile(a));
        det.push(abtTabelle(a));
      });
    });
    if (mitTagen(erg)) det.push(h('h3', { text: 'Tage' }), tageTabelle(erg));
    if (erg.festeAnteile.length) {
      det.push(h('h3', { text: 'Feste Anteile' }));
      det.push(tabelle([{ t: 'Name' }, { t: 'Liste' }, { t: 'Anteil', zahl: true }, { t: 'Betrag exakt', zahl: true }], erg.festeAnteile.map(function (x) {
        return [x.name, x.listeName, prozent(x.anteilBp), euroB(x.betragCent, 4)];
      })));
    }
    s4.push(h('details', { class: 'details-rechnung' }, h('summary', {}, h('strong', { text: 'Rechnung im Detail' }),
      h('span', { class: 'leise', text: ' · Töpfe, Stufen, bewertete Stunden, Regeln, Kontrollsummen' })), det));
    teile.push(schritt(d.vorschlaege.length ? 4 : 3, 'Ergebnis prüfen', 'erledigt', s4));

    // ---- 5 Freigabe
    var f5 = h('div', {}), s5 = [f5];
    if (k.status === 'entwurf') {
      var vierAugenAn = d.stammdaten.einstellungen.vierAugen !== false;
      s5.push(h('p', { text: vierAugenAn ? 'Wenn alles stimmt, markiert ein Admin die Abrechnung als geprüft. Danach gibt ein zweiter Admin sie frei (4-Augen-Prinzip). Ein Superadmin darf auch selbst freigeben.'
        : 'Wenn alles stimmt, markiert ein Admin die Abrechnung als geprüft und gibt sie danach frei. Das 4-Augen-Prinzip ist abgeschaltet.' }));
      if (darf('admin')) s5.push(h('div', { class: 'knoepfe' }, knopf('Als geprüft markieren', 'haupt', f5, function () { return api('abrechnungPruefen', { monat: monat }).then(neu); })));
    } else if (k.status === 'geprueft') {
      var ersteller = k.erstelltVon === zustand.benutzer.id;
      var vierAugen = d.stammdaten.einstellungen.vierAugen !== false;
      var selbst = ersteller && vierAugen && !darf('superadmin');
      s5.push(h('p', { text: selbst ? 'Du hast diese Abrechnung erstellt und kannst sie deshalb nicht selbst freigeben. Das muss ein anderer Admin oder ein Superadmin tun.'
        : (ersteller && vierAugen) ? 'Die Abrechnung ist geprüft. Du hast sie selbst erstellt; als Superadmin darfst du sie trotzdem freigeben. Das wird im Protokoll vermerkt. Mit der Freigabe wird der Monat gesperrt.'
          : (ersteller ? 'Die Abrechnung ist geprüft. Das 4-Augen-Prinzip ist abgeschaltet, du darfst sie selbst freigeben. Mit der Freigabe wird der Monat gesperrt.'
            : 'Die Abrechnung ist geprüft. Mit der Freigabe wird der Monat gesperrt.') }));
      if (darf('admin') && !selbst) s5.push(h('div', { class: 'knoepfe' }, knopf('Freigeben und sperren', 'haupt', f5, function () { return api('abrechnungFreigeben', { monat: monat }).then(neu, function (e) { return neu().then(function () { window.alert(e.message); }); }); })));
    } else if (darf('superadmin')) {
      var grund = h('input', { type: 'text', maxlength: '500' });
      s5.push(h('div', { class: 'reihe' }, feld('Begründung für das Wiederöffnen', grund),
        h('div', { class: 'fest' }, knopf('Wieder öffnen', 'gefahr', f5, function () { return api('abrechnungOeffnen', { monat: monat, begruendung: grund.value }).then(neu); }))));
    }
    s5.push(h('div', { class: 'knoepfe' },
      h('button', { type: 'button', text: 'Drucken / als PDF speichern', onclick: function () { window.print(); } }),
      knopf('XLSX für die Buchhaltung', '', f5, function () { return ladeXlsx(monat, d, abt, ma); })));
    if (offen) s5.push(h('p', { class: 'klein leise', text: 'Ausdruck und XLSX tragen den Vermerk „' + STATUS[k.status] + '“, solange der Monat nicht freigegeben ist.' }));
    teile.push(schritt(d.vorschlaege.length ? 5 : 4, 'Freigabe und Ausgabe', k.status === 'freigegeben' ? 'erledigt' : 'offen', s5));

    teile.push(baueDruck(monat, d, abt, ma));
    rahmen(teile);
  }

  var WOCHENTAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  function wochentag(iso) { return WOCHENTAGE[new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))).getUTCDay()]; }
  function datumText(iso) { return iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4); }

  // Trinkgeld je Tag: wahlweise hochladen; ein Admin schaltet die tagesgenaue Verteilung ein und aus
  function baueTagesliste(monat, d, offen, neu) {
    var tt = d.zusatz.tagesTrinkgeld || null, k = d.kopf, aus = h('div', {}), kinder = [];
    // Welche Abteilungen tagesgenau sind: aus den Stammdaten der Rechnung (bei freigegebenen Monaten der Stand der Freigabe),
    // sonst aus dem Kopf (kommt auch, wenn noch nicht gerechnet werden kann, z. B. ohne Monatssumme)
    var est = d.stammdaten ? d.stammdaten.einstellungen : null;
    var genau = est ? est.abteilungen.filter(function (a) { return a.aktiv && a.tagesgenau === true; }).map(function (a) { return a.name; })
      : (k.tagesgenauAbteilungen || null);
    var bekannt = genau !== null;
    if (!genau) genau = [];
    var namenGenau = genau.join(' und ');
    kinder.push(h('h3', { text: 'Trinkgeld je Tag (wahlweise)' }));
    kinder.push(h('p', { class: 'klein leise', text: 'Mit einer Liste des Trinkgelds jedes Tages lässt sich tagesgenau verteilen: ' +
      (genau.length ? 'In ' + namenGenau : 'In den Abteilungen, die in den Einstellungen als tagesgenau markiert sind,') +
      ' bekommt das Trinkgeld eines Tages nur, wer an diesem Tag dort gearbeitet hat, weiter nach Stunden × Stufe. Die Töpfe bleiben gleich: Jede Abteilung bekommt ihren Anteil an der Gesamtsumme. ' +
      'Passend ist der Kassenbericht mit den Tagen nebeneinander (die Zeile mit „Trinkgeld“ in der Bezeichnung zählt, der Gesamtbetrag wird geprüft) oder eine Liste mit den Spalten „Datum“ und „Trinkgeld“. Tage ohne Trinkgeld mit 0 eintragen.' }));
    if (tt) {
      var tage = Object.keys(tt.tage).sort(), inListe = {};
      d.zusatz.sonderlisten.forEach(function (l) { l.tage.forEach(function (t) { inListe[t] = l.name; }); });
      var ohneGenau = bekannt && !genau.length;
      kinder.push(h('p', {}, h('strong', { text: !tt.aktiv ? 'Tagesgenaue Verteilung ist aus. '
        : (ohneGenau ? 'Tagesliste ist eingeschaltet, verteilt wird aber nach Monatsstunden. ' : 'Tagesgenaue Verteilung ist eingeschaltet. ') }),
        'Tagesliste mit ' + tage.length + ' Tagen, Summe ' + euro(tt.summeCent) + (tt.datei ? ', Datei ' + tt.datei : '') +
        (tt.hochgeladenAm ? ', hochgeladen am ' + zeit(tt.hochgeladenAm) : '') + '.' +
        (tt.aktiv ? ' Gerechnet wird mit der Summe der Tagesliste.' : ' Gerechnet wird mit der Summe oben.')));
      // Ohne tagesgenaue Abteilung bringt die Tagesliste nur ihre Summe; das schon vor dem Einschalten sagen
      if (ohneGenau && offen) {
        kinder.push(meldung('warn', 'In den Einstellungen, die für ' + monatName(monat) + ' gelten, ist keine Abteilung als „tagesgenau“ markiert. ' +
          (tt.aktiv ? 'Deshalb kommt nur die Summe aus der Tagesliste; verteilt wird wie bisher nach Monatsstunden. ' : 'Eingeschaltet würde nur die Summe aus der Tagesliste übernommen; verteilt würde weiter nach Monatsstunden. ') +
          'Für eine tagesgenaue Verteilung unter „Einstellungen“ bei den Abteilungen „tagesgenau“ anhaken und mit „Änderung gilt ab Monat“ ' + monatName(monat) + ' speichern.'));
      } else if (ohneGenau && tt.aktiv) {
        // Gesperrter Monat: Stand der Freigabe, nichts mehr zu tun
        kinder.push(meldung('info', 'Bei der Freigabe war für ' + monatName(monat) + ' keine Abteilung als „tagesgenau“ markiert. Die Tagesliste hat nur die Summe geliefert; verteilt wurde nach Monatsstunden.'));
      }
      (tt.warnungen || []).forEach(function (w) { kinder.push(meldung('warn', w.text)); });
      // Monatsmodus: eingetippte Summen und Tagesliste getrennt; zeigen, wenn sie nicht zusammenpassen (z. B. Feiertag doppelt gezählt)
      if (!tt.aktiv && k.gesamtsummeCent !== null) {
        var sonder = d.zusatz.sonderlisten.reduce(function (x, l) { return x + (l.gesamtsummeCent || 0); }, 0);
        var eingetragen = k.gesamtsummeCent + sonder, diff = tt.summeCent - eingetragen;
        if (diff !== 0) {
          kinder.push(meldung('warn', 'Eingetragen ist ' + (d.zusatz.sonderlisten.length ? 'die Monatssumme ' + euro(k.gesamtsummeCent) + ' + Sonderlisten ' + euro(sonder) + ' = ' + euro(eingetragen)
            : 'die Monatssumme ' + euro(eingetragen)) + '. Die Tagesliste ergibt ' + euro(tt.summeCent) + ', also ' + euro(Math.abs(diff)) + (diff > 0 ? ' mehr' : ' weniger') + '. ' +
            'Ist die gezählte Summe bewusst anders, ist nichts zu tun; sonst prüfen, ob ein Tag doppelt oder gar nicht gezählt wird.'));
        }
      }
      kinder.push(h('details', { class: 'tage' }, h('summary', {}, 'Tage ansehen (' + tage.length + ')'),
        tabelle([{ t: 'Datum' }, { t: 'Tag' }, { t: 'Trinkgeld', zahl: true }, { t: '' }], tage.map(function (t) {
          return [datumText(t), wochentag(t), euro(tt.tage[t]), inListe[t] ? h('span', { class: 'hinweis', text: inListe[t] }) : ''];
        }), ['Summe', '', euro(tt.summeCent), ''])));
      if (offen) {
        var knoepfe = [];
        if (darf('admin')) {
          knoepfe.push(knopf(tt.aktiv ? 'Tagesgenaue Verteilung ausschalten' : 'Tagesgenau verteilen', tt.aktiv ? '' : 'haupt', aus, function () {
            // Vor dem Einschalten sagen, was sich ändert: die Summe kommt dann aus der Tagesliste
            if (!tt.aktiv) {
              var frage = [];
              if (ohneGenau) frage.push('Für ' + monatName(monat) + ' ist keine Abteilung als „tagesgenau“ markiert. Es würde nur die Summe aus der Tagesliste übernommen und weiter nach Monatsstunden verteilt.');
              if (k.gesamtsummeCent !== null && k.summeAusTagenCent !== null && k.summeAusTagenCent !== undefined && k.summeAusTagenCent !== k.gesamtsummeCent) {
                frage.push('Gerechnet wird dann mit der Summe der Tagesliste (' + euro(k.summeAusTagenCent) + ') statt der eingetragenen Monatssumme (' + euro(k.gesamtsummeCent) + '), ' +
                  euro(Math.abs(k.summeAusTagenCent - k.gesamtsummeCent)) + (k.summeAusTagenCent > k.gesamtsummeCent ? ' mehr.' : ' weniger.'));
              }
              if (frage.length && !window.confirm(frage.join('\n\n') + '\n\nTrotzdem einschalten?')) return null;
            }
            return api('tagesModusSetzen', { monat: monat, aktiv: !tt.aktiv }).then(neu);
          }));
        }
        if (!tt.aktiv && k.summeAusTagenCent > 0 && k.summeAusTagenCent !== k.gesamtsummeCent) {
          knoepfe.push(knopf('Summe aus der Tagesliste übernehmen (' + euro(k.summeAusTagenCent) + ')', '', aus, function () {
            // fehlende Tage, die nicht in einer Sonderliste stehen (Sonderlistentage gehören nie in die Monatssumme)
            var fehlen = [];
            (tt.warnungen || []).forEach(function (w) { if (w.code === 'tage_fehlen') fehlen = w.tage.filter(function (t) { return !inListe[t]; }); });
            if (!window.confirm('Monatssumme auf ' + euro(k.summeAusTagenCent) + ' setzen?' + (k.gesamtsummeCent !== null ? ' Bisher: ' + euro(k.gesamtsummeCent) + '.' : '') +
              (fehlen.length ? ' Achtung: Für ' + fehlen.length + ' Tag(e) steht in der Liste kein Betrag; sie fehlen in dieser Summe.' : ''))) return null;
            return api('summeSetzen', { monat: monat, gesamtsummeCent: k.summeAusTagenCent }).then(neu);
          }));
        }
        if (darf('admin')) {
          knoepfe.push(knopf('Tagesliste löschen', 'gefahr', aus, function () {
            if (!window.confirm('Tagesliste löschen?' + (tt.aktiv ? ' Die tagesgenaue Verteilung ist damit aus.' : ''))) return null;
            return api('tagesTrinkgeldLoeschen', { monat: monat }).then(neu);
          }));
        }
        if (knoepfe.length) kinder.push(h('div', { class: 'knoepfe' }, knoepfe));
        if (!darf('admin')) kinder.push(h('p', { class: 'klein leise', text: 'Ein- und ausschalten kann ein Admin.' }));
      }
    }
    if (offen) {
      var datei = h('input', { type: 'file', accept: '.xlsx,.xls,.csv,.txt' });
      kinder.push(feld(tt ? 'Andere Tagesliste hochladen (ersetzt die bisherige)' : 'Tagesliste (XLSX oder CSV)', datei));
      kinder.push(h('div', { class: 'knoepfe' }, knopf('Tagesliste hochladen', '', aus, function () {
        if (!datei.files || !datei.files[0]) throw new Error('Bitte zuerst eine Datei auswählen.');
        var f = datei.files[0];
        return f.arrayBuffer().then(function (puffer) {
          var wb = leseArbeitsmappe(puffer);
          var mitDaten = wb.SheetNames.filter(function (n) { var ws = wb.Sheets[n]; return ws && ws['!ref'] && TG.Import.blattZuTabelle(ws, window.XLSX).zeilen.some(function (z) {
            return z.some(function (c) { return (c.text !== null && String(c.text).trim() !== '') || c.zahl !== null; }); }); });
          if (!mitDaten.length) throw new Error('Die Datei ist leer.');
          if (mitDaten.length > 1) throw new Error('Die Datei hat mehrere Blätter mit Daten (' + mitDaten.join(', ') + '). Bitte nur das Blatt mit dem Trinkgeld je Tag hochladen.');
          var tab = TG.Import.blattZuTabelle(wb.Sheets[mitDaten[0]], window.XLSX);
          var imp = TG.Import.leseTagesliste(tab, monat);   // schon hier prüfen: klare Meldung, bevor etwas gesendet wird
          if (imp.monat !== monat) throw new Error(imp.monat ? 'Die Tagesliste ist für ' + monatName(imp.monat) + ', diese Abrechnung für ' + monatName(monat) + '.' : 'Die Tagesliste enthält mehrere Monate.');
          return api('tagesTrinkgeldHochladen', { monat: monat, tabelle: tab, datei: f.name });
        }).then(neu);
      })));
    }
    kinder.push(aus);
    return h('div', { class: 'tagesliste' }, kinder);
  }

  // Datei für die Tagesliste lesen. Textdateien immer als reinen Text (raw), auch wenn sie .xls heißen: sonst macht SheetJS
  // aus „65,00“ die Zahl 6500. Für echte Excel-Dateien ändert raw nichts. Excel (ZIP, altes Binärformat) und UTF-16 liest
  // SheetJS selbst; andere Textdateien vorher dekodieren: UTF-8, sonst Windows-1252 (so speichert Excel unter Windows CSV),
  // damit das €-Zeichen ankommt.
  function leseArbeitsmappe(puffer) {
    var b = new Uint8Array(puffer);
    var binaer = b.length > 1 && ((b[0] === 0x50 && b[1] === 0x4b) || (b[0] === 0xd0 && b[1] === 0xcf) || (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff));
    if (binaer || typeof TextDecoder === 'undefined') return window.XLSX.read(puffer, { type: 'array', raw: true });
    var text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { text = new TextDecoder('windows-1252').decode(b); }
    return window.XLSX.read(text, { type: 'string', raw: true });
  }

  function tageText(tage) { return tage.map(function (t) { return parseInt(t.slice(8), 10) + '.' + parseInt(t.slice(5, 7), 10) + '.'; }).join(', '); }
  // "25, 26" oder "25.12., 26.12." -> ['2025-12-25', '2025-12-26'] im Monat der Abrechnung
  function tageAusText(text, monat) {
    var aus = [];
    String(text).split(/[,;\s]+/).filter(Boolean).forEach(function (t) {
      var m = /^(\d{1,2})\.?(?:(\d{1,2})\.?)?$/.exec(t);
      if (!m) throw new Error('Tag nicht verstanden: „' + t + '“. Bitte Tage als Zahl eingeben, z. B. 25, 26.');
      if (m[2] && parseInt(m[2], 10) !== parseInt(monat.slice(5), 10)) throw new Error('Der Tag ' + t + ' liegt nicht in diesem Monat.');
      aus.push(monat + '-' + String(parseInt(m[1], 10)).padStart(2, '0'));
    });
    if (!aus.length) throw new Error('Bitte mindestens einen Tag angeben.');
    return aus;
  }
  // Betrag mit Vorzeichen in Cent, null wenn ungültig
  function centMitVorzeichen(t) {
    t = String(t).trim().replace('−', '-');
    var neg = t.charAt(0) === '-';
    var c = centAusText(t.replace(/^[+-]/, ''));
    return c === null ? null : (neg ? -c : c);
  }

  // Sonderlisten für einzelne Tage (z. B. Feiertage) und Zuschläge zu einzelnen Töpfen
  function baueZusaetze(monat, d, offen, neu) {
    var z = d.zusatz, est = d.stammdaten ? d.stammdaten.einstellungen : null, kinder = [], aus = h('div', {});
    var tl = z.tagesTrinkgeld || null, ttz = (tl && tl.aktiv) ? tl : null;   // Tagesmodus: Summe kommt aus der Tagesliste
    var aktiveAbt = est ? est.abteilungen.filter(function (a) { return a.aktiv; }) : [];
    kinder.push(h('h3', { text: 'Eigene Listen für einzelne Tage' }));
    kinder.push(h('p', { class: 'klein leise', text: 'Für Tage, deren Trinkgeld getrennt gezählt wird (z. B. Feiertage). Die Summe wird nur unter denen verteilt, die an diesen Tagen gearbeitet haben. Die Stunden dieser Tage zählen dann nicht in der Monatsliste, und die Summe gehört nicht in die Gesamtsumme oben.' }));
    z.sonderlisten.forEach(function (l) {
      var fName = h('input', { type: 'text', value: l.name, maxlength: '60', disabled: !offen });
      var fTage = h('input', { type: 'text', value: tageText(l.tage), disabled: !offen });
      var fSumme = h('input', { type: 'text', inputmode: 'decimal', value: l.gesamtsummeCent === null ? '' : euro(l.gesamtsummeCent).replace(' €', ''), placeholder: ttz ? 'aus der Tagesliste' : 'Summe fehlt noch', disabled: !offen });
      var ausTagen = tl ? l.tage.reduce(function (s, t) { return s + (tl.tage[t] || 0); }, 0) : null;
      var fAnteile = {};
      var anteilFelder = (darf('admin') && aktiveAbt.length) ? aktiveAbt.map(function (a) {
        var f = h('input', { type: 'text', inputmode: 'decimal', value: l.anteile ? String(l.anteile[a.id] / 100).replace('.', ',') : '', placeholder: String(a.anteilBp / 100).replace('.', ','), disabled: !offen });
        fAnteile[a.id] = f;
        return feld(a.name + ' %', f);
      }) : null;
      // Abweichende Stufen nur für diese Liste (Admin)
      var stZeilen = [], stBlock = null;
      if (darf('admin') && aktiveAbt.length && d.stammdaten) {
        var leute = d.stammdaten.mitarbeiter.filter(function (m) { return m.aktiv; }).sort(function (x, y) { return x.name.localeCompare(y.name, 'de'); });
        var nameVon = {}, stufeVon = {};
        leute.forEach(function (m) { nameVon[m.id] = m.name; stufeVon[m.id] = m.stufen || {}; });
        var stKoerper = h('div', {});
        var stZeile = function (mid, aid, wert) {
          var wer = auswahl(leute.map(function (m) { return [m.id, m.name]; }), mid, '– Person –');
          var wo = auswahl(aktiveAbt.map(function (a) { return [a.id, a.name]; }), aid, '– Abteilung –');
          var st = h('select', {});
          var fuelle = function (vorgabe) {
            leere(st);
            var a = aktiveAbt.filter(function (x) { return x.id === wo.value; })[0];
            var sonst = (wer.value && a) ? stufeVon[wer.value][a.id] : undefined;
            st.appendChild(h('option', { value: '', text: sonst !== undefined ? 'wie im Monat (' + sonst + ' %)' : '– Stufe –' }));
            (a ? a.stufen : []).forEach(function (x) { st.appendChild(h('option', { value: x, text: x + ' %', selected: String(x) === String(vorgabe) })); });
          };
          wer.addEventListener('change', function () { fuelle(st.value); });
          wo.addEventListener('change', function () { fuelle(''); });
          fuelle(wert);
          wer.disabled = wo.disabled = st.disabled = !offen;
          stZeilen.push({ wer: wer, wo: wo, st: st });
          stKoerper.appendChild(h('div', { class: 'reihe' }, feld('Person', wer), feld('Abteilung', wo), feld('Stufe in dieser Liste', st)));
        };
        Object.keys(l.stufen || {}).forEach(function (mid) { Object.keys(l.stufen[mid]).forEach(function (aid) { stZeile(mid, aid, l.stufen[mid][aid]); }); });
        stBlock = h('details', { open: stZeilen.length > 0 }, h('summary', {}, 'Abweichende Stufen für diese Liste' + (stZeilen.length ? ' (' + stZeilen.length + ')' : '')),
          h('p', { class: 'klein leise', text: 'Nur wenn jemand an diesen Tagen eine andere Stufe bekommt als im Monat. Zum Entfernen „wie im Monat“ wählen.' }), stKoerper,
          offen ? h('button', { type: 'button', class: 'mini', text: 'Person hinzufügen', onclick: function () { stZeile('', '', ''); } }) : null);
      }
      kinder.push(h('fieldset', { class: 'einordnen' }, h('legend', { text: l.name }),
        h('div', { class: 'reihe' }, feld('Name', fName), feld('Tage im Monat', fTage), feld('Gezählte Summe in Euro', fSumme, ttz ? 'Im Tagesmodus gilt die Summe dieser Tage aus der Tagesliste: ' + euro(ausTagen) + '. Das Feld darf leer bleiben.'
          : (tl ? 'Laut Tagesliste: ' + euro(ausTagen) + '.' : null))),
        anteilFelder ? [h('div', { class: 'reihe' }, anteilFelder), h('p', { class: 'klein leise', text: 'Aufteilung leer lassen = wie im Monat. Hat eine Abteilung an den Tagen niemanden, hier 0 eintragen und den Anteil einer anderen Abteilung geben.' })] : null,
        stBlock,
        offen ? h('div', { class: 'knoepfe' }, knopf('Speichern', '', aus, function () {
          var daten = { monat: monat, id: l.id, name: fName.value, tage: tageAusText(fTage.value, monat), gesamtsummeCent: null };
          if (fSumme.value.trim() !== '') { daten.gesamtsummeCent = centAusText(fSumme.value); if (!daten.gesamtsummeCent) throw new Error('Die Summe ist kein gültiger Betrag.'); }
          if (anteilFelder) {
            var leer = aktiveAbt.every(function (a) { return fAnteile[a.id].value.trim() === ''; });
            if (leer) { if (l.anteile) daten.anteile = null; }
            else {
              daten.anteile = {};
              aktiveAbt.forEach(function (a) {
                var p = Number(fAnteile[a.id].value.trim().replace(',', '.') || '0');
                if (!isFinite(p) || p < 0) throw new Error('Anteil von ' + a.name + ' ist ungültig.');
                daten.anteile[a.id] = Math.round(p * 100);
              });
            }
          }
          if (stBlock) {
            var stufen = {};
            stZeilen.forEach(function (x) {
              if (x.st.value === '') return;
              if (!x.wer.value || !x.wo.value) throw new Error('Abweichende Stufe: bitte Person und Abteilung wählen.');
              (stufen[x.wer.value] = stufen[x.wer.value] || {})[x.wo.value] = parseInt(x.st.value, 10);
            });
            if (JSON.stringify(stufen) !== JSON.stringify(l.stufen || {})) daten.stufen = stufen;
          }
          return api('sonderlisteSetzen', daten).then(neu);
        }), darf('admin') ? knopf('Liste löschen', 'gefahr', aus, function () {
          if (!window.confirm('Liste „' + l.name + '“ löschen? Die Stunden dieser Tage zählen dann wieder im Monat.')) return null;
          return api('sonderlisteLoeschen', { monat: monat, id: l.id }).then(neu);
        }) : null) : null));
    });
    if (offen) {
      (d.feiertagsVorschlaege || []).forEach(function (v) {
        kinder.push(h('div', { class: 'knoepfe' }, knopf('Liste „' + v.name + '“ anlegen (' + tageText(v.tage) + ')', '', aus, function () {
          return api('sonderlisteSetzen', { monat: monat, name: v.name, tage: v.tage }).then(neu);
        })));
      });
      var nName = h('input', { type: 'text', maxlength: '60' }), nTage = h('input', { type: 'text', placeholder: 'z. B. 25, 26' });
      kinder.push(h('div', { class: 'reihe' }, feld('Neue Liste: Name', nName), feld('Tage im Monat', nTage),
        h('div', { class: 'fest' }, knopf('Liste anlegen', '', aus, function () {
          return api('sonderlisteSetzen', { monat: monat, name: nName.value, tage: tageAusText(nTage.value, monat) }).then(neu);
        }))));
    }
    if (aktiveAbt.length && (darf('admin') || z.topfZuschlaege.length)) {
      kinder.push(h('h3', { text: 'Zuschlag zu einem Topf' }));
      kinder.push(h('p', { class: 'klein leise', text: 'Betrag, der zusätzlich zur Gesamtsumme in den Topf einer Abteilung kommt, z. B. ein Rest aus dem Vormonat. Mit Minus wird der Topf kleiner.' }));
      var kann = offen && darf('admin');
      var zeilen = z.topfZuschlaege.concat(kann ? [{ abteilung: '', cent: null, kommentar: '' }] : []).map(function (x) {
        var a = auswahl(aktiveAbt.map(function (b) { return [b.id, b.name]; }), x.abteilung, '– Abteilung –');
        var b = h('input', { type: 'text', inputmode: 'decimal', value: x.cent === null ? '' : euro(x.cent).replace(' €', '').replace('−', '-'), placeholder: 'z. B. 46,44' });
        var k = h('input', { type: 'text', value: x.kommentar, maxlength: '300' });
        a.disabled = b.disabled = k.disabled = !kann;
        kinder.push(h('div', { class: 'reihe' }, feld('Abteilung', a), feld('Betrag in Euro', b), feld('Kommentar (Pflicht)', k)));
        return { a: a, b: b, k: k };
      });
      if (kann) kinder.push(h('div', { class: 'knoepfe' }, knopf('Zuschläge speichern', '', aus, function () {
        var liste = [];
        zeilen.forEach(function (x) {
          if (x.b.value.trim() === '') return;
          var c = centMitVorzeichen(x.b.value);
          if (c === null || c === 0) throw new Error('Der Betrag des Zuschlags ist ungültig.');
          if (!x.a.value) throw new Error('Bitte die Abteilung für den Zuschlag wählen.');
          liste.push({ abteilung: x.a.value, cent: c, kommentar: x.k.value });
        });
        return api('topfZuschlaegeSetzen', { monat: monat, zuschlaege: liste }).then(neu);
      })), h('p', { class: 'klein leise', text: 'Betrag leer lassen, um einen Zuschlag zu entfernen.' }));
    }
    kinder.push(aus);
    var anzahl = z.sonderlisten.length + z.topfZuschlaege.length;
    var offenZeigen = anzahl > 0 || (d.feiertagsVorschlaege || []).length > 0;
    return h('details', { class: 'karte', open: offenZeigen },
      h('summary', {}, h('strong', { text: 'Sonderlisten und Topf-Zuschläge' }), h('span', { class: 'leise', text: anzahl ? ' · ' + anzahl + ' eingetragen' : ((d.feiertagsVorschlaege || []).length ? ' · für diesen Monat ist eine Feiertagsliste vorgesehen' : ' · optional') })), kinder);
  }

  // Euro je bewertete Stunde; bei einer tagesgenauen Abteilung ist das der Durchschnitt über alle Tage
  function satzText(a) { return (a.tagesgenau === true ? 'Ø ' : '') + euroB(a.satzCentJeStunde, 3) + ' je bewertete Stunde'; }
  // Tagesmodus: woraus der Topf einer tagesgenauen Abteilung besteht und wie sich ein Betrag ergibt
  function tagesTeile(a) {
    if (a.tagesgenau !== true) return null;
    var grund = [a.tageOhneStunden.length ? 'Tage, an denen niemand in der Abteilung gestempelt hat' : null, a.zuschlagCent > 0 ? 'Zuschlag' : null].filter(Boolean).join(', ');
    var kuerzung = a.kuerzungFaktor ? ' Der negative Zuschlag von ' + euro(a.zuschlagCent) + ' kürzt jeden Betrag der Abteilung um ' +
      zahlB(TG.Bruch.von(1).minus(a.kuerzungFaktor).mal(100), 2) + ' %; das ist oben schon eingerechnet.' : '';
    var mitMonat = !TG.Bruch.von(a.monatsteilCent).istNull(), gh = TG.Bruch.von(a.summeBewerteteMinuten).durch(60), formel = '';
    if (!gh.istNull()) {
      var proTag = euroB(TG.Bruch.von(a.tagesteilCent).durch(gh), 4);
      formel = ' Je Person: Betrag exakt = bew. Std. × ' + (mitMonat ? '(' + proTag + ' × Tagesfaktor + ' + euroB(TG.Bruch.von(a.monatsteilCent).durch(gh), 4) + ')' : 'Ø ' + proTag + ' × Tagesfaktor') + '.' +
        ' Gerechnet wird mit den ungerundeten Werten; mit den gezeigten, gerundeten Zahlen nachgerechnet weicht es um wenige Cent ab.';
    }
    return h('p', { class: 'klein leise', text: 'Tagesgenau: ' + euroB(a.tagesteilCent) + ' nach Tagen verteilt' +
      (mitMonat ? ' + ' + euroB(a.monatsteilCent) + ' nach allen Stunden (' + grund + ')' : '') +
      ' = Topf ' + euroB(a.topfCent) + '.' + kuerzung + formel + ' Tagesfaktor 1: Die Stunden waren so viel wert wie der Durchschnitt; über 1: mehr an starken Tagen gearbeitet.' });
  }
  // Tage-Tabelle und Tagesfaktor nur, wenn im Tagesmodus mindestens eine Abteilung tagesgenau verteilt
  function mitTagen(erg) { return !!erg.tagesmodus && (erg.tage || []).some(function (t) { return Object.keys(t.abteilungen).length > 0; }); }
  // Tagesmodus: je Tag Trinkgeld und je tagesgenauer Abteilung Topf, bewertete Stunden und Euro je bewertete Stunde
  function tageSpalten(erg) {
    var ids = [], namen = {}, mitListe = false;
    erg.tage.forEach(function (t) {
      if (t.liste !== 'haupt') mitListe = true;
      Object.keys(t.abteilungen).forEach(function (id) { if (ids.indexOf(id) < 0) { ids.push(id); namen[id] = t.abteilungen[id].name; } });
    });
    var reihe = erg.abteilungen.map(function (a) { return a.id; });
    ids.sort(function (x, y) { return reihe.indexOf(x) - reihe.indexOf(y); });
    return { ids: ids, namen: namen, mitListe: mitListe };
  }
  function tageTabelle(erg) {
    var sp = tageSpalten(erg);
    var kopf = [{ t: 'Datum' }, { t: 'Tag' }, { t: 'Trinkgeld', zahl: true }].concat(sp.mitListe ? [{ t: 'Liste' }] : []);
    sp.ids.forEach(function (id) { kopf.push({ t: 'Topf ' + sp.namen[id], zahl: true }, { t: 'bew. Std. ' + sp.namen[id], zahl: true }, { t: '€ je bew. Std. ' + sp.namen[id], zahl: true }); });
    var s = tageSummen(erg, sp);
    var zeilen = erg.tage.map(function (t) {
      var z = [datumText(t.datum), wochentag(t.datum), euro(t.cent)].concat(sp.mitListe ? [t.liste === 'haupt' ? '' : t.listeName] : []);
      sp.ids.forEach(function (id) {
        var x = t.abteilungen[id];
        if (!x) { z.push('', '', ''); return; }
        z.push(euroB(x.topfCent), zahlB(TG.Bruch.von(x.bewerteteMinuten).durch(60), 2), x.imMonatsteil ? (TG.Bruch.von(x.topfCent).istNull() ? '–' : 'niemand da') : euroB(x.satzCentJeStunde, 2));
      });
      return z;
    });
    var fuss = s.map(function (x) {
      var z = [x.name, '', euro(x.cent)].concat(sp.mitListe ? [''] : []);
      sp.ids.forEach(function (id) { z.push(x.topf ? euroB(x.topf[id]) : '', x.gew ? zahlB(x.gew[id].durch(60), 2) : '', ''); });
      return z;
    });
    return h('div', {}, tabelle(kopf, zeilen, fuss), h('p', { class: 'klein leise', text: TAGE_LEGENDE }));
  }
  // Spaltensummen der Tage-Tabelle, exakt und je Liste: Die Töpfe einer Liste ergeben den Topf der Abteilung in dieser Liste.
  // Mit Sonderlisten: eine Zeile je Liste und zum Schluss das Trinkgeld aller Tage.
  function tageSummen(erg, sp) {
    var listen = [], nach = {};
    erg.tage.forEach(function (t) {
      var s = nach[t.liste];
      if (!s) {
        s = nach[t.liste] = { liste: t.liste, name: t.listeName, cent: 0, topf: {}, gew: {} };
        sp.ids.forEach(function (id) { s.topf[id] = TG.Bruch.von(0); s.gew[id] = TG.Bruch.von(0); });
        if (t.liste === 'haupt') listen.unshift(s); else listen.push(s);
      }
      s.cent += t.cent;
      sp.ids.forEach(function (id) { var x = t.abteilungen[id]; if (x) { s.topf[id] = s.topf[id].plus(x.topfCent); s.gew[id] = s.gew[id].plus(x.bewerteteMinuten); } });
    });
    if (listen.length < 2) { if (listen.length) listen[0].name = 'Summe'; return listen; }
    listen.forEach(function (s) { s.name = 'Summe ' + s.name; });
    listen.push({ name: 'Alle Tage', cent: listen.reduce(function (x, s) { return x + s.cent; }, 0), topf: null, gew: null });
    return listen;
  }
  var TAGE_LEGENDE = 'Topf: Anteil der Abteilung am Trinkgeld des Tages; die Summe ist der Topf der Abteilung ohne Zuschläge (mit Sonderlisten je Liste). ' +
    'Eine Schicht zählt für den Tag, an dem sie beginnt, auch über Mitternacht. ' +
    '„niemand da“: An diesem Tag gibt es in der Abteilung keine bewerteten Stunden (niemand gestempelt, oder durch Regeln weggefallen); der Anteil wird nach allen Stunden verteilt. ' +
    'Bewertete Stunden nach den Regeln: Gekürzte Stunden verkleinern alle Tage einer Person gleichmäßig. Stunden ohne Tag (Pauschale, feste Stunden über den gestempelten) stehen in keiner Zeile; ' +
    'deshalb kann die Summe kleiner sein als in der Rechnung der Abteilung. ' +
    '€ je bew. Std.: so viel hat eine bewertete Stunde an diesem Tag bekommen. Stunden ohne Tag bekommen den Durchschnitt aller Tage; dafür geht von jedem Tag ein Teil ab. ' +
    'Deshalb ist der Satz dann etwas kleiner als Topf ÷ bew. Std. Ein negativer Zuschlag ist ebenfalls eingerechnet.';

  function kennzahl(name, wert, klasse) { return h('div', { class: 'kennzahl' + (klasse ? ' ' + klasse : '') }, h('div', { class: 'name', text: name }), h('div', { class: 'wert', text: wert })); }

  // Personen nach der Abteilung gruppiert, in der sie ihr Geld bekommen und unterschreiben.
  // Jede Person steht genau einmal da, mit dem Betrag, der tatsächlich in die Tasche kommt.
  function taschenGruppen(erg, abt, ma) {
    var minuten = {};
    var zaehle = function (a) { a.zeilen.forEach(function (z) { minuten[z.mitarbeiterId] = (minuten[z.mitarbeiterId] || 0) + z.minuten; }); };
    erg.abteilungen.forEach(zaehle);
    erg.sonderlisten.forEach(function (l) { l.abteilungen.forEach(zaehle); });
    var gruppen = [], nachId = {};
    Object.keys(abt).forEach(function (id) {
      var g = { abteilung: abt[id], personen: [], summeCent: 0, gerundetCent: 0, abzugCent: 0, minuten: 0 };
      nachId[id] = g; gruppen.push(g);
    });
    erg.personen.forEach(function (p) {
      var g = nachId[unterschriftAbteilung(p, ma)];
      if (!g) return;
      var hinweise = [];
      if (p.abteilungen.length > 1) hinweise.push('für ' + p.abteilungen.map(function (id) { return abt[id].name; }).join(' + '));
      var fest = TG.Bruch.von(p.festerAnteilCent);
      var sonder = TG.Bruch.von(p.betragExaktCent).minus(p.teileCent.haupt ? TG.Bruch.von(p.teileCent.haupt) : 0).minus(fest);
      if (!sonder.istNull()) hinweise.push('inkl. ' + euroB(sonder, 2) + ' Sonderliste');
      if (!fest.istNull()) hinweise.push('inkl. ' + euroB(fest, 2) + ' fester Anteil');
      if (p.abzugCent) hinweise.push('Abzug: ' + p.abzugKommentar);
      var min = minuten[p.mitarbeiterId] || 0;
      g.personen.push({ p: p, minuten: min, hinweise: hinweise });
      g.summeCent += p.auszahlungCent; g.gerundetCent += p.gerundetCent; g.abzugCent += p.abzugCent; g.minuten += min;
    });
    return gruppen.filter(function (g) { return g.personen.length; });
  }

  // Stufen je Abteilung wählen. Die Stammabteilung braucht eine Stufe, es gibt keinen Standardwert.
  function stufenFelder(abt, vorgabe) {
    var felder = {}, kinder = [];
    Object.keys(abt).forEach(function (id) {
      if (!abt[id].aktiv) return;
      var s = auswahl(abt[id].stufen.map(function (x) { return [x, x + ' %']; }), vorgabe && vorgabe[id] !== undefined ? vorgabe[id] : '', '– keine –');
      felder[id] = s;
      kinder.push(feld('Stufe ' + abt[id].name, s));
    });
    return { el: h('div', { class: 'reihe' }, kinder), wert: function () {
      var w = {};
      Object.keys(felder).forEach(function (id) { if (felder[id].value !== '') w[id] = parseInt(felder[id].value, 10); });
      return w;
    } };
  }
  function abteilungsWahl(abt, wert) {
    return auswahl(Object.keys(abt).filter(function (id) { return abt[id].aktiv; }).map(function (id) { return [id, abt[id].name]; }), wert || '', '– bitte wählen –');
  }

  function baueEinordnen(monat, unbekannt, d, abt, neu) {
    var fehler = h('div', {});
    var bekannte = d.stammdaten.mitarbeiter.slice().sort(function (a, b) { return a.name.localeCompare(b.name, 'de'); });
    var eintraege = unbekannt.map(function (u, i) {
      var name = h('input', { type: 'text', value: u.name });
      var abteilung = abteilungsWahl(abt), stufen = stufenFelder(abt);
      var wer = auswahl(bekannte.map(function (m) { return [m.id, m.name]; }), '', '– bitte wählen –');
      var teilNeu = h('div', {}, feld('Name', name), feld('Stammabteilung', abteilung), stufen.el);
      var teilBekannt = h('div', { hidden: true }, feld('Das ist diese Person (neue Personal-Nr.)', wer));
      var rNeu = h('input', { type: 'radio', name: 'art' + i, checked: true }), rBek = h('input', { type: 'radio', name: 'art' + i });
      var schalte = function () { teilNeu.hidden = !rNeu.checked; teilBekannt.hidden = rNeu.checked; };
      rNeu.addEventListener('change', schalte); rBek.addEventListener('change', schalte);
      var extras = { deckel: null, pauschalen: [] };
      var legende = h('legend', { text: u.name + ' · Personal-Nr. ' + u.personalNr + ' · ' + std(u.minuten) + ' Std.' });
      var zusatzInfo = h('p', { class: 'klein leise', hidden: true });
      return { personalNr: u.personalNr, name: u.name, extras: extras,
        // Vorbelegung aus einer Datei: Auswahl setzen, nichts speichern
        belege: function (abtId, stufenMap, deckelMin, pauschalen) {
          rNeu.checked = true; schalte();
          abteilung.value = abtId;
          var neueFelder = stufenFelder(abt, stufenMap);
          stufen.el.replaceWith(neueFelder.el); stufen = neueFelder;
          extras.deckel = deckelMin; extras.pauschalen = pauschalen;
          var texte = [];
          if (deckelMin !== null) texte.push('Deckel ' + std(deckelMin) + ' h');
          pauschalen.forEach(function (p) { texte.push('Pauschale ' + std(p.minuten) + ' h ' + abt[p.abteilung].name); });
          zusatzInfo.textContent = !texte.length ? '' : darf('admin') ? 'Wird nach dem Übernehmen angelegt: ' + texte.join(', ')
            : 'Wird nicht übernommen: Deckel und Pauschalen kann nur ein Admin anlegen (unter „Mitarbeiter“). Bitte dem Admin mitteilen: ' + texte.join(', ');
          zusatzInfo.hidden = !texte.length;
        },
        el: h('fieldset', { class: 'einordnen' }, legende,
        h('div', { class: 'wahl' }, h('label', {}, rNeu, 'neue Person'), h('label', {}, rBek, 'bekannte Person mit neuer Nummer')), teilNeu, teilBekannt, zusatzInfo),
        wert: function () {
          if (rBek.checked) {
            if (!wer.value) throw new Error(u.name + ': Bitte die bekannte Person auswählen.');
            return { personalNr: u.personalNr, art: 'bekannt', mitarbeiterId: wer.value };
          }
          if (!abteilung.value) throw new Error(u.name + ': Bitte die Stammabteilung wählen.');
          var st = stufen.wert();
          if (st[abteilung.value] === undefined) throw new Error(u.name + ': Bitte die Stufe für ' + abt[abteilung.value].name + ' wählen. Es gibt keinen Standardwert.');
          return { personalNr: u.personalNr, art: 'neu', name: name.value, stammabteilung: abteilung.value, stufen: st };
        } };
    });
    // ---- Vorbelegung aus einer Datei: Personal-Nr., Abteilung, Stufe(n), optional Deckel und Pauschalen
    var vAus = h('div', {}), vDatei = h('input', { type: 'file', accept: '.xlsx,.xls,.csv' });
    var abtNachName = {};
    Object.keys(abt).forEach(function (id) { if (abt[id].aktiv) { abtNachName[id.toLowerCase()] = id; abtNachName[abt[id].name.toLowerCase()] = id; } });
    function belegeVor(zeilen) {
      var kopfIdx = -1, i;
      for (i = 0; i < Math.min(zeilen.length, 10); i++) { if (zeilen[i].some(function (c) { return String(c).trim() === 'Personal-Nr.'; })) { kopfIdx = i; break; } }
      if (kopfIdx < 0) throw new Error('In der Datei fehlt die Spalte „Personal-Nr.“.');
      var kopf = zeilen[kopfIdx].map(function (c) { return String(c).trim(); });
      var sp = function (n) { return kopf.indexOf(n); };
      var cNr = sp('Personal-Nr.'), cAbt = sp('Abteilung'), cStufe = sp('Stufe'), cDeckel = sp('Deckel');
      if (cAbt < 0) throw new Error('In der Datei fehlt die Spalte „Abteilung“.');
      var cStufen = {}, cPausch = {};
      Object.keys(abt).forEach(function (id) {
        if (sp('Stufe ' + abt[id].name) >= 0) cStufen[id] = sp('Stufe ' + abt[id].name);
        if (sp('Pauschale ' + abt[id].name) >= 0) cPausch[id] = sp('Pauschale ' + abt[id].name);
      });
      var nachNr = {};
      eintraege.forEach(function (e) { nachNr[e.personalNr] = e; });
      var belegt = 0, probleme = [], gesehen = {};
      for (i = kopfIdx + 1; i < zeilen.length; i++) {
        var z = zeilen[i], nr = String(z[cNr] === undefined ? '' : z[cNr]).trim();
        if (!nr || !nachNr[nr]) continue;
        gesehen[nr] = true;
        var e = nachNr[nr], abtId = abtNachName[String(z[cAbt] || '').trim().toLowerCase()];
        if (!abtId) { probleme.push(e.name + ': Abteilung „' + (z[cAbt] || '') + '“ unbekannt'); continue; }
        var st = {};
        var lies = function (wert, id) {
          var t = String(wert === undefined || wert === null ? '' : wert).replace('%', '').trim();
          if (t === '') return;
          var zahl = Number(t.replace(',', '.'));
          if (zahl > 0 && zahl <= 1) zahl = Math.round(zahl * 100);
          if (abt[id].stufen.indexOf(zahl) < 0) { probleme.push(e.name + ': Stufe ' + t + ' gibt es in ' + abt[id].name + ' nicht'); return; }
          st[id] = zahl;
        };
        if (cStufe >= 0) lies(z[cStufe], abtId);
        Object.keys(cStufen).forEach(function (id) { lies(z[cStufen[id]], id); });
        var deckel = null, pausch = [];
        if (cDeckel >= 0 && String(z[cDeckel] || '').trim() !== '') {
          deckel = minutenAusEingabe(String(z[cDeckel]), false);
          if (deckel === null) { probleme.push(e.name + ': Deckel „' + z[cDeckel] + '“ nicht verstanden'); }
        }
        Object.keys(cPausch).forEach(function (id) {
          var t = String(z[cPausch[id]] === undefined ? '' : z[cPausch[id]]).trim();
          if (t === '') return;
          var m = minutenAusEingabe(t, false);
          if (m === null) probleme.push(e.name + ': Pauschale „' + t + '“ nicht verstanden'); else pausch.push({ abteilung: id, minuten: m });
        });
        e.belege(abtId, st, deckel, pausch);
        if (st[abtId] === undefined) probleme.push(e.name + ': Stufe für ' + abt[abtId].name + ' fehlt in der Datei, bitte unten wählen');
        belegt++;
      }
      var fehlen = eintraege.filter(function (x) { return !gesehen[x.personalNr]; }).map(function (x) { return x.name; });
      leere(vAus);
      vAus.appendChild(meldung(belegt ? 'gut' : 'warn', belegt + ' von ' + eintraege.length + ' Personen vorbelegt. Bitte unten prüfen und dann übernehmen. Gespeichert ist noch nichts.'));
      if (fehlen.length) vAus.appendChild(meldung('warn', 'Nicht in der Datei: ' + fehlen.join('; ')));
      if (probleme.length) vAus.appendChild(meldung('warn', [h('strong', { text: 'Bitte ansehen:' }), h('ul', {}, probleme.map(function (t) { return h('li', { text: t }); }))]));
    }
    var vorbelegung = h('details', { class: 'einordnen', open: unbekannt.length > 5 }, h('summary', {}, h('strong', { text: 'Viele auf einmal: Vorbelegung aus einer Datei laden' })),
      h('p', { class: 'klein leise', text: 'Excel- oder CSV-Datei mit den Spalten „Personal-Nr.“, „Abteilung“ und „Stufe“ (oder „Stufe Küche“, „Stufe Service“ …), optional „Deckel“ und „Pauschale Service“ … als Stunden. Die Datei füllt nur die Auswahl unten aus; gespeichert wird erst mit „Übernehmen“.' }),
      h('div', { class: 'reihe' }, feld('Datei', vDatei), h('div', { class: 'fest' }, knopf('Vorbelegen', '', vAus, function () {
        if (!vDatei.files || !vDatei.files[0]) throw new Error('Bitte zuerst eine Datei auswählen.');
        return vDatei.files[0].arrayBuffer().then(function (puffer) {
          var wb = window.XLSX.read(puffer, { type: 'array' });
          belegeVor(window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' }));
        });
      }))), vAus);

    // Deckel und Pauschalen aus der Vorbelegung anlegen, sobald die Personen existieren (nur Admin)
    function legeRegelnAn() {
      var mit = eintraege.filter(function (e) { return e.extras.deckel !== null || e.extras.pauschalen.length; });
      if (!mit.length || !darf('admin')) return Promise.resolve();
      return api('mitarbeiterListe').then(function (liste) {
        var idVon = {};
        liste.mitarbeiter.forEach(function (m) { (m.nummern || []).forEach(function (n) { if (n.quelle === d.kopf.quelle) idVon[n.nr] = m.id; }); });
        var kette = Promise.resolve(), stamm = {}, stammAb = {}, offen = [];
        // Stammabteilung, die in diesem Monat gilt (wie der Server): jüngster Stand bis einschließlich Monat
        liste.historie.forEach(function (hh) {
          if (hh.gueltigAb > monat) return;
          if (stammAb[hh.mitarbeiterId] === undefined || hh.gueltigAb >= stammAb[hh.mitarbeiterId]) { stammAb[hh.mitarbeiterId] = hh.gueltigAb; stamm[hh.mitarbeiterId] = hh.stammabteilung; }
        });
        // Jede Regel einzeln anlegen: scheitert eine, werden die übrigen trotzdem angelegt und die offene gemeldet
        function lege(e, was, daten) {
          kette = kette.then(function () { return api('sonderregelAnlegen', daten); }).catch(function (f) { offen.push(e.personalNr + ': ' + was + ' (' + f.message + ')'); });
        }
        mit.forEach(function (e) {
          var id = idVon[e.personalNr];
          if (!id) return;
          if (e.extras.deckel !== null) {
            if (!stamm[id]) offen.push(e.personalNr + ': Deckel ' + std(e.extras.deckel) + ' h (Abteilung für diesen Monat unbekannt)');
            else lege(e, 'Deckel ' + std(e.extras.deckel) + ' h', { mitarbeiterId: id, typ: 'deckel', abteilung: stamm[id], minuten: e.extras.deckel, gueltigAb: monat, kommentar: 'aus Vorbelegung' });
          }
          e.extras.pauschalen.forEach(function (p) { lege(e, 'Pauschale ' + std(p.minuten) + ' h', { mitarbeiterId: id, typ: 'pauschale', abteilung: p.abteilung, minuten: p.minuten, gueltigAb: monat, kommentar: 'aus Vorbelegung' }); });
        });
        return kette.then(function () { return offen; });
      }, function (f) { return ['Deckel und Pauschalen (' + f.message + ')']; });
    }

    return h('div', {},
      h('p', { text: unbekannt.length + ' Personal-Nummer(n) aus dem Export sind noch nicht bekannt. Ohne Einordnung wird nicht gerechnet.' }),
      vorbelegung,
      formular(fehler, function () {
        return api('neueMitarbeiterEinordnen', { monat: monat, eintraege: eintraege.map(function (e) { return e.wert(); }) }).then(legeRegelnAn).then(function (offen) {
          return neu().then(function () {
            if (offen && offen.length) window.alert('Die Personen sind eingeordnet. Nicht angelegt wurden (Personal-Nr.): ' + offen.join('; ') + '. Bitte unter „Mitarbeiter“ nachtragen.');
          });
        });
      }, [eintraege.map(function (e) { return e.el; }), fehler,
        h('div', { class: 'knoepfe' }, h('button', { type: 'submit', class: 'haupt', text: darf('admin') ? 'Übernehmen' : 'Dem Admin vorschlagen' }))]));
  }

  // Unbekannte Kostenstellen und Zeitarten direkt hier festlegen (Superadmin). Der Name kommt aus dem Export,
  // niemand muss ihn abtippen. Die Zuordnung gilt ab dem Monat dieser Abrechnung.
  function baueZuordnen(monat, fehlerListe, d, neu) {
    var kst = fehlerListe.filter(function (x) { return x.code === 'kostenstelle_unbekannt'; });
    var za = fehlerListe.filter(function (x) { return x.code === 'zeitart_unbekannt'; });
    if (!kst.length && !za.length) return null;
    if (!darf('superadmin')) return h('p', { class: 'leise', text: 'Ein Superadmin muss das festlegen. Danach diese Seite neu laden.' });
    var est = d.stammdaten.einstellungen, aus = h('div', {});
    var optionen = [['*', 'Stammabteilung des Mitarbeiters']].concat(est.abteilungen.filter(function (a) { return a.aktiv; }).map(function (a) { return [a.id, a.name]; }));
    var kFelder = kst.map(function (x) { return { name: x.kostenstelle, wahl: auswahl(optionen, '', '– bitte wählen –') }; });
    var zFelder = za.map(function (x) { return { name: x.zeitart, wahl: auswahl([['ja', 'zählt als Arbeitszeit'], ['nein', 'zählt nicht']], '', '– bitte wählen –') }; });
    return formular(aus, function () {
      var neuEst = JSON.parse(JSON.stringify(est));
      kFelder.forEach(function (f) {
        if (!f.wahl.value) throw new Error('Kostenstelle „' + f.name + '“: bitte wählen, wohin die Stunden zählen.');
        neuEst.kostenstellen[f.name] = f.wahl.value === '*' ? null : f.wahl.value;
      });
      zFelder.forEach(function (f) {
        if (!f.wahl.value) throw new Error('Zeitart „' + f.name + '“: bitte wählen, ob sie zählt.');
        neuEst.zeitarten[f.name] = f.wahl.value === 'ja';
      });
      return api('einstellungenSetzen', { gueltigAb: monat, wert: neuEst }).then(neu);
    }, [h('h3', { text: 'Jetzt festlegen (gilt ab ' + monatName(monat) + ')' }),
      kFelder.map(function (f) { return h('div', { class: 'reihe' }, feld('Kostenstelle „' + f.name + '“ zählt für', f.wahl)); }),
      zFelder.map(function (f) { return h('div', { class: 'reihe' }, feld('Zeitart „' + f.name + '“', f.wahl)); }),
      aus, h('div', { class: 'knoepfe' }, h('button', { type: 'submit', class: 'haupt', text: 'Festlegen und weiterrechnen' }))]);
  }

  function baueVorschlaege(monat, d, abt, ma, neu) {
    var fehler = h('div', {});
    var text = function (v) {
      if (v.art === 'bekannt') return 'bekannte Person: ' + (ma[v.mitarbeiterId] ? ma[v.mitarbeiterId].name : '?');
      return 'neu: ' + v.name + ', ' + (abt[v.stammabteilung] ? abt[v.stammabteilung].name : v.stammabteilung) + ', ' +
        Object.keys(v.stufen).map(function (id) { return (abt[id] ? abt[id].name : id) + ' ' + v.stufen[id] + ' %'; }).join(', ');
    };
    return h('div', {}, h('h3', { text: 'Vorschläge für neue Mitarbeiter' }), fehler,
      tabelle([{ t: 'Personal-Nr.' }, { t: 'Vorschlag' }, { t: 'von' }, { t: '' }], d.vorschlaege.map(function (v) {
        return [v.personalNr, text(v), v.vonName, darf('admin') ? knopf('Ablehnen', 'mini', fehler, function () {
          return api('vorschlagAblehnen', { monat: monat, personalNr: v.personalNr }).then(neu);
        }) : null];
      })),
      darf('admin') ? h('div', { class: 'knoepfe' }, knopf('Alle Vorschläge bestätigen', 'haupt', fehler, function () {
        return api('vorschlaegeBestaetigen', { monat: monat, eintraege: d.vorschlaege }).then(neu);
      })) : h('p', { class: 'leise', text: 'Ein Admin muss die Vorschläge bestätigen.' }));
  }

  // Abzug (alle), Pauschale im Monat und manuelle Zu-/Abschläge (Admin)
  function dialogPerson(monat, p, d, abt, urlaubstage, neu) {
    var mw = d.monatswerte[p.mitarbeiterId] || {};
    var pauschalen = d.stammdaten.sonderregeln.filter(function (r) { return r.mitarbeiterId === p.mitarbeiterId && (r.typ === 'pauschale' || r.typ === 'fest'); });
    dialog(p.name, function (zu, fehler) {
      var abzug = h('input', { type: 'text', inputmode: 'decimal', value: p.abzugCent ? euro(p.abzugCent).replace(' €', '') : '' });
      var abzugK = h('input', { type: 'text', value: p.abzugKommentar || '', maxlength: '300' });
      var kinder = [h('h3', { text: 'Abzug' }),
        h('div', { class: 'reihe' }, feld('Betrag in Euro (leer = kein Abzug)', abzug), feld('Kommentar (z. B. Personalessen, Vorschuss)', abzugK))];
      var pFelder = [], kFelder = [];
      if (darf('admin')) {
        if (pauschalen.length) {
          kinder.push(h('h3', { text: 'Pauschale und feste Stunden in diesem Monat' }));
          kinder.push(h('p', { class: 'klein', text: 'Urlaubstage in diesem Monat laut Export: ' + (urlaubstage || 0) + '. Ist bei der Pauschale eine Kürzung je Urlaubstag hinterlegt, rechnet die App sie selbst; ein Wert hier ersetzt das für diesen Monat.' }));
          pauschalen.forEach(function (r) {
            var alt = (mw.pauschalen || []).filter(function (x) { return x.abteilung === r.abteilung; })[0];
            var wert = h('input', { type: 'text', value: alt ? std(alt.minuten) : '', placeholder: 'Standard ' + std(r.minuten) });
            var kom = h('input', { type: 'text', value: alt ? alt.kommentar : '', maxlength: '300' });
            pFelder.push({ r: r, wert: wert, kom: kom });
            kinder.push(h('div', { class: 'reihe' }, feld((r.typ === 'fest' ? 'Feste Stunden ' : 'Pauschale ') + abt[r.abteilung].name + ' (leer = Standard ' + std(r.minuten) + ')', wert), feld('Kommentar', kom)));
          });
        }
        kinder.push(h('h3', { text: 'Manueller Zu- oder Abschlag (Stunden)' }));
        var zeilen = (mw.korrekturen || []).concat([{ abteilung: '', minuten: null, kommentar: '' }]);
        var listen = d.zusatz.sonderlisten;
        zeilen.forEach(function (kz) {
          var a = abteilungsWahl(abt, kz.abteilung);
          var li = listen.length ? auswahl([['', 'Monat']].concat(listen.map(function (l) { return [l.id, l.name]; })), kz.liste || '') : null;
          var wert = h('input', { type: 'text', value: kz.minuten === null ? '' : (kz.minuten > 0 ? '+' : '') + std(kz.minuten), placeholder: '+5:00 oder -1:30' });
          var kom = h('input', { type: 'text', value: kz.kommentar, maxlength: '300' });
          kFelder.push({ a: a, wert: wert, kom: kom, li: li });
          kinder.push(h('div', { class: 'reihe' }, li ? feld('Liste', li) : null, feld('Abteilung', a), feld('Stunden', wert), feld('Kommentar (Pflicht)', kom)));
        });
        kinder.push(h('p', { class: 'klein leise', text: 'Stunden leer lassen, um einen Zu- oder Abschlag zu entfernen.' }));
      }
      return formular(fehler, function () {
        var cent = abzug.value.trim() === '' ? 0 : centAusText(abzug.value);
        if (cent === null) throw new Error('Der Abzug ist kein gültiger Betrag.');
        var kette = Promise.resolve();
        if (cent !== (p.abzugCent || 0) || abzugK.value !== (p.abzugKommentar || '')) {
          kette = kette.then(function () { return api('abzugSetzen', { monat: monat, mitarbeiterId: p.mitarbeiterId, abzugCent: cent, kommentar: abzugK.value }); });
        }
        if (darf('admin')) {
          var neuP = [], neuK = [];
          pFelder.forEach(function (x) {
            if (x.wert.value.trim() === '') return;
            var m = minutenAusEingabe(x.wert.value, false);
            if (m === null) throw new Error('Pauschale: Bitte Stunden als hh:mm eingeben.');
            neuP.push({ abteilung: x.r.abteilung, minuten: m, kommentar: x.kom.value });
          });
          kFelder.forEach(function (x) {
            if (x.wert.value.trim() === '') return;
            var m = minutenAusEingabe(x.wert.value, true);
            if (m === null || m === 0) throw new Error('Zu-/Abschlag: Bitte Stunden als +hh:mm oder -hh:mm eingeben.');
            if (!x.a.value) throw new Error('Zu-/Abschlag: Bitte die Abteilung wählen.');
            var k = { abteilung: x.a.value, minuten: m, kommentar: x.kom.value };
            if (x.li && x.li.value) k.liste = x.li.value;
            neuK.push(k);
          });
          if (JSON.stringify(neuP) !== JSON.stringify(mw.pauschalen || []) || JSON.stringify(neuK) !== JSON.stringify(mw.korrekturen || [])) {
            kette = kette.then(function () { return api('monatswertSetzen', { monat: monat, mitarbeiterId: p.mitarbeiterId, pauschalen: neuP, korrekturen: neuK }); });
          }
        }
        return kette.then(function () { zu(); return neu(); });
      }, [kinder, fehler, h('div', { class: 'knoepfe' }, h('button', { type: 'submit', class: 'haupt', text: 'Speichern' }),
        h('button', { type: 'button', text: 'Abbrechen', onclick: zu }))]);
    });
  }

  // ------------------------------------------------------------ Ausgabe: Druck und XLSX
  // Eine Person in zwei Abteilungen unterschreibt einmal, in ihrer Stammabteilung.
  function unterschriftAbteilung(p, ma) {
    var stamm = ma[p.mitarbeiterId] ? ma[p.mitarbeiterId].stammabteilung : null;
    return (p.abteilungen.indexOf(stamm) >= 0 || !p.abteilungen.length) ? stamm : p.abteilungen[0];
  }

  // Stufen je Person als Text, z. B. "70 %" oder "Service 70 % / Verwaltung 100 %"
  function stufenText(erg, abt) {
    var m = {};
    erg.abteilungen.forEach(function (a) { a.zeilen.forEach(function (z) { if (z.minuten > 0) (m[z.mitarbeiterId] = m[z.mitarbeiterId] || []).push({ abt: a.name, f: z.faktorProzent }); }); });
    var aus = {};
    Object.keys(m).forEach(function (id) {
      aus[id] = m[id].length === 1 ? m[id][0].f + ' %' : m[id].map(function (x) { return x.abt + ' ' + x.f + ' %'; }).join(' / ');
    });
    return aus;
  }

  function baueDruck(monat, d, abt, ma) {
    var erg = d.ergebnis, k = d.kopf, kt = erg.kontrolle;
    var gruppen = taschenGruppen(erg, abt, ma), stufen = stufenText(erg, abt);
    var pruefOk = kt.pruefungen.every(function (p) { return p.ok; });
    var vermerk = k.status === 'freigegeben' ? '' : ' · ' + STATUS[k.status].toUpperCase() + ', NICHT FREIGEGEBEN';
    var kopfzeile = function (titel) {
      return [h('h1', { text: titel }), h('p', { class: 'unterzeile', text: (KONFIG.betrieb || '') + ' · Trinkgeld ' + monatName(monat) + vermerk })];
    };
    var seiten = [];

    // Seite 1: Deckblatt
    seiten.push(h('div', { class: 'seite' }, kopfzeile('Trinkgeld ' + monatName(monat)),
      h('div', { class: 'druck-kennzahlen' },
        h('div', {}, h('span', { text: 'Zu verteilen' }), h('strong', { text: euro(kt.zuVerteilenCent) })),
        h('div', { class: 'tasche' }, h('span', { text: 'In die Taschen' }), h('strong', { text: euro(kt.summeAuszahlungCent) })),
        h('div', {}, h('span', { text: kt.zuschussBetriebCent ? 'Zuschuss Betrieb' : 'Rest Trinkgeld' }), h('strong', { text: euro(kt.zuschussBetriebCent || kt.restTrinkgeldCent) })),
        h('div', {}, h('span', { text: 'Abzüge' }), h('strong', { text: euro(kt.summeAbzuegeCent) }))),
      h('h2', { text: 'Woher das Geld kommt' }),
      tabelle([{ t: '' }, { t: '', zahl: true }], [[erg.tagesmodus ? 'Trinkgeld Monat (Summe der Tagesliste)' : 'Trinkgeld Monat', euro(kt.gesamtsummeCent)]].concat(
        erg.sonderlisten.map(function (l) { return [l.name + ' (' + tageText(l.tage) + ')', euro(l.gesamtsummeCent)]; }),
        erg.topfZuschlaege.map(function (x) { return ['Zuschlag Topf ' + abt[x.abteilung].name + ': ' + x.kommentar, euro(x.cent)]; })),
        ['Zu verteilen', euro(kt.zuVerteilenCent)]),
      h('h2', { text: 'Wohin es geht' }),
      tabelle([{ t: 'Abteilung' }, { t: 'Anteil', zahl: true }, { t: 'Topf', zahl: true }, { t: 'Personen', zahl: true }, { t: 'Std. gewertet', zahl: true }, { t: 'je bew. Stunde', zahl: true }, { t: 'In die Taschen', zahl: true, klasse: 'tasche' }],
        erg.abteilungen.map(function (a) {
          var g = gruppen.filter(function (x) { return x.abteilung.id === a.id; })[0];
          return [a.name, prozent(a.anteilBp), euroB(a.topfCent), g ? String(g.personen.length) : '0', std(a.summeMinuten), (a.tagesgenau === true ? 'Ø ' : '') + euroB(a.satzCentJeStunde, 3), g ? euro(g.summeCent) : '–'];
        }), ['Summe', '', '', String(erg.personen.length), std(kt.minutenVerteilung), '', euro(kt.summeAuszahlungCent)]),
      mitTagen(erg) ? h('p', { class: 'klein', text: 'Ø: Bei tagesgenauer Verteilung ist der Satz je bewertete Stunde ein Durchschnitt; an jedem Tag gilt ein eigener Satz (Seite „Trinkgeld je Tag“).' }) : null,
      erg.sonderlisten.length ? h('p', { class: 'klein', text: 'Die Zeilen zeigen Topf und Stunden der Monatsliste; die Summe der Stunden und „In die Taschen“ enthalten auch die Sonderlisten.' }) : null,
      erg.warnungen.filter(function (w) { return w.code === 'tagesmodus_ohne_abteilung'; }).map(function (w) { return h('p', { class: 'pruef-fehler', text: '⚠ ' + w.text }); }),
      h('h2', { text: 'Kontrolle' }),
      tabelle([{ t: '' }, { t: '', zahl: true }], [
        ['Zu verteilen', euro(kt.zuVerteilenCent)],
        ['In die Taschen', euro(kt.summeAuszahlungCent)],
        ['Abzüge (einbehalten)', euro(kt.summeAbzuegeCent)],
        [kt.zuschussBetriebCent ? 'Zuschuss Betrieb (durch Rundung mehr ausgezahlt)' : 'Rest Trinkgeld (durch Rundung nicht ausgezahlt)', euro(kt.zuschussBetriebCent || kt.restTrinkgeldCent)],
        ['Stunden laut Export', std(kt.minutenExport)],
        ['Änderung durch Regeln (Deckel, Pauschalen, Zu- und Abschläge)', (kt.minutenDifferenz < 0 ? '−' : '+') + std(Math.abs(kt.minutenDifferenz || 0))],
        ['Stunden in der Verteilung', std(kt.minutenVerteilung)]]),
      h('p', { class: 'klein', text: 'Jede Person steht bei der Abteilung, in der sie unterschreibt.' }),
      h('p', { class: pruefOk ? 'pruef-ok' : 'pruef-fehler', text: pruefOk ? '✓ Alle ' + kt.pruefungen.length + ' Kontrollsummen stimmen.'
        : '✗ KONTROLLSUMME STIMMT NICHT: ' + kt.pruefungen.filter(function (p) { return !p.ok; }).map(function (p) { return p.name; }).join('; ') }),
      h('div', { class: 'felder' },
        h('div', { text: 'erstellt von: ' + k.erstelltVonName }),
        h('div', { text: 'geprüft von: ' + (k.geprueftVonName || '') }),
        h('div', { text: 'freigegeben von: ' + (k.freigegebenVonName || '') }))));

    // Seite 2: Taschenliste zum Abhaken beim Eintüten
    seiten.push(h('div', { class: 'seite' }, kopfzeile('Taschenliste'),
      h('div', { class: 'taschenliste' }, gruppen.map(function (g) {
        return h('div', { class: 'block' }, h('h2', { text: g.abteilung.name + ' · ' + euro(g.summeCent) }),
          tabelle([{ t: '✓' }, { t: 'Name' }, { t: 'In die Tasche', zahl: true, klasse: 'tasche' }],
            g.personen.map(function (x) { return [h('span', { class: 'kasten' }), x.p.name, euro(x.p.auszahlungCent)]; })));
      })),
      h('p', { class: 'klein', text: 'Summe aller Taschen: ' + euro(kt.summeAuszahlungCent) })));

    // Je Abteilung: Auszahlung mit Unterschrift, jede Person einmal
    gruppen.forEach(function (g) {
      var tab = tabelle([{ t: 'Name' }, { t: 'Stunden', zahl: true }, { t: 'Stufe', zahl: true }, { t: 'Trinkgeld exakt', zahl: true }, { t: 'gerundet', zahl: true }, { t: 'Abzug', zahl: true }, { t: 'In die Tasche', zahl: true, klasse: 'tasche' }, { t: 'Unterschrift', klasse: 'unterschrift' }],
        g.personen.map(function (x) {
          var p = x.p;
          return [[p.name, x.hinweise.map(function (t) { return h('span', { class: 'hinweis', text: t }); })],
            std(x.minuten), stufen[p.mitarbeiterId] || '–', euroB(p.betragExaktCent, 2), euro(p.gerundetCent), p.abzugCent ? euro(p.abzugCent) : '–', euro(p.auszahlungCent), ''];
        }), ['Summe', std(g.minuten), '', '', euro(g.gerundetCent), g.abzugCent ? euro(g.abzugCent) : '–', euro(g.summeCent), '']);
      tab.querySelectorAll('tbody tr').forEach(function (tr) { tr.className = 'zeile-hoch'; });
      seiten.push(h('div', { class: 'seite' }, kopfzeile('Auszahlung ' + g.abteilung.name), tab));
    });

    // Die Rechnung dahinter
    var rechenTabelle = function (a) {
      var tg = a.tagesgenau === true;
      return [tagesTeile(a), tabelle([{ t: 'Name' }, { t: 'Std. Export', zahl: true }, { t: 'Std. gewertet', zahl: true }, { t: 'Stufe', zahl: true }, { t: 'bew. Std.', zahl: true }].concat(tg ? [{ t: 'Tagesfaktor', zahl: true }] : [], [{ t: 'Betrag exakt', zahl: true }]),
        a.zeilen.map(function (z) {
          return [[z.name, z.regeln.map(function (r) { return h('span', { class: 'hinweis', text: r.text }); })],
            std(z.minutenExport), std(z.minuten), z.faktorProzent + ' %', zahlB(TG.Bruch.von(z.bewerteteMinuten).durch(60), 2)].concat(tg ? [z.tagesfaktor === null ? '–' : zahlB(z.tagesfaktor, 4)] : [], [euroB(z.betragCent, 2)]);
        }), ['Summe', '', std(a.summeMinuten), '', zahlB(TG.Bruch.von(a.summeBewerteteMinuten).durch(60), 2)].concat(tg ? [''] : [], [euroB(a.summeBetragCent)]))];
    };
    var rechenTitel = function (a) { return a.name + ' · ' + prozent(a.anteilBp) + ' · Topf ' + euroB(a.topfCent) + (a.zuschlagCent ? ' (inkl. Zuschlag ' + euro(a.zuschlagCent) + ')' : '') + ' · ' + satzText(a); };
    erg.abteilungen.forEach(function (a) {
      seiten.push(h('div', { class: 'seite' }, kopfzeile('Rechnung ' + a.name), h('p', { text: rechenTitel(a) }), rechenTabelle(a)));
    });
    erg.sonderlisten.forEach(function (l) {
      seiten.push(h('div', { class: 'seite' }, kopfzeile(l.name + ' (' + tageText(l.tage) + ') · ' + euro(l.gesamtsummeCent)),
        h('p', { text: 'Verteilt nur nach den Stunden dieser Tage. Die Beträge sind in „In die Tasche“ enthalten.' }),
        l.abteilungen.filter(function (a) { return a.zeilen.length; }).map(function (a) { return [h('h2', { text: rechenTitel(a) }), rechenTabelle(a)]; })));
    });
    if (mitTagen(erg)) seiten.push(h('div', { class: 'seite' }, kopfzeile('Trinkgeld je Tag'), tageTabelle(erg)));
    var hinweise = d.import.warnungen.concat(erg.warnungen, erg.hinweise);
    if (kt.differenzen.length || erg.festeAnteile.length || hinweise.length) {
      seiten.push(h('div', { class: 'seite' }, kopfzeile('Regeln und Hinweise'),
        kt.differenzen.length ? [h('h2', { text: 'Angewendete Regeln' }),
          tabelle([{ t: 'Name' }, { t: 'Abteilung' }, { t: 'Regel' }, { t: 'Stunden', zahl: true }], kt.differenzen.map(function (x) {
            return [x.name, abt[x.abteilung].name + (x.liste !== 'haupt' ? ' · ' + x.listeName : ''), x.text, (x.deltaMin > 0 ? '+' : '') + std(x.deltaMin)];
          }))] : null,
        erg.festeAnteile.length ? [h('h2', { text: 'Feste Anteile' }),
          tabelle([{ t: 'Name' }, { t: 'Liste' }, { t: 'Anteil', zahl: true }, { t: 'Betrag', zahl: true }], erg.festeAnteile.map(function (x) {
            return [x.name, x.listeName, prozent(x.anteilBp), euroB(x.betragCent, 2)];
          }))] : null,
        hinweise.length ? [h('h2', { text: 'Warnungen und Hinweise' }), h('ul', {}, hinweise.map(function (w) { return h('li', { text: w.text }); }))] : null,
        h('h2', { text: 'Kontrollsummen' }),
        h('ul', {}, kt.pruefungen.map(function (p) { return h('li', { text: (p.ok ? '✓ ' : '✗ STIMMT NICHT: ') + p.name }); }))));
    }
    return h('div', { id: 'druck' }, seiten);
  }

  // ---- XLSX mit Formatierung (ExcelJS wird erst beim Klick geladen)
  var excelGeladen = null;
  function ladeExcel() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    if (!excelGeladen) {
      excelGeladen = new Promise(function (ok, fehler) {
        var sk = document.createElement('script');
        sk.src = 'vendor/exceljs.min.js';
        sk.onload = function () { ok(window.ExcelJS); };
        sk.onerror = function () { excelGeladen = null; fehler(new Error('Die Excel-Ausgabe konnte nicht geladen werden.')); };
        document.head.appendChild(sk);
      });
    }
    return excelGeladen;
  }

  function ladeXlsx(monat, d, abt, ma) {
    return ladeExcel().then(function (ExcelJS) {
      var erg = d.ergebnis, k = d.kopf, kt = erg.kontrolle;
      var gruppen = taschenGruppen(erg, abt, ma), stufen = stufenText(erg, abt);
      var GOLD = 'FFBA9F5C', GOLD_HELL = 'FFF4EEDD', SCHWARZ = 'FF0B0B0B', GRAU = 'FFF2F0EA', LINIE = 'FFCFC9BA';
      var EURO = '#,##0.00 "€"', EURO4 = '#,##0.0000 "€"', ZEIT = '[h]:mm', PROZENT = '0.##" %"';
      var eur = function (b, st) { return Number(TG.Bruch.von(b).durch(100).alsText(st === undefined ? 2 : st).replace(',', '.')); };
      var zeitwert = function (min) { return min / 1440; };
      var vermerk = k.status === 'freigegeben' ? 'freigegeben' : STATUS[k.status].toUpperCase() + ' · NICHT FREIGEGEBEN';
      var wb = new ExcelJS.Workbook();
      wb.creator = KONFIG.betrieb || 'Trinkgeld-App'; wb.created = new Date();
      var rand = { top: { style: 'thin', color: { argb: LINIE } }, bottom: { style: 'thin', color: { argb: LINIE } }, left: { style: 'thin', color: { argb: LINIE } }, right: { style: 'thin', color: { argb: LINIE } } };

      // Blatt mit Titelzeile, Unterzeile und Spalten { t: Überschrift, b: Breite, f: Zahlenformat, r: rechtsbündig, tasche: hervorgehoben }
      function blatt(name, titel, spalten, quer) {
        var ws = wb.addWorksheet(name.slice(0, 31).replace(/[\\\/\?\*\[\]:]/g, ' '), {
          pageSetup: { paperSize: 9, orientation: quer ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 } },
          headerFooter: { oddFooter: '&L' + (KONFIG.betrieb || '') + ' · Trinkgeld ' + monatName(monat) + '&RSeite &P von &N' },
          views: [{ showGridLines: false }]
        });
        ws.columns = spalten.map(function (sp) { return { width: sp.b }; });
        var n = spalten.length;
        ws.mergeCells(1, 1, 1, n);
        var t = ws.getCell(1, 1);
        t.value = titel; t.font = { name: 'Calibri', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
        t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SCHWARZ } }; t.alignment = { vertical: 'middle', indent: 1 };
        ws.getRow(1).height = 30;
        ws.mergeCells(2, 1, 2, n);
        var u = ws.getCell(2, 1);
        u.value = (KONFIG.betrieb || '') + ' · Trinkgeld ' + monatName(monat) + ' · ' + vermerk;
        u.font = { size: 10, color: { argb: 'FF5F5B52' }, bold: k.status !== 'freigegeben' }; u.alignment = { indent: 1 };
        ws.getRow(3).height = 6;
        ws.spalten = spalten; ws.naechste = 4;
        return ws;
      }
      // Zeilenhöhe für umbrochenen Text, geschätzt aus der Spaltenbreite (Calibri 11: etwa 1,1 Zeichen je Breiteneinheit,
      // fett etwa 1,0, Größe 9 etwa 1,35). Lieber etwas zu hoch als abgeschnitten.
      function textHoehe(text, breite, art) {
        var jeZeile = Math.max(1, Math.floor(breite * (art === 'klein' ? 1.35 : art === 'fett' ? 1.0 : 1.1)));
        var n = String(text).split('\n').reduce(function (s, t) { return s + Math.max(1, Math.ceil(t.length / jeZeile)); }, 0);
        return n * (art === 'klein' ? 12 : 15) + 4;
      }
      function breiteVon(ws, von, bis) { var b = 0; for (var i = von; i <= bis; i++) b += ws.getColumn(i).width || 9; return b; }
      function kopf(ws, einfrieren) {
        var r = ws.getRow(ws.naechste++), hoehe = 22;
        ws.spalten.forEach(function (sp, i) {
          var c = r.getCell(i + 1);
          c.value = sp.t; c.font = { bold: true, color: { argb: 'FF111111' } };
          c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GOLD } };
          c.alignment = { horizontal: sp.r ? 'right' : 'left', vertical: 'middle', wrapText: true }; c.border = rand;
          if (sp.t) hoehe = Math.max(hoehe, textHoehe(sp.t, breiteVon(ws, i + 1, i + 1), 'fett'));
        });
        r.height = hoehe;
        if (einfrieren) { ws.views = [{ state: 'frozen', ySplit: r.number, showGridLines: false }]; ws.pageSetup.printTitlesRow = r.number + ':' + r.number; }
        return r;
      }
      function zeile(ws, werte, art) {
        var r = ws.getRow(ws.naechste++);
        ws.spalten.forEach(function (sp, i) {
          var c = r.getCell(i + 1), w = werte[i];
          c.value = (w === undefined || w === null) ? '' : w;
          if (sp.f && typeof w === 'number') c.numFmt = sp.f;
          c.alignment = { horizontal: sp.r ? 'right' : 'left', vertical: 'top', wrapText: !!sp.umbruch };
          c.border = rand;
          if (art === 'summe') { c.font = { bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GRAU } }; c.border = Object.assign({}, rand, { top: { style: 'medium', color: { argb: SCHWARZ } } }); }
          if (sp.tasche) { c.font = { bold: true, size: 12 }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GOLD_HELL } }; }
        });
        return r;
      }
      function zwischentitel(ws, text) {
        ws.naechste++;
        var r = ws.getRow(ws.naechste++);
        ws.mergeCells(r.number, 1, r.number, ws.spalten.length);
        var c = r.getCell(1);
        c.value = text; c.font = { bold: true, size: 12 }; c.border = { bottom: { style: 'medium', color: { argb: GOLD } } };
        r.height = 20;
      }

      // 1. Taschen: was tatsächlich in jede Tasche kommt
      var t = blatt('Taschen', 'In die Taschen · ' + monatName(monat), [
        { t: 'Name', b: 30 }, { t: 'Abteilung', b: 14 }, { t: 'Std. gewertet', b: 10, f: ZEIT, r: true }, { t: 'Stufe', b: 16, r: true },
        { t: 'Trinkgeld exakt', b: 15, f: EURO, r: true }, { t: 'gerundet', b: 13, f: EURO, r: true }, { t: 'Abzug', b: 11, f: EURO, r: true },
        { t: 'In die Tasche', b: 16, f: EURO, r: true, tasche: true }, { t: 'Hinweis', b: 44, umbruch: true }]);
      kopf(t, true);
      gruppen.forEach(function (g) {
        g.personen.forEach(function (x) {
          var p = x.p;
          zeile(t, [p.name, g.abteilung.name, zeitwert(x.minuten), stufen[p.mitarbeiterId] || '', eur(p.betragExaktCent), p.gerundetCent / 100, p.abzugCent ? p.abzugCent / 100 : '', p.auszahlungCent / 100, x.hinweise.join('; ')]);
        });
        zeile(t, ['Summe ' + g.abteilung.name, '', zeitwert(g.minuten), '', '', g.gerundetCent / 100, g.abzugCent ? g.abzugCent / 100 : '', g.summeCent / 100, g.personen.length + ' Personen'], 'summe');
      });
      t.naechste++;
      zeile(t, ['Alle Taschen', '', zeitwert(kt.minutenVerteilung), '', eur(kt.summeExaktCent), kt.summeGerundetCent / 100, kt.summeAbzuegeCent ? kt.summeAbzuegeCent / 100 : '', kt.summeAuszahlungCent / 100, erg.personen.length + ' Personen'], 'summe');

      // 2. Übersicht
      var u = blatt('Übersicht', 'Trinkgeld ' + monatName(monat), [{ t: '', b: 46, umbruch: true }, { t: '', b: 18, f: EURO, r: true }, { t: '', b: 14, r: true }, { t: '', b: 14, f: ZEIT, r: true }, { t: '', b: 16, f: EURO4, r: true }, { t: '', b: 18, f: EURO, r: true, tasche: false }]);
      var paar = function (name, wert, art) { var r = zeile(u, [name, wert], art); return r; };
      // Text über die ganze Breite; Höhe nach Textlänge (art: 'fett' oder 'klein' wie die Schrift der Zelle)
      var textZeile = function (text, art) {
        var r = zeile(u, [text]); u.mergeCells(r.number, 1, r.number, 6); r.getCell(1).alignment = { wrapText: true, vertical: 'top' };
        r.height = Math.max(30, textHoehe(text, breiteVon(u, 1, 6), art)); return r;
      };
      erg.warnungen.filter(function (w) { return w.code === 'tagesmodus_ohne_abteilung'; }).forEach(function (w) {
        zwischentitel(u, 'Achtung');
        var r = textZeile(w.text, 'fett'); r.getCell(1).font = { bold: true, color: { argb: 'FF9B1C1C' } };
      });
      zwischentitel(u, 'Ergebnis');
      paar('Zu verteilen', kt.zuVerteilenCent / 100);
      var rt = paar('In die Taschen', kt.summeAuszahlungCent / 100);
      [1, 2].forEach(function (c) { rt.getCell(c).font = { bold: true, size: 12 }; rt.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GOLD_HELL } }; });
      paar(kt.zuschussBetriebCent ? 'Zuschuss Betrieb' : 'Rest Trinkgeld', (kt.zuschussBetriebCent || kt.restTrinkgeldCent) / 100);
      paar('Abzüge', kt.summeAbzuegeCent / 100);
      zwischentitel(u, 'Woher das Geld kommt');
      paar(erg.tagesmodus ? 'Trinkgeld Monat (Summe der Tagesliste)' : 'Trinkgeld Monat', kt.gesamtsummeCent / 100);
      erg.sonderlisten.forEach(function (l) { paar(l.name + ' (' + tageText(l.tage) + ')', l.gesamtsummeCent / 100); });
      erg.topfZuschlaege.forEach(function (x) { paar('Zuschlag Topf ' + abt[x.abteilung].name + ': ' + x.kommentar, x.cent / 100); });
      paar('Zu verteilen', kt.zuVerteilenCent / 100, 'summe');
      zwischentitel(u, 'Wohin es geht');
      u.spalten = [{ t: 'Abteilung', b: 46 }, { t: 'Topf', f: EURO, r: true }, { t: 'Anteil', r: true }, { t: 'Std. gewertet', f: ZEIT, r: true },
        { t: mitTagen(erg) ? 'je bew. Stunde (Ø bei tagesgenau)' : 'je bew. Stunde', f: EURO4, r: true }, { t: 'In die Taschen (nach Unterschrift)', f: EURO, r: true, tasche: true }];
      kopf(u, false);
      erg.abteilungen.forEach(function (a) {
        var g = gruppen.filter(function (x) { return x.abteilung.id === a.id; })[0];
        zeile(u, [a.name + (mitTagen(erg) && a.tagesgenau === true ? ' (tagesgenau)' : ''), eur(a.topfCent), prozent(a.anteilBp), zeitwert(a.summeMinuten), eur(a.satzCentJeStunde, 4), g ? g.summeCent / 100 : 0]);
      });
      zeile(u, ['Summe', '', '', zeitwert(kt.minutenVerteilung), '', kt.summeAuszahlungCent / 100], 'summe');
      u.spalten = [{ t: '', umbruch: true }, { t: '', r: true }, { t: '' }, { t: '' }, { t: '' }, { t: '' }];
      textZeile('Topf und Stunden gehören zur Abteilung. „In die Taschen“ zählt jede Person bei der Abteilung, in der sie unterschreibt; wer in mehreren Abteilungen gearbeitet hat, steht dort mit seinem ganzen Betrag.' +
        (mitTagen(erg) ? ' Ø: Bei tagesgenauer Verteilung gilt an jedem Tag ein eigener Satz (Blatt „Tage“).' : '') +
        (erg.sonderlisten.length ? ' Die Zeilen zeigen Topf und Stunden der Monatsliste; die Summe der Stunden und „In die Taschen“ enthalten auch die Sonderlisten.' : ''), 'klein')
        .getCell(1).font = { size: 9, color: { argb: 'FF5F5B52' } };
      zwischentitel(u, 'Kontrollsummen');
      kt.pruefungen.forEach(function (p) { zeile(u, [p.name, p.ok ? '✓ stimmt' : '✗ STIMMT NICHT']); });
      zeile(u, ['Summe der exakten Beträge', eur(kt.summeExaktCent)]); u.getRow(u.naechste - 1).getCell(2).numFmt = EURO;
      zeile(u, ['Summe gerundet', kt.summeGerundetCent / 100]); u.getRow(u.naechste - 1).getCell(2).numFmt = EURO;
      zeile(u, ['Stunden laut Export', zeitwert(kt.minutenExport)]); u.getRow(u.naechste - 1).getCell(2).numFmt = ZEIT;
      // als Text: negative Zeiten zeigt Excel im Format [h]:mm nicht an
      zeile(u, ['Änderung durch Regeln (Deckel, Pauschalen, Zu- und Abschläge)', (kt.minutenDifferenz < 0 ? '−' : '+') + std(Math.abs(kt.minutenDifferenz || 0))]);
      zeile(u, ['Stunden in der Verteilung', zeitwert(kt.minutenVerteilung)]); u.getRow(u.naechste - 1).getCell(2).numFmt = ZEIT;
      zwischentitel(u, 'Wer');
      zeile(u, ['erstellt von', k.erstelltVonName]); zeile(u, ['geprüft von', k.geprueftVonName || '']); zeile(u, ['freigegeben von', k.freigegebenVonName || '']);
      var hinweise = d.import.warnungen.concat(erg.warnungen, erg.hinweise);
      if (hinweise.length) { zwischentitel(u, 'Warnungen und Hinweise'); hinweise.forEach(function (w) { textZeile(w.text); }); }

      // 3. Rechnung je Abteilung
      var mitFaktor = mitTagen(erg);
      var rechenSpalten = [{ t: 'Personal-Nr.', b: 12 }, { t: 'Name', b: 30 }, { t: 'Std. Export', b: 12, f: ZEIT, r: true }, { t: 'Std. gewertet', b: 13, f: ZEIT, r: true }, { t: 'Stufe %', b: 9, r: true },
        { t: 'bew. Std. (dezimal)', b: 13, f: '0.00', r: true }, { t: 'Betrag exakt', b: 15, f: EURO4, r: true }].concat(
        // Tagesmodus: Tagesfaktor je Person (1 = Stunden so viel wert wie der Durchschnitt)
        mitFaktor ? [{ t: 'Tagesfaktor', b: 12, f: '0.0000', r: true }] : [], [{ t: 'Regeln', b: 52, umbruch: true }]);
      var bew = function (b) { return Number(TG.Bruch.von(b).durch(60).alsText(4).replace(',', '.')); };
      // Tagesfaktor ungerundet (so genau wie eine Excel-Zahl), damit man den Betrag mit der Formel im Blatt nachrechnen kann; angezeigt mit 4 Stellen
      var faktor = function (x) { return (x.tagesfaktor === undefined || x.tagesfaktor === null) ? '' : Number(TG.Bruch.von(x.tagesfaktor).alsText(15).replace(',', '.')); };
      var bew2 = function (b) { return Number(TG.Bruch.von(b).durch(60).alsText(2).replace(',', '.')); };
      // Tagesmodus: eine Textzeile, woraus der Topf besteht
      function teileZeile(ws, a) {
        if (a.tagesgenau !== true) return;
        var tz = ws.getRow(ws.naechste++);
        ws.mergeCells(tz.number, 1, tz.number, ws.spalten.length);
        var tx = tagesTeile(a).textContent;
        tz.getCell(1).value = tx; tz.getCell(1).alignment = { wrapText: true, vertical: 'top' }; tz.height = Math.max(30, textHoehe(tx, breiteVon(ws, 1, ws.spalten.length)));
      }
      function rechenBlatt(ws, a) {
        a.zeilen.forEach(function (x) {
          zeile(ws, [x.personalNr, x.name, zeitwert(x.minutenExport), zeitwert(x.minuten), x.faktorProzent, bew(x.bewerteteMinuten), eur(x.betragCent, 4)].concat(mitFaktor ? [faktor(x)] : [], [x.regeln.map(function (r) { return r.text; }).join('; ')]));
        });
        zeile(ws, ['', 'Summe', '', zeitwert(a.summeMinuten), '', bew(a.summeBewerteteMinuten), eur(a.summeBetragCent, 4)].concat(mitFaktor ? [''] : [], ['']), 'summe');
      }
      var titelVon = function (a) { return prozent(a.anteilBp) + ' · Topf ' + euroB(a.topfCent) + (a.zuschlagCent ? ' (inkl. Zuschlag ' + euro(a.zuschlagCent) + ')' : '') + ' · ' + satzText(a); };
      erg.abteilungen.forEach(function (a) {
        var ws = blatt('Rechnung ' + a.name, 'Rechnung ' + a.name + ' · ' + titelVon(a), rechenSpalten, true);
        teileZeile(ws, a);
        kopf(ws, true);
        rechenBlatt(ws, a);
      });
      erg.sonderlisten.forEach(function (l, i) {
        var ws = blatt('Liste ' + (i + 1) + ' ' + l.name, l.name + ' (' + tageText(l.tage) + ') · ' + euro(l.gesamtsummeCent), rechenSpalten, true);
        l.abteilungen.filter(function (a) { return a.zeilen.length; }).forEach(function (a) {
          zwischentitel(ws, a.name + ' · ' + titelVon(a));
          teileZeile(ws, a);
          kopf(ws, false);
          rechenBlatt(ws, a);
        });
      });

      // Tagesmodus: Trinkgeld je Tag, je tagesgenauer Abteilung Topf, bewertete Stunden und Euro je bewertete Stunde
      if (mitTagen(erg)) {
        var sp = tageSpalten(erg), tSummen = tageSummen(erg, sp);
        // Spalte Datum so breit, dass die (fetten) Namen der Summenzeilen ganz zu sehen sind („Summe Feiertag“)
        var datumBreite = tSummen.reduce(function (m, ts) { return Math.max(m, ts.name.length + 2); }, 12);
        var tSpalten = [{ t: 'Datum', b: datumBreite }, { t: 'Tag', b: 6 }, { t: 'Trinkgeld', b: 14, f: EURO, r: true }].concat(sp.mitListe ? [{ t: 'Liste', b: 20 }] : []);
        sp.ids.forEach(function (id) { tSpalten.push({ t: 'Topf ' + sp.namen[id], b: 15, f: EURO4, r: true }, { t: 'bew. Std. ' + sp.namen[id], b: 13, f: '0.00', r: true }, { t: '€ je bew. Std. ' + sp.namen[id], b: 14, f: EURO, r: true }); });
        var wt = blatt('Tage', 'Trinkgeld je Tag · ' + monatName(monat), tSpalten, sp.ids.length > 1);
        kopf(wt, true);
        erg.tage.forEach(function (t) {
          var w = [datumText(t.datum), wochentag(t.datum), t.cent / 100].concat(sp.mitListe ? [t.liste === 'haupt' ? '' : t.listeName] : []);
          sp.ids.forEach(function (id) {
            var x = t.abteilungen[id];
            if (!x) { w.push('', '', ''); return; }
            w.push(eur(x.topfCent, 4), bew2(x.bewerteteMinuten), x.imMonatsteil ? (TG.Bruch.von(x.topfCent).istNull() ? '' : 'niemand da') : eur(x.satzCentJeStunde));
          });
          zeile(wt, w);
        });
        tSummen.forEach(function (ts) {
          var tf = [ts.name, '', ts.cent / 100].concat(sp.mitListe ? [''] : []);
          sp.ids.forEach(function (id) { tf.push(ts.topf ? eur(ts.topf[id], 4) : '', ts.gew ? bew2(ts.gew[id]) : '', ''); });
          zeile(wt, tf, 'summe');
        });
        wt.naechste++;
        var lz = wt.getRow(wt.naechste++);
        wt.mergeCells(lz.number, 1, lz.number, tSpalten.length);
        lz.getCell(1).value = TAGE_LEGENDE; lz.getCell(1).alignment = { wrapText: true, vertical: 'top' }; lz.getCell(1).font = { size: 9, color: { argb: 'FF5F5B52' } };
        lz.height = textHoehe(TAGE_LEGENDE, breiteVon(wt, 1, tSpalten.length), 'klein');
      }

      // 4. Regeln und feste Anteile
      if (kt.differenzen.length || erg.festeAnteile.length) {
        var r = blatt('Regeln', 'Angewendete Regeln', [{ t: 'Name', b: 30 }, { t: 'Abteilung / Liste', b: 30 }, { t: 'Regel', b: 60, umbruch: true }, { t: 'Stunden', b: 11, r: true }], true);
        if (kt.differenzen.length) {
          kopf(r, true);
          kt.differenzen.forEach(function (x) { zeile(r, [x.name, abt[x.abteilung].name + (x.liste !== 'haupt' ? ' · ' + x.listeName : ''), x.text, (x.deltaMin > 0 ? '+' : '') + std(x.deltaMin)]); });
        }
        if (erg.festeAnteile.length) {
          zwischentitel(r, 'Feste Anteile');
          r.spalten = [{ t: 'Name' }, { t: 'Liste' }, { t: 'Anteil' }, { t: 'Betrag', f: EURO4, r: true }];
          kopf(r, false);
          erg.festeAnteile.forEach(function (x) { zeile(r, [x.name, x.listeName, prozent(x.anteilBp), eur(x.betragCent, 4)]); });
        }
      }

      return wb.xlsx.writeBuffer().then(function (puffer) {
        var blob = new Blob([puffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        var url = URL.createObjectURL(blob);
        var a = h('a', { href: url, download: 'Trinkgeld_' + monat + (k.status === 'freigegeben' ? '' : '_' + k.status.toUpperCase()) + '.xlsx' });
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
        return wb;
      });
    });
  }

  // ------------------------------------------------------------ für verwaltung.js
  window.App = {
    h: h, leere: leere, feld: feld, auswahl: auswahl, meldung: meldung, tabelle: tabelle, knopf: knopf, formular: formular, dialog: dialog,
    api: api, darf: darf, rahmen: rahmen, ladeSeite: ladeSeite, fehlerSeite: fehlerSeite, SEITEN: SEITEN, ROLLEN: ROLLEN, zustand: zustand,
    std: std, prozent: prozent, centAusText: centAusText, monatName: monatName, zeit: zeit, aktuellerMonat: aktuellerMonat, minutenAusEingabe: minutenAusEingabe,
    stufenFelder: stufenFelder, ladeXlsx: ladeXlsx, abteilungsWahl: abteilungsWahl, zeige: zeige
  };
  document.addEventListener('DOMContentLoaded', zeige);
})();
