// Migration 0001: the whole PLAN.md §3 schema.
// Applied by the Worker itself (worker/migrate.mjs) on the first API call
// after a deploy. Never edit this file once it has been deployed: later
// changes go in 0002_..., 0003_..., and never drop tables or delete data.

const list = (values) => values.map((v) => `'${v}'`).join(', ');
// Enum column: NULL allowed unless notNull, otherwise one of the values.
const oneOf = (col, values) => `CHECK (${col} IS NULL OR ${col} IN (${list(values)}))`;
const bool = (col) => `CHECK (${col} IS NULL OR ${col} IN (0, 1))`;

export const ENUMS = {
  entryType: ['Coin_Single', 'Coin_Bulk', 'Coin_Lot', 'Banknote', 'Set', 'Bullion', 'Other'],
  issuer: ['Canada', 'Province_of_Canada', 'Newfoundland', 'New_Brunswick', 'Nova_Scotia', 'PEI',
    'United_States', 'Bank_of_Canada', 'Dominion_of_Canada', 'Chartered_Bank', 'Other'],
  faceCurrency: ['CAD', 'USD', 'Other'],
  composition: ['Ag9999', 'Ag999', 'Ag925', 'Ag900', 'Ag800', 'Ag500', 'Ag400', 'Ag350', 'Ag_800_or_500',
    'Ni', 'CuNi', 'NiPlatedSteel', 'CuPlatedSteel', 'BrassPlatedSteel', 'AureateBronzePlatedNi', 'Bimetallic',
    'Bronze', 'CuPlatedZinc', 'Tombac', 'ChromeSteel', 'Au9999', 'Au999', 'Au917', 'Au900',
    'Polymer', 'Paper', 'Mixed', 'Unknown'],
  compositionSource: ['Reference', 'MagnetTest', 'UserOverride', 'Unresolvable'],
  magnetTest: ['Sticks', 'DoesNotStick', 'NotTested', 'NotApplicable'],
  pMark: ['Present', 'Absent', 'NotChecked', 'NotApplicable'],
  quantitySource: ['Counted', 'Weighed', 'Estimated'],
  errorType: ['None', 'OffCentre', 'DoubleStruck', 'Clipped', 'Broadstrike', 'WrongPlanchet', 'DieCrack_Cud',
    'Lamination', 'PlatingError', 'Other', 'NotChecked'],
  holderRisk: ['None', 'PVCFlip', 'Other'],
  replacementNote: ['Yes', 'No', 'NotChecked', 'NotApplicable'],
  serialPattern: ['None', 'Radar', 'Solid', 'Ladder', 'LowSerial', 'Repeater', 'Other', 'NotChecked'],
  gradingService: ['PCGS', 'NGC', 'ICCS', 'Other'],
  itemStatus: ['Draft', 'Complete', 'NeedsTest', 'Indeterminate', 'Retired'],
  confidence: ['High', 'Medium', 'Low', 'Indeterminate'],
  valueSource: ['Reference', 'Spot', 'AI', 'AI_WebChecked', 'Manual', 'ProfessionalAppraisal'],
  containerType: ['PillBottle', 'Capsule', 'CoinCase', 'Sleeve', 'Envelope', 'Sheet', 'Album', 'Roll', 'Box',
    'Slab', 'SetCase', 'Tube'],
  containerStatus: ['Open', 'Catalogued', 'Verified', 'Retired'],
  photoParent: ['Item', 'Container'],
  photoRole: ['Obverse', 'Reverse', 'HolderLabel', 'DateCloseup', 'MintMarkCloseup', 'ContentsLayout',
    'SerialCloseup', 'SignatureCloseup', 'PortraitCloseup', 'EdgeView', 'Packaging', 'Other'],
  valuationSource: ['AI', 'AI_WebChecked', 'Manual', 'ReferenceModule', 'ProfessionalAppraisal', 'EstateSnapshot'],
  changeReason: ['initial', 'test_answered', 'better_photo', 'manual_override', 'appraisal_received', 'rerun',
    'estate_snapshot'],
  metal: ['Ag', 'Au'],
  settingType: ['number', 'string', 'boolean', 'date'],
  outsideSource: ['Numista', 'Metals', 'BankOfCanada', 'PCGS'],
};
const E = ENUMS;

// valuation_history columns: every one except superseded_by is frozen once written.
const VH_FROZEN = ['valuation_id', 'item_id', 'timestamp', 'source', 'model_version', 'spot_silver_cad',
  'spot_gold_cad', 'melt_value_total_cad', 'value_low_total', 'value_typical_total', 'value_high_total',
  'confidence', 'condition_assumption', 'rationale', 'what_would_change_it', 'change_reason', 'inputs_hash',
  'value_source_detail'];

const COUNTERS = [['ITM', 5], ['PB', 3], ['CP', 3], ['CS', 3], ['SL', 3], ['SH', 2], ['RL', 3], ['EN', 3],
  ['AL', 2], ['BX', 2], ['SB', 3], ['SC', 3], ['TU', 3], ['PH', 6], ['VAL', 6]];

const SETTINGS = [
  ['SilverSpotCADPerOzt', '', 'number', 'Set on the spot price screen; dated in spot_log'],
  ['GoldSpotCADPerOzt', '', 'number', ''],
  ['SpotLastUpdated', '', 'date', 'Shown next to every melt figure'],
  ['MeltRecoveryFactor', '0.80', 'number', 'Assumption, not a quote: likely dealer offer as a share of spot melt'],
  ['AppraisalThresholdCAD', '200', 'number', 'Items worth more than this are flagged for a human appraisal'],
  ['AIModel', '', 'string', 'Claude model name, set in Phase 2'],
  ['AIEnabled', 'true', 'boolean', 'Turn Claude off to catalogue fast'],
  ['FaceValueFloor', 'true', 'boolean', 'Never value an item below face'],
  ['PriceCheckEnabled', 'false', 'boolean', 'Let Claude search the web for recent prices (costs more)'],
  ['EstateValuationDate', '', 'date', 'The date the estate snapshot is taken as of (D-21)'],
  ['SpotAutoFetch', 'true', 'boolean', 'Daily spot price from the metals API (Phase 2)'],
  ['SpotAutoAccept', 'false', 'boolean', 'Use the fetched price without a confirm tap'],
  ['NumistaEnabled', 'true', 'boolean', 'Look up Numista catalogue entries (Phase 2)'],
];

const sqlString = (s) => `'${String(s).replace(/'/g, "''")}'`;
const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

export default {
  id: '0001_init',
  statements: [
    `CREATE TABLE IF NOT EXISTS containers (
      container_id TEXT PRIMARY KEY,
      container_type TEXT NOT NULL ${oneOf('container_type', E.containerType)},
      physical_label TEXT,
      storage_location TEXT,
      date_labelled TEXT,
      storage_path TEXT,
      item_count INTEGER NOT NULL DEFAULT 0,
      coin_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Open' ${oneOf('status', E.containerStatus)},
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT ${NOW},
      updated_at TEXT NOT NULL DEFAULT ${NOW}
    )`,

    `CREATE TABLE IF NOT EXISTS items (
      item_id TEXT PRIMARY KEY,
      temp_id TEXT UNIQUE,
      entry_type TEXT NOT NULL ${oneOf('entry_type', E.entryType)},
      container_id TEXT REFERENCES containers(container_id),
      issuer TEXT ${oneOf('issuer', E.issuer)},
      face_currency TEXT NOT NULL DEFAULT 'CAD' ${oneOf('face_currency', E.faceCurrency)},
      denomination TEXT,
      year INTEGER,
      year_uncertain INTEGER NOT NULL DEFAULT 0 ${bool('year_uncertain')},
      year_from INTEGER,
      year_to INTEGER,
      mint_mark TEXT,
      variety TEXT,
      quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 0),
      quantity_source TEXT ${oneOf('quantity_source', E.quantitySource)},
      weight_grams REAL CHECK (weight_grams IS NULL OR weight_grams >= 0),
      composition TEXT ${oneOf('composition', E.composition)},
      composition_source TEXT ${oneOf('composition_source', E.compositionSource)},
      magnet_test TEXT ${oneOf('magnet_test', E.magnetTest)},
      p_mark TEXT ${oneOf('p_mark', E.pMark)},
      error_type TEXT ${oneOf('error_type', E.errorType)},
      in_original_packaging INTEGER ${bool('in_original_packaging')},
      holder_risk TEXT ${oneOf('holder_risk', E.holderRisk)},
      serial_number TEXT,
      serial_range_start TEXT,
      serial_range_end TEXT,
      serial_prefix TEXT,
      replacement_note TEXT ${oneOf('replacement_note', E.replacementNote)},
      serial_pattern TEXT ${oneOf('serial_pattern', E.serialPattern)},
      series_name TEXT,
      signature_combo TEXT,
      sheet_size INTEGER CHECK (sheet_size IS NULL OR sheet_size IN (1, 4, 8, 20, 40)),
      grading_service TEXT ${oneOf('grading_service', E.gradingService)},
      cert_number TEXT,
      assigned_grade TEXT,
      condition_note TEXT,
      self_assessed_grade TEXT,
      storage_location TEXT,
      date_catalogued TEXT,
      notes TEXT,
      tests_outstanding TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Draft' ${oneOf('status', E.itemStatus)},
      flagged_for_appraisal INTEGER NOT NULL DEFAULT 0 ${bool('flagged_for_appraisal')},
      melt_value_per_unit_cad REAL,
      melt_value_total_cad REAL,
      melt_value_total_low_cad REAL,
      melt_value_total_high_cad REAL,
      value_low_per_unit REAL,
      value_typical_per_unit REAL,
      value_high_per_unit REAL,
      value_low_total REAL,
      value_typical_total REAL,
      value_high_total REAL,
      confidence TEXT ${oneOf('confidence', E.confidence)},
      condition_assumption TEXT,
      current_valuation_id TEXT,
      valuation_date TEXT,
      value_source TEXT ${oneOf('value_source', E.valueSource)},
      ai_summary TEXT,
      inputs_hash TEXT,
      numista_type_id INTEGER,
      numista_issue_id INTEGER,
      created_at TEXT NOT NULL DEFAULT ${NOW},
      last_updated TEXT NOT NULL DEFAULT ${NOW},
      CHECK (year_from IS NULL OR year_to IS NULL OR year_from <= year_to)
    )`,
    `CREATE INDEX IF NOT EXISTS items_container ON items(container_id)`,
    `CREATE INDEX IF NOT EXISTS items_denom_year ON items(denomination, year)`,
    `CREATE INDEX IF NOT EXISTS items_status ON items(status)`,

    `CREATE TABLE IF NOT EXISTS photos (
      photo_id TEXT PRIMARY KEY,
      parent_type TEXT NOT NULL ${oneOf('parent_type', E.photoParent)},
      parent_id TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      ai_path TEXT,
      thumb_path TEXT,
      photo_role TEXT ${oneOf('photo_role', E.photoRole)},
      captured_at TEXT,
      mime_type TEXT,
      file_name TEXT,
      sent_to_ai INTEGER NOT NULL DEFAULT 0 ${bool('sent_to_ai')},
      retired INTEGER NOT NULL DEFAULT 0 ${bool('retired')},
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT ${NOW}
    )`,
    `CREATE INDEX IF NOT EXISTS photos_parent ON photos(parent_type, parent_id)`,

    `CREATE TABLE IF NOT EXISTS valuation_history (
      valuation_id TEXT PRIMARY KEY,
      item_id TEXT NOT NULL REFERENCES items(item_id),
      timestamp TEXT NOT NULL DEFAULT ${NOW},
      source TEXT NOT NULL ${oneOf('source', E.valuationSource)},
      model_version TEXT,
      spot_silver_cad REAL,
      spot_gold_cad REAL,
      melt_value_total_cad REAL,
      value_low_total REAL,
      value_typical_total REAL,
      value_high_total REAL,
      confidence TEXT ${oneOf('confidence', E.confidence)},
      condition_assumption TEXT,
      rationale TEXT,
      what_would_change_it TEXT,
      change_reason TEXT ${oneOf('change_reason', E.changeReason)},
      inputs_hash TEXT,
      value_source_detail TEXT,
      superseded_by TEXT REFERENCES valuation_history(valuation_id)
    )`,
    `CREATE INDEX IF NOT EXISTS vh_item ON valuation_history(item_id)`,
    // Append-only (D-3): no deletes; an update may only set superseded_by, once.
    `CREATE TRIGGER IF NOT EXISTS vh_no_delete BEFORE DELETE ON valuation_history
      BEGIN SELECT RAISE(ABORT, 'valuation_history is append-only'); END`,
    `CREATE TRIGGER IF NOT EXISTS vh_only_superseded BEFORE UPDATE ON valuation_history
      WHEN ${VH_FROZEN.map((c) => `NEW.${c} IS NOT OLD.${c}`).join(' OR ')}
        OR OLD.superseded_by IS NOT NULL
      BEGIN SELECT RAISE(ABORT, 'valuation_history is append-only: only superseded_by may be set, once'); END`,

    // IDs are written on real bottles (D-6): retire, never delete.
    `CREATE TRIGGER IF NOT EXISTS items_no_delete BEFORE DELETE ON items
      BEGIN SELECT RAISE(ABORT, 'items are never deleted: set status to Retired'); END`,
    `CREATE TRIGGER IF NOT EXISTS containers_no_delete BEFORE DELETE ON containers
      BEGIN SELECT RAISE(ABORT, 'containers are never deleted: set status to Retired'); END`,

    `CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '',
      data_type TEXT NOT NULL ${oneOf('data_type', E.settingType)},
      last_updated TEXT NOT NULL DEFAULT ${NOW},
      notes TEXT
    )`,
    `INSERT OR IGNORE INTO settings (key, value, data_type, notes) VALUES ${SETTINGS
      .map((r) => `(${r.map(sqlString).join(', ')})`).join(', ')}`,

    `CREATE TABLE IF NOT EXISTS spot_log (
      log_id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL DEFAULT ${NOW},
      as_of_date TEXT NOT NULL,
      metal TEXT NOT NULL ${oneOf('metal', E.metal)},
      price_cad_per_ozt REAL NOT NULL CHECK (price_cad_per_ozt > 0),
      entered_by TEXT NOT NULL,
      confirmed INTEGER NOT NULL DEFAULT 0 ${bool('confirmed')}
    )`,

    // One row per ID prefix (D-13). Issued by one atomic UPDATE ... RETURNING.
    `CREATE TABLE IF NOT EXISTS counters (
      prefix TEXT PRIMARY KEY,
      next INTEGER NOT NULL DEFAULT 1 CHECK (next >= 1),
      width INTEGER NOT NULL
    )`,
    `INSERT OR IGNORE INTO counters (prefix, next, width) VALUES ${COUNTERS
      .map(([p, w]) => `('${p}', 1, ${w})`).join(', ')}`,
    // Counters only ever go up.
    `CREATE TRIGGER IF NOT EXISTS counters_only_up BEFORE UPDATE ON counters
      WHEN NEW.next < OLD.next OR NEW.prefix IS NOT OLD.prefix
      BEGIN SELECT RAISE(ABORT, 'ID counters only go up'); END`,
    `CREATE TRIGGER IF NOT EXISTS counters_no_delete BEFORE DELETE ON counters
      BEGIN SELECT RAISE(ABORT, 'ID counters are never deleted'); END`,

    `CREATE TABLE IF NOT EXISTS id_reservations (
      id TEXT PRIMARY KEY,
      prefix TEXT NOT NULL,
      reserved_at TEXT NOT NULL DEFAULT ${NOW},
      used_at TEXT,
      note TEXT
    )`,
    `CREATE TRIGGER IF NOT EXISTS reservations_no_delete BEFORE DELETE ON id_reservations
      BEGIN SELECT RAISE(ABORT, 'reserved IDs are never released'); END`,

    `CREATE TABLE IF NOT EXISTS set_contents (
      row_id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id TEXT NOT NULL REFERENCES items(item_id),
      denomination TEXT,
      year INTEGER,
      composition TEXT ${oneOf('composition', E.composition)},
      quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1)
    )`,

    `CREATE TABLE IF NOT EXISTS outside_cache (
      source TEXT NOT NULL ${oneOf('source', E.outsideSource)},
      key TEXT NOT NULL,
      json TEXT NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT ${NOW},
      expires_at TEXT,
      PRIMARY KEY (source, key)
    )`,
  ],
};
