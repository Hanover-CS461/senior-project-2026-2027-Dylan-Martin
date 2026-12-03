import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { clearUserData } from '../../../src/storage/indexDatabase.js';
import { rotateIdentity } from '../../../src/crypto/cryptoKeys.js';
import club from '../assets/club.png';
import diamond from '../assets/diamond.png';
import heart from '../assets/heart.png';
import logo from '../assets/FRUM.png';
import spade from '../assets/spade.png';
import '../styles/auth.css';

function ProfilePage() {
    const navigate = useNavigate()
    const [username, setUsername] = useState('')
    const [keyStatus, setKeyStatus] = useState<string | null>(null)
    const [keyError, setKeyError] = useState<string | null>(null)
    const [rotating, setRotating] = useState(false)
    const [loadError, setLoadError] = useState(false)

    useEffect(() => {
        const controller = new AbortController()
        fetch('/api/credential/me', { signal: controller.signal })
            .then(res => {
                if (res.status === 401) {
                    navigate('/login')
                    return null
                }
                if (!res.ok) throw new Error(`Session check failed with ${res.status}`)
                return res.json()
            })
            .then(data => {
                if (data) setUsername(data.username)
            })
            .catch(error => {
                if (error instanceof Error && error.name === 'AbortError') return
                setLoadError(true)
            })
        return () => controller.abort()
    }, [navigate])

    const logout = async () => {
        const res = await fetch('/api/credential/logout', {
            method: 'DELETE',
        })
        if (res.ok) {
            await res.json();
            handleLogoutSuccess();
        }
    }

    function handleLogoutSuccess() {
        navigate("/login");
    }

    const removeAccount = async () => {
        if (!username) return

        const confirmed = window.confirm(
            `Remove account "${username}"?\n\n` +
            'This deletes the account on the server and clears its keys, pins, and message history from this device. ' +
            'Other accounts on this browser are not affected. This cannot be undone.'
        )
        if (!confirmed) return

        const res = await fetch('/api/credential/removeUser', {
            method: 'DELETE'
        });
        if (res.ok) {
            try {
                await clearUserData(username)
            } catch (error) {
                console.error('Failed to clear local storage:', error)
            }
            logout()
        }
    }

    function goToChat() {
        navigate("/chat")
    }

    const generateNewKeyPair = async () => {
        if (!username || rotating) return

        const confirmed = window.confirm(
            'Generate a new key pair?\n\n' +
            'This will overwrite your identity key pair on this device and on the server. ' +
            'Your safety fingerprint will change, all locally stored message history will be deleted, ' +
            'and contacts will need to re-verify your new fingerprint. This cannot be undone.'
        )
        if (!confirmed) return

        setRotating(true)
        setKeyStatus(null)
        setKeyError(null)

        try {
            const result = await rotateIdentity(username)
            const fingerprintNote = result.changed
                ? `Fingerprint changed:\n${result.previousFingerprint ?? 'none'}\n→ ${result.fingerprint}`
                : `Fingerprint unchanged: ${result.fingerprint}`
            setKeyStatus(`${fingerprintNote}\n${result.deletedMessages} stored message(s) deleted.`)
        } catch (error) {
            setKeyError(error instanceof Error ? error.message : 'Failed to generate a new key pair')
        } finally {
            setRotating(false)
        }
    }

    return (
        <main className="account">
            <div className="account__card">
                <img className="account__logo" src={logo} alt="FRUM" />
                <h1 className="account__title">Account: {username}</h1>
                {loadError && (
                    <p className="account__error">Could not reach the server. Reload the page to try again.</p>
                )}
                {keyError && (
                    <p className="account__error">{keyError}</p>
                )}
                {keyStatus && (
                    <p className="account__status">{keyStatus}</p>
                )}
                <div className="account__actions">
                    <button className="account__button account__button--red" onClick={ goToChat }>
                        <img className="account__suit" src={club} alt="" />
                        <span>Start Chatting</span>
                        <img className="account__suit" src={spade} alt="" />
                    </button>
                    <button
                        className="account__button account__button--black"
                        onClick={ generateNewKeyPair }
                        disabled={ rotating }
                    >
                        <img className="account__suit" src={heart} alt="" />
                        <span>{ rotating ? 'Generating…' : 'Generate New Key Pair' }</span>
                        <img className="account__suit" src={diamond} alt="" />
                    </button>
                    <button className="account__button account__button--red" onClick={ removeAccount }>
                        <img className="account__suit" src={club} alt="" />
                        <span>Remove Account</span>
                        <img className="account__suit" src={spade} alt="" />
                    </button>
                    <button className="account__button account__button--black" onClick={ logout }>
                        <img className="account__suit" src={heart} alt="" />
                        <span>Logout</span>
                        <img className="account__suit" src={diamond} alt="" />
                    </button>
                </div>
            </div>
        </main>
    )
}

export default ProfilePage
