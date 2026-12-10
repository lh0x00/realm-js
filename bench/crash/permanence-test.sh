#!/bin/bash
# M-003 decisive experiment: is mid-commit-crash recovery stall PERMANENT or eventually resolving?
# Usage: bash permanence-test.sh [waitSeconds=180]
# Kills a large-commit writer (kill lands mid-commit w.h.p.), then measures how long reopen takes.
# If open succeeds: prints elapsed = recovery latency. If timeout: permanence evidence.
cd /tmp && rm -rf permtest.realm*
node /Users/hieu.lv/Workspaces/lh0x00-workspaces/realm-js/bench/crash/writer-child.mjs /tmp/permtest.realm plain large > /dev/null 2>&1 &
WP=$!; sleep 0.3; kill -9 $WP; wait $WP 2>/dev/null
echo "writer killed mid-commit (large commits). waiting for reopen..."
timeout "${1:-180}" node -e "
const t0=Date.now();
const Realm = require('/Users/hieu.lv/Workspaces/lh0x00-workspaces/realm-js/node_modules/realm');
try { const r = new Realm({path: '/tmp/permtest.realm', schema: [{name: 'Rec', primaryKey: 'id', properties: {id: 'int', payload: 'string', crc: 'int'}}]});
console.log('OPENED after', Date.now()-t0, 'ms count:', r.objects('Rec').length); r.close(); }
catch(e) { console.log('ERROR after', Date.now()-t0, 'ms:', e.message.slice(0,120)); }
"
echo "exit=$? (124 = timeout = permanence evidence)"
# repeat several times for distribution; ALSO: while hung, run `sample <pid>` on the node process for stack evidence
rm -rf /tmp/permtest.realm*
