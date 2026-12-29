// Co-op without accounts: used when the game is on an ordinary website.
// Players' browsers connect straight to the host's browser (WebRTC). The free PeerJS
// server only introduces them to each other. Same calls as the room used on claude.ai.
window.directRoom = (() => {
  const PRE = 'rustbird63-crew-', LIB = 'https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.4/peerjs.min.js';
  let lib;
  const load = () => lib || (lib = new Promise((ok, no) => { const s = document.createElement('script'); s.src = LIB; s.onload = ok; s.onerror = () => { lib = null; no(new Error('Could not load the connection library.')); }; document.head.append(s); }));
  const opened = peer => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('The connection server is not answering.')), 12000); peer.once('open', id => { clearTimeout(t); ok(id); }); peer.once('error', e => { clearTimeout(t); no(e); }); });
  const plain = o => o && typeof o === 'object' && !Array.isArray(o);

  async function join(code, role) {
    await load();
    const host = role === 'host', peer = host ? new Peer(PRE + code) : new Peer();
    let id; try { id = await opened(peer); } catch (e) { peer.destroy(); throw e; }
    const all = new Map(), links = new Map(), errs = []; let over = false;
    const mk = (p, sameTab) => ({ peer: p, sameTab, isMe: sameTab, kind: 'viewer', guest: false, by: null, presence: {} });
    const me = mk(id, true); all.set(id, me);
    const send = (c, m) => { if (c.open && !(c.dataChannel && c.dataChannel.bufferedAmount > 60000)) try { c.send(m); } catch (e) {} };
    const end = () => { if (!over) { over = true; errs.forEach(f => f({ code: 'upstream_error' })); } };
    peer.on('disconnected', () => { if (!over) setTimeout(() => { if (!over && !peer.destroyed) peer.reconnect(); }, 2000); });
    peer.on('error', () => {}); // a broker hiccup does not affect players already connected
    const bye = () => peer.destroy(); addEventListener('pagehide', bye);

    if (host) peer.on('connection', c => {
      c.on('open', () => {
        if (links.size >= 3) { c.send({ no: 'That crew is full.' }); setTimeout(() => c.close(), 500); return; }
        links.set(c.peer, c); all.set(c.peer, mk(c.peer, false));
        for (const p of all.values()) if (p.peer !== c.peer) send(c, { p: p.peer, s: p.presence });
      });
      c.on('data', m => { const p = links.has(c.peer) && all.get(c.peer); if (!p || !plain(m) || !plain(m.s)) return; p.presence = m.s; const { q, h, w, ...rest } = m.s; for (const [k, o] of links) if (k !== c.peer) send(o, { p: c.peer, s: rest }); });
      const gone = () => { if (links.delete(c.peer)) { all.delete(c.peer); for (const o of links.values()) o.open && o.send({ x: c.peer }); } };
      c.on('close', gone); c.on('error', gone);
      c.on('iceStateChanged', s => { if (s === 'failed' || s === 'closed') gone(); });
    });
    else {
      const hid = PRE + code, c = peer.connect(hid, { reliable: true, serialization: 'json' });
      try {
        await new Promise((ok, no) => {
          const t = setTimeout(() => no(new Error("Could not reach that crew. Some school and work networks block this. Try another network.")), 15000);
          c.on('open', () => { clearTimeout(t); ok(); });
          peer.on('error', e => { clearTimeout(t); no(new Error(e.type === 'peer-unavailable' ? 'No crew has that code. Check it and make sure the host is still playing.' : 'Could not connect. Try again in a moment.')); });
          c.on('data', m => { if (!plain(m)) return; if (m.no) { room.why = String(m.no).slice(0, 60); return; } if (typeof m.x === 'string') { all.delete(m.x); return; } if (typeof m.p !== 'string' || m.p === id || !plain(m.s)) return; let p = all.get(m.p); if (!p) all.set(m.p, p = mk(m.p, false)); p.presence = m.s; });
        });
      } catch (e) { peer.destroy(); throw e; }
      links.set(hid, c); c.on('close', end); c.on('iceStateChanged', s => { if (s === 'failed') end(); });
    }
    return room = {
      name: code, why: '', peers: () => [...all.values()], connected: () => !over,
      onPeers: (f, err) => { if (err) errs.push(err); return () => {}; },
      presence: async patch => { me.presence = { ...me.presence, ...patch }; for (const c of links.values()) send(c, { p: id, s: me.presence }); },
      leave: async () => { over = true; removeEventListener('pagehide', bye); peer.destroy(); }
    };
  }
  let room = {};
  return { direct: true, join, peers: () => [], presence: async () => {}, onPeers: () => () => {} };
})();
