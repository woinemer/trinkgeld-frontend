// Verwaltungsseiten: Mitarbeiter (Admin), Einstellungen, Benutzer und Protokoll (Superadmin).
(function () {
  'use strict';
  var A = window.App, h = A.h, api = A.api;

  // Sonderregel als lesbarer Text
  function regelText(r, name) {
    var o = r.optionen || {};
    var t = r.typ === 'deckel' ? 'Deckel ' + A.std(r.minuten) + ' h ' + (r.abteilung === '*' ? 'gesamt' : name(r.abteilung))
      : r.typ === 'fest' ? 'Feste Stunden ' + A.std(r.minuten) + ' h ' + name(r.abteilung) + ' (statt gestempelt)'
        : 'Pauschale ' + A.std(r.minuten) + ' h ' + name(r.abteilung);
    if (o.abzugVon) t += ', abgezogen von ' + name(o.abzugVon);
    if (o.kuerzungJeTagMin) t += ', minus ' + A.std(o.kuerzungJeTagMin) + ' h je Tag ' + o.kuerzungZeitart;
    return t;
  }

  function neuestesBis(liste, monat) {
    return liste.filter(function (x) { return x.gueltigAb <= monat; }).sort(function (a, b) { return a.gueltigAb < b.gueltigAb ? 1 : -1; })[0] || null;
  }

  // ------------------------------------------------------------ Mitarbeiter
  A.SEITEN.mitarbeiter = function () {
    if (!A.darf('admin')) { location.hash = '#/'; return; }
    A.ladeSeite('Mitarbeiter');
    var monat = A.aktuellerMonat();
    Promise.all([api('mitarbeiterListe'), api('stammdatenLies', { monat: monat })]).then(function (r) { baue(r[0], r[1].einstellungen, monat); },
      function (e) { A.fehlerSeite('Mitarbeiter', e); });
  };

  function baue(d, est, monat) {
    var neu = function () { A.SEITEN.mitarbeiter(); };
    var abt = {};
    est.abteilungen.forEach(function (a) { abt[a.id] = a; });
    var name = function (id) { return abt[id] ? abt[id].name : id; };

    var fehler = h('div', {});
    var fName = h('input', { type: 'text', maxlength: '120' }), fNr = h('input', { type: 'text', maxlength: '40' });
    var fQuelle = A.auswahl([['lohn-ag', 'lohn-ag.de'], ['gastromatic', 'Gastromatic']], 'lohn-ag');
    var fAb = h('input', { type: 'month', value: monat }), fAbt = A.abteilungsWahl(abt), fStufen = A.stufenFelder(abt);
    var anlegen = h('details', { class: 'karte' }, h('summary', {}, h('strong', { text: 'Neuen Mitarbeiter anlegen' })),
      A.formular(fehler, function () {
        if (!fAbt.value) throw new Error('Bitte die Stammabteilung wählen.');
        var daten = { name: fName.value, gueltigAb: fAb.value, stammabteilung: fAbt.value, stufen: fStufen.wert() };
        if (fNr.value.trim()) { daten.quelle = fQuelle.value; daten.personalNr = fNr.value.trim(); }
        return api('mitarbeiterAnlegen', daten).then(neu);
      }, [h('p', {}), h('div', { class: 'reihe' }, A.feld('Name', fName), A.feld('Personal-Nr. (leer, wenn die Person nicht stempelt)', fNr), A.feld('Quelle der Nummer', fQuelle)),
        h('div', { class: 'reihe' }, A.feld('gilt ab Monat', fAb), A.feld('Stammabteilung', fAbt)), fStufen.el, fehler,
        h('div', { class: 'knoepfe' }, h('button', { type: 'submit', class: 'haupt', text: 'Anlegen' }))]));

    var zeilen = d.mitarbeiter.slice().sort(function (a, b) { return (a.aktiv === b.aktiv) ? a.name.localeCompare(b.name, 'de') : (a.aktiv ? -1 : 1); }).map(function (m) {
      var hist = d.historie.filter(function (x) { return x.mitarbeiterId === m.id; });
      var jetzt = neuestesBis(hist, monat), spaeter = hist.filter(function (x) { return x.gueltigAb > monat; });
      var regeln = d.sonderregeln.filter(function (r) { return r.mitarbeiterId === m.id && (!r.gueltigBis || r.gueltigBis >= monat); });
      return [[m.name, m.aktiv ? null : h('span', { class: 'hinweis', text: 'ausgeschieden' })],
        (m.nummern || []).map(function (n) { return n.nr + (n.quelle === 'lohn-ag' ? '' : ' (' + n.quelle + ')'); }).join(', ') || '–',
        jetzt ? name(jetzt.stammabteilung) : '–',
        [jetzt ? Object.keys(jetzt.stufen).map(function (id) { return name(id) + ' ' + jetzt.stufen[id] + ' %'; }).join(', ') : '–',
          spaeter.map(function (x) { return h('span', { class: 'hinweis', text: 'ab ' + A.monatName(x.gueltigAb) + ': ' + name(x.stammabteilung) + ', ' + Object.keys(x.stufen).map(function (id) { return name(id) + ' ' + x.stufen[id] + ' %'; }).join(', ') }); })],
        regeln.map(function (r) { return h('div', { text: regelText(r, name) + (r.gueltigBis ? ' (bis ' + A.monatName(r.gueltigBis) + ')' : '') }); }),
        h('button', { type: 'button', class: 'mini', text: 'Bearbeiten', onclick: function () { bearbeite(m, jetzt, regeln, abt, monat, neu, est); } })];
    });

    A.rahmen([h('h1', { text: 'Mitarbeiter' }),
      h('p', { class: 'leise', text: 'Stand ' + A.monatName(monat) + '. Änderungen an Stufe, Abteilung und Sonderregeln gelten ab einem Monat; ältere Monate bleiben unverändert. Mitarbeiter werden nie gelöscht, nur als ausgeschieden markiert.' }),
      anlegen,
      h('div', { class: 'karte' }, A.tabelle([{ t: 'Name' }, { t: 'Personal-Nr.' }, { t: 'Stammabteilung' }, { t: 'Stufen' }, { t: 'Sonderregeln' }, { t: '' }], zeilen))]);
  }

  function bearbeite(m, jetzt, regeln, abt, monat, neu, est) {
    var name = function (id) { return abt[id] ? abt[id].name : id; };
    A.dialog(m.name, function (zu, fehler) {
      var fertig = function () { zu(); neu(); };
      var fName = h('input', { type: 'text', value: m.name, maxlength: '120' });
      var fAktiv = h('input', { type: 'checkbox', checked: m.aktiv });
      var fAb = h('input', { type: 'month', value: monat }), fAbt = A.abteilungsWahl(abt, jetzt ? jetzt.stammabteilung : ''), fStufen = A.stufenFelder(abt, jetzt ? jetzt.stufen : null);
      var rTyp = A.auswahl([['deckel', 'Deckel (höchstens so viele Stunden)'], ['fest', 'Feste Stunden (statt der gestempelten)'], ['pauschale', 'Pauschale (feste Stunden in einer weiteren Abteilung)']], 'deckel');
      var aktive = Object.keys(abt).filter(function (id) { return abt[id].aktiv; }).map(function (id) { return [id, abt[id].name]; });
      var rAbt = A.auswahl(aktive.concat([['*', 'alle Abteilungen zusammen (nur Deckel)']]), '', '– bitte wählen –');
      var rVon = A.auswahl(aktive, '', 'nichts abziehen (kommt obendrauf)');
      var rKuerz = h('input', { type: 'text', placeholder: 'z. B. 2:00, leer = keine' });
      var rZeitart = A.auswahl(Object.keys(est.zeitarten).filter(function (z) { return !est.zeitarten[z]; }).map(function (z) { return [z, z]; }), est.zeitarten.Urlaub === false ? 'Urlaub' : '');
      var nurPauschale = h('div', { hidden: true }, h('div', { class: 'reihe' }, A.feld('Stunden abziehen von', rVon), A.feld('Kürzung je Tag (Stunden)', rKuerz), A.feld('… für jeden Tag mit', rZeitart)),
        h('p', { class: 'klein leise', text: 'Beispiel: 40:00 Pauschale im Service, abgezogen von der Verwaltung, minus 2:00 je Urlaubstag.' }));
      rTyp.addEventListener('change', function () { nurPauschale.hidden = rTyp.value !== 'pauschale'; });
      var rStd = h('input', { type: 'text', placeholder: 'z. B. 198:00' }), rAb = h('input', { type: 'month', value: monat }), rKom = h('input', { type: 'text', maxlength: '300' });
      var nNr = h('input', { type: 'text', maxlength: '40' }), nQuelle = A.auswahl([['lohn-ag', 'lohn-ag.de'], ['gastromatic', 'Gastromatic']], 'gastromatic');
      return h('div', {}, fehler,
        h('h3', { text: 'Name und Status' }),
        h('div', { class: 'reihe' }, A.feld('Name', fName), h('div', { class: 'feld fest' }, h('label', {}, fAktiv, ' aktiv'))),
        h('div', { class: 'knoepfe' }, A.knopf('Speichern', '', fehler, function () {
          return api('mitarbeiterAendern', { id: m.id, name: fName.value, aktiv: fAktiv.checked }).then(fertig);
        })),
        h('h3', { text: 'Abteilung und Stufe ändern' }),
        h('div', { class: 'reihe' }, A.feld('gilt ab Monat', fAb), A.feld('Stammabteilung', fAbt)), fStufen.el,
        h('div', { class: 'knoepfe' }, A.knopf('Ab diesem Monat übernehmen', '', fehler, function () {
          if (!fAbt.value) throw new Error('Bitte die Stammabteilung wählen.');
          return api('mitarbeiterHistorieSetzen', { mitarbeiterId: m.id, gueltigAb: fAb.value, stammabteilung: fAbt.value, stufen: fStufen.wert() }).then(fertig);
        })),
        h('h3', { text: 'Sonderregeln' }),
        regeln.length ? regeln.map(function (r) {
          var bis = h('input', { type: 'month', value: monat });
          return h('div', { class: 'reihe' }, h('div', { class: 'feld', text: regelText(r, name) + ', seit ' + A.monatName(r.gueltigAb) + (r.kommentar ? ' (' + r.kommentar + ')' : '') }),
            A.feld('letzter Monat', bis), h('div', { class: 'fest knoepfe' }, A.knopf('Beenden', 'mini', fehler, function () { return api('sonderregelBeenden', { id: r.id, gueltigBis: bis.value }).then(fertig); }),
              A.knopf('Löschen', 'mini gefahr', fehler, function () {
                if (!window.confirm('Regel ganz löschen? Das ist für falsch angelegte Regeln gedacht. Soll sie nur ab einem Monat nicht mehr gelten, stattdessen „Beenden“ wählen.')) return null;
                return api('sonderregelLoeschen', { id: r.id }).then(fertig);
              })));
        }) : h('p', { class: 'leise klein', text: 'Keine laufende Sonderregel.' }),
        h('div', { class: 'reihe' }, A.feld('Art', rTyp), A.feld('Abteilung', rAbt), A.feld('Stunden im Monat', rStd)),
        nurPauschale,
        h('div', { class: 'reihe' }, A.feld('gilt ab Monat', rAb), A.feld('Kommentar', rKom)),
        h('div', { class: 'knoepfe' }, A.knopf('Sonderregel anlegen', '', fehler, function () {
          var min = A.minutenAusEingabe(rStd.value, false);
          if (min === null) throw new Error('Bitte Stunden als hh:mm eingeben.');
          if (!rAbt.value) throw new Error('Bitte die Abteilung wählen.');
          var daten = { mitarbeiterId: m.id, typ: rTyp.value, abteilung: rAbt.value, minuten: min, gueltigAb: rAb.value, kommentar: rKom.value };
          if (rTyp.value === 'pauschale') {
            if (rVon.value) daten.abzugVon = rVon.value;
            if (rKuerz.value.trim() !== '') {
              var k = A.minutenAusEingabe(rKuerz.value, false);
              if (k === null || k === 0) throw new Error('Kürzung je Tag: bitte Stunden als hh:mm eingeben.');
              if (!rZeitart.value) throw new Error('Bitte die Zeitart für die Kürzung wählen.');
              daten.kuerzungJeTagMin = k; daten.kuerzungZeitart = rZeitart.value;
            }
          }
          return api('sonderregelAnlegen', daten).then(fertig);
        })),
        h('h3', { text: 'Weitere Personal-Nr. (z. B. nach dem Wechsel zu Gastromatic)' }),
        h('div', { class: 'reihe' }, A.feld('Personal-Nr.', nNr), A.feld('Quelle', nQuelle),
          h('div', { class: 'fest' }, A.knopf('Hinzufügen', '', fehler, function () {
            return api('mitarbeiterNummerSetzen', { mitarbeiterId: m.id, quelle: nQuelle.value, personalNr: nNr.value.trim() }).then(fertig);
          }))),
        h('div', { class: 'knoepfe' }, h('button', { type: 'button', text: 'Schließen', onclick: zu })));
    });
  }

  // ------------------------------------------------------------ Einstellungen
  A.SEITEN.einstellungen = function () {
    if (!A.darf('superadmin')) { location.hash = '#/'; return; }
    A.ladeSeite('Einstellungen');
    Promise.all([api('einstellungenListe'), api('mitarbeiterListe')]).then(function (r) { baueEinstellungen(r[0], r[1].mitarbeiter); },
      function (e) { A.fehlerSeite('Einstellungen', e); });
  };

  function baueEinstellungen(d, mitarbeiter) {
    var monat = A.aktuellerMonat();
    var aktuell = neuestesBis(d.einstellungen, monat) || d.einstellungen[0];
    var w = JSON.parse(JSON.stringify(aktuell.wert));
    var fehler = h('div', {});
    var fAb = h('input', { type: 'month', value: monat });
    var fNachAbzug = h('input', { type: 'checkbox', checked: !!w.rundung.nachAbzug });
    var fVierAugen = h('input', { type: 'checkbox', checked: w.vierAugen !== false });
    var fRundung = A.auswahl([['halbe_euro', 'auf halbe und ganze Euro (unter 50 Cent ab, genau 50 bleibt, darüber auf)'], ['cent', 'nur auf Cent']], w.rundung.modus);

    var abtZeilen = [], abtKoerper = h('tbody', {});
    function abtZeile(a, neuZeile) {
      var z = { id: h('input', { type: 'text', value: a.id, disabled: !neuZeile, maxlength: '40' }), name: h('input', { type: 'text', value: a.name, maxlength: '60' }),
        anteil: h('input', { type: 'text', inputmode: 'decimal', value: String(a.anteilBp / 100).replace('.', ',') }),
        aktiv: h('input', { type: 'checkbox', checked: a.aktiv }),
        tagesgenau: h('input', { type: 'checkbox', checked: a.tagesgenau === true, title: 'Mit Tagesliste: Trinkgeld eines Tages nur an die, die an dem Tag gearbeitet haben' }),
        genau: A.auswahl([['minute', 'auf die Minute'], ['stunde', 'ganze Stunden, Minuten abschneiden']], a.stundenGenauigkeit),
        stufen: h('input', { type: 'text', value: a.stufen.join(', ') }) };
      abtZeilen.push(z);
      abtKoerper.appendChild(h('tr', {}, h('td', {}, z.id), h('td', {}, z.name), h('td', {}, z.anteil), h('td', {}, z.aktiv), h('td', {}, z.tagesgenau), h('td', {}, z.genau), h('td', {}, z.stufen)));
    }
    w.abteilungen.forEach(function (a) { abtZeile(a, false); });

    var zaZeilen = [], zaKoerper = h('tbody', {});
    function zaZeile(name, zaehlt, neuZeile) {
      var z = { name: h('input', { type: 'text', value: name, disabled: !neuZeile }), zaehlt: h('input', { type: 'checkbox', checked: zaehlt }) };
      zaZeilen.push(z);
      zaKoerper.appendChild(h('tr', {}, h('td', {}, z.name, name === '-' ? h('span', { class: 'klein leise', text: ' „-“ ist im lohn-ag-Export die normale Arbeitszeit' }) : null), h('td', {}, z.zaehlt)));
    }
    Object.keys(w.zeitarten).forEach(function (n) { zaZeile(n, w.zeitarten[n], false); });

    var kstZeilen = [], kstKoerper = h('tbody', {});
    function kstZeile(name, ziel, neuZeile) {
      var optionen = [['*', 'Stammabteilung des Mitarbeiters']].concat(w.abteilungen.map(function (a) { return [a.id, a.name]; }));
      var z = { name: h('input', { type: 'text', value: name, disabled: !neuZeile }), ziel: A.auswahl(optionen, ziel === null ? '*' : ziel, neuZeile ? '– bitte wählen –' : undefined),
        weg: h('input', { type: 'checkbox' }) };
      kstZeilen.push(z);
      kstKoerper.appendChild(h('tr', {}, h('td', {}, z.name), h('td', {}, z.ziel), h('td', {}, z.weg)));
    }
    Object.keys(w.kostenstellen).forEach(function (n) { kstZeile(n, w.kostenstellen[n], false); });

    var personen = mitarbeiter.filter(function (m) { return m.aktiv; }).sort(function (a, b) { return a.name.localeCompare(b.name, 'de'); }).map(function (m) { return [m.id, m.name]; });
    var festZeilen = [], festKoerper = h('tbody', {});
    function festZeile(x) {
      var z = { wer: A.auswahl(personen, x.mitarbeiterId, '– Person –'), anteil: h('input', { type: 'text', inputmode: 'decimal', value: x.anteilBp ? String(x.anteilBp / 100).replace('.', ',') : '' }) };
      festZeilen.push(z);
      festKoerper.appendChild(h('tr', {}, h('td', {}, z.wer), h('td', {}, z.anteil)));
    }
    (w.festeAnteile || []).forEach(festZeile);
    var ftZeilen = [], ftKoerper = h('tbody', {});
    function ftZeile(x) {
      var z = { name: h('input', { type: 'text', value: x.name, maxlength: '60' }),
        tage: h('input', { type: 'text', value: x.tage.map(function (t) { return parseInt(t.slice(3), 10) + '.' + parseInt(t.slice(0, 2), 10) + '.'; }).join(', '), placeholder: 'z. B. 25.12., 26.12.' }) };
      ftZeilen.push(z);
      ftKoerper.appendChild(h('tr', {}, h('td', {}, z.name), h('td', {}, z.tage)));
    }
    (w.feiertagslisten || []).forEach(ftZeile);

    function sammle() {
      var aus = { abteilungen: [], zeitarten: {}, kostenstellen: {}, rundung: { modus: fRundung.value, nachAbzug: fNachAbzug.checked }, festeAnteile: [], feiertagslisten: [], vierAugen: fVierAugen.checked };
      festZeilen.forEach(function (z) {
        if (z.anteil.value.trim() === '' && !z.wer.value) return;
        if (!z.wer.value) throw new Error('Fester Anteil: bitte die Person wählen.');
        var p = Number(z.anteil.value.trim().replace(',', '.'));
        if (!isFinite(p) || p <= 0) throw new Error('Fester Anteil: Prozentwert ungültig.');
        aus.festeAnteile.push({ mitarbeiterId: z.wer.value, anteilBp: Math.round(p * 100) });
      });
      ftZeilen.forEach(function (z) {
        if (!z.name.value.trim() && !z.tage.value.trim()) return;
        var tage = z.tage.value.split(/[,;\s]+/).filter(Boolean).map(function (t) {
          var m = /^(\d{1,2})\.(\d{1,2})\.?$/.exec(t);
          if (!m) throw new Error('Feiertagsliste „' + z.name.value + '“: Tag „' + t + '“ nicht verstanden. Erwartet wird Tag.Monat, z. B. 25.12.');
          return String(parseInt(m[2], 10)).padStart(2, '0') + '-' + String(parseInt(m[1], 10)).padStart(2, '0');
        });
        aus.feiertagslisten.push({ name: z.name.value.trim(), tage: tage });
      });
      abtZeilen.forEach(function (z) {
        if (!z.id.value.trim() && !z.name.value.trim()) return;
        var anteil = Number(z.anteil.value.trim().replace(',', '.'));
        if (!isFinite(anteil) || anteil < 0 || Math.round(anteil * 100) !== anteil * 100 && Math.abs(Math.round(anteil * 100) - anteil * 100) > 1e-6) throw new Error('Anteil von ' + z.name.value + ' ist ungültig (höchstens zwei Nachkommastellen).');
        var stufen = z.stufen.value.split(/[,;\s]+/).filter(Boolean).map(function (s) { return Number(s); });
        if (!stufen.length || stufen.some(function (s) { return !Number.isInteger(s) || s < 1; })) throw new Error('Stufen von ' + z.name.value + ': bitte ganze Prozentzahlen, durch Komma getrennt.');
        aus.abteilungen.push({ id: z.id.value.trim(), name: z.name.value.trim(), anteilBp: Math.round(anteil * 100), aktiv: z.aktiv.checked, tagesgenau: z.tagesgenau.checked, stundenGenauigkeit: z.genau.value, stufen: stufen });
      });
      zaZeilen.forEach(function (z) { if (z.name.value.trim()) aus.zeitarten[z.name.value.trim()] = z.zaehlt.checked; });
      kstZeilen.forEach(function (z) {
        if (!z.name.value.trim() || z.weg.checked) return;
        if (!z.ziel.value) throw new Error('Kostenstelle ' + z.name.value + ': bitte die Abteilung wählen.');
        aus.kostenstellen[z.name.value.trim()] = z.ziel.value === '*' ? null : z.ziel.value;
      });
      return aus;
    }

    A.rahmen([h('h1', { text: 'Einstellungen' }),
      h('p', { class: 'leise', text: 'Angezeigt wird der Stand, der seit ' + A.monatName(aktuell.gueltigAb) + ' gilt. Eine Änderung gilt ab dem gewählten Monat; freigegebene Monate bleiben unverändert.' }),
      A.formular(fehler, function () {
        return api('einstellungenSetzen', { gueltigAb: fAb.value, wert: sammle() }).then(function (r) {
          A.SEITEN.einstellungen();
          if (r.unveraenderteMonate.length) window.alert('Gespeichert. Diese freigegebenen Monate bleiben unverändert: ' + r.unveraenderteMonate.join(', '));
        });
      }, [
        h('div', { class: 'karte' }, h('h2', { text: 'Abteilungen und Aufteilung' }),
          h('p', { class: 'klein leise', text: 'Die Anteile der aktiven Abteilungen müssen zusammen 100 % ergeben. Abteilungen werden nicht gelöscht, nur deaktiviert. „tagesgenau“: Ist für einen Monat eine Tagesliste eingeschaltet, bekommt das Trinkgeld eines Tages in dieser Abteilung nur, wer an dem Tag dort gearbeitet hat. Ohne Haken verteilt die Abteilung ihren Topf wie bisher nach Monatsstunden.' }),
          h('div', { class: 'tabelle-rahmen' }, h('table', {}, h('thead', {}, h('tr', {}, ['Kennung', 'Name', 'Anteil %', 'aktiv', 'tagesgenau', 'Stunden', 'Stufen in %'].map(function (t) { return h('th', { text: t }); }))), abtKoerper)),
          h('button', { type: 'button', text: 'Abteilung hinzufügen', onclick: function () { abtZeile({ id: '', name: '', anteilBp: 0, aktiv: true, stundenGenauigkeit: 'minute', stufen: [100] }, true); } })),
        h('div', { class: 'karte' }, h('h2', { text: 'Zeitarten' }),
          h('p', { class: 'klein leise', text: 'Nur angekreuzte Zeitarten zählen als gearbeitete Stunden. Taucht im Export eine unbekannte Zeitart auf, stoppt die Berechnung.' }),
          h('div', { class: 'tabelle-rahmen' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', { text: 'Zeitart' }), h('th', { text: 'zählt' }))), zaKoerper)),
          h('button', { type: 'button', text: 'Zeitart hinzufügen', onclick: function () { zaZeile('', false, true); } })),
        h('div', { class: 'karte' }, h('h2', { text: 'Kostenstellen' }),
          h('p', { class: 'klein leise', text: 'Schichten mit Kostenstelle gehen in die zugeordnete Abteilung, Schichten ohne Kostenstelle in die Stammabteilung.' }),
          h('div', { class: 'tabelle-rahmen' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', { text: 'Kostenstelle (wie im Export)' }), h('th', { text: 'zählt für' }), h('th', { text: 'entfernen' }))), kstKoerper)),
          h('button', { type: 'button', text: 'Kostenstelle hinzufügen', onclick: function () { kstZeile('', '', true); } })),
        h('div', { class: 'karte' }, h('h2', { text: 'Feste Anteile für einzelne Personen' }),
          h('p', { class: 'klein leise', text: 'Die Person bekommt diesen Prozentsatz jeder Trinkgeldsumme, unabhängig von ihren Stunden. Die Anteile der Abteilungen und die festen Anteile müssen zusammen 100 % ergeben. Zum Entfernen Person und Prozent leeren.' }),
          h('div', { class: 'tabelle-rahmen' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', { text: 'Person' }), h('th', { text: 'Anteil %' }))), festKoerper)),
          h('button', { type: 'button', text: 'Festen Anteil hinzufügen', onclick: function () { festZeile({ mitarbeiterId: '', anteilBp: 0 }); } })),
        h('div', { class: 'karte' }, h('h2', { text: 'Feiertage mit eigener Liste' }),
          h('p', { class: 'klein leise', text: 'Für diese Tage schlägt die App in der Abrechnung eine eigene Liste vor. Angelegt wird sie erst dort; ohne Liste zählen die Tage ganz normal im Monat. Zum Entfernen Name und Tage leeren.' }),
          h('div', { class: 'tabelle-rahmen' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', { text: 'Name' }), h('th', { text: 'Tage (Tag.Monat)' }))), ftKoerper)),
          h('button', { type: 'button', text: 'Feiertagsliste hinzufügen', onclick: function () { ftZeile({ name: '', tage: [] }); } })),
        h('div', { class: 'karte' }, h('h2', { text: 'Rundung der Auszahlung' }), A.feld('Regel', fRundung),
          h('label', {}, fNachAbzug, ' Nach einem Abzug noch einmal runden'),
          h('p', { class: 'klein leise', text: 'Beispiel: 124,00 € minus 12,30 € Abzug ergibt 111,70 €. Mit Haken kommen 112,00 € in die Tasche, ohne Haken 111,70 €. Die Differenz steht als Zuschuss Betrieb oder Rest Trinkgeld in der Aufstellung.' })),
        h('div', { class: 'karte' }, h('h2', { text: 'Freigabe' }),
          h('label', {}, fVierAugen, ' 4-Augen-Prinzip: Wer eine Abrechnung erstellt hat, darf sie nicht selbst freigeben'),
          h('p', { class: 'klein leise', text: 'Mit Haken braucht jede Freigabe eine zweite Person mit Admin-Rechten. Ein Superadmin darf immer auch selbst freigeben; das steht dann im Protokoll. Ohne Haken darf jeder Admin seine eigene Abrechnung freigeben.' })),
        h('div', { class: 'karte' }, fehler, h('div', { class: 'reihe' }, A.feld('Änderung gilt ab Monat', fAb),
          h('div', { class: 'fest' }, h('button', { type: 'submit', class: 'haupt', text: 'Einstellungen speichern' }))))]),
      h('div', { class: 'karte' }, h('h2', { text: 'Bisherige Stände' }), h('ul', {}, d.einstellungen.map(function (e) { return h('li', { text: 'gültig ab ' + A.monatName(e.gueltigAb) }); })))]);
  }

  // ------------------------------------------------------------ Benutzer
  A.SEITEN.benutzer = function () {
    if (!A.darf('superadmin')) { location.hash = '#/'; return; }
    A.ladeSeite('Benutzer');
    api('benutzerListe').then(function (d) {
      var neu = function () { A.SEITEN.benutzer(); };
      var fehler = h('div', {}), f2 = h('div', {});
      var fName = h('input', { type: 'text', maxlength: '120' }), fMail = h('input', { type: 'email' });
      var rollen = Object.keys(A.ROLLEN).map(function (r) { return [r, A.ROLLEN[r]]; });
      var fRolle = A.auswahl(rollen, 'user');
      var STATUS = { aktiv: 'aktiv', eingeladen: 'eingeladen, Passwort noch nicht gesetzt', deaktiviert: 'deaktiviert' };
      A.rahmen([h('h1', { text: 'Benutzer' }),
        h('div', { class: 'karte' }, h('h2', { text: 'Benutzer einladen' }), A.formular(fehler, function () {
          return api('benutzerAnlegen', { name: fName.value, email: fMail.value, rolle: fRolle.value }).then(neu);
        }, [h('div', { class: 'reihe' }, A.feld('Name', fName), A.feld('E-Mail', fMail), A.feld('Rolle', fRolle),
          h('div', { class: 'fest' }, h('button', { type: 'submit', class: 'haupt', text: 'Einladung senden' }))), fehler,
          h('p', { class: 'klein leise', text: 'Die Person bekommt eine Mail mit einem Link (72 Stunden gültig) und legt ihr Passwort selbst fest.' })])),
        h('div', { class: 'karte' }, f2, A.tabelle([{ t: 'Name' }, { t: 'E-Mail' }, { t: 'Rolle' }, { t: 'Status' }, { t: '' }], d.benutzer.map(function (b) {
          var selbst = b.id === A.zustand.benutzer.id;
          var rolle = A.auswahl(rollen, b.rolle);
          rolle.disabled = selbst;
          rolle.addEventListener('change', function () {
            A.leere(f2);
            api('benutzerAendern', { id: b.id, rolle: rolle.value }).then(neu, function (e) { f2.appendChild(A.meldung('fehler', e.message)); rolle.value = b.rolle; });
          });
          return [b.name + (selbst ? ' (du)' : ''), b.email, rolle, STATUS[b.status],
            selbst ? null : h('div', { class: 'knoepfe' },
              b.status === 'eingeladen' ? A.knopf('Einladung erneut senden', 'mini', f2, function () { return api('einladungErneut', { id: b.id }).then(function () { f2.appendChild(A.meldung('gut', 'Einladung an ' + b.email + ' gesendet.')); }); }) : null,
              b.status === 'deaktiviert' ? A.knopf('Aktivieren', 'mini', f2, function () { return api('benutzerAendern', { id: b.id, aktiv: true }).then(neu); })
                : A.knopf('Deaktivieren', 'mini gefahr', f2, function () { return api('benutzerAendern', { id: b.id, aktiv: false }).then(neu); }))];
        })))]);
    }, function (e) { A.fehlerSeite('Benutzer', e); });
  };

  // ------------------------------------------------------------ Protokoll
  A.SEITEN.protokoll = function () {
    if (!A.darf('superadmin')) { location.hash = '#/'; return; }
    A.ladeSeite('Protokoll');
    api('protokollLies', { anzahl: 500 }).then(function (d) {
      A.rahmen([h('h1', { text: 'Protokoll' }),
        h('p', { class: 'leise', text: 'Die letzten ' + d.eintraege.length + ' von ' + d.gesamt + ' Einträgen, neueste zuerst.' }),
        h('div', { class: 'karte' }, A.tabelle([{ t: 'Zeit' }, { t: 'Wer' }, { t: 'Bereich' }, { t: 'Objekt' }, { t: 'alt' }, { t: 'neu' }], d.eintraege.map(function (e) {
          return [A.zeit(e.zeit), e.benutzer || '–', e.bereich, h('span', { class: 'klein', text: e.objekt }), h('span', { class: 'klein', text: e.alt }), h('span', { class: 'klein', text: e.neu })];
        })))]);
    }, function (e) { A.fehlerSeite('Protokoll', e); });
  };
})();
