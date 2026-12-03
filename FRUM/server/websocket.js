import { WebSocketServer, WebSocket } from 'ws';
import {
    deleteOfflineMessage,
    getAcceptedFriends,
    getFriendship,
    getMailboxTtlSeconds,
    getOfflineMessages,
    insertOfflineMessage
} from './database.js';
import { validCiphertext, validIv, validMessageId, validUsernameParam } from './validation.js';

const online = new Map();

function sendTo(username, payload) {
    const sockets = online.get(username);
    if (!sockets) return false;

    const data = JSON.stringify(payload);
    let delivered = false;
    for (const ws of sockets) {
        if (ws.readyState !== WebSocket.OPEN) continue;
        try {
            ws.send(data);
            delivered = true;
        } catch {
            sockets.delete(ws);
            ws.terminate();
        }
    }
    if (sockets.size === 0) online.delete(username);
    return delivered;
}

function sendToChat(username, payload) {
    const sockets = online.get(username);
    if (!sockets) return false;

    const data = JSON.stringify(payload);
    let delivered = false;
    for (const ws of sockets) {
        if (!ws.chatReady || ws.readyState !== WebSocket.OPEN) continue;
        try {
            ws.send(data);
            delivered = true;
        } catch {
            sockets.delete(ws);
            ws.terminate();
        }
    }
    if (sockets.size === 0) online.delete(username);
    return delivered;
}

async function flushMailbox(username) {
    try {
        const messages = await getOfflineMessages(username);
        for (const message of messages) {
            sendToChat(username, {
                type: 'chat',
                from: message.sender,
                iv: message.iv,
                ciphertext: message.ciphertext,
                messageId: message.messageId,
                timestamp: message.createdAt instanceof Date ? message.createdAt.getTime() : Date.now(),
                mailboxId: message._id.toString()
            });
        }
    } catch (error) {
        console.error('mailbox error:', error);
    }
}

async function friendsOf(username) {
    const docs = await getAcceptedFriends(username);
    return docs.map((doc) => (doc.sender === username ? doc.recipient : doc.sender));
}

export function attachWebSocket(server, sessionMiddleware) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

    server.on('upgrade', (req, socket, head) => {
        if (req.url !== '/ws') {
            socket.destroy();
            return;
        }

        sessionMiddleware(req, {}, (err) => {
            if (err || !req.session?.username) {
                socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
                socket.destroy();
                return;
            }

            wss.handleUpgrade(req, socket, head, (ws) => {
                wss.emit('connection', ws, req);
            });
        });
    });

    wss.on('connection', async (ws, req) => {
        const username = req.session.username;
        ws.isAlive = true;
        ws.chatReady = false;

        if (!online.has(username)) online.set(username, new Set());
        online.get(username).add(ws);

        ws.on('pong', () => {
            ws.isAlive = true;
        });

        let messageCount = 0;
        let windowStart = Date.now();

        ws.on('message', async (raw) => {
            const now = Date.now();
            if (now - windowStart > 10000) {
                windowStart = now;
                messageCount = 0;
            }
            messageCount += 1;
            if (messageCount > 30) return;

            let msg;
            try {
                msg = JSON.parse(raw.toString());
            } catch {
                return;
            }

            if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;

            if (msg.type === 'chat-ready') {
                ws.chatReady = true;
                await flushMailbox(username);
                return;
            }

            if (msg.type === 'mailbox-ack') {
                if (typeof msg.id === 'string') await deleteOfflineMessage(msg.id);
                return;
            }

            if (msg.type === 'chat-viewed') {
                const messageId = validMessageId(msg.messageId);
                const to = validUsernameParam(msg.to);
                if (!messageId || !to) return;

                try {
                    const friendship = await getFriendship(username, to);
                    if (!friendship || friendship.status !== 'accepted') return;
                    sendTo(to, { type: 'chat-status', messageId, status: 'viewed' });
                } catch (error) {
                    console.error('viewed error:', error);
                }
                return;
            }

            if (msg.type !== 'chat') return;

            const to = validUsernameParam(msg.to);
            const iv = validIv(msg.iv);
            const ciphertext = validCiphertext(msg.ciphertext);
            const messageId = validMessageId(msg.messageId);
            if (!to || !iv || !ciphertext || !messageId) return;

            try {
                const friendship = await getFriendship(username, to);
                if (!friendship || friendship.status !== 'accepted') return;

                const mailboxId = await insertOfflineMessage(username, to, iv, ciphertext, messageId);
                if (!mailboxId) {
                    sendTo(username, { type: 'chat-error', to, error: 'delivery failed' });
                    return;
                }

                const delivered = sendToChat(to, {
                    type: 'chat',
                    from: username,
                    iv,
                    ciphertext,
                    messageId,
                    timestamp: Date.now(),
                    mailboxId
                });

                sendTo(username, { type: 'chat-status', messageId, status: 'delivered' });
                if (!delivered) {
                    sendTo(username, {
                        type: 'chat-mailbox',
                        to,
                        ttlSeconds: getMailboxTtlSeconds()
                    });
                }
            } catch (error) {
                console.error('relay error:', error);
                sendTo(username, { type: 'chat-error', to, error: 'delivery failed' });
            }
        });

        ws.on('close', async () => {
            const sockets = online.get(username);
            if (sockets) {
                sockets.delete(ws);
                if (sockets.size === 0) online.delete(username);
            }
            if (online.has(username)) return;

            try {
                const friends = await friendsOf(username);
                if (online.has(username)) return;
                for (const friend of friends) {
                    sendTo(friend, { type: 'presence', username, online: false });
                }
            } catch (error) {
                console.error('presence error:', error);
            }
        });

        ws.on('error', () => {});

        try {
            const friends = await friendsOf(username);
            for (const friend of friends) {
                if (online.has(friend)) {
                    sendTo(username, { type: 'presence', username: friend, online: true });
                }
            }
            for (const friend of friends) {
                sendTo(friend, { type: 'presence', username, online: true });
            }
        } catch (error) {
            console.error('presence error:', error);
        }
    });

    const heartbeat = setInterval(() => {
        for (const ws of wss.clients) {
            if (ws.isAlive === false) {
                ws.terminate();
                continue;
            }
            ws.isAlive = false;
            ws.ping();
        }
    }, 15000);
    heartbeat.unref();

    wss.on('close', () => clearInterval(heartbeat));

    return wss;
}
