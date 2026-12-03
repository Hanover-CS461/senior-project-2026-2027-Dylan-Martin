import { getMessagesForPeer, storeMessage } from '../../../src/storage/indexDatabase.js';
import { base64ToBytes, decryptMessage } from '../../../src/crypto/cryptoKeys.js';
import type { ChatMessage, StoredMessage } from './chatTypes';

export async function readHistory(
	owner: string,
	peer: string,
	key: CryptoKey
): Promise<ChatMessage[]> {
	const stored = (await getMessagesForPeer(owner, peer)) as StoredMessage[];
	const loaded: ChatMessage[] = [];
	const seen = new Set<string>();

	for (const message of stored) {
		if (!message.iv || !message.ciphertext) continue;
		const dedupeId = message.messageId ?? String(message.id);
		if (seen.has(dedupeId)) continue;
		seen.add(dedupeId);
		try {
			const text = await decryptMessage(key, {
				iv: base64ToBytes(message.iv),
				ciphertext: base64ToBytes(message.ciphertext)
			});
			loaded.push({
				id: String(message.id),
				messageId: message.messageId ?? String(message.id),
				from: message.direction === 'out' ? owner : message.peer,
				text,
				timestamp: message.timestamp
			});
		} catch {
			continue;
		}
	}

	return loaded;
}

export async function storeIncomingMessage(
	owner: string,
	peer: string,
	key: CryptoKey,
	payload: { iv: string; ciphertext: string },
	messageId: string,
	timestamp: number
): Promise<boolean> {
	const existing = (await getMessagesForPeer(owner, peer)) as StoredMessage[];
	if (existing.some((message) => message.messageId === messageId)) {
		return false;
	}

	await decryptMessage(key, {
		iv: base64ToBytes(payload.iv),
		ciphertext: base64ToBytes(payload.ciphertext)
	});
	await storeMessage(owner, peer, payload.ciphertext, payload.iv, 'in', messageId, timestamp);
	return true;
}

export async function storeOutgoingMessage(
	owner: string,
	peer: string,
	payload: { iv: string; ciphertext: string },
	messageId: string,
	timestamp: number
): Promise<void> {
	await storeMessage(owner, peer, payload.ciphertext, payload.iv, 'out', messageId, timestamp);
}
