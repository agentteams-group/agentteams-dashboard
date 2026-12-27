(() => {
  const query = location.search.slice(1);
  history.replaceState(null, '', location.pathname);
  const state = new URLSearchParams(query).get('state');
  if (location.hostname !== '127.0.0.1' || !/^[A-Za-z0-9_-]{32,96}$/.test(state || '') || query.length > 4096) return;
  const channel = new BroadcastChannel('agentteams-openai-' + state);
  channel.postMessage(query);
  channel.close();
})();
