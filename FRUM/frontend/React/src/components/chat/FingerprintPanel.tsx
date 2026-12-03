type FingerprintPanelProps = {
	friend: string;
	ownFingerprint: string | null;
	peerFingerprint: string | null;
	confirmed: boolean;
	onConfirm: () => void;
};

export function FingerprintPanel({
	friend,
	ownFingerprint,
	peerFingerprint,
	confirmed,
	onConfirm
}: FingerprintPanelProps) {
	return (
		<>
			<details className="chat__verify">
				<summary>Verify fingerprints</summary>
				<p>You: {ownFingerprint ?? 'not available on this device'}</p>
				<p>
					{friend}: {peerFingerprint ?? 'unknown'}
				</p>
				<p>
					Compare these out-of-band (in person or another channel) before trusting this
					key.
				</p>
			</details>
			{!confirmed && (
				<div className="chat__notice">
					<button className="chat__verify-button" onClick={onConfirm}>
						Correct fingerprint
					</button>
				</div>
			)}
		</>
	);
}
