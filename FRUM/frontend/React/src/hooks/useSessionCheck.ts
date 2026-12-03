import { useCallback, useEffect, useState } from 'react';
import { getIdentity } from '../../../src/storage/indexDatabase.js';
import { initializeIdentity, publishPublicKey } from '../../../src/crypto/cryptoKeys.js';

type SessionCheck = {
	username: string | null;
	checking: boolean;
	authenticated: boolean;
	unauthenticated: boolean;
	retry: () => void;
	markUnauthenticated: () => void;
};

export function useSessionCheck(): SessionCheck {
	const [username, setUsername] = useState<string | null>(null);
	const [checking, setChecking] = useState(true);
	const [authenticated, setAuthenticated] = useState(false);
	const [unauthenticated, setUnauthenticated] = useState(false);
	const [retryCount, setRetryCount] = useState(0);

	const markUnauthenticated = useCallback(() => {
		setAuthenticated(false);
		setUnauthenticated(true);
		setUsername(null);
		setChecking(false);
	}, []);

	const retry = useCallback(() => {
		setChecking(true);
		setRetryCount((value) => value + 1);
	}, []);

	useEffect(() => {
		const controller = new AbortController();
		let cancelled = false;
		let retryTimer: ReturnType<typeof setTimeout> | undefined;

		const check = async (attempt = 0) => {
			try {
				const res = await fetch('/api/credential/me', { signal: controller.signal });
				if (res.status === 401) {
					if (!cancelled) markUnauthenticated();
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
	}, [retryCount, markUnauthenticated]);

	return { username, checking, authenticated, unauthenticated, retry, markUnauthenticated };
}
