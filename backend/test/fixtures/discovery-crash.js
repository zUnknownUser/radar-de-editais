'use strict';
// The parent kills only this child, at a named boundary, using an isolated schema.
const { Client } = require('pg');
const { work } = require('../../src/discovery/worker');
const { fetchSnapshot } = require('../../src/discovery/olimpia');

async function main() {
  const [schema, stage] = process.argv.slice(2);
  if (!process.send || !process.env.TEST_DATABASE_URL || !/^discovery_[0-9a-f]{24}$/.test(schema))
    throw new Error('missing test context');
  const db = new Client({ connectionString: process.env.TEST_DATABASE_URL, options: '-c search_path=' + schema });
  await db.connect();
  const query = db.query.bind(db);
  let commits = 0, requests = 0;
  const hold = () => {
    process.send({ stage, requests });
    return new Promise(() => {});
  };
  db.query = async (sql, params) => {
    if (sql === 'COMMIT') {
      commits++;
      if ((commits === 1 && stage === 'before-reserve-commit') ||
          (commits === 2 && stage === 'before-result-commit')) return hold();
    }
    const result = await query(sql, params);
    if (sql === 'COMMIT' && ((commits === 1 && stage === 'before-fetch') ||
        (commits === 2 && stage === 'after-result-commit'))) return hold();
    return result;
  };
  const get = async () => {
    requests++;
    if (stage === 'during-fetch') return hold();
    return '[{"titulo":"Abertura de concurso público"}]';
  };
  await work({
    client: db, signal: new AbortController().signal,
    fetch: async options => {
      const rows = await fetchSnapshot({ ...options, get });
      if (stage === 'after-fetch') return hold();
      return rows;
    },
    delay: () => { throw new Error('unexpected wait'); },
    log: () => { throw new Error('missed boundary'); }
  });
}
main().catch(() => process.exit(1));
