/* Unlocks: what a player's best score opens up. The best score counts from any hunt, and once something is
 * open it stays open, even if the best scores are reset.
 * Hunts set their own score with `unlock` in js/hunts/ (no `unlock` = open from the start). */
(function (root) {
  'use strict';
  const DOG = 500; // best score that brings Mac along

  // store: get(key, default) and set(key, value). hunts: the hunt list. all: true opens everything (for testing)
  function create(store, hunts, all) {
    const top = () => Math.max(0, store.get('top', 0), ...Object.values(store.get('best', {})));
    const list = [{ id: 'mac', name: 'Mac', at: DOG, what: 'Mac fetches your birds. Tap the right bird and he goes and gets it.' }]
      .concat(hunts.filter((h) => h.unlock).map((h) => ({ id: h.id, name: h.name, at: h.unlock, hunt: h, what: `New hunt: ${h.sub}` }))).sort((a, b) => a.at - b.at);
    const isOpen = (at, score) => all || !at || score >= at;
    return {
      list, top, all,
      dog: () => isOpen(DOG, top()),
      hunt: (h) => isOpen(h.unlock, top()),
      next: () => (all ? null : list.find((u) => u.at > top()) || null),
      // after a hunt: remember the score and say what it opened
      add(score) { const was = top(); if (score > was) store.set('top', score); return all ? [] : list.filter((u) => u.at > was && u.at <= score); },
      keep() { store.set('top', top()); }, // before the best scores are cleared
    };
  }
  root.Unlocks = { create, DOG };
})(typeof window !== 'undefined' ? window : globalThis);
