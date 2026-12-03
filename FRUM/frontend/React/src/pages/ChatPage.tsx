// written by myself for now styling and prettifying will be agent more than likely
import { Navigate, useParams } from 'react-router';
import '../styles/auth.css';
import '../styles/chat.css';
import { useRef, useState } from 'react';
import {
	bytesToBase64,
	encryptMessage,
	verifyPeerIdentity
} from '../../../src/crypto/cryptoKeys.js';
import { ChatHeader } from '../components/chat/ChatHeader';
import { ChatStart } from '../components/chat/ChatStart';
import { ChatThread } from '../components/chat/ChatThread';
import { useChatSocket } from '../hooks/useChatSocket';
import { useConversation } from '../hooks/useConversation';
import { useFriends } from '../hooks/useFriends';
import { usePeerTrust } from '../hooks/usePeerTrust';
import { useSessionCheck } from '../hooks/useSessionCheck';
import { storeOutgoingMessage } from '../lib/messages';
import type { FriendDoc } from '../lib/chatTypes';

function ChatPage() {
	const [draft, setDraft] = useState('');
	const { friend } = useParams();
	const {
		username,
		checking,
		authenticated,
		unauthenticated,
		retry: retrySession,
		markUnauthenticated
	} = useSessionCheck();
	const {
		friends,
		loading: loadingFriends,
		loaded: friendsLoaded,
		loadError: friendsLoadError,
		retry: retryFriends
	} = useFriends({ authenticated, username, friend, onUnauthenticated: markUnauthenticated });
	const socketRef = useRef<WebSocket | null>(null);
	const {
		messages,
		sharedKey,
		sharedKeyRef,
		secretError,
		setSecretError,
		loadHistory,
		activateSecret,
		clearConversation,
		resetConversation,
		appendSystemMessage
	} = useConversation({ username, socketRef });
	const {
		verifiedPeer,
		tofuError,
		ownFingerprint,
		peerFingerprint,
		fingerprintConfirmed,
		keyChanged,
		pinnedFingerprint,
		showVerificationError,
		confirmFingerprint,
		trustNewPeerKey
	} = usePeerTrust({
		authenticated,
		username,
		friend,
		onSecretReady: activateSecret,
		onClearConversation: clearConversation,
		onResetConversation: resetConversation,
		onError: setSecretError
	});
	const { onlineFriends, statuses } = useChatSocket({
		authenticated,
		username,
		friend,
		socketRef,
		sharedKeyRef,
		onHistoryLoaded: loadHistory,
		onVerificationError: showVerificationError,
		onSystemMessage: appendSystemMessage,
		onSecretError: setSecretError
	});

	const sendMessage = async () => {
		const text = draft.trim();
		const key = sharedKeyRef.current;
		if (!text || !friend || !key || !fingerprintConfirmed || !username) return;
		if (socketRef.current?.readyState !== WebSocket.OPEN) return;

		try {
			await verifyPeerIdentity(username, friend);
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
						<button className="chat__verify-button" onClick={retrySession}>
							Retry
						</button>
					</p>
				</div>
			</main>
		);
	}

	if (!username) return <p>Checking session…</p>;

	const otherName = (doc: FriendDoc) => (doc.sender === username ? doc.recipient : doc.sender);
	const sortedFriends = [...friends].sort((a, b) => otherName(a).localeCompare(otherName(b)));
	const startItems = sortedFriends.map((doc) => ({ id: doc._id, name: otherName(doc) }));

	if (friendsLoaded && friend && !sortedFriends.some((doc) => otherName(doc) === friend)) {
		return <Navigate to="/chat" replace />;
	}

	return (
		<main className="chat">
			<ChatHeader hasFriend={Boolean(friend)} />
			<div className="chat__content">
				{friend ? (
					<ChatThread
						friend={friend}
						online={onlineFriends.includes(friend)}
						username={username}
						messages={messages}
						statuses={statuses}
						draft={draft}
						onDraftChange={setDraft}
						onSend={sendMessage}
						tofuError={tofuError}
						keyChanged={keyChanged}
						pinnedFingerprint={pinnedFingerprint}
						peerFingerprint={peerFingerprint}
						ownFingerprint={ownFingerprint}
						secretError={secretError}
						verified={verifiedPeer === friend}
						fingerprintConfirmed={fingerprintConfirmed}
						sharedKeyReady={Boolean(sharedKey)}
						onTrustNewPeerKey={trustNewPeerKey}
						onConfirmFingerprint={confirmFingerprint}
					/>
				) : (
					<ChatStart
						items={startItems}
						loading={loadingFriends}
						error={friendsLoadError}
						onRetry={retryFriends}
					/>
				)}
			</div>
		</main>
	);
}

export default ChatPage;
