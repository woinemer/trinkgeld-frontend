// ERZEUGT aus core/zeit.js. Nicht hier ändern, sondern dort; dann "npm run build".
// Hilfen für Zeit- und Datumstexte. Alles in ganzen Minuten.
var TG = (typeof globalThis.TG !== 'undefined') ? globalThis.TG : (globalThis.TG = {});

(function (TG) {
  'use strict';

  // "08:30" -> 510, "198:00" -> 11880. Gibt null zurück, wenn der Text kein hh:mm ist.
  function minutenAusText(text) {
    if (typeof text !== 'string') return null;
    var m = /^\s*(\d{1,4}):([0-5]\d)(?::00)?\s*$/.exec(text);
    if (!m) return null;
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  }

  // 510 -> "8:30"
  function textAusMinuten(min) {
    var neg = min < 0;
    if (neg) min = -min;
    var h = Math.floor(min / 60), m = min % 60;
    return (neg ? '-' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  // "02.10.2026" -> "2026-10-02". Gibt null zurück, wenn ungültig.
  function isoAusDatum(text) {
    if (typeof text !== 'string') return null;
    var m = /^\s*(\d{2})\.(\d{2})\.(\d{4})\s*$/.exec(text);
    if (!m) return null;
    var t = parseInt(m[1], 10), mo = parseInt(m[2], 10), j = parseInt(m[3], 10);
    var d = new Date(Date.UTC(j, mo - 1, t));
    if (d.getUTCFullYear() !== j || d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== t) return null;
    return m[3] + '-' + m[2] + '-' + m[1];
  }

  // Tage seit 1970 für ein ISO-Datum (für Überlappungsprüfung)
  function tagNummer(iso) {
    return Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000);
  }

  TG.Zeit = {
    minutenAusText: minutenAusText,
    textAusMinuten: textAusMinuten,
    isoAusDatum: isoAusDatum,
    tagNummer: tagNummer
  };
})(TG);

if (typeof module !== 'undefined') module.exports = TG;
