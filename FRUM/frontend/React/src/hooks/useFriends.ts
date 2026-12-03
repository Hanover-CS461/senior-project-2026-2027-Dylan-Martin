import { useCallback, useEffect, useState } from 'react';
import {
	deleteDerivedKey,
	deleteMessagesForPeer,
	deletePinnedPeerKey
} from '../../../src/storage/indexDatabase.js';
import type { FriendDoc } from '../lib/chatTypes';

type UseFriendsOptions = {
	authenticated: boolean;
	username: string | null;
	friend?: string;
	onUnauthenticated: () => void;
};

type FriendsState = {
	friends: FriendDoc[];
	loading: boolean;
	loaded: boolean;
	loadError: boolean;
	retry: () => void;
};

export function useFriends({
	authenticated,
	username,
	friend,
	onUnauthenticated
}: UseFriendsOptions): FriendsState {
	const [friends, setFriends] = useState<FriendDoc[]>([]);
	const [loading, setLoading] = useState(false);
	const [loaded, setLoaded] = useState(false);
	const [loadError, setLoadError] = useState(false);
	const [retryCount, setRetryCount] = useState(0);

	const retry = useCallback(() => {
		setRetryCount((value) => value + 1);
	}, []);

	useEffect(() => {
		if (!authenticated) return;

		const controller = new AbortController();
		let cancelled = false;

		const load = async () => {
			setLoading(true);
			try {
				const res = await fetch('/api/friends/friends', { signal: controller.signal });
				if (res.status === 401) {
					if (!cancelled) onUnauthenticated();
					return;
				}
				if (!res.ok) throw new Error(`Friends load failed with ${res.status}`);

				const { result } = await res.json();
				if (cancelled) return;
				setFriends(result);
				setLoadError(false);
				setLoaded(true);
			} catch (error) {
				if (cancelled || (error instanceof Error && error.name === 'AbortError')) return;
				console.error(error);
				setLoadError(true);
			} finally {
				if (!cancelled) setLoading(false);
			}
		};

		void load();

		return () => {
			cancelled = true;
			controller.abort();
		};
	}, [authenticated, retryCount, onUnauthenticated]);

	useEffect(() => {
		if (!loaded || !friend || !username) return;
		const stillFriend = friends.some(
			(doc) => (doc.sender === username ? doc.recipient : doc.sender) === friend
		);
		if (stillFriend) return;

		void deleteMessagesForPeer(username, friend).catch(() => {});
		void deleteDerivedKey(username, friend).catch(() => {});
		void deletePinnedPeerKey(username, friend).catch(() => {});
	}, [loaded, friend, friends, username]);

	return { friends, loading, loaded, loadError, retry };
}
