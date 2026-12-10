// Read the original array format; upgrade it on the next successful write.
window.studioCart = (() => {
  const key = "studio-cart";
  function read() {
    const state = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(state)) return { items: state, reconciled: [] };
    if (!Array.isArray(state?.items) || !Array.isArray(state.reconciled)) throw Error("Invalid saved cart");
    return state;
  }
  function update(change) {
    return navigator.locks.request(key, () => {
      const state = read();
      if (change(state) !== false) localStorage.setItem(key, JSON.stringify(state));
    });
  }
  function reconcile(reference, items) {
    return update(state => {
      if (state.reconciled.includes(reference)) return false;
      const purchased = new Map(items.map(item => [JSON.stringify([item.slug, item.size]), item.quantity]));
      state.items = state.items.flatMap(item => {
        const id = JSON.stringify([item?.slug, item?.size]);
        const count = purchased.get(id);
        if (!count || !Number.isInteger(Number(item.quantity))) return [item];
        purchased.set(id, Math.max(0, count - Number(item.quantity)));
        const quantity = Number(item.quantity) - count;
        return quantity > 0 ? [{ ...item, quantity }] : [];
      });
      state.reconciled.push(reference);
    });
  }
  return { read, update, reconcile };
})();
