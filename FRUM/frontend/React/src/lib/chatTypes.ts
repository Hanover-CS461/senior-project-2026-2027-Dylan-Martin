export type ChatMessage = {
	id: string;
	messageId: string;
	from: string;
	text: string;
	timestamp: number;
};

export type FriendDoc = {
	_id: string;
	sender: string;
	recipient: string;
};

export type StoredMessage = {
	id: number;
	peer: string;
	ciphertext: string;
	iv: string;
	direction: string;
	messageId?: string;
	timestamp: number;
};

export type KeyChangeError = Error & {
	code?: string;
	fingerprint?: string;
	pinnedFingerprint?: string;
};
