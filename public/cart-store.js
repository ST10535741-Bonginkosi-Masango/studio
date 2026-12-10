// Legacy product tabs write only the original key. Keep authoritative state
// and reconciliation history in a separate key, under the same Web Lock.
window.studioCart = (() => {
  const key = "studio-cart";
  const currentKey = "studio-cart-v2";
  const idFor = item => JSON.stringify([item.slug, item.size]);
  const validLine = item => typeof item?.slug === "string" && typeof item.size === "string" &&
    Number.isInteger(Number(item.quantity)) && Number(item.quantity) > 0;

  function decode(raw) {
    try { return raw === null ? null : JSON.parse(raw); }
    catch { return undefined; }
  }

  function load() {
    const rawCurrent = localStorage.getItem(currentKey);
    const rawLegacy = localStorage.getItem(key);
    const current = decode(rawCurrent);
    const legacy = decode(rawLegacy);
    const legacyItems = Array.isArray(legacy) ? legacy : legacy?.items;
    const currentItems = current?.items;
    const items = (Array.isArray(currentItems) ? currentItems :
      Array.isArray(legacyItems) ? legacyItems : []).filter(validLine);
    const reconciled = [...new Set([
      ...(Array.isArray(legacy?.reconciled) ? legacy.reconciled : []),
      ...(Array.isArray(current?.reconciled) ? current.reconciled : []),
    ].filter(ref => typeof ref === "string"))];
    const legacyBaseline = Array.isArray(legacyItems) ? legacyItems.filter(validLine).map(item => ({ ...item })) : [];
    const invalid = (rawCurrent !== null && (!Array.isArray(currentItems) || !Array.isArray(current?.reconciled) ||
      !Array.isArray(current?.legacyBaseline) || currentItems.some(item => !validLine(item)) ||
      current.reconciled.some(ref => typeof ref !== "string") || current.legacyBaseline.some(item => !validLine(item)))) ||
      (rawLegacy !== null && (!Array.isArray(legacyItems) || legacyItems.some(item => !validLine(item)) ||
        (!Array.isArray(legacy) && !Array.isArray(legacy?.reconciled))));

    if (Array.isArray(currentItems) && Array.isArray(legacy)) {
      // Import only increments from the old add-to-cart path. A legacy
      // deletion cannot remove a newer selection or undo reconciliation.
      const before = new Map();
      for (const item of (Array.isArray(current.legacyBaseline) ? current.legacyBaseline : []).filter(validLine)) {
        before.set(idFor(item), (before.get(idFor(item)) ?? 0) + Number(item.quantity));
      }
      for (const item of legacyBaseline) {
        const id = idFor(item);
        const prior = before.get(id) ?? 0;
        const delta = Number(item.quantity) - prior;
        before.set(id, Math.max(0, -delta));
        if (delta <= 0) continue;
        const index = items.findIndex(line => idFor(line) === id);
        const quantity = Math.min(20, delta + (index < 0 ? 0 : Number(items[index].quantity)));
        if (index < 0) items.push({ ...item, quantity });
        else items[index] = { ...items[index], quantity };
      }
    }

    return { items, reconciled, legacyBaseline, invalid };
  }

  function read() {
    const { items, reconciled, invalid } = load();
    return { items, reconciled, invalid };
  }

  function write({ items, reconciled, legacyBaseline }) {
    localStorage.setItem(currentKey, JSON.stringify({ items, reconciled, legacyBaseline }));
  }

  function update(change) {
    return navigator.locks.request(key, () => {
      const state = load();
      if (state.invalid) throw Object.assign(new Error("Your saved cart needs repair."), { code: "invalid_cart" });
      if (change(state) !== false) write(state);
    });
  }

  function repair() {
    return navigator.locks.request(key, () => {
      const state = load();
      if (!state.invalid) return;
      write(state);
      // Sanitize the legacy key only if it is actually damaged.
      const raw = localStorage.getItem(key);
      const legacy = decode(raw);
      if (raw !== null && (!Array.isArray(legacy) || legacy.some(item => !validLine(item)))) {
        localStorage.setItem(key, JSON.stringify(state.legacyBaseline));
      }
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
  return { read, update, reconcile, repair, storageKeys: [key, currentKey] };
})();
