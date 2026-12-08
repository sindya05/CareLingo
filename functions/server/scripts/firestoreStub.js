/**
 * In-memory Firestore stub for isolated backend tests (no credentials needed).
 * Emulates: collections/docs, equality-filter queries, and runTransaction with
 * atomic rollback — buffered writes apply only if the transaction function does
 * not throw, and concurrent transactions are serialised (matching Firestore's
 * cross-instance commit ordering well enough for single-node tests).
 *
 * Exports a single install function: install(admin) patches the given
 * firebase-admin namespace in place. NOT for production use.
 */
module.exports = function install(admin) {
  const store = new Map(); // doc path → data

  function autoId() { return 'id' + Math.random().toString(36).slice(2, 12); }

  function matchQuery(colPath, filters) {
    const depth = colPath.split('/').length + 1;
    const out = [];
    for (const [key, data] of store) {
      if (!key.startsWith(colPath + '/')) continue;
      if (key.split('/').length !== depth) continue; // direct children only
      let ok = true;
      for (const f of filters) if (data[f.field] !== f.value) { ok = false; break; }
      if (ok) out.push(snap(data, key.split('/').pop(), makeRef(colPath, key.split('/').pop())));
    }
    return { empty: out.length === 0, docs: out, size: out.length, forEach: (fn) => out.forEach(fn) };
  }

  function snap(data, id, ref) {
    const s = {
      id, exists: data !== undefined,
      data: () => (data === undefined ? undefined : cloneData(data)),
    };
    if (ref) Object.defineProperty(s, 'ref', { value: ref });
    return s;
  }

  function cloneData(v) {
    if (v instanceof Date) return new Date(v.getTime());
    if (Array.isArray(v)) return v.map(cloneData);
    if (v && typeof v === 'object') {
      const out = {};
      for (const [k, val] of Object.entries(v)) out[k] = cloneData(val);
      return out;
    }
    return v;
  }

  function mergeData(existing, patch) {
    // shallow merge, converting FieldValue sentinel objects where present
    const merged = { ...(existing || {}) };
    for (const [k, v] of Object.entries(patch)) {
      if (v && v.__sentinel === 'serverTimestamp') merged[k] = new Date();
      else if (v && v.__sentinel === 'arrayUnion') merged[k] = [...(merged[k] || []), ...v.values];
      else merged[k] = cloneData(v);
    }
    return merged;
  }

  function makeRef(colPath, id) {
    const __id = id;
    const __path = id ? `${colPath}/${id}` : colPath;
    const ref = {
      get id() { return __id; },
      __path, __id, __query: null,
      collection(sub) { return makeRef(`${__path}/${sub}`); },
      doc(subId) { const gen = subId || autoId(); return makeRef(__path, gen); },
      where(field, op, value) { return withQuery(this, { filters: [{ field, op, value }] }); },
      async add(data) { const gen = autoId(); store.set(`${__path}/${gen}`, mergeData(undefined, data)); return { id: gen }; },
      async get() { return snap(store.get(__path), id, ref); },
      async set(data) { store.set(__path, mergeData(undefined, data)); },
      async update(data) {
        if (!store.has(__path)) throw new Error('not_found');
        store.set(__path, mergeData(store.get(__path), data));
      },
      async delete() { store.delete(__path); },
    };
    return ref;
  }

  function withQuery(base, q) {
    const colPath = base.__path;
    const r = { ...base, __query: q };
    r.where = (f2, op2, v2) => withQuery(base, { filters: [...q.filters, { field: f2, op: op2, value: v2 }] });
    r.limit = () => r;
    r.orderBy = () => r;
    r.get = async () => matchQuery(colPath, q.filters);
    return r;
  }

  // Transaction machinery: serialised queue + rollback on throw
  let txQueue = Promise.resolve();
  function runTransaction(fn) {
    const run = txQueue.then(async () => {
      const pending = [];
      const tx = {
        async get(ref) {
          if (ref.__query) return matchQuery(ref.__path, ref.__query.filters);
          return snap(store.get(ref.__path), ref.__id, ref);
        },
        set(ref, data) { pending.push({ path: ref.__path, data: () => mergeData(undefined, data) }); },
        update(ref, data) { pending.push({ path: ref.__path, data: () => mergeData(store.get(ref.__path), data) }); },
        delete(ref) { pending.push({ path: ref.__path, data: () => undefined, del: true }); },
      };
      const result = await fn(tx); // throw => rollback (pending discarded)
      for (const w of pending) {
        if (w.del) store.delete(w.path);
        else store.set(w.path, w.data());
      }
      return result;
    });
    txQueue = run.catch(() => {});
    return run;
  }

  admin.initializeApp = () => ({});
  admin.cert = () => ({});
  const stub = () => ({
    collection: (c) => makeRef(c),
    doc: (p) => { const parts = p.split('/'); return makeRef(parts.slice(0, -1).join('/'), parts.at(-1)); },
    runTransaction,
    batch: () => {
      const ops = [];
      return {
        update: (ref, data) => ops.push({ path: ref.__path, data: () => mergeData(store.get(ref.__path), data) }),
        set: (ref, data) => ops.push({ path: ref.__path, data: () => mergeData(undefined, data) }),
        commit: async () => { for (const w of ops) store.set(w.path, w.data()); },
      };
    },
    __store: store,
  });
  admin.firestore = stub;
  // Minimal Auth stub: lookup by uid returns a display name; unknown users error.
  const authUsers = new Map(Object.entries({ cg20: { displayName: 'Caregiver Twenty' } }));
  const authMod = require('firebase-admin/auth');
  if (authMod && typeof authMod.getAuth === 'function') {
    authMod.getAuth = () => admin.getAuth();
  }
  admin.getAuth = () => ({
    getUser: async (uid) => {
      if (!authUsers.has(uid)) { const e = new Error('user-not-found'); e.code = 'auth/user-not-found'; throw e; }
      return { uid, displayName: authUsers.get(uid).displayName, email: null, customClaims: {} };
    },
    setCustomUserClaims: async () => {},
  });
  // firebase-admin/firestore exports getFirestore off the same namespace via
  // the admin object; the tools import getFirestore from
  // 'firebase-admin/firestore' — patch that too (unconditional: tests only).
  const fsMod = require('firebase-admin/firestore');
  if (fsMod && typeof fsMod.getFirestore === 'function') {
    fsMod.getFirestore = () => stub();
  }
  return stub;
};
