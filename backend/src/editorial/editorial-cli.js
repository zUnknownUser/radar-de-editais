const fs = require('node:fs/promises');
const { Pool } = require('pg');
const { createDraft, inspectDraft, updateMetadata, transition } = require('./editorial');
async function main() {
  const [cmd,...args] = process.argv.slice(2);
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL_REQUIRED');
  const pool = new Pool({ connectionString:process.env.DATABASE_URL });
  try {
    let result;
    if ((cmd === 'import' || cmd === 'metadata') && args.length === 3) {
      const file = await fs.open(args[2], 'r');
      let raw;
      try { const stat = await file.stat(); if (!stat.isFile() || stat.size > 1024*1024) throw new Error('JSON_SIZE'); raw = await file.readFile('utf8'); }
      finally { await file.close(); }
      const apply = cmd === 'import' ? createDraft : updateMetadata;
      result = await apply(pool, args[0], args[1], JSON.parse(raw));
    } else if (cmd === 'inspect' && args.length === 1) result = await inspectDraft(pool,args[0]);
    else if (cmd === 'review' && args.length === 3) result = await transition(pool,args[0],'draft','reviewed',args[1],args[2]);
    else if (cmd === 'publish' && args.length === 3) result = await transition(pool,args[0],'reviewed','published',args[1],args[2]);
    else if (cmd === 'draft' && args.length === 4) result = await transition(pool,args[0],args[1],'draft',args[2],args[3]);
    else throw new Error('Uso: import RUN CHAVE arquivo.json | inspect ID | metadata ID DIGEST arquivo.json | review ID ATOR DIGEST | publish ID ATOR DIGEST | draft ID STATUS ATOR DIGEST');
    console.log(JSON.stringify(result,null,2));
  } finally { await pool.end(); }
}
main().catch(e => { console.error('Editorial:',e.message); process.exitCode=1; });
