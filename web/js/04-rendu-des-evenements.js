'use strict';
// ---------- Rendu des evenements ----------
function newState() { renderAgents(new Map()); return { msgs: {}, tools: {}, blocks: {}, streamed: {}, replaying: true, status: 'idle', lastAi: null, groups: new Map(), perms: {}, seenText: {}, agents: new Map() }; }
