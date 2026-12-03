import { useCallback, useEffect, useState } from 'react';
import {
	confirmPeerKey,
	getIdentity,
	getPinnedPeerKey
} from '../../../src/storage/indexDatabase.js';
import { trustPeerIdentity, verifyPeerIdentity } from '../../../src/crypto/cryptoKeys.js';
import type { KeyChangeError } from '../lib/chatTypes';

type UsePeerTrustOptions = {
	authenticated: boolean;
	username: string | null;
	friend?: string;
	onSecretReady: (peer: string) => Promise<void> | void;
	onClearConversation: () => void;
	onResetConversation: (peer: string, deleteHistory: boolean) => Promise<void> | void;
	onError: (message: string) => void;
};

type PeerTrustState = {
	verifiedPeer: string | null;
	tofuError: string | null;
	ownFingerprint: string | null;
	peerFingerprint: string | null;
	fingerprintConfirmed: boolean;
	keyChanged: boolean;
	pinnedFingerprint: string | null;
	showVerificationError: (error: unknown) => void;
	confirmFingerprint: () => Promise<void>;
	trustNewPeerKey: () => Promise<void>;
};

export function usePeerTrust({
	authenticated,
	username,
	friend,
	onSecretReady,
	onClearConversation,
	onResetConversation,
	onError
}: UsePeerTrustOptions): PeerTrustState {
	const [verifiedPeer, setVerifiedPeer] = useState<string | null>(null);
	const [tofuError, setTofuError] = useState<string | null>(null);
	const [ownFingerprint, setOwnFingerprint] = useState<string | null>(null);
	const [peerFingerprint, setPeerFingerprint] = useState<string | null>(null);
	const [fingerprintConfirmed, setFingerprintConfirmed] = useState(false);
	const [keyChanged, setKeyChanged] = useState(false);
	const [pinnedFingerprint, setPinnedFingerprint] = useState<string | null>(null);

	const showVerificationError = useCallback(
		(error: unknown) => {
			if (error instanceof Error && (error as KeyChangeError).code === 'KEY_CHANGED') {
				const keyError = error as KeyChangeError;
				setTofuError(error.message);
				setPeerFingerprint(keyError.fingerprint ?? null);
				setPinnedFingerprint(keyError.pinnedFingerprint ?? null);
				setKeyChanged(true);
				setFingerprintConfirmed(false);
				if (friend) void onResetConversation(friend, false);
				return;
			}

			setTofuError(error instanceof Error ? error.message : 'Key verification failed');
		},
		[friend, onResetConversation]
	);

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
			setKeyChanged(false);
			setPinnedFingerprint(null);
			onClearConversation();
			return;
		}

		let cancelled = false;
		setVerifiedPeer(null);
		setTofuError(null);
		setPeerFingerprint(null);
		setFingerprintConfirmed(false);
		setKeyChanged(false);
		setPinnedFingerprint(null);
		onClearConversation();

		verifyPeerIdentity(username, friend)
			.then(async (identity) => {
				const pinned = await getPinnedPeerKey(username, friend);
				if (cancelled) return;

				setVerifiedPeer(friend);
				setPeerFingerprint(identity.fingerprint);
				setFingerprintConfirmed(Boolean(pinned?.confirmed));

				if (pinned?.confirmed) await onSecretReady(friend);
			})
			.catch((error) => {
				if (!cancelled) {
					showVerificationError(error);
				}
			});

		return () => {
			cancelled = true;
		};
	}, [
		authenticated,
		friend,
		username,
		onSecretReady,
		onClearConversation,
		showVerificationError
	]);

	const confirmFingerprint = useCallback(async () => {
		if (!friend || !username) return;
		const confirmed = await confirmPeerKey(username, friend);
		if (!confirmed) return;
		setFingerprintConfirmed(true);
		await onSecretReady(friend);
	}, [friend, username, onSecretReady]);

	const trustNewPeerKey = useCallback(async () => {
		if (!friend || !username) return;
		try {
			await onResetConversation(friend, true);
			const identity = await trustPeerIdentity(username, friend);
			setPeerFingerprint(identity.fingerprint);
			setPinnedFingerprint(null);
			setKeyChanged(false);
			setTofuError(null);
			setVerifiedPeer(friend);
			setFingerprintConfirmed(true);
			await onSecretReady(friend);
		} catch (error) {
			onError(error instanceof Error ? error.message : 'Failed to trust new fingerprint');
		}
	}, [friend, username, onResetConversation, onSecretReady, onError]);

	return {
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
	};
}
