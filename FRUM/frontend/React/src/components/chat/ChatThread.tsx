import type { ChatMessage } from '../../lib/chatTypes';
import { Composer } from './Composer';
import { FingerprintPanel } from './FingerprintPanel';
import { MessageList } from './MessageList';

type ChatThreadProps = {
	friend: string;
	online: boolean;
	username: string;
	messages: ChatMessage[];
	statuses: Record<string, 'delivered' | 'viewed'>;
	draft: string;
	onDraftChange: (value: string) => void;
	onSend: () => void;
	tofuError: string | null;
	keyChanged: boolean;
	pinnedFingerprint: string | null;
	peerFingerprint: string | null;
	ownFingerprint: string | null;
	secretError: string | null;
	verified: boolean;
	fingerprintConfirmed: boolean;
	sharedKeyReady: boolean;
	onTrustNewPeerKey: () => void;
	onConfirmFingerprint: () => void;
};

export function ChatThread({
	friend,
	online,
	username,
	messages,
	statuses,
	draft,
	onDraftChange,
	onSend,
	tofuError,
	keyChanged,
	pinnedFingerprint,
	peerFingerprint,
	ownFingerprint,
	secretError,
	verified,
	fingerprintConfirmed,
	sharedKeyReady,
	onTrustNewPeerKey,
	onConfirmFingerprint
}: ChatThreadProps) {
	return (
		<div className="chat__thread">
			<div className="chat__thread-head">
				<h2 className="chat__thread-name">{friend}</h2>
				<p className="chat__presence">{online ? 'online' : 'offline'}</p>
			</div>
			{tofuError ? (
				keyChanged ? (
					<div className="chat__notice">
						<p>{tofuError}</p>
						<p>Previously trusted: {pinnedFingerprint ?? 'unknown'}</p>
						<p>New fingerprint: {peerFingerprint ?? 'unknown'}</p>
						<p>Compare these out-of-band before trusting the new key.</p>
						<button className="chat__verify-button" onClick={onTrustNewPeerKey}>
							Trust new fingerprint
						</button>
						{secretError && <p className="chat__error">{secretError}</p>}
					</div>
				) : (
					<p className="chat__error">{tofuError}</p>
				)
			) : !verified ? (
				<p className="chat__notice">Verifying peer key…</p>
			) : (
				<>
					<FingerprintPanel
						friend={friend}
						ownFingerprint={ownFingerprint}
						peerFingerprint={peerFingerprint}
						confirmed={fingerprintConfirmed}
						onConfirm={onConfirmFingerprint}
					/>
					{fingerprintConfirmed &&
						(!sharedKeyReady ? (
							<div className="chat__notice">
								<p>Preparing secure chat…</p>
								{secretError && <p className="chat__error">{secretError}</p>}
							</div>
						) : (
							<>
								<MessageList
									messages={messages}
									statuses={statuses}
									username={username}
								/>
								<Composer
									friend={friend}
									draft={draft}
									onDraftChange={onDraftChange}
									onSend={onSend}
								/>
								{secretError && <p className="chat__error">{secretError}</p>}
							</>
						))}
				</>
			)}
		</div>
	);
}
