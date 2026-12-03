// mostly written by agent
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { deleteDerivedKey, deleteMessagesForPeer, deletePinnedPeerKey } from '../../../src/storage/indexDatabase.js';
import '../styles/friends.css';

type FriendDoc = {
    _id: string
    sender: string
    recipient: string
    status: string
    createdAt: string
    acceptedAt?: string
}

function FriendsPage() {
    const navigate = useNavigate()
    const [username, setUsername] = useState('')
    const [activePanel, setActivePanel] = useState<'search' | 'pending' | 'friends' | null>(null)
    const [submitting, setSubmitting] = useState(false)
    const [friendSearchValue, setFriendSearchValue] = useState('')
    const [searchResult, setSearchResult] = useState<string | null>(null)
    const [pending, setPending] = useState<FriendDoc[]>([])
    const [friends, setFriends] = useState<FriendDoc[]>([])
    const [loadingPending, setLoadingPending] = useState(false)
    const [loadingFriends, setLoadingFriends] = useState(false)
    const [onlineFriends, setOnlineFriends] = useState<string[]>([])
    const [loadError, setLoadError] = useState(false)

    function goToChat() {
        navigate("/chat")
    }

    const togglePanel = (panel: 'search' | 'pending' | 'friends') => {
        setActivePanel(current => current === panel ? null : panel)
    }

    const purgeFriendData = async (owner: string, friend: string) => {
        await deleteMessagesForPeer(owner, friend).catch(() => {})
        await deleteDerivedKey(owner, friend).catch(() => {})
        await deletePinnedPeerKey(owner, friend).catch(() => {})
    }

    const loadPending = async () => {
        setLoadingPending(true)
        try {
            const res = await fetch('/api/friends/requests')
            if (res.status === 401) {
                navigate("/login")
                return
            }
            if (!res.ok) return
            const { result } = await res.json()
            setPending(result)
        } finally {
            setLoadingPending(false)
        }
    }

    const loadFriends = async (me: string) => {
        setLoadingFriends(true)
        try {
            const res = await fetch('/api/friends/friends')
            if (res.status === 401) {
                navigate("/login")
                return
            }
            if (!res.ok) return
            const { result } = await res.json()

            const existing: FriendDoc[] = []
            for (const doc of result) {
                const other = doc.sender === me ? doc.recipient : doc.sender
                const userRes = await fetch(`/api/friends/search?username=${encodeURIComponent(other)}`)
                if (userRes.status === 401) {
                    navigate("/login")
                    return
                }
                if (!userRes.ok) {
                    existing.push(doc)
                    continue
                }

                const { result: user } = await userRes.json()
                if (user === null) {
                    await fetch(`/api/friends/friends/${encodeURIComponent(other)}`, {
                        method: 'DELETE'
                    })
                    await purgeFriendData(me, other)
                } else {
                    existing.push(doc)
                }
            }
            existing.sort((a, b) => {
                const aName = a.sender === me ? a.recipient : a.sender
                const bName = b.sender === me ? b.recipient : b.sender
                return aName.localeCompare(bName)
            })
            setFriends(existing)
        } finally {
            setLoadingFriends(false)
        }
    }

    const removeFriend = async (friend: string) => {
        const res = await fetch(`/api/friends/friends/${encodeURIComponent(friend)}`, {
            method: 'DELETE'
        })
        if (res.status === 401) {
            navigate("/login")
            return
        }
        if (!res.ok) return

        await purgeFriendData(username, friend)
        await loadPending()
        await loadFriends(username)
    }

    useEffect(() => {
        const controller = new AbortController()
        const load = async () => {
            try {
                const res = await fetch('/api/credential/me', { signal: controller.signal })
                if (res.status === 401) {
                    navigate("/login")
                    return
                }
                if (!res.ok) throw new Error(`Session check failed with ${res.status}`)
                const data = await res.json()
                setUsername(data.username)
                await loadPending()
                await loadFriends(data.username)
            } catch (error) {
                if (error instanceof Error && error.name === 'AbortError') return
                setLoadError(true)
            }
        }
        load()
        return () => controller.abort()
    }, [])

    useEffect(() => {
        const protocol = location.protocol === 'https:' ? 'wss' : 'ws'
        const socket = new WebSocket(`${protocol}://${location.host}/ws`)

        socket.onmessage = (event) => {
            let msg
            try {
                msg = JSON.parse(event.data)
            } catch {
                return
            }

            if (msg.type === 'presence') {
                setOnlineFriends(prev => {
                    const next = new Set(prev)
                    if (msg.online) {
                        next.add(msg.username)
                    } else {
                        next.delete(msg.username)
                    }
                    return [...next]
                })
            }
        }

        return () => socket.close()
    }, [])

    const startChat = (friend: string) => {
        navigate(`/chat/${encodeURIComponent(friend)}`)
    }

    const request = async (username: string) => {
        const res = await fetch(`/api/friends/request/${encodeURIComponent(username)}`, {
            method: 'POST'
        })
        if (res.status === 401) return "Not authenticated"
        if (res.status === 400) return "That request is not allowed"
        if (res.status === 409) return "Request already exists"
        if (!res.ok) return "Failed to send request"
        return "Request sent"
    }

    const search = async () => {
        const username = friendSearchValue.trim()
        if (!username) {
            setSearchResult("Enter a username")
            return
        }

        setSubmitting(true)
        setSearchResult(null)
        try {
            const res = await fetch(`/api/friends/search?username=${encodeURIComponent(username)}`)
            if (res.status === 401) {
                navigate("/login")
                return
            }
            if (!res.ok) {
                setSearchResult("Search failed")
                return
            }

            const { result } = await res.json()
            if (result === null) {
                setSearchResult("User does not exist")
                return
            }

            setSearchResult(await request(result.username))
        } finally {
            setSubmitting(false)
        }
    }

    const accept = async (sender: string) => {
        const res = await fetch(`/api/friends/request/accept/${encodeURIComponent(sender)}`, {
            method: 'POST'
        })
        if (res.status === 401) {
            navigate("/login")
            return
        }
        if (!res.ok) return
        await loadPending()
        await loadFriends(username)
    }

    const decline = async (sender: string) => {
        const res = await fetch(`/api/friends/request/decline/${encodeURIComponent(sender)}`, {
            method: 'POST'
        })
        if (res.status === 401) {
            navigate("/login")
            return
        }
        if (!res.ok) return
        await loadPending()
    }

    return (
        <main className="friends">
            <header className="friends__title">Friends List</header>
            {loadError && (
                <p>Could not reach the server. Reload the page to try again.</p>
            )}
            <nav className="friends__nav">
                <button className="friends__nav-button" onClick={ goToChat }>Start Chatting</button>
                <button className={`friends__nav-button${activePanel === 'search' ? ' is-active' : ''}`} onClick={() => togglePanel('search')}>Find Friends</button>
                <button className={`friends__nav-button${activePanel === 'pending' ? ' is-active' : ''}`} onClick={() => togglePanel('pending')}>Pending Requests</button>
                <button className={`friends__nav-button${activePanel === 'friends' ? ' is-active' : ''}`} onClick={() => togglePanel('friends')}>Friends</button>
            </nav>
            <section className="friends__content">
            {
                activePanel === 'search' &&
                <div>
                    <input className="chat__friends__search"
                    type='text'
                    placeholder="Find friend with username"
                    maxLength={32}
                    value={friendSearchValue}
                    onChange={e => setFriendSearchValue(e.target.value)}/>
                    <button className="chat__search" onClick={search} disabled={submitting}>Add Friend</button>
                    {searchResult && (
                        <p>{searchResult}</p>
                    )}
                </div>
            }
            {
                activePanel === 'pending' &&
                <div className="friends__pending">
                    {loadingPending ? (
                        <p>Loading…</p>
                    ) : pending.length === 0 ? (
                        <p>No pending requests</p>
                    ) : (
                        <ul>
                            {pending.map((req) => {
                                const incoming = req.recipient === username
                                return (
                                    <li key={req._id}>
                                        {incoming ? `${req.sender} sent you a request` : `Request sent to ${req.recipient}`} · {new Date(req.createdAt).toLocaleString()}
                                        {incoming && (
                                            <>
                                                <button onClick={() => accept(req.sender)}>Accept</button>
                                                <button onClick={() => decline(req.sender)}>Decline</button>
                                            </>
                                        )}
                                    </li>
                                )
                            })}
                        </ul>
                    )}
                </div>
            }
            {
                activePanel === 'friends' &&
                <div>
                    {loadingFriends ? (
                        <p>Loading…</p>
                    ) : friends.length === 0 ? (
                        <p>No friends yet</p>
                    ) : (
                        <ul>
                            {friends.map((f) => {
                                const other = f.sender === username ? f.recipient : f.sender
                                return (
                                    <li key={f._id} className="friends__card">
                                        <div className="friends__card-main">
                                            <span className="friends__name">{other}</span>
                                            <span className="friends__since">
                                                Accepted {new Date(f.acceptedAt ?? f.createdAt).toLocaleString()}
                                            </span>
                                        </div>
                                        <button
                                            onClick={() => startChat(other)}
                                            disabled={!onlineFriends.includes(other)}
                                        >Start Chatting</button>
                                        <button onClick={() => removeFriend(other)}>Remove</button>
                                    </li>
                                )
                            })}
                        </ul>
                    )}
                </div>
            }
            </section>
        </main>
    )
}

export default FriendsPage
