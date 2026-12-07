(() => {
  const prefix = 'askemark-v096-';
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const library = new URL('peerjs-1.5.5.min.js', document.currentScript.src).href;
  let peer, channel, callback, timeout, loading, session = 0;

  const emit = (type, value = '') => callback?.(type, value);

  function close() {
    session += 1;
    clearTimeout(timeout);
    const old = peer;
    peer = channel = null;
    old?.destroy();
  }

  function fail(message) {
    close();
    emit('failure', message);
  }

  function loadPeer() {
    if (window.Peer) return Promise.resolve(window.Peer);
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = library;
        script.onload = () => window.Peer ? resolve(window.Peer) : reject();
        script.onerror = () => { script.remove(); reject(); };
        document.head.append(script);
      }).catch(() => { loading = undefined; throw new Error('PeerJS unavailable'); });
    }
    return loading;
  }

  function bindConnection(connection, token) {
    channel = connection;
    connection.on('data', packet => {
      if (token === session && typeof packet === 'string' && packet.length <= 24000) {
        emit('packet', packet);
      }
    });
    connection.on('open', () => {
      if (token !== session) return;
      clearTimeout(timeout);
      emit('connected');
    });
    connection.on('close', () => {
      if (token === session) fail('Motspilleren forlot kampen eller mistet forbindelsen.');
    });
    connection.on('error', () => {
      if (token === session) fail('Forbindelsen til motspilleren ble brutt.');
    });
  }

  async function connect(code, host) {
    close();
    const token = session;
    timeout = setTimeout(() => {
      if (token === session) fail('Tidsavbrudd. Sjekk nettet og prøv igjen.');
    }, 24000);
    try {
      const Peer = await loadPeer();
      if (token !== session) return;
      peer = host ? new Peer(prefix + code) : new Peer();
      peer.on('error', error => {
        if (token !== session || (channel?.open && error.type === 'network')) return;
        console.warn('Venneduell:', error.type, error.message);
        fail(error.type === 'peer-unavailable'
          ? 'Fant ikke rommet. Sjekk koden og last inn spillsiden på nytt hos begge.'
          : 'Kunne ikke koble til. Prøv igjen.');
      });
      peer.on('open', () => {
        if (token !== session) return;
        if (host) {
          clearTimeout(timeout);
          emit('room', code);
        } else {
          bindConnection(peer.connect(prefix + code, { serialization: 'json', reliable: true }), token);
        }
      });
      peer.on('connection', incoming => {
        if (!host || token !== session || channel) {
          incoming.on('open', () => incoming.close());
          return;
        }
        timeout = setTimeout(() => {
          if (token === session) fail('Motspilleren kunne ikke koble til. Opprett et nytt rom.');
        }, 24000);
        bindConnection(incoming, token);
      });
    } catch {
      if (token === session) fail('Nettforbindelsen til romtjenesten er utilgjengelig.');
    }
  }

  window.AskemarkDuel = {
    listen(listener) { callback = listener; },
    create() {
      const code = Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => alphabet[byte & 31]).join('');
      connect(code, true);
    },
    join(code) { connect(code, false); },
    send(packet) {
      if (!channel?.open) return false;
      try { channel.send(packet); return true; }
      catch { return false; }
    },
    close,
    copy(code) {
      navigator.clipboard?.writeText(code).then(() => emit('copied')).catch(() => {});
    },
  };
})();
