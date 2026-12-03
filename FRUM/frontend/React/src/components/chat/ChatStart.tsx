import { Link } from 'react-router';
import club from '../../assets/club.png';
import diamond from '../../assets/diamond.png';
import heart from '../../assets/heart.png';
import spade from '../../assets/spade.png';

export type ChatStartItem = {
	id: string;
	name: string;
};

type ChatStartProps = {
	items: ChatStartItem[];
	loading: boolean;
	error: boolean;
	onRetry: () => void;
};

export function ChatStart({ items, loading, error, onRetry }: ChatStartProps) {
	return (
		<nav className="chat__start" aria-label="Friends">
			{loading ? (
				<p className="chat__note">Loading…</p>
			) : error ? (
				<p className="chat__note">
					Could not load chats.{' '}
					<button className="chat__verify-button" onClick={onRetry}>
						Retry
					</button>
				</p>
			) : items.length === 0 ? (
				<p className="chat__note">No friends yet</p>
			) : (
				items.map((item, index) => {
					const red = index % 2 === 0;
					return (
						<Link
							key={item.id}
							to={`/chat/${encodeURIComponent(item.name)}`}
							className={`account__button account__button--${red ? 'red' : 'black'}`}
						>
							<img className="account__suit" src={red ? club : heart} alt="" />
							<span>{item.name}</span>
							<img className="account__suit" src={red ? spade : diamond} alt="" />
						</Link>
					);
				})
			)}
		</nav>
	);
}
