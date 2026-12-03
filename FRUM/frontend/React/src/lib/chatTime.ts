export function formatMessageTime(timestamp: number) {
	return new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
