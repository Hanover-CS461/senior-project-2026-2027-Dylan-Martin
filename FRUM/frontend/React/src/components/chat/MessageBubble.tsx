import { formatMessageTime } from '../../lib/chatTime';
import type { ChatMessage } from '../../lib/chatTypes';

type MessageBubbleProps = {
	message: ChatMessage;
	outgoing: boolean;
	status?: 'delivered' | 'viewed';
};

export function MessageBubble({ message, outgoing, status }: MessageBubbleProps) {
	return (
		<div className={`chat__message ${outgoing ? 'chat__message--me' : 'chat__message--them'}`}>
			<div className={`bubble ${outgoing ? 'bubble--me' : 'bubble--them'}`}>
				<p>{message.text}</p>
				<span className="bubble__time">{formatMessageTime(message.timestamp)}</span>
			</div>
			{outgoing && (
				<span className="chat__message-status">
					{status === 'viewed' ? 'Viewed' : status === 'delivered' ? 'Delivered' : ''}
				</span>
			)}
		</div>
	);
}
