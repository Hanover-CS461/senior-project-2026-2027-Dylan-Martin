import { useCallback, useRef, useState } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import {
	deleteDerivedKey,
	deleteMessagesForPeer,
	getDerivedKey,
	storeDerivedKey
} from '../../../src/storage/indexDatabase.js';
import { getSharedKey } from '../../../src/crypto/cryptoKeys.js';
import { readHistory } from '../lib/messages';
import type { ChatMessage } from '../lib/chatTypes';

type UseConversationOptions = {
	username: string | null;
	socketRef: RefObject<WebSocket | null>;
};

type ConversationState = {
	messages: ChatMessage[];
	sharedKey: CryptoKey | null;
	sharedKeyRef: RefObject<CryptoKey | null>;
	secretError: string | null;
	setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
	setSecretError: Dispatch<SetStateAction<string | null>>;
	loadHistory: (peer: string, key: CryptoKey) => Promise<void>;
	activateSecret: (peer: string) => Promise<void>;
	clearConversation: () => void;
	resetConversation: (peer: string, deleteHistory: boolean) => Promise<void>;
	appendSystemMessage: (text: string) => void;
};

export function useConversation({
	username,
	socketRef
}: UseConversationOptions): ConversationState {
	const [messages, setMessages] = useState<ChatMessage[]>([]);
	const [sharedKey, setSharedKey] = useState<CryptoKey | null>(null);
	const [secretError, setSecretError] = useState<string | null>(null);
	const sharedKeyRef = useRef<CryptoKey | null>(null);

	const applySharedKey = useCallback((key: CryptoKey | null) => {
		sharedKeyRef.current = key;
		setSharedKey(key);
	}, []);

	const loadHistory = useCallback(
		async (peer: string, key: CryptoKey) => {
			if (!username) return;
			const history = await readHistory(username, peer, key);
			setMessages(history);

			const socket = socketRef.current;
			if (socket?.readyState === WebSocket.OPEN) {
				for (const message of history) {
					if (message.from !== username && message.messageId) {
						socket.send(
							JSON.stringify({
								type: 'chat-viewed',
								messageId: message.messageId,
								to: peer
							})
						);
					}
				}
			}
		},
		[username, socketRef]
	);

	const clearConversation = useCallback(() => {
		applySharedKey(null);
		setMessages([]);
	}, [applySharedKey]);

	const appendSystemMessage = useCallback((text: string) => {
		setMessages((previous) => [
			...previous,
			{
				id: crypto.randomUUID(),
				messageId: crypto.randomUUID(),
				from: 'system',
				text,
				timestamp: Date.now()
			}
		]);
	}, []);

	const activateSecret = useCallback(
		async (peer: string) => {
			if (!username) return;
			try {
				let key = await getDerivedKey(username, peer);
				if (!key) {
					key = await getSharedKey(username, peer);
					await storeDerivedKey(username, peer, key);
				}
				applySharedKey(key);
				setSecretError(null);
				await loadHistory(peer, key);
			} catch (error) {
				setSecretError(
					error instanceof Error ? error.message : 'Failed to prepare shared secret'
				);
			}
		},
		[username, applySharedKey, loadHistory]
	);

	const resetConversation = useCallback(
		async (peer: string, deleteHistory: boolean) => {
			clearConversation();
			if (!username) return;

			await deleteDerivedKey(username, peer).catch(() => {});
			if (deleteHistory) {
				await deleteMessagesForPeer(username, peer).catch(() => {});
			}
		},
		[username, clearConversation]
	);

	return {
		messages,
		sharedKey,
		sharedKeyRef,
		secretError,
		setMessages,
		setSecretError,
		loadHistory,
		activateSecret,
		clearConversation,
		resetConversation,
		appendSystemMessage
	};
}
