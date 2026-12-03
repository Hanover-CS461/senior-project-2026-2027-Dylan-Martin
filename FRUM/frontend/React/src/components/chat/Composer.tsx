type ComposerProps = {
	friend: string;
	draft: string;
	onDraftChange: (value: string) => void;
	onSend: () => void;
};

export function Composer({ friend, draft, onDraftChange, onSend }: ComposerProps) {
	return (
		<div className="chat__composer">
			<input
				type="text"
				value={draft}
				maxLength={2000}
				placeholder={`Message ${friend}`}
				onChange={(event) => onDraftChange(event.target.value)}
			/>
			<button onClick={onSend}>Send</button>
		</div>
	);
}
