import path from 'node:path';
import { fileURLToPath } from 'node:url';

import express from 'express';
import session from 'express-session';

import credentialsRouter from './routes/credentials.js';
import keysRouter from './routes/keys.js';
import friendRouter from './routes/friends.js';
import { blockedApiGuard } from './middleware/loginLimiter.js';
import { attachWebSocket } from './websocket.js';

import {
    connect,
    createUserCollection,
    createFriendsCollection,
    createOfflineMailboxCollection,
    close
} from './database.js';

import dotenv from 'dotenv';

dotenv.config({ path: new URL('./.env', import.meta.url) });

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../frontend/React/dist');

app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
});

app.get('/healthz', (req, res) => {
    res.status(200).json({ status: 'ok' });
});

app.use(express.json({ limit: '16kb' }));

const sessionMiddleware = session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: process.env.NODE_ENV === 'production',
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 1000 * 60 * 60
    }
});
app.use(sessionMiddleware);

app.use('/api', blockedApiGuard);
app.use('/api/credential', credentialsRouter);
app.use('/api/keys', keysRouter);
app.use('/api/friends', friendRouter);

app.use(express.static(distDir));

app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api') || req.path === '/ws') return next();
    if (!(req.headers.accept || '').includes('text/html')) return next();

    res.sendFile(path.join(distDir, 'index.html'), (error) => {
        if (error) next(error);
    });
});

startServer();

async function startServer() {
    await connect();
    await createUserCollection();
    await createFriendsCollection();
    await createOfflineMailboxCollection();

    const server = app.listen(process.env.PORT, () => {
        console.log('server runnin');
    });
    const wss = attachWebSocket(server, sessionMiddleware);
    let shuttingDown = false;

    async function shutdown() {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log('\nShutting down server...');

        for (const ws of wss.clients) ws.close();
        wss.close();

        if (!server.listening) {
            await close();
            return;
        }

        server.close(async (error) => {
            try {
                await close();
            } catch (dbError) {
                console.error('MongoDB shutdown error:', dbError);
                process.exitCode = 1;
            }

            if (error && error.code !== 'ERR_SERVER_NOT_RUNNING') {
                console.error('HTTP shutdown error:', error);
                process.exitCode = 1;
            }
        });
    }

    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
}
