// ID formatting for the coin registry (PLAN.md §4). Pure: runs in the browser,
// the Worker and Node. Numbers are issued only by the Worker from the
// `counters` table; this file just formats and parses them.
const Ids = (() => {
  // Prefix -> zero-padded width. Widths are minimums: a number that outgrows
  // its width is shown in full (PB-1000), never wrapped or cut.
  const WIDTHS = {
    ITM: 5, // item
    PB: 3,  // pill bottle
    CP: 3,  // capsule
    CS: 3,  // coin case
    SL: 3,  // sleeve
    SH: 2,  // uncut sheet
    RL: 3,  // roll
    EN: 3,  // envelope
    AL: 2,  // album
    BX: 2,  // box
    SB: 3,  // slab
    SC: 3,  // set case (audit)
    TU: 3,  // tube (audit)
    PH: 6,  // photo
    VAL: 6, // valuation
  };

  const CONTAINER_PREFIX = {
    PillBottle: 'PB', Capsule: 'CP', CoinCase: 'CS', Sleeve: 'SL', Sheet: 'SH',
    Roll: 'RL', Envelope: 'EN', Album: 'AL', Box: 'BX', Slab: 'SB',
    SetCase: 'SC', Tube: 'TU',
  };

  function isPrefix(prefix) {
    return Object.prototype.hasOwnProperty.call(WIDTHS, prefix);
  }

  function formatId(prefix, n) {
    if (!isPrefix(prefix)) throw new Error('Unknown ID prefix: ' + prefix);
    if (!Number.isSafeInteger(n) || n < 1) throw new Error('ID number must be a whole number from 1: ' + n);
    return prefix + '-' + String(n).padStart(WIDTHS[prefix], '0');
  }

  // True once a counter has outgrown its planned width, so the app can warn.
  function isWidened(prefix, n) {
    return String(n).length > WIDTHS[prefix];
  }

  function parseId(id) {
    const m = /^([A-Z]+)-(\d+)$/.exec(String(id).trim().toUpperCase());
    if (!m || !isPrefix(m[1])) return null;
    const number = Number(m[2]);
    if (number < 1 || m[2].length < WIDTHS[m[1]]) return null;
    return { prefix: m[1], number };
  }

  function prefixForContainerType(type) {
    return CONTAINER_PREFIX[type] || null;
  }

  return { WIDTHS, CONTAINER_PREFIX, isPrefix, formatId, isWidened, parseId, prefixForContainerType };
})();

if (typeof module !== 'undefined') module.exports = Ids;
