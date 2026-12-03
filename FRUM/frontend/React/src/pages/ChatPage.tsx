// written by myself for now styling and prettifying will be agent more than likely
import { Link, Navigate, useParams } from 'react-router';
import club from '../assets/club.png';
import diamond from '../assets/diamond.png';
import heart from '../assets/heart.png';
import spade from '../assets/spade.png';
import '../styles/auth.css';
import '../styles/chat.css';
import { useEffect, useRef, useState } from 'react';
import {
	confirmPeerKey,
	deleteDerivedKey,
	deleteMessagesForPeer,
	deletePinnedPeerKey,
	getDerivedKey,
	getIdentity,
	getPinnedPeerKey,
	storeDerivedKey
} from '../../../src/storage/indexDatabase.js';
import {
	bytesToBase64,
	encryptMessage,
	getSharedKey,
	initializeIdentity,
	publishPublicKey,
	trustPeerIdentity,
	verifyPeerIdentity
} from '../../../src/crypto/cryptoKeys.js';
import { formatMessageTime } from '../lib/chatTime';
import { readHistory, storeIncomingMessage, storeOutgoingMessage } from '../lib/messages';
import type { ChatMessage, FriendDoc, KeyChangeError } from '../lib/chatTypes';

function ChatPage() {
	const [username, setUsername] = useState<string | null>(null);
	const [checking, setChecking] = useState(true);
	const [authenticated, setAuthenticated] = useState(false);
	const [unauthenticated, setUnauthenticated] = useState(false);
	const [sessionRetry, setSessionRetry] = useState(0);
	const [messages, setMessages] = useState<ChatMessage[]>([]);
	const [statuses, setStatuses] = useState<Record<string, 'delivered' | 'viewed'>>({});
	const [draft, setDraft] = useState('');
	const [friends, setFriends] = useState<FriendDoc[]>([]);
	const [loadingFriends, setLoadingFriends] = useState(false);
	const [friendsLoaded, setFriendsLoaded] = useState(false);
	const [friendsLoadError, setFriendsLoadError] = useState(false);
	const [friendsRetry, setFriendsRetry] = useState(0);
	const [onlineFriends, setOnlineFriends] = useState<string[]>([]);
	const [verifiedPeer, setVerifiedPeer] = useState<string | null>(null);
	const [tofuError, setTofuError] = useState<string | null>(null);
	const [ownFingerprint, setOwnFingerprint] = useState<string | null>(null);
	const [peerFingerprint, setPeerFingerprint] = useState<string | null>(null);
	const [fingerprintConfirmed, setFingerprintConfirmed] = useState(false);
	const [sharedKey, setSharedKey] = useState<CryptoKey | null>(null);
	const [secretError, setSecretError] = useState<string | null>(null);
	const [keyChanged, setKeyChanged] = useState(false);
	const [pinnedFingerprint, setPinnedFingerprint] = useState<string | null>(null);
	const socketRef = useRef<WebSocket | null>(null);
	const sharedKeyRef = useRef<CryptoKey | null>(null);
	const { friend } = useParams();
	const friendRef = useRef<string | undefined>(friend);

	const applySharedKey = (key: CryptoKey | null) => {
		sharedKeyRef.current = key;
		setSharedKey(key);
	};

	const showVerificationError = (error: unknown) => {
		if (error instanceof Error && (error as KeyChangeError).code === 'KEY_CHANGED') {
			const keyError = error as KeyChangeError;
			setTofuError(error.message);
			setPeerFingerprint(keyError.fingerprint ?? null);
			setPinnedFingerprint(keyError.pinnedFingerprint ?? null);
			setKeyChanged(true);
			setFingerprintConfirmed(false);
			applySharedKey(null);
			setMessages([]);

			const peer = friendRef.current;
			if (peer && username) {
				void deleteDerivedKey(username, peer).catch(() => {});
			}
			return;
		}

		setTofuError(error instanceof Error ? error.message : 'Key verification failed');
	};

	const loadHistory = async (peer: string, key: CryptoKey) => {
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
	};

	useEffect(() => {
		friendRef.current = friend;
	}, [friend]);
	useEffect(() => {
		const controller = new AbortController();
		let cancelled = false;
		let retryTimer: ReturnType<typeof setTimeout> | undefined;

		const check = async (attempt = 0) => {
			try {
				const res = await fetch('/api/credential/me', { signal: controller.signal });
				if (res.status === 401) {
					if (cancelled) return;
					setAuthenticated(false);
					setUnauthenticated(true);
					setUsername(null);
					setChecking(false);
					return;
				}
				if (!res.ok) throw new Error(`Session check failed with ${res.status}`);

				const data = await res.json();

				// A valid session can outlive local keys (e.g. after a storage upgrade),
				// so make sure this account has a usable identity before chat mounts.
				try {
					const existing = await getIdentity(data.username);
					if (!existing) {
						const identity = await initializeIdentity(data.username);
						try {
							await publishPublicKey(data.username, identity);
						} catch (error) {
							console.error('key publish error:', error);
						}
					}
				} catch (error) {
					console.error('identity setup error:', error);
				}

				if (cancelled) return;
				setUsername(data.username);
				setAuthenticated(true);
				setUnauthenticated(false);
				setChecking(false);
			} catch (error) {
				if (cancelled || (error instanceof Error && error.name === 'AbortError')) return;
				if (attempt < 2) {
					retryTimer = setTimeout(
						() => {
							void check(attempt + 1);
						},
						1500 * (attempt + 1)
					);
					return;
				}
				console.error(error);
				setAuthenticated(false);
				setUnauthenticated(false);
				setChecking(false);
			}
		};

		void check();

		return () => {
			cancelled = true;
			controller.abort();
			if (retryTimer) clearTimeout(retryTimer);
		};
	}, [sessionRetry]);

	useEffect(() => {
		if (!authenticated || !username) return;

		getIdentity(username)
			.then((identity) => {
				if (identity) setOwnFingerprint(identity.fingerprint);
			})
			.catch(() => {});
	}, [authenticated, username]);

	useEffect(() => {
		if (!authenticated || !friend || !username) {
			setVerifiedPeer(null);
			setTofuError(null);
			setPeerFingerprint(null);
			setFingerprintConfirmed(false);
			setSecretError(null);
			setKeyChanged(false);
			setPinnedFingerprint(null);
			applySharedKey(null);
			return;
		}

		let cancelled = false;
		setVerifiedPeer(null);
		setTofuError(null);
		setPeerFingerprint(null);
		setFingerprintConfirmed(false);
		setSecretError(null);
		setKeyChanged(false);
		setPinnedFingerprint(null);
		applySharedKey(null);
		setMessages([]);

		verifyPeerIdentity(username, friend)
			.then(async (identity) => {
				const pinned = await getPinnedPeerKey(username, friend);
				if (cancelled) return;

				setVerifiedPeer(friend);
				setPeerFingerprint(identity.fingerprint);
				setFingerprintConfirmed(Boolean(pinned?.confirmed));

				if (pinned?.confirmed) await activateSecret(friend);
			})
			.catch((error) => {
				if (!cancelled) {
					showVerificationError(error);
				}
			});

		return () => {
			cancelled = true;
		};
	}, [authenticated, friend, username]);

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
				setOnlineFriends((prev) => {
					const next = new Set(prev);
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
					setStatuses((prev) => ({ ...prev, [msg.messageId]: msg.status }));
				}
				return;
			}

			if (msg.type === 'chat') {
				try {
					await verifyPeerIdentity(username, msg.from);
				} catch (error) {
					if (msg.from === friendRef.current) {
						showVerificationError(error);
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
						await loadHistory(msg.from, key);
					}
				} catch (error) {
					if (msg.from === friendRef.current) {
						setSecretError('Unable to decrypt incoming message');
					}
					return;
				}
			} else if (msg.type === 'chat-mailbox') {
				const ttl = Number(msg.ttlSeconds) || 86400;
				const amount = ttl >= 3600 ? Math.round(ttl / 3600) : ttl;
				const unit = ttl >= 3600 ? 'hour' : 'second';
				setMessages((prev) => [
					...prev,
					{
						id: crypto.randomUUID(),
						messageId: crypto.randomUUID(),
						from: 'system',
						text: `${msg.to} has ${amount} ${unit}${amount === 1 ? '' : 's'} to view this message`,
						timestamp: Date.now()
					}
				]);
			} else if (msg.type === 'chat-error') {
				setMessages((prev) => [
					...prev,
					{
						id: crypto.randomUUID(),
						messageId: crypto.randomUUID(),
						from: 'system',
						text: `Message to ${msg.to} could not be delivered`,
						timestamp: Date.now()
					}
				]);
			}
		};

		return () => {
			socket.close();
			socketRef.current = null;
		};
	}, [authenticated, username]);

	useEffect(() => {
		if (!authenticated) return;

		const controller = new AbortController();
		let cancelled = false;

		const load = async () => {
			setLoadingFriends(true);
			try {
				const res = await fetch('/api/friends/friends', { signal: controller.signal });
				if (res.status === 401) {
					if (cancelled) return;
					setAuthenticated(false);
					setUnauthenticated(true);
					return;
				}
				if (!res.ok) throw new Error(`Friends load failed with ${res.status}`);

				const { result } = await res.json();
				if (cancelled) return;
				setFriends(result);
				setFriendsLoadError(false);
				setFriendsLoaded(true);
			} catch (error) {
				if (cancelled || (error instanceof Error && error.name === 'AbortError')) return;
				console.error(error);
				setFriendsLoadError(true);
			} finally {
				if (!cancelled) setLoadingFriends(false);
			}
		};

		void load();

		return () => {
			cancelled = true;
			controller.abort();
		};
	}, [authenticated, friendsRetry]);

	useEffect(() => {
		if (!friendsLoaded || !friend || !username) return;
		const stillFriend = friends.some(
			(doc) => (doc.sender === username ? doc.recipient : doc.sender) === friend
		);
		if (stillFriend) return;

		void deleteMessagesForPeer(username, friend).catch(() => {});
		void deleteDerivedKey(username, friend).catch(() => {});
		void deletePinnedPeerKey(username, friend).catch(() => {});
	}, [friendsLoaded, friend, friends, username]);

	const activateSecret = async (peer: string) => {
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
	};

	const confirmFingerprint = async () => {
		if (!friend || !username) return;
		const confirmed = await confirmPeerKey(username, friend);
		if (!confirmed) return;
		setFingerprintConfirmed(true);
		setSecretError(null);
		await activateSecret(friend);
	};

	const trustNewPeerKey = async () => {
		if (!friend || !username) return;
		try {
			await deleteMessagesForPeer(username, friend);
			await deleteDerivedKey(username, friend);
			const identity = await trustPeerIdentity(username, friend);
			setPeerFingerprint(identity.fingerprint);
			setPinnedFingerprint(null);
			setKeyChanged(false);
			setTofuError(null);
			setVerifiedPeer(friend);
			setFingerprintConfirmed(true);
			setSecretError(null);
			applySharedKey(null);
			setMessages([]);
			await activateSecret(friend);
		} catch (error) {
			setSecretError(
				error instanceof Error ? error.message : 'Failed to trust new fingerprint'
			);
		}
	};

	const sendMessage = async () => {
		const text = draft.trim();
		const key = sharedKeyRef.current;
		if (!text || !friend || !key || !fingerprintConfirmed || !username) return;
		if (socketRef.current?.readyState !== WebSocket.OPEN) return;

		let identity;
		try {
			identity = await verifyPeerIdentity(username, friend);
			setPeerFingerprint(identity.fingerprint);
			setTofuError(null);
		} catch (error) {
			showVerificationError(error);
			return;
		}

		try {
			const { iv, ciphertext } = await encryptMessage(key, text);
			const ivValue = bytesToBase64(iv);
			const ciphertextValue = bytesToBase64(ciphertext);
			const messageId = crypto.randomUUID();
			const timestamp = Date.now();

			socketRef.current.send(
				JSON.stringify({
					type: 'chat',
					to: friend,
					iv: ivValue,
					ciphertext: ciphertextValue,
					messageId
				})
			);

			await storeOutgoingMessage(
				username,
				friend,
				{ iv: ivValue, ciphertext: ciphertextValue },
				messageId,
				timestamp
			);
			await loadHistory(friend, key);
			setDraft('');
			setSecretError(null);
		} catch (error) {
			setSecretError(error instanceof Error ? error.message : 'Failed to send message');
		}
	};

	if (checking) return <p>Checking session…</p>;
	if (unauthenticated) return <Navigate to="/login" replace />;
	if (!authenticated) {
		return (
			<main className="chat">
				<div className="chat__content">
					<p className="chat__note">
						Could not reach the server.{' '}
						<button
							className="chat__verify-button"
							onClick={() => {
								setChecking(true);
								setSessionRetry((value) => value + 1);
							}}
						>
							Retry
						</button>
					</p>
				</div>
			</main>
		);
	}

	const otherName = (doc: FriendDoc) => (doc.sender === username ? doc.recipient : doc.sender);
	const sortedFriends = [...friends].sort((a, b) => otherName(a).localeCompare(otherName(b)));

	if (friendsLoaded && friend && !sortedFriends.some((doc) => otherName(doc) === friend)) {
		return <Navigate to="/chat" replace />;
	}

	return (
		<main className="chat">
			<header className="chat__top">
				<div className="chat__top-group">
					{friend && (
						<Link to="/chat" className="chat__top-button">
							Back to Chats
						</Link>
					)}
					<Link to="/friendsList" className="chat__top-button">
						Friends List
					</Link>
				</div>
				<Link to="/account" className="chat__top-button">
					Account
				</Link>
			</header>
			<div className="chat__content">
				{friend ? (
					<div className="chat__thread">
						<div className="chat__thread-head">
							<h2 className="chat__thread-name">{friend}</h2>
							<p className="chat__presence">
								{onlineFriends.includes(friend) ? 'online' : 'offline'}
							</p>
						</div>
						{tofuError ? (
							keyChanged ? (
								<div className="chat__notice">
									<p>{tofuError}</p>
									<p>Previously trusted: {pinnedFingerprint ?? 'unknown'}</p>
									<p>New fingerprint: {peerFingerprint ?? 'unknown'}</p>
									<p>Compare these out-of-band before trusting the new key.</p>
									<button
										className="chat__verify-button"
										onClick={trustNewPeerKey}
									>
										Trust new fingerprint
									</button>
									{secretError && <p className="chat__error">{secretError}</p>}
								</div>
							) : (
								<p className="chat__error">{tofuError}</p>
							)
						) : verifiedPeer !== friend ? (
							<p className="chat__notice">Verifying peer key…</p>
						) : (
							<>
								<details className="chat__verify">
									<summary>Verify fingerprints</summary>
									<p>You: {ownFingerprint ?? 'not available on this device'}</p>
									<p>
										{friend}: {peerFingerprint ?? 'unknown'}
									</p>
									<p>
										Compare these out-of-band (in person or another channel)
										before trusting this key.
									</p>
								</details>
								{!fingerprintConfirmed ? (
									<div className="chat__notice">
										<button
											className="chat__verify-button"
											onClick={confirmFingerprint}
										>
											Correct fingerprint
										</button>
									</div>
								) : !sharedKey ? (
									<div className="chat__notice">
										<p>Preparing secure chat…</p>
										{secretError && (
											<p className="chat__error">{secretError}</p>
										)}
									</div>
								) : (
									<>
										<div className="chat__messages">
											{messages.map((m) => {
												if (m.from === 'system') {
													return (
														<div key={m.id} className="chat__system">
															{m.text}
														</div>
													);
												}

												const outgoing = m.from === username;
												const status = statuses[m.messageId];
												return (
													<div
														key={m.id}
														className={`chat__message ${outgoing ? 'chat__message--me' : 'chat__message--them'}`}
													>
														<div
															className={`bubble ${outgoing ? 'bubble--me' : 'bubble--them'}`}
														>
															<p>{m.text}</p>
															<span className="bubble__time">
																{formatMessageTime(m.timestamp)}
															</span>
														</div>
														{outgoing && (
															<span className="chat__message-status">
																{status === 'viewed'
																	? 'Viewed'
																	: status === 'delivered'
																		? 'Delivered'
																		: ''}
															</span>
														)}
													</div>
												);
											})}
										</div>
										<div className="chat__composer">
											<input
												type="text"
												value={draft}
												maxLength={2000}
												placeholder={`Message ${friend}`}
												onChange={(e) => setDraft(e.target.value)}
											/>
											<button onClick={sendMessage}>Send</button>
										</div>
										{secretError && (
											<p className="chat__error">{secretError}</p>
										)}
									</>
								)}
							</>
						)}
					</div>
				) : (
					<nav className="chat__start" aria-label="Friends">
						{loadingFriends ? (
							<p className="chat__note">Loading…</p>
						) : friendsLoadError ? (
							<p className="chat__note">
								Could not load chats.{' '}
								<button
									className="chat__verify-button"
									onClick={() => setFriendsRetry((value) => value + 1)}
								>
									Retry
								</button>
							</p>
						) : sortedFriends.length === 0 ? (
							<p className="chat__note">No friends yet</p>
						) : (
							sortedFriends.map((doc, index) => {
								const other = otherName(doc);
								const red = index % 2 === 0;
								return (
									<Link
										key={doc._id}
										to={`/chat/${encodeURIComponent(other)}`}
										className={`account__button account__button--${red ? 'red' : 'black'}`}
									>
										<img
											className="account__suit"
											src={red ? club : heart}
											alt=""
										/>
										<span>{other}</span>
										<img
											className="account__suit"
											src={red ? spade : diamond}
											alt=""
										/>
									</Link>
								);
							})
						)}
					</nav>
				)}
			</div>
		</main>
	);
}

export default ChatPage;
