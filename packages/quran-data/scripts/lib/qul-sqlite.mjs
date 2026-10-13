// Read tables from a QUL (qul.tarteel.ai) sqlite export with node:sqlite.
// The module is imported dynamically so importing this file never fails —
// only actually reading a .db requires Node.js >= 22.13.

async function open(dbPath) {
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import('node:sqlite'));
  } catch {
    throw new Error('Reading QUL sqlite exports requires Node.js >= 22.13 (node:sqlite)');
  }
  return new DatabaseSync(dbPath, { readOnly: true });
}

const TABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export async function listTables(dbPath) {
  const db = await open(dbPath);
  try {
    return db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => row.name);
  } finally {
    db.close();
  }
}

export async function readTable(dbPath, table) {
  if (!TABLE_NAME.test(table)) throw new Error(`Invalid table name ${table}`);
  const db = await open(dbPath);
  try {
    // node:sqlite returns null-prototype rows; spread into plain objects.
    return db.prepare(`SELECT * FROM ${table}`).all().map((row) => ({ ...row }));
  } finally {
    db.close();
  }
}
