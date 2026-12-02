const store = require('C:/Users/user/OneDrive/Desktop/MedSpeak/server/services/pendingActions.js');
const issued = store.createPending('test-uid', { type: 'booking', payload: { date: 'x' } });
console.log('issued:', issued.nonce ? 'OK' : 'FAIL');
const peek = store.peekPending('test-uid');
console.log('peek:', peek ? 'OK' : 'FAIL');
const consumed = store.consumePending('test-uid', issued.nonce);
console.log('consume:', consumed.ok ? 'OK' : consumed.code);
const replay = store.consumePending('test-uid', issued.nonce);
console.log('replay:', replay.ok ? 'BAD' : 'blocked (' + replay.code + ')');
