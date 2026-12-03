import type { ChatMessage } from '../../lib/chatTypes';
import { MessageBubble } from './MessageBubble';

type MessageListProps = {
	messages: ChatMessage[];
	statuses: Record<string, 'delivered' | 'viewed'>;
	username: string;
};

export function MessageList({ messages, statuses, username }: MessageListProps) {
	return (
		<div className="chat__messages">
			{messages.map((message) => {
				if (message.from === 'system') {
					return (
						<div key={message.id} className="chat__system">
							{message.text}
						</div>
					);
				}

				return (
					<MessageBubble
						key={message.id}
						message={message}
						outgoing={message.from === username}
						status={statuses[message.messageId]}
					/>
				);
			})}
		</div>
	);
}
