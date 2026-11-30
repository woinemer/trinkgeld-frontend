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
    LOHNAG_SPALTEN: LOHNAG_SPALTEN
  };
})(TG);

if (typeof module !== 'undefined') module.exports = TG;
