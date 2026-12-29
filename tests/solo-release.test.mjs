import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolveMode} from '../src/mode.js';
import {generateTerrain} from '../src/terrain.js';
import {createSession,seatPlayer} from '../src/session.js';
test('release cannot open a shared world or create a second explorer',()=>{
 for(const q of ['','?mode=multiplayer','?room=nowhere','?mode=multiplayer&room=nowhere','?mode=invalid'])assert.equal(resolveMode(new URLSearchParams(q)),'solo');
 assert.equal(resolveMode(new URLSearchParams('?mode=expedition&room=legacy')),'expedition');
 const session=createSession(generateTerrain(7),{rivalLimit:0});
 seatPlayer(session,'local','Explorer');assert.throws(()=>seatPlayer(session,'second','Other'),/one local explorer/);
});
test('source has no online room route or socket dependency',()=>{
 const root=new URL('../',import.meta.url),pkg=JSON.parse(readFileSync(new URL('package.json',root)));
 assert.ok(!pkg.dependencies.ws);assert.ok(!existsSync(new URL('server',root)));assert.ok(!existsSync(new URL('src/rooms.js',root)));
 const main=readFileSync(new URL('src/main.js',root),'utf8');
 assert.doesNotMatch(main,/WebSocket|wss?:\/\/|\/api\/room|Multiplayer Sandbox|serverActor|resumeToken/);
});
