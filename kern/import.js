// ERZEUGT aus core/import.js. Nicht hier ändern, sondern dort; dann "npm run build".
// Import: austauschbare Adapter pro Quelle. Jeder Adapter übersetzt eine Tabelle in das interne Format.
// Eine "Tabelle" ist { zeilen: [ [zelle, ...], ... ] } mit zelle = { text, zahl, formel } (jeweils null, wenn leer).
// Bei unbekanntem Aufbau wird abgebrochen (ImportFehler), nie geraten.
var TG = (typeof globalThis.TG !== 'undefined') ? globalThis.TG : (globalThis.TG = {});

(function (TG) {
  'use strict';

  function ImportFehler(text, zeile) {
    this.name = 'ImportFehler';
    this.message = text;
    this.zeile = zeile || null;
  }
  ImportFehler.prototype = Object.create(Error.prototype);

  var LEER = { text: null, zahl: null, formel: null };
  // Ab dieser Dauer (Minuten) ohne Unterbrechung gestempelt gibt der Import eine Warnung aus.
  var LANGE_ANWESENHEIT_MIN = 16 * 60;

  function zelle(tabelle, r, c) {
    var z = tabelle.zeilen[r];
    return (z && z[c]) || LEER;
  }
  function textVon(z) {
    return (z.text === null || z.text === undefined) ? '' : String(z.text).trim();
  }

  // Ein SheetJS-Blatt in das Tabellenformat übersetzen. XLSX ist die SheetJS-Bibliothek.
  function blattZuTabelle(ws, XLSX) {
    var zeilen = [];
    if (!ws || !ws['!ref']) return { zeilen: zeilen };
    var b = XLSX.utils.decode_range(ws['!ref']);
    for (var r = b.s.r; r <= b.e.r; r++) {
      var zeile = [];
      for (var c = b.s.c; c <= b.e.c; c++) {
        var cell = ws[XLSX.utils.encode_cell({ r: r, c: c })];
        if (!cell) { zeile.push(LEER); continue; }
        var z = { text: null, zahl: null, formel: cell.f ? String(cell.f) : null };
        if (cell.t === 'n') { z.zahl = cell.v; z.text = (cell.w !== undefined) ? String(cell.w) : String(cell.v); }
        else if (cell.t === 's' || cell.t === 'str') { z.text = String(cell.v); }
        else if (cell.t === 'b') { z.text = cell.v ? 'WAHR' : 'FALSCH'; }
        else if (cell.t === 'd') { z.text = (cell.w !== undefined) ? String(cell.w) : String(cell.v); }
        // Fehlerwerte (t === 'e') und leere Zellen bleiben ohne Text
        zeile.push(z);
      }
      zeilen.push(zeile);
    }
    return { zeilen: zeilen };
  }

  // ---------------------------------------------------------------- lohn-ag.de

  var LOHNAG_SPALTEN = ['Personal-Nr.', 'Anzeigename', 'Nachname', 'Vorname', 'Kostenstelle', 'Kostenträger',
    'Datum', 'Von', 'Bis', 'Pause', 'Bruttozeit', 'Nettozeit', 'Sonderzeit', 'Kommentar'];

  function lohnagKopfzeile(tabelle) {
    var max = Math.min(tabelle.zeilen.length, 5);
    for (var r = 0; r < max; r++) {
      var passt = true;
      for (var c = 0; c < LOHNAG_SPALTEN.length; c++) {
        if (textVon(zelle(tabelle, r, c)) !== LOHNAG_SPALTEN[c]) { passt = false; break; }
      }
      if (passt) return r;
    }
    return -1;
  }

  function lohnagLese(tabelle) {
    var Z = TG.Zeit;
    var kopf = lohnagKopfzeile(tabelle);
    if (kopf < 0) throw new ImportFehler('Kopfzeile des lohn-ag-Exports nicht gefunden.');

    var zeilen = [], warnungen = [], handbearbeitet = false;

    function pflichtZeit(r, c, name) {
      var t = textVon(zelle(tabelle, r, c));
      var m = Z.minutenAusText(t);
      if (m === null) throw new ImportFehler('Zeile ' + (r + 1) + ': Spalte "' + name + '" ist keine Zeit (hh:mm): "' + t + '"', r + 1);
      return m;
    }

    for (var r = kopf + 1; r < tabelle.zeilen.length; r++) {
      var leer = true;
      for (var c = 0; c < 13; c++) { if (textVon(zelle(tabelle, r, c)) !== '' || zelle(tabelle, r, c).formel) { leer = false; break; } }
      if (leer) continue;

      var nr = textVon(zelle(tabelle, r, 0));
      if (nr === '') throw new ImportFehler('Zeile ' + (r + 1) + ': Personal-Nr. fehlt.', r + 1);
      var name = textVon(zelle(tabelle, r, 1));
      if (name === '') throw new ImportFehler('Zeile ' + (r + 1) + ': Anzeigename fehlt.', r + 1);
      var datumText = textVon(zelle(tabelle, r, 6));
      var datum = Z.isoAusDatum(datumText);
      if (!datum) throw new ImportFehler('Zeile ' + (r + 1) + ': Datum ungültig: "' + datumText + '"', r + 1);

      var von = pflichtZeit(r, 7, 'Von'), bis = pflichtZeit(r, 8, 'Bis'), pause = pflichtZeit(r, 9, 'Pause');
      var brutto = pflichtZeit(r, 10, 'Bruttozeit'), netto = pflichtZeit(r, 11, 'Nettozeit');

      // Sonderzeit: "-" = Arbeitszeit. In der handbearbeiteten Variante steht dort =WERT(Nettozeit).
      var sz = zelle(tabelle, r, 12), zeitart;
      if (sz.formel || sz.zahl !== null) {
        var formelOk = sz.formel ? /^=?\s*(WERT|VALUE)\s*\(/i.test(sz.formel) : true;
        if (!formelOk) throw new ImportFehler('Zeile ' + (r + 1) + ': unbekannte Formel in Spalte "Sonderzeit": ' + sz.formel, r + 1);
        if (sz.zahl !== null && Math.round(sz.zahl * 1440) !== netto) {
          throw new ImportFehler('Zeile ' + (r + 1) + ': Wert in Spalte "Sonderzeit" passt nicht zur Nettozeit.', r + 1);
        }
        zeitart = '-';
        handbearbeitet = true;
      } else if (/^=\s*(WERT|VALUE)\s*\(/i.test(textVon(sz))) {
        // Die Formel wurde in eine Textzelle getippt und nie ausgerechnet. In Excel fällt so eine Zeile
        // aus der Handsumme. Sie ist eine Arbeitszeile; die App meldet das.
        zeitart = '-';
        handbearbeitet = true;
        warnungen.push({ code: 'formel_als_text', zeile: r + 1, personalNr: nr, name: name,
          text: 'Zeile ' + (r + 1) + ' (' + name + ', ' + datum + '): In "Sonderzeit" steht die Formel als Text. Die Zeile wird als Arbeitszeit gezählt.' });
      } else {
        zeitart = textVon(sz);
        if (zeitart === '') throw new ImportFehler('Zeile ' + (r + 1) + ': Spalte "Sonderzeit" ist leer.', r + 1);
      }

      var km = zelle(tabelle, r, 13);
      var kommentar = (km.formel || km.zahl !== null) ? '' : textVon(km);

      zeilen.push({
        zeile: r + 1, personalNr: nr, name: name, datum: datum,
        vonMin: von, bisMin: bis, pauseMin: pause, bruttoMin: brutto, nettoMin: netto,
        zeitart: zeitart, kostenstelle: textVon(zelle(tabelle, r, 4)), kommentar: kommentar
      });
    }

    if (zeilen.length === 0) throw new ImportFehler('Der Export enthält keine Datenzeilen.');

    // Plausibilität, nur für Arbeitszeilen. Abweichungen werden gemeldet, nie korrigiert.
    var proPerson = {};
    zeilen.forEach(function (z) {
      if (z.zeitart !== '-') return;
      if (z.bruttoMin - z.pauseMin !== z.nettoMin) {
        warnungen.push({ code: 'brutto_pause_netto', zeile: z.zeile, personalNr: z.personalNr, name: z.name,
          text: 'Zeile ' + z.zeile + ' (' + z.name + ', ' + z.datum + '): Brutto − Pause ergibt nicht Netto.' });
      }
      var dauer = ((z.bisMin - z.vonMin) % 1440 + 1440) % 1440;
      if (dauer !== z.bruttoMin) {
        warnungen.push({ code: 'von_bis_brutto', zeile: z.zeile, personalNr: z.personalNr, name: z.name,
          text: 'Zeile ' + z.zeile + ' (' + z.name + ', ' + z.datum + '): Von/Bis passt nicht zur Bruttozeit.' });
      }
      (proPerson[z.personalNr] = proPerson[z.personalNr] || []).push(z);
    });
    Object.keys(proPerson).forEach(function (nr) {
      var liste = proPerson[nr].map(function (z) {
        var start = Z.tagNummer(z.datum) * 1440 + z.vonMin;
        var ende = Z.tagNummer(z.datum) * 1440 + z.bisMin + (z.bisMin < z.vonMin ? 1440 : 0);
        return { z: z, start: start, ende: ende };
      }).sort(function (a, b) { return a.start - b.start || a.ende - b.ende; });
      for (var i = 1; i < liste.length; i++) {
        var a = liste[i - 1], b = liste[i];
        if (a.start === b.start && a.ende === b.ende) {
          warnungen.push({ code: 'doppelt', zeile: b.z.zeile, personalNr: nr, name: b.z.name,
            text: 'Zeilen ' + a.z.zeile + ' und ' + b.z.zeile + ' (' + b.z.name + ', ' + b.z.datum + '): doppelter Eintrag.' });
        } else if (b.start < a.ende) {
          warnungen.push({ code: 'ueberlappung', zeile: b.z.zeile, personalNr: nr, name: b.z.name,
            text: 'Zeilen ' + a.z.zeile + ' und ' + b.z.zeile + ' (' + b.z.name + '): Einträge überlappen sich.' });
        }
      }
    });

    langeAnwesenheit(zeilen).forEach(function (w) { warnungen.push(w); });

    var monate = {};
    zeilen.forEach(function (z) { monate[z.datum.slice(0, 7)] = true; });
    var monatsListe = Object.keys(monate).sort();
    if (monatsListe.length > 1) {
      warnungen.push({ code: 'mehrere_monate', text: 'Der Export enthält mehrere Monate: ' + monatsListe.join(', ') });
    }

    return {
      quelle: 'lohn-ag',
      monat: monatsListe.length === 1 ? monatsListe[0] : null,
      handbearbeitet: handbearbeitet,
      zeilen: zeilen,
      warnungen: warnungen
    };
  }

  // Arbeitszeilen einer Person, die ohne Pause aneinander anschließen (oder sich überlappen) und zusammen länger als
  // 16 Stunden sind, z. B. wieder eingestempelt statt ausgestempelt: melden, nie korrigieren.
  // Arbeitet auf gelesenen Zeilen, damit auch schon gespeicherte Exporte geprüft werden können.
  // arbeitszeitarten: welche Zeitarten Arbeitszeit sind; ohne Angabe nur "-" (Arbeitszeit bei lohn-ag).
  function langeAnwesenheit(zeilen, arbeitszeitarten) {
    var Z = TG.Zeit, proPerson = {}, warnungen = [], arbeit = {};
    (arbeitszeitarten || ['-']).forEach(function (a) { arbeit[a] = true; });
    zeilen.forEach(function (z) {
      // nur Arbeitszeilen mit Beginn und Ende (ein Adapter ohne Uhrzeiten wird nicht geprüft)
      if (arbeit[z.zeitart] !== true || typeof z.datum !== 'string' || typeof z.vonMin !== 'number' || typeof z.bisMin !== 'number' || !isFinite(z.vonMin) || !isFinite(z.bisMin)) return;
      (proPerson[z.personalNr] = proPerson[z.personalNr] || []).push(z);
    });
    Object.keys(proPerson).forEach(function (nr) {
      var liste = proPerson[nr].map(function (z) {
        var start = Z.tagNummer(z.datum) * 1440 + z.vonMin;
        var ende = Z.tagNummer(z.datum) * 1440 + z.bisMin + (z.bisMin < z.vonMin ? 1440 : 0);
        return { z: z, start: start, ende: ende };
      }).sort(function (a, b) { return a.start - b.start || a.ende - b.ende || a.z.zeile - b.z.zeile; });
      var kette = null;
      function melde(k) {
        if (!k || k.ende - k.start <= LANGE_ANWESENHEIT_MIN) return;
        var n = k.zeilen.length;
        warnungen.push({ code: 'lange_anwesenheit', zeile: k.erste.zeile, personalNr: nr, name: k.erste.name, zeilen: k.zeilen,
          text: (n > 1 ? 'Zeilen ' + k.zeilen.slice(0, -1).join(', ') + ' und ' + k.zeilen[n - 1] : 'Zeile ' + k.zeilen[0]) + ' (' + k.erste.name + '): ab ' +
            k.erste.datum.split('-').reverse().join('.') + ' ' + ('0' + Z.textAusMinuten(k.erste.vonMin)).slice(-5) + ' Uhr ohne Unterbrechung ' + Z.textAusMinuten(k.ende - k.start) +
            ' Stunden eingestempelt. Bitte prüfen, ob vergessen wurde auszustempeln.' });
      }
      liste.forEach(function (x) {
        if (kette && x.start <= kette.ende) { kette.ende = Math.max(kette.ende, x.ende); kette.zeilen.push(x.z.zeile); return; }
        melde(kette);
        kette = { start: x.start, ende: x.ende, erste: x.z, zeilen: [x.z.zeile] };
      });
      melde(kette);
    });
    return warnungen;
  }

  // ---------------------------------------------------------------- Tagesliste (Trinkgeld je Tag)
  // Erwartet eine Kopfzeile mit einer Datumsspalte ("Datum" oder "Tag") und einer Betragsspalte ("Trinkgeld", "Tip",
  // "Betrag" oder "Summe"); ohne Kopfzeile Datum in Spalte A und Betrag in Spalte B.
  // Datum: TT.MM.JJJJ, JJJJ-MM-TT, Excel-Datum oder nur der Tag (1–31, dann gilt der Monat der Abrechnung).
  // Betrag in Euro: Zahl oder Text wie "1.234,56", "65,00 €", "65.5". Eine Zeile "Summe"/"Gesamt" wird mit der Summe verglichen.
  // Liefert { quelle: 'tagesliste', monat, tage: { 'JJJJ-MM-TT': cent }, summeCent, zeilen, warnungen }.

  function centAusZelle(z, ort) {
    if (z.zahl !== null && z.zahl !== undefined) {
      if (typeof z.zahl !== 'number' || !isFinite(z.zahl)) return null;
      var c = Math.round(z.zahl * 100);
      if (Math.abs(z.zahl * 100 - c) > 1e-6 || !Number.isSafeInteger(c)) return null;
      // Eine Textdatei mit .xls-Endung liest SheetJS ohne raw so, dass aus "534,57" die Zahl 53457 wird.
      // Steht ein deutscher Betrag als Text daneben, muss er zur Zahl passen; sonst wird nicht geraten.
      var tz = textVon(z);
      if (/,\d{1,2}$/.test(tz.replace(/€|EUR|\s/gi, '')) && centAusText(tz) !== c) {
        throw new ImportFehler((ort ? ort + ': ' : '') + 'Zahl und Text der Zelle passen nicht zusammen ("' + tz + '" gelesen als ' + z.zahl + '). ' +
          'Die Datei bitte als echte Excel-Datei (XLSX) speichern oder als CSV mit Semikolon hochladen.');
      }
      return c;
    }
    return centAusText(textVon(z));
  }

  function centAusText(text) {
    var t = String(text).replace(/€|&euro;|EUR/gi, '').replace(/\s+/g, '');
    if (t === '' || t === '-') return null;
    var neg = false;
    if (t[0] === '-') { neg = true; t = t.slice(1); }
    var euro, cent;
    var m = /^(\d{1,3}(?:\.\d{3})+|\d+),(\d{1,2})$/.exec(t) || /^(\d{1,3}(?:\.\d{3})+|\d+)$/.exec(t);
    if (m) { euro = m[1].replace(/\./g, ''); cent = m[2] || '0'; }
    else if ((m = /^(\d+)\.(\d{1,2})$/.exec(t))) { euro = m[1]; cent = m[2]; }
    else return null;
    if (cent.length === 1) cent += '0';
    var wert = parseInt(euro, 10) * 100 + parseInt(cent, 10);
    if (!Number.isSafeInteger(wert)) return null;
    return neg ? -wert : wert;
  }

  function datumAusZelle(z, monat) {
    var t = textVon(z);
    var m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
    if (m) return TG.Zeit.isoAusDatum((m[1].length < 2 ? '0' : '') + m[1] + '.' + (m[2].length < 2 ? '0' : '') + m[2] + '.' + m[3]);
    m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
    if (m) return TG.Zeit.isoAusDatum(m[3] + '.' + m[2] + '.' + m[1]);
    var zahl = (z.zahl !== null && z.zahl !== undefined) ? z.zahl : (/^\d{1,2}\.?$/.test(t) ? parseInt(t, 10) : null);
    if (zahl === null || Math.floor(zahl) !== zahl) {
      // Excel-Datum mit Uhrzeit: nur der Tag zählt
      if (zahl !== null && zahl > 20000) zahl = Math.floor(zahl); else return null;
    }
    if (zahl >= 1 && zahl <= 31) {
      if (!monat) return null;
      return TG.Zeit.isoAusDatum((zahl < 10 ? '0' : '') + zahl + '.' + monat.slice(5, 7) + '.' + monat.slice(0, 4));
    }
    if (zahl > 20000 && zahl < 80000) {
      // Excel zählt Tage ab dem 30.12.1899
      var d = new Date(Date.UTC(1899, 11, 30) + zahl * 86400000);
      return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
    }
    return null;
  }

  function spaltenName(c) {
    var s = '';
    for (c = c + 1; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s;
    return s;
  }
  // Nur vollständige Daten (TT.MM.JJJJ, JJJJ-MM-TT, Excel-Datum), keine bloßen Tageszahlen
  function volldatum(z) {
    var t = textVon(z);
    if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(t) || /^\d{4}-\d{2}-\d{2}$/.test(t)) return datumAusZelle(z, null);
    if ((t === '' || /^[\d.,\/\s:-]+$/.test(t)) && z.zahl !== null && z.zahl !== undefined && z.zahl > 20000 && z.zahl < 80000) return datumAusZelle(z, null);
    return null;
  }

  // Kassenbericht: eine Kopfzeile mit den Tagen nebeneinander (TT.MM.JJJJ), links davon die Bezeichnung,
  // genau eine Zeile mit "Trinkgeld" in der Bezeichnung enthält die Beträge. Eine Spalte "Gesamt…" oder "Summe"
  // in der Kopfzeile ist die Kontrollsumme. Leere Spalten mit einem Datum außerhalb des Monats werden übergangen.
  // Liefert null, wenn die Tabelle nicht so aufgebaut ist.
  function leseTageslisteSpalten(tabelle, monat) {
    // Kopfzeile: die Zeile mit den meisten Tagen (eine Titelzeile "Zeitraum 01.11. bis 30.11." zählt nicht)
    var kopf = -1, daten = [], gleichViele = -1;
    for (var r = 0; r < Math.min(tabelle.zeilen.length, 10); r++) {
      var d = [];
      (tabelle.zeilen[r] || []).forEach(function (z, c) { var iso = volldatum(z || LEER); if (iso) d.push({ c: c, iso: iso }); });
      if (d.length < 2) continue;
      if (d.length > daten.length) { kopf = r; daten = d; gleichViele = -1; }
      else if (d.length === daten.length) gleichViele = r;
    }
    if (kopf < 0) return null;
    if (gleichViele >= 0) throw new ImportFehler('Tagesliste: Zeile ' + (kopf + 1) + ' und Zeile ' + (gleichViele + 1) + ' enthalten gleich viele Tage. Welche die Kopfzeile ist, ist nicht klar.', gleichViele + 1);
    (tabelle.zeilen[kopf] || []).forEach(function (z, c) {
      var t = textVon(z || LEER);
      if ((/^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(t) || /^\d{4}-\d{1,2}-\d{1,2}$/.test(t)) && !volldatum(z)) {
        throw new ImportFehler('Zeile ' + (kopf + 1) + ', Spalte ' + spaltenName(c) + ': Datum nicht lesbar: "' + t + '". Erwartet wird TT.MM.JJJJ.', kopf + 1);
      }
    });
    var erste = daten[0].c, treffer = [];
    for (var i = 0; i < tabelle.zeilen.length; i++) {
      if (i === kopf) continue;
      var name = '';
      for (var c = 0; c < erste && !name; c++) name = textVon(zelle(tabelle, i, c));
      if (/trinkgeld|\btips?\b/i.test(name)) treffer.push({ r: i, name: name });
    }
    if (!treffer.length) throw new ImportFehler('Tagesliste mit den Tagen in Zeile ' + (kopf + 1) + ': Es gibt keine Zeile mit "Trinkgeld" in der Bezeichnung (Spalte ' + spaltenName(0) + (erste > 1 ? '–' + spaltenName(erste - 1) : '') + ').', kopf + 1);
    if (treffer.length > 1) throw new ImportFehler('Tagesliste: Mehrere Zeilen mit "Trinkgeld" in der Bezeichnung (' + treffer.map(function (x) { return 'Zeile ' + (x.r + 1) + ' "' + x.name + '"'; }).join(', ') +
      '). Welche gilt, ist nicht klar; bitte nur eine Trinkgeldzeile hochladen.', treffer[1].r + 1);
    var zr = treffer[0].r, zeilenNr = zr + 1;
    // Spalte "Gesamt…"/"Summe…" der Kopfzeile: die Kontrollsumme
    var sSp = [];
    (tabelle.zeilen[kopf] || []).forEach(function (z, c) { if (c < erste || !volldatum(z || LEER)) { if (/gesamt|summe|total/i.test(textVon(z || LEER))) sSp.push(c); } });
    if (sSp.length > 1) throw new ImportFehler('Tagesliste: Mehrere Summenspalten in Zeile ' + (kopf + 1) + ' (' + sSp.map(spaltenName).join(', ') + ').', kopf + 1);
    // Ein Betrag rechts der Bezeichnung, über dem kein Tag steht, gehört zu keinem Tag: nicht raten
    var istTag = {};
    daten.forEach(function (x) { istTag[x.c] = true; });
    (tabelle.zeilen[zr] || []).forEach(function (z, c) {
      if (c < erste || istTag[c] || c === sSp[0] || istLeer(z || LEER)) return;
      throw new ImportFehler('Zeile ' + zeilenNr + ', Spalte ' + spaltenName(c) + ': Betrag "' + (textVon(z) || z.zahl) + '" ohne Tag in der Kopfzeile. Unklar, zu welchem Tag er gehört.', zeilenNr);
    });
    // Monat der Liste: der vorgegebene, sonst der einzige Monat der Spalten mit Betrag
    var ziel = monat || null;
    if (!ziel) {
      var gefunden = {};
      daten.forEach(function (x) { if (!istLeer(zelle(tabelle, zr, x.c))) gefunden[x.iso.slice(0, 7)] = true; });
      var g = Object.keys(gefunden);
      ziel = g.length === 1 ? g[0] : null;
    }
    var tage = {}, summe = 0, anzahl = 0, warnungen = [], uebergangen = [];
    daten.forEach(function (x) {
      var zb = zelle(tabelle, zr, x.c), ort = 'Zeile ' + zeilenNr + ', Spalte ' + spaltenName(x.c) + ' (' + x.iso + ')';
      if (istLeer(zb)) {
        if (ziel && x.iso.slice(0, 7) !== ziel) { uebergangen.push(x); return; }
        throw new ImportFehler(ort + ': Betrag fehlt. Tage ohne Trinkgeld bitte mit 0 eintragen.', zeilenNr);
      }
      var cent = centAusZelle(zb, ort);
      if (cent === null) throw new ImportFehler(ort + ': Betrag nicht lesbar: "' + (textVon(zb) || zb.zahl) + '". Tage ohne Trinkgeld bitte mit 0 eintragen.', zeilenNr);
      if (cent < 0) throw new ImportFehler(ort + ': Der Betrag ist negativ.', zeilenNr);
      if (Object.prototype.hasOwnProperty.call(tage, x.iso)) throw new ImportFehler(ort + ': Der Tag ' + x.iso + ' steht doppelt in der Liste.', zeilenNr);
      tage[x.iso] = cent; summe += cent; anzahl++;
    });
    if (uebergangen.length) warnungen.push({ code: 'spalten_uebergangen', tage: uebergangen.map(function (x) { return x.iso; }),
      text: 'Leere Spalte(n) außerhalb des Monats nicht berücksichtigt: ' + uebergangen.map(function (x) { return x.iso.slice(8) + '.' + x.iso.slice(5, 7) + '.' + x.iso.slice(0, 4) + ' (Spalte ' + spaltenName(x.c) + ')'; }).join(', ') + '.' });
    var kontrolle = null;
    if (sSp.length) {
      var zk = zelle(tabelle, zr, sSp[0]);
      if (!istLeer(zk)) {
        kontrolle = centAusZelle(zk, 'Zeile ' + zeilenNr + ', Spalte ' + spaltenName(sSp[0]));
        if (kontrolle === null) throw new ImportFehler('Zeile ' + zeilenNr + ', Spalte ' + spaltenName(sSp[0]) + ': Der Gesamtbetrag ist nicht lesbar: "' + (textVon(zk) || zk.zahl) + '".', zeilenNr);
      }
    }
    return abschlussTagesliste(tage, summe, anzahl, kontrolle, 'Der Gesamtbetrag', warnungen);
  }

  function pruefeRaster(tabelle) {
    if (!tabelle || !Array.isArray(tabelle.zeilen)) throw new ImportFehler('Keine Tabelle übergeben.');
    tabelle.zeilen.forEach(function (zeile, r) {
      if (zeile === null || zeile === undefined) return;
      if (!Array.isArray(zeile)) throw new ImportFehler('Zeile ' + (r + 1) + ': ungültiger Aufbau der Tabelle.', r + 1);
      zeile.forEach(function (z) {
        if (z === null || z === undefined) return;
        if (typeof z !== 'object' || (z.text !== null && z.text !== undefined && typeof z.text !== 'string') ||
          (z.zahl !== null && z.zahl !== undefined && (typeof z.zahl !== 'number' || !isFinite(z.zahl)))) {
          throw new ImportFehler('Zeile ' + (r + 1) + ': ungültige Zelle.', r + 1);
        }
      });
    });
  }
  function istLeer(z) { return textVon(z) === '' && (z.zahl === null || z.zahl === undefined); }

  function leseTagesliste(tabelle, monat) {
    pruefeRaster(tabelle);
    var kopf = -1, spDatum = -1, spBetrag = -1;
    for (var r = 0; r < Math.min(tabelle.zeilen.length, 10) && kopf < 0; r++) {
      var datum = [], betrag = [], vorrang = [];
      (tabelle.zeilen[r] || []).forEach(function (z, c) {
        var t = textVon(z || LEER).toLowerCase();
        if (/^(datum|tag)\b/.test(t)) datum.push(c);
        else if (/trinkgeld|^tips?\b/.test(t)) vorrang.push(c);
        else if (/^(betrag|summe)\b/.test(t)) betrag.push(c);
      });
      var b = vorrang.length ? vorrang : betrag;
      // "Datum | Tag | Trinkgeld": Tag ist dann der Wochentag, das Datum steht unter "Datum"
      if (datum.length > 1) {
        var nurDatum = datum.filter(function (c) { return /^datum\b/.test(textVon(zelle(tabelle, r, c)).toLowerCase()); });
        if (nurDatum.length === 1) datum = nurDatum;
      }
      if (datum.length && b.length) {
        if (datum.length > 1 || b.length > 1) throw new ImportFehler('Zeile ' + (r + 1) + ': Mehrere Spalten für Datum oder Betrag. Bitte nur eine Spalte "Datum" und eine Spalte "Trinkgeld" verwenden.', r + 1);
        kopf = r; spDatum = datum[0]; spBetrag = b[0];
      }
    }
    var ohneKopf = false;
    if (kopf < 0) {
      // Kassenformat: Tage nebeneinander in Spalten
      var breit = leseTageslisteSpalten(tabelle, monat);
      if (breit) return breit;
      // ohne Kopfzeile: Datum in Spalte A, Betrag in Spalte B
      for (var r2 = 0; r2 < tabelle.zeilen.length; r2++) {
        if (istLeer(zelle(tabelle, r2, 0))) continue;
        if (datumAusZelle(zelle(tabelle, r2, 0), monat) && centAusZelle(zelle(tabelle, r2, 1)) !== null) { kopf = r2 - 1; spDatum = 0; spBetrag = 1; ohneKopf = true; }
        break;
      }
    }
    if (spDatum < 0) throw new ImportFehler('Aufbau der Tagesliste nicht erkannt. Erwartet wird eine Spalte "Datum" und eine Spalte "Trinkgeld" (oder ohne Kopfzeile: Datum in Spalte A, Betrag in Spalte B), ' +
      'oder wie im Kassenbericht die Tage nebeneinander in einer Kopfzeile und darunter eine Zeile mit "Trinkgeld" in der Bezeichnung.');

    var tage = {}, summe = 0, kontrolle = null, anzahl = 0, warnungen = [];
    for (var i = kopf + 1; i < tabelle.zeilen.length; i++) {
      var zd = zelle(tabelle, i, spDatum), zb = zelle(tabelle, i, spBetrag);
      var td = textVon(zd), tb = textVon(zb);
      if (istLeer(zd) && istLeer(zb)) continue;
      // Ein Wert in einer Spalte ohne Überschrift: meist eine CSV mit Komma als Trennzeichen, die "534,57" in zwei Zellen teilt
      (tabelle.zeilen[i] || []).forEach(function (z, c) {
        if (c === spDatum || c === spBetrag || istLeer(z || LEER)) return;
        if (!ohneKopf && !istLeer(zelle(tabelle, kopf, c))) return;
        throw new ImportFehler('Zeile ' + (i + 1) + ', Spalte ' + spaltenName(c) + ': Wert "' + (textVon(z) || z.zahl) + '" ohne Spaltenüberschrift. ' +
          'Bei einer CSV-Datei mit Komma als Trennzeichen bitte Semikolon verwenden oder die Beträge in Anführungszeichen setzen.', i + 1);
      });
      // Komma-CSV mit Spalte rechts vom Betrag: "534,57" wird zu "534" | "57" und die 57 landet unter der Überschrift daneben
      var rechts = zelle(tabelle, i, spBetrag + 1);
      if (zb.zahl === null && rechts.zahl === null && /^-?\d+$/.test(tb) && /^\d{1,2}$/.test(textVon(rechts))) {
        throw new ImportFehler('Zeile ' + (i + 1) + ': Betrag "' + tb + '" und daneben "' + textVon(rechts) + '" sehen aus wie ein geteilter Betrag (' + tb + ',' + textVon(rechts) + '). ' +
          'Bei einer CSV-Datei mit Komma als Trennzeichen bitte Semikolon verwenden oder die Beträge in Anführungszeichen setzen.', i + 1);
      }
      if (/^(summe|gesamt|total)/i.test(td)) {
        kontrolle = centAusZelle(zb, 'Zeile ' + (i + 1));
        if (kontrolle === null) throw new ImportFehler('Zeile ' + (i + 1) + ': Die Summenzeile hat keinen lesbaren Betrag.', i + 1);
        continue;
      }
      if (istLeer(zd)) throw new ImportFehler('Zeile ' + (i + 1) + ': Datum fehlt (Betrag "' + (tb || zb.zahl) + '"). Eine Summenzeile bitte mit „Summe“ in der Datumsspalte beschriften.', i + 1);
      var iso = datumAusZelle(zd, monat);
      if (!iso) throw new ImportFehler('Zeile ' + (i + 1) + ': Datum nicht lesbar: "' + (td || zd.zahl) + '".', i + 1);
      if (istLeer(zb)) throw new ImportFehler('Zeile ' + (i + 1) + ' (' + iso + '): Betrag fehlt. Tage ohne Trinkgeld bitte mit 0 eintragen.', i + 1);
      var cent = centAusZelle(zb, 'Zeile ' + (i + 1) + ' (' + iso + ')');
      if (cent === null) throw new ImportFehler('Zeile ' + (i + 1) + ' (' + iso + '): Betrag nicht lesbar: "' + (tb || zb.zahl) + '". Tage ohne Trinkgeld bitte mit 0 eintragen.', i + 1);
      if (cent < 0) throw new ImportFehler('Zeile ' + (i + 1) + ' (' + iso + '): Der Betrag ist negativ.', i + 1);
      if (Object.prototype.hasOwnProperty.call(tage, iso)) throw new ImportFehler('Zeile ' + (i + 1) + ': Der Tag ' + iso + ' steht doppelt in der Liste.', i + 1);
      tage[iso] = cent; summe += cent; anzahl++;
    }
    return abschlussTagesliste(tage, summe, anzahl, kontrolle, 'Die Summenzeile', warnungen);
  }

  function euroText(cent) { return (cent < 0 ? '-' : '') + Math.floor(Math.abs(cent) / 100) + ',' + ('0' + (Math.abs(cent) % 100)).slice(-2); }

  // Gemeinsamer Schluss beider Formate: Summe prüfen, Monat bestimmen, fehlende Tage melden
  function abschlussTagesliste(tage, summe, anzahl, kontrolle, kontrollName, warnungen) {
    if (!anzahl) throw new ImportFehler('Die Tagesliste enthält keine Tage.');
    if (kontrolle !== null && kontrolle !== summe) {
      throw new ImportFehler(kontrollName + ' (' + euroText(kontrolle) + ' €) passt nicht zur Summe der Tage (' + euroText(summe) + ' €).');
    }
    var monate = {};
    Object.keys(tage).forEach(function (t) { monate[t.slice(0, 7)] = true; });
    var mListe = Object.keys(monate).sort();
    var m0 = mListe.length === 1 ? mListe[0] : null;
    if (m0) {
      var letzter = new Date(Date.UTC(+m0.slice(0, 4), +m0.slice(5, 7), 0)).getUTCDate(), fehlen = [];
      for (var t = 1; t <= letzter; t++) { var k = m0 + '-' + (t < 10 ? '0' : '') + t; if (!Object.prototype.hasOwnProperty.call(tage, k)) fehlen.push(k); }
      if (fehlen.length) warnungen.push({ code: 'tage_fehlen', tage: fehlen,
        text: 'Für ' + fehlen.length + ' Tag(e) steht kein Betrag: ' + fehlen.map(function (x) { return x.slice(8) + '.' + x.slice(5, 7) + '.'; }).join(', ') + '. Im Tagesmodus stoppt die Berechnung, wenn an einem dieser Tage jemand in einer tagesgenauen Abteilung gearbeitet hat; Tage ohne Trinkgeld bitte mit 0 eintragen. ' +
          'Die Summe der Liste enthält diese Tage nicht.' });
    }
    if (kontrolle === null) warnungen.push({ code: 'ohne_kontrolle', text: 'In der Tagesliste steht kein Gesamtbetrag und keine Summenzeile. Die Summe der Tage (' + euroText(summe) + ' €) konnte nicht gegengeprüft werden; bitte mit der Kasse vergleichen.' });
    return { quelle: 'tagesliste', monat: m0, tage: tage, summeCent: summe, zeilen: anzahl, warnungen: warnungen };
  }

  var ADAPTER = [
    { quelle: 'lohn-ag', erkenne: function (t) { return lohnagKopfzeile(t) >= 0; }, lese: lohnagLese }
    // Gastromatic-Adapter folgt, sobald eine echte Beispieldatei vorliegt.
  ];

  // Format am Aufbau erkennen und einlesen. Unbekannter Aufbau: Abbruch.
  function lese(tabelle) {
    if (!tabelle || !Array.isArray(tabelle.zeilen)) throw new ImportFehler('Keine Tabelle übergeben.');
    for (var i = 0; i < ADAPTER.length; i++) {
      if (ADAPTER[i].erkenne(tabelle)) return ADAPTER[i].lese(tabelle);
    }
    throw new ImportFehler('Unbekannter Dateiaufbau. Erwartet wird der lohn-ag-Export "Zeitnachweis für Arbeitnehmer".');
  }

  TG.Import = {
    ImportFehler: ImportFehler,
    blattZuTabelle: blattZuTabelle,
    lese: lese,
    leseTagesliste: leseTagesliste,
    langeAnwesenheit: langeAnwesenheit,
    LOHNAG_SPALTEN: LOHNAG_SPALTEN
  };
})(TG);

if (typeof module !== 'undefined') module.exports = TG;
