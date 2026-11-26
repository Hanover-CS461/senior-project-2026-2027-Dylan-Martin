import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { clearClientStorage } from '../../../src/storage/indexDatabase.js';
import club from '../assets/club.png';
import diamond from '../assets/diamond.png';
import heart from '../assets/heart.png';
import logo from '../assets/FRUM.png';
import spade from '../assets/spade.png';
import '../styles/auth.css';

function ProfilePage() {
    const navigate = useNavigate()
    const [username, setUsername] = useState('')

    useEffect(() => {
        fetch('/api/credential/me')
            .then(res => {
                if (!res.ok) {
                    navigate('/login')
                    return null
                }
                return res.json()
            })
            .then(data => {
                if (data) setUsername(data.username)
            })
            .catch(() => navigate('/login'))
    }, [])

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
        const res = await fetch('/api/credential/removeUser', {
            method: 'DELETE'
        });
        if (res.ok) {
            try {
                await clearClientStorage()
            } catch (error) {
                console.error('Failed to clear local storage:', error)
            }
            logout()
        }
    }

    function goToChat() {
        navigate("/chat")
    }

    return (
        <main className="account">
            <div className="account__card">
                <img className="account__logo" src={logo} alt="FRUM" />
                <h1 className="account__title">Account: {username}</h1>
                <div className="account__actions">
                    <button className="account__button account__button--red" onClick={ goToChat }>
                        <img className="account__suit" src={club} alt="" />
                        <span>Start Chatting</span>
                        <img className="account__suit" src={spade} alt="" />
                    </button>
                    <button className="account__button account__button--black" onClick={ logout }>
                        <img className="account__suit" src={heart} alt="" />
                        <span>Logout</span>
                        <img className="account__suit" src={diamond} alt="" />
                    </button>
                    <button className="account__button account__button--red" onClick={ removeAccount }>
                        <img className="account__suit" src={club} alt="" />
                        <span>Remove Account</span>
                        <img className="account__suit" src={spade} alt="" />
                    </button>
                </div>
            </div>
        </main>
    )
}

export default ProfilePage
