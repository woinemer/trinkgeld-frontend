// ERZEUGT aus core/bruch.js. Nicht hier ändern, sondern dort; dann "npm run build".
// Exakte Bruchrechnung mit BigInt. Kein Sheets-Zugriff, läuft in Apps Script (V8), Node und Browser.
// Wichtig: keine BigInt-Literale wie 0n schreiben, sondern BigInt(0). Apps Script lehnt die Literale beim Hochladen ab.
var TG = (typeof globalThis.TG !== 'undefined') ? globalThis.TG : (globalThis.TG = {});

(function (TG) {
  'use strict';

  function ggt(a, b) {
    if (a < BigInt(0)) a = -a;
    if (b < BigInt(0)) b = -b;
    while (b !== BigInt(0)) { var t = a % b; a = b; b = t; }
    return a;
  }

  function zuBigInt(x) {
    if (typeof x === 'bigint') return x;
    if (typeof x === 'number') {
      if (!Number.isSafeInteger(x)) throw new Error('Bruch: nur ganze Zahlen erlaubt, bekommen: ' + x);
      return BigInt(x);
    }
    if (typeof x === 'string' && /^-?\d+$/.test(x)) return BigInt(x);
    throw new Error('Bruch: ungültiger Wert ' + String(x));
  }

  function Bruch(z, n) {
    z = zuBigInt(z);
    n = (n === undefined) ? BigInt(1) : zuBigInt(n);
    if (n === BigInt(0)) throw new Error('Bruch: Nenner 0');
    if (n < BigInt(0)) { z = -z; n = -n; }
    var g = ggt(z, n);
    if (g > BigInt(1)) { z = z / g; n = n / g; }
    this.z = z;
    this.n = n;
    Object.freeze(this);
  }

  Bruch.von = function (x) {
    if (x instanceof Bruch) return x;
    if (x && typeof x === 'object' && 'z' in x && 'n' in x) return new Bruch(x.z, x.n);
    return new Bruch(x);
  };

  Bruch.prototype.plus = function (o) { o = Bruch.von(o); return new Bruch(this.z * o.n + o.z * this.n, this.n * o.n); };
  Bruch.prototype.minus = function (o) { o = Bruch.von(o); return new Bruch(this.z * o.n - o.z * this.n, this.n * o.n); };
  Bruch.prototype.mal = function (o) { o = Bruch.von(o); return new Bruch(this.z * o.z, this.n * o.n); };
  Bruch.prototype.durch = function (o) {
    o = Bruch.von(o);
    if (o.z === BigInt(0)) throw new Error('Bruch: Division durch 0');
    return new Bruch(this.z * o.n, this.n * o.z);
  };
  // -1, 0, 1
  Bruch.prototype.vergleich = function (o) {
    o = Bruch.von(o);
    var d = this.z * o.n - o.z * this.n;
    return d < BigInt(0) ? -1 : (d > BigInt(0) ? 1 : 0);
  };
  Bruch.prototype.istNull = function () { return this.z === BigInt(0); };
  Bruch.prototype.istGanz = function () { return this.n === BigInt(1); };
  // größte ganze Zahl <= Wert, als BigInt
  Bruch.prototype.abrunden = function () {
    var q = this.z / this.n;
    if (this.z < BigInt(0) && this.z % this.n !== BigInt(0)) q -= BigInt(1);
    return q;
  };
  // kaufmännisch (halbe weg von 0 nach oben) auf ganze Zahl, als BigInt
  Bruch.prototype.rundenGanz = function () {
    return this.plus(new Bruch(1, 2)).abrunden();
  };
  Bruch.prototype.alsZahl = function () { return Number(this.z) / Number(this.n); };
  // Dezimaltext mit fester Stellenzahl, kaufmännisch gerundet (nur für Anzeige)
  Bruch.prototype.alsText = function (stellen) {
    stellen = stellen || 0;
    var f = BigInt(1);
    for (var i = 0; i < stellen; i++) f = f * BigInt(10);
    var g = this.mal(new Bruch(f)).rundenGanz();
    var neg = g < BigInt(0);
    if (neg) g = -g;
    var s = g.toString();
    if (stellen === 0) return (neg ? '-' : '') + s;
    while (s.length <= stellen) s = '0' + s;
    return (neg ? '-' : '') + s.slice(0, s.length - stellen) + ',' + s.slice(s.length - stellen);
  };
  Bruch.prototype.toJSON = function () { return { z: this.z.toString(), n: this.n.toString() }; };

  Bruch.summe = function (liste) {
    var s = new Bruch(0);
    for (var i = 0; i < liste.length; i++) s = s.plus(liste[i]);
    return s;
  };

  TG.Bruch = Bruch;
})(TG);

if (typeof module !== 'undefined') module.exports = TG;
