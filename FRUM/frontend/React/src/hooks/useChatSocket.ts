import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { getSharedKey, verifyPeerIdentity } from '../../../src/crypto/cryptoKeys.js';
import { storeIncomingMessage } from '../lib/messages';

type UseChatSocketOptions = {
	authenticated: boolean;
	username: string | null;
	friend?: string;
	socketRef: RefObject<WebSocket | null>;
	sharedKeyRef: RefObject<CryptoKey | null>;
	onHistoryLoaded: (peer: string, key: CryptoKey) => Promise<void> | void;
	onVerificationError: (error: unknown) => void;
	onSystemMessage: (text: string) => void;
	onSecretError: (message: string) => void;
};

type ChatSocketState = {
	onlineFriends: string[];
	statuses: Record<string, 'delivered' | 'viewed'>;
};

export function useChatSocket({
	authenticated,
	username,
	friend,
	socketRef,
	sharedKeyRef,
	onHistoryLoaded,
	onVerificationError,
	onSystemMessage,
	onSecretError
}: UseChatSocketOptions): ChatSocketState {
	const [onlineFriends, setOnlineFriends] = useState<string[]>([]);
	const [statuses, setStatuses] = useState<Record<string, 'delivered' | 'viewed'>>({});
	const friendRef = useRef<string | undefined>(friend);
	const handlersRef = useRef({
		onHistoryLoaded,
		onVerificationError,
		onSystemMessage,
		onSecretError
	});

	useEffect(() => {
		friendRef.current = friend;
	}, [friend]);

	useEffect(() => {
		handlersRef.current = {
			onHistoryLoaded,
			onVerificationError,
			onSystemMessage,
			onSecretError
		};
	}, [onHistoryLoaded, onVerificationError, onSystemMessage, onSecretError]);

	useEffect(() => {
		if (!authenticated || !username) return;

		const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
		const socket = new WebSocket(`${protocol}://${location.host}/ws`);
		socketRef.current = socket;

		socket.onopen = () => {
			socket.send(JSON.stringify({ type: 'chat-ready' }));
		};

		socket.onmessage = async (event) => {
			let msg;
			try {
				msg = JSON.parse(event.data);
			} catch {
				return;
			}

			if (msg.type === 'presence') {
				setOnlineFriends((previous) => {
					const next = new Set(previous);
					if (msg.online) {
						next.add(msg.username);
					} else {
						next.delete(msg.username);
					}
					return [...next];
				});
				return;
			}

			if (msg.type === 'chat-status') {
				if (
					(msg.status === 'delivered' || msg.status === 'viewed') &&
					typeof msg.messageId === 'string'
				) {
					setStatuses((previous) => ({
						...previous,
						[msg.messageId]: msg.status
					}));
				}
				return;
			}

			if (msg.type === 'chat') {
				try {
					await verifyPeerIdentity(username, msg.from);
				} catch (error) {
					if (msg.from === friendRef.current) {
						handlersRef.current.onVerificationError(error);
					}
					return;
				}

				try {
					const messageId =
						typeof msg.messageId === 'string' && msg.messageId
							? msg.messageId
							: crypto.randomUUID();
					const timestamp = Number(msg.timestamp) || Date.now();

					const key =
						msg.from === friendRef.current && sharedKeyRef.current
							? sharedKeyRef.current
							: await getSharedKey(username, msg.from);

					await storeIncomingMessage(
						username,
						msg.from,
						key,
						{ iv: msg.iv, ciphertext: msg.ciphertext },
						messageId,
						timestamp
					);

					if (msg.mailboxId) {
						socket.send(JSON.stringify({ type: 'mailbox-ack', id: msg.mailboxId }));
					}
					if (msg.from === friendRef.current && sharedKeyRef.current) {
						await handlersRef.current.onHistoryLoaded(msg.from, key);
					}
				} catch {
					if (msg.from === friendRef.current) {
						handlersRef.current.onSecretError('Unable to decrypt incoming message');
					}
					return;
				}
			} else if (msg.type === 'chat-mailbox') {
				const ttl = Number(msg.ttlSeconds) || 86400;
				const amount = ttl >= 3600 ? Math.round(ttl / 3600) : ttl;
				const unit = ttl >= 3600 ? 'hour' : 'second';
				handlersRef.current.onSystemMessage(
					`${msg.to} has ${amount} ${unit}${amount === 1 ? '' : 's'} to view this message`
				);
			} else if (msg.type === 'chat-error') {
				handlersRef.current.onSystemMessage(`Message to ${msg.to} could not be delivered`);
			}
		};

		return () => {
			socket.close();
			socketRef.current = null;
		};
	}, [authenticated, username, socketRef, sharedKeyRef]);

	return { onlineFriends, statuses };
}
