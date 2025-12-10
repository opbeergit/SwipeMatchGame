// backend/server.js
const express = require('express');
const http = require('http');
const { Server } = require("socket.io");
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();
const server = http.createServer(app);

// Use a secure environment variable for the URI later, but start simple:
const MONGODB_URI = 'mongodb+srv://opbeer_db_user:utFBD6FEpZeLEP5h@cluster0.admpibt.mongodb.net/?appName=Cluster0'; 
const PORT = 5000;

// Socket.io setup for real-time
const io = new Server(server, {
    cors: {
        // Allows connection from any frontend origin during development
        origin: "*", 
        methods: ["GET", "POST"]
    }
});

// Middleware
app.use(cors());
app.use(express.json());

// --- Database Schema (Mongoose) ---
const SessionSchema = new mongoose.Schema({
    sessionId: { type: String, required: true, unique: true },
    user1SocketId: String,
    user2SocketId: String,
    totalImages: { type: Number, default: 3 },
    user1Swipes: [{ imageId: Number, vote: String }],
    user2Swipes: [{ imageId: Number, vote: String }],
    status: { type: String, default: 'waiting' } // waiting, in-progress, finished
});
const Session = mongoose.model('Session', SessionSchema);

// --- Image Data Setup ---
// Generates the array of image paths based on the 3 images in the 'images' folder
const IMAGES = Array.from({ length: 3 }, (_, i) => ({
    id: i + 1,
    url: `/images/${i + 1}.jpg` 
}));

// Serve the dummy images as static files
app.use('/images', express.static('images'));

// --- Database Connection ---
mongoose.connect(MONGODB_URI)
    .then(() => console.log('MongoDB Connected'))
    .catch(err => console.error('MongoDB connection error. Please check your Atlas URI.', err));

// --- API Endpoints ---
app.post('/api/session/create', async (req, res) => {
    // Generates a simple 4-char ID
    const sessionId = Math.random().toString(36).substring(2, 6).toUpperCase(); 
    try {
        const newSession = new Session({ sessionId });
        await newSession.save();
        res.json({ sessionId });
    } catch (e) {
        res.status(500).send('Error creating session');
    }
});

app.post('/api/session/join', async (req, res) => {
    const { sessionId, socketId } = req.body;
    try {
        const session = await Session.findOne({ sessionId });
        if (!session) return res.status(404).send('Session not found');

        let userRole = null;
        if (!session.user1SocketId) {
            session.user1SocketId = socketId;
            userRole = 'user1';
        } else if (!session.user2SocketId) {
            session.user2SocketId = socketId;
            session.status = 'in-progress';
            userRole = 'user2';
            // Notify the first user that the game is ready
            io.to(session.user1SocketId).emit('game-ready', { status: 'Game is starting!' });
        } else {
            return res.status(403).send('Session is full');
        }

        await session.save();
        io.to(socketId).emit('game-ready', { status: 'Game is starting!' });

        res.json({ sessionId, userRole, totalImages: session.totalImages, images: IMAGES });

    } catch (e) {
        res.status(500).send('Error joining session');
    }
});

app.get('/api/session/results/:sessionId', async (req, res) => {
    try {
        const session = await Session.findOne({ sessionId: req.params.sessionId });
        if (!session) return res.status(404).send('Session not found');
        
        // Matching Logic: Find images where BOTH users swiped 'yes'
        const matches = session.user1Swipes
            .filter(swipe1 => swipe1.vote === 'yes')
            .filter(swipe1 => 
                session.user2Swipes.some(swipe2 => 
                    swipe2.imageId === swipe1.imageId && swipe2.vote === 'yes'
                )
            )
            .map(match => {
                const image = IMAGES.find(img => img.id === match.imageId);
                return { imageId: match.imageId, url: image ? image.url : 'unknown' };
            });

        res.json({ matches });

    } catch (e) {
        res.status(500).send('Error retrieving results');
    }
});

// --- Socket.io Real-Time Logic ---
io.on('connection', (socket) => {
    console.log(`User connected: ${socket.id}`);

    socket.on('swipe-vote', async (data) => {
        const { sessionId, imageId, vote, userRole } = data;
        const session = await Session.findOne({ sessionId });
        if (!session) return;

        const swipeArray = userRole === 'user1' ? session.user1Swipes : session.user2Swipes;
        const opponentSwipes = userRole === 'user1' ? session.user2Swipes : session.user1Swipes;
        const opponentSocketId = userRole === 'user1' ? session.user2SocketId : session.user1SocketId;

        swipeArray.push({ imageId, vote });
        await session.save();

        if (swipeArray.length >= session.totalImages) {
            if (opponentSwipes.length >= session.totalImages) {
                // Both users finished!
                session.status = 'finished';
                await session.save();
                io.to(session.user1SocketId).emit('game-finished', { sessionId });
                io.to(session.user2SocketId).emit('game-finished', { sessionId });
            } else {
                // User finished, opponent is notified to hurry up
                if(opponentSocketId) io.to(opponentSocketId).emit('opponent-waiting', { message: 'Your friend finished swiping! Hurry up!' });
            }
        }
    });
});

server.listen(PORT, () => {
    console.log(`Server listening on http://localhost:${PORT}`);
});