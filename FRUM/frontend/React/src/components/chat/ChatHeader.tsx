import { Link } from 'react-router';

type ChatHeaderProps = {
	hasFriend: boolean;
};

export function ChatHeader({ hasFriend }: ChatHeaderProps) {
	return (
		<header className="chat__top">
			<div className="chat__top-group">
				{hasFriend && (
					<Link to="/chat" className="chat__top-button">
						Back to Chats
					</Link>
				)}
				<Link to="/friendsList" className="chat__top-button">
					Friends List
				</Link>
			</div>
			<Link to="/account" className="chat__top-button">
				Account
			</Link>
		</header>
	);
}
