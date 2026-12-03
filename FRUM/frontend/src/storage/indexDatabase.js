// written by opencode agent per request
// All records are namespaced by the account owner so several accounts can share
// one browser profile without reusing keys, pins, or message history.
const DB_NAME = 'client storage';
const DB_VERSION = 5;

function privateKeyId(owner) {
	return `identity-private-key:${owner}`;
}

function identityId(owner) {
	return `identity:${owner}`;
}

function peerId(owner, peer) {
	return `peer:${owner}:${peer}`;
}

function derivedKeyId(owner, peer) {
	return `derived:${owner}:${peer}`;
}

let dbPromise = null;

function openDatabase() {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, DB_VERSION);

		request.onupgradeneeded = (event) => {
			const db = request.result;
			const transaction = request.transaction;

			if (!db.objectStoreNames.contains('keys')) {
				db.createObjectStore('keys');
			}
			if (!db.objectStoreNames.contains('peers')) {
				db.createObjectStore('peers');
			}
			if (!db.objectStoreNames.contains('messages')) {
				db.createObjectStore('messages', { keyPath: 'id', autoIncrement: true });
			}

			// Version 5 introduces owner-scoped records. Earlier data has no owner,
			// so drop it to avoid attributing one account's keys or history to another.
			if (event.oldVersion > 0 && event.oldVersion < 5) {
				transaction.objectStore('keys').clear();
				transaction.objectStore('peers').clear();
				transaction.objectStore('messages').clear();
			}
		};

		request.onblocked = () => {
			console.warn('IndexedDB open is blocked by another connection');
		};
		request.onerror = () => reject(request.error);
		request.onsuccess = () => {
			const db = request.result;
			db.onversionchange = () => {
				db.close();
				dbPromise = null;
			};
			db.onclose = () => {
				dbPromise = null;
			};
			resolve(db);
		};
	});
}

export function openKeyDatabase() {
	if (!dbPromise) {
		dbPromise = openDatabase().catch((error) => {
			dbPromise = null;
			throw error;
		});
	}
	return dbPromise;
}

function requestAsPromise(request) {
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

export async function getItem(storeName, key) {
	const db = await openKeyDatabase();
	const transaction = db.transaction(storeName, 'readonly');
	return requestAsPromise(transaction.objectStore(storeName).get(key));
}

export async function getAllItems(storeName) {
	const db = await openKeyDatabase();
	const transaction = db.transaction(storeName, 'readonly');
	return requestAsPromise(transaction.objectStore(storeName).getAll());
}

export async function putItem(storeName, value, key) {
	const db = await openKeyDatabase();

	return new Promise((resolve, reject) => {
		const transaction = db.transaction(storeName, 'readwrite');
		const store = transaction.objectStore(storeName);

		if (key === undefined) {
			store.put(value);
		} else {
			store.put(value, key);
		}

		transaction.oncomplete = () => resolve();
		transaction.onerror = () => reject(transaction.error);
		transaction.onabort = () => reject(transaction.error);
	});
}

export async function deleteItem(storeName, key) {
	const db = await openKeyDatabase();

	return new Promise((resolve, reject) => {
		const transaction = db.transaction(storeName, 'readwrite');
		transaction.objectStore(storeName).delete(key);

		transaction.oncomplete = () => resolve();
		transaction.onerror = () => reject(transaction.error);
		transaction.onabort = () => reject(transaction.error);
	});
}

export async function clearClientStorage() {
	const db = await openKeyDatabase();
	await new Promise((resolve, reject) => {
		const transaction = db.transaction(['keys', 'peers', 'messages'], 'readwrite');
		transaction.objectStore('keys').clear();
		transaction.objectStore('peers').clear();
		transaction.objectStore('messages').clear();
		transaction.oncomplete = () => resolve();
		transaction.onerror = () => reject(transaction.error);
		transaction.onabort = () => reject(transaction.error);
	});
}

export async function clearUserData(owner) {
	if (!owner) return;

	const db = await openKeyDatabase();
	const peerPrefix = `peer:${owner}:`;
	const derivedPrefix = `derived:${owner}:`;

	await new Promise((resolve, reject) => {
		const transaction = db.transaction(['keys', 'peers', 'messages'], 'readwrite');
		const keyStore = transaction.objectStore('keys');
		const peerStore = transaction.objectStore('peers');
		const messageStore = transaction.objectStore('messages');

		keyStore.delete(privateKeyId(owner));
		keyStore.delete(identityId(owner));

		const keyCursor = keyStore.openCursor();
		keyCursor.onsuccess = () => {
			const cursor = keyCursor.result;
			if (!cursor) return;
			if (typeof cursor.key === 'string' && cursor.key.startsWith(derivedPrefix)) {
				cursor.delete();
			}
			cursor.continue();
		};

		const peerCursor = peerStore.openCursor();
		peerCursor.onsuccess = () => {
			const cursor = peerCursor.result;
			if (!cursor) return;
			if (typeof cursor.key === 'string' && cursor.key.startsWith(peerPrefix)) {
				cursor.delete();
			}
			cursor.continue();
		};

		const messageCursor = messageStore.openCursor();
		messageCursor.onsuccess = () => {
			const cursor = messageCursor.result;
			if (!cursor) return;
			if (cursor.value && cursor.value.owner === owner) {
				cursor.delete();
			}
			cursor.continue();
		};

		transaction.oncomplete = () => resolve();
		transaction.onerror = () => reject(transaction.error);
		transaction.onabort = () => reject(transaction.error);
	});
}

export async function clearDerivedKeys(owner) {
	if (!owner) return;

	const db = await openKeyDatabase();
	const prefix = `derived:${owner}:`;

	await new Promise((resolve, reject) => {
		const transaction = db.transaction('keys', 'readwrite');
		const store = transaction.objectStore('keys');
		const request = store.openCursor();

		request.onsuccess = () => {
			const cursor = request.result;
			if (!cursor) return;
			if (typeof cursor.key === 'string' && cursor.key.startsWith(prefix)) {
				cursor.delete();
			}
			cursor.continue();
		};
		request.onerror = () => reject(request.error);
		transaction.oncomplete = () => resolve();
		transaction.onerror = () => reject(transaction.error);
		transaction.onabort = () => reject(transaction.error);
	});
}

export async function clearMessageHistory(owner) {
	if (!owner) return 0;

	const db = await openKeyDatabase();
	let count = 0;

	await new Promise((resolve, reject) => {
		const transaction = db.transaction('messages', 'readwrite');
		const store = transaction.objectStore('messages');
		const request = store.openCursor();

		request.onsuccess = () => {
			const cursor = request.result;
			if (!cursor) return;
			if (cursor.value && cursor.value.owner === owner) {
				count += 1;
				cursor.delete();
			}
			cursor.continue();
		};
		request.onerror = () => reject(request.error);
		transaction.oncomplete = () => resolve();
		transaction.onerror = () => reject(transaction.error);
		transaction.onabort = () => reject(transaction.error);
	});

	return count;
}

export function storePrivateKey(owner, privateKey) {
	return putItem('keys', privateKey, privateKeyId(owner));
}

export function getPrivateKey(owner) {
	return getItem('keys', privateKeyId(owner));
}

export function storeIdentity(owner, publicKey, fingerprint) {
	return putItem('keys', { publicKey, fingerprint }, identityId(owner));
}

export function getIdentity(owner) {
	return getItem('keys', identityId(owner));
}

export async function storeIdentityBundle(owner, privateKey, publicKey, fingerprint) {
	const db = await openKeyDatabase();

	return new Promise((resolve, reject) => {
		const transaction = db.transaction('keys', 'readwrite');
		const store = transaction.objectStore('keys');

		store.put(privateKey, privateKeyId(owner));
		store.put({ publicKey, fingerprint }, identityId(owner));

		transaction.oncomplete = () => resolve();
		transaction.onerror = () => reject(transaction.error);
		transaction.onabort = () => reject(transaction.error);
	});
}

export function storePinnedPeerKey(owner, peer, publicKey, fingerprint) {
	return putItem(
		'peers',
		{ owner, username: peer, publicKey, fingerprint, pinnedAt: Date.now() },
		peerId(owner, peer)
	);
}

export function getPinnedPeerKey(owner, peer) {
	return getItem('peers', peerId(owner, peer));
}

export function deletePinnedPeerKey(owner, peer) {
	return deleteItem('peers', peerId(owner, peer));
}

export async function confirmPeerKey(owner, peer) {
	const pinned = await getPinnedPeerKey(owner, peer);
	if (!pinned) return false;
	await putItem('peers', { ...pinned, confirmed: true }, peerId(owner, peer));
	return true;
}

export function storeDerivedKey(owner, peer, key) {
	return putItem('keys', key, derivedKeyId(owner, peer));
}

export function getDerivedKey(owner, peer) {
	return getItem('keys', derivedKeyId(owner, peer));
}

export async function deleteDerivedKey(owner, peer) {
	await deleteItem('keys', derivedKeyId(owner, peer));

	const db = await openKeyDatabase();
	const prefix = `${derivedKeyId(owner, peer)}:`;
	await new Promise((resolve, reject) => {
		const transaction = db.transaction('keys', 'readwrite');
		const store = transaction.objectStore('keys');
		const request = store.openCursor(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
		const stale = [];
		request.onsuccess = () => {
			const cursor = request.result;
			if (!cursor) {
				for (const key of stale) store.delete(key);
				return;
			}
			stale.push(cursor.primaryKey);
			cursor.continue();
		};
		request.onerror = () => reject(request.error);
		transaction.oncomplete = () => resolve();
		transaction.onerror = () => reject(transaction.error);
	});
}

export function storeMessage(
	owner,
	peer,
	ciphertext,
	iv,
	direction,
	messageId,
	timestamp = Date.now()
) {
	return putItem('messages', { owner, peer, ciphertext, iv, direction, messageId, timestamp });
}

export async function getMessagesForPeer(owner, peer) {
	const messages = await getAllItems('messages');
	return messages
		.filter((message) => message.owner === owner && message.peer === peer)
		.sort((a, b) => a.timestamp - b.timestamp);
}

export async function deleteMessagesForPeer(owner, peer) {
	const messages = await getAllItems('messages');
	for (const message of messages) {
		if (message.owner === owner && message.peer === peer)
			await deleteItem('messages', message.id);
	}
}
